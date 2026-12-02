// Copyright (C) 2026 Moremi Vannak
// SPDX-License-Identifier: MIT

//! Books added from a URL of an EPUB file on the web (Project Gutenberg,
//! Standard Ebooks, archive.org, a file of Google Drive shared by link).
//! The URL is the book: the window keeps the URL books in the box of the
//! sync key and gives them to this store
//! (`use_books`), and each device downloads the file the first time the
//! book is read, as a book of Google Drive is (`download.rs`), keeping a
//! copy in `web/` of the data folder. A book is named by its URL
//! (`book_id`), the same on every device.
//!
//! Only `https` addresses are fetched, since a plain `http` download could
//! be swapped by anyone on the network, and never one of the device or its
//! network (`is_private_host`, the rules of `isPrivateHost` of
//! `package/reader-ui/src/html/address.ts`), also at each redirect. A file
//! is kept only when it is an EPUB book (a zip with the EPUB `mimetype`)
//! or a Kindle book (`BOOKMOBI` at offset 60, read from an EPUB copy,
//! `kindle.rs`).
//! A link that no longer gives the book (not found or gone, a page that is
//! not an EPUB, a redirect away to an address refused) fails with
//! `DEAD_LINK`, which the window shows on the row and in the Reader.
//!
//! The requests go through `WebHttp`, so the tests run on a fake web with no
//! network.

use std::cell::RefCell;
use std::fs;
use std::io::{self, Read, Write};
use std::net::{Ipv4Addr, Ipv6Addr};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use url::{Host, Url};

use crate::download::{
    keep_only, part_path, pour, sweep_parts, Downloads, Progress, Steps, CANCELLED,
};
use crate::library::{LibraryFile, Source};

/// The start of the id of a URL book
pub const ID_PREFIX: &str = "url:";

/// The start of the error of a download whose link no longer gives the book
/// (`DEAD_LINK` of `src/shared/api.ts`)
pub const DEAD_LINK: &str = "The link no longer gives the book";

/// How many redirects a download follows
const MAX_REDIRECTS: usize = 5;

/// A URL book is at most this big, as in the web release, whose Worker
/// passes on no more (`MAX_WEB_BOOK_BYTES` of `src/shared/api.ts`,
/// `MAX_BOOK_BYTES` of `app/rss-reader-worker/src/book.ts`), so the apps
/// and the browser take the same books
pub const MAX_WEB_BOOK: u64 = 100 * 1024 * 1024;

/// The mimetype of an EPUB book, in its file `mimetype`
const EPUB_MIMETYPE: &str = "application/epub+zip";

/// The id of the book of a URL: the start of the SHA-256 of the URL, the
/// same on every device, which names no path
pub fn book_id(url: &str) -> String {
    let hash = Sha256::digest(url.as_bytes());
    let hex: String = hash[..8].iter().map(|byte| format!("{byte:02x}")).collect();
    format!("{ID_PREFIX}{hex}")
}

/// The part of the id of a URL book after its prefix, which names its copy;
/// none for another id, or one that is not of `book_id`
pub fn key_of(id: &str) -> Option<&str> {
    id.strip_prefix(ID_PREFIX)
        .filter(|key| key.len() == 16 && key.bytes().all(|b| b.is_ascii_hexdigit()))
}

pub fn is_web_id(id: &str) -> bool {
    key_of(id).is_some()
}

// --- The addresses taken

/// Whether an IPv4 address is the device or a private network: the
/// private, loopback, link local and shared ranges, and `0.0.0.0/8`
fn is_private_ipv4(ip: Ipv4Addr) -> bool {
    let [a, b, ..] = ip.octets();
    a == 0
        || a == 10
        || a == 127
        || (a == 169 && b == 254)
        || (a == 172 && (16..=31).contains(&b))
        || (a == 192 && b == 168)
        || (a == 100 && (64..=127).contains(&b))
}

/// Whether an IPv6 address is the device or a private network: loopback,
/// unspecified, an IPv4 address written as IPv6 of a private range, unique
/// local (`fc00::/7`), link local and site local (`fe80::/9`), and the
/// documentation ranges (`2001:db8::/32`, `3fff::/20`)
fn is_private_ipv6(ip: Ipv6Addr) -> bool {
    let s = ip.segments();
    ip.is_loopback()
        || ip.is_unspecified()
        || ip.to_ipv4_mapped().is_some_and(is_private_ipv4)
        || (s[0] & 0xfe00) == 0xfc00
        || (s[0] & 0xff80) == 0xfe80
        || (s[0] == 0x2001 && s[1] == 0x0db8)
        || (s[0] == 0x3fff && s[1] < 0x1000)
}

/// The names that never leave a home or company network
const PRIVATE_SUFFIXES: [&str; 8] = [
    ".localhost",
    ".local",
    ".internal",
    ".home.arpa",
    ".lan",
    ".localdomain",
    ".home",
    ".corp",
];

/// Whether a host is the device or a private network, by its spelling, as
/// `isPrivateHost` of the window judges it: `localhost`, a name of one
/// label (`nas`, which only a local network resolves), the names that never
/// leave a home or company network, and the private addresses
pub fn is_private_host(host: &Host<&str>) -> bool {
    match host {
        Host::Ipv4(ip) => is_private_ipv4(*ip),
        Host::Ipv6(ip) => is_private_ipv6(*ip),
        Host::Domain(name) => {
            let name = name.trim_end_matches('.').to_ascii_lowercase();
            !name.contains('.') || PRIVATE_SUFFIXES.iter().any(|end| name.ends_with(end))
        }
    }
}

/// Why an address is not taken: not `https`, or of the device or its
/// network; none for an address taken
fn refusal(url: &Url) -> Option<&'static str> {
    if url.scheme() != "https" {
        return Some(
            "Only https addresses are taken: a plain http download could be swapped on the way",
        );
    }
    match url.host() {
        Some(host) if !is_private_host(&host) => link_refusal_of(url),
        _ => Some("This address is of this device or its network"),
    }
}

/// The address of a book typed by the user, when it is taken
pub fn check_url(text: &str) -> Result<Url, String> {
    let url = Url::parse(text.trim()).map_err(|_| "This is not a web address".to_owned())?;
    match refusal(&url) {
        Some(why) => Err(why.to_owned()),
        None => Ok(url),
    }
}

/// The name of the file of a URL: its last part, or its host; a link of
/// Google Drive names no file
fn file_name_of(url: &str) -> String {
    let Ok(url) = Url::parse(url) else {
        return url.to_owned();
    };
    if drive_file_id_of(&url).is_some() {
        return GOOGLE_DRIVE_FILE.to_owned();
    }
    url.path_segments()
        .and_then(|mut parts| parts.rfind(|part| !part.is_empty()))
        .map(|part| {
            percent_encoding::percent_decode_str(part)
                .decode_utf8_lossy()
                .into_owned()
        })
        .unwrap_or_else(|| url.host_str().unwrap_or_default().to_owned())
}

/// Whether a file is an EPUB book: a zip with the EPUB `mimetype`
fn is_epub_file(path: &Path) -> bool {
    let Ok(mut zip) = fs::File::open(path).map(zip::ZipArchive::new) else {
        return false;
    };
    let Ok(Ok(mut mimetype)) = zip.as_mut().map(|zip| zip.by_name("mimetype")) else {
        return false;
    };
    let mut text = String::new();
    mimetype
        .by_ref()
        .take(64)
        .read_to_string(&mut text)
        .is_ok_and(|_| text.trim() == EPUB_MIMETYPE)
}

// --- The requests

/// What a GET answered: a body (handed to the sink), a redirect to an
/// address, or an error status
#[derive(Debug, PartialEq)]
pub enum Reply {
    Body,
    Redirect(String),
    Status(u16),
}

