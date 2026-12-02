// Copyright (C) 2026 Moremi Vannak
// SPDX-License-Identifier: MIT

//! The library: folders the user picks, like the library folders of a game
//! store, whose EPUB books are read where they are, and their Kindle books
//! (`kindle.rs`) from an EPUB copy. One of them takes the
//! books added with the + (`add_to`), unless Google Drive takes them
//! (`add_to_drive`). The folders are kept in `library.json`
//! of the data folder of the app. A book is named by an id made from its
//! path, and the window only ever names that id: the app keeps the path of
//! each id from the last scan, so the window cannot read anything else.

use std::collections::HashSet;
use std::ffi::OsStr;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Cursor, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

/// The library folders, and where the books added with the + go: at least
/// one folder, `add_to` one of them, and whether Google Drive takes them
/// instead while it is connected (`add_to_drive`). The functions of this
/// module are the only makers, so no other code builds a library with no
/// folder. Kept on this device only, so each device chooses its own place
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LibrarySettings {
    folders: Vec<String>,
    add_to: String,
    add_to_drive: bool,
}

/// Where a book added goes
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NewBooks<'a> {
    /// Uploaded to the folder of the books in Google Drive
    Drive,
    /// Copied into a library folder
    Folder(&'a Path),
}

impl LibrarySettings {
    /// The library folder chosen for new books, or the one that takes them
    /// again once Drive is disconnected
    pub fn add_to(&self) -> &Path {
        Path::new(&self.add_to)
    }

    /// Where a book added goes: Drive when it is chosen and can take books
    /// (`takes_books` of `DriveStore`), else the folder for new books
    pub fn new_books(&self, drive_takes_books: bool) -> NewBooks<'_> {
        if self.add_to_drive && drive_takes_books {
            NewBooks::Drive
        } else {
            NewBooks::Folder(self.add_to())
        }
    }
}

/// Where a book is kept
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Source {
    /// A library folder of this computer
    Local,
    /// The folder of the books in Google Drive (`drive.rs`)
    Drive,
    /// A URL of the web (`web.rs`)
    Web,
}

/// A book found in a library folder, named by an id made from its path (the
/// window never sees the path itself, only the folder it is in), or a book
/// of Google Drive, named by its Drive file id
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LibraryFile {
    pub id: String,
    pub file_name: String,
    /// The library folder, empty for a book of Drive
    pub folder: String,
    /// The subfolders of the library folder the book is in, joined by `/`
    /// (`Fiction/Old`), empty for a book right in it and for a book of Drive
    pub subfolder: String,
    pub modified_at: f64,
    pub source: Source,
    /// Whether the book can be read here with no download: always for a
    /// book of a library folder, once read for a book of Drive
    pub cached: bool,
    /// A book of Drive picked elsewhere in Drive (Import from Google Drive),
    /// not in the folder of the books: removing it leaves the file there
    pub imported: bool,
    /// The size of a book of Drive in bytes, as Drive tells it, so the
    /// window shows how much a download is and asks first on a phone for a
    /// large one; none for a book of a library folder
    pub size: Option<u64>,
}

/// A book found by a scan, with its path, which stays in this process
#[derive(Clone, Debug, PartialEq)]
pub struct FoundBook {
    pub file: LibraryFile,
    pub path: PathBuf,
}

fn is_epub(name: &OsStr) -> bool {
    Path::new(name)
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("epub"))
}

/// The name of a book file: an EPUB, or a Kindle book (`.mobi`, `.azw3`)
fn is_book_name(name: &OsStr) -> bool {
    is_epub(name) || crate::kindle::is_kindle_name(name)
}

/// A path without `.` and `..`, as the Electron release made it (`resolve`
/// of Node) before it took the id of a book
fn normalize(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            other => out.push(other),
        }
    }
    out
}

/// The id of a book: the start of the SHA-256 of its full path, the same on
/// every scan (and the same as the Electron release made it), so the place
/// reached in it is found again
pub fn id_of(path: &Path) -> String {
    let digest = Sha256::digest(normalize(path).as_os_str().as_encoded_bytes());
    digest[..16].iter().map(|b| format!("{b:02x}")).collect()
}

/// The id of a book on a phone: made from its path inside the Documents
/// folder of the app, as iOS moves the folder of an app to another path
/// when the app is updated, and the place reached in a book must stay
pub fn phone_id_of(documents: &Path, path: &Path) -> String {
    let inside = normalize(path)
        .strip_prefix(normalize(documents))
        .map(|inner| {
            inner
                .components()
                .map(|part| part.as_os_str().to_string_lossy().into_owned())
                .collect::<Vec<_>>()
                .join("/")
        })
        .unwrap_or_else(|_| path.to_string_lossy().into_owned());
    id_of(Path::new(&format!("phone:/{inside}")))
}

pub fn is_library_id(value: &str) -> bool {
    value.len() == 32
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// The entries of a folder by name, so a scan always finds them in the same
/// order. A folder that cannot be read (gone, or not allowed) has none
fn entries_of(folder: &Path) -> Vec<fs::DirEntry> {
    let mut entries: Vec<_> = match fs::read_dir(folder) {
        Ok(read) => read.filter_map(Result::ok).collect(),
        Err(_) => Vec::new(),
    };
    entries.sort_by_key(|entry| entry.file_name());
    entries
}

/// Every book under a folder, files and folders named `*.epub` (as Apple
/// Books keeps them) and Kindle files (`*.mobi`, `*.azw3`), into its
/// subfolders but not into a book. Hidden entries and links are left out
pub fn scan_folder(folder: &Path) -> Vec<PathBuf> {
    let mut books = Vec::new();
    for entry in entries_of(folder) {
        let name = entry.file_name();
        if name.as_encoded_bytes().starts_with(b".") {
            continue;
        }
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        let path = entry.path();
        if (is_epub(&name) && (kind.is_file() || kind.is_dir()))
            || (crate::kindle::is_kindle_name(&name) && kind.is_file())
        {
            books.push(path);
        } else if kind.is_dir() {
            books.extend(scan_folder(&path));
        }
    }
    books
}

/// Every file under a folder, by its path inside it (with `/`)
fn files_under(root: &Path, folder: &Path, files: &mut Vec<(String, PathBuf)>) -> io::Result<()> {
    for entry in entries_of(folder) {
        let kind = entry.file_type()?;
        let path = entry.path();
        if kind.is_dir() {
            files_under(root, &path, files)?;
        } else if kind.is_file() {
            let inside = path
                .strip_prefix(root)
                .map_err(io::Error::other)?
                .components()
                .map(|c| c.as_os_str().to_string_lossy())
                .collect::<Vec<_>>()
                .join("/");
            files.push((inside, path));
        }
    }
    Ok(())
}

fn not_a_book(folder: &Path) -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidData,
        format!(
            "{} is not an EPUB book",
            folder.file_name().unwrap_or_default().to_string_lossy()
        ),
    )
}

