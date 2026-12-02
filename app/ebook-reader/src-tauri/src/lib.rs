// Copyright (C) 2026 Moremi Vannak
// SPDX-License-Identifier: MIT

//! The ebook reader: one window with the shared reader, and this process,
//! which keeps the library folders and reads the books in them. The window
//! reaches it only through the commands below (`BooksApi` in
//! `src/shared/api.ts`), allowed one by one in `capabilities/default.json`.

mod download;
mod drive;
mod kindle;
mod library;
mod search;
mod web;

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use percent_encoding::percent_decode_str;
use serde::Serialize;
use tauri::ipc::{Channel, InvokeBody, Request, Response};
#[cfg(desktop)]
use tauri::menu::{Menu, MenuItem, Submenu};
use tauri::webview::NewWindowResponse;
use tauri::{
    AppHandle, Manager, RunEvent, State, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use drive::{DriveStatus, DriveStore};
use library::{BackupLibrary, LibraryFile, LibrarySettings, NewBooks, Source};
use web::{WebBook, WebStore};

/// The library as the window sees it: the settings, the books of the library
/// folders, of Google Drive and of the web, never a path of a book, and how
/// Drive is
#[derive(Serialize)]
struct LibraryState {
    settings: LibrarySettings,
    files: Vec<LibraryFile>,
    drive: DriveStatus,
}

struct App {
    /// The data folder of the app, which holds `library.json`
    data: PathBuf,
    home: PathBuf,
    /// On a phone, the Documents folder of the app (shown in the Files app):
    /// the only library folder there, which takes the books added
    documents: Option<PathBuf>,
    /// The path of each book of the last scan, by its id: the only books the
    /// window can read or move to the Trash
    paths: Mutex<HashMap<String, PathBuf>>,
    /// Google Drive as storage for the books, with the token the window
    /// gave from the box of the sync key
    drive: DriveStore,
    /// The books added from a URL, with the list the window gave from the
    /// box of the sync key
    web: WebStore,
    /// The EPUB copies of the Kindle books, converted by the window
    converted: kindle::Converted,
    /// Held while `library.json` is read, changed and written
    settings_lock: Mutex<()>,
    /// The library of the backup file picked last (`open_backup`), which
    /// `restore_library` takes once the window chose Merge or Replace
    backup: Mutex<Option<BackupLibrary>>,
}

type Answer<T> = Result<T, String>;

/// Why a phone refuses a change of the library folders: it chooses only
/// where new books go, its Documents folder or Google Drive
const PHONE_LIBRARY: &str = "On a phone the books are the Documents folder of the app";

fn failed(error: impl ToString) -> String {
    error.to_string()
}

impl App {
    fn settings_path(&self) -> PathBuf {
        self.data.join("library.json")
    }

    fn load_settings(&self) -> LibrarySettings {
        let raw = fs::read_to_string(self.settings_path()).ok();
        match &self.documents {
            Some(documents) => library::phone_settings(raw.as_deref(), documents),
            None => library::decode_settings(raw.as_deref(), &self.home),
        }
    }

    fn save_settings(&self, settings: &LibrarySettings) -> std::io::Result<()> {
        fs::create_dir_all(&self.data)?;
        let json = serde_json::to_string_pretty(settings).map_err(std::io::Error::other)?;
        fs::write(self.settings_path(), json)
    }

    fn scan(&self) -> LibraryState {
        let settings = self.load_settings();
        // The folder new books go to is made when missing (`~/Books` at
        // first, or for a library kept with no folder)
        let _ = fs::create_dir_all(settings.add_to());
        let mut found = library::scan_library(&settings);
        // On a phone the id comes from the path inside the Documents folder,
        // which moves when the app is updated
        if let Some(documents) = &self.documents {
            for book in &mut found {
                book.file.id = library::phone_id_of(documents, &book.path);
            }
        }
        *self.paths.lock().unwrap() = found
            .iter()
            .map(|book| (book.file.id.clone(), book.path.clone()))
            .collect();
        let in_drive = self
            .drive
            .files(drive::LIST_EVERY)
            .into_iter()
            .map(|file| LibraryFile {
                id: drive::book_id(&file.id),
                cached: self.drive.is_cached(&file.id),
                imported: file.imported,
                size: file.size,
                file_name: file.name,
                folder: String::new(),
                subfolder: String::new(),
                modified_at: file.modified_at,
                source: Source::Drive,
            });
        let files: Vec<LibraryFile> = found
            .into_iter()
            .map(|book| book.file)
            .chain(in_drive)
            .chain(self.web.files())
            .collect();
        // The copies of Kindle books that left the library, with their file
        self.converted
            .sweep(&files.iter().map(|file| file.id.clone()).collect());
        LibraryState {
            settings,
            files,
            drive: self.drive.status(),
        }
    }

    /// Copies the books picked (EPUB files and folders, Kindle files) to the place chosen
    /// for new books: uploaded to Google Drive when it is chosen and takes
    /// books, else copied into the folder for new books
    fn add_picked(&self, picked: &[PathBuf]) -> Answer<LibraryState> {
        let settings = self.load_settings();
        match settings.new_books(self.drive.takes_books()) {
            NewBooks::Drive => {
                for path in picked.iter().filter(|path| library::is_book_path(path)) {
                    let name = path.file_name().unwrap_or_default().to_string_lossy();
                    let bytes = library::read_book(path).map_err(failed)?;
                    self.drive.upload(&name, &bytes)?;
                }
            }
            NewBooks::Folder(folder) => {
                if !picked.is_empty() {
                    library::copy_into(folder, picked).map_err(failed)?;
                }
            }
        }
        Ok(self.scan())
    }

    /// Writes a book dropped on the window, by the name of its file, to the
    /// place chosen for new books, as `add_picked`
    fn add_named(&self, name: &str, bytes: &[u8]) -> Answer<LibraryState> {
        let settings = self.load_settings();
        match settings.new_books(self.drive.takes_books()) {
            NewBooks::Drive => {
                library::check_book_name(name).map_err(failed)?;
                self.drive.upload(name, bytes)?;
            }
            NewBooks::Folder(folder) => {
                library::add_bytes(folder, name, bytes).map_err(failed)?;
            }
        }
        Ok(self.scan())
    }

    /// The refresh token of Drive to use, or none once it is disconnected,
    /// here or on another device of the key (`drive_gone`)
    fn use_drive(&self, token: Option<String>) -> Answer<()> {
        let gone = token.is_none();
        self.drive.use_token(token);
        if gone {
            self.drive_gone()?;
        }
        Ok(())
    }

    /// Disconnects Drive (the token revoked at Google), and the folder for
    /// new books takes them again (`drive_gone`)
    fn disconnect_drive(&self, token: Option<&str>) -> Answer<LibraryState> {
        self.drive.disconnect(token);
        self.drive_gone()?;
        Ok(self.scan())
    }

    /// Chooses Google Drive for new books again once it is disconnected, so
    /// connecting it chooses it, and the folder for new books takes them
    /// meanwhile. Written only when it changes
    fn drive_gone(&self) -> Answer<()> {
        let _lock = self.settings_lock.lock().unwrap();
        let settings = self.load_settings();
        let chosen = library::with_add_to_drive(&settings);
        if chosen != settings {
            self.save_settings(&chosen).map_err(failed)?;
        }
        Ok(())
    }

    /// Chooses a library folder for new books. While Drive takes books, the
    /// folder takes them instead; while it does not, Drive stays chosen for
    /// the next connection, so connecting it always chooses it
    fn choose_folder(&self, folder: &str) -> Answer<LibraryState> {
        // Whether Drive takes books is read under the lock: a disconnect
        // clears the token before `drive_gone` takes the lock, so the flag
        // ends true whatever the order
        self.change_settings(|settings| {
            library::with_add_to(settings, folder, self.drive.takes_books())
        })
    }

    fn change_settings(
        &self,
        change: impl FnOnce(&LibrarySettings) -> LibrarySettings,
    ) -> Answer<LibraryState> {
        {
            // One change at a time, so a disconnect that comes through sync
            // (`drive_gone`) never writes over a choice made at that moment
            let _lock = self.settings_lock.lock().unwrap();
            let changed = change(&self.load_settings());
            // A phone chooses only between its Documents folder and Drive
            if let Some(documents) = &self.documents {
                if !library::is_phone_library(&changed, documents) {
                    return Err(PHONE_LIBRARY.to_owned());
                }
            }
            self.save_settings(&changed).map_err(failed)?;
        }
        Ok(self.scan())
    }

    /// Clears what the app keeps for this device, for Log out and Delete
    /// account: the files of Google Drive here (`forget_files`) and the
    /// copies of the books of the web and the EPUB copies of Kindle books,
    /// the library settings back to their
    /// default, as on a first start, then the connection
    /// (`forget_connection`, the token never revoked). The books of the
    /// library folders, the files in Drive and the files on the web stay
    fn reset_device(&self) -> Answer<()> {
        // What may fail first, so a failure leaves Drive in use and the
        // library as it was, as the window keeps its keys when the clearing
        // stops: the copies of Drive, then the settings, then the connection
        self.drive.forget_files().map_err(failed)?;
        self.web.forget_files().map_err(failed)?;
        self.converted.forget_all().map_err(failed)?;
        {
            let _lock = self.settings_lock.lock().unwrap();
            // A phone keeps only where new books go, and reads none as Drive
            if self.documents.is_some() {
                drive::unless_missing(fs::remove_file(self.settings_path())).map_err(failed)?;
            } else {
                self.save_settings(&library::default_settings(&self.home))
                    .map_err(failed)?;
            }
        }
        self.drive.forget_connection();
        self.paths.lock().unwrap().clear();
        Ok(())
    }

    /// The library of the backup file picked last taken here, with Merge or
    /// Replace (`library::with_backup`); a phone keeps its Documents folder
    /// and takes only where new books go, with Replace
    fn restore_library(&self, replace: bool) -> Answer<LibraryState> {
        let Some(backup) = self.backup.lock().unwrap().take() else {
            return Ok(self.scan());
        };
        let takes_books = self.drive.takes_books();
        self.change_settings(|settings| match (&self.documents, replace) {
            (Some(_), false) => settings.clone(),
            (Some(_), true) => {
                library::with_drive_choice(settings, backup.add_to_drive(), takes_books)
            }
            (None, _) => {
                library::with_backup(settings, &backup, replace, takes_books, Path::is_dir)
            }
        })
    }

    fn path_of(&self, id: &str) -> Answer<PathBuf> {
        library::is_library_id(id)
            .then(|| self.paths.lock().unwrap().get(id).cloned())
            .flatten()
            .ok_or_else(|| "This book is not in the library".to_owned())
    }

    /// Where Apple Books keeps the books added to it: with Books in iCloud
    /// on, then on this Mac alone
    fn apple_books_folder(&self) -> Option<PathBuf> {
        [
            "Library/Mobile Documents/iCloud~com~apple~iBooks/Documents",
            "Library/Containers/com.apple.BKAgentService/Data/Documents/iBooks/Books",
        ]
        .into_iter()
        .map(|inside| self.home.join(inside))
        .find(|folder| folder.is_dir())
    }
}

/// The file work of a command, away from the threads that answer the window
async fn blocking<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> Answer<T> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(failed)
}