/// The web, never following a redirect itself
pub trait WebHttp: Send + Sync {
    /// GETs `url`. On a success (a 2xx status) tells its length, when the
    /// server says it, to `length`, then hands the body to `sink` piece by
    /// piece; an error of either stops the request. An error when no
    /// answer came
    fn get(
        &self,
        url: &Url,
        length: &mut dyn FnMut(Option<u64>) -> Result<(), String>,
        sink: &mut dyn FnMut(&[u8]) -> Result<(), String>,
    ) -> Result<Reply, String>;
}

/// The network, through ureq
pub struct Network(ureq::Agent);

impl Network {
    pub fn new() -> Network {
        Network(
            ureq::AgentBuilder::new()
                .timeout_connect(Duration::from_secs(10))
                .timeout_read(Duration::from_secs(60))
                // Each redirect is checked before it is followed
                .redirects(0)
                .user_agent(concat!(
                    "ebook-reader/",
                    env!("CARGO_PKG_VERSION"),
                    " (+https://github.com/rinn7e/reading-app)"
                ))
                .build(),
        )
    }
}

fn too_big() -> String {
    format!(
        "This book is too big (more than {} MB)",
        MAX_WEB_BOOK / 1024 / 1024
    )
}

impl WebHttp for Network {
    fn get(
        &self,
        url: &Url,
        length: &mut dyn FnMut(Option<u64>) -> Result<(), String>,
        sink: &mut dyn FnMut(&[u8]) -> Result<(), String>,
    ) -> Result<Reply, String> {
        let response = match self.0.get(url.as_str()).call() {
            Ok(response) | Err(ureq::Error::Status(_, response)) => response,
            Err(ureq::Error::Transport(error)) => {
                return Err(format!(
                    "Cannot reach {} ({error})",
                    url.host_str().unwrap_or_default()
                ))
            }
        };
        let status = response.status();
        if (300..400).contains(&status) {
            return Ok(match response.header("location") {
                Some(to) => Reply::Redirect(to.to_owned()),
                None => Reply::Status(status),
            });
        }
        if !(200..300).contains(&status) {
            return Ok(Reply::Status(status));
        }
        length(
            response
                .header("content-length")
                .and_then(|len| len.parse().ok()),
        )?;
        pour(&mut response.into_reader(), MAX_WEB_BOOK, &too_big(), sink)?;
        Ok(Reply::Body)
    }
}

// --- The store

/// A URL book as the window gives it: its id, its URL, and its size when
/// the device that added it told it
#[derive(Deserialize, Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WebBook {
    pub id: String,
    pub url: String,
    pub size: Option<u64>,
}

/// Why a download ended with no copy: the link no longer gives the book, or
/// something else (the network, a cancel), worth trying again
enum Problem {
    Dead(String),
    Other(String),
}

fn not_listed() -> String {
    "This book is not in the library".to_owned()
}

/// A reason as a sentence of its own, its first letter a capital
fn sentence(why: &str) -> String {
    let mut chars = why.chars();
    chars
        .next()
        .map(|first| first.to_uppercase().chain(chars).collect())
        .unwrap_or_default()
}

/// The official mirror of Project Gutenberg that keeps its generated EPUB
/// files at the same paths (`MIRRORS.ALL`): the website of Gutenberg is for
/// people, and sends programs to its mirrors (`doc/book-sources.md`)
const GUTENBERG_MIRROR: &str = "gutenberg.pglaf.org";

/// The host of the links of Google Drive
const DRIVE_HOST: &str = "drive.google.com";

/// Whether a host is one of Google Drive: the one of its links, or the one
/// its downloads redirect to
fn is_drive_host(host: &str) -> bool {
    matches!(host, DRIVE_HOST | "drive.usercontent.google.com")
}

fn is_drive_id(id: &str) -> bool {
    !id.is_empty()
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// The id of the file of a link of Google Drive: the page of the file, as
/// its Share and Copy link give it (`/file/d/<id>`, with or without
/// `/view`, `/edit` or `/preview`, also `/file/u/<n>/d/<id>` of an account
/// picked), `/open?id=` or `/uc?id=`; none for any other link
fn drive_file_id_of(url: &Url) -> Option<String> {
    if url.host_str() != Some(DRIVE_HOST) {
        return None;
    }
    let path = url.path();
    let id = if let Some(rest) = path.strip_prefix("/file/") {
        let rest = match rest.strip_prefix("u/") {
            Some(account) => {
                let (n, more) = account.split_once('/')?;
                if n.is_empty() || !n.bytes().all(|b| b.is_ascii_digit()) {
                    return None;
                }
                more
            }
            None => rest,
        };
        let rest = rest.strip_prefix("d/")?;
        let (id, end) = rest.split_once('/').unwrap_or((rest, ""));
        if !matches!(
            end,
            "" | "view" | "edit" | "preview" | "view/" | "edit/" | "preview/"
        ) {
            return None;
        }
        id.to_owned()
    } else if matches!(path, "/open" | "/uc") {
        url.query_pairs()
            .find(|(key, _)| key == "id")?
            .1
            .into_owned()
    } else {
        return None;
    };
    is_drive_id(&id).then_some(id)
}

/// The direct download of a file of Drive, with the resource key of the
/// link, which an older file shared by link needs
fn drive_download_of(url: &Url, id: &str) -> Url {
    let mut asked = Url::parse("https://drive.google.com/uc").unwrap();
    {
        let mut query = asked.query_pairs_mut();
        query
            .append_pair("export", "download")
            .append_pair("id", id);
        if let Some((_, key)) = url.query_pairs().find(|(key, _)| key == "resourcekey") {
            query.append_pair("resourcekey", &key);
        }
    }
    asked
}

/// The name of a link of Drive while its book is not read yet
const GOOGLE_DRIVE_FILE: &str = "Google Drive file";

const DRIVE_FOLDER: &str = "This is a link to a Google Drive folder, and a folder is not a book: open the folder and copy the link of the EPUB file in it";

const DRIVE_PRIVATE: &str = "This Google Drive file is not shared publicly: share it as Anyone with the link, or ask its owner to";

const DRIVE_TOO_BIG_TO_SCAN: &str = "Google Drive gave its page \"cannot scan this file for viruses\" instead of the file, as it does for a file over about 100 MB; the reader takes books of at most 100 MB";

/// Why a link names no book, before it is asked: a folder of Google Drive
/// (`/drive/folders/<id>`, also of an account picked or on a phone, or its
/// older views), as `linkRefusalOf` of `reader-ui/web/source` says
fn link_refusal_of(url: &Url) -> Option<&'static str> {
    let path = url.path();
    let folder = path
        .strip_prefix("/drive/")
        .is_some_and(|rest| rest.starts_with("folders/") || rest.contains("/folders/"))
        || path.starts_with("/folderview")
        || path.starts_with("/embeddedfolderview");
    (url.host_str() == Some(DRIVE_HOST) && folder).then_some(DRIVE_FOLDER)
}

const DRIVE_PAGE: &str = "Google Drive gave a page instead of the file, as it does while a file is downloaded too often; try again later, and check that the file is an EPUB book";

/// A refusal of Drive itself: a file not shared with everyone, or one
/// whose downloads Drive limits for now
fn drive_refused(status: u16) -> String {
    format!(
        "Google Drive refused the file ({status}): it may not be shared publicly (share it as Anyone with the link), or Drive limits its downloads for now; try again later"
    )
}