/// An EPUB kept as a folder (as Apple Books keeps the books added to it)
/// made one file: a zip whose `mimetype` comes first and is not compressed,
/// as the format asks
pub fn zip_epub_folder(folder: &Path) -> io::Result<Vec<u8>> {
    let mut files = Vec::new();
    files_under(folder, folder, &mut files)?;
    if !files
        .iter()
        .any(|(name, _)| name == "META-INF/container.xml")
    {
        return Err(not_a_book(folder));
    }
    // `mimetype` first, the rest in the order found
    files.sort_by_key(|(name, _)| name != "mimetype");
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    for (name, path) in files {
        let method = if name == "mimetype" {
            CompressionMethod::Stored
        } else {
            CompressionMethod::Deflated
        };
        zip.start_file(
            name,
            SimpleFileOptions::default().compression_method(method),
        )
        .map_err(io::Error::other)?;
        zip.write_all(&fs::read(path)?)?;
    }
    Ok(zip.finish().map_err(io::Error::other)?.into_inner())
}

/// The bytes of a book, file or folder
pub fn read_book(path: &Path) -> io::Result<Vec<u8>> {
    if fs::metadata(path)?.is_dir() {
        zip_epub_folder(path)
    } else {
        fs::read(path)
    }
}

/// The largest file of a book the window reads (a chapter, an image)
const MAX_ENTRY: u64 = 256 * 1024 * 1024;

fn no_entry(name: &str) -> io::Error {
    io::Error::new(
        io::ErrorKind::NotFound,
        format!("The book has no file {name}"),
    )
}

/// A book file read as a zip, its directory only
fn open_zip(path: &Path) -> io::Result<ZipArchive<File>> {
    ZipArchive::new(File::open(path)?).map_err(|_| {
        io::Error::new(
            io::ErrorKind::InvalidData,
            "This file is not an EPUB book (it is not a zip)",
        )
    })
}

/// The names of the files of a book, file or folder, from its root
/// (`OEBPS/content.opf`), with no folder; read from the directory at the end
/// of the zip, with none of its bytes
pub fn book_entries(path: &Path) -> io::Result<Vec<String>> {
    if fs::metadata(path)?.is_dir() {
        let mut files = Vec::new();
        files_under(path, path, &mut files)?;
        return Ok(files.into_iter().map(|(name, _)| name).collect());
    }
    let zip = open_zip(path)?;
    Ok(zip
        .file_names()
        .filter(|name| !name.ends_with('/'))
        .map(str::to_owned)
        .collect())
}

/// One file of a book, file or folder, by its name from the root of the
/// book, as `book_entries` names it: the window reads a chapter and its
/// images when it shows them, never the whole book. A folder book answers
/// only the files found under it, so a name cannot reach out of it
pub fn book_entry(path: &Path, name: &str) -> io::Result<Vec<u8>> {
    BookFiles::open(path)?.read(name)
}

/// A book, file or folder, opened once to read several of its files by
/// name, as `book_entry` reads one (the search reads its chapters one after
/// the other): the directory of its zip, or the files found under its
/// folder, are read once
pub enum BookFiles {
    Zip(ZipArchive<File>),
    Folder(Vec<(String, PathBuf)>),
}

impl BookFiles {
    pub fn open(path: &Path) -> io::Result<BookFiles> {
        if fs::metadata(path)?.is_dir() {
            let mut files = Vec::new();
            files_under(path, path, &mut files)?;
            return Ok(BookFiles::Folder(files));
        }
        Ok(BookFiles::Zip(open_zip(path)?))
    }

    /// One file by its name from the root of the book; a folder book
    /// answers only the files found under it
    pub fn read(&mut self, name: &str) -> io::Result<Vec<u8>> {
        match self {
            BookFiles::Folder(files) => {
                let (_, file) = files
                    .iter()
                    .find(|(inside, _)| inside == name)
                    .ok_or_else(|| no_entry(name))?;
                read_capped(File::open(file)?, MAX_ENTRY, name)
            }
            BookFiles::Zip(zip) => {
                let entry = match zip.by_name(name) {
                    Ok(entry) => entry,
                    Err(zip::result::ZipError::FileNotFound) => return Err(no_entry(name)),
                    Err(error) => return Err(io::Error::other(error)),
                };
                read_capped(entry, MAX_ENTRY, name)
            }
        }
    }
}

/// The bytes of one file of a book, refused past `cap`
fn read_capped(reader: impl Read, cap: u64, name: &str) -> io::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    reader.take(cap + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > cap {
        return Err(io::Error::other(format!(
            "The file {name} of the book is too big"
        )));
    }
    Ok(bytes)
}

