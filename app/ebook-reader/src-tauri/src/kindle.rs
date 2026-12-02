// Copyright (C) 2026 Moremi Vannak
// SPDX-License-Identifier: MIT

//! Kindle books (MOBI 6, and KF8: `.azw3`, and the newer `.mobi` that holds
//! both), read as EPUB books. The window converts a Kindle book once on
//! each device (`mobiToEpub` of `package/reader-ui/src/mobi/convert.ts`)
//! and gives the EPUB back (`keep_converted`); this keeps that copy in
//! `converted/` of the data folder, never next to the book, and every read
//! of the book (`book_entries`, `book_entry`, `search_book`) reads it, so
//! the rest of the app reads a Kindle book as any EPUB. The book keeps its
//! id (its path, `drive:<id>`, `url:<hash>`).
//!
//! A copy is current while it was made by this version of the converter
//! (`CONVERTER_VERSION`) from the file as it is now (its size and time),
//! else the book reads as `NOT_CONVERTED` and the window converts it again.
//! A book with DRM (a purchase of the Kindle store) is never converted: it
//! reads as `KINDLE_DRM`, which the window shows on its row.

use std::collections::{HashMap, HashSet};
use std::ffi::OsStr;
use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// The version of the converter of the window (`CONVERTER_VERSION` of
/// `package/reader-ui/src/mobi/convert.ts`): a copy made by another one is
/// not current
pub const CONVERTER_VERSION: u32 = 1;

/// Why a Kindle book is not read: it is encrypted (`KINDLE_DRM` of
/// `package/reader-ui/src/mobi/mobi.ts`)
pub const KINDLE_DRM: &str = "Locked by Kindle DRM";

/// The start of the error of a read of a Kindle book with no current copy:
/// the window converts it, then reads again (`NOT_CONVERTED` of
/// `src/shared/api.ts`)
pub const NOT_CONVERTED: &str = "This Kindle book is not converted yet";

/// The largest Kindle book read whole for its conversion
pub const MAX_KINDLE: u64 = 256 * 1024 * 1024;

/// The extensions of Kindle books, files only
const EXTENSIONS: [&str; 2] = ["mobi", "azw3"];

/// The types Google Drive gives Kindle books
/// (not `application/vnd.amazon.ebook`, an AZW, often with DRM, which the
/// scan does not take either)
pub const DRIVE_TYPES: [&str; 2] = [
    "application/x-mobipocket-ebook",
    "application/vnd.amazon.mobi8-ebook",
];

/// Whether a name is the name of a Kindle book
pub fn is_kindle_name(name: &OsStr) -> bool {
    Path::new(name).extension().is_some_and(|ext| {
        EXTENSIONS
            .iter()
            .any(|kindle| ext.eq_ignore_ascii_case(kindle))
    })
}

/// Whether the first bytes of a file are a Kindle book: a Palm database of
/// type `BOOK` and creator `MOBI` (`isMobi` of `mobi.ts`)
pub fn is_mobi(head: &[u8]) -> bool {
    head.get(60..68) == Some(b"BOOKMOBI")
}

/// The first bytes of a file, at most `n`
fn head_of(file: &mut File, n: usize) -> io::Result<Vec<u8>> {
    let mut head = Vec::with_capacity(n);
    file.by_ref().take(n as u64).read_to_end(&mut head)?;
    Ok(head)
}

/// Whether a file is a Kindle book, by its first bytes (a copy of Drive or
/// of the web is named by its key, whatever it holds)
pub fn is_kindle_file(path: &Path) -> bool {
    fs::metadata(path).is_ok_and(|meta| meta.is_file())
        && File::open(path)
            .and_then(|mut file| head_of(&mut file, 68))
            .is_ok_and(|head| is_mobi(&head))
}

fn u16_at(bytes: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_be_bytes(bytes.get(at..at + 2)?.try_into().ok()?))
}

