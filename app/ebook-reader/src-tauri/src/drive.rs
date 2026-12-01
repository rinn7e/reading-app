// Copyright (C) 2026 Moremi Vannak
// SPDX-License-Identifier: MIT

//! Google Drive as storage for the books, never as an account: the sync
//! key is the account (`doc/account-model.md`). One device connects with
//! OAuth for native apps (PKCE, the answer of Google on a loopback address
//! on a desktop, a deep link on a phone later) and asks only `drive.file`
//! (the files this app made, the "R7E Ebook Reader" folder of My Drive and
//! its books, and the files the user picked for it in the Google Picker)
//! and `drive.appdata` (its hidden folder), never the profile. Drive itself
//! tells the email of the account (`about`), which the settings show so the
//! user knows which Drive is connected. The refresh token goes back to the
//! window, which keeps it in the encrypted box of the sync key, so every
//! device of the key uses the same storage without a Google step. A book of
//! Drive is named by its Drive file id, the same on every device, and a copy
//! of it is kept on this one once read.
//!
//! The requests go through `Http`, so the tests run on a fake Drive with no
//! network, and a debug build can talk to a fake server
//! (`EBOOK_READER_GOOGLE_URL`, `script/fake-google.ts`).

use std::cell::RefCell;
use std::collections::HashMap;
use std::fs;
use std::io::{self, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant, SystemTime};

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use url::Url;

/// What the app may do in the Drive of the user: the files it made or the
/// user picked for it, and its hidden folder. Both are non-sensitive scopes,
/// and neither reads the profile
pub const SCOPES: &str =
    "https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.appdata";

/// The name the folder of the books is made with, in My Drive. It is found
/// by its mark (`MARK_KEY`), so a user may rename it or move it
pub const FOLDER_NAME: &str = "R7E Ebook Reader";
/// The name the folder had before it was marked: a folder of that name the
/// app made is renamed and marked, with its books
pub const OLD_FOLDER_NAME: &str = "Ebook Reader";
/// The property the app sets on its files (`appProperties`, private to the
/// app): `library` on the folder of the books, `book` on a book picked
/// elsewhere in Drive (Import from Google Drive), so every device of the key
/// lists it with the folder
pub const MARK_KEY: &str = "r7EbookReader";
pub const FOLDER_MARK: &str = "library";
pub const BOOK_MARK: &str = "book";
const FOLDER_TYPE: &str = "application/vnd.google-apps.folder";
const EPUB_TYPE: &str = "application/epub+zip";

/// How long the list of the books of Drive is kept before the next scan
/// asks Drive again
pub const LIST_EVERY: Duration = Duration::from_secs(60);

/// How long the browser has to bring back the answer of Google
const CONNECT_TIMEOUT: Duration = Duration::from_secs(5 * 60);

/// The id of a book of Drive: `drive:` and its Drive file id
pub const ID_PREFIX: &str = "drive:";

/// The Drive file id of a book id, if it is one of Drive. A Drive file id
/// is letters, digits, `-` and `_`, so it can never name a path
pub fn file_id_of(id: &str) -> Option<&str> {
    id.strip_prefix(ID_PREFIX).filter(|file| is_file_id(file))
}

/// Whether a Drive file id can name a book: it goes into the name of its
/// copy on this device, so an id of another shape is never taken, whoever
/// sent it
fn is_file_id(file: &str) -> bool {
    !file.is_empty()
        && file.len() <= 200
        && file
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

pub fn book_id(file_id: &str) -> String {
    format!("{ID_PREFIX}{file_id}")
}

// --- The OAuth client and the addresses of Google

/// The OAuth client of the app, given to the build: one client for every
/// platform, since a refresh token belongs to the client that made it. A
/// desktop client of Google comes with a secret that is not secret (it
/// ships in every copy of the app), which its token endpoint still asks for
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OAuthClient {
    pub id: String,
    pub secret: Option<String>,
}

fn non_empty(value: Option<&str>) -> Option<String> {
    value.filter(|v| !v.trim().is_empty()).map(str::to_owned)
}

impl OAuthClient {
    /// The client named at build time (`EBOOK_READER_GOOGLE_CLIENT_ID`, and
    /// `EBOOK_READER_GOOGLE_CLIENT_SECRET` for a desktop client), none in a
    /// build without one: Drive then says it is not set up. A phone is built
    /// with the client of the computer, so it renews the refresh token the
    /// sync key brings, which belongs to that client
    pub fn from_build() -> Option<OAuthClient> {
        Self::of(
            option_env!("EBOOK_READER_GOOGLE_CLIENT_ID"),
            option_env!("EBOOK_READER_GOOGLE_CLIENT_SECRET"),
        )
    }

    pub fn of(id: Option<&str>, secret: Option<&str>) -> Option<OAuthClient> {
        non_empty(id).map(|id| OAuthClient {
            id,
            secret: non_empty(secret),
        })
    }
}

/// What the Google Picker needs besides the OAuth client, given to the
/// build like it: an API key (restricted to the Picker API) and the app id
/// (the number of the Google Cloud project, which lets the picked files be
/// opened under `drive.file`). None in a build without both: Import from
/// Google Drive is then not offered
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PickerKeys {
    pub api_key: String,
    pub app_id: String,
}

impl PickerKeys {
    /// The keys named at build time (`EBOOK_READER_GOOGLE_API_KEY` and
    /// `EBOOK_READER_GOOGLE_APP_ID`)
    pub fn from_build() -> Option<PickerKeys> {
        Self::of(
            option_env!("EBOOK_READER_GOOGLE_API_KEY"),
            option_env!("EBOOK_READER_GOOGLE_APP_ID"),
        )
    }

    pub fn of(api_key: Option<&str>, app_id: Option<&str>) -> Option<PickerKeys> {
        Some(PickerKeys {
            api_key: non_empty(api_key)?,
            app_id: non_empty(app_id)?,
        })
    }
}

/// Where the requests go: Google, or a fake server on one address
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Endpoints {
    pub auth: String,
    pub token: String,
    pub revoke: String,
    pub api: String,
    pub upload: String,
    /// The script of the Google Picker, which the page of the Picker loads
    pub picker: String,
}

impl Endpoints {
    pub fn google() -> Endpoints {
        Endpoints {
            auth: "https://accounts.google.com/o/oauth2/v2/auth".into(),
            token: "https://oauth2.googleapis.com/token".into(),
            revoke: "https://oauth2.googleapis.com/revoke".into(),
            api: "https://www.googleapis.com/drive/v3".into(),
            upload: "https://www.googleapis.com/upload/drive/v3".into(),
            picker: "https://apis.google.com/js/api.js".into(),
        }
    }

    /// Every address on one server, under the paths of Google: a fake one
    pub fn at(base: &str) -> Endpoints {
        let base = base.trim_end_matches('/');
        Endpoints {
            auth: format!("{base}/o/oauth2/v2/auth"),
            token: format!("{base}/token"),
            revoke: format!("{base}/revoke"),
            api: format!("{base}/drive/v3"),
            upload: format!("{base}/upload/drive/v3"),
            picker: format!("{base}/js/api.js"),
        }
    }
}

// --- PKCE and the answer of Google

/// The proof of PKCE: the verifier stays here, the challenge goes to Google
/// in the address the browser opens
#[derive(Debug, PartialEq, Eq)]
pub struct Pkce {
    pub verifier: String,
    pub challenge: String,
}

/// The verifier is 32 random bytes as base64url (43 characters), the
/// challenge its SHA-256 as base64url (`S256`)
pub fn pkce(random: &[u8; 32]) -> Pkce {
    let verifier = URL_SAFE_NO_PAD.encode(random);
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    Pkce {
        verifier,
        challenge,
    }
}

pub fn random_bytes() -> io::Result<[u8; 32]> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|error| io::Error::other(error.to_string()))?;
    Ok(bytes)
}

/// The address the browser opens to ask the user for Drive
pub fn authorize_url(
    endpoints: &Endpoints,
    client: &OAuthClient,
    redirect_uri: &str,
    challenge: &str,
    state: &str,
) -> String {
    let mut url = Url::parse(&endpoints.auth).expect("the address of Google is a URL");
    url.query_pairs_mut()
        .append_pair("client_id", &client.id)
        .append_pair("redirect_uri", redirect_uri)
        .append_pair("response_type", "code")
        .append_pair("scope", SCOPES)
        .append_pair("code_challenge", challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("state", state)
        // A refresh token every time, which the other devices use
        .append_pair("access_type", "offline")
        .append_pair("prompt", "consent");
    url.into()
}

/// The code in the address Google sent the browser back to, once its state
/// is the one sent (an answer to another request is refused)
pub fn code_of(redirect: &Url, state: &str) -> Result<String, String> {
    let pairs: HashMap<_, _> = redirect.query_pairs().into_owned().collect();
    if let Some(error) = pairs.get("error") {
        return Err(if error == "access_denied" {
            "Google Drive was not allowed".to_owned()
        } else {
            format!("Google refused: {error}")
        });
    }
    if pairs.get("state").map(String::as_str) != Some(state) {
        return Err("The answer of Google was for another request".to_owned());
    }
    pairs
        .get("code")
        .cloned()
        .ok_or_else(|| "The answer of Google had no code".to_owned())
}

/// A page of one line for the browser, its text escaped (an error of
/// Google is put in it)
fn page(text: &str) -> String {
    let text = text
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;");
    format!(
        "<!doctype html><meta charset=utf-8><title>R7E Ebook Reader</title>\
<body style=\"font-family:system-ui;text-align:center;padding-top:20vh\"><p>{text}</p>"
    )
}

/// How long a connection to the loopback may take to send its request line,
/// and how long that line may be: a connection a browser opens ahead and
/// leaves idle, or one that sends a byte now and then, is given up after it
const REQUEST_TIMEOUT: Duration = Duration::from_secs(2);
const MAX_REQUEST_LINE: usize = 8192;

/// Reads what is left of a request (its headers) without waiting long: a
/// socket closed with bytes unread is reset, and the browser would show an
/// error instead of the page
fn drain(stream: &mut TcpStream) {
    let mut buffer = [0u8; 4096];
    let _ = stream.set_read_timeout(Some(Duration::from_millis(50)));
    for _ in 0..16 {
        match stream.read(&mut buffer) {
            Ok(n) if n > 0 => {}
            _ => return,
        }
    }
}

/// The first line of a request, read until its time or its length runs out
fn request_line(stream: &mut TcpStream) -> Option<String> {
    stream.set_nonblocking(false).ok()?;
    let until = Instant::now() + REQUEST_TIMEOUT;
    let mut line = Vec::new();
    let mut byte = [0u8; 1];
    while line.len() < MAX_REQUEST_LINE {
        let left = until.checked_duration_since(Instant::now())?;
        stream
            .set_read_timeout(Some(left.max(Duration::from_millis(1))))
            .ok()?;
        match stream.read(&mut byte) {
            Ok(1) if byte[0] == b'\n' => return String::from_utf8(line).ok(),
            Ok(1) => line.push(byte[0]),
            _ => return None,
        }
    }
    None
}

/// Waits on a loopback address for the browser to come back from Google
/// with the answer to the request of `state`, answers it with a page that
/// sends the user back to the app, and gives its code. Anything else (a
/// connection that sends nothing, `/favicon.ico`, an answer to another
/// request) is answered and left, and the wait goes on until `timeout`
pub fn wait_for_redirect(
    listener: &TcpListener,
    state: &str,
    timeout: Duration,
) -> Result<String, String> {
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let until = Instant::now() + timeout;
    loop {
        match listener.accept() {
            Ok((stream, _)) => {
                if let Some(answer) = answer_redirect(stream, port, state) {
                    return answer;
                }
                if Instant::now() >= until {
                    return Err("Google Drive was not connected in time".to_owned());
                }
            }
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                if Instant::now() >= until {
                    return Err("Google Drive was not connected in time".to_owned());
                }
                std::thread::sleep(Duration::from_millis(100));
            }
            Err(error) => return Err(error.to_string()),
        }
    }
}

/// The answer of Google in one connection, if it is the one waited for
fn answer_redirect(
    mut stream: TcpStream,
    port: u16,
    state: &str,
) -> Option<Result<String, String>> {
    // `GET /?code=...&state=... HTTP/1.1`
    let line = request_line(&mut stream);
    drain(&mut stream);
    let url = line
        .and_then(|line| line.split_whitespace().nth(1).map(str::to_owned))
        .and_then(|target| Url::parse(&format!("http://127.0.0.1:{port}{target}")).ok());
    let ours = url.as_ref().filter(|url| {
        url.path() == "/"
            && url
                .query_pairs()
                .any(|(key, value)| key == "state" && value == state)
    });
    let answer = ours.map(|url| code_of(url, state));
    let (status, body) = match &answer {
        Some(Ok(_)) => (
            "200 OK",
            page("Google Drive is connected. You can close this tab and go back to R7E Ebook Reader."),
        ),
        Some(Err(error)) => ("200 OK", page(&format!("{error}. You can close this tab."))),
        None => ("404 Not Found", String::new()),
    };
    let _ = write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    answer
}

// --- The Google Picker

/// How long the user has to pick books in the browser
const PICK_TIMEOUT: Duration = Duration::from_secs(10 * 60);

/// The longest answer of the page of the Picker (the ids picked)
const MAX_PICKED_BODY: usize = 256 * 1024;

/// A value put in a script of a page: JSON, with `<` escaped so no text can
/// end the script
fn script_value(value: &Value) -> String {
    value.to_string().replace('<', "\\u003c")
}

/// The page of the Picker, served on the loopback for one import: it loads
/// the Picker of Google with the access token of the app (the Picker then
/// shows the Drive of the account the app is connected with), shows only
/// EPUB files, sends the ids picked back to the loopback (`/picked`), none
/// when the user cancels or closes the tab, and says what the import did
pub fn picker_page(script: &str, keys: &PickerKeys, access: &str, state: &str) -> String {
    let config = script_value(&json!({
        "token": access,
        "apiKey": keys.api_key,
        "appId": keys.app_id,
        "state": state,
        "type": EPUB_TYPE,
    }));
    let script = script_value(&json!(script));
    format!(
        r#"<!doctype html><meta charset=utf-8><title>Import from Google Drive</title>
<body style="font-family:system-ui;text-align:center;padding-top:20vh">
<p id=status>Opening Google Drive…</p>
<script>
const config = {config};
const say = (text) => {{ document.getElementById('status').textContent = text }};
const picked = '/picked?state=' + encodeURIComponent(config.state);
let sent = false;
// The answer comes once the books picked joined the library
const send = (ids) => {{
  sent = true;
  if (ids.length > 0) say('Importing…');
  fetch(picked, {{ method: 'POST', body: JSON.stringify({{ ids }}) }})
    .then((response) => (response.ok ? response.json() : Promise.reject()))
    .then(
      ({{ count, failed }}) => say(
        (ids.length === 0 ? 'Nothing was imported.'
          : count === 1 ? '1 book joined your library.'
          : count + ' books joined your library.')
        + (failed.length === 0 ? '' : ' Not imported: ' + failed.join('; ') + '.')
        + ' You can close this tab and go back to R7E Ebook Reader.'),
      () => say('R7E Ebook Reader did not answer. You can close this tab.'),
    );
}};
// A tab closed with nothing picked ends the wait of the app
addEventListener('pagehide', () => {{
  if (!sent) navigator.sendBeacon(picked, JSON.stringify({{ ids: [] }}));
}});
const open = () => gapi.load('picker', () => {{
  const view = new google.picker.DocsView(google.picker.ViewId.DOCS)
    .setMimeTypes(config.type)
    .setIncludeFolders(true)
    .setSelectFolderEnabled(false);
  new google.picker.PickerBuilder()
    .addView(view)
    .enableFeature(google.picker.Feature.MULTISELECT_ENABLED)
    .setOAuthToken(config.token)
    .setDeveloperKey(config.apiKey)
    .setAppId(config.appId)
    .setTitle('Import books into R7E Ebook Reader')
    .setCallback((data) => {{
      if (data.action === google.picker.Action.PICKED) {{
        send(data.docs.map((doc) => doc.id));
      }} else if (data.action === google.picker.Action.CANCEL) {{
        send([]);
      }}
    }})
    .build()
    .setVisible(true);
}});
const loader = document.createElement('script');
loader.src = {script};
loader.onload = open;
loader.onerror = () => say('Google Drive could not be reached. You can close this tab.');
document.head.appendChild(loader);
</script>"#
    )
}

/// A request of the browser on the loopback, read whole
struct LoopbackRequest {
    method: String,
    url: Url,
    body: Vec<u8>,
}

/// One line of a request, until the time runs out
fn read_line(stream: &mut TcpStream, until: Instant) -> Option<String> {
    let mut line = Vec::new();
    let mut byte = [0u8; 1];
    while line.len() < MAX_REQUEST_LINE {
        let left = until.checked_duration_since(Instant::now())?;
        stream
            .set_read_timeout(Some(left.max(Duration::from_millis(1))))
            .ok()?;
        match stream.read(&mut byte) {
            Ok(1) if byte[0] == b'\n' => {
                return String::from_utf8(line)
                    .ok()
                    .map(|line| line.trim_end_matches('\r').to_owned())
            }
            Ok(1) => line.push(byte[0]),
            _ => return None,
        }
    }
    None
}

/// A request with its headers and its body (at most `MAX_PICKED_BODY`),
/// read before `until`
fn read_request(stream: &mut TcpStream, port: u16, until: Instant) -> Option<LoopbackRequest> {
    stream.set_nonblocking(false).ok()?;
    let first = read_line(stream, until)?;
    let mut parts = first.split_whitespace();
    let method = parts.next()?.to_owned();
    let url = Url::parse(&format!("http://127.0.0.1:{port}{}", parts.next()?)).ok()?;
    let mut length = 0usize;
    for _ in 0..100 {
        let header = read_line(stream, until)?;
        if header.is_empty() {
            if length > MAX_PICKED_BODY {
                return None;
            }
            let mut body = vec![0u8; length];
            let left = until.checked_duration_since(Instant::now())?;
            stream.set_read_timeout(Some(left)).ok()?;
            stream.read_exact(&mut body).ok()?;
            return Some(LoopbackRequest { method, url, body });
        }
        if let Some((name, value)) = header.split_once(':') {
            if name.trim().eq_ignore_ascii_case("content-length") {
                length = value.trim().parse().ok()?;
            }
        }
    }
    None
}

fn reply(stream: &mut TcpStream, status: &str, kind: &str, body: &str) {
    let _ = write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: {kind}; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
}

/// The ids in the answer of the page of the Picker; an id of another shape
/// is left out
fn picked_ids(body: &[u8]) -> Vec<String> {
    serde_json::from_slice::<Value>(body)
        .ok()
        .and_then(|value| value.get("ids").and_then(Value::as_array).cloned())
        .into_iter()
        .flatten()
        .filter_map(|id| id.as_str().filter(|id| is_file_id(id)).map(str::to_owned))
        .fold(Vec::new(), |mut ids, id| {
            if !ids.contains(&id) {
                ids.push(id);
            }
            ids
        })
}