/// A new file in a folder, never over one there: `book.epub`, then
/// `book 2.epub` (a Kindle book keeps its own extension). The file is made in the same step as the name is found, so
/// another copy at the same time cannot take it
fn create_free(folder: &Path, name: &OsStr) -> io::Result<(PathBuf, File)> {
    let stem = Path::new(name)
        .file_stem()
        .unwrap_or(name)
        .to_string_lossy();
    let extension = Path::new(name)
        .extension()
        .map_or_else(|| "epub".into(), OsStr::to_string_lossy);
    for n in 1.. {
        let candidate = if n == 1 {
            folder.join(name)
        } else {
            folder.join(format!("{stem} {n}.{extension}"))
        };
        match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&candidate)
        {
            Ok(file) => return Ok((candidate, file)),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error),
        }
    }
    unreachable!("a free name is always found")
}

/// Writes the bytes of a book into a new file of a folder, never over a file
/// there. A file that cannot be written whole is taken away again
fn write_free(folder: &Path, name: &OsStr, bytes: &[u8]) -> io::Result<PathBuf> {
    let (target, mut file) = create_free(folder, name)?;
    if let Err(error) = file.write_all(bytes).and_then(|()| file.sync_all()) {
        let _ = fs::remove_file(&target);
        return Err(error);
    }
    Ok(target)
}

/// Copies books into a library folder, never over a file there; a book kept
/// as a folder becomes one file. Only books (`*.epub`, and Kindle books) are
/// copied
pub fn copy_into(folder: &Path, paths: &[PathBuf]) -> io::Result<Vec<PathBuf>> {
    fs::create_dir_all(folder)?;
    let mut copied = Vec::new();
    for path in paths {
        let Some(name) = path.file_name().filter(|name| is_book_name(name)) else {
            continue;
        };
        copied.push(write_free(folder, name, &read_book(path)?)?);
    }
    Ok(copied)
}

pub fn is_book_path(path: &Path) -> bool {
    path.file_name().is_some_and(is_book_name)
}

/// The name of a dropped book as a file name alone (never a path) of an
/// EPUB or a Kindle book
pub fn check_book_name(name: &str) -> io::Result<&OsStr> {
    Path::new(name)
        .file_name()
        .filter(|file_name| *file_name == OsStr::new(name) && is_book_name(file_name))
        .ok_or_else(|| {
            io::Error::new(
                io::ErrorKind::InvalidInput,
                format!("{name} is not the name of an EPUB or Kindle book"),
            )
        })
}

/// Writes a book dropped on the window into a library folder, by the name of
/// its file alone (never a path), never over a file there
pub fn add_bytes(folder: &Path, name: &str, bytes: &[u8]) -> io::Result<PathBuf> {
    let file_name = check_book_name(name)?;
    fs::create_dir_all(folder)?;
    write_free(folder, file_name, bytes)
}

// --- The settings, kept in `library.json`

pub fn default_settings(home: &Path) -> LibrarySettings {
    let books = home.join("Books").to_string_lossy().into_owned();
    LibrarySettings {
        folders: vec![books.clone()],
        add_to: books,
        add_to_drive: true,
    }
}

/// The library of a phone: the Documents folder of the app alone, which
/// takes the books added unless Google Drive is chosen for them and takes
/// them. Of the settings kept (`library.json`), only the choice of Drive
/// counts (chosen at first, as on a computer): iOS moves the Documents
/// folder when the app is updated, so its path is never read back
pub fn phone_settings(raw: Option<&str>, documents: &Path) -> LibrarySettings {
    let add_to_drive = raw
        .and_then(|raw| serde_json::from_str::<Value>(raw).ok())
        .and_then(|value| value.get("addToDrive")?.as_bool())
        .unwrap_or(true);
    let documents = documents.to_string_lossy().into_owned();
    LibrarySettings {
        folders: vec![documents.clone()],
        add_to: documents,
        add_to_drive,
    }
}

/// Whether a library is the one of a phone: the Documents folder alone,
/// which takes the books added. The other changes (a folder added or
/// removed) are refused there
pub fn is_phone_library(settings: &LibrarySettings, documents: &Path) -> bool {
    let documents = documents.to_string_lossy();
    settings.folders == [documents.as_ref()] && settings.add_to == documents
}

/// The settings kept, or the defaults; a broken file falls back too, and so
/// does a library with no folder (one an earlier release left empty), so
/// there is always a folder for the books added. A file of a release before
/// the choice of Drive keeps Drive chosen, as that release added to Drive
/// whenever it was connected
pub fn decode_settings(raw: Option<&str>, home: &Path) -> LibrarySettings {
    let decoded = raw
        .and_then(|raw| serde_json::from_str::<Value>(raw).ok())
        .and_then(|value| {
            let folders = value
                .get("folders")?
                .as_array()?
                .iter()
                .map(|folder| folder.as_str().map(str::to_owned))
                .collect::<Option<Vec<_>>>()?
                .into_iter()
                .filter(|folder| !folder.is_empty())
                .collect::<Vec<_>>();
            let add_to = value.get("addTo")?.as_str()?.to_owned();
            let add_to = if folders.contains(&add_to) {
                add_to
            } else {
                folders.first().cloned().unwrap_or_default()
            };
            let add_to_drive = match value.get("addToDrive") {
                None => true,
                Some(flag) => flag.as_bool()?,
            };
            Some(LibrarySettings {
                folders,
                add_to,
                add_to_drive,
            })
        })
        .filter(|settings| !settings.folders.is_empty());
    decoded.unwrap_or_else(|| default_settings(home))
}

// A phone has no library folder to add (`add_folder`)
#[cfg_attr(mobile, allow(dead_code))]
pub fn with_folder(settings: &LibrarySettings, folder: &str) -> LibrarySettings {
    if settings.folders.iter().any(|f| f == folder) {
        return settings.clone();
    }
    let mut folders = settings.folders.clone();
    folders.push(folder.to_owned());
    LibrarySettings {
        folders,
        ..settings.clone()
    }
}