fn u32_at(bytes: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_be_bytes(bytes.get(at..at + 4)?.try_into().ok()?))
}

fn read_at(file: &mut File, at: u64, n: usize) -> io::Result<Vec<u8>> {
    file.seek(SeekFrom::Start(at))?;
    head_of(file, n)
}

/// Whether a Kindle book is encrypted: the encryption of the PalmDOC header
/// of its first record, which DRM sets, or of the first record of its KF8
/// part in a file that holds both (the boundary of its EXTH header, 121),
/// as the converter checks them (`openMobi` of `mobi.ts`)
pub fn has_drm(path: &Path) -> io::Result<bool> {
    let mut file = File::open(path)?;
    let head = head_of(&mut file, 78)?;
    let records = u16_at(&head, 76).ok_or_else(not_kindle)?;
    let offsets = read_at(&mut file, 78, usize::from(records) * 8)?;
    let offset = |index: u32| u32_at(&offsets, index as usize * 8).map(u64::from);
    let record0 = offset(0).ok_or_else(not_kindle)?;
    let encrypted = |file: &mut File, at: u64| -> io::Result<bool> {
        let palmdoc = read_at(file, at, 16)?;
        Ok(u16_at(&palmdoc, 12).ok_or_else(not_kindle)? != 0)
    };
    if encrypted(&mut file, record0)? {
        return Ok(true);
    }
    // The header of record 0, and its EXTH, which names the KF8 part
    let header = read_at(&mut file, record0, 64 * 1024)?;
    let length = u32_at(&header, 20).unwrap_or(0) as usize;
    let has_exth = u32_at(&header, 128).is_some_and(|flags| flags & 0x40 != 0);
    let exth = length + 16;
    if !has_exth || header.get(exth..exth + 4) != Some(b"EXTH") {
        return Ok(false);
    }
    let count = u32_at(&header, exth + 8).unwrap_or(0);
    let mut at = exth + 12;
    for _ in 0..count {
        let (Some(kind), Some(size)) = (u32_at(&header, at), u32_at(&header, at + 4)) else {
            break;
        };
        if kind == 121 {
            let boundary = u32_at(&header, at + 8).unwrap_or(u32::MAX);
            return match offset(boundary) {
                Some(part) if boundary < u32::from(records) => encrypted(&mut file, part),
                _ => Ok(false),
            };
        }
        if size < 8 {
            break;
        }
        at += size as usize;
    }
    Ok(false)
}

fn not_kindle() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, "This file is not a Kindle book")
}

/// What a copy was made from: the book, the version of the converter, and
/// the file it was converted from, with its size and time as it was read
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
struct Made {
    id: String,
    converter: u32,
    original: PathBuf,
    size: u64,
    /// In nanoseconds, a whole number, which JSON keeps exactly
    modified: u64,
}

impl Made {
    /// Whether a copy made from this is still the one of the file as it is
    /// now. The path is not compared: the Documents of a phone move with an
    /// update of the app, and the book with them
    fn is_current(&self, now: &Made) -> bool {
        self.converter == now.converter && self.size == now.size && self.modified == now.modified
    }
}

fn made_of(id: &str, original: &Path) -> io::Result<Made> {
    let meta = fs::metadata(original)?;
    let modified = meta
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |time| u64::try_from(time.as_nanos()).unwrap_or(u64::MAX));
    Ok(Made {
        id: id.to_owned(),
        converter: CONVERTER_VERSION,
        original: original.to_owned(),
        size: meta.len(),
        modified,
    })
}

/// Whether bytes are an EPUB book as the converter writes it: a zip whose
/// first entry is the stored `mimetype`
pub fn is_epub_bytes(bytes: &[u8]) -> bool {
    bytes.starts_with(b"PK\x03\x04")
        && bytes.get(30..38) == Some(b"mimetype")
        && u16_at(bytes, 8) == Some(0)
}