fn app_of(handle: &AppHandle) -> State<'_, App> {
    handle.state::<App>()
}

#[tauri::command]
async fn library(handle: AppHandle) -> Answer<LibraryState> {
    blocking(move || app_of(&handle).scan()).await
}

/// Asks for EPUB books with the dialog of the system and adds them to the
/// place chosen for new books (`add_picked`). From Apple Books, the dialog
/// opens in its folder
#[tauri::command]
async fn add_books(
    handle: AppHandle,
    window: WebviewWindow,
    from: Option<String>,
) -> Answer<LibraryState> {
    let apple_books = from.as_deref() == Some("apple-books");
    let start = apple_books
        .then(|| app_of(&handle).apple_books_folder())
        .flatten();
    let dialog = handle
        .dialog()
        .file()
        .set_title(if apple_books {
            "Import from Apple Books"
        } else {
            "Add books"
        })
        .add_filter("Books", &["epub", "mobi", "azw3"]);
    // On a phone the document picker of the system, which copies the books
    // picked for the app
    #[cfg(desktop)]
    let dialog = {
        let dialog = dialog.set_parent(&window);
        match start {
            Some(start) => dialog.set_directory(start),
            None => dialog,
        }
    };
    #[cfg(mobile)]
    let _ = (window, start);
    blocking(move || {
        let picked: Vec<PathBuf> = dialog
            .blocking_pick_files()
            .unwrap_or_default()
            .into_iter()
            .filter_map(|file| file.into_path().ok())
            .collect();
        let state = app_of(&handle).add_picked(&picked);
        // The document picker of a phone copied the books picked into the
        // temporary folder of the app, and the library has its own copy now
        #[cfg(mobile)]
        for path in picked_copies(&picked, &std::env::temp_dir()) {
            let _ = delete_book(path);
        }
        state
    })
    .await?
}

/// Writes a book dropped on the window to the place chosen for new books. The
/// bytes come as the body, the name of its file in the `x-file-name` header:
/// the window never names a path
#[tauri::command]
async fn add_book_file(handle: AppHandle, request: Request<'_>) -> Answer<LibraryState> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("not the bytes of a book".to_owned());
    };
    let name = request
        .headers()
        .get("x-file-name")
        .and_then(|value| value.to_str().ok())
        .map(|value| percent_decode_str(value).decode_utf8_lossy().into_owned())
        .ok_or_else(|| "a book with no name".to_owned())?;
    let bytes = bytes.clone();
    blocking(move || app_of(&handle).add_named(&name, &bytes)).await?
}

/// Asks for a folder to add to the library, its books read where they are;
/// from Apple Books, the dialog opens in its folder
#[cfg(desktop)]
#[tauri::command]
async fn add_folder(
    handle: AppHandle,
    window: WebviewWindow,
    from: Option<String>,
) -> Answer<LibraryState> {
    let start = (from.as_deref() == Some("apple-books"))
        .then(|| app_of(&handle).apple_books_folder())
        .flatten();
    let mut dialog = handle
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Add a library folder")
        .set_can_create_directories(true);
    if let Some(start) = start {
        dialog = dialog.set_directory(start);
    }
    blocking(move || {
        let picked = dialog
            .blocking_pick_folder()
            .and_then(|folder| folder.into_path().ok());
        let app = app_of(&handle);
        match picked {
            Some(folder) => {
                let folder = folder.to_string_lossy().into_owned();
                app.change_settings(|settings| library::with_folder(settings, &folder))
            }
            None => Ok(app.scan()),
        }
    })
    .await?
}

/// A phone has no folder dialog: its library is the Documents folder
#[cfg(mobile)]
#[tauri::command]
async fn add_folder(from: Option<String>) -> Answer<LibraryState> {
    let _ = from;
    Err(PHONE_LIBRARY.to_owned())
}

/// Takes a folder out of the library, its files left where they are; the
/// last folder stays (`without_folder`), so an added book always has a place
#[tauri::command]
async fn remove_folder(handle: AppHandle, folder: String) -> Answer<LibraryState> {
    blocking(move || {
        app_of(&handle).change_settings(|settings| library::without_folder(settings, &folder))
    })
    .await?
}

/// Chooses a library folder for new books, also while Drive is connected
#[tauri::command]
async fn set_add_to(handle: AppHandle, folder: String) -> Answer<LibraryState> {
    blocking(move || app_of(&handle).choose_folder(&folder)).await?
}

/// Chooses Google Drive for new books, which it takes while it is connected
#[tauri::command]
async fn set_add_to_drive(handle: AppHandle) -> Answer<LibraryState> {
    blocking(move || app_of(&handle).change_settings(library::with_add_to_drive)).await?
}

/// Downloads a book of Drive or of the web the first time it is read, and
/// keeps it, telling the window how far it is (`download::Progress`) on
/// `on_progress`; a book already here, or of a library folder, needs
/// nothing
#[tauri::command]
async fn download_book(
    handle: AppHandle,
    id: String,
    on_progress: Channel<download::Progress>,
) -> Answer<()> {
    blocking(move || {
        let app = app_of(&handle);
        let mut progress = |progress| {
            let _ = on_progress.send(progress);
        };
        match drive::file_id_of(&id) {
            Some(file_id) => app.drive.fetch(file_id, &mut progress),
            None if web::is_web_id(&id) => app.web.fetch(&id, &mut progress),
            None => app.path_of(&id).map(drop),
        }
    })
    .await?
}

/// Stops the download of a book of Drive or of the web on its way: its
/// `download_book` answers `download::CANCELLED`, and no copy is left
#[tauri::command]
fn cancel_download(handle: AppHandle, id: String) {
    let app = app_of(&handle);
    match drive::file_id_of(&id) {
        Some(file_id) => app.drive.cancel(file_id),
        None => app.web.cancel(&id),
    }
}

/// Adds a book from the `https` address of an EPUB file the user typed:
/// downloaded at once, telling the window how far it is on `on_progress`,
/// and kept only when it is an EPUB book. The book added, for the window to
/// keep in the box of the sync key and give back with its next list, which
/// makes it a book of the library here
#[tauri::command]
async fn add_url_book(
    handle: AppHandle,
    url: String,
    on_progress: Channel<download::Progress>,
) -> Answer<WebBook> {
    blocking(move || {
        app_of(&handle).web.add(&url, &mut |progress| {
            let _ = on_progress.send(progress);
        })
    })
    .await?
}