/// Takes a folder out of the library, never the last one: the library keeps
/// at least one folder, the one books added go to when Drive does not take
/// them
pub fn without_folder(settings: &LibrarySettings, folder: &str) -> LibrarySettings {
    if settings.folders.iter().all(|f| f == folder) {
        return settings.clone();
    }
    let folders: Vec<String> = settings
        .folders
        .iter()
        .filter(|f| *f != folder)
        .cloned()
        .collect();
    let add_to = if settings.add_to == folder {
        folders[0].clone()
    } else {
        settings.add_to.clone()
    };
    LibrarySettings {
        folders,
        add_to,
        add_to_drive: settings.add_to_drive,
    }
}

/// The folder new books go to, if it is one of the library folders. While
/// Drive takes books, the folder takes them instead; while it does not,
/// Drive stays chosen, so connecting it chooses it whatever folder was
/// chosen meanwhile: Drive is chosen whenever it does not take books
pub fn with_add_to(
    settings: &LibrarySettings,
    folder: &str,
    drive_takes_books: bool,
) -> LibrarySettings {
    if settings.folders.iter().any(|f| f == folder) {
        LibrarySettings {
            add_to: folder.to_owned(),
            add_to_drive: settings.add_to_drive && !drive_takes_books,
            ..settings.clone()
        }
    } else {
        settings.clone()
    }
}

/// Google Drive chosen for new books, which it takes while it is connected:
/// chosen by the user, or again once Drive is disconnected, so connecting
/// it chooses it. The folder for new books stays, for when Drive does not
/// take them
pub fn with_add_to_drive(settings: &LibrarySettings) -> LibrarySettings {
    LibrarySettings {
        add_to_drive: true,
        ..settings.clone()
    }
}

// --- A backup file of the window (`reader-ui/sync/backup`)

/// The library a backup file of the ebook reader holds (`library` of its
/// `local`, as the window wrote it): read here from the file the user picked, so the window
/// never names a folder to the app
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BackupLibrary {
    folders: Vec<String>,
    add_to: String,
    add_to_drive: bool,
}

impl BackupLibrary {
    pub fn add_to_drive(&self) -> bool {
        self.add_to_drive
    }
}

/// The library of a backup file, none for a file that is not a backup of
/// the ebook reader or holds none. A file may be edited by hand: only
/// absolute folders are taken, each once, as the folder dialog gives them
pub fn backup_library(raw: &str) -> Option<BackupLibrary> {
    let value = serde_json::from_str::<Value>(raw).ok()?;
    if value.get("backup")?.as_str()? != "ebook-reader" {
        return None;
    }
    let local = value.get("local")?.get("library")?;
    // `/a/` and `/a` are one folder
    let normal = |folder: &str| {
        let path: PathBuf = Path::new(folder).components().collect();
        path.is_absolute()
            .then(|| path.to_string_lossy().into_owned())
    };
    let mut folders: Vec<String> = Vec::new();
    for folder in local.get("folders")?.as_array()? {
        if let Some(folder) = folder.as_str().and_then(normal) {
            if !folders.contains(&folder) {
                folders.push(folder);
            }
        }
    }
    Some(BackupLibrary {
        folders,
        add_to: normal(local.get("addTo")?.as_str()?).unwrap_or_default(),
        add_to_drive: local.get("addToDrive")?.as_bool()?,
    })
}

/// The library with the one of a backup file, as the window takes the rest
/// of the file: with Merge the folders of both, this device choosing where
/// new books go; with Replace the folders of the file and its place for new
/// books. A folder of the file that is not on this computer is left out,
/// and a Replace that would leave no folder keeps the ones here, so the
/// library always has one. Drive stays chosen while it does not take books,
/// so connecting it chooses it (`with_add_to_drive`)
// A phone takes only where new books go (`App::restore_library`)
#[cfg_attr(mobile, allow(dead_code))]
pub fn with_backup(
    settings: &LibrarySettings,
    backup: &BackupLibrary,
    replace: bool,
    drive_takes_books: bool,
    is_folder: impl Fn(&Path) -> bool,
) -> LibrarySettings {
    let found: Vec<&String> = backup
        .folders
        .iter()
        .filter(|folder| is_folder(Path::new(folder)))
        .collect();
    if !replace {
        let mut folders = settings.folders.clone();
        for folder in found {
            if !folders.contains(folder) {
                folders.push(folder.clone());
            }
        }
        return LibrarySettings {
            folders,
            ..settings.clone()
        };
    }
    if found.is_empty() {
        return with_drive_choice(settings, backup.add_to_drive, drive_takes_books);
    }
    let folders: Vec<String> = found.into_iter().cloned().collect();
    let add_to = if folders.contains(&backup.add_to) {
        backup.add_to.clone()
    } else {
        folders[0].clone()
    };
    with_drive_choice(
        &LibrarySettings {
            folders,
            add_to,
            add_to_drive: settings.add_to_drive,
        },
        backup.add_to_drive,
        drive_takes_books,
    )
}

/// The choice of Drive for new books of a backup taken with Replace: a
/// folder chosen only while Drive takes books here, as `with_add_to` keeps it
pub fn with_drive_choice(
    settings: &LibrarySettings,
    add_to_drive: bool,
    drive_takes_books: bool,
) -> LibrarySettings {
    LibrarySettings {
        add_to_drive: add_to_drive || !drive_takes_books,
        ..settings.clone()
    }
}

// --- The scan

fn modified_ms(path: &Path) -> f64 {
    fs::metadata(path)
        .and_then(|meta| meta.modified())
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map_or(0.0, |since| since.as_secs_f64() * 1000.0)
}

/// The subfolders of a library folder a book found under it is in, joined
/// by `/` whatever the system, empty for a book right in it
fn subfolder_of(folder: &Path, book: &Path) -> String {
    book.parent()
        .and_then(|parent| parent.strip_prefix(folder).ok())
        .map(|inner| {
            inner
                .components()
                .map(|part| part.as_os_str().to_string_lossy().into_owned())
                .collect::<Vec<_>>()
                .join("/")
        })
        .unwrap_or_default()
}