/// Why Google Drive did not give a file, from what answered the address
/// asked (`at`, a redirect included; `page`, the start of the text of an
/// answer of Drive that is not the book): its sign in page, for a file not
/// shared with everyone, a refusal of Drive, its warning page for a file
/// too big to scan for viruses (by its title or its text), or another page
/// of Drive (its page of a file downloaded too often), none of them a link
/// gone; none for any other answer, so a file gone (404) or a file of Drive
/// that is not an EPUB is a dead link (`driveRefusalOf` of `reader-ui`)
fn drive_refusal_of(at: &Url, status: u16, page: &str) -> Option<String> {
    let host = at.host_str().unwrap_or_default();
    if host == "accounts.google.com" {
        return Some(DRIVE_PRIVATE.to_owned());
    }
    if !is_drive_host(host) {
        return None;
    }
    if matches!(status, 401 | 403) {
        return Some(drive_refused(status));
    }
    if !(200..300).contains(&status) {
        return None;
    }
    let page = page.to_ascii_lowercase();
    if page.contains("virus scan warning") || page.contains("scan this file for viruses") {
        Some(DRIVE_TOO_BIG_TO_SCAN.to_owned())
    } else if page.contains("<html") || page.contains("<!doctype html") {
        Some(DRIVE_PAGE.to_owned())
    } else {
        None
    }
}

/// How much of a page of Drive is read to tell why it is not the file
const DRIVE_PAGE_BYTES: u64 = 64 * 1024;

/// The start of the text of a file downloaded, when it is no zip
fn page_text(path: &Path) -> Option<String> {
    let mut bytes = Vec::new();
    fs::File::open(path)
        .ok()?
        .take(DRIVE_PAGE_BYTES)
        .read_to_end(&mut bytes)
        .ok()?;
    (!bytes.starts_with(b"PK\x03\x04")).then(|| String::from_utf8_lossy(&bytes).into_owned())
}

/// The address a book is downloaded from: the address taken, but for a book
/// of Project Gutenberg, fetched from its mirror, a file of Standard Ebooks,
/// asked as its own download button asks it (`?source=download`, without
/// which it gives a page), and a file of Google Drive, asked at its direct
/// download. The book keeps the address the user gave (its id, and the
/// address synced). The Worker runs the same rules (`downloadUrlOf` of
/// `package/reader-ui/src/web/source.ts`), both held to the cases of
/// `package/reader-ui/test/fixture/book-sources.json`
fn download_url_of(url: &Url) -> Url {
    if let Some(id) = drive_file_id_of(url) {
        return drive_download_of(url, &id);
    }
    let path = url.path();
    match url.host_str() {
        Some("www.gutenberg.org" | "gutenberg.org") => {
            let file = path
                .strip_prefix("/ebooks/")
                .and_then(|rest| {
                    let (n, kind) = rest.split_once('.')?;
                    if n.is_empty() || !n.bytes().all(|b| b.is_ascii_digit()) {
                        return None;
                    }
                    let name = match kind {
                        "epub3.images" => format!("pg{n}-images-3.epub"),
                        "epub.images" => format!("pg{n}-images.epub"),
                        "epub.noimages" => format!("pg{n}.epub"),
                        _ => return None,
                    };
                    Some(format!("/cache/epub/{n}/{name}"))
                })
                .or_else(|| path.starts_with("/cache/epub/").then(|| path.to_owned()));
            file.and_then(|file| Url::parse(&format!("https://{GUTENBERG_MIRROR}{file}")).ok())
                .unwrap_or_else(|| url.clone())
        }
        Some("standardebooks.org")
            if is_standard_ebooks_file(path)
                && !url.query_pairs().any(|(key, _)| key == "source") =>
        {
            let mut asked = url.clone();
            asked.query_pairs_mut().append_pair("source", "download");
            asked
        }
        _ => url.clone(),
    }
}

/// Whether what the address asked answers says the link given is dead: so
/// for the link itself, a query added, or the direct download of the same
/// file of Drive, but not a mirror, whose miss says nothing of the link
fn asks_the_link_itself(url: &Url) -> bool {
    let asked = download_url_of(url);
    (asked.host_str() == url.host_str() && asked.path() == url.path())
        || drive_file_id_of(url).is_some()
}

/// Whether a path of Standard Ebooks is a file of a book,
/// `/ebooks/<...>/downloads/<file>`
fn is_standard_ebooks_file(path: &str) -> bool {
    path.strip_prefix("/ebooks/")
        .and_then(|rest| rest.rsplit_once("/downloads/"))
        .is_some_and(|(book, file)| !book.is_empty() && !file.is_empty() && !file.contains('/'))
}

/// What a refusal of the site of a book says, naming the site, for a status
/// that is not a link gone (`is_gone_status`): a refusal of the download
/// (401, 403), a site asking to slow down (429), or one that cannot answer
/// now (`refusedBy` of `reader-ui/web/source`, for a download from this device)
fn refused_by(host: &str, status: u16) -> String {
    match status {
        401 | 403 => {
            format!(
                "{host} refused the download ({status}); try again later, or from another network"
            )
        }
        429 => format!("{host} asks to slow down (429); try again later"),
        _ => format!("{host} cannot give the book now ({status}); try again later"),
    }
}

/// Whether an error status says the book is gone: not found, gone for
/// good, or withheld for a legal reason. Any other status may be a server
/// busy for a while, a wall for scripted clients or a block of one network
/// (401, 403), which another try or another device may get past
fn is_gone_status(status: u16) -> bool {
    matches!(status, 404 | 410 | 451)
}

/// The books of the web as the window gave them last (it holds them, from
/// the box of the sync key), with the load of the window and the number
/// within it that list was sent with, so a list older than the one taken
/// is left (two commands of the window are not answered in order), and
/// the books the window is adding, whose copy stays while the add runs
#[derive(Default)]
struct Listed {
    load: String,
    seq: u64,
    books: Vec<WebBook>,
    adding: Vec<String>,
}

/// The URL books on this device: the ones the window gave, and a copy of
/// each book read, in `web/` of the data folder. A copy is written apart
/// under a name of its own and moved into place only while its book is in
/// the library or being added; one download runs at a time per book
pub struct WebStore {
    data: PathBuf,
    http: Box<dyn WebHttp>,
    listed: Mutex<Listed>,
    downloads: Downloads,
}

impl WebStore {
    pub fn new(data: PathBuf, http: Box<dyn WebHttp>) -> WebStore {
        sweep_parts(&data.join("web"));
        WebStore {
            data,
            http,
            listed: Mutex::new(Listed::default()),
            downloads: Downloads::default(),
        }
    }

    fn cache(&self) -> PathBuf {
        self.data.join("web")
    }

    /// Where the copy of a URL book is kept on this device
    pub fn cache_path(&self, id: &str) -> Option<PathBuf> {
        key_of(id).map(|key| self.cache().join(format!("{key}.epub")))
    }

    pub fn is_cached(&self, id: &str) -> bool {
        self.cache_path(id).is_some_and(|path| path.is_file())
    }

    fn book(&self, id: &str) -> Option<WebBook> {
        let listed = self.listed.lock().unwrap();
        listed.books.iter().find(|book| book.id == id).cloned()
    }

    /// Whether a URL book is in the library: the only ones the window can
    /// read or remove
    pub fn has(&self, id: &str) -> bool {
        self.book(id).is_some()
    }

    /// The URL books of the library, from the box of the sync key, and the
    /// addresses the window is adding, sent as the `seq`-th list of the
    /// load `load` of the window: each book named by its URL and taken, and
    /// the copies of the others deleted, but for the books being added. A
    /// list of the same load older than the last one taken changes nothing;
    /// another load (a reload) starts the count again
    pub fn use_books(&self, load: &str, seq: u64, books: Vec<WebBook>, adding: Vec<String>) {
        let mut listed = self.listed.lock().unwrap();
        if listed.load == load && seq <= listed.seq {
            return;
        }
        let before: Vec<String> = listed
            .books
            .iter()
            .filter_map(|book| key_of(&book.id).map(str::to_owned))
            .collect();
        listed.load = load.to_owned();
        listed.seq = seq;
        listed.books = books
            .into_iter()
            .filter(|book| book.id == book_id(&book.url) && check_url(&book.url).is_ok())
            .collect();
        listed.adding = adding
            .iter()
            .filter_map(|text| check_url(text).ok())
            .map(|url| book_id(url.as_str()))
            .collect();
        let keys: Vec<String> = listed
            .books
            .iter()
            .map(|book| &book.id)
            .chain(&listed.adding)
            .filter_map(|id| key_of(id).map(str::to_owned))
            .collect();
        // A book no longer given stops downloading, rather than at its end
        for key in before.iter().filter(|key| !keys.contains(key)) {
            self.downloads.cancel(key);
        }
        keep_only(&self.cache(), &keys);
    }