/// The URL books of the library, from the box of the sync key, and the
/// addresses the window is adding, as the `seq`-th list of the load `load`
/// of the window: the copies of the others are deleted, and a list of the
/// same load older than the last one taken changes nothing
#[tauri::command]
async fn use_web_books(
    handle: AppHandle,
    load: String,
    seq: u64,
    books: Vec<WebBook>,
    adding: Vec<String>,
) -> Answer<()> {
    blocking(move || app_of(&handle).web.use_books(&load, seq, books, adding)).await
}

impl App {
    /// Where a book is read from: its file or folder, the copy of a book of
    /// Drive or of the web once downloaded (`download_book`), or for a
    /// Kindle book its EPUB copy once converted (`kindle::readable`)
    fn readable_path(&self, id: &str) -> Answer<PathBuf> {
        kindle::readable(&self.converted, id, self.original_path(id)?)
    }

    /// The file of a book as it is kept: a Kindle book before its conversion
    fn original_path(&self, id: &str) -> Answer<PathBuf> {
        match drive::file_id_of(id) {
            Some(file_id) if self.drive.has(file_id) && self.drive.is_cached(file_id) => {
                Ok(self.drive.cache_path(file_id))
            }
            Some(_) => Err("This book of Google Drive is not downloaded yet".to_owned()),
            None if web::is_web_id(id) => self.web_copy(id),
            None => self.path_of(id),
        }
    }

    /// The copy of a URL book of the library, once downloaded
    fn web_copy(&self, id: &str) -> Answer<PathBuf> {
        self.web
            .cache_path(id)
            .filter(|path| self.web.has(id) && path.is_file())
            .ok_or_else(|| "This book of the web is not downloaded yet".to_owned())
    }
}

/// The names of the files of a book (`library::book_entries`), so the
/// window reads only the ones it needs
#[tauri::command]
async fn book_entries(handle: AppHandle, id: String) -> Answer<Vec<String>> {
    blocking(move || {
        let path = app_of(&handle).readable_path(&id)?;
        library::book_entries(&path).map_err(failed)
    })
    .await?
}

/// One file of a book by its name (`library::book_entry`), as a binary
/// answer (an `ArrayBuffer` in the window): the window reads a chapter and
/// its images when it shows them, never the whole book
#[tauri::command]
async fn book_entry(handle: AppHandle, id: String, name: String) -> Answer<Response> {
    blocking(move || {
        let path = app_of(&handle).readable_path(&id)?;
        library::book_entry(&path, &name)
            .map(Response::new)
            .map_err(failed)
    })
    .await?
}

/// Searches the text of a book, chapter by chapter (`search::search_chapters`):
/// the chapters found, each with a piece of its text around the first word
/// found. The book is opened once and each chapter read, searched and
/// dropped, so the window never holds the book, nor the app more than one
/// chapter of it
#[tauri::command]
async fn search_book(
    handle: AppHandle,
    id: String,
    chapters: Vec<String>,
    words: Vec<String>,
) -> Answer<Vec<search::ChapterFound>> {
    blocking(move || {
        let path = app_of(&handle).readable_path(&id)?;
        let mut book = library::BookFiles::open(&path).map_err(failed)?;
        Ok(search::search_chapters(
            |name| book.read(name),
            &chapters,
            &words,
        ))
    })
    .await?
}

/// The whole file of a Kindle book with no DRM, for the window to convert
/// (`kindle::read_kindle`): its file, or its copy of Drive or of the web
#[tauri::command]
async fn book_original(handle: AppHandle, id: String) -> Answer<Response> {
    blocking(move || {
        let app = app_of(&handle);
        let path = app.original_path(&id)?;
        app.converted.read(&id, &path).map(Response::new)
    })
    .await?
}

/// Keeps the EPUB the window converted from a Kindle book, as the body,
/// with the id of the book and the version of the converter in the
/// `x-book-id` and `x-converter` headers: refused from another version of
/// the converter, for a book that is not a Kindle book or has DRM, and for
/// bytes that are not an EPUB book
#[tauri::command]
async fn keep_converted(handle: AppHandle, request: Request<'_>) -> Answer<()> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("not the bytes of a book".to_owned());
    };
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
            .map(|value| percent_decode_str(value).decode_utf8_lossy().into_owned())
    };
    let id = header("x-book-id").ok_or_else(|| "a book with no id".to_owned())?;
    if header("x-converter").as_deref() != Some(&kindle::CONVERTER_VERSION.to_string()) {
        return Err("This book was converted by another version of the app".to_owned());
    }
    let bytes = bytes.clone();
    blocking(move || app_of(&handle).keep_converted(&id, &bytes)).await?
}

impl App {
    fn keep_converted(&self, id: &str, epub: &[u8]) -> Answer<()> {
        let original = self.original_path(id)?;
        if !kindle::is_kindle_file(&original) {
            return Err("This book is not a Kindle book".to_owned());
        }
        if kindle::has_drm(&original).map_err(failed)? {
            return Err(kindle::KINDLE_DRM.to_owned());
        }
        self.converted.keep(id, epub)
    }
}

/// The full path of a book, file or folder, for a reference to it that an
/// agent with the files of this computer can follow (Copy reference). The
/// window asks it only when the reader copies one; the window never names a
/// path itself
#[tauri::command]
async fn book_path(handle: AppHandle, id: String) -> Answer<BookPath> {
    blocking(move || {
        let app = app_of(&handle);
        let path = match drive::file_id_of(&id) {
            // The copy of this device, once the book was read
            Some(file_id) if app.drive.is_cached(file_id) => app.drive.cache_path(file_id),
            Some(_) => {
                return Err("This book of Google Drive is not on this computer yet".to_owned())
            }
            None if web::is_web_id(&id) => app.web_copy(&id)?,
            None => app.path_of(&id)?,
        };
        // A Kindle book is read from its EPUB copy, which the reference names
        let path = kindle::readable(&app.converted, &id, path)?;
        Ok(BookPath {
            is_folder: path.is_dir(),
            path: path.display().to_string(),
        })
    })
    .await?
}

/// Where a book is, and whether it is a folder (as Apple Books keeps the
/// books added to it) rather than one EPUB file
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BookPath {
    path: String,
    is_folder: bool,
}

/// Moves the file of a book to the Trash, or a book of Drive to the trash
/// of Drive, which removes it on every device. A URL book leaves the
/// library through the list the window gives (`use_web_books`), never here
#[tauri::command]
async fn trash_book(handle: AppHandle, id: String) -> Answer<LibraryState> {
    blocking(move || {
        let app = app_of(&handle);
        if let Some(file_id) = drive::file_id_of(&id) {
            app.drive.trash(file_id)?;
            return Ok(app.scan());
        }
        let path = app.path_of(&id)?;
        remove_book(&path).map_err(failed)?;
        Ok(app.scan())
    })
    .await?
}

/// The refresh token of Google Drive to use, from the box of the sync key,
/// or none when Drive is not connected (here or on another device of the
/// key), which chooses Drive for new books again (`drive_gone`)
#[tauri::command]
async fn drive_use(handle: AppHandle, token: Option<String>) -> Answer<()> {
    blocking(move || app_of(&handle).use_drive(token)).await?
}

/// Connects Google Drive in the browser, and answers the refresh token for
/// the window to keep in the box of the sync key, with the email of its
/// account
#[tauri::command]
async fn drive_connect(handle: AppHandle) -> Answer<drive::Connected> {
    blocking(move || {
        let opener = handle.clone();
        app_of(&handle)
            .drive
            .connect(|url| opener.opener().open_url(url, None::<&str>).map_err(failed))
    })
    .await?
}

/// Imports books from anywhere in the Drive connected: the Google Picker
/// opens in the browser, and the books picked join the library where they
/// are in Drive. Answers what the import did; the window then asks for the
/// library, as scans it asked meanwhile (the user was in the browser) were
/// answered before the books joined
#[tauri::command]
async fn drive_import(handle: AppHandle) -> Answer<drive::Imported> {
    blocking(move || {
        let opener = handle.clone();
        app_of(&handle)
            .drive
            .import(|url| opener.opener().open_url(url, None::<&str>).map_err(failed))
    })
    .await?
}

/// The email of the Google account of a refresh token, while the app uses
/// that token, for the window to keep with a connection made before the
/// email was asked
#[tauri::command]
async fn drive_email(handle: AppHandle, token: String) -> Answer<Option<String>> {
    blocking(move || app_of(&handle).drive.email_for(&token)).await
}