/// Why a converted copy is refused when the window gives it: its book was
/// not read whole to convert since the start (or since Log out)
const NOT_READ: &str = "This Kindle book was not read to convert: open it again";

/// The EPUB copies of the Kindle books of this device, in `converted/` of
/// the data folder, each with what it was made from beside it
pub struct Converted {
    folder: PathBuf,
    /// What each Kindle file was when the window read it whole to convert
    /// (`read`): its copy is kept with that, not with the file as it is
    /// when the copy comes back, which may have changed meanwhile
    reads: Mutex<HashMap<String, Made>>,
}

impl Converted {
    pub fn new(data: &Path) -> Converted {
        Converted {
            folder: data.join("converted"),
            reads: Mutex::new(HashMap::new()),
        }
    }

    /// A file name of an id, which may hold `:` (`drive:`, `url:`)
    fn key(id: &str) -> String {
        Sha256::digest(id.as_bytes())[..16]
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect()
    }

    fn epub_path(&self, id: &str) -> PathBuf {
        self.folder.join(format!("{}.epub", Self::key(id)))
    }

    fn made_path(&self, id: &str) -> PathBuf {
        self.folder.join(format!("{}.json", Self::key(id)))
    }

    /// The copy of a book, when it was made by this converter from the
    /// Kindle file as it is now
    pub fn current(&self, id: &str, original: &Path) -> Option<PathBuf> {
        let made: Made = serde_json::from_slice(&fs::read(self.made_path(id)).ok()?).ok()?;
        let epub = self.epub_path(id);
        (made.is_current(&made_of(id, original).ok()?) && epub.is_file()).then_some(epub)
    }

    /// The whole file of a Kindle book, for the window to convert: refused
    /// when it is not one, has DRM, is too big, or changed while it was
    /// read. What it was is kept for its copy (`keep`)
    pub fn read(&self, id: &str, original: &Path) -> Result<Vec<u8>, String> {
        if !is_kindle_file(original) {
            return Err("Only a Kindle book is read whole".to_owned());
        }
        if has_drm(original).map_err(|error| error.to_string())? {
            return Err(KINDLE_DRM.to_owned());
        }
        let text = |error: io::Error| error.to_string();
        let before = made_of(id, original).map_err(text)?;
        let mut bytes = Vec::new();
        File::open(original)
            .map_err(text)?
            .take(MAX_KINDLE + 1)
            .read_to_end(&mut bytes)
            .map_err(text)?;
        if bytes.len() as u64 > MAX_KINDLE {
            return Err(format!(
                "This Kindle book is too big to convert (more than {} MB)",
                MAX_KINDLE / 1024 / 1024
            ));
        }
        if !before.is_current(&made_of(id, original).map_err(text)?) {
            return Err("The book changed while it was read: open it again".to_owned());
        }
        self.reads.lock().unwrap().insert(id.to_owned(), before);
        Ok(bytes)
    }