    /// The URL books as the library lists them, with whether each has a
    /// copy here, and its size: of the copy, or as the device that added it
    /// told it
    pub fn files(&self) -> Vec<LibraryFile> {
        self.listed
            .lock()
            .unwrap()
            .books
            .iter()
            .map(|book| {
                let copy = self
                    .cache_path(&book.id)
                    .and_then(|path| fs::metadata(path).ok());
                LibraryFile {
                    id: book.id.clone(),
                    file_name: file_name_of(&book.url),
                    folder: String::new(),
                    subfolder: String::new(),
                    modified_at: 0.0,
                    source: Source::Web,
                    cached: copy.is_some(),
                    imported: false,
                    size: copy.map(|meta| meta.len()).or(book.size),
                }
            })
            .collect()
    }

    /// Adds a book from the address the user typed: downloaded at once (or
    /// its copy here taken), telling `progress` how far it is, kept only
    /// when it is an EPUB book. The book added, with its size, for the
    /// window to keep and give back with its next list, which makes it a
    /// book of the library here
    pub fn add(&self, text: &str, progress: &mut dyn FnMut(Progress)) -> Result<WebBook, String> {
        let url = check_url(text)?;
        let id = book_id(url.as_str());
        let key = key_of(&id).unwrap_or_default().to_owned();
        let mut book = WebBook {
            id: id.clone(),
            url: url.to_string(),
            size: None,
        };
        self.downloads.fetch(&key, progress, |cancel, progress| {
            // Its copy is here already (read here, or a download of it that
            // this add waited for)
            if let Some(path) = self.cache_path(&id).filter(|path| path.is_file()) {
                book.size = fs::metadata(&path).ok().map(|meta| meta.len());
                return Ok(());
            }
            let part =
                self.download(&url, None, cancel, progress)
                    .map_err(|problem| match problem {
                        Problem::Dead(why) => sentence(&why),
                        Problem::Other(why) => why,
                    })?;
            book.size = fs::metadata(&part).ok().map(|meta| meta.len());
            self.place_book(&book, &part, true)
        })?;
        Ok(book)
    }

    /// Makes sure this device has a copy of a URL book, to read offline
    /// after: downloaded once, in pieces, telling `progress` how far it is,
    /// and kept. A link that no longer gives the book fails with
    /// `DEAD_LINK`; a download cancelled (`cancel`) or failed leaves no copy
    pub fn fetch(&self, id: &str, progress: &mut dyn FnMut(Progress)) -> Result<(), String> {
        let (Some(book), Some(key)) = (self.book(id), key_of(id)) else {
            return Err(not_listed());
        };
        self.downloads.fetch(key, progress, |cancel, progress| {
            if self.is_cached(id) {
                return Ok(());
            }
            let url = check_url(&book.url)?;
            let part = self
                .download(&url, book.size, cancel, progress)
                .map_err(|problem| match problem {
                    Problem::Dead(why) => format!("{DEAD_LINK} ({why})"),
                    Problem::Other(why) => why,
                })?;
            self.place_book(&book, &part, false)
        })
    }

    /// Stops the download of a book on its way, if any
    pub fn cancel(&self, id: &str) {
        if let Some(key) = key_of(id) {
            self.downloads.cancel(key);
        }
    }

    /// Forgets the URL books and deletes their copies, for Log out and
    /// Delete account
    pub fn forget_files(&self) -> io::Result<()> {
        let mut listed = self.listed.lock().unwrap();
        crate::drive::unless_missing(fs::remove_dir_all(self.cache()))?;
        listed.books.clear();
        listed.adding.clear();
        Ok(())
    }

    /// Moves a copy written whole into place under the lock of the books,
    /// so a removal never falls between them: only while its book is in the
    /// library (a book removed meanwhile drops the bytes), or for a book
    /// being added (`added`), whose copy stays until a list of the window
    /// neither holds nor adds it
    fn place_book(&self, book: &WebBook, part: &Path, added: bool) -> Result<(), String> {
        let listed = self.listed.lock().unwrap();
        let known = listed.books.iter().any(|each| each.id == book.id);
        let moved = match self.cache_path(&book.id) {
            Some(path) if known || added => fs::rename(part, path).map_err(|e| e.to_string()),
            _ => Err(not_listed()),
        };
        let _ = fs::remove_file(part);
        moved
    }

    /// Downloads a book into a file of its own (`.part`), following the
    /// redirects that stay on addresses taken, and keeps it only when it is
    /// an EPUB book; the file is taken away again otherwise
    fn download(
        &self,
        url: &Url,
        size: Option<u64>,
        cancel: &AtomicBool,
        progress: &mut dyn FnMut(Progress),
    ) -> Result<PathBuf, Problem> {
        let key = key_of(&book_id(url.as_str()))
            .unwrap_or_default()
            .to_owned();
        let part = part_path(&self.cache(), &key).map_err(|e| Problem::Other(e.to_string()))?;
        let downloaded = self
            .download_into(url, size, cancel, progress, &part)
            .map_err(|problem| match problem {
                // Only the address given says whether its link is dead: a
                // miss of the mirror it is asked at says nothing of it (a
                // query added, as for Standard Ebooks, or the direct
                // download of a file of Drive still asks the same file)
                Problem::Dead(why) if !asks_the_link_itself(url) => Problem::Other(sentence(&why)),
                problem => problem,
            });
        if downloaded.is_err() {
            let _ = fs::remove_file(&part);
        }
        downloaded.map(|()| part)
    }

    fn download_into(
        &self,
        url: &Url,
        size: Option<u64>,
        cancel: &AtomicBool,
        progress: &mut dyn FnMut(Progress),
        part: &Path,
    ) -> Result<(), Problem> {
        let other = |e: io::Error| Problem::Other(e.to_string());
        // Only a link of a file of Drive is told why Drive did not give it:
        // another page of Drive (its home, a shared list) names no book
        let drive_file = drive_file_id_of(url).is_some();
        let from_drive = |at: &Url| drive_file && is_drive_host(at.host_str().unwrap_or_default());
        let mut at = download_url_of(url);
        for _ in 0..=MAX_REDIRECTS {
            let mut file = fs::File::create(part).map_err(other)?;
            let steps = RefCell::new(Steps::new(size));
            let told = std::cell::Cell::new(None);
            let received = std::cell::Cell::new(0u64);
            let progress = RefCell::new(&mut *progress);
            let reply = self
                .http
                .get(
                    &at,
                    &mut |length| {
                        if let Some(length) = length {
                            if length > MAX_WEB_BOOK {
                                return Err(too_big());
                            }
                        }
                        told.set(length);
                        let fresh = Steps::new(size.or(length));
                        (progress.borrow_mut())(fresh.start());
                        *steps.borrow_mut() = fresh;
                        Ok(())
                    },
                    &mut |bytes| {
                        if cancel.load(Ordering::SeqCst) {
                            return Err(CANCELLED.to_owned());
                        }
                        file.write_all(bytes).map_err(|e| e.to_string())?;
                        received.set(received.get() + bytes.len() as u64);
                        if let Some(step) = steps.borrow_mut().add(bytes.len()) {
                            (progress.borrow_mut())(step);
                        }
                        Ok(())
                    },
                )
                .map_err(Problem::Other)?;
            match reply {
                Reply::Body => {
                    // Cut short: the connection, not the link
                    if told.get().is_some_and(|length| received.get() < length) {
                        return Err(Problem::Other(
                            "The download stopped before the end of the book".to_owned(),
                        ));
                    }
                    file.sync_all().map_err(other)?;
                    if let Some(step) = steps.borrow_mut().end() {
                        (progress.borrow_mut())(step);
                    }
                    if is_epub_file(part) || crate::kindle::is_kindle_file(part) {
                        return Ok(());
                    }
                    // A page of Drive in place of the file says why
                    if let Some(why) = from_drive(&at)
                        .then(|| page_text(part))
                        .flatten()
                        .and_then(|page| drive_refusal_of(&at, 200, &page))
                    {
                        return Err(Problem::Other(why));
                    }
                    return Err(Problem::Dead(
                        "this address does not give an EPUB or Kindle book".to_owned(),
                    ));
                }
                Reply::Redirect(to) => {
                    let was_drive = from_drive(&at);
                    at = at
                        .join(&to)
                        .map_err(|_| Problem::Dead("a redirect to no address".to_owned()))?;
                    // Drive sends a file not shared with everyone to its
                    // sign in page
                    if let Some(why) = was_drive.then(|| drive_refusal_of(&at, 302, "")).flatten() {
                        return Err(Problem::Other(why));
                    }
                    if let Some(why) = refusal(&at) {
                        return Err(Problem::Dead(format!("a redirect elsewhere: {why}")));
                    }
                }
                Reply::Status(status) => {
                    let host = at.host_str().unwrap_or_default();
                    // Drive refuses a file not shared with everyone
                    if let Some(why) = from_drive(&at)
                        .then(|| drive_refusal_of(&at, status, ""))
                        .flatten()
                    {
                        return Err(Problem::Other(why));
                    }
                    return Err(if is_gone_status(status) {
                        Problem::Dead(format!("the server of {host} answered {status}"))
                    } else {
                        Problem::Other(refused_by(host, status))
                    });
                }
            }
        }
        Err(Problem::Dead("too many redirects".to_owned()))
    }
}