/// What an import did: how many books joined the library, and why each
/// other one picked did not
#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Imported {
    pub count: usize,
    pub failed: Vec<String>,
}

/// The most connections to the page of the Picker at a time: a browser
/// opens a few; any more come from another program
const MAX_CONNECTIONS: usize = 32;

/// The ids picked, with where to send what the import did
type Picked = (Vec<String>, std::sync::mpsc::Sender<Imported>);

/// The connections being served, so they can all be closed once the wait
/// is over
type Open = Arc<Mutex<HashMap<u64, TcpStream>>>;

/// Serves the page of the Picker on a loopback address (`/?state=...`),
/// waits for the ids picked (`POST /picked?state=...`, none when the user
/// cancels or closes the tab), runs `import` on them and answers the page
/// with what it did. A request without the state (another program,
/// `/favicon.ico`) is answered with nothing, and the wait goes on until
/// `timeout`. Each connection is served on a thread of its own, waited on
/// until the wait is over: a browser opens connections ahead and sends a
/// request on one of them later (the ids, once the user picked), so a
/// connection that is idle now is never answered nor closed early; every
/// one left is closed when the wait ends
pub fn wait_for_picked(
    listener: &TcpListener,
    state: &str,
    page: &str,
    timeout: Duration,
    import: impl FnOnce(Vec<String>) -> Imported,
) -> Result<Imported, String> {
    let open: Open = Arc::default();
    let result = serve_until_picked(listener, state, page, timeout, &open, import);
    for stream in open.lock().unwrap().values() {
        let _ = stream.shutdown(std::net::Shutdown::Both);
    }
    result
}

fn serve_until_picked(
    listener: &TcpListener,
    state: &str,
    page: &str,
    timeout: Duration,
    open: &Open,
    import: impl FnOnce(Vec<String>) -> Imported,
) -> Result<Imported, String> {
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let until = Instant::now() + timeout;
    let (send_picked, picked) = std::sync::mpsc::channel::<Picked>();
    let mut next = 0u64;
    loop {
        if let Ok((ids, answer)) = picked.try_recv() {
            let imported = import(ids);
            let _ = answer.send(imported.clone());
            return Ok(imported);
        }
        match listener.accept() {
            Ok((stream, _)) => {
                let Ok(kept) = stream.try_clone() else {
                    continue;
                };
                let taken = {
                    let mut open = open.lock().unwrap();
                    // Any more are dropped
                    let room = open.len() < MAX_CONNECTIONS;
                    if room {
                        next += 1;
                        open.insert(next, kept);
                    }
                    room
                };
                if taken {
                    let (key, open, send_picked) = (next, open.clone(), send_picked.clone());
                    let (state, page) = (state.to_owned(), page.to_owned());
                    std::thread::spawn(move || {
                        serve_picker(stream, port, &state, &page, until, &send_picked, || {
                            open.lock().unwrap().remove(&key);
                        });
                        open.lock().unwrap().remove(&key);
                    });
                }
            }
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(100));
            }
            Err(error) => return Err(error.to_string()),
        }
        if Instant::now() >= until {
            return Err("No book was picked in time".to_owned());
        }
    }
}

/// One connection to the page of the Picker: the page, or the ids picked,
/// sent to `picked`, answered with what the import did. `keep` takes the
/// connection out of the ones closed when the wait ends, so the answer of
/// the import still reaches it
fn serve_picker(
    mut stream: TcpStream,
    port: u16,
    state: &str,
    page: &str,
    until: Instant,
    picked: &std::sync::mpsc::Sender<Picked>,
    keep: impl FnOnce(),
) {
    // A connection closed with nothing sent, or left idle until the end
    let Some(request) = read_request(&mut stream, port, until) else {
        return;
    };
    let ours = request
        .url
        .query_pairs()
        .any(|(key, value)| key == "state" && value == state);
    match (ours, request.method.as_str(), request.url.path()) {
        (true, "GET", "/") => reply(&mut stream, "200 OK", "text/html", page),
        (true, "POST", "/picked") => {
            keep();
            let (answer, imported) = std::sync::mpsc::channel();
            if picked.send((picked_ids(&request.body), answer)).is_err() {
                return;
            }
            match imported.recv() {
                Ok(imported) => reply(
                    &mut stream,
                    "200 OK",
                    "application/json",
                    &serde_json::to_string(&imported).unwrap_or_default(),
                ),
                // Another answer of the page was taken first
                Err(_) => reply(&mut stream, "409 Conflict", "text/plain", ""),
            }
        }
        _ => reply(&mut stream, "404 Not Found", "text/plain", ""),
    }
}

// --- The requests

pub struct Request {
    pub method: &'static str,
    pub url: String,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl Request {
    fn new(method: &'static str, url: String) -> Request {
        Request {
            method,
            url,
            headers: Vec::new(),
            body: Vec::new(),
        }
    }

    fn header(mut self, name: &str, value: &str) -> Request {
        self.headers.push((name.to_owned(), value.to_owned()));
        self
    }

    fn bearer(self, access: &str) -> Request {
        self.header("Authorization", &format!("Bearer {access}"))
    }

    fn form(self, pairs: &[(&str, &str)]) -> Request {
        let body = url::form_urlencoded::Serializer::new(String::new())
            .extend_pairs(pairs)
            .finish();
        let mut request = self.header("Content-Type", "application/x-www-form-urlencoded");
        request.body = body.into_bytes();
        request
    }

    fn json(self, value: &Value) -> Request {
        let mut request = self.header("Content-Type", "application/json; charset=utf-8");
        request.body = value.to_string().into_bytes();
        request
    }
}

pub struct Response {
    pub status: u16,
    pub body: Vec<u8>,
}

/// Sends a request and answers its status and body, whatever the status;
/// an error only when no answer came
pub trait Http: Send + Sync {
    fn send(&self, request: Request) -> Result<Response, String>;

    /// Sends a request and hands the body of a success (a 2xx status) to
    /// `sink` piece by piece as it arrives, so a large book is never held
    /// whole; the answer comes back with an empty body then, and whole for
    /// another status. An error of `sink` stops the request. By default the
    /// body is read whole by `send`, then handed over in one piece
    fn stream(
        &self,
        request: Request,
        sink: &mut dyn FnMut(&[u8]) -> Result<(), String>,
    ) -> Result<Response, String> {
        let response = self.send(request)?;
        if (200..300).contains(&response.status) {
            sink(&response.body)?;
            return Ok(Response {
                status: response.status,
                body: Vec::new(),
            });
        }
        Ok(response)
    }
}

/// The size of the pieces a download is read in
const CHUNK: usize = 64 * 1024;

/// The network, through ureq
pub struct Network(ureq::Agent);

/// A book is at most this big
const MAX_BODY: u64 = 512 * 1024 * 1024;

/// Whether a book of `len` bytes can be downloaded again (`MAX_BODY`)
fn fits_download(len: u64) -> Result<(), String> {
    if len > MAX_BODY {
        Err(format!(
            "This book is too big for Google Drive here (more than {} MB)",
            MAX_BODY / 1024 / 1024
        ))
    } else {
        Ok(())
    }
}

impl Network {
    pub fn new() -> Network {
        Network(
            ureq::AgentBuilder::new()
                .timeout_connect(Duration::from_secs(10))
                .timeout_read(Duration::from_secs(60))
                .user_agent(concat!(
                    "ebook-reader/",
                    env!("CARGO_PKG_VERSION"),
                    " (+https://github.com/rinn7e/reading-app)"
                ))
                .build(),
        )
    }
}

impl Network {
    fn call(&self, request: &Request) -> Result<ureq::Response, String> {
        let mut call = self.0.request(request.method, &request.url);
        for (name, value) in &request.headers {
            call = call.set(name, value);
        }
        let answer = if request.body.is_empty() && request.method == "GET" {
            call.call()
        } else {
            call.send_bytes(&request.body)
        };
        match answer {
            Ok(response) | Err(ureq::Error::Status(_, response)) => Ok(response),
            Err(ureq::Error::Transport(error)) => {
                Err(format!("Cannot reach Google Drive ({error})"))
            }
        }
    }
}

fn too_big() -> String {
    "The answer of Google Drive is too big".to_owned()
}

/// Hands what `reader` gives to `sink` in pieces of `CHUNK`, refusing more
/// than `cap` bytes; how many came
fn pour(
    reader: &mut dyn Read,
    cap: u64,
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
            return Err(too_big());
        }
        sink(&buffer[..read])?;
    }
}

impl Http for Network {
    fn send(&self, request: Request) -> Result<Response, String> {
        let response = self.call(&request)?;
        let status = response.status();
        let mut body = Vec::new();
        response
            .into_reader()
            .take(MAX_BODY + 1)
            .read_to_end(&mut body)
            .map_err(|e| e.to_string())?;
        // Cut off, it would be kept as a broken book
        if body.len() as u64 > MAX_BODY {
            return Err(too_big());
        }
        Ok(Response { status, body })
    }

    fn stream(
        &self,
        request: Request,
        sink: &mut dyn FnMut(&[u8]) -> Result<(), String>,
    ) -> Result<Response, String> {
        let response = self.call(&request)?;
        let status = response.status();
        if !(200..300).contains(&status) {
            let mut body = Vec::new();
            response
                .into_reader()
                .take(MAX_BODY)
                .read_to_end(&mut body)
                .map_err(|e| e.to_string())?;
            return Ok(Response { status, body });
        }
        pour(&mut response.into_reader(), MAX_BODY, sink)?;
        Ok(Response {
            status,
            body: Vec::new(),
        })
    }
}

// --- The client of Drive

/// A book of Drive: a file of the folder of the books, or one picked
/// elsewhere in Drive (`imported`)
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DriveFile {
    pub id: String,
    pub name: String,
    /// Milliseconds since 1970
    pub modified_at: f64,
    /// Picked in the Google Picker where it is, outside the folder of the
    /// books: removing it from the library leaves the file in Drive
    #[serde(default)]
    pub imported: bool,
    /// Its size in bytes, as Drive tells it; none in a listing kept before
    /// sizes were asked
    #[serde(default)]
    pub size: Option<u64>,
}

pub struct AccessToken {
    pub token: String,
    pub expires_in: Duration,
}

/// The message of a token Google no longer takes: the user removed the
/// access of the app, or another device disconnected Drive
pub const REVOKED: &str = "Google Drive is no longer connected: connect it again";

pub struct Drive<'a> {
    pub http: &'a dyn Http,
    pub endpoints: &'a Endpoints,
    pub client: &'a OAuthClient,
}

fn json_of(response: &Response) -> Value {
    serde_json::from_slice(&response.body).unwrap_or(Value::Null)
}

fn refused(what: &str, response: &Response) -> String {
    let body = json_of(response);
    let reason = body
        .pointer("/error/message")
        .or_else(|| body.get("error_description"))
        .or_else(|| body.get("error"))
        .and_then(Value::as_str)
        .map_or_else(|| response.status.to_string(), str::to_owned);
    format!("{what} ({reason})")
}

/// What a request with an access token Drive no longer takes fails with
/// (expired, or revoked): the store asks for another one and tries again
pub const ACCESS_REFUSED: &str = "Google Drive refused the access of the app";

fn ok(what: &str, response: Response) -> Result<Response, String> {
    if (200..300).contains(&response.status) {
        Ok(response)
    } else {
        Err(refused(what, &response))
    }
}

/// `ok` for a request of the Drive API, made with an access token: a 401
/// says that token is no longer taken. The token endpoint keeps its own
/// reason (a wrong client is a 401 there too)
fn ok_drive(what: &str, response: Response) -> Result<Response, String> {
    if response.status == 401 {
        Err(ACCESS_REFUSED.to_owned())
    } else {
        ok(what, response)
    }
}

/// An RFC 3339 time of Drive (`2026-11-30T10:00:00.000Z`) as milliseconds
/// since 1970; 0 when it cannot be read
fn millis_of(time: &str) -> f64 {
    let parse = || -> Option<f64> {
        let (date, rest) = time.split_once('T')?;
        let mut date = date.split('-').map(|p| p.parse::<i64>().ok());
        let (y, m, d) = (date.next()??, date.next()??, date.next()??);
        let clock = rest.trim_end_matches('Z');
        let mut clock = clock.split(':');
        let (h, min) = (
            clock.next()?.parse::<i64>().ok()?,
            clock.next()?.parse::<i64>().ok()?,
        );
        let s = clock.next()?.parse::<f64>().ok()?;
        // Days from 1970 to the date (Howard Hinnant, days_from_civil)
        let y = if m <= 2 { y - 1 } else { y };
        let era = y.div_euclid(400);
        let yoe = y - era * 400;
        let mp = (m + 9) % 12;
        let doy = (153 * mp + 2) / 5 + d - 1;
        let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
        let days = era * 146_097 + doe - 719_468;
        Some(((days * 86_400 + h * 3600 + min * 60) as f64 + s) * 1000.0)
    };
    parse().unwrap_or(0.0)
}

/// A file as Drive answers it, `imported` when it is not in the folder of
/// the books (`folder`, none when the answer does not say)
fn file_of(value: &Value) -> Option<DriveFile> {
    file_in(value, None)
}

fn file_in(value: &Value, folder: Option<&str>) -> Option<DriveFile> {
    let imported = folder.is_some_and(|folder| {
        !value
            .get("parents")
            .and_then(Value::as_array)
            .is_some_and(|parents| parents.iter().any(|parent| parent.as_str() == Some(folder)))
    });
    Some(DriveFile {
        id: value
            .get("id")?
            .as_str()
            .filter(|id| is_file_id(id))?
            .to_owned(),
        name: value.get("name")?.as_str()?.to_owned(),
        modified_at: value
            .get("modifiedTime")
            .and_then(Value::as_str)
            .map_or(0.0, millis_of),
        imported,
        // Drive tells a size as a string, its numbers being 64 bits
        size: value
            .get("size")
            .and_then(Value::as_str)
            .and_then(|size| size.parse().ok()),
    })
}

fn is_epub_name(name: &str) -> bool {
    Path::new(name)
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("epub"))
}

/// A book as Drive answers it, `imported` when it is not in the folder of
/// the books: an EPUB by its type (the Picker shows that type, whatever the
/// name) or by its name
fn book_in(value: &Value, folder: &str) -> Option<DriveFile> {
    let kind = value.get("mimeType").and_then(Value::as_str);
    let book = file_in(value, Some(folder))?;
    (kind != Some(FOLDER_TYPE) && (kind == Some(EPUB_TYPE) || is_epub_name(&book.name)))
        .then_some(book)
}

/// A value of a query of Drive, in single quotes
fn quoted(value: &str) -> String {
    format!("'{}'", value.replace('\\', "\\\\").replace('\'', "\\'"))
}

/// The query term of the files that carry a mark of the app
fn marked(value: &str) -> String {
    format!(
        "appProperties has {{ key={} and value={} }}",
        quoted(MARK_KEY),
        quoted(value)
    )
}

/// The fields of a book Drive answers
const BOOK_FIELDS: &str = "id, name, mimeType, modifiedTime, parents, trashed, size";

