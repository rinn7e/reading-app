// Copyright (C) 2026 Moremi Vannak
// SPDX-License-Identifier: MIT

//! The download of a book the first time it is read here, shared by the
//! books of Google Drive (`drive.rs`) and the books added from a URL
//! (`web.rs`): one download at a time per book, which every fetch of it
//! joins, hearing its progress, and that one cancel stops; the progress in
//! at most about a hundred steps; the copy written under a name of its own
//! (`.part`) and the parts a download left on its way swept on start.

use std::collections::HashMap;
use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde::Serialize;

/// The size of the pieces a download is read in
pub const CHUNK: usize = 64 * 1024;

/// A book is at most this big
pub const MAX_BOOK: u64 = 512 * 1024 * 1024;

/// Why a fetch ended with no copy: the user cancelled it
/// (`DOWNLOAD_CANCELLED` of `src/shared/api.ts`)
pub const CANCELLED: &str = "The download was cancelled";

/// Hands what `reader` gives to `sink` in pieces of `CHUNK`, refusing more
/// than `cap` bytes with `too_big`; how many came
pub fn pour(
    reader: &mut dyn Read,
    cap: u64,
    too_big: &str,
    sink: &mut dyn FnMut(&[u8]) -> Result<(), String>,
) -> Result<u64, String> {
    let mut buffer = vec![0u8; CHUNK];
    let mut received = 0u64;
    loop {
        let read = match reader.read(&mut buffer) {
            Ok(0) => return Ok(received),
            Ok(read) => read,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(format!("The download stopped ({error})")),
        };
        received += read as u64;
        if received > cap {
            return Err(too_big.to_owned());
        }
        sink(&buffer[..read])?;
    }
}

/// How far the download of a book is: the bytes received, out of its size
/// when known
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub received: u64,
    pub total: Option<u64>,
}

/// The steps a download tells: at the start, then each time about one
/// hundredth more arrived (at least `MIN_STEP`), and at the end, so a book
/// of any size tells at most about a hundred
pub struct Steps {
    total: Option<u64>,
    step: u64,
    received: u64,
    told: u64,
}

/// The smallest step a download tells, a whole size of a piece
const MIN_STEP: u64 = CHUNK as u64;

impl Steps {
    pub fn new(total: Option<u64>) -> Steps {
        Steps {
            total,
            step: total.map_or(1024 * 1024, |total| total / 100).max(MIN_STEP),
            received: 0,
            told: 0,
        }
    }

    fn progress(&self) -> Progress {
        Progress {
            received: self.received,
            total: self.total,
        }
    }

    pub fn start(&self) -> Progress {
        self.progress()
    }

    pub fn add(&mut self, len: usize) -> Option<Progress> {
        self.received += len as u64;
        (self.received - self.told >= self.step).then(|| {
            self.told = self.received;
            self.progress()
        })
    }

    /// The last step, unless it was told already
    pub fn end(&mut self) -> Option<Progress> {
        (self.told != self.received).then(|| {
            self.told = self.received;
            self.progress()
        })
    }
}

/// The fetches of one book at a time: whether one of them downloads it
/// now, how far it is, and the cancel that stops them all
#[derive(Default)]
struct BookDownload {
    shared: Mutex<Running>,
    changed: Condvar,
    cancel: AtomicBool,
}

#[derive(Default)]
struct Running {
    running: bool,
    last: Option<Progress>,
}

/// Ends the download of a book when dropped: no fetch of it runs any more,
/// and the ones waiting for it go on
struct Done<'a>(&'a BookDownload);

impl Drop for Done<'_> {
    fn drop(&mut self) {
        let mut shared = match self.0.shared.lock() {
            Ok(shared) => shared,
            Err(poisoned) => poisoned.into_inner(),
        };
        shared.running = false;
        drop(shared);
        self.0.changed.notify_all();
    }
}

/// Each book being fetched, by its key, shared by every fetch of it: one
/// downloads, the others wait for it, hearing its progress, and take its
/// copy
#[derive(Default)]
pub struct Downloads(Mutex<HashMap<String, Arc<BookDownload>>>);

impl Downloads {
    /// Runs `download` for the book `key`, unless another fetch of it runs
    /// it now: this one then waits for it, telling its progress, and runs
    /// `download` after it (which finds its copy). `download` is given the
    /// cancel of the book and the progress to tell. A cancel (`cancel`)
    /// stops every fetch of it, running or waiting, with `CANCELLED`
    pub fn fetch(
        &self,
        key: &str,
        progress: &mut dyn FnMut(Progress),
        download: impl FnOnce(&AtomicBool, &mut dyn FnMut(Progress)) -> Result<(), String>,
    ) -> Result<(), String> {
        let book = self
            .0
            .lock()
            .unwrap()
            .entry(key.to_owned())
            .or_default()
            .clone();
        let fetched = fetch_with(&book, progress, download);
        // The last fetch of the book takes its record away, and its cancel
        let mut books = self.0.lock().unwrap();
        if Arc::strong_count(&book) == 2 {
            books.remove(key);
        }
        fetched
    }