/// A fake web in memory, for the tests: pages by address, and a request to
/// any other address finds no host
#[cfg(test)]
pub mod fake {
    use super::*;
    use crate::download::CHUNK;
    use std::collections::HashMap;
    use std::sync::Arc;

    #[derive(Clone)]
    pub enum Page {
        Body(Vec<u8>),
        // A body cut short: the length told, and fewer bytes
        Short(Vec<u8>, u64),
        Redirect(String),
        Status(u16),
    }

    #[derive(Clone, Default)]
    pub struct FakeWeb(pub Arc<Mutex<HashMap<String, Page>>>);

    impl FakeWeb {
        pub fn with(pages: &[(&str, Page)]) -> FakeWeb {
            let web = FakeWeb::default();
            for (url, page) in pages {
                web.set(url, page.clone());
            }
            web
        }

        pub fn set(&self, url: &str, page: Page) {
            self.0.lock().unwrap().insert(url.to_owned(), page);
        }

        pub fn remove(&self, url: &str) {
            self.0.lock().unwrap().remove(url);
        }
    }

    impl WebHttp for FakeWeb {
        fn get(
            &self,
            url: &Url,
            length: &mut dyn FnMut(Option<u64>) -> Result<(), String>,
            sink: &mut dyn FnMut(&[u8]) -> Result<(), String>,
        ) -> Result<Reply, String> {
            let page = self.0.lock().unwrap().get(url.as_str()).cloned();
            match page {
                None => Err(format!(
                    "Cannot reach {}",
                    url.host_str().unwrap_or_default()
                )),
                Some(Page::Redirect(to)) => Ok(Reply::Redirect(to)),
                Some(Page::Status(status)) => Ok(Reply::Status(status)),
                Some(Page::Short(bytes, told)) => {
                    length(Some(told))?;
                    sink(&bytes)?;
                    Ok(Reply::Body)
                }
                Some(Page::Body(bytes)) => {
                    length(Some(bytes.len() as u64))?;
                    for piece in bytes.chunks(CHUNK) {
                        sink(piece)?;
                    }
                    Ok(Reply::Body)
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::fake::{FakeWeb, Page};
    use super::*;
    use tempfile::TempDir;

    fn epub() -> Vec<u8> {
        let mut zip = zip::ZipWriter::new(io::Cursor::new(Vec::new()));
        for (name, bytes) in [
            ("mimetype", EPUB_MIMETYPE.as_bytes()),
            ("c1.xhtml", &b"one"[..]),
        ] {
            zip.start_file(name, zip::write::SimpleFileOptions::default())
                .unwrap();
            zip.write_all(bytes).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }

    fn store(dir: &TempDir, web: &FakeWeb) -> WebStore {
        WebStore::new(dir.path().to_owned(), Box::new(web.clone()))
    }

    const BOOK: &str = "https://books.example.org/frankenstein.epub";

    /// The window gives the books of its library, adding none
    fn list(store: &WebStore, seq: u64, books: Vec<WebBook>) {
        store.use_books("load", seq, books, vec![]);
    }

    #[test]
    fn the_id_of_a_book_is_its_url_the_same_everywhere() {
        let id = book_id(BOOK);
        // The web release makes the same id (`bookIdOf` of the window)
        assert_eq!(id, "url:fe7767be77afd8d4");
        assert_ne!(id, book_id("https://books.example.org/other.epub"));
        assert!(is_web_id(&id));
        assert!(!is_web_id("drive:abc"));
        assert!(!is_web_id("url:../../etc/passwd"));
    }

    #[test]
    fn only_https_addresses_of_public_hosts_are_taken() {
        assert!(check_url(BOOK).is_ok());
        assert!(check_url("  https://standardebooks.org/a.epub ").is_ok());
        assert!(check_url("http://books.example.org/a.epub")
            .unwrap_err()
            .contains("https"));
        for refused in [
            "https://localhost/a.epub",
            "https://nas/a.epub",
            "https://printer.local/a.epub",
            "https://box.home.arpa/a.epub",
            "https://127.0.0.1/a.epub",
            "https://10.0.0.2/a.epub",
            "https://192.168.1.5/a.epub",
            "https://172.20.0.1/a.epub",
            "https://169.254.1.1/a.epub",
            "https://100.64.0.1/a.epub",
            "https://0x7f000001/a.epub",
            "https://[::1]/a.epub",
            "https://[::ffff:127.0.0.1]/a.epub",
            "https://[fd00::1]/a.epub",
            "https://[fe80::1]/a.epub",
            "https://[2001:db8::1]/a.epub",
            "https://[3fff::1]/a.epub",
            "https://[3fff:fff::1]/a.epub",
        ] {
            assert!(check_url(refused).is_err(), "{refused} was taken");
        }
        // A public name that starts like a private address
        assert!(check_url("https://0.gravatar.com/a.epub").is_ok());
        assert!(check_url("https://[2606:4700::1]/a.epub").is_ok());
        // Past `3fff::/20`, as the window judges it
        assert!(check_url("https://[3fff:1000::1]/a.epub").is_ok());
        assert!(check_url("https://[3ff0::1]/a.epub").is_ok());
        assert!(check_url("not a url").is_err());
        assert!(check_url("file:///etc/passwd").is_err());
    }

    #[test]
    fn a_book_added_is_downloaded_once_and_listed() {
        let dir = TempDir::new().unwrap();
        let web = FakeWeb::with(&[(BOOK, Page::Body(epub()))]);
        let store = store(&dir, &web);
        let mut steps = Vec::new();
        let book = store.add(BOOK, &mut |step| steps.push(step)).unwrap();
        assert_eq!(book.id, book_id(BOOK));
        // Its download told how far it was, to its end
        let total = Some(epub().len() as u64);
        assert_eq!(steps.first(), Some(&Progress { received: 0, total }));
        assert_eq!(
            steps.last(),
            Some(&Progress {
                received: epub().len() as u64,
                total
            })
        );
        assert_eq!(book.size, Some(epub().len() as u64));
        // The window keeps it and gives it back
        list(&store, 1, vec![book.clone()]);
        let files = store.files();
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].file_name, "frankenstein.epub");
        assert_eq!(files[0].source, Source::Web);
        assert!(files[0].cached);
        // Added again: its copy here is taken, with no download
        web.remove(BOOK);
        assert_eq!(store.add(BOOK, &mut |_| {}).unwrap(), book);
        // Read offline after
        store.fetch(&book.id, &mut |_| {}).unwrap();
        let entries = crate::library::book_entries(&store.cache_path(&book.id).unwrap()).unwrap();
        assert_eq!(entries, ["mimetype", "c1.xhtml"]);
    }

    #[test]
    fn a_file_that_is_not_an_epub_is_refused_and_not_kept() {
        let dir = TempDir::new().unwrap();
        let page = "https://books.example.org/page.html";
        let web = FakeWeb::with(&[(page, Page::Body(b"<html>".to_vec()))]);
        let store = store(&dir, &web);
        assert_eq!(
            store.add(page, &mut |_| {}).unwrap_err(),
            "This address does not give an EPUB or Kindle book"
        );
        assert!(store.files().is_empty());
        // Nor a zip that is not a book
        let zip = {
            let mut zip = zip::ZipWriter::new(io::Cursor::new(Vec::new()));
            zip.start_file("a.txt", zip::write::SimpleFileOptions::default())
                .unwrap();
            zip.finish().unwrap().into_inner()
        };
        web.set(page, Page::Body(zip));
        assert!(store.add(page, &mut |_| {}).is_err());
        assert_eq!(fs::read_dir(dir.path().join("web")).unwrap().count(), 0);
    }

    #[test]
    fn a_book_over_100_mb_is_refused_before_any_byte() {
        let dir = TempDir::new().unwrap();
        let web = FakeWeb::with(&[(BOOK, Page::Short(Vec::new(), MAX_WEB_BOOK + 1))]);
        let store = store(&dir, &web);
        assert!(store.add(BOOK, &mut |_| {}).unwrap_err().contains("100 MB"));
        assert!(store.files().is_empty());
        assert_eq!(fs::read_dir(dir.path().join("web")).unwrap().count(), 0);
    }

    #[test]
    fn the_limit_of_a_book_is_the_one_of_the_web_release() {
        let api = include_str!("../../src/shared/api.ts");
        assert_eq!(MAX_WEB_BOOK, 100 * 1024 * 1024);
        assert!(api.contains("MAX_WEB_BOOK_BYTES = 100 * 1024 * 1024"));
        let worker = include_str!("../../../rss-reader-worker/src/book.ts");
        assert!(worker.contains("MAX_BOOK_BYTES = 100 * 1024 * 1024"));
    }

    #[test]
    fn redirects_are_followed_only_to_addresses_taken() {
        let dir = TempDir::new().unwrap();
        let web = FakeWeb::with(&[
            (
                "https://books.example.org/84",
                Page::Redirect("/84.epub".into()),
            ),
            ("https://books.example.org/84.epub", Page::Body(epub())),
            (
                "https://books.example.org/plain",
                Page::Redirect("http://books.example.org/84.epub".into()),
            ),
            (
                "https://books.example.org/inside",
                Page::Redirect("https://192.168.1.1/84.epub".into()),
            ),
            (
                "https://books.example.org/loop",
                Page::Redirect("/loop".into()),
            ),
        ]);
        let store = store(&dir, &web);
        let book = store
            .add("https://books.example.org/84", &mut |_| {})
            .unwrap();
        // The book is the address added, not the one it went to
        assert_eq!(book.url, "https://books.example.org/84");
        for refused in ["plain", "inside", "loop"] {
            let url = format!("https://books.example.org/{refused}");
            assert!(store.add(&url, &mut |_| {}).is_err(), "{refused} was taken");
        }
    }

    #[test]
    fn a_link_that_no_longer_gives_the_book_says_so_and_a_copy_still_reads() {
        let dir = TempDir::new().unwrap();
        let web = FakeWeb::with(&[(BOOK, Page::Body(epub()))]);
        let here = store(&dir, &web);
        let book = here.add(BOOK, &mut |_| {}).unwrap();
        list(&here, 1, vec![book.clone()]);
        // Another device of the sync key, with no copy
        let other_dir = TempDir::new().unwrap();
        let other = store(&other_dir, &web);
        list(&other, 1, vec![book.clone()]);
        assert!(!other.files()[0].cached);
        assert_eq!(other.files()[0].size, book.size);
        for gone in [
            Page::Status(404),
            Page::Status(410),
            Page::Status(451),
            Page::Body(b"moved".to_vec()),
        ] {
            web.set(BOOK, gone);
            let error = other.fetch(&book.id, &mut |_| {}).unwrap_err();
            assert!(error.starts_with(DEAD_LINK), "{error}");
            assert!(!other.files()[0].cached);
        }
        // A server busy for a while, or no answer, is not a dead link
        for busy in [
            // Cut short, or a redirect with no address
            Page::Short(epub()[..100].to_vec(), epub().len() as u64),
            Page::Status(302),
            Page::Status(503),
            Page::Status(429),
            Page::Status(403),
            Page::Status(401),
        ] {
            web.set(BOOK, busy);
            let error = other.fetch(&book.id, &mut |_| {}).unwrap_err();
            assert!(!error.starts_with(DEAD_LINK), "{error}");
        }
        web.remove(BOOK);
        let error = other.fetch(&book.id, &mut |_| {}).unwrap_err();
        assert!(!error.starts_with(DEAD_LINK), "{error}");
        // The device with a copy reads it
        here.fetch(&book.id, &mut |_| {}).unwrap();
        // And the link working again downloads it
        web.set(BOOK, Page::Body(epub()));
        other.fetch(&book.id, &mut |_| {}).unwrap();
        assert!(other.files()[0].cached);
    }

    #[test]
    fn a_download_tells_its_progress_and_a_cancel_keeps_nothing() {
        let dir = TempDir::new().unwrap();
        let big = {
            let mut bytes = epub();
            // A zip read from its end: bytes before it are left alone
            let mut padded = vec![0u8; 300_000];
            padded.append(&mut bytes);
            padded
        };
        let web = FakeWeb::with(&[(BOOK, Page::Body(big.clone()))]);
        let store = store(&dir, &web);
        let book = WebBook {
            id: book_id(BOOK),
            url: BOOK.into(),
            size: None,
        };
        list(&store, 1, vec![book.clone()]);
        let mut steps = Vec::new();
        store.fetch(&book.id, &mut |step| steps.push(step)).unwrap();
        let total = Some(big.len() as u64);
        assert_eq!(steps.first(), Some(&Progress { received: 0, total }));
        assert_eq!(
            steps.last(),
            Some(&Progress {
                received: big.len() as u64,
                total
            })
        );
        // Cancelled on its way: no copy, no part
        list(&store, 2, vec![]);
        list(&store, 3, vec![book.clone()]);
        let cancelled = store.fetch(&book.id, &mut |step| {
            if step.received > 0 {
                store.cancel(&book.id);
            }
        });
        assert_eq!(cancelled, Err(CANCELLED.to_owned()));
        assert!(!store.is_cached(&book.id));
        assert_eq!(fs::read_dir(dir.path().join("web")).unwrap().count(), 0);
    }

    #[test]
    fn the_books_given_are_the_library_and_the_copies_of_others_go() {
        let dir = TempDir::new().unwrap();
        let other = "https://books.example.org/other.epub";
        let web = FakeWeb::with(&[(BOOK, Page::Body(epub())), (other, Page::Body(epub()))]);
        let store = store(&dir, &web);
        let kept = store.add(BOOK, &mut |_| {}).unwrap();
        let gone = store.add(other, &mut |_| {}).unwrap();
        list(&store, 1, vec![kept.clone(), gone.clone()]);
        // Removed on another device: its copy here is deleted
        list(
            &store,
            2,
            vec![
                kept.clone(),
                // An id that is not the one of its URL is not taken
                WebBook {
                    id: book_id("https://elsewhere.example.org/x.epub"),
                    url: other.into(),
                    size: None,
                },
                // Nor an address refused
                WebBook {
                    id: book_id("http://books.example.org/x.epub"),
                    url: "http://books.example.org/x.epub".into(),
                    size: None,
                },
            ],
        );
        let files = store.files();
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].id, kept.id);
        assert!(!store.is_cached(&gone.id));
        assert!(store.fetch(&gone.id, &mut |_| {}).is_err());
        // Removed here: the window gives a list without it
        list(&store, 3, vec![]);
        assert!(store.files().is_empty());
        assert!(!store.is_cached(&kept.id));
    }