impl Drive<'_> {
    fn client_pairs(&self) -> Vec<(&str, &str)> {
        let mut pairs = vec![("client_id", self.client.id.as_str())];
        if let Some(secret) = &self.client.secret {
            pairs.push(("client_secret", secret.as_str()));
        }
        pairs
    }

    /// The refresh token for the code Google gave the browser
    pub fn exchange(
        &self,
        code: &str,
        verifier: &str,
        redirect_uri: &str,
    ) -> Result<String, String> {
        let mut pairs = self.client_pairs();
        pairs.extend([
            ("code", code),
            ("code_verifier", verifier),
            ("redirect_uri", redirect_uri),
            ("grant_type", "authorization_code"),
        ]);
        let response = ok(
            "Google refused to connect Drive",
            self.http
                .send(Request::new("POST", self.endpoints.token.clone()).form(&pairs))?,
        )?;
        json_of(&response)
            .get("refresh_token")
            .and_then(Value::as_str)
            .map(str::to_owned)
            .ok_or_else(|| "Google gave no refresh token".to_owned())
    }

    /// An access token for the next hour, from the refresh token
    pub fn access_token(&self, refresh: &str) -> Result<AccessToken, String> {
        let mut pairs = self.client_pairs();
        pairs.extend([("refresh_token", refresh), ("grant_type", "refresh_token")]);
        let response = self
            .http
            .send(Request::new("POST", self.endpoints.token.clone()).form(&pairs))?;
        if json_of(&response).get("error").and_then(Value::as_str) == Some("invalid_grant") {
            return Err(REVOKED.to_owned());
        }
        let body = json_of(&ok("Google refused the Drive connection", response)?);
        Ok(AccessToken {
            token: body
                .get("access_token")
                .and_then(Value::as_str)
                .ok_or_else(|| "Google gave no access token".to_owned())?
                .to_owned(),
            expires_in: Duration::from_secs(
                body.get("expires_in")
                    .and_then(Value::as_u64)
                    .unwrap_or(3600),
            ),
        })
    }

    /// Forgets a refresh token at Google, so no device can use it again
    pub fn revoke(&self, refresh: &str) -> Result<(), String> {
        ok(
            "Google refused to disconnect Drive",
            self.http.send(
                Request::new("POST", self.endpoints.revoke.clone()).form(&[("token", refresh)]),
            )?,
        )
        .map(drop)
    }

    fn files_url(&self, query: &[(&str, &str)]) -> String {
        let mut url = Url::parse(&format!("{}/files", self.endpoints.api))
            .expect("the address of Drive is a URL");
        url.query_pairs_mut().extend_pairs(query);
        url.into()
    }

    /// The first file of a query, with its id only
    fn find(&self, access: &str, query: &str, what: &str) -> Result<Option<String>, String> {
        let url = self.files_url(&[
            ("q", query),
            ("spaces", "drive"),
            ("fields", "files(id)"),
            ("orderBy", "createdTime"),
        ]);
        let found = json_of(&ok_drive(
            what,
            self.http.send(Request::new("GET", url).bearer(access))?,
        )?);
        Ok(found
            .pointer("/files/0/id")
            .and_then(Value::as_str)
            .map(str::to_owned))
    }

    /// Changes the metadata of a file (its name, its marks, trashed)
    fn patch(
        &self,
        access: &str,
        file_id: &str,
        fields: &str,
        change: &Value,
    ) -> Result<Value, String> {
        let mut url = Url::parse(&format!("{}/files/{file_id}", self.endpoints.api))
            .expect("the address of Drive is a URL");
        url.query_pairs_mut().append_pair("fields", fields);
        Ok(json_of(&ok_drive(
            "Drive refused to change a file",
            self.http.send(
                Request::new("PATCH", url.into())
                    .bearer(access)
                    .json(change),
            )?,
        )?))
    }

    /// The folder of the books, found by its mark wherever the user moved it
    /// and whatever they named it, and made when this app has none yet. With
    /// `drive.file`, Drive shows the app only the files it made or was given,
    /// so a folder of the old name (`OLD_FOLDER_NAME`) is one a device of
    /// this app made before folders were marked: it is renamed and marked,
    /// with its books
    pub fn folder(&self, access: &str) -> Result<String, String> {
        let what = "Drive refused to find the folder of the books";
        let mark = marked(FOLDER_MARK);
        let query = format!(
            "{mark} and mimeType = {} and trashed = false",
            quoted(FOLDER_TYPE)
        );
        if let Some(id) = self.find(access, &query, what)? {
            return Ok(id);
        }
        let marks = json!({ MARK_KEY: FOLDER_MARK });
        let old = format!(
            "name = {} and mimeType = {} and trashed = false",
            quoted(OLD_FOLDER_NAME),
            quoted(FOLDER_TYPE)
        );
        if let Some(id) = self.find(access, &old, what)? {
            self.patch(
                access,
                &id,
                "id",
                &json!({ "name": FOLDER_NAME, "appProperties": marks }),
            )?;
            return Ok(id);
        }
        let made = json_of(&ok_drive(
            "Drive refused to make the folder of the books",
            self.http.send(
                Request::new("POST", self.files_url(&[("fields", "id")]))
                    .bearer(access)
                    .json(&json!({
                        "name": FOLDER_NAME,
                        "mimeType": FOLDER_TYPE,
                        "appProperties": marks,
                    })),
            )?,
        )?);
        made.get("id")
            .and_then(Value::as_str)
            .map(str::to_owned)
            .ok_or_else(|| "Drive made no folder".to_owned())
    }

    /// The email of the account the access is of. Drive tells it with the
    /// scopes the app has (`about`), so the app asks for no other scope
    pub fn email(&self, access: &str) -> Result<Option<String>, String> {
        let url = format!("{}/about?fields=user(emailAddress)", self.endpoints.api);
        let about = json_of(&ok_drive(
            "Drive refused to tell its account",
            self.http.send(Request::new("GET", url).bearer(access))?,
        )?);
        Ok(about
            .pointer("/user/emailAddress")
            .and_then(Value::as_str)
            .filter(|email| !email.is_empty())
            .map(str::to_owned))
    }

    /// The books: the files of the folder, and the files marked as books
    /// wherever they are (picked in the Google Picker), every page of them
    pub fn list(&self, access: &str, folder: &str) -> Result<Vec<DriveFile>, String> {
        let query = format!(
            "({} in parents or {}) and trashed = false",
            quoted(folder),
            marked(BOOK_MARK)
        );
        let fields = format!("nextPageToken, files({BOOK_FIELDS})");
        let mut files = Vec::new();
        let mut page: Option<String> = None;
        loop {
            let mut pairs = vec![
                ("q", query.as_str()),
                ("spaces", "drive"),
                ("pageSize", "1000"),
                ("fields", fields.as_str()),
            ];
            if let Some(token) = &page {
                pairs.push(("pageToken", token));
            }
            let body = json_of(&ok_drive(
                "Drive refused to list the books",
                self.http
                    .send(Request::new("GET", self.files_url(&pairs)).bearer(access))?,
            )?);
            files.extend(
                body.get("files")
                    .and_then(Value::as_array)
                    .into_iter()
                    .flatten()
                    .filter_map(|file| book_in(file, folder)),
            );
            match body.get("nextPageToken").and_then(Value::as_str) {
                Some(token) => page = Some(token.to_owned()),
                None => return Ok(files),
            }
        }
    }

    /// Marks a file the user picked as a book, so every device lists it. A
    /// file that is not an EPUB book (or in the trash) is left as it is, and
    /// said so in the inner error: a refusal of that file, not a failure of
    /// Drive
    pub fn import(
        &self,
        access: &str,
        folder: &str,
        file_id: &str,
    ) -> Result<Result<DriveFile, String>, String> {
        let mut url = Url::parse(&format!("{}/files/{file_id}", self.endpoints.api))
            .expect("the address of Drive is a URL");
        url.query_pairs_mut().append_pair("fields", BOOK_FIELDS);
        let file = json_of(&ok_drive(
            "Drive refused to open the book picked",
            self.http
                .send(Request::new("GET", url.into()).bearer(access))?,
        )?);
        let name = file.get("name").and_then(Value::as_str).unwrap_or(file_id);
        if book_in(&file, folder).is_none() {
            return Ok(Err(format!("{name} is not an EPUB book")));
        }
        // It would never be listed
        if file.get("trashed").and_then(Value::as_bool) == Some(true) {
            return Ok(Err(format!("{name} is in the trash of Google Drive")));
        }
        let marked = match self.patch(
            access,
            file_id,
            BOOK_FIELDS,
            &json!({ "appProperties": { MARK_KEY: BOOK_MARK } }),
        ) {
            Ok(marked) => marked,
            // The access, asked again by `with_drive`
            Err(error) if error == ACCESS_REFUSED => return Err(error),
            // A book shared with the user to view only cannot be marked
            Err(error) => return Ok(Err(format!("{name}: {error}"))),
        };
        Ok(book_in(&marked, folder).ok_or_else(|| format!("{name} is not an EPUB book")))
    }

    /// Takes the mark of a book picked elsewhere in Drive away: it leaves the
    /// library of every device, and stays where it is in Drive
    pub fn forget(&self, access: &str, file_id: &str) -> Result<(), String> {
        self.patch(
            access,
            file_id,
            "id",
            &json!({ "appProperties": { MARK_KEY: null } }),
        )
        .map(drop)
    }

    /// Downloads a book, handing its bytes to `sink` as they arrive
    pub fn download(
        &self,
        access: &str,
        file_id: &str,
        sink: &mut dyn FnMut(&[u8]) -> Result<(), String>,
    ) -> Result<(), String> {
        let url = format!("{}/files/{file_id}?alt=media", self.endpoints.api);
        ok_drive(
            "Drive refused to send the book",
            self.http
                .stream(Request::new("GET", url).bearer(access), sink)?,
        )
        .map(drop)
    }

    /// Uploads a book into the folder, in one request (metadata and bytes)
    pub fn upload(
        &self,
        access: &str,
        folder: &str,
        name: &str,
        bytes: &[u8],
    ) -> Result<DriveFile, String> {
        let boundary = format!(
            "ebook-reader-{}",
            URL_SAFE_NO_PAD.encode(random_bytes().map_err(|e| e.to_string())?)
        );
        let metadata = json!({ "name": name, "parents": [folder], "mimeType": EPUB_TYPE });
        let mut body = format!(
            "--{boundary}\r\nContent-Type: application/json; charset=utf-8\r\n\r\n{metadata}\r\n--{boundary}\r\nContent-Type: {EPUB_TYPE}\r\n\r\n"
        )
        .into_bytes();
        body.extend_from_slice(bytes);
        body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
        let url = format!(
            "{}/files?uploadType=multipart&fields=id,name,modifiedTime,size",
            self.endpoints.upload
        );
        let mut request = Request::new("POST", url).bearer(access).header(
            "Content-Type",
            &format!("multipart/related; boundary={boundary}"),
        );
        request.body = body;
        let made = json_of(&ok_drive(
            "Drive refused the book",
            self.http.send(request)?,
        )?);
        file_of(&made).ok_or_else(|| "Drive kept no book".to_owned())
    }

    /// Moves a book to the trash of Drive, where the user can take it back
    pub fn trash(&self, access: &str, file_id: &str) -> Result<(), String> {
        let url = format!("{}/files/{file_id}", self.endpoints.api);
        ok_drive(
            "Drive refused to move the book to its trash",
            self.http.send(
                Request::new("PATCH", url)
                    .bearer(access)
                    .json(&json!({ "trashed": true })),
            )?,
        )
        .map(drop)
    }
}

// --- The storage of this device

/// A connection made: the refresh token, which the window keeps in the box
/// of the sync key, and the email of its account, kept with it
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Connected {
    pub token: String,
    pub email: Option<String>,
}

/// How Drive is, as the window shows it
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DriveStatus {
    /// Whether this build has an OAuth client to connect with
    pub available: bool,
    pub connected: bool,
    /// Whether this build can open the Google Picker (`PickerKeys`)
    pub can_import: bool,
    /// Why the last request to Drive failed
    pub error: Option<String>,
}

// --- The books of Drive on this device

/// The books of Drive this device knows, and only `apply` changes them: a
/// list that came back, a book uploaded or imported here, a book trashed or
/// taken out of the library. Requests run
/// at the same time (a scan, a move to Drive, a removal), so each event
/// says what it saw: a list carries the tick it started at, and an upload
/// made after that tick stays although the list does not have it yet. Pure,
/// so the orders that requests can end in are tested as sequences of
/// events; what to save and which copies to forget come back as `Effects`
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Shelf {
    /// Every book, the last list and the uploads it did not know
    files: Vec<DriveFile>,
    /// The books uploaded or imported here, with the tick it happened at,
    /// until a list started after it shows them or leaves them out
    uploads: Vec<(DriveFile, u64)>,
    /// The books trashed or taken out here, with the tick it happened at,
    /// until a list started after it: a list that started before still has
    /// them
    trashes: Vec<(String, u64)>,
    /// The start of the last list taken: an older list that comes back
    /// later knows less, and is left
    listed: u64,
    /// Counts the events, to tell what a list may have missed
    tick: u64,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Event {
    /// A list of the folder that started at `started` (`start_list`)
    Listed { started: u64, files: Vec<DriveFile> },
    /// Uploaded into the folder, or imported from elsewhere in Drive
    Added(DriveFile),
    /// Trashed, or an imported book taken out of the library
    Removed(String),
}

/// What an event asks of the files of this device
#[derive(Debug, Default, PartialEq)]
pub struct Effects {
    /// The books to keep in `drive.json`, to show offline
    pub save: Option<Vec<DriveFile>>,
    /// The copies that may stay, every other one forgotten
    pub keep_only: Option<Vec<String>>,
    /// Copies to forget
    pub forget: Vec<String>,
}

impl Shelf {
    pub fn with_files(files: Vec<DriveFile>) -> Shelf {
        Shelf {
            files,
            ..Shelf::default()
        }
    }

    pub fn files(&self) -> &[DriveFile] {
        &self.files
    }

    pub fn has(&self, file_id: &str) -> bool {
        self.files.iter().any(|file| file.id == file_id)
    }

    /// The tick a list starts at, given back with its answer
    pub fn start_list(&mut self) -> u64 {
        self.tick += 1;
        self.tick
    }

    pub fn apply(&mut self, event: Event) -> Effects {
        self.tick += 1;
        match event {
            Event::Listed { started, .. } if started < self.listed => Effects::default(),
            Event::Listed { started, files } => {
                self.listed = started;
                // An upload after the start of the list stays until a later
                // list; one the list should have seen and did not is gone
                // from Drive (trashed on another device)
                self.uploads.retain(|(upload, at)| {
                    *at > started && !files.iter().any(|file| file.id == upload.id)
                });
                // A trash after the start of the list is not in it yet
                self.trashes.retain(|(_, at)| *at > started);
                let trashes = &self.trashes;
                self.files = files
                    .into_iter()
                    .filter(|file| !trashes.iter().any(|(id, _)| *id == file.id))
                    .collect();
                self.files
                    .extend(self.uploads.iter().map(|(upload, _)| upload.clone()));
                Effects {
                    save: Some(self.files.clone()),
                    keep_only: Some(self.files.iter().map(|file| file.id.clone()).collect()),
                    forget: Vec::new(),
                }
            }
            Event::Added(file) => {
                // A book added again (picked once more) is kept once
                self.files.retain(|each| each.id != file.id);
                self.files.push(file.clone());
                self.uploads.retain(|(upload, _)| upload.id != file.id);
                self.uploads.push((file, self.tick));
                Effects {
                    save: Some(self.files.clone()),
                    ..Effects::default()
                }
            }
            Event::Removed(file_id) => {
                self.files.retain(|file| file.id != file_id);
                self.uploads.retain(|(upload, _)| upload.id != file_id);
                self.trashes.push((file_id.clone(), self.tick));
                Effects {
                    save: Some(self.files.clone()),
                    keep_only: None,
                    forget: vec![file_id],
                }
            }
        }
    }
}

// --- The storage of this device

/// The state of Drive here. Times are of the wall clock (`SystemTime`): the
/// clock of `Instant` stops while a Mac sleeps, and an access token expires
/// all the same. `generation` counts the tokens given, so a request that
/// ends after the token changed (a disconnect, another account) changes
/// nothing of the token before
#[derive(Default)]
struct State {
    generation: u64,
    refresh: Option<String>,
    access: Option<(String, SystemTime)>,
    folder: Option<String>,
    shelf: Shelf,
    listed_at: Option<SystemTime>,
    /// The email of the account, asked once per token (`email_asked`)
    email: Option<String>,
    email_asked: bool,
    error: Option<String>,
}

/// A file or folder deleted, or not there to delete
pub fn unless_missing(result: io::Result<()>) -> io::Result<()> {
    match result {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        other => other,
    }
}

fn is_past(time: SystemTime) -> bool {
    SystemTime::now() >= time
}

#[derive(Serialize, Deserialize, Default)]
struct Listing {
    files: Vec<DriveFile>,
}

/// Drive on this device: the refresh token the window gave (from the box of
/// the sync key), the books of the folder (`Shelf`, kept in `drive.json`,
/// so they show offline), and a copy of each book read (in `drive/` of the
/// data folder). Every change of the books goes through `apply`, under the
/// state lock, with its effects on the files; a copy is written apart under
/// a name of its own and moved into place under the lock only while its
/// book is still on the shelf; one download runs at a time per book
pub struct DriveStore {
    data: PathBuf,
    http: Box<dyn Http>,
    endpoints: Endpoints,
    client: Option<OAuthClient>,
    picker: Option<PickerKeys>,
    /// Whether this device takes the answer of Google on a loopback address,
    /// which Connect and Import need: a computer does, a phone does not, and
    /// uses the connection the sync key brings
    loopback: bool,
    state: Mutex<State>,
    /// Each book being fetched, shared by every fetch of it: one downloads,
    /// the others wait for it, hearing its progress, and take its copy
    downloads: Mutex<HashMap<String, Arc<BookDownload>>>,
    /// Held while the folder of the books is found or made
    folder_lock: Mutex<()>,
}

/// The fetches of one book at a time (`DriveStore::fetch`): whether one of
/// them downloads it now, how far it is, and the cancel that stops them all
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

/// Removes the copies left half written (`.part`) by downloads that never
/// ended, the app quit or stopped on their way: they are not copies, and
/// nothing else would ever take them away. Run on start, before any download
fn sweep_parts(cache: &Path) {
    let Ok(entries) = fs::read_dir(cache) else {
        return;
    };
    for path in entries.filter_map(Result::ok).map(|entry| entry.path()) {
        if path.extension().is_some_and(|ext| ext == "part") {
            let _ = fs::remove_file(path);
        }
    }
}

/// Why a fetch ended with no copy: the user cancelled it
pub const CANCELLED: &str = "The download was cancelled";

/// How far the download of a book is: the bytes received, out of its size
/// in Drive when known
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub received: u64,
    pub total: Option<u64>,
}

/// The steps a download tells: at the start, then each time about one
/// hundredth more arrived (at least `MIN_STEP`), and at the end, so a book
/// of any size tells at most about a hundred
struct Steps {
    total: Option<u64>,
    step: u64,
    received: u64,
    told: u64,
}

/// The smallest step a download tells, a whole size of a piece
const MIN_STEP: u64 = CHUNK as u64;

impl Steps {
    fn new(total: Option<u64>) -> Steps {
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

    fn start(&self) -> Progress {
        self.progress()
    }

    fn add(&mut self, len: usize) -> Option<Progress> {
        self.received += len as u64;
        (self.received - self.told >= self.step).then(|| {
            self.told = self.received;
            self.progress()
        })
    }

    /// The last step, unless it was told already
    fn end(&mut self) -> Option<Progress> {
        (self.told != self.received).then(|| {
            self.told = self.received;
            self.progress()
        })
    }
}

/// Why a phone neither connects Drive nor imports into it
pub const ON_A_COMPUTER: &str =
    "Connect Google Drive and import from it on a computer of your sync key";

fn connect_error() -> String {
    "Google Drive is not connected".to_owned()
}

fn not_in_drive() -> String {
    "This book is not in Google Drive".to_owned()
}

impl DriveStore {
    pub fn new(
        data: PathBuf,
        http: Box<dyn Http>,
        endpoints: Endpoints,
        client: Option<OAuthClient>,
    ) -> DriveStore {
        sweep_parts(&data.join("drive"));
        DriveStore {
            data,
            http,
            endpoints,
            client,
            picker: None,
            loopback: true,
            state: Mutex::new(State::default()),
            downloads: Mutex::new(HashMap::new()),
            folder_lock: Mutex::new(()),
        }
    }

    /// The keys of the Google Picker, which Import from Google Drive needs
    pub fn with_picker(mut self, picker: Option<PickerKeys>) -> DriveStore {
        self.picker = picker;
        self
    }

    /// A device that cannot take the answer of Google on a loopback address
    /// (a phone): it neither connects nor imports, and reads, lists and adds
    /// books with the connection of the sync key
    pub fn without_loopback(mut self) -> DriveStore {
        self.loopback = false;
        self
    }

    fn listing_path(&self) -> PathBuf {
        self.data.join("drive.json")
    }

    fn cache(&self) -> PathBuf {
        self.data.join("drive")
    }

    /// Where the copy of a book of Drive is kept on this device
    pub fn cache_path(&self, file_id: &str) -> PathBuf {
        self.cache().join(format!("{file_id}.epub"))
    }

    pub fn status(&self) -> DriveStatus {
        let state = self.state.lock().unwrap();
        DriveStatus {
            available: self.client.is_some(),
            connected: state.refresh.is_some(),
            can_import: self.loopback && self.client.is_some() && self.picker.is_some(),
            error: state.error.clone(),
        }
    }

    /// Whether Google Drive can take the books added, when it is chosen for
    /// them (`new_books` of `LibrarySettings`): a token in use, and a client
    /// to use it with (a token from the box of the sync key reaches a build
    /// without one too)
    pub fn takes_books(&self) -> bool {
        let status = self.status();
        status.available && status.connected
    }

    /// The refresh token to use, from the box of the sync key, or none. The
    /// first token of a run shows the books saved by the last one; another
    /// token (maybe another account) starts with no books until it lists,
    /// and none forgets the books of Drive kept on this device
    pub fn use_token(&self, refresh: Option<String>) {
        let mut state = self.state.lock().unwrap();
        if state.refresh == refresh {
            return;
        }
        let first = state.refresh.is_none();
        *state = State {
            generation: state.generation + 1,
            refresh: refresh.clone(),
            ..State::default()
        };
        match refresh {
            // The list of the last run shows until Drive answers
            Some(_) if first => {
                state.shelf = Shelf::with_files(
                    fs::read_to_string(self.listing_path())
                        .ok()
                        .and_then(|raw| serde_json::from_str::<Listing>(&raw).ok())
                        .map(|listing| listing.files)
                        .unwrap_or_default(),
                );
            }
            // Another token may be another account: its saved list is not
            // the books of this one. Its copies cannot be read meanwhile
            // (the shelf is empty), and the next list keeps the ones still
            // in Drive, so a switch to the same account downloads nothing
            Some(_) => {
                let _ = fs::remove_file(self.listing_path());
            }
            None => {
                let _ = fs::remove_file(self.listing_path());
                let _ = fs::remove_dir_all(self.cache());
            }
        }
    }