    /// Whether no book is being fetched
    #[cfg(test)]
    pub fn is_empty(&self) -> bool {
        self.0.lock().unwrap().is_empty()
    }

    /// How many hold the record of a book: its fetches, and this
    #[cfg(test)]
    pub fn fetches(&self, key: &str) -> usize {
        self.0.lock().unwrap().get(key).map_or(0, Arc::strong_count)
    }

    /// Stops the download of a book on its way, if any
    pub fn cancel(&self, key: &str) {
        if let Some(book) = self.0.lock().unwrap().get(key) {
            book.cancel.store(true, Ordering::SeqCst);
        }
    }
}

/// Waits while another fetch of the book downloads it, telling its
/// progress, then runs `download` unless the book was cancelled
fn fetch_with(
    book: &BookDownload,
    progress: &mut dyn FnMut(Progress),
    download: impl FnOnce(&AtomicBool, &mut dyn FnMut(Progress)) -> Result<(), String>,
) -> Result<(), String> {
    {
        let mut shared = book.shared.lock().unwrap();
        let mut told = None;
        while shared.running {
            if shared.last != told {
                told = shared.last;
                if let Some(step) = told {
                    progress(step);
                }
            }
            shared = book.changed.wait(shared).unwrap();
        }
        if let Some(step) = shared.last.filter(|step| Some(*step) != told) {
            progress(step);
        }
        if book.cancel.load(Ordering::SeqCst) {
            return Err(CANCELLED.to_owned());
        }
        shared.running = true;
        shared.last = None;
    }
    // The waiters go on however this fetch ends, a panic included
    let _done = Done(book);
    download(&book.cancel, &mut |step| {
        progress(step);
        book.shared.lock().unwrap().last = Some(step);
        book.changed.notify_all();
    })
}

/// 32 random bytes from the system
pub fn random_bytes() -> io::Result<[u8; 32]> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|error| io::Error::other(error.to_string()))?;
    Ok(bytes)
}

/// A new file in the folder of the copies, under a name of its own, for a
/// copy being written
pub fn part_path(folder: &Path, key: &str) -> io::Result<PathBuf> {
    fs::create_dir_all(folder)?;
    let suffix = URL_SAFE_NO_PAD.encode(random_bytes()?);
    Ok(folder.join(format!("{key}.{suffix}.part")))
}

/// Removes the copies left half written (`.part`) by downloads that never
/// ended, the app quit or stopped on their way: they are not copies, and
/// nothing else would ever take them away. Run on start, before any download
pub fn sweep_parts(folder: &Path) {
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    for path in entries.filter_map(Result::ok).map(|entry| entry.path()) {
        if path.extension().is_some_and(|ext| ext == "part") {
            let _ = fs::remove_file(path);
        }
    }
}

/// Keeps only the copies (`<key>.epub`) of the books `keep` names in
/// `folder`; a copy being written is not one yet
pub fn keep_only(folder: &Path, keep: &[String]) {
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    for entry in entries.filter_map(Result::ok) {
        let path = entry.path();
        if path.extension().is_none_or(|ext| ext != "epub") {
            continue;
        }
        let kept = path
            .file_stem()
            .and_then(|stem| stem.to_str())
            .is_some_and(|stem| keep.iter().any(|key| key == stem));
        if !kept {
            let _ = fs::remove_file(path);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::thread;

    #[test]
    fn a_fetch_joins_the_download_of_its_book_and_a_cancel_stops_both() {
        let downloads = Arc::new(Downloads::default());
        let (started, wait) = mpsc::channel();
        let first = {
            let downloads = Arc::clone(&downloads);
            thread::spawn(move || {
                downloads.fetch("a", &mut |_| {}, |cancel, progress| {
                    progress(Progress {
                        received: 1,
                        total: Some(2),
                    });
                    started.send(()).unwrap();
                    while !cancel.load(Ordering::SeqCst) {
                        thread::yield_now();
                    }
                    Err(CANCELLED.to_owned())
                })
            })
        };
        wait.recv().unwrap();
        let second = {
            let downloads = Arc::clone(&downloads);
            thread::spawn(move || {
                let mut told = Vec::new();
                let fetched = downloads.fetch("a", &mut |step| told.push(step), |_, _| {
                    panic!("a cancelled book is not downloaded again")
                });
                (fetched, told)
            })
        };
        // The second fetch waits on the first one
        while downloads.fetches("a") < 3 {
            thread::yield_now();
        }
        downloads.cancel("a");
        assert_eq!(first.join().unwrap(), Err(CANCELLED.to_owned()));
        let (fetched, told) = second.join().unwrap();
        assert_eq!(fetched, Err(CANCELLED.to_owned()));
        assert_eq!(
            told,
            [Progress {
                received: 1,
                total: Some(2)
            }]
        );
        // The record goes with the last fetch, so the next one starts anew
        assert!(downloads.is_empty());
        assert_eq!(downloads.fetch("a", &mut |_| {}, |_, _| Ok(())), Ok(()));
    }
}