/// Disconnects Google Drive: the token is revoked at Google, so every
/// device of the key stops using it, and the folder for new books takes
/// them again (`drive_gone`)
#[tauri::command]
async fn drive_disconnect(handle: AppHandle, token: Option<String>) -> Answer<LibraryState> {
    blocking(move || app_of(&handle).disconnect_drive(token.as_deref())).await?
}

/// Log out and Delete account: clears what the app keeps
/// here (`App::reset_device`); the window then clears its own keys and
/// starts again as new
#[tauri::command]
async fn reset_device(handle: AppHandle) -> Answer<()> {
    blocking(move || app_of(&handle).reset_device()).await?
}

/// The largest backup file read: the places of thousands of books fit in
/// far less
const BACKUP_MAX_BYTES: u64 = 20 * 1024 * 1024;

/// The text of a backup file, refused past `max` bytes (or not UTF-8)
fn read_backup(path: &Path, max: u64) -> std::io::Result<String> {
    if fs::metadata(path)?.len() > max {
        return Err(std::io::Error::other(
            "This file is too large to be a backup",
        ));
    }
    fs::read_to_string(path)
}

/// Saves a backup file the window wrote (`reader-ui/sync/backup`) where the
/// user picks with the save dialog of the system: whether it was saved
#[cfg(desktop)]
#[tauri::command]
async fn save_backup(
    handle: AppHandle,
    window: WebviewWindow,
    file_name: String,
    text: String,
) -> Answer<bool> {
    let dialog = handle
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Export a backup")
        .set_file_name(&file_name)
        .add_filter("Backup", &["json"]);
    blocking(move || {
        match dialog
            .blocking_save_file()
            .and_then(|file| file.into_path().ok())
        {
            Some(path) => fs::write(path, text).map(|()| true).map_err(failed),
            None => Ok(false),
        }
    })
    .await?
}

/// A phone hands the file to the share sheet of the system from the window
#[cfg(mobile)]
#[tauri::command]
async fn save_backup(file_name: String, text: String) -> Answer<bool> {
    let _ = (file_name, text);
    Err("On a phone a backup goes to the share sheet".to_owned())
}

/// Asks for a backup file with the open dialog of the system (the document
/// picker on a phone) and answers its text for the window to read, none
/// when nothing was picked. The library it holds is kept for
/// `restore_library`, so the window never names a folder
#[tauri::command]
async fn open_backup(handle: AppHandle, window: WebviewWindow) -> Answer<Option<String>> {
    let dialog = handle
        .dialog()
        .file()
        .set_title("Import a backup")
        .add_filter("Backup", &["json"]);
    #[cfg(desktop)]
    let dialog = dialog.set_parent(&window);
    #[cfg(mobile)]
    let _ = window;
    // A file picked before is never taken once another pick is asked for,
    // whatever this one gives
    *app_of(&handle).backup.lock().unwrap() = None;
    blocking(move || {
        let Some(path) = dialog
            .blocking_pick_file()
            .and_then(|file| file.into_path().ok())
        else {
            return Ok(None);
        };
        let read = read_backup(&path, BACKUP_MAX_BYTES);
        // The document picker of a phone copied the file into the
        // temporary folder of the app
        #[cfg(mobile)]
        for copy in picked_copies(std::slice::from_ref(&path), &std::env::temp_dir()) {
            let _ = fs::remove_file(copy);
        }
        let text = read.map_err(failed)?;
        *app_of(&handle).backup.lock().unwrap() = library::backup_library(&text);
        Ok(Some(text))
    })
    .await?
}

/// Takes the library of the backup file picked last, with Merge or Replace,
/// once the window took the rest of the file
#[tauri::command]
async fn restore_library(handle: AppHandle, replace: bool) -> Answer<LibraryState> {
    blocking(move || app_of(&handle).restore_library(replace)).await?
}

/// A book of a library folder moved to Google Drive: uploaded, then its file
/// moved to the Trash (deleted on a phone, `remove_book`), and its new id,
/// which the window moves its place to. A file that could not be removed
/// stays where it is, said in `trash_error`: the book is in Drive all the
/// same
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MovedToDrive {
    state: LibraryState,
    id: String,
    trash_error: Option<String>,
}

#[tauri::command]
async fn move_to_drive(handle: AppHandle, id: String) -> Answer<MovedToDrive> {
    blocking(move || {
        let app = app_of(&handle);
        let path = app.path_of(&id)?;
        // A Kindle book goes as it is, with its own extension
        let name = path.file_name().unwrap_or_default().to_string_lossy();
        let bytes = library::read_book(&path).map_err(failed)?;
        let file = app.drive.upload(&name, &bytes)?;
        let trash_error = remove_book(&path).err().map(failed);
        Ok(MovedToDrive {
            state: app.scan(),
            id: drive::book_id(&file.id),
            trash_error,
        })
    })
    .await?
}

/// Moves the file or folder of a book to the Trash; a phone, which has no
/// Trash, deletes it
#[cfg(desktop)]
fn remove_book(path: &Path) -> Result<(), trash::Error> {
    #[allow(unused_mut)]
    let mut trash = trash::TrashContext::default();
    // The way of the file manager of macOS, which asks no permission to
    // control Finder
    #[cfg(target_os = "macos")]
    {
        use trash::macos::{DeleteMethod, TrashContextExtMacos};
        trash.set_delete_method(DeleteMethod::NsFileManager);
    }
    trash.delete(path)
}

#[cfg(mobile)]
use delete_book as remove_book;

/// The books picked that are copies the document picker of a phone made
/// in the temporary folder of the app: only those may be deleted after
/// the add, never a book picked where it is
#[cfg_attr(desktop, allow(dead_code))]
fn picked_copies<'a>(picked: &'a [PathBuf], temp: &'a Path) -> impl Iterator<Item = &'a PathBuf> {
    picked.iter().filter(move |path| path.starts_with(temp))
}

/// Deletes the file or folder of a book, for good
#[cfg_attr(desktop, allow(dead_code))]
fn delete_book(path: &Path) -> std::io::Result<()> {
    if path.is_dir() {
        fs::remove_dir_all(path)
    } else {
        fs::remove_file(path)
    }
}

fn is_web_link(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https")
}

/// The page of the app itself: the dev server in `tauri dev`, the bundled
/// files otherwise, at the origin of the platform (`tauri://localhost` on
/// macOS, Linux and iOS, `http://tauri.localhost` on Windows and Android)
fn is_own_page(url: &Url, dev_url: Option<&Url>) -> bool {
    is_own_page_of(url, dev_url, cfg!(mobile))
}

fn is_own_page_of(url: &Url, dev_url: Option<&Url>, phone: bool) -> bool {
    match dev_url {
        // On a phone `tauri dev` serves the dev server at the origin of the
        // bundled files
        Some(dev) => url.origin() == dev.origin() || (phone && is_bundled_page(url)),
        None => is_bundled_page(url),
    }
}

fn is_bundled_page(url: &Url) -> bool {
    if cfg!(any(windows, target_os = "android")) {
        matches!(url.scheme(), "http" | "https") && url.host_str() == Some("tauri.localhost")
    } else {
        url.scheme() == "tauri" && url.host_str() == Some("localhost")
    }
}

/// Google Drive as this build reaches it: Google with the OAuth client of
/// the build, or in a debug build a fake server
/// (`EBOOK_READER_GOOGLE_URL`, `script/fake-google.ts`), to try Drive with
/// no Google project
fn drive_store(data: PathBuf) -> DriveStore {
    let store = reached_drive(data);
    // A phone takes no answer of Google on a loopback address: it uses the
    // connection the sync key brings, made on a computer
    if cfg!(mobile) {
        store.without_loopback()
    } else {
        store
    }
}

fn reached_drive(data: PathBuf) -> DriveStore {
    let client = drive::OAuthClient::from_build();
    let picker = drive::PickerKeys::from_build();
    #[cfg(debug_assertions)]
    if let Some(base) = fake_google_url() {
        return DriveStore::new(
            data,
            Box::new(drive::Network::new()),
            drive::Endpoints::at(&base),
            client.or_else(|| drive::OAuthClient::of(Some("fake-client"), None)),
        )
        .with_picker(picker.or_else(|| drive::PickerKeys::of(Some("fake-key"), Some("0"))));
    }
    DriveStore::new(
        data,
        Box::new(drive::Network::new()),
        drive::Endpoints::google(),
        client,
    )
    .with_picker(picker)
}

/// The fake Google server of a debug build: from the environment of the
/// app, or on a phone, whose app is started with none, from the one of
/// the build
#[cfg(debug_assertions)]
fn fake_google_url() -> Option<String> {
    std::env::var("EBOOK_READER_GOOGLE_URL")
        .ok()
        .or_else(|| {
            option_env!("EBOOK_READER_GOOGLE_URL")
                .filter(|_| cfg!(mobile))
                .map(str::to_owned)
        })
        .filter(|base| !base.is_empty())
}