    #[test]
    fn forgetting_this_device_deletes_the_copies() {
        let dir = TempDir::new().unwrap();
        let web = FakeWeb::with(&[(BOOK, Page::Body(epub()))]);
        let store = store(&dir, &web);
        let book = store.add(BOOK, &mut |_| {}).unwrap();
        store.forget_files().unwrap();
        assert!(store.files().is_empty());
        assert!(!store.is_cached(&book.id));
        // Nothing to forget is no problem
        store.forget_files().unwrap();
    }

    #[test]
    fn the_library_is_the_list_of_the_window_and_old_lists_are_left() {
        let dir = TempDir::new().unwrap();
        let other = "https://books.example.org/other.epub";
        let web = FakeWeb::with(&[(BOOK, Page::Body(epub())), (other, Page::Body(epub()))]);
        let store = store(&dir, &web);
        let kept = store.add(other, &mut |_| {}).unwrap();
        list(&store, 5, vec![kept.clone()]);
        // A book added is not in the library until the window gives it,
        // and its copy stays while the window says it is adding it
        let added = store.add(BOOK, &mut |_| {}).unwrap();
        assert_eq!(store.files().len(), 1);
        store.use_books("load", 6, vec![kept.clone()], vec![BOOK.into()]);
        assert!(store.is_cached(&added.id));
        list(&store, 7, vec![kept.clone(), added.clone()]);
        assert_eq!(store.files().len(), 2);
        // A list sent before the last one taken changes nothing
        list(&store, 4, vec![]);
        assert_eq!(store.files().len(), 2);
        assert!(store.is_cached(&kept.id));
        // A list of another load of the window starts the count again
        store.use_books("reload", 1, vec![added.clone()], vec![]);
        assert_eq!(store.files().len(), 1);
        assert!(!store.is_cached(&kept.id));
        // and counts within that load
        store.use_books("reload", 2, vec![], vec![]);
        assert!(store.files().is_empty());
        store.use_books("reload", 1, vec![added.clone()], vec![]);
        assert!(store.files().is_empty());
    }