    fn check_loopback(&self) -> Result<(), String> {
        if self.loopback {
            Ok(())
        } else {
            Err(ON_A_COMPUTER.to_owned())
        }
    }

    fn drive(&self) -> Result<Drive<'_>, String> {
        let client = self
            .client
            .as_ref()
            .ok_or_else(|| "Google Drive is not set up in this build".to_owned())?;
        Ok(Drive {
            http: self.http.as_ref(),
            endpoints: &self.endpoints,
            client,
        })
    }

    /// Changes the state, unless the token changed since `generation`
    fn change(&self, generation: u64, change: impl FnOnce(&mut State)) -> bool {
        let mut state = self.state.lock().unwrap();
        let current = state.generation == generation;
        if current {
            change(&mut state);
        }
        current
    }

    /// An event of the books, for the token of `generation`, with its
    /// effects on the files of this device, all under the state lock
    fn apply(&self, generation: u64, event: Event) {
        self.change(generation, |state| {
            let effects = state.shelf.apply(event);
            self.run(&effects);
        });
    }

    /// Runs the effects of an event; called with the state locked, so a
    /// copy moved into place (`keep`) never falls between their steps
    fn run(&self, effects: &Effects) {
        if let Some(files) = &effects.save {
            let _ = fs::create_dir_all(&self.data).and_then(|()| {
                fs::write(
                    self.listing_path(),
                    serde_json::to_string(&Listing {
                        files: files.clone(),
                    })
                    .map_err(io::Error::other)?,
                )
            });
        }
        for file_id in &effects.forget {
            let _ = fs::remove_file(self.cache_path(file_id));
        }
        if let Some(keep) = &effects.keep_only {
            let Ok(entries) = fs::read_dir(self.cache()) else {
                return;
            };
            for entry in entries.filter_map(Result::ok) {
                let path = entry.path();
                // A copy being written is not one yet
                if path.extension().is_none_or(|ext| ext != "epub") {
                    continue;
                }
                let kept = path
                    .file_stem()
                    .and_then(|stem| stem.to_str())
                    .is_some_and(|stem| keep.iter().any(|id| id == stem));
                if !kept {
                    let _ = fs::remove_file(path);
                }
            }
        }
    }

    /// An access token and the folder of the books, asked again when they
    /// are old or not known yet, for the token of `generation`
    fn session(&self, generation: u64) -> Result<(String, String), String> {
        let drive = self.drive()?;
        let (refresh, access, folder, email_asked) = {
            let state = self.state.lock().unwrap();
            if state.generation != generation {
                return Err(connect_error());
            }
            let access = state
                .access
                .as_ref()
                .filter(|(_, until)| !is_past(*until))
                .map(|(token, _)| token.clone());
            (
                state.refresh.clone().ok_or_else(connect_error)?,
                access,
                state.folder.clone(),
                state.email_asked,
            )
        };
        let access = match access {
            Some(token) => token,
            None => {
                let fresh = drive.access_token(&refresh)?;
                // A minute early, so it never runs out during a request
                let until =
                    SystemTime::now() + fresh.expires_in.saturating_sub(Duration::from_secs(60));
                let token = fresh.token.clone();
                self.change(generation, |state| state.access = Some((token, until)));
                fresh.token
            }
        };
        let folder = match folder {
            Some(folder) => folder,
            None => {
                // One lookup at a time, so two requests at start (a scan, the
                // email) never make two folders
                let _alone = self.folder_lock.lock().unwrap();
                let known = {
                    let state = self.state.lock().unwrap();
                    // Another token since: its folder is not this one
                    if state.generation != generation {
                        return Err(connect_error());
                    }
                    state.folder.clone()
                };
                match known {
                    Some(folder) => folder,
                    None => {
                        let folder = drive.folder(&access)?;
                        let kept = folder.clone();
                        self.change(generation, |state| state.folder = Some(kept));
                        folder
                    }
                }
            }
        };
        // Which account, for the settings to show, asked once: a failure
        // asks again next time, and stops nothing else
        if !email_asked {
            if let Ok(email) = drive.email(&access) {
                self.change(generation, |state| {
                    state.email = email;
                    state.email_asked = true;
                });
            }
        }
        Ok((access, folder))
    }

    /// Runs requests of Drive with an access token and the folder of the
    /// books, for the token of `generation`. An access token Drive refuses
    /// (expired early, or revoked) is dropped, and the requests run once
    /// more with a new one. The error, or none, is the one the status shows
    fn with_drive<T>(
        &self,
        generation: u64,
        work: impl Fn(&Drive<'_>, &str, &str) -> Result<T, String>,
    ) -> Result<T, String> {
        let attempt = || {
            let (access, folder) = self.session(generation)?;
            work(&self.drive()?, &access, &folder)
        };
        let result = match attempt() {
            Err(error) if error == ACCESS_REFUSED => {
                self.change(generation, |state| state.access = None);
                attempt()
            }
            other => other,
        };
        let error = result.as_ref().err().cloned();
        self.change(generation, |state| state.error = error);
        result
    }

    /// The books of Drive, listed again when the last list is older than
    /// `every`. A list that fails keeps the books known and says why, and is
    /// tried again after `every` too, so a scan offline does not wait on the
    /// network each time
    pub fn files(&self, every: Duration) -> Vec<DriveFile> {
        let due = {
            let mut state = self.state.lock().unwrap();
            let due = state.refresh.is_some()
                && state
                    .listed_at
                    .is_none_or(|at| at.elapsed().map_or(true, |since| since >= every));
            due.then(|| (state.generation, state.shelf.start_list()))
        };
        if let Some((generation, started)) = due {
            let listed = self.with_drive(generation, |drive, access, folder| {
                drive.list(access, folder)
            });
            self.change(generation, |state| {
                state.listed_at = Some(SystemTime::now())
            });
            if let Ok(files) = listed {
                self.apply(generation, Event::Listed { started, files });
            }
        }
        self.state.lock().unwrap().shelf.files().to_vec()
    }

    pub fn is_cached(&self, file_id: &str) -> bool {
        self.cache_path(file_id).is_file()
    }

    /// Whether Drive has a book, as this device knows: the only books of
    /// Drive the window can read or remove
    pub fn has(&self, file_id: &str) -> bool {
        self.state.lock().unwrap().shelf.has(file_id)
    }

    /// Makes sure this device has a copy of a book of Drive, to read
    /// offline after: downloaded once, in pieces, telling `progress` how far
    /// it is (`Progress`, at most about a hundred times), and kept. A second
    /// fetch of a book being downloaded waits for the first, then finds its
    /// copy. A download cancelled (`cancel`) or failed leaves no copy, and
    /// the next fetch starts it again
    pub fn fetch(&self, file_id: &str, progress: &mut dyn FnMut(Progress)) -> Result<(), String> {
        if !self.has(file_id) {
            return Err(not_in_drive());
        }
        let book = self
            .downloads
            .lock()
            .unwrap()
            .entry(file_id.to_owned())
            .or_default()
            .clone();
        let fetched = self.fetch_with(file_id, &book, progress);
        // The last fetch of the book takes its record away, and its cancel
        let mut downloads = self.downloads.lock().unwrap();
        if Arc::strong_count(&book) == 2 {
            downloads.remove(file_id);
        }
        fetched
    }

    /// The bytes of a book of Drive, fetched first when needed
    #[cfg(test)]
    pub fn read(&self, file_id: &str) -> Result<Vec<u8>, String> {
        self.fetch(file_id, &mut |_| {})?;
        fs::read(self.cache_path(file_id)).map_err(|e| e.to_string())
    }

    /// Stops the download of a book on its way, if any: every fetch of it,
    /// running or waiting, answers `CANCELLED`
    pub fn cancel(&self, file_id: &str) {
        if let Some(book) = self.downloads.lock().unwrap().get(file_id) {
            book.cancel.store(true, Ordering::SeqCst);
        }
    }

    /// Waits while another fetch of the book downloads it, telling its
    /// progress, then downloads it unless that fetch kept a copy
    fn fetch_with(
        &self,
        file_id: &str,
        book: &BookDownload,
        progress: &mut dyn FnMut(Progress),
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
        self.fetch_alone(file_id, &book.cancel, &mut |step| {
            progress(step);
            book.shared.lock().unwrap().last = Some(step);
            book.changed.notify_all();
        })
    }

    fn fetch_alone(
        &self,
        file_id: &str,
        cancel: &AtomicBool,
        progress: &mut dyn FnMut(Progress),
    ) -> Result<(), String> {
        if self.is_cached(file_id) {
            return Ok(());
        }
        let (generation, total) = {
            let state = self.state.lock().unwrap();
            let total = state
                .shelf
                .files()
                .iter()
                .find(|file| file.id == file_id)
                .and_then(|file| file.size);
            (state.generation, total)
        };
        // Refused before any byte: it could never be kept whole
        if let Some(total) = total {
            fits_download(total)?;
        }
        let part = self.download_part(generation, file_id, total, cancel, progress)?;
        self.place(generation, file_id, &part)
    }

    /// Downloads a book into a file of its own (`.part`), taken away again
    /// when the download does not end whole
    fn download_part(
        &self,
        generation: u64,
        file_id: &str,
        total: Option<u64>,
        cancel: &AtomicBool,
        progress: &mut dyn FnMut(Progress),
    ) -> Result<PathBuf, String> {
        let part = self.part_path(file_id).map_err(|e| e.to_string())?;
        let progress = RefCell::new(progress);
        let downloaded = self.with_drive(generation, |drive, access, _| {
            // Each attempt starts the file again (a refused access token
            // is asked again, `with_drive`)
            let mut file = fs::File::create(&part).map_err(|e| e.to_string())?;
            let mut steps = Steps::new(total);
            let mut progress = progress.borrow_mut();
            progress(steps.start());
            drive.download(access, file_id, &mut |bytes| {
                if cancel.load(Ordering::SeqCst) {
                    return Err(CANCELLED.to_owned());
                }
                // Drive disconnected, or another account, meanwhile: the
                // book is no longer one to keep here
                if self.state.lock().unwrap().generation != generation {
                    return Err(connect_error());
                }
                file.write_all(bytes).map_err(|e| e.to_string())?;
                if let Some(step) = steps.add(bytes.len()) {
                    progress(step);
                }
                Ok(())
            })?;
            file.sync_all().map_err(|e| e.to_string())?;
            if let Some(step) = steps.end() {
                progress(step);
            }
            Ok(())
        });
        match downloaded {
            Ok(()) => Ok(part),
            Err(error) => {
                let _ = fs::remove_file(&part);
                // A cancel is not a problem of Drive to show
                if error == CANCELLED {
                    self.change(generation, |state| state.error = None);
                }
                Err(error)
            }
        }
    }

    /// A new file in the folder of the copies, under a name of its own, for
    /// a copy being written
    fn part_path(&self, file_id: &str) -> io::Result<PathBuf> {
        fs::create_dir_all(self.cache())?;
        let suffix = URL_SAFE_NO_PAD.encode(random_bytes()?);
        Ok(self.cache().join(format!("{file_id}.{suffix}.part")))
    }

    /// Writes the copy of a book whole, then moves it into place (`place`)
    fn keep(&self, generation: u64, file_id: &str, bytes: &[u8]) -> Result<(), String> {
        let part = self.part_path(file_id).map_err(|e| e.to_string())?;
        fs::write(&part, bytes).map_err(|e| e.to_string())?;
        self.place(generation, file_id, &part)
    }

    /// Moves a copy written whole under a name of its own into place under
    /// the state lock, only while the token of `generation` is in use and
    /// the book is still on the shelf (not trashed meanwhile); otherwise the
    /// bytes written are dropped
    fn place(&self, generation: u64, file_id: &str, part: &Path) -> Result<(), String> {
        let mut moved = Err(not_in_drive());
        let placed = self.change(generation, |state| {
            if state.shelf.has(file_id) {
                moved = fs::rename(part, self.cache_path(file_id)).map_err(|e| e.to_string());
            }
        });
        if !placed || part.exists() {
            let _ = fs::remove_file(part);
        }
        // Another token in use: the book is not one of its books
        if !placed {
            return Err(connect_error());
        }
        moved
    }

    /// Uploads a book into the folder of Drive, and keeps its copy here. A
    /// book too big to download again is refused before anything is sent,
    /// so a move to Drive never leaves a book the other devices cannot read
    pub fn upload(&self, name: &str, bytes: &[u8]) -> Result<DriveFile, String> {
        fits_download(bytes.len() as u64)?;
        let generation = self.state.lock().unwrap().generation;
        let file = self.with_drive(generation, |drive, access, folder| {
            drive.upload(access, folder, name, bytes)
        })?;
        self.apply(generation, Event::Added(file.clone()));
        let _ = self.keep(generation, &file.id, bytes);
        Ok(file)
    }

    /// Moves a book to the trash of Drive, on every device, and forgets its
    /// copy here. A book imported from elsewhere in Drive is not the app's to
    /// trash: it only leaves the library, and stays where it is in Drive
    pub fn trash(&self, file_id: &str) -> Result<(), String> {
        let imported = {
            let state = self.state.lock().unwrap();
            match state.shelf.files().iter().find(|file| file.id == file_id) {
                Some(file) => file.imported,
                None => return Err(not_in_drive()),
            }
        };
        let generation = self.state.lock().unwrap().generation;
        self.with_drive(generation, |drive, access, _| {
            if imported {
                drive.forget(access, file_id)
            } else {
                drive.trash(access, file_id)
            }
        })?;
        self.apply(generation, Event::Removed(file_id.to_owned()));
        Ok(())
    }

    /// Connects Drive: opens the consent page of Google in the browser
    /// (`open`), waits on a loopback address for the answer, and answers the
    /// refresh token, which the window keeps in the box of the sync key. A
    /// phone would take the answer from a deep link instead, with the same
    /// `authorize_url`, `code_of` and `exchange`
    pub fn connect(
        &self,
        open: impl FnOnce(&str) -> Result<(), String>,
    ) -> Result<Connected, String> {
        self.check_loopback()?;
        let drive = self.drive()?;
        let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|e| e.to_string())?;
        let port = listener.local_addr().map_err(|e| e.to_string())?.port();
        let redirect_uri = format!("http://127.0.0.1:{port}");
        let proof = pkce(&random_bytes().map_err(|e| e.to_string())?);
        let state = URL_SAFE_NO_PAD.encode(random_bytes().map_err(|e| e.to_string())?);
        open(&authorize_url(
            &self.endpoints,
            drive.client,
            &redirect_uri,
            &proof.challenge,
            &state,
        ))?;
        let code = wait_for_redirect(&listener, &state, CONNECT_TIMEOUT)?;
        let refresh = drive.exchange(&code, &proof.verifier, &redirect_uri)?;
        self.use_token(Some(refresh.clone()));
        // The account, kept with the connection in the box: a device given
        // the key shows it before it reaches Drive. A failure here leaves
        // Drive connected, and the window asks again (`email_for`)
        let email = self.email_for(&refresh);
        Ok(Connected {
            token: refresh,
            email,
        })
    }

    /// The email of the account of a refresh token, only while that token is
    /// the one in use (asked of Drive once per token, `session`), so an email
    /// never goes with another token than its own
    pub fn email_for(&self, refresh: &str) -> Option<String> {
        let generation = {
            let state = self.state.lock().unwrap();
            if state.refresh.as_deref() != Some(refresh) {
                return None;
            }
            if state.email_asked {
                return state.email.clone();
            }
            state.generation
        };
        let _ = self.session(generation);
        let state = self.state.lock().unwrap();
        (state.generation == generation)
            .then(|| state.email.clone())
            .flatten()
    }

    /// Imports books from anywhere in the Drive connected: opens the page of
    /// the Google Picker in the browser (`open`), served on a loopback
    /// address with the access token of the app, so the Picker shows the
    /// Drive of the same account, and marks each EPUB book picked
    /// (`Drive::import`), which joins the library where it is, with no copy.
    /// Under `drive.file` the app sees only the files picked. Answers what
    /// the import did
    pub fn import(
        &self,
        open: impl FnOnce(&str) -> Result<(), String>,
    ) -> Result<Imported, String> {
        self.check_loopback()?;
        let keys = self
            .picker
            .clone()
            .ok_or_else(|| "Import from Google Drive is not set up in this build".to_owned())?;
        let generation = self.state.lock().unwrap().generation;
        // The Picker uses the access token of the page as long as the user
        // picks: one that runs out sooner is asked again
        self.change(generation, |state| {
            let lasts = SystemTime::now() + PICK_TIMEOUT;
            if state
                .access
                .as_ref()
                .is_some_and(|(_, until)| *until < lasts)
            {
                state.access = None;
            }
        });
        let access = self.with_drive(generation, |_, access, _| Ok(access.to_owned()))?;
        let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|e| e.to_string())?;
        let port = listener.local_addr().map_err(|e| e.to_string())?.port();
        let state = URL_SAFE_NO_PAD.encode(random_bytes().map_err(|e| e.to_string())?);
        let page = picker_page(&self.endpoints.picker, &keys, &access, &state);
        open(&format!("http://127.0.0.1:{port}/?state={state}"))?;
        wait_for_picked(&listener, &state, &page, PICK_TIMEOUT, |picked| {
            // Each book on its own: one that fails leaves the others
            let mut imported = Imported::default();
            for file_id in picked {
                match self
                    .with_drive(generation, |drive, access, folder| {
                        drive.import(access, folder, &file_id)
                    })
                    .and_then(|book| book)
                {
                    Ok(book) => {
                        self.apply(generation, Event::Added(book));
                        imported.count += 1;
                    }
                    Err(error) => imported.failed.push(error),
                }
            }
            imported
        })
    }

    /// Forgets Drive on this device, for Log out and Delete account: the
    /// token in use (never revoked, so the other devices of the key keep
    /// it), the list of the books and their copies, whatever token was in
    /// use. A list or download still running belongs to the token before
    /// (`generation`), so it keeps nothing. In two steps, so the app can
    /// do what may fail first (`App::reset_device`): `forget_files` fails
    /// when a file cannot be deleted and keeps the connection and the list
    /// (a copy deleted already is downloaded again when its book opens);
    /// `forget_connection` cannot fail
    pub fn forget_files(&self) -> io::Result<()> {
        // Under the state lock, where a copy is moved into place (`keep`)
        let _state = self.state.lock().unwrap();
        unless_missing(fs::remove_dir_all(self.cache()))?;
        unless_missing(fs::remove_file(self.listing_path()))
    }

    pub fn forget_connection(&self) {
        let mut state = self.state.lock().unwrap();
        *state = State {
            generation: state.generation + 1,
            ..State::default()
        };
        // A copy or list kept since `forget_files`: the token is gone now
        let _ = fs::remove_dir_all(self.cache());
        let _ = fs::remove_file(self.listing_path());
    }

    /// Both steps of forgetting Drive on this device, as the tests take them
    #[cfg(test)]
    pub fn forget_here(&self) -> io::Result<()> {
        self.forget_files()?;
        self.forget_connection();
        Ok(())
    }

    /// Disconnects Drive: the token is revoked at Google, so no device can
    /// use it any more (the window takes it out of the box), and this
    /// device forgets the books of Drive
    pub fn disconnect(&self, refresh: Option<&str>) {
        if let (Some(refresh), Ok(drive)) = (refresh, self.drive()) {
            // Gone already, or offline: the box forgets it all the same
            let _ = drive.revoke(refresh);
        }
        self.use_token(None);
    }
}