    /// Keeps the EPUB the window converted from a Kindle book it read
    /// (`read`), with what the file was then: written whole under another
    /// name, then moved into place, and only then said to be current
    pub fn keep(&self, id: &str, epub: &[u8]) -> Result<(), String> {
        if !is_epub_bytes(epub) {
            return Err("The converted book is not an EPUB book".to_owned());
        }
        // Held while the copy is written, so Log out (`forget_all`) runs
        // before it or after it, never in between
        let mut reads = self.reads.lock().unwrap();
        let made = reads.remove(id).ok_or_else(|| NOT_READ.to_owned())?;
        let write = || -> io::Result<()> {
            fs::create_dir_all(&self.folder)?;
            // Not current while it changes
            match fs::remove_file(self.made_path(id)) {
                Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error),
                _ => {}
            }
            let part = self.folder.join(format!("{}.part", Self::key(id)));
            fs::write(&part, epub)?;
            fs::rename(&part, self.epub_path(id))?;
            fs::write(
                self.made_path(id),
                serde_json::to_vec(&made).map_err(io::Error::other)?,
            )
        };
        write().map_err(|error| error.to_string())
    }

    /// Deletes the copies of the books gone: not in the library listed and
    /// their file gone too. A list that misses a book for a while (Drive
    /// before its token, the books of the web before their list, a disk not
    /// mounted) leaves its copy, as its file is still there, and a copy
    /// being written has no stamp yet, so it is never swept
    pub fn sweep(&self, listed: &HashSet<String>) {
        let Ok(entries) = fs::read_dir(&self.folder) else {
            return;
        };
        for entry in entries.filter_map(Result::ok) {
            let path = entry.path();
            if path.extension().is_none_or(|ext| ext != "json") {
                continue;
            }
            let Some(made) = fs::read(&path)
                .ok()
                .and_then(|bytes| serde_json::from_slice::<Made>(&bytes).ok())
            else {
                continue;
            };
            if !listed.contains(&made.id) && !made.original.exists() {
                let _ = fs::remove_file(self.epub_path(&made.id));
                let _ = fs::remove_file(&path);
            }
        }
    }

    /// Deletes every copy, for Log out and Delete account, and forgets the
    /// books read to convert, so a copy that comes back after it is refused
    pub fn forget_all(&self) -> io::Result<()> {
        let mut reads = self.reads.lock().unwrap();
        reads.clear();
        match fs::remove_dir_all(&self.folder) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
            _ => Ok(()),
        }
    }
}