    #[test]
    fn a_book_added_while_the_window_reloads_is_no_book_it_does_not_know() {
        let dir = TempDir::new().unwrap();
        let web = FakeWeb::with(&[(BOOK, Page::Body(epub()))]);
        let store = store(&dir, &web);
        // The add is sent, the window reloads and gives its list first,
        // knowing nothing of it, then the add ends
        store.use_books("load", 10, vec![], vec![BOOK.into()]);
        store.use_books("reload", 1, vec![], vec![]);
        let added = store.add(BOOK, &mut |_| {}).unwrap();
        // The book shows nowhere, and its copy goes with the next list
        assert!(store.files().is_empty());
        assert!(!store.has(&added.id));
        list(&store, 2, vec![]);
        assert!(!store.is_cached(&added.id));
    }

    #[test]
    fn a_book_added_during_a_log_out_is_not_kept_for_the_next_account() {
        let dir = TempDir::new().unwrap();
        let web = FakeWeb::with(&[(BOOK, Page::Body(epub()))]);
        let store = store(&dir, &web);
        store.use_books("load", 10, vec![], vec![BOOK.into()]);
        // Log out clears this device, then the add in flight ends
        store.forget_files().unwrap();
        let added = store.add(BOOK, &mut |_| {}).unwrap();
        assert!(store.files().is_empty());
        // The window starts again as new: its first list holds no book
        store.use_books("reload", 1, vec![], vec![]);
        assert!(store.files().is_empty());
        assert!(!store.is_cached(&added.id));
    }

    #[test]
    fn a_book_removed_while_it_downloads_keeps_no_copy() {
        let dir = TempDir::new().unwrap();
        // Several pieces, so the list without it comes on its way
        let mut big = vec![0u8; 300_000];
        big.extend(epub());
        let web = FakeWeb::with(&[(BOOK, Page::Body(big))]);
        let store = store(&dir, &web);
        let book = WebBook {
            id: book_id(BOOK),
            url: BOOK.into(),
            size: None,
        };
        list(&store, 1, vec![book.clone()]);
        let fetched = store.fetch(&book.id, &mut |step| {
            if step.received > 0 {
                list(&store, 2, vec![]);
            }
        });
        // Stopped as soon as the list without it came
        assert_eq!(fetched, Err(CANCELLED.to_owned()));
        assert!(!store.is_cached(&book.id));
        assert_eq!(fs::read_dir(dir.path().join("web")).unwrap().count(), 0);
        assert!(store.files().is_empty());
    }

    #[test]
    fn the_parts_of_a_download_the_app_quit_on_are_swept_on_start() {
        let dir = TempDir::new().unwrap();
        fs::create_dir_all(dir.path().join("web")).unwrap();
        fs::write(dir.path().join("web/abc.x.part"), b"half").unwrap();
        let _store = store(&dir, &FakeWeb::default());
        assert_eq!(fs::read_dir(dir.path().join("web")).unwrap().count(), 0);
    }

    #[test]
    fn the_file_name_of_a_book_is_the_end_of_its_url() {
        assert_eq!(file_name_of(BOOK), "frankenstein.epub");
        assert_eq!(
            file_name_of("https://example.org/books/Le%20Rouge.epub?x=1"),
            "Le Rouge.epub"
        );
        assert_eq!(file_name_of("https://example.org/84/"), "84");
        assert_eq!(file_name_of("https://example.org/"), "example.org");
    }

    /// The cases `reader-ui` holds too (its `test/web-source.test.ts`)
    fn source_cases() -> serde_json::Value {
        serde_json::from_str(include_str!(
            "../../../../package/reader-ui/test/fixture/book-sources.json"
        ))
        .unwrap()
    }

    #[test]
    fn a_book_of_gutenberg_comes_from_its_mirror_and_standard_ebooks_as_its_button_asks() {
        for case in source_cases()["downloads"].as_array().unwrap() {
            let (from, to) = (case["from"].as_str().unwrap(), case["to"].as_str().unwrap());
            assert_eq!(
                download_url_of(&Url::parse(from).unwrap()).as_str(),
                to,
                "{from}"
            );
            assert_eq!(
                asks_the_link_itself(&Url::parse(from).unwrap()),
                case["linkItself"].as_bool().unwrap(),
                "{from}"
            );
        }
        // Downloaded from there, the book keeping the address given
        let dir = TempDir::new().unwrap();
        let gutenberg = "https://www.gutenberg.org/ebooks/84.epub3.images";
        let web = FakeWeb::with(&[(
            "https://gutenberg.pglaf.org/cache/epub/84/pg84-images-3.epub",
            Page::Body(epub()),
        )]);
        let book = store(&dir, &web).add(gutenberg, &mut |_| {}).unwrap();
        assert_eq!(book.url, gutenberg);
        assert_eq!(book.id, book_id(gutenberg));
        // A miss of the mirror marks no dead link of the address given
        for missing in [
            Page::Status(404),
            Page::Body(b"<html></html>".to_vec()),
            Page::Redirect("http://gutenberg.pglaf.org/x.epub".to_owned()),
        ] {
            let other = TempDir::new().unwrap();
            let web = FakeWeb::with(&[(
                "https://gutenberg.pglaf.org/cache/epub/84/pg84-images-3.epub",
                missing,
            )]);
            let there = store(&other, &web);
            list(&there, 1, vec![book.clone()]);
            let error = there.fetch(&book.id, &mut |_| {}).unwrap_err();
            assert!(!error.starts_with(DEAD_LINK), "{error}");
        }
        // A dead link names the server that answered
        let web = FakeWeb::with(&[(BOOK, Page::Status(404))]);
        let error = store(&TempDir::new().unwrap(), &web)
            .add(BOOK, &mut |_| {})
            .unwrap_err();
        assert_eq!(error, "The server of books.example.org answered 404");
        // A query added asks the same file, whose 404 is a dead link
        let standard = "https://standardebooks.org/ebooks/a/b/downloads/a_b.epub";
        let web = FakeWeb::with(&[(
            "https://standardebooks.org/ebooks/a/b/downloads/a_b.epub?source=download",
            Page::Status(404),
        )]);
        let here = store(&TempDir::new().unwrap(), &web);
        list(
            &here,
            1,
            vec![WebBook {
                id: book_id(standard),
                url: standard.to_owned(),
                size: None,
            }],
        );
        let error = here.fetch(&book_id(standard), &mut |_| {}).unwrap_err();
        assert!(error.starts_with(DEAD_LINK), "{error}");
    }

