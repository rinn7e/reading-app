// Copyright (C) 2026 Moremi Vannak
// SPDX-License-Identifier: MIT

//! Google Drive as storage for the books, never as an account: the sync
//! key is the account (`doc/account-model.md`). One device connects with
//! OAuth for native apps (PKCE, the answer of Google on a loopback address
//! on a desktop, a deep link on a phone later) and asks only `drive.file`
//! (the files this app made: the "Ebook Reader" folder of My Drive) and
//! `drive.appdata` (its hidden folder), never the profile or the email. The
//! refresh token goes back to the window, which keeps it in the encrypted
//! box of the sync key, so every device of the key uses the same storage
//! without a Google step. A book of Drive is named by its Drive file id, the
//! same on every device, and a copy of it is kept on this one once read.
//!
//! The requests go through `Http`, so the tests run on a fake Drive with no
//! network, and a debug build can talk to a fake server
//! (`EBOOK_READER_GOOGLE_URL`, `script/fake-google.ts`).

use std::collections::HashMap;
use std::fs;
use std::io::{self, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use url::Url;

/// What the app may do in the Drive of the user: the files it made, and its
/// hidden folder. Both are non-sensitive scopes, and neither reads the
/// profile or the email
pub const SCOPES: &str =
    "https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.appdata";

/// The folder of My Drive that holds the books
pub const FOLDER_NAME: &str = "Ebook Reader";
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
    /// build without one: Drive then says it is not set up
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

/// Where the requests go: Google, or a fake server on one address
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Endpoints {
    pub auth: String,
    pub token: String,
    pub revoke: String,
    pub api: String,
    pub upload: String,
}

impl Endpoints {
    pub fn google() -> Endpoints {
        Endpoints {
            auth: "https://accounts.google.com/o/oauth2/v2/auth".into(),
            token: "https://oauth2.googleapis.com/token".into(),
            revoke: "https://oauth2.googleapis.com/revoke".into(),
            api: "https://www.googleapis.com/drive/v3".into(),
            upload: "https://www.googleapis.com/upload/drive/v3".into(),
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
        "<!doctype html><meta charset=utf-8><title>Ebook Reader</title>\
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
            page("Google Drive is connected. You can close this tab and go back to Ebook Reader."),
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
}

/// The network, through ureq
pub struct Network(ureq::Agent);

/// A book is at most this big
const MAX_BODY: u64 = 512 * 1024 * 1024;

/// Whether a book of `len` bytes can be downloaded again (`MAX_BODY`)
fn fits_download(len: usize) -> Result<(), String> {
    if len as u64 > MAX_BODY {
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

impl Http for Network {
    fn send(&self, request: Request) -> Result<Response, String> {
        let mut call = self.0.request(request.method, &request.url);
        for (name, value) in &request.headers {
            call = call.set(name, value);
        }
        let answer = if request.body.is_empty() && request.method == "GET" {
            call.call()
        } else {
            call.send_bytes(&request.body)
        };
        let response = match answer {
            Ok(response) | Err(ureq::Error::Status(_, response)) => response,
            Err(ureq::Error::Transport(error)) => {
                return Err(format!("Cannot reach Google Drive ({error})"))
            }
        };
        let status = response.status();
        let mut body = Vec::new();
        response
            .into_reader()
            .take(MAX_BODY + 1)
            .read_to_end(&mut body)
            .map_err(|e| e.to_string())?;
        // Cut off, it would be kept as a broken book
        if body.len() as u64 > MAX_BODY {
            return Err("The answer of Google Drive is too big".to_owned());
        }
        Ok(Response { status, body })
    }
}

// --- The client of Drive

/// A file of the folder of the books
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DriveFile {
    pub id: String,
    pub name: String,
    /// Milliseconds since 1970
    pub modified_at: f64,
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

fn file_of(value: &Value) -> Option<DriveFile> {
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
    })
}

fn is_epub_name(name: &str) -> bool {
    Path::new(name)
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("epub"))
}

/// A value of a query of Drive, in single quotes
fn quoted(value: &str) -> String {
    format!("'{}'", value.replace('\\', "\\\\").replace('\'', "\\'"))
}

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

    /// The folder of the books, made when this app has none yet. With
    /// `drive.file`, Drive shows the app only the files it made, so the
    /// folder found is the one a device of this app made
    pub fn folder(&self, access: &str) -> Result<String, String> {
        let query = format!(
            "name = {} and mimeType = {} and 'root' in parents and trashed = false",
            quoted(FOLDER_NAME),
            quoted(FOLDER_TYPE)
        );
        let url = self.files_url(&[
            ("q", &query),
            ("spaces", "drive"),
            ("fields", "files(id)"),
            ("orderBy", "createdTime"),
        ]);
        let found = json_of(&ok_drive(
            "Drive refused to find the folder of the books",
            self.http.send(Request::new("GET", url).bearer(access))?,
        )?);
        if let Some(id) = found.pointer("/files/0/id").and_then(Value::as_str) {
            return Ok(id.to_owned());
        }
        let made = json_of(&ok_drive(
            "Drive refused to make the folder of the books",
            self.http.send(
                Request::new("POST", self.files_url(&[("fields", "id")]))
                    .bearer(access)
                    .json(&json!({ "name": FOLDER_NAME, "mimeType": FOLDER_TYPE })),
            )?,
        )?);
        made.get("id")
            .and_then(Value::as_str)
            .map(str::to_owned)
            .ok_or_else(|| "Drive made no folder".to_owned())
    }

    /// The books of the folder, every page of them
    pub fn list(&self, access: &str, folder: &str) -> Result<Vec<DriveFile>, String> {
        let query = format!("{} in parents and trashed = false", quoted(folder));
        let mut files = Vec::new();
        let mut page: Option<String> = None;
        loop {
            let mut pairs = vec![
                ("q", query.as_str()),
                ("spaces", "drive"),
                ("pageSize", "1000"),
                (
                    "fields",
                    "nextPageToken, files(id, name, mimeType, modifiedTime)",
                ),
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
                    .filter(|file| {
                        file.get("mimeType").and_then(Value::as_str) != Some(FOLDER_TYPE)
                    })
                    .filter_map(file_of)
                    .filter(|file| is_epub_name(&file.name)),
            );
            match body.get("nextPageToken").and_then(Value::as_str) {
                Some(token) => page = Some(token.to_owned()),
                None => return Ok(files),
            }
        }
    }

    pub fn download(&self, access: &str, file_id: &str) -> Result<Vec<u8>, String> {
        let url = format!("{}/files/{file_id}?alt=media", self.endpoints.api);
        ok_drive(
            "Drive refused to send the book",
            self.http.send(Request::new("GET", url).bearer(access))?,
        )
        .map(|response| response.body)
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
            "{}/files?uploadType=multipart&fields=id,name,modifiedTime",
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

/// How Drive is, as the window shows it
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DriveStatus {
    /// Whether this build has an OAuth client to connect with
    pub available: bool,
    pub connected: bool,
    /// Why the last request to Drive failed
    pub error: Option<String>,
}

// --- The books of Drive on this device

/// The books of Drive this device knows, and only `apply` changes them: a
/// list that came back, a book uploaded here, a book trashed. Requests run
/// at the same time (a scan, a move to Drive, a removal), so each event
/// says what it saw: a list carries the tick it started at, and an upload
/// made after that tick stays although the list does not have it yet. Pure,
/// so the orders that requests can end in are tested as sequences of
/// events; what to save and which copies to forget come back as `Effects`
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Shelf {
    /// Every book, the last list and the uploads it did not know
    files: Vec<DriveFile>,
    /// The books uploaded here, with the tick of the upload, until a list
    /// started after it shows them or leaves them out
    uploads: Vec<(DriveFile, u64)>,
    /// The books trashed here, with the tick of the trash, until a list
    /// started after it: a list that started before still has them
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
    Listed {
        started: u64,
        files: Vec<DriveFile>,
    },
    Uploaded(DriveFile),
    Trashed(String),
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
            Event::Uploaded(file) => {
                if !self.has(&file.id) {
                    self.files.push(file.clone());
                }
                self.uploads.push((file, self.tick));
                Effects {
                    save: Some(self.files.clone()),
                    ..Effects::default()
                }
            }
            Event::Trashed(file_id) => {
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
    error: Option<String>,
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
    state: Mutex<State>,
    /// A lock per book being downloaded, so a second read of it waits for
    /// the first and takes its copy
    downloads: Mutex<HashMap<String, Arc<Mutex<()>>>>,
}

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
        DriveStore {
            data,
            http,
            endpoints,
            client,
            state: Mutex::new(State::default()),
            downloads: Mutex::new(HashMap::new()),
        }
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
            error: state.error.clone(),
        }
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
        let (refresh, access, folder) = {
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
                let folder = drive.folder(&access)?;
                let kept = folder.clone();
                self.change(generation, |state| state.folder = Some(kept));
                folder
            }
        };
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

    /// The bytes of a book of Drive: the copy of this device, or downloaded
    /// once and kept, to read offline after. A second read of a book being
    /// downloaded waits for the first, then reads its copy
    pub fn read(&self, file_id: &str) -> Result<Vec<u8>, String> {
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
        let read = {
            let _alone = book.lock().unwrap();
            self.read_alone(file_id)
        };
        // The last reader of the book takes its lock away
        let mut downloads = self.downloads.lock().unwrap();
        if Arc::strong_count(&book) == 2 {
            downloads.remove(file_id);
        }
        read
    }

    fn read_alone(&self, file_id: &str) -> Result<Vec<u8>, String> {
        if let Ok(bytes) = fs::read(self.cache_path(file_id)) {
            return Ok(bytes);
        }
        let generation = self.state.lock().unwrap().generation;
        let bytes = self.with_drive(generation, |drive, access, _| {
            drive.download(access, file_id)
        })?;
        self.keep(generation, file_id, &bytes)
            .map_err(|e| e.to_string())?;
        Ok(bytes)
    }

    /// Writes the copy of a book whole, under a name of its own, then moves
    /// it into place under the state lock, only while the token of
    /// `generation` is in use and the book is still on the shelf (not
    /// trashed meanwhile); otherwise the bytes written are dropped
    fn keep(&self, generation: u64, file_id: &str, bytes: &[u8]) -> io::Result<()> {
        fs::create_dir_all(self.cache())?;
        let suffix = URL_SAFE_NO_PAD.encode(random_bytes()?);
        let part = self.cache().join(format!("{file_id}.{suffix}.part"));
        fs::write(&part, bytes)?;
        let mut moved = Ok(());
        let placed = self.change(generation, |state| {
            if state.shelf.has(file_id) {
                moved = fs::rename(&part, self.cache_path(file_id));
            }
        });
        if !placed || part.exists() {
            let _ = fs::remove_file(&part);
        }
        moved
    }

    /// Uploads a book into the folder of Drive, and keeps its copy here. A
    /// book too big to download again is refused before anything is sent,
    /// so a move to Drive never leaves a book the other devices cannot read
    pub fn upload(&self, name: &str, bytes: &[u8]) -> Result<DriveFile, String> {
        fits_download(bytes.len())?;
        let generation = self.state.lock().unwrap().generation;
        let file = self.with_drive(generation, |drive, access, folder| {
            drive.upload(access, folder, name, bytes)
        })?;
        self.apply(generation, Event::Uploaded(file.clone()));
        let _ = self.keep(generation, &file.id, bytes);
        Ok(file)
    }

    /// Moves a book to the trash of Drive, on every device, and forgets its
    /// copy here
    pub fn trash(&self, file_id: &str) -> Result<(), String> {
        if !self.has(file_id) {
            return Err(not_in_drive());
        }
        let generation = self.state.lock().unwrap().generation;
        self.with_drive(generation, |drive, access, _| drive.trash(access, file_id))?;
        self.apply(generation, Event::Trashed(file_id.to_owned()));
        Ok(())
    }

    /// Connects Drive: opens the consent page of Google in the browser
    /// (`open`), waits on a loopback address for the answer, and answers the
    /// refresh token, which the window keeps in the box of the sync key. A
    /// phone would take the answer from a deep link instead, with the same
    /// `authorize_url`, `code_of` and `exchange`
    pub fn connect(&self, open: impl FnOnce(&str) -> Result<(), String>) -> Result<String, String> {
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
        Ok(refresh)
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
        next: u32,
    }

    #[derive(Clone, Default)]
    pub struct FakeDrive(pub Arc<Mutex<FakeState>>);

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

        pub fn add(&self, name: &str, parent: &str, folder: bool, bytes: &[u8]) -> String {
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
                },
            ));
            id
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
                ("GET", "/drive/v3/files") => {
                    let q = query.get("q").cloned().unwrap_or_default();
                    let state = self.0.lock().unwrap();
                    let files: Vec<Value> = state
                        .files
                        .iter()
                        .filter(|(_, file)| !file.trashed)
                        .filter(|(_, file)| {
                            if q.starts_with("name = ") {
                                file.folder && file.name == FOLDER_NAME && file.parent == "root"
                            } else {
                                q.contains(&format!("'{}' in parents", file.parent))
                            }
                        })
                        .map(|(id, file)| {
                            json!({
                                "id": id,
                                "name": file.name,
                                "mimeType": if file.folder { FOLDER_TYPE } else { EPUB_TYPE },
                                "modifiedTime": "2026-11-30T10:00:00.000Z",
                            })
                        })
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
                    let marker = format!("Content-Type: {EPUB_TYPE}\r\n\r\n");
                    let bytes_start = text.find(&marker).map_or(0, |at| at + marker.len());
                    let bytes_end = text.rfind("\r\n--").unwrap_or(text.len());
                    let name = metadata["name"].as_str().unwrap_or_default().to_owned();
                    let parent = metadata["parents"][0]
                        .as_str()
                        .unwrap_or_default()
                        .to_owned();
                    let id = self.add(&name, &parent, false, &request.body[bytes_start..bytes_end]);
                    answer(
                        200,
                        json!({ "id": id, "name": name, "modifiedTime": "2026-11-30T10:00:00.000Z" }),
                    )
                }
                ("GET", files) if files.starts_with("/drive/v3/files/") => {
                    let id = files.trim_start_matches("/drive/v3/files/");
                    match self.file(id) {
                        Some(file) if query.get("alt").map(String::as_str) == Some("media") => {
                            Ok(Response {
                                status: 200,
                                body: file.bytes,
                            })
                        }
                        _ => answer(404, json!({ "error": { "message": "File not found" } })),
                    }
                }
                ("PATCH", files) if files.starts_with("/drive/v3/files/") => {
                    let id = files.trim_start_matches("/drive/v3/files/").to_owned();
                    let mut state = self.0.lock().unwrap();
                    match state.files.iter_mut().find(|(each, _)| *each == id) {
                        Some((_, file)) => {
                            file.trashed = true;
                            answer(200, json!({ "id": id }))
                        }
                        None => answer(404, json!({ "error": { "message": "File not found" } })),
                    }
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
        assert_eq!(refresh, "fake-refresh");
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
        // The folder, then three pages
        assert_eq!(lists, 4);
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
        }
    }

    fn ids(shelf: &Shelf) -> Vec<&str> {
        shelf.files().iter().map(|file| file.id.as_str()).collect()
    }

    #[test]
    fn the_shelf_keeps_an_upload_a_list_on_its_way_did_not_see() {
        let mut shelf = Shelf::default();
        let started = shelf.start_list();
        shelf.apply(Event::Uploaded(book("b")));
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
        shelf.apply(Event::Uploaded(book("b")));
        let trashed = shelf.apply(Event::Trashed("b".into()));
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
        shelf.apply(Event::Uploaded(book("u")));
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
        shelf.apply(Event::Trashed("x".into()));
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
            shelf.apply(Event::Uploaded(book("b"))).save,
            Some(vec![book("a"), book("b")])
        );
        assert_eq!(
            shelf.apply(Event::Trashed("a".into())).save,
            Some(vec![book("b")])
        );
    }

    #[test]
    fn the_shelf_takes_a_list_that_has_the_upload_already_once() {
        let mut shelf = Shelf::default();
        let started = shelf.start_list();
        shelf.apply(Event::Uploaded(book("b")));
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
        store.keep(generation, &file.id, b"a").unwrap();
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
}