/// Every book of every library folder, each once (a folder inside another
/// one counts once, in the inner folder), with the folder it was found in
pub fn scan_library(settings: &LibrarySettings) -> Vec<FoundBook> {
    let mut seen = HashSet::new();
    let mut books = Vec::new();
    // The deepest folders first, so a book in a library folder inside
    // another one is in the inner one, whatever the order of the library
    let mut folders: Vec<&String> = settings.folders.iter().collect();
    folders.sort_by_key(|folder| {
        std::cmp::Reverse(normalize(Path::new(folder.as_str())).components().count())
    });
    for folder in folders {
        for path in scan_folder(Path::new(folder)) {
            let id = id_of(&path);
            if !seen.insert(id.clone()) {
                continue;
            }
            books.push(FoundBook {
                file: LibraryFile {
                    id,
                    file_name: path
                        .file_name()
                        .unwrap_or_default()
                        .to_string_lossy()
                        .into_owned(),
                    folder: folder.clone(),
                    subfolder: subfolder_of(Path::new(folder), &path),
                    modified_at: modified_ms(&path),
                    source: Source::Local,
                    cached: true,
                    imported: false,
                    size: None,
                },
                path,
            });
        }
    }
    books
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;
    use tempfile::TempDir;

    fn write(path: &Path, bytes: &[u8]) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, bytes).unwrap();
    }

    /// A book kept as a folder, as Apple Books keeps the books added to it
    fn folder_book(path: &Path) {
        write(&path.join("mimetype"), b"application/epub+zip");
        write(&path.join("META-INF/container.xml"), b"<container/>");
        write(&path.join("OEBPS/content.opf"), b"<package/>");
    }

    fn names(paths: &[PathBuf], root: &Path) -> Vec<String> {
        paths
            .iter()
            .map(|p| p.strip_prefix(root).unwrap().to_string_lossy().into_owned())
            .collect()
    }

    #[test]
    fn ids_are_the_ones_of_the_electron_release() {
        // Made by the Electron release: the start of the SHA-256 of
        // `resolve(path)`, so the places kept by it are found again
        assert_eq!(
            id_of(Path::new("/Users/reader/Books/Moby Dick.epub")),
            "3fbfc531324635dbec7d027a4fd8553e"
        );
        assert_eq!(
            id_of(Path::new("/Users/reader/Books/./a/../Moby Dick.epub")),
            id_of(Path::new("/Users/reader/Books/Moby Dick.epub"))
        );
        assert_eq!(
            id_of(Path::new("/Users/reader/Books/Été.epub")),
            "5b4229f1191f05e94117a9ea518c1759"
        );
    }

    #[test]
    fn library_ids_are_32_hex_digits() {
        assert!(is_library_id(&id_of(Path::new("/a.epub"))));
        assert!(!is_library_id("../../etc/passwd"));
        assert!(!is_library_id("4AB4BEC0EF45F7E3F0B3BB04C22A7F3F"));
        assert!(!is_library_id("4ab4bec0"));
    }

    #[test]
    fn a_book_on_a_phone_keeps_its_id_when_the_app_folder_moves() {
        let before = Path::new("/var/mobile/Containers/Data/Application/A/Documents");
        let after = Path::new("/var/mobile/Containers/Data/Application/B/Documents");
        let id = phone_id_of(before, &before.join("Shelf/Moby Dick.epub"));
        assert_eq!(id, phone_id_of(after, &after.join("Shelf/Moby Dick.epub")));
        assert!(is_library_id(&id));
        assert_ne!(id, phone_id_of(after, &after.join("Moby Dick.epub")));
    }

    #[test]
    fn scan_finds_books_in_subfolders_but_not_inside_a_book() {
        let dir = TempDir::new().unwrap();
        let root = dir.path();
        write(&root.join("a.epub"), b"a");
        write(&root.join("B.EPUB"), b"b");
        write(&root.join("notes.txt"), b"n");
        write(&root.join(".hidden.epub"), b"h");
        write(&root.join("series/c.epub"), b"c");
        folder_book(&root.join("Apple.epub"));
        write(&root.join("Apple.epub/inner.epub"), b"i");
        assert_eq!(
            names(&scan_folder(root), root),
            ["Apple.epub", "B.EPUB", "a.epub", "series/c.epub"]
        );
    }

    #[test]
    fn scan_of_a_missing_folder_finds_nothing() {
        let dir = TempDir::new().unwrap();
        assert!(scan_folder(&dir.path().join("gone")).is_empty());
    }

    #[test]
    fn scan_of_the_library_counts_a_nested_folder_once() {
        let dir = TempDir::new().unwrap();
        let root = dir.path();
        write(&root.join("a.epub"), b"a");
        write(&root.join("inner/b.epub"), b"b");
        let outer = root.to_string_lossy().into_owned();
        let inner = root.join("inner").to_string_lossy().into_owned();
        let found = scan_library(&LibrarySettings {
            folders: vec![outer.clone(), inner.clone()],
            add_to: outer.clone(),
            add_to_drive: true,
        });
        let files: Vec<_> = found
            .iter()
            .map(|b| (b.file.file_name.as_str(), b.file.folder.as_str()))
            .collect();
        assert_eq!(
            files,
            [("b.epub", inner.as_str()), ("a.epub", outer.as_str())]
        );
        assert_eq!(found[1].file.id, id_of(&root.join("a.epub")));
        assert!(found[1].file.modified_at > 0.0);
    }

    #[test]
    fn scan_of_the_library_gives_a_book_to_the_deepest_library_folder() {
        let dir = TempDir::new().unwrap();
        let root = dir.path();
        write(&root.join("Fiction/Old/b.epub"), b"b");
        let outer = root.to_string_lossy().into_owned();
        let inner = root.join("Fiction").to_string_lossy().into_owned();
        // Whichever order the library lists them in
        for folders in [
            vec![outer.clone(), inner.clone()],
            vec![inner.clone(), outer.clone()],
        ] {
            let found = scan_library(&LibrarySettings {
                folders,
                add_to: outer.clone(),
                add_to_drive: true,
            });
            let places: Vec<_> = found
                .iter()
                .map(|b| (b.file.folder.as_str(), b.file.subfolder.as_str()))
                .collect();
            assert_eq!(places, [(inner.as_str(), "Old")]);
        }
    }

    #[test]
    fn scan_of_the_library_names_the_folder_and_subfolder_of_each_book() {
        let dir = TempDir::new().unwrap();
        let root = dir.path();
        write(&root.join("a/Books/Same.epub"), b"same");
        write(&root.join("a/Books/Fiction/Old/Deep.epub"), b"deep");
        write(&root.join("b/Books/Same.epub"), b"same");
        folder_book(&root.join("b/Books/Apple/Kept.epub"));
        let a = root.join("a/Books").to_string_lossy().into_owned();
        let b = root.join("b/Books").to_string_lossy().into_owned();
        let found = scan_library(&LibrarySettings {
            folders: vec![a.clone(), b.clone()],
            add_to: a.clone(),
            add_to_drive: true,
        });
        let places: Vec<_> = found
            .iter()
            .map(|book| {
                (
                    book.file.file_name.as_str(),
                    book.file.folder.as_str(),
                    book.file.subfolder.as_str(),
                )
            })
            .collect();
        assert_eq!(
            places,
            [
                ("Deep.epub", a.as_str(), "Fiction/Old"),
                ("Same.epub", a.as_str(), ""),
                ("Kept.epub", b.as_str(), "Apple"),
                ("Same.epub", b.as_str(), ""),
            ]
        );
        // Two copies of one book are two books, one in each folder
        assert_ne!(found[1].file.id, found[3].file.id);
    }

    fn sorted(mut names: Vec<String>) -> Vec<String> {
        names.sort();
        names
    }

    #[test]
    fn a_book_file_answers_its_names_and_one_file_at_a_time() {
        let dir = TempDir::new().unwrap();
        let folder = dir.path().join("Apple.epub");
        folder_book(&folder);
        write(&folder.join("OEBPS/c1.xhtml"), b"<p>one</p>");
        let file = dir.path().join("Book.epub");
        fs::write(&file, zip_epub_folder(&folder).unwrap()).unwrap();
        let all = [
            "META-INF/container.xml",
            "OEBPS/c1.xhtml",
            "OEBPS/content.opf",
            "mimetype",
        ];
        let not_zip = dir.path().join("Not.epub");
        fs::write(&not_zip, b"plain text").unwrap();
        assert!(book_entries(&not_zip)
            .unwrap_err()
            .to_string()
            .contains("not a zip"));
        // The same names and files, kept as a file or as a folder
        for book in [&file, &folder] {
            assert_eq!(sorted(book_entries(book).unwrap()), all);
            assert_eq!(book_entry(book, "OEBPS/c1.xhtml").unwrap(), b"<p>one</p>");
            let missing = book_entry(book, "OEBPS/c2.xhtml").unwrap_err();
            assert_eq!(missing.kind(), io::ErrorKind::NotFound);
        }
    }

    #[test]
    fn a_file_of_a_book_past_the_limit_is_refused() {
        assert_eq!(read_capped(&b"12345"[..], 5, "a").unwrap(), b"12345");
        let refused = read_capped(&b"123456"[..], 5, "c1.xhtml").unwrap_err();
        assert!(refused
            .to_string()
            .contains("c1.xhtml of the book is too big"));
    }

    #[test]
    fn a_folder_book_answers_no_file_outside_it() {
        let dir = TempDir::new().unwrap();
        write(&dir.path().join("secret.txt"), b"secret");
        let folder = dir.path().join("Apple.epub");
        folder_book(&folder);
        for name in ["../secret.txt", "/etc/hosts", "OEBPS/../../secret.txt", ""] {
            assert!(book_entry(&folder, name).is_err(), "{name}");
        }
    }

    #[test]
    fn a_folder_book_zips_with_its_mimetype_first_and_stored() {
        let dir = TempDir::new().unwrap();
        let book = dir.path().join("Apple.epub");
        folder_book(&book);
        let bytes = read_book(&book).unwrap();
        let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        let first = zip.by_index(0).unwrap();
        assert_eq!(first.name(), "mimetype");
        assert_eq!(first.compression(), CompressionMethod::Stored);
        drop(first);
        let mut opf = String::new();
        zip.by_name("OEBPS/content.opf")
            .unwrap()
            .read_to_string(&mut opf)
            .unwrap();
        assert_eq!(opf, "<package/>");
    }

    #[test]
    fn the_sample_book_kept_as_a_folder_zips_back_to_a_valid_epub() {
        // The sample book of the tests, unzipped as Apple Books keeps a book
        let dir = TempDir::new().unwrap();
        let book = dir.path().join("Sample.epub");
        let fixture = fs::read(
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../test/fixture/sample-book.epub"),
        )
        .unwrap();
        let mut source = zip::ZipArchive::new(Cursor::new(fixture)).unwrap();
        source.extract(&book).unwrap();
        let bytes = read_book(&book).unwrap();
        // The first local header holds `mimetype`, stored, with no extra
        // field, so its content starts at byte 38, as readers expect
        assert_eq!(&bytes[0..4], b"PK\x03\x04");
        assert_eq!(u16::from_le_bytes([bytes[8], bytes[9]]), 0);
        assert_eq!(u16::from_le_bytes([bytes[28], bytes[29]]), 0);
        assert_eq!(&bytes[30..38], b"mimetype");
        assert_eq!(&bytes[38..58], b"application/epub+zip");
        let zipped = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        assert_eq!(zipped.len(), source.len());
    }

    #[test]
    fn a_folder_without_container_is_not_a_book() {
        let dir = TempDir::new().unwrap();
        write(&dir.path().join("x.epub/mimetype"), b"application/epub+zip");
        assert!(zip_epub_folder(&dir.path().join("x.epub")).is_err());
    }

    #[test]
    fn copy_never_writes_over_a_file() {
        let dir = TempDir::new().unwrap();
        let from = dir.path().join("from");
        let to = dir.path().join("to");
        write(&from.join("book.epub"), b"new");
        write(&from.join("notes.txt"), b"n");
        write(&to.join("book.epub"), b"old");
        folder_book(&from.join("Apple.epub"));
        let copied = copy_into(
            &to,
            &[
                from.join("book.epub"),
                from.join("notes.txt"),
                from.join("book.epub"),
                from.join("Apple.epub"),
            ],
        )
        .unwrap();
        assert_eq!(
            names(&copied, &to),
            ["book 2.epub", "book 3.epub", "Apple.epub"]
        );
        assert_eq!(fs::read(to.join("book.epub")).unwrap(), b"old");
        assert_eq!(fs::read(to.join("book 2.epub")).unwrap(), b"new");
        assert!(to.join("Apple.epub").is_file());
    }

    #[test]
    fn dropped_bytes_are_written_by_file_name_only() {
        let dir = TempDir::new().unwrap();
        let to = dir.path().join("to");
        let path = add_bytes(&to, "book.epub", b"one").unwrap();
        assert_eq!(path, to.join("book.epub"));
        assert_eq!(
            add_bytes(&to, "book.epub", b"two").unwrap(),
            to.join("book 2.epub")
        );
        assert!(add_bytes(&to, "../book.epub", b"x").is_err());
        assert!(add_bytes(&to, "/tmp/book.epub", b"x").is_err());
        assert!(add_bytes(&to, "notes.txt", b"x").is_err());
        assert!(add_bytes(&to, "..", b"x").is_err());
        assert_eq!(fs::read(to.join("book.epub")).unwrap(), b"one");
    }

    #[test]
    fn settings_fall_back_to_the_books_folder() {
        let home = Path::new("/Users/reader");
        let books = LibrarySettings {
            folders: vec!["/Users/reader/Books".into()],
            add_to: "/Users/reader/Books".into(),
            add_to_drive: true,
        };
        assert_eq!(decode_settings(None, home), books);
        assert_eq!(decode_settings(Some("not json"), home), books);
        assert_eq!(
            decode_settings(Some(r#"{"folders":[1],"addTo":""}"#), home),
            books
        );
        assert_eq!(decode_settings(Some(r#"{"folders":[]}"#), home), books);
    }

    #[test]
    fn a_library_with_no_folder_gets_the_books_folder_back() {
        let home = Path::new("/Users/reader");
        assert_eq!(
            decode_settings(Some(r#"{"folders":[],"addTo":""}"#), home),
            default_settings(home)
        );
        assert_eq!(
            decode_settings(Some(r#"{"folders":[],"addTo":"/gone"}"#), home).add_to,
            "/Users/reader/Books"
        );
        assert_eq!(
            decode_settings(Some(r#"{"folders":[""],"addTo":""}"#), home),
            default_settings(home)
        );
    }

    #[test]
    fn settings_keep_add_to_among_the_folders() {
        let home = Path::new("/h");
        assert_eq!(
            decode_settings(Some(r#"{"folders":["/a","/b"],"addTo":"/b"}"#), home),
            LibrarySettings {
                folders: vec!["/a".into(), "/b".into()],
                add_to: "/b".into(),
                add_to_drive: true,
            }
        );
        assert_eq!(
            decode_settings(Some(r#"{"folders":["/a"],"addTo":"/gone"}"#), home).add_to,
            "/a"
        );
    }

    fn backup(folders: &[&str], add_to: &str, add_to_drive: bool) -> BackupLibrary {
        BackupLibrary {
            folders: folders.iter().map(|f| (*f).to_owned()).collect(),
            add_to: add_to.to_owned(),
            add_to_drive,
        }
    }

    #[test]
    fn a_backup_file_gives_its_library_only_for_the_ebook_reader() {
        let file = r#"{"backup":"ebook-reader","format":1,"local":{"library":{"folders":["/a",""],"addTo":"/a","addToDrive":false}}}"#;
        assert_eq!(backup_library(file), Some(backup(&["/a"], "/a", false)));
        // Edited by hand: relative folders left out, each folder once
        let edited = r#"{"backup":"ebook-reader","local":{"library":{"folders":[".","Books","/a/","/a","/b"],"addTo":"/a/","addToDrive":true}}}"#;
        assert_eq!(
            backup_library(edited),
            Some(backup(&["/a", "/b"], "/a", true))
        );
        assert_eq!(
            backup_library(r#"{"backup":"rss-reader","local":{}}"#),
            None
        );
        assert_eq!(backup_library("not json"), None);
    }

    #[test]
    fn a_backup_merges_its_folders_found_here() {
        let here = LibrarySettings {
            folders: vec!["/here".into()],
            add_to: "/here".into(),
            add_to_drive: true,
        };
        let file = backup(&["/kept", "/gone", "/here"], "/kept", false);
        let found = |path: &Path| path != Path::new("/gone");
        assert_eq!(
            with_backup(&here, &file, false, true, found),
            LibrarySettings {
                folders: vec!["/here".into(), "/kept".into()],
                ..here.clone()
            }
        );
        // Replace takes the folders of the file and its place for new books,
        // a folder chosen only while Drive takes books
        assert_eq!(
            with_backup(&here, &file, true, true, found),
            LibrarySettings {
                folders: vec!["/kept".into(), "/here".into()],
                add_to: "/kept".into(),
                add_to_drive: false,
            }
        );
        assert!(with_backup(&here, &file, true, false, found).add_to_drive);
        // No folder of the file here: the library keeps its own
        let gone = backup(&["/gone"], "/gone", true);
        assert_eq!(with_backup(&here, &gone, true, true, found), here);
    }

    #[test]
    fn settings_serialize_as_the_window_reads_them() {
        let settings = LibrarySettings {
            folders: vec!["/a".into()],
            add_to: "/a".into(),
            add_to_drive: true,
        };
        assert_eq!(
            serde_json::to_string(&settings).unwrap(),
            r#"{"folders":["/a"],"addTo":"/a","addToDrive":true}"#
        );
    }

    #[test]
    fn folders_are_added_once_and_removed_with_add_to() {
        let one = LibrarySettings {
            folders: vec!["/a".into()],
            add_to: "/a".into(),
            add_to_drive: true,
        };
        let two = with_folder(&one, "/b");
        assert_eq!(two.folders, ["/a", "/b"]);
        assert_eq!(two.add_to, "/a");
        assert_eq!(with_folder(&two, "/a"), two);
        assert_eq!(with_add_to(&two, "/b", true).add_to, "/b");
        assert_eq!(with_add_to(&two, "/elsewhere", true), two);
        let left = without_folder(&two, "/a");
        assert_eq!(left.folders, ["/b"]);
        assert_eq!(left.add_to, "/b");
        assert_eq!(without_folder(&left, "/elsewhere"), left);
    }

    #[test]
    fn the_last_folder_is_never_removed() {
        let last = LibrarySettings {
            folders: vec!["/b".into()],
            add_to: "/b".into(),
            add_to_drive: true,
        };
        assert_eq!(without_folder(&last, "/b"), last);
    }

    #[test]
    fn the_choice_of_drive_is_kept_and_drive_is_chosen_by_default() {
        let home = Path::new("/h");
        let local = r#"{"folders":["/a"],"addTo":"/a","addToDrive":false}"#;
        assert!(!decode_settings(Some(local), home).add_to_drive);
        let drive = r#"{"folders":["/a"],"addTo":"/a","addToDrive":true}"#;
        assert!(decode_settings(Some(drive), home).add_to_drive);
        // A file of the release before the choice adds to Drive, as it did
        assert!(decode_settings(Some(r#"{"folders":["/a"],"addTo":"/a"}"#), home).add_to_drive);
        assert!(default_settings(home).add_to_drive);
        // A flag that is not a flag is a broken file
        let broken = r#"{"folders":["/a"],"addTo":"/a","addToDrive":"no"}"#;
        assert_eq!(decode_settings(Some(broken), home), default_settings(home));
        // What is saved reads back the same, across a restart
        let saved = with_add_to(&decode_settings(Some(drive), home), "/a", true);
        let raw = serde_json::to_string(&saved).unwrap();
        assert_eq!(decode_settings(Some(&raw), home), saved);
    }

    #[test]
    fn new_books_go_to_the_place_chosen() {
        let two = with_folder(&default_settings(Path::new("/h")), "/b");
        let books = Path::new("/h/Books");
        // Drive chosen takes them while it can
        assert_eq!(two.new_books(true), NewBooks::Drive);
        assert_eq!(two.new_books(false), NewBooks::Folder(books));
        // A folder chosen takes them, Drive connected or not
        let folder = with_add_to(&two, "/b", true);
        assert!(!folder.add_to_drive);
        assert_eq!(folder.new_books(true), NewBooks::Folder(Path::new("/b")));
        assert_eq!(folder.new_books(false), NewBooks::Folder(Path::new("/b")));
        // Choosing Drive again keeps the folder for when it is disconnected
        let drive = with_add_to_drive(&folder);
        assert_eq!(drive.new_books(true), NewBooks::Drive);
        assert_eq!(drive.new_books(false), NewBooks::Folder(Path::new("/b")));
        // A folder that is not in the library changes nothing
        assert_eq!(with_add_to(&drive, "/elsewhere", true), drive);
        // A folder chosen while Drive does not take books leaves Drive
        // chosen for the next connection
        let offline = with_add_to(&two, "/b", false);
        assert_eq!(offline.add_to, "/b");
        assert_eq!(offline.new_books(false), NewBooks::Folder(Path::new("/b")));
        assert_eq!(offline.new_books(true), NewBooks::Drive);
        // Adding or removing a folder keeps the choice of Drive
        assert!(!with_folder(&folder, "/c").add_to_drive);
        assert!(!without_folder(&folder, "/h/Books").add_to_drive);
    }

    #[test]
    fn a_phone_keeps_only_its_choice_of_drive() {
        let documents = Path::new("/var/mobile/A/Documents");
        // Drive is chosen at first, as on a computer
        let first = phone_settings(None, documents);
        assert!(first.add_to_drive);
        assert_eq!(first.new_books(true), NewBooks::Drive);
        assert_eq!(first.new_books(false), NewBooks::Folder(documents));
        assert!(is_phone_library(&first, documents));
        // The Documents folder chosen, kept across a restart
        let local = with_add_to(&first, "/var/mobile/A/Documents", true);
        let raw = serde_json::to_string(&local).unwrap();
        assert_eq!(phone_settings(Some(&raw), documents), local);
        // iOS moved the folder of the app (an update): the choice stays,
        // the folder is the new one
        let moved = Path::new("/var/mobile/B/Documents");
        let after = phone_settings(Some(&raw), moved);
        assert!(!after.add_to_drive);
        assert_eq!(after.new_books(true), NewBooks::Folder(moved));
        // A broken file chooses Drive, and a folder added is not a phone
        // library
        assert!(phone_settings(Some("{"), documents).add_to_drive);
        assert!(!is_phone_library(&with_folder(&first, "/b"), documents));
    }
}