#[cfg(test)]
pub mod fake {
    //! A fake Drive in memory, answering the requests of `Drive` as Google
    //! does, for the tests

    use super::*;
    use std::sync::Arc;

    #[derive(Clone)]
    pub struct FakeFile {
        pub name: String,
        pub parent: String,
        pub folder: bool,
        pub bytes: Vec<u8>,
        pub trashed: bool,
        /// The `appProperties` of the app
        pub marks: HashMap<String, String>,
        /// Whether the app may see it (`drive.file`): made by the app, or
        /// picked for it in the Picker
        pub granted: bool,
        /// Shared with the user to view only: it cannot be changed
        pub read_only: bool,
    }

    #[derive(Default)]
    pub struct FakeState {
        pub files: Vec<(String, FakeFile)>,
        pub refresh_tokens: Vec<String>,
        pub requests: Vec<String>,
        /// The code it hands out, and the verifier it was asked with
        pub codes: HashMap<String, String>,
        /// How many access tokens it gave, and which one it takes now
        pub grants: usize,
        access: u32,
        /// The files of one page of a list, all of them when none
        pub page_size: Option<usize>,
        /// The email of the account, none when Drive does not tell it
        pub email: Option<String>,
        /// A download stops with this error once this many bytes were sent,
        /// as a connection lost on its way
        pub fail_after: Option<usize>,
        next: u32,
    }

    #[derive(Clone, Default)]
    pub struct FakeDrive(pub Arc<Mutex<FakeState>>);

    /// The error of a download the fake stops on its way (`fail_after`)
    pub const FAKE_LOST: &str = "The download stopped (connection lost)";

    fn json_of_file(id: &str, file: &FakeFile) -> Value {
        json!({
            "id": id,
            "name": file.name,
            "mimeType": if file.folder {
                FOLDER_TYPE
            } else if file.name.ends_with(".txt") {
                "text/plain"
            } else {
                EPUB_TYPE
            },
            "modifiedTime": "2026-11-30T10:00:00.000Z",
            "parents": [file.parent],
            "trashed": file.trashed,
            "size": file.bytes.len().to_string(),
        })
    }

    fn marks_of(body: &Value) -> HashMap<String, String> {
        body["appProperties"]
            .as_object()
            .into_iter()
            .flatten()
            .filter_map(|(key, value)| Some((key.clone(), value.as_str()?.to_owned())))
            .collect()
    }

    fn access_of(n: u32) -> String {
        format!("fake-access-{n}")
    }

    fn answer(status: u16, body: Value) -> Result<Response, String> {
        Ok(Response {
            status,
            body: body.to_string().into_bytes(),
        })
    }

    fn form(body: &[u8]) -> HashMap<String, String> {
        url::form_urlencoded::parse(body).into_owned().collect()
    }

    impl FakeDrive {
        pub fn with_token(token: &str) -> FakeDrive {
            let drive = FakeDrive::default();
            drive.0.lock().unwrap().refresh_tokens.push(token.into());
            drive
        }

        /// A file the app made, so it sees it
        pub fn add(&self, name: &str, parent: &str, folder: bool, bytes: &[u8]) -> String {
            self.put(name, parent, folder, bytes, true)
        }

        /// A file of the user the app did not make: it sees it only once
        /// picked (`pick`)
        pub fn add_of_user(&self, name: &str, parent: &str, bytes: &[u8]) -> String {
            self.put(name, parent, false, bytes, false)
        }

        fn put(
            &self,
            name: &str,
            parent: &str,
            folder: bool,
            bytes: &[u8],
            granted: bool,
        ) -> String {
            let mut state = self.0.lock().unwrap();
            state.next += 1;
            let id = format!("file{}", state.next);
            state.files.push((
                id.clone(),
                FakeFile {
                    name: name.into(),
                    parent: parent.into(),
                    folder,
                    bytes: bytes.into(),
                    trashed: false,
                    marks: HashMap::new(),
                    granted,
                    read_only: false,
                },
            ));
            id
        }

        /// The Picker gives the app the files picked
        pub fn pick(&self, id: &str) {
            self.change(id, |file| file.granted = true);
        }

        pub fn change(&self, id: &str, change: impl FnOnce(&mut FakeFile)) {
            let mut state = self.0.lock().unwrap();
            if let Some((_, file)) = state.files.iter_mut().find(|(each, _)| each == id) {
                change(file);
            }
        }

        /// Every access token given so far stops working, as when they
        /// expire or are revoked
        pub fn expire_access(&self) {
            self.0.lock().unwrap().access += 1;
        }

        pub fn grants(&self) -> usize {
            self.0.lock().unwrap().grants
        }

        pub fn file(&self, id: &str) -> Option<FakeFile> {
            self.0
                .lock()
                .unwrap()
                .files
                .iter()
                .find(|(each, _)| each == id)
                .map(|(_, file)| file.clone())
        }
    }

    impl Http for FakeDrive {
        /// A book (`alt=media`) comes in pieces of `CHUNK`, and stops after
        /// `fail_after` bytes when set
        fn stream(
            &self,
            request: Request,
            sink: &mut dyn FnMut(&[u8]) -> Result<(), String>,
        ) -> Result<Response, String> {
            let response = self.send(request)?;
            if response.status != 200 {
                return Ok(response);
            }
            let fail_after = self.0.lock().unwrap().fail_after;
            let mut sent = 0;
            for piece in response.body.chunks(CHUNK) {
                if fail_after.is_some_and(|after| sent + piece.len() > after) {
                    return Err(FAKE_LOST.to_owned());
                }
                sink(piece)?;
                sent += piece.len();
            }
            Ok(Response {
                status: 200,
                body: Vec::new(),
            })
        }

        fn send(&self, request: Request) -> Result<Response, String> {
            let url = Url::parse(&request.url).map_err(|e| e.to_string())?;
            let path = url.path().to_owned();
            let query: HashMap<_, _> = url.query_pairs().into_owned().collect();
            self.0
                .lock()
                .unwrap()
                .requests
                .push(format!("{} {}", request.method, path));
            let access = access_of(self.0.lock().unwrap().access);
            let authorized = request.headers.iter().any(|(name, value)| {
                name == "Authorization" && value == &format!("Bearer {access}")
            });
            match (request.method, path.as_str()) {
                ("POST", "/token") => {
                    let pairs = form(&request.body);
                    let mut state = self.0.lock().unwrap();
                    match pairs.get("grant_type").map(String::as_str) {
                        Some("authorization_code") => {
                            let code = pairs.get("code").cloned().unwrap_or_default();
                            let verifier = pairs.get("code_verifier").cloned().unwrap_or_default();
                            let challenge =
                                URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
                            if state.codes.get(&code) != Some(&challenge) {
                                return answer(400, json!({ "error": "invalid_grant" }));
                            }
                            state.refresh_tokens.push("fake-refresh".into());
                            answer(
                                200,
                                json!({ "refresh_token": "fake-refresh", "expires_in": 3599 }),
                            )
                        }
                        _ => {
                            let refresh = pairs.get("refresh_token").cloned().unwrap_or_default();
                            if state.refresh_tokens.contains(&refresh) {
                                state.grants += 1;
                                answer(
                                    200,
                                    json!({ "access_token": access_of(state.access), "expires_in": 3599 }),
                                )
                            } else {
                                answer(400, json!({ "error": "invalid_grant" }))
                            }
                        }
                    }
                }
                ("POST", "/revoke") => {
                    let token = form(&request.body)
                        .get("token")
                        .cloned()
                        .unwrap_or_default();
                    self.0
                        .lock()
                        .unwrap()
                        .refresh_tokens
                        .retain(|each| *each != token);
                    answer(200, json!({}))
                }
                _ if !authorized => answer(401, json!({ "error": { "message": "no access" } })),
                ("GET", "/drive/v3/about") => {
                    let email = self.0.lock().unwrap().email.clone();
                    answer(200, json!({ "user": { "emailAddress": email } }))
                }
                ("GET", "/drive/v3/files") => {
                    let q = query.get("q").cloned().unwrap_or_default();
                    let state = self.0.lock().unwrap();
                    let has = |file: &FakeFile, value: &str| {
                        file.marks.get(MARK_KEY).map(String::as_str) == Some(value)
                    };
                    let files: Vec<Value> = state
                        .files
                        .iter()
                        .filter(|(_, file)| !file.trashed && file.granted)
                        .filter(|(_, file)| {
                            if q.contains(&marked(FOLDER_MARK)) {
                                file.folder && has(file, FOLDER_MARK)
                            } else if q.starts_with("name = ") {
                                file.folder && q.contains(&quoted(&file.name))
                            } else {
                                q.contains(&format!("'{}' in parents", file.parent))
                                    || (q.contains(&marked(BOOK_MARK)) && has(file, BOOK_MARK))
                            }
                        })
                        .map(|(id, file)| json_of_file(id, file))
                        .collect();
                    // One page from the offset of `pageToken`
                    let from: usize = query
                        .get("pageToken")
                        .and_then(|token| token.parse().ok())
                        .unwrap_or(0);
                    let size = state.page_size.unwrap_or(files.len().max(1));
                    let page: Vec<Value> = files.iter().skip(from).take(size).cloned().collect();
                    if from + size < files.len() {
                        answer(
                            200,
                            json!({ "files": page, "nextPageToken": (from + size).to_string() }),
                        )
                    } else {
                        answer(200, json!({ "files": page }))
                    }
                }
                ("POST", "/drive/v3/files") => {
                    let body: Value = serde_json::from_slice(&request.body).unwrap_or(Value::Null);
                    let name = body["name"].as_str().unwrap_or_default().to_owned();
                    let id = self.add(&name, "root", true, b"");
                    self.change(&id, |file| file.marks = marks_of(&body));
                    answer(200, json!({ "id": id }))
                }
                ("POST", "/upload/drive/v3/files") => {
                    // The metadata and the bytes of a multipart upload
                    let text = String::from_utf8_lossy(&request.body).into_owned();
                    let metadata_start = text.find('{').unwrap_or(0);
                    let metadata_end = text[metadata_start..]
                        .find("\r\n")
                        .map_or(text.len(), |at| metadata_start + at);
                    let metadata: Value = serde_json::from_str(&text[metadata_start..metadata_end])
                        .unwrap_or(Value::Null);
                    // Found in the bytes, a book being no text
                    let body = &request.body;
                    let find = |what: &[u8]| body.windows(what.len()).position(|w| w == what);
                    let marker = format!("Content-Type: {EPUB_TYPE}\r\n\r\n");
                    let bytes_start = find(marker.as_bytes()).map_or(0, |at| at + marker.len());
                    let bytes_end = body
                        .windows(4)
                        .rposition(|w| w == b"\r\n--")
                        .unwrap_or(body.len());
                    let name = metadata["name"].as_str().unwrap_or_default().to_owned();
                    let parent = metadata["parents"][0]
                        .as_str()
                        .unwrap_or_default()
                        .to_owned();
                    let id = self.add(&name, &parent, false, &request.body[bytes_start..bytes_end]);
                    answer(
                        200,
                        json!({
                            "id": id,
                            "name": name,
                            "modifiedTime": "2026-11-30T10:00:00.000Z",
                            "size": (bytes_end - bytes_start).to_string(),
                        }),
                    )
                }
                ("GET", files) if files.starts_with("/drive/v3/files/") => {
                    let id = files.trim_start_matches("/drive/v3/files/");
                    match self.file(id).filter(|file| file.granted) {
                        Some(file) if query.get("alt").map(String::as_str) == Some("media") => {
                            Ok(Response {
                                status: 200,
                                body: file.bytes,
                            })
                        }
                        Some(file) => answer(200, json_of_file(id, &file)),
                        None => answer(404, json!({ "error": { "message": "File not found" } })),
                    }
                }
                ("PATCH", files) if files.starts_with("/drive/v3/files/") => {
                    let id = files.trim_start_matches("/drive/v3/files/").to_owned();
                    let change: Value =
                        serde_json::from_slice(&request.body).unwrap_or(Value::Null);
                    match self.file(&id) {
                        Some(file) if file.read_only => {
                            return answer(
                                403,
                                json!({ "error": { "message": "The user does not have sufficient permissions" } }),
                            )
                        }
                        Some(file) if file.granted => {}
                        _ => {
                            return answer(404, json!({ "error": { "message": "File not found" } }))
                        }
                    }
                    self.change(&id, |file| {
                        if change["trashed"] == json!(true) {
                            file.trashed = true;
                        }
                        if let Some(name) = change["name"].as_str() {
                            file.name = name.to_owned();
                        }
                        if let Some(marks) = change["appProperties"].as_object() {
                            for (key, value) in marks {
                                match value.as_str() {
                                    Some(value) => {
                                        file.marks.insert(key.clone(), value.to_owned());
                                    }
                                    None => {
                                        file.marks.remove(key);
                                    }
                                }
                            }
                        }
                    });
                    answer(
                        200,
                        json_of_file(&id, &self.file(&id).expect("changed above")),
                    )
                }
                _ => answer(404, json!({ "error": { "message": "No such route" } })),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::fake::FakeDrive;
    use super::*;
    use std::sync::Arc;
    use tempfile::TempDir;

    fn client() -> OAuthClient {
        OAuthClient {
            id: "client-id".into(),
            secret: None,
        }
    }

    fn store(dir: &TempDir, drive: &FakeDrive) -> DriveStore {
        DriveStore::new(
            dir.path().to_path_buf(),
            Box::new(drive.clone()),
            Endpoints::at("http://fake"),
            Some(client()),
        )
    }

    #[test]
    fn ids_of_drive_books_are_file_ids_that_name_no_path() {
        assert_eq!(file_id_of("drive:1AbC-dE_f"), Some("1AbC-dE_f"));
        assert_eq!(book_id("1AbC-dE_f"), "drive:1AbC-dE_f");
        assert_eq!(file_id_of("drive:"), None);
        assert_eq!(file_id_of("drive:../etc"), None);
        assert_eq!(file_id_of("drive:a/b"), None);
        assert_eq!(file_id_of("3fbfc531324635dbec7d027a4fd8553e"), None);
    }

    #[test]
    fn the_client_comes_from_the_build_settings_when_given() {
        assert_eq!(OAuthClient::of(None, Some("s")), None);
        assert_eq!(OAuthClient::of(Some(" "), None), None);
        assert_eq!(
            OAuthClient::of(Some("id"), Some("")),
            Some(OAuthClient {
                id: "id".into(),
                secret: None
            })
        );
    }

    #[test]
    fn pkce_follows_the_example_of_rfc_7636() {
        // Appendix B of RFC 7636
        let random: [u8; 32] = [
            116, 24, 223, 180, 151, 153, 224, 37, 79, 250, 96, 125, 216, 173, 187, 186, 22, 212,
            37, 77, 105, 214, 191, 240, 91, 88, 5, 88, 83, 132, 141, 121,
        ];
        assert_eq!(
            pkce(&random),
            Pkce {
                verifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk".into(),
                challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM".into(),
            }
        );
    }

    #[test]
    fn the_consent_page_asks_only_for_the_two_drive_scopes() {
        let url = Url::parse(&authorize_url(
            &Endpoints::google(),
            &client(),
            "http://127.0.0.1:4321",
            "challenge",
            "state",
        ))
        .unwrap();
        let pairs: HashMap<_, _> = url.query_pairs().into_owned().collect();
        assert_eq!(url.host_str(), Some("accounts.google.com"));
        assert_eq!(pairs["scope"], SCOPES);
        assert!(!SCOPES.contains("profile") && !SCOPES.contains("email"));
        assert_eq!(pairs["code_challenge_method"], "S256");
        assert_eq!(pairs["redirect_uri"], "http://127.0.0.1:4321");
        assert_eq!(pairs["access_type"], "offline");
    }

    #[test]
    fn the_answer_of_google_gives_its_code_for_the_same_state_only() {
        let url = |s: &str| Url::parse(s).unwrap();
        assert_eq!(
            code_of(&url("http://127.0.0.1:1/?code=abc&state=s1"), "s1"),
            Ok("abc".into())
        );
        assert!(code_of(&url("http://127.0.0.1:1/?code=abc&state=other"), "s1").is_err());
        assert_eq!(
            code_of(
                &url("http://127.0.0.1:1/?error=access_denied&state=s1"),
                "s1"
            ),
            Err("Google Drive was not allowed".into())
        );
    }

    fn get(port: u16, path: &str) -> String {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        write!(stream, "GET {path} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").unwrap();
        let mut answer = String::new();
        stream.read_to_string(&mut answer).unwrap();
        answer
    }

    #[test]
    fn the_loopback_takes_the_answer_and_leaves_other_requests() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let browser = std::thread::spawn(move || {
            // A connection a browser opens ahead and closes with nothing sent
            drop(TcpStream::connect(("127.0.0.1", port)).unwrap());
            (
                get(port, "/favicon.ico"),
                // An answer to another request, or with no state at all
                get(port, "/?code=other&state=s2"),
                get(port, "/"),
                get(port, "/?code=abc&state=s1"),
            )
        });
        let code = wait_for_redirect(&listener, "s1", Duration::from_secs(10)).unwrap();
        assert_eq!(code, "abc");
        let (favicon, other, bare, page) = browser.join().unwrap();
        assert!(favicon.starts_with("HTTP/1.1 404"));
        assert!(other.starts_with("HTTP/1.1 404"));
        assert!(bare.starts_with("HTTP/1.1 404"));
        assert!(page.starts_with("HTTP/1.1 200") && page.contains("Google Drive is connected"));
    }

    #[test]
    fn the_loopback_waits_past_a_connection_that_sends_nothing() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let browser = std::thread::spawn(move || {
            // Left open and idle, as a preconnect is
            let idle = TcpStream::connect(("127.0.0.1", port)).unwrap();
            let page = get(port, "/?code=abc&state=s1");
            drop(idle);
            page
        });
        assert_eq!(
            wait_for_redirect(&listener, "s1", Duration::from_secs(10)),
            Ok("abc".into())
        );
        assert!(browser
            .join()
            .unwrap()
            .contains("Google Drive is connected"));
    }

    #[test]
    fn the_loopback_says_when_google_drive_was_not_allowed() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let browser = std::thread::spawn(move || get(port, "/?error=access_denied&state=s1"));
        assert_eq!(
            wait_for_redirect(&listener, "s1", Duration::from_secs(10)),
            Err("Google Drive was not allowed".into())
        );
        let page = browser.join().unwrap();
        assert!(page.contains("not allowed") && !page.contains("is connected"));
    }