/// The data folder of the app; a debug build takes another one from
/// `EBOOK_READER_DATA_DIR`, to try the app with sample books
fn data_folder(handle: &AppHandle) -> tauri::Result<PathBuf> {
    #[cfg(debug_assertions)]
    if let Some(folder) = std::env::var_os("EBOOK_READER_DATA_DIR") {
        return Ok(PathBuf::from(folder));
    }
    handle.path().app_data_dir()
}

// Where the window buttons of macOS go, from the top left corner of the
// window: centred in the 40 pixels of the top bar of the page above its
// border (`TITLE_BAR` in `src/renderer/app.ts`), whose left inset leaves
// them room (as much room after them as before). The y as tao reads it is
// not the top of the buttons: 22 puts their middle 20 pixels down
// (measured on macOS 26)
#[cfg(target_os = "macos")]
const TRAFFIC_LIGHTS_X: f64 = 14.0;
#[cfg(target_os = "macos")]
const TRAFFIC_LIGHTS_Y: f64 = 22.0;

/// The window of the reader, whose links never open inside it: web links
/// go to the browser, anything else nowhere
fn guarded_window(handle: &AppHandle) -> WebviewWindowBuilder<'_, tauri::Wry, AppHandle> {
    let dev_url = handle
        .config()
        .build
        .dev_url
        .clone()
        .filter(|_| tauri::is_dev());
    let opener = handle.clone();
    let navigator = handle.clone();
    WebviewWindowBuilder::new(handle, "main", WebviewUrl::default())
        .on_new_window(move |url, _features| {
            if is_web_link(&url) {
                let _ = opener.opener().open_url(url.as_str(), None::<&str>);
            }
            NewWindowResponse::Deny
        })
        .on_navigation(move |url| {
            if is_own_page(url, dev_url.as_ref()) {
                return true;
            }
            if is_web_link(url) {
                let _ = navigator.opener().open_url(url.as_str(), None::<&str>);
            }
            false
        })
}

/// The window on a desktop; a phone takes it as it is, the whole screen
/// with no title
fn create_window(handle: &AppHandle) -> tauri::Result<WebviewWindow> {
    let builder = guarded_window(handle);
    #[cfg(desktop)]
    let builder = builder
        .title("R7E Ebook Reader")
        // The title of the window follows the title of the page, which
        // names the profile of this reader (`pageTitle`)
        .on_document_title_changed(|window, title| {
            let _ = window.set_title(&title);
        })
        .inner_size(1440.0, 900.0)
        .min_inner_size(900.0, 560.0)
        // Books dropped on the window reach the page as files and folders
        // (`readDropped`), which sends their bytes, never their paths. The
        // drop handler of Tauri stays off: it would take every drag over the
        // window, the drags of the panels of the page too
        .disable_drag_drop_handler();
    // A debug build with another data folder keeps its localStorage apart
    // too (macOS 14 and later), so a try with sample books leaves the places
    // of the real library alone
    #[cfg(all(debug_assertions, target_os = "macos"))]
    let builder = match std::env::var_os("EBOOK_READER_DATA_DIR") {
        Some(folder) => {
            use sha2::{Digest, Sha256};
            let digest = Sha256::digest(folder.as_encoded_bytes());
            let mut id = [0u8; 16];
            id.copy_from_slice(&digest[..16]);
            builder.data_store_identifier(id)
        }
        None => builder,
    };
    // On macOS the top bar of the page is the title bar: the window
    // buttons sit inside it (`titleBar` of `topBarView`, with the same
    // height), and its empty parts move the window
    #[cfg(target_os = "macos")]
    let builder = builder
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true)
        .traffic_light_position(tauri::LogicalPosition::new(
            TRAFFIC_LIGHTS_X,
            TRAFFIC_LIGHTS_Y,
        ));
    builder.build()
}

/// The menu of the system, with Reload (Command R) first in its View menu,
/// as the app had under Electron: the window opens again at the place of its
/// URL. Where the menu has no View menu (outside macOS), one is added. A
/// phone has no menu
#[cfg(desktop)]
fn menu_with_reload<R: tauri::Runtime>(handle: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let menu = Menu::default(handle)?;
    let reload = MenuItem::with_id(handle, "reload", "Reload", true, Some("CmdOrCtrl+R"))?;
    for item in menu.items()? {
        if let Some(submenu) = item.as_submenu() {
            if submenu.text()? == "View" {
                submenu.insert(&reload, 0)?;
                return Ok(menu);
            }
        }
    }
    // Before the Window menu, where a View menu goes
    let view = Submenu::with_items(handle, "View", true, &[&reload])?;
    let items = menu.items()?;
    let window_at = items.iter().position(|item| {
        item.as_submenu()
            .is_some_and(|submenu| submenu.text().is_ok_and(|text| text == "Window"))
    });
    match window_at {
        Some(at) => menu.insert(&view, at)?,
        None => menu.append(&view)?,
    }
    Ok(menu)
}