    #[test]
    fn a_refusal_names_the_site() {
        for case in source_cases()["refusals"].as_array().unwrap() {
            // The rows of a download through the Worker are its own
            if case["server"].as_bool().unwrap() {
                continue;
            }
            let status = u16::try_from(case["status"].as_u64().unwrap()).unwrap();
            assert_eq!(
                refused_by(case["host"].as_str().unwrap(), status),
                case["text"].as_str().unwrap()
            );
        }
        let dir = TempDir::new().unwrap();
        let web = FakeWeb::with(&[(BOOK, Page::Status(403))]);
        let error = store(&dir, &web).add(BOOK, &mut |_| {}).unwrap_err();
        assert!(
            error.starts_with("books.example.org refused the download (403)"),
            "{error}"
        );
        // The site that answered, at the end of a redirect
        let web = FakeWeb::with(&[
            (
                BOOK,
                Page::Redirect("https://cdn.example.org/m.epub".to_owned()),
            ),
            ("https://cdn.example.org/m.epub", Page::Status(403)),
        ]);
        let error = store(&dir, &web).add(BOOK, &mut |_| {}).unwrap_err();
        assert!(
            error.starts_with("cdn.example.org refused the download (403)"),
            "{error}"
        );
    }

    #[test]
    fn a_link_of_a_folder_of_drive_is_refused_before_it_is_asked() {
        for case in source_cases()["links"].as_array().unwrap() {
            let url = case["url"].as_str().unwrap();
            assert_eq!(
                link_refusal_of(&Url::parse(url).unwrap()),
                case["refusal"].as_str(),
                "{url}"
            );
        }
        let web = FakeWeb::default();
        let folder = "https://drive.google.com/drive/folders/1FaKeF0lder?usp=sharing";
        let error = store(&TempDir::new().unwrap(), &web)
            .add(folder, &mut |_| {})
            .unwrap_err();
        assert_eq!(error, DRIVE_FOLDER);
    }

    #[test]
    fn drive_says_why_it_did_not_give_a_file() {
        for case in source_cases()["drive"].as_array().unwrap() {
            let at = case["at"].as_str().unwrap();
            let status = u16::try_from(case["status"].as_u64().unwrap()).unwrap();
            assert_eq!(
                drive_refusal_of(
                    &Url::parse(at).unwrap(),
                    status,
                    case["page"].as_str().unwrap()
                )
                .as_deref(),
                case["refusal"].as_str(),
                "{at}"
            );
        }
    }

    #[test]
    fn a_link_of_drive_names_no_file() {
        for case in source_cases()["names"].as_array().unwrap() {
            let url = case["url"].as_str().unwrap();
            assert_eq!(file_name_of(url), case["name"].as_str().unwrap(), "{url}");
        }
    }

    #[test]
    fn a_file_of_drive_comes_from_its_share_link() {
        let share = "https://drive.google.com/file/d/1FaKeDr1veF1le1d/view?usp=drive_link";
        let asked = "https://drive.google.com/uc?export=download&id=1FaKeDr1veF1le1d";
        let usercontent =
            "https://drive.usercontent.google.com/download?id=1FaKeDr1veF1le1d&export=download";
        let drive_with = |page: Page| {
            FakeWeb::with(&[
                (asked, Page::Redirect(usercontent.to_owned())),
                (usercontent, page),
            ])
        };
        let book = store(&TempDir::new().unwrap(), &drive_with(Page::Body(epub())))
            .add(share, &mut |_| {})
            .unwrap();
        // The book keeps the link given
        assert_eq!(book.url, share);
        assert_eq!(book.id, book_id(share));
        let shared = WebBook {
            id: book_id(share),
            url: share.to_owned(),
            size: None,
        };
        let fetch_with = |page: Page| {
            let here = store(&TempDir::new().unwrap(), &drive_with(page));
            list(&here, 1, vec![shared.clone()]);
            here.fetch(&shared.id, &mut |_| {}).unwrap_err()
        };
        // A file gone is a dead link, as Drive asks the same file
        let error = fetch_with(Page::Status(404));
        assert!(error.starts_with(DEAD_LINK), "{error}");
        // A file not shared with everyone: the sign in page
        assert_eq!(
            fetch_with(Page::Redirect(
                "https://accounts.google.com/ServiceLogin?service=wise".to_owned()
            )),
            DRIVE_PRIVATE
        );
        // A refusal of Drive itself names both of its reasons
        assert_eq!(fetch_with(Page::Status(403)), drive_refused(403));
        // A file too big to scan: its warning page
        let warning = format!(
            "<!DOCTYPE html><html><head>{}<title>Google Drive - Virus scan warning</title></head></html>",
            " ".repeat(5000)
        );
        assert_eq!(
            fetch_with(Page::Body(warning.into_bytes())),
            DRIVE_TOO_BIG_TO_SCAN
        );
        // Another page of Drive (a file downloaded too often) is no dead link
        assert_eq!(
            fetch_with(Page::Body(b"<!DOCTYPE html><html>Quota</html>".to_vec())),
            DRIVE_PAGE
        );
        // A file of Drive that is no page and no EPUB is a dead link
        let error = fetch_with(Page::Body(b"%PDF-1.7".to_vec()));
        assert!(error.starts_with(DEAD_LINK), "{error}");
    }

    #[test]
    fn a_sign_in_page_is_a_refusal_of_drive_only_when_drive_sent_there() {
        let sign_in = "https://accounts.google.com/ServiceLogin";
        let web = FakeWeb::with(&[
            (BOOK, Page::Redirect(sign_in.to_owned())),
            (sign_in, Page::Body(b"<html></html>".to_vec())),
        ]);
        let error = store(&TempDir::new().unwrap(), &web)
            .add(BOOK, &mut |_| {})
            .unwrap_err();
        assert_eq!(error, "This address does not give an EPUB or Kindle book");
        // Nor when a link of Drive names no file
        let home = "https://drive.google.com/drive/my-drive";
        let web = FakeWeb::with(&[
            (home, Page::Redirect(sign_in.to_owned())),
            (sign_in, Page::Body(b"<html></html>".to_vec())),
        ]);
        let error = store(&TempDir::new().unwrap(), &web)
            .add(home, &mut |_| {})
            .unwrap_err();
        assert_eq!(error, "This address does not give an EPUB or Kindle book");
    }

    #[test]
    fn the_dead_link_error_is_the_one_the_window_reads() {
        let api = include_str!("../../src/shared/api.ts");
        assert!(api.contains(&format!("DEAD_LINK = '{DEAD_LINK}'")));
    }
}