    #[test]
    fn the_loopback_gives_up_a_request_that_drips_in() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let browser = std::thread::spawn(move || {
            // A byte now and then, never a whole line
            let mut slow = TcpStream::connect(("127.0.0.1", port)).unwrap();
            for _ in 0..5 {
                let _ = slow.write_all(b"G");
                std::thread::sleep(Duration::from_millis(600));
            }
            get(port, "/?code=abc&state=s1")
        });
        assert_eq!(
            wait_for_redirect(&listener, "s1", Duration::from_secs(20)),
            Ok("abc".into())
        );
        assert!(browser
            .join()
            .unwrap()
            .contains("Google Drive is connected"));
    }

    #[test]
    fn the_page_of_the_loopback_escapes_its_text() {
        let html = page("Google refused: <script>&\"");
        assert!(html.contains("Google refused: &lt;script&gt;&amp;&quot;"));
        assert!(!html.contains("<script>"));
    }

    #[test]
    fn a_book_too_big_to_download_again_is_never_uploaded() {
        assert!(fits_download(512 * 1024 * 1024).is_ok());
        assert!(fits_download(512 * 1024 * 1024 + 1).is_err());
    }

    #[test]
    fn copies_of_books_no_longer_in_drive_are_forgotten() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let store = store(&dir, &drive);
        store.use_token(Some("r".into()));
        let kept = store.upload("Kept.epub", b"k").unwrap();
        let gone = store.upload("Gone.epub", b"g").unwrap();
        // Trashed on another device
        drive
            .0
            .lock()
            .unwrap()
            .files
            .iter_mut()
            .for_each(|(id, file)| {
                if *id == gone.id {
                    file.trashed = true;
                }
            });
        store.files(Duration::ZERO);
        assert!(store.is_cached(&kept.id));
        assert!(!store.is_cached(&gone.id));
    }

    #[test]
    fn the_loopback_gives_up_after_its_time() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        assert!(wait_for_redirect(&listener, "s1", Duration::from_millis(50)).is_err());
    }

    #[test]
    fn connecting_exchanges_the_code_with_its_verifier_for_a_refresh_token() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::default();
        let store = store(&dir, &drive);
        let fake = drive.clone();
        // The browser: Google answers the redirect address with a code
        let refresh = store
            .connect(|address| {
                let url = Url::parse(address).unwrap();
                let pairs: HashMap<_, _> = url.query_pairs().into_owned().collect();
                fake.0
                    .lock()
                    .unwrap()
                    .codes
                    .insert("the-code".into(), pairs["code_challenge"].clone());
                let back = format!(
                    "{}?code=the-code&state={}",
                    pairs["redirect_uri"], pairs["state"]
                );
                std::thread::spawn(move || {
                    let url = Url::parse(&back).unwrap();
                    let mut stream =
                        TcpStream::connect(("127.0.0.1", url.port().unwrap())).unwrap();
                    write!(
                        stream,
                        "GET /?{} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n",
                        url.query().unwrap()
                    )
                    .unwrap();
                    let _ = stream.read_to_end(&mut Vec::new());
                });
                Ok(())
            })
            .unwrap();
        assert_eq!(refresh.token, "fake-refresh");
        assert!(store.status().connected);
    }

    #[test]
    fn the_books_of_the_folder_are_listed_with_the_folder_made_once() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let store = store(&dir, &drive);
        assert!(store.files(LIST_EVERY).is_empty());
        store.use_token(Some("r".into()));
        assert!(store.files(LIST_EVERY).is_empty());
        let folder = drive.0.lock().unwrap().files[0].0.clone();
        assert_eq!(drive.file(&folder).unwrap().name, FOLDER_NAME);
        drive.add("Moby Dick.epub", &folder, false, b"moby");
        drive.add("notes.txt", &folder, false, b"n");
        drive.add("Elsewhere.epub", "root", false, b"e");
        // The list is kept for a while, then asked again
        assert!(store.files(LIST_EVERY).is_empty());
        let files = store.files(Duration::ZERO);
        assert_eq!(
            files.iter().map(|f| f.name.as_str()).collect::<Vec<_>>(),
            ["Moby Dick.epub"]
        );
        assert_eq!(files[0].modified_at, 1_796_032_800_000.0);
        // One folder only, made by the first list
        let folders = drive
            .0
            .lock()
            .unwrap()
            .files
            .iter()
            .filter(|(_, f)| f.folder)
            .count();
        assert_eq!(folders, 1);
        assert_eq!(store.status().error, None);
    }

    #[test]
    fn a_book_is_downloaded_once_and_read_offline_after() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let store = store(&dir, &drive);
        store.use_token(Some("r".into()));
        store.files(Duration::ZERO);
        let folder = drive.0.lock().unwrap().files[0].0.clone();
        let id = drive.add("a.epub", &folder, false, b"the book");
        assert!(store.read(&id).is_err(), "not listed yet");
        store.files(Duration::ZERO);
        assert!(!store.is_cached(&id));
        assert_eq!(store.read(&id).unwrap(), b"the book");
        assert!(store.is_cached(&id));
        let downloads = |drive: &FakeDrive| {
            drive
                .0
                .lock()
                .unwrap()
                .requests
                .iter()
                .filter(|r| r.starts_with(&format!("GET /drive/v3/files/{id}")))
                .count()
        };
        assert_eq!(downloads(&drive), 1);
        assert_eq!(store.read(&id).unwrap(), b"the book");
        assert_eq!(downloads(&drive), 1);
    }

    #[test]
    fn a_book_added_is_uploaded_into_the_folder_and_kept_here() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let store = store(&dir, &drive);
        store.use_token(Some("r".into()));
        let file = store.upload("New.epub", b"\x00new bytes\r\n--").unwrap();
        let uploaded = drive.file(&file.id).unwrap();
        assert_eq!(uploaded.name, "New.epub");
        assert_eq!(uploaded.bytes, b"\x00new bytes\r\n--");
        assert_eq!(drive.file(&uploaded.parent).unwrap().name, FOLDER_NAME);
        assert!(store.is_cached(&file.id));
        assert!(store.has(&file.id));
    }

    #[test]
    fn a_book_removed_goes_to_the_trash_of_drive() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let store = store(&dir, &drive);
        store.use_token(Some("r".into()));
        let file = store.upload("Gone.epub", b"g").unwrap();
        store.trash(&file.id).unwrap();
        assert!(drive.file(&file.id).unwrap().trashed);
        assert!(!store.is_cached(&file.id));
        assert!(store.files(Duration::ZERO).is_empty());
    }

    #[test]
    fn a_revoked_token_says_so_and_keeps_the_last_list() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let store = store(&dir, &drive);
        store.use_token(Some("r".into()));
        store.upload("Kept.epub", b"k").unwrap();
        store.files(Duration::ZERO);
        // Another device disconnected Drive
        drive.0.lock().unwrap().refresh_tokens.clear();
        let other = DriveStore::new(
            dir.path().to_path_buf(),
            Box::new(drive.clone()),
            Endpoints::at("http://fake"),
            Some(client()),
        );
        other.use_token(Some("r".into()));
        // The list of the last run shows offline, with why it is not fresh
        assert_eq!(other.files(Duration::ZERO).len(), 1);
        assert_eq!(other.status().error.as_deref(), Some(REVOKED));
    }

    #[test]
    fn disconnecting_revokes_the_token_and_forgets_the_books_here() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let store = store(&dir, &drive);
        store.use_token(Some("r".into()));
        let file = store.upload("A.epub", b"a").unwrap();
        store.files(Duration::ZERO);
        store.disconnect(Some("r"));
        assert!(drive.0.lock().unwrap().refresh_tokens.is_empty());
        assert!(!store.status().connected);
        assert!(!store.is_cached(&file.id));
        assert!(!dir.path().join("drive.json").exists());
        assert!(store.files(Duration::ZERO).is_empty());
    }

    #[test]
    fn forgetting_this_device_keeps_the_token_working_for_the_others() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let store = store(&dir, &drive);
        store.use_token(Some("r".into()));
        let file = store.upload("A.epub", b"a").unwrap();
        store.files(Duration::ZERO);
        assert!(store.is_cached(&file.id));
        store.forget_here().unwrap();
        // Nothing of Drive stays here, and Google still knows the token
        assert!(!store.status().connected);
        assert!(!store.is_cached(&file.id));
        assert!(!dir.path().join("drive.json").exists());
        assert!(!dir.path().join("drive").exists());
        assert!(store.files(Duration::ZERO).is_empty());
        assert_eq!(drive.0.lock().unwrap().refresh_tokens, vec!["r"]);
        // Another device of the key goes on with it, the file still in Drive
        let other_dir = TempDir::new().unwrap();
        let other = self::store(&other_dir, &drive);
        other.use_token(Some("r".into()));
        assert_eq!(other.files(Duration::ZERO).len(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn forgetting_this_device_says_when_a_copy_cannot_be_deleted() {
        use std::os::unix::fs::PermissionsExt;
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let store = store(&dir, &drive);
        store.use_token(Some("r".into()));
        let file = store.upload("A.epub", b"a").unwrap();
        let cache = dir.path().join("drive");
        fs::set_permissions(&cache, fs::Permissions::from_mode(0o500)).unwrap();
        let result = store.forget_here();
        fs::set_permissions(&cache, fs::Permissions::from_mode(0o700)).unwrap();
        assert!(result.is_err());
        assert!(store.cache_path(&file.id).exists());
        // Drive is still used here, as the window still keeps its token
        assert!(store.status().connected);
        assert!(store.has(&file.id));
        // Nothing left to delete is no failure
        store.forget_here().unwrap();
        store.forget_here().unwrap();
    }

    #[test]
    fn forgetting_this_device_drops_the_books_of_a_run_with_no_token() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let file = {
            let store = store(&dir, &drive);
            store.use_token(Some("r".into()));
            let file = store.upload("A.epub", b"a").unwrap();
            store.files(Duration::ZERO);
            file
        };
        // A new run that was given no token (sync off) still has them
        let store = store(&dir, &drive);
        assert!(dir.path().join("drive.json").exists());
        assert!(store.cache_path(&file.id).exists());
        store.forget_here().unwrap();
        assert!(!dir.path().join("drive.json").exists());
        assert!(!store.cache_path(&file.id).exists());
    }

    #[test]
    fn a_build_without_a_client_cannot_connect() {
        let dir = TempDir::new().unwrap();
        let store = DriveStore::new(
            dir.path().to_path_buf(),
            Box::new(FakeDrive::default()),
            Endpoints::google(),
            None,
        );
        assert!(!store.status().available);
        assert!(store.connect(|_| Ok(())).is_err());
    }

    #[test]
    fn books_added_go_to_drive_only_while_a_build_with_a_client_uses_a_token() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let store = store(&dir, &drive);
        assert!(!store.takes_books());
        store.use_token(Some("r".into()));
        assert!(store.takes_books());
        // A token from the box of the sync key, in a build that cannot use
        // it: the books added stay in the folder for new books
        let other = TempDir::new().unwrap();
        let without = DriveStore::new(
            other.path().to_path_buf(),
            Box::new(drive.clone()),
            Endpoints::at("http://fake"),
            None,
        );
        without.use_token(Some("r".into()));
        assert!(without.status().connected);
        assert!(!without.takes_books());
    }

    #[test]
    fn an_access_token_is_kept_and_asked_again_once_refused() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let store = store(&dir, &drive);
        store.use_token(Some("r".into()));
        let file = store.upload("A.epub", b"a").unwrap();
        store.files(Duration::ZERO);
        // One access token for every request while it lasts
        assert_eq!(drive.grants(), 1);
        // Expired early (a Mac that slept) or revoked: Drive refuses it
        drive.expire_access();
        fs::remove_file(store.cache_path(&file.id)).unwrap();
        assert_eq!(store.read(&file.id).unwrap(), b"a");
        assert_eq!(drive.grants(), 2);
        assert_eq!(store.status().error, None);
    }

    #[test]
    fn every_page_of_the_folder_is_listed() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let store = store(&dir, &drive);
        store.use_token(Some("r".into()));
        for n in 0..5 {
            store.upload(&format!("{n}.epub"), b"b").unwrap();
        }
        drive.0.lock().unwrap().page_size = Some(2);
        assert_eq!(store.files(Duration::ZERO).len(), 5);
        let lists = drive
            .0
            .lock()
            .unwrap()
            .requests
            .iter()
            .filter(|r| *r == "GET /drive/v3/files")
            .count();
        // The folder (by its mark, then by its old name), then three pages
        assert_eq!(lists, 5);
    }

    /// What runs once in the middle of the list
    type During = Arc<Mutex<Option<Box<dyn FnOnce() + Send>>>>;

    /// Answers through a fake Drive, and runs `during` in the middle of the
    /// first list of the books, as a user who disconnects at that moment
    struct Racing {
        drive: FakeDrive,
        during: During,
    }

    impl Http for Racing {
        fn send(&self, request: Request) -> Result<Response, String> {
            // Only the list of the books asks for a page size
            let listing = request.url.contains("pageSize=");
            let answer = self.drive.send(request);
            if listing {
                if let Some(during) = self.during.lock().unwrap().take() {
                    during();
                }
            }
            answer
        }
    }

    #[test]
    fn a_list_that_ends_after_a_disconnect_writes_nothing_back() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let slot: Arc<std::sync::OnceLock<Arc<DriveStore>>> = Arc::default();
        let during: During = Arc::default();
        let racing = Racing {
            drive: drive.clone(),
            during: during.clone(),
        };
        let store = Arc::new(DriveStore::new(
            dir.path().to_path_buf(),
            Box::new(racing),
            Endpoints::at("http://fake"),
            Some(client()),
        ));
        let _ = slot.set(store.clone());
        store.use_token(Some("r".into()));
        // Uploading makes the folder, and the book the list finds
        store.upload("A.epub", b"a").unwrap();
        // The user disconnects while the list is on its way back
        let shared = slot.clone();
        *during.lock().unwrap() = Some(Box::new(move || {
            shared.get().unwrap().use_token(None);
        }));
        assert!(store.files(Duration::ZERO).is_empty());
        assert!(during.lock().unwrap().is_none(), "the list ran");
        assert!(!dir.path().join("drive.json").exists());
        assert!(!store.status().connected);
    }

    #[test]
    fn a_book_uploaded_while_a_list_is_on_its_way_stays_with_its_copy() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let slot: Arc<std::sync::OnceLock<Arc<DriveStore>>> = Arc::default();
        let during: During = Arc::default();
        let store = Arc::new(DriveStore::new(
            dir.path().to_path_buf(),
            Box::new(Racing {
                drive: drive.clone(),
                during: during.clone(),
            }),
            Endpoints::at("http://fake"),
            Some(client()),
        ));
        let _ = slot.set(store.clone());
        store.use_token(Some("r".into()));
        store.upload("A.epub", b"a").unwrap();
        // The answer of the list is made, then a book is uploaded before it
        // comes back
        let uploaded: Arc<Mutex<Option<DriveFile>>> = Arc::default();
        let (shared, kept) = (slot.clone(), uploaded.clone());
        *during.lock().unwrap() = Some(Box::new(move || {
            *kept.lock().unwrap() = shared.get().unwrap().upload("B.epub", b"b").ok();
        }));
        let names: Vec<String> = store
            .files(Duration::ZERO)
            .into_iter()
            .map(|file| file.name)
            .collect();
        assert_eq!(names, ["A.epub", "B.epub"]);
        let b = uploaded.lock().unwrap().clone().unwrap();
        assert!(store.is_cached(&b.id));
        // The next list sees it in Drive, and the upload is no longer kept
        // apart from it
        assert_eq!(store.files(Duration::ZERO).len(), 2);
        assert_eq!(store.state.lock().unwrap().shelf.uploads, []);
    }

    fn book(id: &str) -> DriveFile {
        DriveFile {
            id: id.into(),
            name: format!("{id}.epub"),
            modified_at: 0.0,
            imported: false,
            size: None,
        }
    }

    fn ids(shelf: &Shelf) -> Vec<&str> {
        shelf.files().iter().map(|file| file.id.as_str()).collect()
    }

    #[test]
    fn the_shelf_keeps_an_upload_a_list_on_its_way_did_not_see() {
        let mut shelf = Shelf::default();
        let started = shelf.start_list();
        shelf.apply(Event::Added(book("b")));
        let effects = shelf.apply(Event::Listed {
            started,
            files: vec![book("a")],
        });
        assert_eq!(ids(&shelf), ["a", "b"]);
        // Its copy stays, and it is kept to show offline
        assert_eq!(effects.keep_only, Some(vec!["a".into(), "b".into()]));
        assert_eq!(effects.save.map(|files| files.len()), Some(2));
        // A list that started after the upload is the truth: the book is in
        // it, or it was removed from Drive since
        let later = shelf.start_list();
        shelf.apply(Event::Listed {
            started: later,
            files: vec![book("a")],
        });
        assert_eq!(ids(&shelf), ["a"]);
        assert_eq!(shelf.uploads, []);
    }

    #[test]
    fn the_shelf_never_brings_back_a_book_trashed_during_a_list() {
        let mut shelf = Shelf::default();
        let started = shelf.start_list();
        shelf.apply(Event::Added(book("b")));
        let trashed = shelf.apply(Event::Removed("b".into()));
        assert_eq!(trashed.forget, ["b"]);
        shelf.apply(Event::Listed {
            started,
            files: vec![book("a")],
        });
        assert_eq!(ids(&shelf), ["a"]);
    }

    #[test]
    fn the_shelf_leaves_a_list_older_than_the_one_it_took() {
        let mut shelf = Shelf::default();
        let first = shelf.start_list();
        shelf.apply(Event::Added(book("u")));
        let second = shelf.start_list();
        shelf.apply(Event::Listed {
            started: second,
            files: vec![book("u")],
        });
        // The first list comes back last, from before the upload
        let effects = shelf.apply(Event::Listed {
            started: first,
            files: vec![book("gone")],
        });
        assert_eq!(effects, Effects::default());
        assert_eq!(ids(&shelf), ["u"]);
    }

    #[test]
    fn the_shelf_never_brings_back_a_listed_book_trashed_during_a_list() {
        let mut shelf = Shelf::with_files(vec![book("x"), book("y")]);
        let started = shelf.start_list();
        shelf.apply(Event::Removed("x".into()));
        let effects = shelf.apply(Event::Listed {
            started,
            files: vec![book("x"), book("y")],
        });
        assert_eq!(ids(&shelf), ["y"]);
        assert_eq!(effects.keep_only, Some(vec!["y".into()]));
        // A list that started after the trash is the truth again
        let later = shelf.start_list();
        shelf.apply(Event::Listed {
            started: later,
            files: vec![book("y")],
        });
        assert_eq!(shelf.trashes, []);
    }

    #[test]
    fn the_shelf_saves_every_change_to_show_offline() {
        let mut shelf = Shelf::with_files(vec![book("a")]);
        assert_eq!(
            shelf.apply(Event::Added(book("b"))).save,
            Some(vec![book("a"), book("b")])
        );
        assert_eq!(
            shelf.apply(Event::Removed("a".into())).save,
            Some(vec![book("b")])
        );
    }

    #[test]
    fn the_shelf_keeps_a_book_added_twice_once() {
        let mut shelf = Shelf::default();
        let started = shelf.start_list();
        shelf.apply(Event::Added(book("b")));
        shelf.apply(Event::Added(book("b")));
        assert_eq!(ids(&shelf), ["b"]);
        shelf.apply(Event::Listed {
            started,
            files: vec![book("a")],
        });
        assert_eq!(ids(&shelf), ["a", "b"]);
    }

    #[test]
    fn the_shelf_takes_a_list_that_has_the_upload_already_once() {
        let mut shelf = Shelf::default();
        let started = shelf.start_list();
        shelf.apply(Event::Added(book("b")));
        shelf.apply(Event::Listed {
            started,
            files: vec![book("b")],
        });
        assert_eq!(ids(&shelf), ["b"]);
        assert_eq!(shelf.uploads, []);
    }

    #[test]
    fn two_reads_of_one_book_download_it_once_and_keep_it_whole() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let store = Arc::new(store(&dir, &drive));
        store.use_token(Some("r".into()));
        store.files(Duration::ZERO);
        let folder = drive.0.lock().unwrap().files[0].0.clone();
        let bytes = vec![7u8; 200_000];
        let id = drive.add("Big.epub", &folder, false, &bytes);
        store.files(Duration::ZERO);
        let readers: Vec<_> = (0..4)
            .map(|_| {
                let (store, id) = (store.clone(), id.clone());
                std::thread::spawn(move || store.read(&id).unwrap())
            })
            .collect();
        for reader in readers {
            assert_eq!(reader.join().unwrap(), bytes);
        }
        let downloads = drive
            .0
            .lock()
            .unwrap()
            .requests
            .iter()
            .filter(|r| r.starts_with(&format!("GET /drive/v3/files/{id}")))
            .count();
        assert_eq!(downloads, 1);
        assert_eq!(fs::read(store.cache_path(&id)).unwrap(), bytes);
        // The lock of each book goes with its last reader
        assert!(store.downloads.lock().unwrap().is_empty());
        // No copy left half written
        let parts = fs::read_dir(dir.path().join("drive"))
            .unwrap()
            .filter(|entry| {
                entry
                    .as_ref()
                    .unwrap()
                    .path()
                    .extension()
                    .is_some_and(|ext| ext == "part")
            })
            .count();
        assert_eq!(parts, 0);
    }

    /// The files of the folder of the copies whose name ends in `ext`
    fn copies_ending(dir: &TempDir, ext: &str) -> usize {
        fs::read_dir(dir.path().join("drive")).map_or(0, |entries| {
            entries
                .filter(|entry| {
                    entry
                        .as_ref()
                        .unwrap()
                        .path()
                        .extension()
                        .is_some_and(|e| e == ext)
                })
                .count()
        })
    }

    /// A store with one book of `len` bytes listed, and its id
    fn store_with_book(
        dir: &TempDir,
        drive: &FakeDrive,
        len: usize,
    ) -> (DriveStore, String, Vec<u8>) {
        let store = store(dir, drive);
        store.use_token(Some("r".into()));
        store.files(Duration::ZERO);
        let folder = drive.0.lock().unwrap().files[0].0.clone();
        let bytes: Vec<u8> = (0..len).map(|n| (n % 251) as u8).collect();
        let id = drive.add("Big.epub", &folder, false, &bytes);
        store.files(Duration::ZERO);
        (store, id, bytes)
    }

    #[test]
    fn a_book_is_listed_with_its_size() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let (store, id, _) = store_with_book(&dir, &drive, 1234);
        let files = store.files(Duration::from_secs(3600));
        let file = files.iter().find(|file| file.id == id).unwrap();
        assert_eq!(file.size, Some(1234));
    }

    #[test]
    fn the_size_of_a_book_is_kept_in_the_listing_to_show_offline() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let (_, id, _) = store_with_book(&dir, &drive, 4321);
        // The next start, offline: the listing of `drive.json` tells the
        // size of a book never downloaded here
        let offline = DriveStore::new(
            dir.path().to_path_buf(),
            Box::new(FakeDrive::default()),
            Endpoints::at("http://fake"),
            Some(client()),
        );
        offline.use_token(Some("r".into()));
        let files = offline.files(Duration::from_secs(3600));
        let file = files.iter().find(|file| file.id == id).unwrap();
        assert_eq!(file.size, Some(4321));
        assert!(!offline.is_cached(&id));
    }

    #[test]
    fn a_download_streams_to_its_copy_telling_its_progress() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let len = 3 * 1024 * 1024 + 17;
        let (store, id, bytes) = store_with_book(&dir, &drive, len);
        let mut steps = Vec::new();
        store.fetch(&id, &mut |step| steps.push(step)).unwrap();
        assert_eq!(fs::read(store.cache_path(&id)).unwrap(), bytes);
        let total = Some(len as u64);
        assert_eq!(steps.first(), Some(&Progress { received: 0, total }));
        assert_eq!(
            steps.last(),
            Some(&Progress {
                received: len as u64,
                total
            })
        );
        // It moves as the pieces arrive, about a hundredth at a time
        assert!(steps.len() > 10 && steps.len() <= 102, "{}", steps.len());
        assert!(steps
            .windows(2)
            .all(|pair| pair[0].received < pair[1].received));
        // A book already here tells nothing
        let mut again = Vec::new();
        store.fetch(&id, &mut |step| again.push(step)).unwrap();
        assert!(again.is_empty());
    }

    #[test]
    fn a_cancelled_download_leaves_no_copy_and_starts_again_when_asked() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let (store, id, bytes) = store_with_book(&dir, &drive, 2 * 1024 * 1024);
        let mut steps = 0;
        let fetched = store.fetch(&id, &mut |_| {
            steps += 1;
            // Cancelled once it is on its way
            if steps == 2 {
                store.cancel(&id);
            }
        });
        assert_eq!(fetched, Err(CANCELLED.to_owned()));
        assert!(!store.is_cached(&id));
        assert_eq!(copies_ending(&dir, "part"), 0);
        // Not a problem of Drive
        assert_eq!(store.status().error, None);
        assert!(store.downloads.lock().unwrap().is_empty());
        // Opened again, it starts again, whole
        assert_eq!(store.read(&id).unwrap(), bytes);
    }

    #[test]
    fn a_download_that_fails_says_why_leaves_no_copy_and_can_be_tried_again() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let (store, id, bytes) = store_with_book(&dir, &drive, 1024 * 1024);
        drive.0.lock().unwrap().fail_after = Some(300 * 1024);
        let mut last = None;
        let fetched = store.fetch(&id, &mut |step| last = Some(step));
        assert_eq!(fetched, Err(fake::FAKE_LOST.to_owned()));
        assert!(last.is_some_and(|step| step.received > 0 && step.received <= 300 * 1024));
        assert!(!store.is_cached(&id));
        assert_eq!(copies_ending(&dir, "part"), 0);
        assert_eq!(store.status().error, Some(fake::FAKE_LOST.to_owned()));
        // Retry
        drive.0.lock().unwrap().fail_after = None;
        assert_eq!(store.read(&id).unwrap(), bytes);
        assert_eq!(copies_ending(&dir, "part"), 0);
    }

    #[test]
    fn a_download_of_a_book_trashed_or_of_another_token_meanwhile_fails_with_no_copy() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let (store, id, _) = store_with_book(&dir, &drive, 1024 * 1024);
        // Trashed on another device, as a listing tells, while it downloads
        let mut steps = 0;
        let trashed = store.fetch(&id, &mut |_| {
            steps += 1;
            if steps == 2 {
                store.trash(&id).unwrap();
            }
        });
        assert_eq!(trashed, Err(not_in_drive()));
        assert!(!store.is_cached(&id));
        assert_eq!(copies_ending(&dir, "part"), 0);

        let other = TempDir::new().unwrap();
        let (store, id, _) = store_with_book(&other, &drive, 1024 * 1024);
        // Disconnected meanwhile: it stops at the next piece
        let mut steps = 0;
        let mut after = 0;
        let switched = store.fetch(&id, &mut |_| {
            steps += 1;
            if steps == 2 {
                store.use_token(None);
            } else if steps > 2 {
                after += 1;
            }
        });
        assert_eq!(switched, Err(connect_error()));
        assert_eq!(after, 0, "no piece after the disconnect");
        assert_eq!(copies_ending(&other, "part"), 0);
    }

    /// Two fetches of one book at once: the first, once the second waits
    /// for it, runs `at_step` at its step `step`; what the second heard, and
    /// both answers
    fn two_fetches(
        store: &Arc<DriveStore>,
        id: &str,
        step: usize,
        at_step: impl Fn(&DriveStore) + Send + 'static,
    ) -> (Result<(), String>, Result<(), String>, Vec<Progress>) {
        fn waiting(store: &DriveStore, id: &str) -> usize {
            store
                .downloads
                .lock()
                .unwrap()
                .get(id)
                .map_or(0, Arc::strong_count)
        }
        let (first_store, first_id) = (store.clone(), id.to_owned());
        let (started, start) = std::sync::mpsc::channel();
        let first = std::thread::spawn(move || {
            let mut steps = 0;
            first_store.fetch(&first_id, &mut |_| {
                steps += 1;
                if steps == 1 {
                    started.send(()).unwrap();
                    // The map, this fetch and the second one
                    let until = Instant::now() + Duration::from_secs(10);
                    while waiting(&first_store, &first_id) < 3 {
                        assert!(Instant::now() < until, "the second fetch never joined");
                        std::thread::yield_now();
                    }
                }
                if steps == step {
                    at_step(&first_store);
                }
            })
        });
        start.recv().unwrap();
        let mut heard = Vec::new();
        let second = store.fetch(id, &mut |progress| heard.push(progress));
        (first.join().unwrap(), second, heard)
    }

    #[test]
    fn a_second_fetch_of_a_book_downloading_hears_its_progress() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let (store, id, bytes) = store_with_book(&dir, &drive, 2 * 1024 * 1024);
        let store = Arc::new(store);
        let (first, second, heard) = two_fetches(&store, &id, usize::MAX, |_| {});
        assert_eq!(first, Ok(()));
        assert_eq!(second, Ok(()));
        // It moves as the bytes arrive, to the end
        assert!(heard.len() > 2, "{heard:?}");
        assert_eq!(
            heard.last().map(|step| step.received),
            Some(bytes.len() as u64)
        );
        let downloads = drive
            .0
            .lock()
            .unwrap()
            .requests
            .iter()
            .filter(|r| r.starts_with(&format!("GET /drive/v3/files/{id}")))
            .count();
        assert_eq!(downloads, 1);
    }

    #[test]
    fn a_cancel_stops_every_fetch_of_a_book_and_starts_nothing_again() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let (store, id, _) = store_with_book(&dir, &drive, 2 * 1024 * 1024);
        let store = Arc::new(store);
        let cancelled_id = id.clone();
        let (first, second, _) =
            two_fetches(&store, &id, 3, move |store| store.cancel(&cancelled_id));
        assert_eq!(first, Err(CANCELLED.to_owned()));
        assert_eq!(second, Err(CANCELLED.to_owned()));
        assert!(!store.is_cached(&id));
        assert_eq!(copies_ending(&dir, "part"), 0);
        let downloads = drive
            .0
            .lock()
            .unwrap()
            .requests
            .iter()
            .filter(|r| r.starts_with(&format!("GET /drive/v3/files/{id}")))
            .count();
        assert_eq!(downloads, 1);
        // Opened again later, it downloads
        assert!(store.read(&id).is_ok());
    }

    #[test]
    fn a_book_listed_over_the_limit_is_refused_before_any_byte() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let (store, id, _) = store_with_book(&dir, &drive, 1024);
        // As Drive lists it, larger than a copy can be
        {
            let mut state = store.state.lock().unwrap();
            let started = state.shelf.start_list();
            let mut files = state.shelf.files().to_vec();
            for file in &mut files {
                file.size = Some(MAX_BODY + 1);
            }
            state.shelf.apply(Event::Listed { started, files });
        }
        let fetched = store.fetch(&id, &mut |_| {});
        assert!(fetched.unwrap_err().contains("too big"));
        let media = drive
            .0
            .lock()
            .unwrap()
            .requests
            .iter()
            .filter(|r| r.starts_with(&format!("GET /drive/v3/files/{id}")))
            .count();
        assert_eq!(media, 0);
    }

    #[test]
    fn copies_left_half_written_are_swept_on_start() {
        let dir = TempDir::new().unwrap();
        let cache = dir.path().join("drive");
        fs::create_dir_all(&cache).unwrap();
        fs::write(cache.join("abc.Xyz.part"), b"half").unwrap();
        fs::write(cache.join("abc.epub"), b"whole").unwrap();
        store(&dir, &FakeDrive::with_token("r"));
        assert_eq!(copies_ending(&dir, "part"), 0);
        assert_eq!(copies_ending(&dir, "epub"), 1);
    }

    /// Answers `Interrupted` once, then its bytes, then fails if asked to
    struct Flaky {
        bytes: io::Cursor<Vec<u8>>,
        interrupted: bool,
        fail: bool,
    }

    impl Read for Flaky {
        fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
            if !self.interrupted {
                self.interrupted = true;
                return Err(io::ErrorKind::Interrupted.into());
            }
            match self.bytes.read(buffer)? {
                0 if self.fail => Err(io::Error::other("reset by peer")),
                read => Ok(read),
            }
        }
    }

    #[test]
    fn a_body_is_poured_in_pieces_within_its_cap() {
        let body: Vec<u8> = (0..200_000).map(|n| (n % 7) as u8).collect();
        let flaky = |fail| Flaky {
            bytes: io::Cursor::new(body.clone()),
            interrupted: false,
            fail,
        };
        let mut got = Vec::new();
        let mut pieces = 0;
        let received = pour(&mut flaky(false), MAX_BODY, &mut |bytes| {
            pieces += 1;
            got.extend_from_slice(bytes);
            Ok(())
        })
        .unwrap();
        assert_eq!(received, 200_000);
        assert_eq!(got, body);
        assert!(pieces >= 200_000 / CHUNK);
        // A connection lost on its way says so
        let lost = pour(&mut flaky(true), MAX_BODY, &mut |_| Ok(()));
        assert!(lost.unwrap_err().starts_with("The download stopped"));
        // More than the cap is refused, before the sink takes it
        let mut taken = 0;
        let capped = pour(&mut flaky(false), 100_000, &mut |bytes| {
            taken += bytes.len();
            Ok(())
        });
        assert_eq!(capped, Err(too_big()));
        assert!(taken <= 100_000);
        // The sink stops it
        let stopped = pour(&mut flaky(false), MAX_BODY, &mut |_| {
            Err(CANCELLED.to_owned())
        });
        assert_eq!(stopped, Err(CANCELLED.to_owned()));
    }

    #[test]
    fn a_large_book_tells_about_a_hundred_steps() {
        let total = 329_000_000u64;
        let mut steps = Steps::new(Some(total));
        let mut told = vec![steps.start()];
        let mut left = total;
        while left > 0 {
            let piece = left.min(CHUNK as u64);
            left -= piece;
            told.extend(steps.add(piece as usize));
        }
        told.extend(steps.end());
        assert!(told.len() >= 100 && told.len() <= 102, "{}", told.len());
        assert_eq!(told.first().map(|step| step.received), Some(0));
        assert_eq!(told.last().map(|step| step.received), Some(total));
    }

    #[test]
    fn a_listing_kept_before_sizes_reads_with_none() {
        let listing: Listing = serde_json::from_str(
            r#"{"files":[{"id":"abc","name":"A.epub","modifiedAt":1.0,"imported":false}]}"#,
        )
        .unwrap();
        assert_eq!(listing.files[0].size, None);
    }

    #[test]
    fn a_cancel_is_told_with_the_text_the_window_knows() {
        // `DOWNLOAD_CANCELLED` of the window tells a cancel from a failure
        let api = include_str!("../../src/shared/api.ts");
        assert!(api.contains(&format!("DOWNLOAD_CANCELLED = '{CANCELLED}'")));
    }

    #[test]
    fn the_steps_of_a_download_of_an_unknown_size_come_every_megabyte() {
        let mut steps = Steps::new(None);
        assert_eq!(
            steps.start(),
            Progress {
                received: 0,
                total: None
            }
        );
        assert_eq!(steps.add(512 * 1024), None);
        assert_eq!(
            steps.add(512 * 1024),
            Some(Progress {
                received: 1024 * 1024,
                total: None
            })
        );
        assert_eq!(steps.end(), None);
        steps.add(10);
        assert_eq!(
            steps.end().map(|step| step.received),
            Some(1024 * 1024 + 10)
        );
    }

    #[test]
    fn a_copy_of_a_book_trashed_meanwhile_is_not_kept() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let store = store(&dir, &drive);
        store.use_token(Some("r".into()));
        let file = store.upload("A.epub", b"a").unwrap();
        fs::remove_file(store.cache_path(&file.id)).unwrap();
        let generation = store.state.lock().unwrap().generation;
        // Trashed while its download was on its way
        store.trash(&file.id).unwrap();
        assert!(store.keep(generation, &file.id, b"a").is_err());
        assert!(!store.is_cached(&file.id));
        assert_eq!(fs::read_dir(dir.path().join("drive")).unwrap().count(), 0);
    }

    #[test]
    fn a_book_uploaded_just_before_quitting_shows_on_the_next_start_offline() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let store = store(&dir, &drive);
        store.use_token(Some("r".into()));
        let file = store.upload("A.epub", b"a").unwrap();
        // The next start, offline: the saved listing has the book
        let offline = DriveStore::new(
            dir.path().to_path_buf(),
            Box::new(FakeDrive::default()),
            Endpoints::at("http://fake"),
            Some(client()),
        );
        offline.use_token(Some("r".into()));
        assert!(offline.has(&file.id));
        assert_eq!(offline.read(&file.id).unwrap(), b"a");
    }

    #[test]
    fn another_token_starts_again_with_its_own_access_and_list() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("one");
        drive.0.lock().unwrap().refresh_tokens.push("two".into());
        let store = store(&dir, &drive);
        store.use_token(Some("one".into()));
        store.upload("A.epub", b"a").unwrap();
        assert_eq!(drive.grants(), 1);
        let copy = store.state.lock().unwrap().shelf.files()[0].id.clone();
        store.use_token(Some("two".into()));
        assert!(store.status().connected);
        // No book of the token before until it lists, and no saved list of it
        assert!(!store.has(&copy));
        assert!(!dir.path().join("drive.json").exists());
        // Listed again with an access token of its own, the copy of a book
        // still in Drive kept
        assert_eq!(store.files(LIST_EVERY).len(), 1);
        assert_eq!(drive.grants(), 2);
        assert!(store.is_cached(&copy));
    }

    #[test]
    fn a_file_id_that_could_name_a_path_is_never_taken() {
        assert!(file_of(&json!({ "id": "../x", "name": "a.epub" })).is_none());
        assert!(file_of(&json!({ "id": "1A_b-c", "name": "a.epub" })).is_some());
    }

    #[test]
    fn times_of_drive_read_as_milliseconds() {
        assert_eq!(millis_of("1970-01-01T00:00:01.500Z"), 1500.0);
        assert_eq!(millis_of("2026-11-30T10:00:00.000Z"), 1_796_032_800_000.0);
        assert_eq!(millis_of("not a time"), 0.0);
    }

    fn folders(drive: &FakeDrive) -> Vec<(String, fake::FakeFile)> {
        drive
            .0
            .lock()
            .unwrap()
            .files
            .iter()
            .filter(|(_, file)| file.folder)
            .cloned()
            .collect()
    }

    #[test]
    fn the_folder_is_made_marked_and_found_by_its_mark_once_renamed() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let store = store(&dir, &drive);
        store.use_token(Some("r".into()));
        let book = store.upload("A.epub", b"a").unwrap();
        let [(folder, made)] = folders(&drive).try_into().ok().unwrap();
        assert_eq!(made.name, FOLDER_NAME);
        assert_eq!(made.marks[MARK_KEY], FOLDER_MARK);
        // The user renames it and moves it into a folder of their own
        drive.change(&folder, |file| {
            file.name = "My books".into();
            file.parent = "elsewhere".into();
        });
        let other = DriveStore::new(
            dir.path().join("other"),
            Box::new(drive.clone()),
            Endpoints::at("http://fake"),
            Some(client()),
        );
        other.use_token(Some("r".into()));
        assert_eq!(other.files(Duration::ZERO), [book]);
        assert_eq!(folders(&drive).len(), 1);
    }

    /// Answers through a fake Drive, the lookups of the folder slowly, so
    /// two requests look for it at the same time
    struct SlowFolder(FakeDrive);

    impl Http for SlowFolder {
        fn send(&self, request: Request) -> Result<Response, String> {
            let lookup = request.url.contains("appProperties") && !request.url.contains("pageSize");
            // Drive answers, and the answer is slow to come back
            let answer = self.0.send(request);
            if lookup {
                std::thread::sleep(Duration::from_millis(300));
            }
            answer
        }
    }

    #[test]
    fn two_requests_at_start_make_one_folder() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let store = Arc::new(DriveStore::new(
            dir.path().to_path_buf(),
            Box::new(SlowFolder(drive.clone())),
            Endpoints::at("http://fake"),
            Some(client()),
        ));
        store.use_token(Some("r".into()));
        // The scan and the email of the window, at once
        let scan = {
            let store = store.clone();
            std::thread::spawn(move || store.files(Duration::ZERO))
        };
        let email = {
            let store = store.clone();
            std::thread::spawn(move || store.email_for("r"))
        };
        scan.join().unwrap();
        email.join().unwrap();
        let made = drive
            .0
            .lock()
            .unwrap()
            .requests
            .iter()
            .filter(|r| *r == "POST /drive/v3/files")
            .count();
        assert_eq!(made, 1);
        assert_eq!(folders(&drive).len(), 1);
    }

    #[test]
    fn the_folder_of_the_old_name_is_renamed_and_marked_with_its_books() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        // Moved out of My Drive by the user
        let old = drive.add(OLD_FOLDER_NAME, "a-folder-of-the-user", true, b"");
        let book = drive.add("Old.epub", &old, false, b"o");
        // A folder of that name the user made is not the app's to see
        drive.add_of_user(OLD_FOLDER_NAME, "root", b"");
        let store = store(&dir, &drive);
        store.use_token(Some("r".into()));
        let files = store.files(Duration::ZERO);
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].id, book);
        assert!(!files[0].imported);
        let renamed = drive.file(&old).unwrap();
        assert_eq!(renamed.name, FOLDER_NAME);
        assert_eq!(renamed.marks[MARK_KEY], FOLDER_MARK);
        assert_eq!(folders(&drive).iter().filter(|(_, f)| f.granted).count(), 1);
    }

    #[test]
    fn the_email_of_the_account_is_asked_once_and_only_for_its_token() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        drive.0.lock().unwrap().refresh_tokens.push("other".into());
        let store = store(&dir, &drive);
        store.use_token(Some("r".into()));
        let abouts = |drive: &FakeDrive| {
            drive
                .0
                .lock()
                .unwrap()
                .requests
                .iter()
                .filter(|r| *r == "GET /drive/v3/about")
                .count()
        };
        // Drive does not tell it: nothing else stops, and it is not asked
        // again for every request
        store.files(Duration::ZERO);
        assert_eq!(store.email_for("r"), None);
        assert_eq!(store.status().error, None);
        store.files(Duration::ZERO);
        assert_eq!(abouts(&drive), 1);
        // A token in use again asks again, and an email is answered only
        // for the token in use
        drive.0.lock().unwrap().email = Some("reader@example.com".into());
        store.use_token(Some("other".into()));
        assert_eq!(store.email_for("r"), None);
        assert_eq!(
            store.email_for("other").as_deref(),
            Some("reader@example.com")
        );
        store.files(Duration::ZERO);
        assert_eq!(abouts(&drive), 2);
        store.use_token(None);
        assert_eq!(store.email_for("other"), None);
    }

    #[test]
    fn connecting_answers_the_email_of_the_account() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::default();
        drive.0.lock().unwrap().email = Some("reader@example.com".into());
        let store = store(&dir, &drive);
        let fake = drive.clone();
        let connected = store
            .connect(|address| {
                let url = Url::parse(address).unwrap();
                let pairs: HashMap<_, _> = url.query_pairs().into_owned().collect();
                fake.0
                    .lock()
                    .unwrap()
                    .codes
                    .insert("the-code".into(), pairs["code_challenge"].clone());
                let port = Url::parse(&pairs["redirect_uri"]).unwrap().port().unwrap();
                let state = pairs["state"].clone();
                std::thread::spawn(move || get(port, &format!("/?code=the-code&state={state}")));
                Ok(())
            })
            .unwrap();
        assert_eq!(
            connected,
            Connected {
                token: "fake-refresh".into(),
                email: Some("reader@example.com".into()),
            }
        );
    }

    fn post(port: u16, path: &str, body: &str) -> String {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        write!(
            stream,
            "POST {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: {}\r\n\r\n{body}",
            body.len()
        )
        .unwrap();
        let mut answer = String::new();
        stream.read_to_string(&mut answer).unwrap();
        answer
    }

    /// What the browser saw: the answer to a request with no state, the
    /// page, and the answer to the ids picked
    type Browser = Arc<Mutex<Option<std::thread::JoinHandle<(String, String, String)>>>>;

    /// The browser on the page of the Picker: it loads the page, the user
    /// picks `picked` (which Google then lets the app see), and the page
    /// sends their ids back. Join it for what it saw
    fn picking(
        drive: &FakeDrive,
        picked: Vec<String>,
    ) -> (impl FnOnce(&str) -> Result<(), String>, Browser) {
        let browser: Browser = Arc::default();
        let (drive, kept) = (drive.clone(), browser.clone());
        let open = move |address: &str| {
            let url = Url::parse(address).unwrap();
            let port = url.port().unwrap();
            let query = url.query().unwrap().to_owned();
            *kept.lock().unwrap() = Some(std::thread::spawn(move || {
                let stranger = get(port, "/");
                let page = get(port, &format!("/?{query}"));
                for id in &picked {
                    drive.pick(id);
                }
                let ids = serde_json::to_string(&picked).unwrap();
                let answer = post(
                    port,
                    &format!("/picked?{query}"),
                    &format!("{{\"ids\":{ids}}}"),
                );
                (stranger, page, answer)
            }));
            Ok(())
        };
        (open, browser)
    }

    fn seen(browser: &Browser) -> (String, String, String) {
        browser.lock().unwrap().take().unwrap().join().unwrap()
    }

    fn with_picker(dir: &TempDir, drive: &FakeDrive) -> DriveStore {
        store(dir, drive).with_picker(PickerKeys::of(Some("the-key"), Some("1234")))
    }

    #[test]
    fn a_phone_uses_the_connection_of_the_sync_key_and_never_opens_google() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let store = with_picker(&dir, &drive).without_loopback();
        store.use_token(Some("r".into()));
        let status = store.status();
        assert!(status.available && status.connected && !status.can_import);
        assert!(store.takes_books());
        // It lists, reads offline and uploads as a computer does
        store.files(Duration::ZERO);
        let folder = drive.0.lock().unwrap().files[0].0.clone();
        let id = drive.add("Kept.epub", &folder, false, b"kept");
        assert_eq!(store.files(Duration::ZERO).len(), 1);
        assert_eq!(store.read(&id).unwrap(), b"kept");
        let added = store.upload("Added.epub", b"added").unwrap();
        assert!(store.has(&added.id));
        drive.change(&id, |file| file.bytes = b"changed".to_vec());
        assert_eq!(store.read(&id).unwrap(), b"kept");
        // Connect and Import need a loopback address: refused before any
        // browser opens
        let opened = std::cell::Cell::new(false);
        let open = |_: &str| {
            opened.set(true);
            Ok(())
        };
        assert_eq!(store.connect(open).unwrap_err(), ON_A_COMPUTER);
        assert_eq!(store.import(open).unwrap_err(), ON_A_COMPUTER);
        assert!(!opened.get());
    }

    #[test]
    fn books_picked_anywhere_in_drive_join_the_library_where_they_are() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let store = with_picker(&dir, &drive);
        store.use_token(Some("r".into()));
        assert!(store.status().can_import);
        let picked = drive.add_of_user("Picked.epub", "some-folder", b"picked");
        let notes = drive.add_of_user("notes.txt", "some-folder", b"n");
        let left = drive.add_of_user("Left.epub", "some-folder", b"left");
        // Not seen before it is picked
        assert!(store.files(Duration::ZERO).is_empty());
        let (open, browser) = picking(&drive, vec![picked.clone(), notes.clone()]);
        assert_eq!(
            store.import(open).unwrap(),
            Imported {
                count: 1,
                failed: vec!["notes.txt is not an EPUB book".into()],
            }
        );
        let (stranger, page, answer) = seen(&browser);
        // Another program, with no state, is turned away
        assert!(stranger.starts_with("HTTP/1.1 404"));
        // The page says what the import did, once it is done
        assert!(answer.starts_with("HTTP/1.1 200") && answer.contains(r#""count":1"#));
        assert!(page.starts_with("HTTP/1.1 200") && page.contains("http://fake/js/api.js"));
        assert!(page.contains("\"apiKey\":\"the-key\"") && page.contains("\"appId\":\"1234\""));
        // Where it was, with no copy, marked so every device lists it
        let file = drive.file(&picked).unwrap();
        assert_eq!(file.parent, "some-folder");
        assert_eq!(file.marks[MARK_KEY], BOOK_MARK);
        assert_eq!(drive.0.lock().unwrap().files.len(), 4);
        assert!(drive.file(&notes).unwrap().marks.is_empty());
        let other = DriveStore::new(
            dir.path().join("other"),
            Box::new(drive.clone()),
            Endpoints::at("http://fake"),
            Some(client()),
        );
        other.use_token(Some("r".into()));
        let books = other.files(Duration::ZERO);
        assert_eq!(books.len(), 1);
        assert_eq!(
            (books[0].id.as_str(), books[0].imported),
            (picked.as_str(), true)
        );
        assert!(!other.has(&left));
        assert_eq!(other.read(&picked).unwrap(), b"picked");
    }

    #[test]
    fn an_imported_book_removed_leaves_the_library_and_stays_in_drive() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let store = with_picker(&dir, &drive);
        store.use_token(Some("r".into()));
        let picked = drive.add_of_user("Picked.epub", "root", b"p");
        let (open, _) = picking(&drive, vec![picked.clone()]);
        store.import(open).unwrap();
        store.trash(&picked).unwrap();
        let file = drive.file(&picked).unwrap();
        assert!(!file.trashed);
        assert!(file.marks.is_empty());
        assert!(store.files(Duration::ZERO).is_empty());
    }

    #[test]
    fn cancelling_the_picker_imports_nothing() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let store = with_picker(&dir, &drive);
        store.use_token(Some("r".into()));
        let (open, _) = picking(&drive, Vec::new());
        assert_eq!(store.import(open).unwrap(), Imported::default());
    }

    #[test]
    fn a_book_that_cannot_be_imported_leaves_the_others() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let store = with_picker(&dir, &drive);
        store.use_token(Some("r".into()));
        let first = drive.add_of_user("First.epub", "root", b"1");
        let gone = drive.add_of_user("Gone.epub", "root", b"g");
        // An EPUB by its type, whatever its name
        let named = drive.add_of_user("Dune", "root", b"d");
        // Trashed in Drive while the user was picking
        drive.change(&gone, |file| file.trashed = true);
        let (open, _) = picking(&drive, vec![first.clone(), gone, named.clone()]);
        let imported = store.import(open).unwrap();
        assert_eq!(imported.count, 2);
        assert_eq!(
            imported.failed,
            ["Gone.epub is in the trash of Google Drive"]
        );
        assert!(store.has(&first) && store.has(&named));
        assert_eq!(drive.file(&named).unwrap().marks[MARK_KEY], BOOK_MARK);
    }

    #[test]
    fn the_wait_for_the_picker_answers_only_its_own_request() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let raw = move |request: &str| {
            let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
            stream.write_all(request.as_bytes()).unwrap();
            let mut answer = String::new();
            let _ = stream.read_to_string(&mut answer);
            answer
        };
        let browser = std::thread::spawn(move || {
            let idle = TcpStream::connect(("127.0.0.1", port)).unwrap();
            let answers = (
                // The ids with another state
                post(port, "/picked?state=other", r#"{"ids":["x"]}"#),
                // Not a request line
                raw("nonsense\r\n\r\n"),
                // A body longer than any list of ids
                raw(&format!(
                    "POST /picked?state=s1 HTTP/1.1\r\nContent-Length: {}\r\n\r\n",
                    MAX_PICKED_BODY + 1
                )),
                // A length that is not a number
                raw("POST /picked?state=s1 HTTP/1.1\r\nContent-Length: many\r\n\r\n"),
                post(port, "/picked?state=s1", r#"{"ids":["1Ab"]}"#),
            );
            (answers, idle)
        });
        let imported = wait_for_picked(&listener, "s1", "page", Duration::from_secs(20), |ids| {
            assert_eq!(ids, ["1Ab"]);
            Imported {
                count: 1,
                failed: Vec::new(),
            }
        });
        assert_eq!(
            imported,
            Ok(Imported {
                count: 1,
                failed: Vec::new()
            })
        );
        let ((other, nonsense, long, many, ours), mut idle) = browser.join().unwrap();
        assert!(other.starts_with("HTTP/1.1 404"));
        assert_eq!(
            (nonsense, long, many),
            (String::new(), String::new(), String::new())
        );
        assert!(ours.starts_with("HTTP/1.1 200"));
        // A connection left idle is closed once the wait is over
        idle.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        assert_eq!(idle.read(&mut [0u8; 1]).unwrap(), 0);
    }

    #[test]
    fn a_build_without_the_keys_of_the_picker_cannot_import() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let store = store(&dir, &drive);
        store.use_token(Some("r".into()));
        assert!(!store.status().can_import);
        assert!(store.import(|_| Ok(())).is_err());
        assert_eq!(PickerKeys::of(Some("key"), None), None);
    }

    #[test]
    fn the_page_of_the_picker_keeps_its_values_inside_its_script() {
        let keys = PickerKeys::of(Some("</script><b>"), Some("1")).unwrap();
        let html = picker_page("https://apis.google.com/js/api.js", &keys, "token", "s");
        assert!(!html.contains("</script><b>"));
        assert!(html.contains("\\u003c/script>\\u003cb>"));
    }

    #[test]
    fn the_picked_ids_come_on_a_connection_the_browser_opened_ahead() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let browser = std::thread::spawn(move || {
            // Opened ahead with the page, used only once the user picked
            let mut ahead = TcpStream::connect(("127.0.0.1", port)).unwrap();
            assert!(get(port, "/?state=s1").contains("Import from Google Drive"));
            std::thread::sleep(REQUEST_TIMEOUT + Duration::from_millis(500));
            let body = r#"{"ids":["1Ab"]}"#;
            write!(
                ahead,
                "POST /picked?state=s1 HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: {}\r\n\r\n{body}",
                body.len()
            )
            .unwrap();
            let mut answer = String::new();
            ahead.read_to_string(&mut answer).unwrap();
            answer
        });
        let page = "<title>Import from Google Drive</title>";
        assert_eq!(
            wait_for_picked(&listener, "s1", page, Duration::from_secs(20), |ids| {
                Imported {
                    count: ids.len(),
                    failed: ids,
                }
            }),
            Ok(Imported {
                count: 1,
                failed: vec!["1Ab".to_owned()],
            })
        );
        assert!(browser.join().unwrap().starts_with("HTTP/1.1 200"));
    }

    #[test]
    fn the_picker_gets_an_access_token_that_lasts_the_pick() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let store = with_picker(&dir, &drive);
        store.use_token(Some("r".into()));
        store.files(Duration::ZERO);
        assert_eq!(drive.grants(), 1);
        // The token kept runs out in two minutes
        store.state.lock().unwrap().access.as_mut().unwrap().1 =
            SystemTime::now() + Duration::from_secs(120);
        let (open, _) = picking(&drive, Vec::new());
        store.import(open).unwrap();
        assert_eq!(drive.grants(), 2);
    }

    #[test]
    fn a_book_refused_for_itself_is_not_an_error_of_drive() {
        let dir = TempDir::new().unwrap();
        let drive = FakeDrive::with_token("r");
        let store = with_picker(&dir, &drive);
        store.use_token(Some("r".into()));
        let notes = drive.add_of_user("notes.txt", "root", b"n");
        let shared = drive.add_of_user("Shared.epub", "root", b"s");
        drive.change(&shared, |file| file.read_only = true);
        let (open, _) = picking(&drive, vec![notes, shared]);
        let imported = store.import(open).unwrap();
        assert_eq!(imported.failed.len(), 2);
        assert!(imported.failed[1].starts_with("Shared.epub: "));
        assert_eq!(store.status().error, None);
    }

    #[test]
    fn a_pick_that_never_comes_ends_in_time_with_the_connections_full() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        // Idle connections, more than are taken
        let idle: Vec<TcpStream> = (0..MAX_CONNECTIONS + 4)
            .map(|_| TcpStream::connect(("127.0.0.1", port)).unwrap())
            .collect();
        let start = Instant::now();
        let waited = wait_for_picked(&listener, "s1", "page", Duration::from_secs(1), |_| {
            Imported::default()
        });
        assert_eq!(waited, Err("No book was picked in time".to_owned()));
        assert!(start.elapsed() < Duration::from_secs(5));
        // Every one is closed, taken or dropped
        for mut stream in idle {
            stream
                .set_read_timeout(Some(Duration::from_secs(5)))
                .unwrap();
            let read = stream.read(&mut [0u8; 1]);
            assert!(
                matches!(read, Ok(0))
                    || read.is_err_and(|e| e.kind() == io::ErrorKind::ConnectionReset),
                "a connection was left open"
            );
        }
    }

    #[test]
    fn only_ids_of_the_shape_of_drive_are_taken_from_the_page() {
        assert_eq!(
            picked_ids(br#"{"ids":["1Ab_c-D","../x",3,"a/b","1Ab_c-D"]}"#),
            ["1Ab_c-D"]
        );
        assert!(picked_ids(b"not json").is_empty());
    }
}