/// On macOS the app stays open with its window closed, as Mac apps do, and
/// the Dock opens the window again
fn on_run_event(handle: &AppHandle, event: RunEvent) {
    #[cfg(target_os = "macos")]
    match event {
        RunEvent::ExitRequested {
            code: None, api, ..
        } => api.prevent_exit(),
        RunEvent::Reopen {
            has_visible_windows: false,
            ..
        } if handle.get_webview_window("main").is_none() => {
            let _ = create_window(handle);
        }
        _ => {}
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (handle, event);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init());
    #[cfg(desktop)]
    let builder = builder
        .menu(menu_with_reload)
        .on_menu_event(|handle, event| {
            if event.id() == "reload" {
                if let Some(window) = handle.get_webview_window("main") {
                    let _ = window.reload();
                }
            }
        });
    builder
        .setup(|app| {
            let handle = app.handle();
            let data = data_folder(handle)?;
            #[cfg(desktop)]
            let documents = None;
            #[cfg(mobile)]
            let documents = Some(handle.path().document_dir()?);
            let state = App {
                drive: drive_store(data.clone()),
                web: WebStore::new(data.clone(), Box::new(web::Network::new())),
                converted: kindle::Converted::new(&data),
                data,
                home: handle.path().home_dir()?,
                documents,
                paths: Mutex::new(HashMap::new()),
                settings_lock: Mutex::new(()),
                backup: Mutex::new(None),
            };
            // The first run starts with `~/Books`, kept so it shows in the
            // settings; a phone needs none, its library being Documents
            if state.documents.is_none() && !state.settings_path().exists() {
                state.save_settings(&library::default_settings(&state.home))?;
            }
            app.manage(state);
            create_window(handle)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            library,
            add_books,
            add_book_file,
            add_folder,
            remove_folder,
            set_add_to,
            set_add_to_drive,
            download_book,
            cancel_download,
            book_entries,
            book_entry,
            search_book,
            book_original,
            keep_converted,
            book_path,
            trash_book,
            drive_use,
            drive_connect,
            drive_disconnect,
            drive_import,
            drive_email,
            move_to_drive,
            reset_device,
            save_backup,
            open_backup,
            restore_library,
            add_url_book,
            use_web_books,
        ])
        .build(tauri::generate_context!())
        .expect("the ebook reader could not start")
        .run(on_run_event);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_page_of_the_app_stays_in_the_window() {
        let url = |s: &str| Url::parse(s).unwrap();
        let dev = url("http://localhost:5180/");
        assert!(is_own_page(
            &url("http://localhost:5180/?book=x"),
            Some(&dev)
        ));
        assert!(!is_own_page(&url("http://localhost:5181/"), Some(&dev)));
        assert!(!is_own_page(&url("https://example.com/"), Some(&dev)));
        assert!(!is_own_page(&url("https://example.com/"), None));
        assert!(!is_own_page(&url("file:///etc/passwd"), None));
        assert!(!is_own_page(&url("tauri://elsewhere/"), None));
        // The bundled page has one origin a platform: a book cannot take the
        // window to the other one (anything answering on loopback port 80)
        let windows = cfg!(any(windows, target_os = "android"));
        assert_eq!(
            is_own_page(&url("tauri://localhost/index.html"), None),
            !windows
        );
        assert_eq!(is_own_page(&url("http://tauri.localhost/x"), None), windows);
    }

    #[test]
    fn on_a_phone_the_dev_page_comes_at_the_bundled_origin() {
        let url = |s: &str| Url::parse(s).unwrap();
        let dev = url("http://localhost:5311/");
        let bundled = if cfg!(any(windows, target_os = "android")) {
            url("http://tauri.localhost/?book=x")
        } else {
            url("tauri://localhost/?book=x")
        };
        assert!(is_own_page_of(&bundled, Some(&dev), true));
        assert!(!is_own_page_of(&bundled, Some(&dev), false));
        assert!(is_own_page_of(
            &url("http://localhost:5311/"),
            Some(&dev),
            true
        ));
        assert!(!is_own_page_of(
            &url("https://example.com/"),
            Some(&dev),
            true
        ));
    }

    #[test]
    fn only_the_copies_of_the_picker_are_deleted_after_an_add() {
        let temp = Path::new("/var/mobile/Containers/Data/Application/A/tmp");
        let picked = [
            temp.join("technology.rinn7e.ebook-reader-Inbox/Book.epub"),
            PathBuf::from("/var/mobile/Containers/Data/Application/A/Documents/Kept.epub"),
            PathBuf::from("/var/mobile/Containers/Data/Application/A/tmpfile.epub"),
        ];
        let copies: Vec<_> = picked_copies(&picked, temp).collect();
        assert_eq!(copies, [&picked[0]]);
    }

    #[test]
    fn deleting_a_book_takes_a_file_or_a_folder() {
        let dir = TempDir::new().unwrap();
        let file = dir.path().join("Book.epub");
        fs::write(&file, b"b").unwrap();
        let folder = dir.path().join("Folder.epub");
        fs::create_dir_all(folder.join("OEBPS")).unwrap();
        fs::write(folder.join("OEBPS/a.xhtml"), b"a").unwrap();
        delete_book(&file).unwrap();
        delete_book(&folder).unwrap();
        assert!(!file.exists());
        assert!(!folder.exists());
    }

    use drive::fake::FakeDrive;
    use std::time::Duration;
    use tempfile::TempDir;

    /// The app with its data and home in a scratch folder, and Drive
    /// connected to a fake Drive
    fn app_with_drive(dir: &TempDir, drive: &FakeDrive) -> App {
        let store = DriveStore::new(
            dir.path().join("data"),
            Box::new(drive.clone()),
            drive::Endpoints::at("http://fake"),
            drive::OAuthClient::of(Some("client-id"), None),
        );
        store.use_token(Some("r".into()));
        App {
            data: dir.path().join("data"),
            home: dir.path().join("home"),
            paths: Mutex::new(HashMap::new()),
            drive: store,
            web: WebStore::new(
                dir.path().join("data"),
                Box::new(web::fake::FakeWeb::default()),
            ),
            converted: kindle::Converted::new(&dir.path().join("data")),
            documents: None,
            settings_lock: Mutex::new(()),
            backup: Mutex::new(None),
        }
    }

    fn uploaded(drive: &FakeDrive) -> Vec<String> {
        let state = drive.0.lock().unwrap();
        state
            .files
            .iter()
            .filter(|(_, file)| !file.folder)
            .map(|(_, file)| file.name.clone())
            .collect()
    }

    fn local(state: &LibraryState) -> Vec<&str> {
        state
            .files
            .iter()
            .filter(|file| file.source == Source::Local)
            .map(|file| file.file_name.as_str())
            .collect()
    }

    /// The bytes of an EPUB zip with these files
    fn zip_of(files: &[(&str, &[u8])]) -> Vec<u8> {
        use std::io::Write;
        let mut zip = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        for (name, bytes) in files {
            zip.start_file(*name, zip::write::SimpleFileOptions::default())
                .unwrap();
            zip.write_all(bytes).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }

    #[test]
    fn a_book_is_read_one_file_at_a_time_once_here() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let app = app_with_drive(&dir, &drive);
        let book = zip_of(&[("mimetype", b"application/epub+zip"), ("c1.xhtml", b"one")]);
        // A book of a library folder, found by a scan
        let books = dir.path().join("home/Books");
        fs::create_dir_all(&books).unwrap();
        fs::write(books.join("Here.epub"), &book).unwrap();
        // A book of Drive, read only once downloaded
        let state = app.add_named("Cloud.epub", &book).unwrap();
        let cloud = state
            .files
            .iter()
            .find(|f| f.source == Source::Drive)
            .unwrap();
        assert_eq!(cloud.size, Some(book.len() as u64));
        let file_id = drive::file_id_of(&cloud.id).unwrap().to_owned();
        fs::remove_file(app.drive.cache_path(&file_id)).unwrap();
        assert!(app.readable_path(&cloud.id).is_err());
        app.drive.fetch(&file_id, &mut |_| {}).unwrap();
        let state = app.scan();
        let here = state
            .files
            .iter()
            .find(|f| f.file_name == "Here.epub")
            .unwrap();
        for id in [&here.id, &cloud.id] {
            let path = app.readable_path(id).unwrap();
            assert_eq!(
                library::book_entries(&path).unwrap(),
                ["mimetype", "c1.xhtml"]
            );
            assert_eq!(library::book_entry(&path, "c1.xhtml").unwrap(), b"one");
        }
        // Nothing else of the computer
        assert!(app.readable_path("not-a-book").is_err());
    }

    fn kindle_fixture(name: &str) -> Vec<u8> {
        fs::read(
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../../../package/reader-ui/test/fixture/kindle")
                .join(name),
        )
        .unwrap()
    }

    /// An EPUB as the converter writes it: its stored `mimetype` first
    fn converted_epub() -> Vec<u8> {
        use std::io::Write;
        let mut zip = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        let stored = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Stored);
        zip.start_file("mimetype", stored).unwrap();
        zip.write_all(b"application/epub+zip").unwrap();
        zip.start_file("OEBPS/text/part0000.xhtml", stored).unwrap();
        zip.write_all(b"the keeper").unwrap();
        zip.finish().unwrap().into_inner()
    }

    #[test]
    fn a_kindle_book_of_every_place_is_read_from_its_epub_copy() {
        use web::fake::{FakeWeb, Page};
        let dir = TempDir::new().unwrap();
        let mobi = kindle_fixture("keeper-mobi6.mobi");
        let azw3 = kindle_fixture("keeper-kf8.azw3");
        let url = "https://books.example.org/keeper.mobi";
        let drive = FakeDrive::with_token("r");
        let mut app = app_with_drive(&dir, &drive);
        app.web = WebStore::new(
            dir.path().join("data"),
            Box::new(FakeWeb::with(&[(url, Page::Body(mobi.clone()))])),
        );
        let books = dir.path().join("home/Books");
        fs::create_dir_all(&books).unwrap();
        fs::write(books.join("Keeper.mobi"), &mobi).unwrap();
        let mut locked = azw3.clone();
        let record0 = u32::from_be_bytes(locked[78..82].try_into().unwrap()) as usize;
        locked[record0 + 12] = 0;
        locked[record0 + 13] = 2;
        fs::write(books.join("Locked.azw3"), &locked).unwrap();
        fs::write(books.join("Plain.epub"), converted_epub()).unwrap();
        // Uploaded to Drive as it is, Drive taking new books
        app.add_named("Cloud.azw3", &azw3).unwrap();
        let added = app.web.add(url, &mut |_| {}).unwrap();
        app.web.use_books("load", 1, vec![added.clone()], vec![]);
        let state = app.scan();
        let id_of = |name: &str| {
            state
                .files
                .iter()
                .find(|file| file.file_name == name)
                .map(|file| file.id.clone())
                .unwrap()
        };
        let uploads = |drive: &FakeDrive| drive.0.lock().unwrap().files.len();
        let in_drive = uploads(&drive);
        for (id, original) in [
            (id_of("Keeper.mobi"), &mobi),
            (id_of("Cloud.azw3"), &azw3),
            (added.id.clone(), &mobi),
        ] {
            assert_eq!(
                app.readable_path(&id),
                Err(kindle::NOT_CONVERTED.to_owned()),
                "{id}"
            );
            // The window reads it whole, converts it, and gives the EPUB
            let path = app.original_path(&id).unwrap();
            assert_eq!(&app.converted.read(&id, &path).unwrap(), original);
            app.keep_converted(&id, &converted_epub()).unwrap();
            let copy = app.readable_path(&id).unwrap();
            assert!(copy.starts_with(dir.path().join("data/converted")));
            assert_eq!(
                library::book_entry(&copy, "OEBPS/text/part0000.xhtml").unwrap(),
                b"the keeper"
            );
        }
        // Nothing written back to Drive, and the books stay as they are
        assert_eq!(uploads(&drive), in_drive);
        assert_eq!(fs::read(books.join("Keeper.mobi")).unwrap(), mobi);
        // A book with DRM is never read nor kept converted
        let locked_id = id_of("Locked.azw3");
        assert_eq!(
            app.readable_path(&locked_id),
            Err(kindle::KINDLE_DRM.to_owned())
        );
        assert_eq!(
            app.keep_converted(&locked_id, &converted_epub()),
            Err(kindle::KINDLE_DRM.to_owned())
        );
        // An EPUB is no Kindle book to keep a copy of
        assert!(app
            .keep_converted(&id_of("Plain.epub"), &converted_epub())
            .is_err());
        // A book that left the library with its file leaves its copy with
        // the next scan
        let here = app.readable_path(&id_of("Keeper.mobi")).unwrap();
        fs::remove_file(books.join("Keeper.mobi")).unwrap();
        app.scan();
        assert!(!here.exists());
        // Log out deletes every copy
        app.reset_device().unwrap();
        assert!(!dir.path().join("data/converted").exists());
    }

    #[test]
    fn a_kindle_book_dropped_or_moved_to_drive_keeps_its_extension() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let app = app_with_drive(&dir, &drive);
        let books = dir.path().join("home/Books");
        app.choose_folder(&books.to_string_lossy()).unwrap();
        let mobi = kindle_fixture("keeper-mobi6.mobi");
        app.add_named("Keeper.mobi", &mobi).unwrap();
        app.add_named("Keeper.mobi", &mobi).unwrap();
        assert_eq!(fs::read(books.join("Keeper 2.mobi")).unwrap(), mobi);
        assert!(app.add_named("Keeper.txt", &mobi).is_err());
        assert!(library::is_book_path(Path::new("/a/b.azw3")));
    }

    #[test]
    fn a_book_of_the_web_is_read_once_here_and_leaves_with_its_copy() {
        use web::fake::{FakeWeb, Page};
        let dir = TempDir::new().unwrap();
        let url = "https://books.example.org/a.epub";
        let book = zip_of(&[("mimetype", b"application/epub+zip"), ("c1.xhtml", b"one")]);
        let fake = FakeWeb::with(&[(url, Page::Body(book))]);
        let mut app = app_with_drive(&dir, &FakeDrive::with_token("r"));
        app.web = WebStore::new(dir.path().join("data"), Box::new(fake));
        let added = app.web.add(url, &mut |_| {}).unwrap();
        app.web.use_books("load", 1, vec![added.clone()], vec![]);
        let state = app.scan();
        let listed = state.files.iter().find(|file| file.id == added.id).unwrap();
        assert_eq!(listed.source, Source::Web);
        let path = app.readable_path(&added.id).unwrap();
        assert_eq!(library::book_entry(&path, "c1.xhtml").unwrap(), b"one");
        // Removed here: gone from the library, its copy deleted
        app.web.use_books("load", 2, vec![], vec![]);
        assert!(app.readable_path(&added.id).is_err());
        assert!(!path.exists());
        assert!(app.scan().files.iter().all(|file| file.id != added.id));
        // Log out deletes every copy
        app.web.add(url, &mut |_| {}).unwrap();
        app.reset_device().unwrap();
        assert!(app.web.files().is_empty());
        assert!(!path.exists());
    }

    #[test]
    fn books_added_go_to_the_place_chosen() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let app = app_with_drive(&dir, &drive);
        // Connected, Drive is chosen at first
        let state = app.add_named("Cloud.epub", b"c").unwrap();
        assert_eq!(uploaded(&drive), ["Cloud.epub"]);
        assert!(local(&state).is_empty());

        // A folder chosen while Drive is connected takes the books, and the
        // choice is kept in `library.json`, as across a restart
        let more = dir.path().join("More");
        let more_name = more.to_string_lossy().into_owned();
        app.change_settings(|settings| library::with_folder(settings, &more_name))
            .unwrap();
        app.choose_folder(&more_name).unwrap();
        app.add_named("Here.epub", b"h").unwrap();
        let picked = dir.path().join("Picked.epub");
        fs::write(&picked, b"p").unwrap();
        let state = app.add_picked(std::slice::from_ref(&picked)).unwrap();
        assert!(more.join("Here.epub").is_file());
        assert!(more.join("Picked.epub").is_file());
        assert_eq!(local(&state), ["Here.epub", "Picked.epub"]);
        assert_eq!(uploaded(&drive), ["Cloud.epub"]);

        // Drive chosen again uploads the books picked
        app.change_settings(library::with_add_to_drive).unwrap();
        app.add_picked(&[picked]).unwrap();
        assert_eq!(uploaded(&drive), ["Cloud.epub", "Picked.epub"]);
    }

    #[test]
    fn resetting_the_device_clears_the_app_and_leaves_the_books_of_the_user() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let app = app_with_drive(&dir, &drive);
        // A book of Drive read here, and a library folder of the user with
        // a book in it, chosen for new books
        let file = app.drive.upload("Cloud.epub", b"c").unwrap();
        app.scan();
        assert!(app.drive.is_cached(&file.id));
        let more = dir.path().join("More");
        let more_name = more.to_string_lossy().into_owned();
        app.change_settings(|settings| library::with_folder(settings, &more_name))
            .unwrap();
        app.choose_folder(&more_name).unwrap();
        app.add_named("Here.epub", b"h").unwrap();

        app.reset_device().unwrap();

        // The settings are the ones of a first start, Drive is forgotten here
        // with its list and copies, and the token still works at Google
        assert_eq!(
            app.load_settings(),
            library::default_settings(&dir.path().join("home"))
        );
        assert!(!app.drive.status().connected);
        assert!(!app.drive.is_cached(&file.id));
        assert!(!dir.path().join("data/drive.json").exists());
        assert!(!dir.path().join("data/drive").exists());
        assert_eq!(drive.0.lock().unwrap().refresh_tokens, vec!["r"]);
        // The books of the user stay: the file of the folder, and the one
        // in Drive
        assert!(more.join("Here.epub").is_file());
        assert_eq!(uploaded(&drive), ["Cloud.epub"]);
        let state = app.scan();
        assert!(state.files.is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn a_reset_that_fails_leaves_the_library_and_drive_as_they_were() {
        use std::os::unix::fs::PermissionsExt;
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let app = app_with_drive(&dir, &drive);
        app.drive.upload("Cloud.epub", b"c").unwrap();
        let more = dir.path().join("More");
        let more_name = more.to_string_lossy().into_owned();
        app.change_settings(|settings| library::with_folder(settings, &more_name))
            .unwrap();
        let before = app.load_settings();
        let cache = dir.path().join("data/drive");
        fs::set_permissions(&cache, fs::Permissions::from_mode(0o500)).unwrap();
        let result = app.reset_device();
        fs::set_permissions(&cache, fs::Permissions::from_mode(0o700)).unwrap();
        assert!(result.is_err());
        assert_eq!(app.load_settings(), before);
        assert!(app.drive.status().connected);
        // Tried again, it clears
        app.reset_device().unwrap();
        assert!(!app.drive.status().connected);
    }

    #[test]
    fn resetting_a_phone_keeps_its_library_the_documents_folder() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let documents = dir.path().join("Documents");
        let mut app = app_with_drive(&dir, &drive);
        app.documents = Some(documents.clone());
        app.change_settings(|settings| {
            library::with_add_to(settings, &documents.to_string_lossy(), true)
        })
        .unwrap();
        assert_ne!(
            app.load_settings(),
            library::phone_settings(None, &documents)
        );
        app.reset_device().unwrap();
        assert!(!app.settings_path().exists());
        assert_eq!(
            app.load_settings(),
            library::phone_settings(None, &documents)
        );
        // Twice is fine: nothing left to remove
        app.reset_device().unwrap();
    }

    #[test]
    fn disconnecting_drive_gives_the_books_back_to_the_folder() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let app = app_with_drive(&dir, &drive);
        let books = dir.path().join("home/Books");
        let books_name = books.to_string_lossy().into_owned();
        app.choose_folder(&books_name).unwrap();

        app.disconnect_drive(Some("r")).unwrap();
        // The folder takes the books while Drive is gone
        app.add_named("Offline.epub", b"o").unwrap();
        assert!(books.join("Offline.epub").is_file());
        // and connecting Drive again chooses it
        drive.0.lock().unwrap().refresh_tokens.push("again".into());
        app.use_drive(Some("again".into())).unwrap();
        app.add_named("Online.epub", b"n").unwrap();
        assert_eq!(uploaded(&drive), ["Online.epub"]);
        assert!(!books.join("Online.epub").exists());
    }

    #[test]
    fn a_folder_chosen_while_drive_is_disconnected_leaves_drive_chosen() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let app = app_with_drive(&dir, &drive);
        // Disconnected on another device of the key: the window gives no
        // token, and nothing changes in `library.json`, Drive being chosen
        app.use_drive(None).unwrap();
        assert!(!app.settings_path().exists());

        // A folder chosen meanwhile takes the books while Drive is gone
        let more = dir.path().join("More");
        let more_name = more.to_string_lossy().into_owned();
        app.change_settings(|settings| library::with_folder(settings, &more_name))
            .unwrap();
        app.choose_folder(&more_name).unwrap();
        app.add_named("Offline.epub", b"o").unwrap();
        assert!(more.join("Offline.epub").is_file());

        // and connecting Drive again, with no restart, chooses Drive
        app.use_drive(Some("r".into())).unwrap();
        app.add_named("Online.epub", b"n").unwrap();
        assert_eq!(uploaded(&drive), ["Online.epub"]);
        assert_eq!(app.load_settings().add_to(), more.as_path());
    }

    #[test]
    fn a_disconnect_from_another_device_chooses_drive_again() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let app = app_with_drive(&dir, &drive);
        let books = dir.path().join("home/Books");
        let books_name = books.to_string_lossy().into_owned();
        app.choose_folder(&books_name).unwrap();
        assert_eq!(
            app.load_settings().new_books(true),
            NewBooks::Folder(&books)
        );

        // Disconnected on another device: the window gives no token
        app.use_drive(None).unwrap();
        app.add_named("Offline.epub", b"o").unwrap();
        assert!(books.join("Offline.epub").is_file());
        // and connecting again, here or there, chooses Drive
        app.use_drive(Some("r".into())).unwrap();
        app.add_named("Online.epub", b"n").unwrap();
        assert_eq!(uploaded(&drive), ["Online.epub"]);
    }

    #[test]
    fn a_backup_file_past_the_limit_is_refused() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("backup.json");
        fs::write(&path, "{}").unwrap();
        assert_eq!(read_backup(&path, 2).unwrap(), "{}");
        assert_eq!(
            read_backup(&path, 1).unwrap_err().to_string(),
            "This file is too large to be a backup"
        );
    }

    /// A backup file picked, as `open_backup` keeps its library
    fn picked_backup(app: &App, folders: &[&Path], add_to_drive: bool) {
        let text = serde_json::json!({
            "backup": "ebook-reader",
            "format": 1,
            "local": {
                "library": {
                    "folders": folders,
                    "addTo": folders.first(),
                    "addToDrive": add_to_drive,
                },
            },
        })
        .to_string();
        *app.backup.lock().unwrap() = library::backup_library(&text);
    }

    #[test]
    fn a_backup_adds_its_library_folders_found_here_once() {
        let dir = TempDir::new().unwrap();
        let app = app_with_drive(&dir, &FakeDrive::with_token("r"));
        let kept = dir.path().join("Kept");
        fs::create_dir_all(&kept).unwrap();
        picked_backup(&app, &[&kept, &dir.path().join("Gone")], false);
        let state = app.restore_library(false).unwrap();
        let books = dir.path().join("home/Books").to_string_lossy().into_owned();
        assert_eq!(
            serde_json::to_value(&state.settings).unwrap()["folders"],
            serde_json::json!([books, kept.to_string_lossy()])
        );
        // Taken once: another restore with no file picked changes nothing
        assert_eq!(app.restore_library(true).unwrap().settings, state.settings);
    }

    /// The app of a phone, its library the Documents folder of a scratch
    /// folder, and Drive on a fake Drive, with the token of the sync key
    fn phone_app(dir: &TempDir, drive: &FakeDrive) -> App {
        App {
            data: dir.path().join("data"),
            home: dir.path().join("home"),
            documents: Some(dir.path().join("Documents")),
            paths: Mutex::new(HashMap::new()),
            drive: DriveStore::new(
                dir.path().join("data"),
                Box::new(drive.clone()),
                drive::Endpoints::at("http://fake"),
                drive::OAuthClient::of(Some("client-id"), None),
            )
            .without_loopback(),
            web: WebStore::new(
                dir.path().join("data"),
                Box::new(web::fake::FakeWeb::default()),
            ),
            converted: kindle::Converted::new(&dir.path().join("data")),
            settings_lock: Mutex::new(()),
            backup: Mutex::new(None),
        }
    }

    #[test]
    fn a_phone_takes_only_where_new_books_go_from_a_backup() {
        let dir = TempDir::new().unwrap();
        let app = phone_app(&dir, &FakeDrive::with_token("r"));
        app.use_drive(Some("r".into())).unwrap();
        let elsewhere = dir.path().join("Elsewhere");
        fs::create_dir_all(&elsewhere).unwrap();
        picked_backup(&app, &[&elsewhere], false);
        let merged = app.restore_library(false).unwrap().settings;
        assert_eq!(merged, app.load_settings());
        picked_backup(&app, &[&elsewhere], false);
        let replaced = app.restore_library(true).unwrap().settings;
        let documents = dir.path().join("Documents");
        assert!(library::is_phone_library(&replaced, &documents));
        assert_eq!(
            serde_json::to_value(&replaced).unwrap()["addToDrive"],
            serde_json::json!(false)
        );
    }

    #[test]
    fn a_phone_keeps_its_books_in_the_documents_folder() {
        let dir = TempDir::new().unwrap();
        let app = phone_app(&dir, &FakeDrive::with_token("r"));
        let documents = dir.path().join("Documents");
        // The folders of a `library.json` left from elsewhere do not count
        fs::create_dir_all(&app.data).unwrap();
        fs::write(
            app.settings_path(),
            r#"{"folders":["/elsewhere"],"addTo":"/elsewhere"}"#,
        )
        .unwrap();

        // With no Drive, the books picked are copied into the Documents
        // folder
        let picked = dir.path().join("Picked.epub");
        fs::write(&picked, b"p").unwrap();
        let state = app.add_picked(&[picked]).unwrap();
        assert!(documents.join("Picked.epub").is_file());
        assert_eq!(local(&state), ["Picked.epub"]);
        assert_eq!(state.settings, library::phone_settings(None, &documents));
        assert_eq!(
            state.files[0].id,
            library::phone_id_of(&documents, &documents.join("Picked.epub"))
        );

        // and its library has no other folder to add or choose
        let more = dir.path().join("More").to_string_lossy().into_owned();
        assert!(app
            .change_settings(|settings| library::with_folder(settings, &more))
            .is_err());
        app.choose_folder(&more).unwrap();
        assert_eq!(
            app.load_settings(),
            library::phone_settings(None, &documents)
        );
    }

    #[test]
    fn a_phone_reads_and_adds_books_of_the_drive_of_its_sync_key() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let app = phone_app(&dir, &drive);
        let documents = dir.path().join("Documents");

        // The token of the box lists the books of Drive (the folder made
        // by the computer), and one reads
        app.use_drive(Some("r".into())).unwrap();
        app.drive.files(Duration::ZERO);
        let folder = drive.0.lock().unwrap().files[0].0.clone();
        drive.add("Shared.epub", &folder, false, b"shared");
        app.drive.files(Duration::ZERO);
        let state = app.scan();
        assert!(state.drive.available);
        assert!(state.drive.connected);
        assert!(!state.drive.can_import);
        let shared = state
            .files
            .iter()
            .find(|file| file.file_name == "Shared.epub")
            .unwrap();
        assert_eq!(shared.source, Source::Drive);
        let file_id = drive::file_id_of(&shared.id).unwrap().to_owned();
        assert_eq!(app.drive.read(&file_id).unwrap(), b"shared");
        assert!(app.drive.is_cached(&file_id));

        // Drive chosen at first takes the books picked
        let picked = dir.path().join("Picked.epub");
        fs::write(&picked, b"p").unwrap();
        app.add_picked(std::slice::from_ref(&picked)).unwrap();
        assert_eq!(uploaded(&drive), ["Shared.epub", "Picked.epub"]);
        // The Documents folder chosen takes them instead
        app.choose_folder(&documents.to_string_lossy()).unwrap();
        app.add_picked(std::slice::from_ref(&picked)).unwrap();
        assert!(documents.join("Picked.epub").is_file());
        assert_eq!(uploaded(&drive), ["Shared.epub", "Picked.epub"]);

        // Connect and Import stay on a computer
        assert_eq!(
            app.drive.connect(|_| Ok(())).unwrap_err(),
            drive::ON_A_COMPUTER
        );
        assert_eq!(
            app.drive.import(|_| Ok(())).unwrap_err(),
            drive::ON_A_COMPUTER
        );

        // Disconnected on the computer: the next sync gives no token, the
        // books of Drive leave the phone and Drive is chosen for the next
        // connection
        app.use_drive(None).unwrap();
        let state = app.scan();
        assert!(!state.drive.connected);
        assert!(state.files.iter().all(|file| file.source == Source::Local));
        assert!(!app.drive.is_cached(&file_id));
        assert_eq!(
            app.load_settings().new_books(true),
            library::NewBooks::Drive
        );
    }

    #[test]
    fn only_web_links_open_in_the_browser() {
        assert!(is_web_link(&Url::parse("https://example.com/").unwrap()));
        assert!(!is_web_link(&Url::parse("file:///etc/passwd").unwrap()));
        assert!(!is_web_link(&Url::parse("javascript:alert(1)").unwrap()));
    }
}