/// Where a book is read from: the file itself, or for a Kindle book its
/// current copy; refused with `KINDLE_DRM` for a book with DRM, and with
/// `NOT_CONVERTED` for one the window has to convert first
pub fn readable(converted: &Converted, id: &str, original: PathBuf) -> Result<PathBuf, String> {
    if !is_kindle_file(&original) {
        return Ok(original);
    }
    if has_drm(&original).map_err(|error| error.to_string())? {
        return Err(KINDLE_DRM.to_owned());
    }
    converted
        .current(id, &original)
        .ok_or_else(|| NOT_CONVERTED.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn fixture(name: &str) -> Vec<u8> {
        fs::read(
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../../../package/reader-ui/test/fixture/kindle")
                .join(name),
        )
        .unwrap()
    }

    /// The encryption of the first record set, as a Kindle purchase sets it
    fn encrypted(mut bytes: Vec<u8>) -> Vec<u8> {
        let record0 = u32_at(&bytes, 78).unwrap() as usize;
        bytes[record0 + 12..record0 + 14].copy_from_slice(&2u16.to_be_bytes());
        bytes
    }

    /// An EPUB as the converter writes it: its stored `mimetype` first
    fn epub() -> Vec<u8> {
        use std::io::Write;
        let mut zip = zip::ZipWriter::new(io::Cursor::new(Vec::new()));
        let stored = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Stored);
        zip.start_file("mimetype", stored).unwrap();
        zip.write_all(b"application/epub+zip").unwrap();
        zip.start_file("OEBPS/content.opf", stored).unwrap();
        zip.write_all(b"<package/>").unwrap();
        zip.finish().unwrap().into_inner()
    }

    #[test]
    fn kindle_books_are_told_by_name_and_by_their_first_bytes() {
        for name in ["a.mobi", "b.AZW3", "c.Mobi"] {
            assert!(is_kindle_name(OsStr::new(name)), "{name}");
        }
        for name in ["a.epub", "a.azw", "mobi", "a.mobi.txt"] {
            assert!(!is_kindle_name(OsStr::new(name)), "{name}");
        }
        assert!(is_mobi(&fixture("keeper-mobi6.mobi")));
        assert!(is_mobi(&fixture("keeper-kf8.azw3")));
        assert!(!is_mobi(&epub()));
        assert!(!is_mobi(b"short"));
    }

    /// A file that holds both, its KF8 part alone encrypted
    fn kf8_part_encrypted() -> Vec<u8> {
        let mut bytes = fixture("keeper-both.mobi");
        let record0 = u32_at(&bytes, 78).unwrap() as usize;
        let length = u32_at(&bytes, record0 + 20).unwrap() as usize;
        let exth = record0 + 16 + length;
        let mut at = exth + 12;
        let boundary = loop {
            let kind = u32_at(&bytes, at).unwrap();
            if kind == 121 {
                break u32_at(&bytes, at + 8).unwrap() as usize;
            }
            at += u32_at(&bytes, at + 4).unwrap() as usize;
        };
        let part = u32_at(&bytes, 78 + boundary * 8).unwrap() as usize;
        bytes[part + 12..part + 14].copy_from_slice(&2u16.to_be_bytes());
        bytes
    }

    #[test]
    fn a_book_with_drm_is_never_read() {
        let dir = TempDir::new().unwrap();
        let free = dir.path().join("free.mobi");
        let locked = dir.path().join("locked.azw3");
        let both = dir.path().join("both.mobi");
        fs::write(&free, fixture("keeper-mobi6.mobi")).unwrap();
        fs::write(&locked, encrypted(fixture("keeper-kf8.azw3"))).unwrap();
        fs::write(&both, kf8_part_encrypted()).unwrap();
        assert!(!has_drm(&free).unwrap());
        assert!(!has_drm(&dir.path().join("x")).is_ok_and(|drm| drm));
        assert!(has_drm(&locked).unwrap());
        assert!(has_drm(&both).unwrap());
        let converted = Converted::new(dir.path());
        for (id, path) in [("a", &locked), ("b", &both)] {
            assert_eq!(converted.read(id, path), Err(KINDLE_DRM.to_owned()));
            assert_eq!(
                readable(&converted, id, path.clone()),
                Err(KINDLE_DRM.to_owned())
            );
            // Never read, so no copy is taken for it either
            assert_eq!(converted.keep(id, &epub()), Err(NOT_READ.to_owned()));
        }
        assert_eq!(
            converted.read("c", &free).unwrap(),
            fixture("keeper-mobi6.mobi")
        );
    }

    #[test]
    fn an_epub_is_read_where_it_is_and_only_a_kindle_book_is_read_whole() {
        let dir = TempDir::new().unwrap();
        let book = dir.path().join("book.epub");
        fs::write(&book, epub()).unwrap();
        let converted = Converted::new(dir.path());
        assert_eq!(readable(&converted, "a", book.clone()), Ok(book.clone()));
        assert!(converted.read("a", &book).is_err());
    }

    #[test]
    fn a_kindle_book_reads_from_its_copy_once_converted_and_again_when_it_changes() {
        let dir = TempDir::new().unwrap();
        let book = dir.path().join("keeper.mobi");
        fs::write(&book, fixture("keeper-mobi6.mobi")).unwrap();
        let converted = Converted::new(&dir.path().join("data"));
        assert_eq!(
            readable(&converted, "id", book.clone()),
            Err(NOT_CONVERTED.to_owned())
        );
        converted.read("id", &book).unwrap();
        assert!(converted.keep("id", b"not an epub").is_err());
        converted.keep("id", &epub()).unwrap();
        let copy = readable(&converted, "id", book.clone()).unwrap();
        assert!(copy.starts_with(dir.path().join("data/converted")));
        assert_eq!(fs::read(&copy).unwrap(), epub());
        // Another book of another id has no copy
        assert_eq!(
            readable(&converted, "drive:other", book.clone()),
            Err(NOT_CONVERTED.to_owned())
        );
        // The file changed: converted again
        fs::write(&book, fixture("quarry-mobi6.mobi")).unwrap();
        assert_eq!(
            readable(&converted, "id", book),
            Err(NOT_CONVERTED.to_owned())
        );
    }

    #[test]
    fn a_copy_is_kept_with_the_file_as_it_was_read_not_as_it_is_when_it_comes_back() {
        let dir = TempDir::new().unwrap();
        let book = dir.path().join("keeper.mobi");
        fs::write(&book, fixture("keeper-mobi6.mobi")).unwrap();
        let converted = Converted::new(dir.path());
        converted.read("id", &book).unwrap();
        // A new edition replaces the file while the window converts the old
        fs::write(&book, fixture("quarry-mobi6.mobi")).unwrap();
        converted.keep("id", &epub()).unwrap();
        assert_eq!(
            readable(&converted, "id", book.clone()),
            Err(NOT_CONVERTED.to_owned())
        );
        // A copy given twice for one read is refused the second time
        assert_eq!(converted.keep("id", &epub()), Err(NOT_READ.to_owned()));
    }

    #[test]
    fn a_copy_made_by_another_converter_is_not_current() {
        let dir = TempDir::new().unwrap();
        let book = dir.path().join("keeper.azw3");
        fs::write(&book, fixture("keeper-kf8.azw3")).unwrap();
        let converted = Converted::new(dir.path());
        converted.read("id", &book).unwrap();
        converted.keep("id", &epub()).unwrap();
        let mut made: Made =
            serde_json::from_slice(&fs::read(converted.made_path("id")).unwrap()).unwrap();
        made.converter = CONVERTER_VERSION + 1;
        fs::write(
            converted.made_path("id"),
            serde_json::to_vec(&made).unwrap(),
        )
        .unwrap();
        assert_eq!(
            readable(&converted, "id", book),
            Err(NOT_CONVERTED.to_owned())
        );
    }

    #[test]
    fn only_the_copies_of_books_gone_with_their_file_are_swept() {
        let dir = TempDir::new().unwrap();
        let kept = dir.path().join("kept.mobi");
        let unlisted = dir.path().join("unlisted.mobi");
        let gone = dir.path().join("gone.mobi");
        for path in [&kept, &unlisted, &gone] {
            fs::write(path, fixture("keeper-mobi6.mobi")).unwrap();
        }
        let converted = Converted::new(&dir.path().join("data"));
        for (id, path) in [
            ("kept", &kept),
            ("url:unlisted", &unlisted),
            ("gone", &gone),
        ] {
            converted.read(id, path).unwrap();
            converted.keep(id, &epub()).unwrap();
        }
        // A copy being written, its book read but not kept yet
        converted.read("writing", &gone).unwrap();
        fs::remove_file(&gone).unwrap();
        converted.sweep(&HashSet::from(["kept".to_owned()]));
        assert!(converted.current("kept", &kept).is_some());
        // Not listed now (the books of the web before their list), its file
        // still here: kept
        assert!(converted.current("url:unlisted", &unlisted).is_some());
        assert!(!converted.epub_path("gone").exists());
        assert!(!converted.made_path("gone").exists());
        // Log out deletes every copy, and refuses one that comes back after
        converted.forget_all().unwrap();
        assert!(!dir.path().join("data/converted").exists());
        assert_eq!(converted.keep("writing", &epub()), Err(NOT_READ.to_owned()));
        converted.forget_all().unwrap();
    }

    #[test]
    fn the_converter_and_its_words_are_the_ones_of_the_window() {
        let convert = include_str!("../../../../package/reader-ui/src/mobi/convert.ts");
        assert!(convert.contains(&format!("CONVERTER_VERSION = {CONVERTER_VERSION}\n")));
        let mobi = include_str!("../../../../package/reader-ui/src/mobi/mobi.ts");
        assert!(mobi.contains(&format!("KINDLE_DRM = '{KINDLE_DRM}'")));
        let api = include_str!("../../src/shared/api.ts");
        assert!(api.contains(&format!("NOT_CONVERTED = '{NOT_CONVERTED}'")));
    }
}
