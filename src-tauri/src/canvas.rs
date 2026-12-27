use std::collections::BTreeMap;
use std::error::Error as _;
use std::path::{Path, PathBuf};
use std::sync::LazyLock;
use std::time::Duration;

use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use futures_util::StreamExt;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue, USER_AGENT};
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::fsops::HIDDEN;
use crate::trust;

const MAX_BODY: usize = 20 * 1024 * 1024;
const MAX_TIMEOUT: f64 = 60.0;
pub(crate) const AGENT: &str = "SwiftUIPreview/1.0";

pub(crate) static HTTP: LazyLock<Option<reqwest::Client>> = LazyLock::new(|| {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .redirect(reqwest::redirect::Policy::limited(10))
        .build()
        .ok()
});

#[derive(Deserialize)]
pub struct FetchRequest {
    url: String,
    method: String,
    headers: BTreeMap<String, String>,
    body: Option<String>,
    timeout: f64,
}

#[derive(Serialize, Debug)]
pub struct FetchReply {
    status: u16,
    url: String,
    headers: BTreeMap<String, String>,
    body: String,
}

fn code_of(e: &reqwest::Error) -> String {
    if e.is_timeout() {
        return "timedOut".into();
    }
    if e.is_redirect() {
        return "httpTooManyRedirects".into();
    }
    let mut chain = String::new();
    let mut next = e.source();
    while let Some(cause) = next {
        chain.push_str(&cause.to_string().to_lowercase());
        next = cause.source();
    }
    if chain.contains("dns") {
        "cannotFindHost".into()
    } else if chain.contains("certificate") || chain.contains("tls") {
        "secureConnectionFailed".into()
    } else if e.is_connect() {
        "cannotConnectToHost".into()
    } else {
        "networkConnectionLost".into()
    }
}

fn headers_of(given: &BTreeMap<String, String>) -> HeaderMap {
    let mut out = HeaderMap::new();
    for (name, value) in given {
        if name.eq_ignore_ascii_case("host") || name.eq_ignore_ascii_case("content-length") {
            continue;
        }
        if let (Ok(name), Ok(value)) = (HeaderName::try_from(name.as_str()), HeaderValue::from_str(value)) {
            out.insert(name, value);
        }
    }
    out.entry(USER_AGENT).or_insert(HeaderValue::from_static(AGENT));
    out
}

async fn fetch(request: FetchRequest) -> Result<FetchReply, String> {
    let url = reqwest::Url::parse(&request.url).map_err(|_| "badURL".to_string())?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err("unsupportedURL".into());
    }
    let method = reqwest::Method::from_bytes(request.method.to_uppercase().as_bytes()).map_err(|_| "badURL".to_string())?;
    let http = HTTP.as_ref().ok_or("cannotLoadFromNetwork")?;
    let seconds = if request.timeout.is_finite() { request.timeout.clamp(1.0, MAX_TIMEOUT) } else { MAX_TIMEOUT };
    let mut call = http.request(method, url).headers(headers_of(&request.headers)).timeout(Duration::from_secs_f64(seconds));
    if let Some(body) = request.body {
        call = call.body(B64.decode(body).map_err(|_| "cannotDecodeRawData".to_string())?);
    }
    let reply = call.send().await.map_err(|e| code_of(&e))?;
    let status = reply.status().as_u16();
    let url = reply.url().to_string();
    let mut headers = BTreeMap::new();
    for (name, value) in reply.headers() {
        let text = String::from_utf8_lossy(value.as_bytes()).into_owned();
        headers.entry(name.to_string()).and_modify(|v: &mut String| *v = format!("{v}, {text}")).or_insert(text);
    }
    let mut bytes = Vec::new();
    let mut stream = reply.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| code_of(&e))?;
        if bytes.len() + chunk.len() > MAX_BODY {
            return Err("dataLengthExceedsMaximum".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(FetchReply { status, url, headers, body: B64.encode(bytes) })
}

pub(crate) fn find_resource(root: &Path, name: &str) -> Option<PathBuf> {
    let wanted = name.replace('\\', "/").to_lowercase();
    let wanted = wanted.trim_start_matches('/');
    if wanted.is_empty() || wanted.split('/').any(|part| part == "..") {
        return None;
    }
    let suffix = format!("/{wanted}");
    walkdir::WalkDir::new(root)
        .sort_by_file_name()
        .into_iter()
        .filter_entry(|e| !(e.depth() > 0 && HIDDEN.contains(&e.file_name().to_string_lossy().as_ref())))
        .flatten()
        .filter(|e| e.file_type().is_file())
        .find(|e| format!("/{}", e.path().strip_prefix(root).unwrap_or(e.path()).to_string_lossy().replace('\\', "/").to_lowercase()).ends_with(&suffix))
        .map(|e| e.into_path())
}

#[tauri::command]
pub async fn canvas_fetch(app: AppHandle, root: String, request: FetchRequest) -> Result<FetchReply, String> {
    trust::require(&app, &root)?;
    fetch(request).await
}

#[tauri::command(async)]
pub fn canvas_resource(app: AppHandle, root: String, name: String) -> Result<Option<String>, String> {
    trust::require(&app, &root)?;
    let Some(path) = find_resource(Path::new(&root), &name) else {
        return Ok(None);
    };
    let size = std::fs::metadata(&path).map_err(|e| e.to_string())?.len();
    if size > MAX_BODY as u64 {
        return Err("dataLengthExceedsMaximum".into());
    }
    std::fs::read(&path).map(|bytes| Some(B64.encode(bytes))).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    fn request(url: String) -> FetchRequest {
        FetchRequest { url, method: "post".into(), headers: BTreeMap::from([("X-Test".into(), "yes".into())]), body: Some(B64.encode("ping")), timeout: 5.0 }
    }

    #[test]
    fn resources_come_from_the_project_only() {
        let root = std::env::temp_dir().join(format!("xwc-canvas-{}", std::process::id()));
        std::fs::create_dir_all(root.join("Sources/App/Data")).unwrap();
        std::fs::create_dir_all(root.join(".build")).unwrap();
        std::fs::write(root.join("Sources/App/Data/marks.json"), "[]").unwrap();
        std::fs::write(root.join(".build/hidden.json"), "[]").unwrap();
        assert!(find_resource(&root, "Marks.json").is_some());
        assert!(find_resource(&root, "Data/marks.json").is_some());
        assert!(find_resource(&root, "arks.json").is_none());
        assert!(find_resource(&root, "hidden.json").is_none());
        assert!(find_resource(&root, "../marks.json").is_none());
        assert!(find_resource(&root, "").is_none());
        std::fs::remove_dir_all(&root).ok();
    }

    #[tokio::test]
    async fn fetch_sends_the_request_and_reads_the_reply() {
        let server = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = server.local_addr().unwrap().port();
        let seen = tokio::spawn(async move {
            let (mut socket, _) = server.accept().await.unwrap();
            let mut got = String::new();
            let mut buf = [0u8; 2048];
            while !got.ends_with("ping") {
                let n = socket.read(&mut buf).await.unwrap();
                got.push_str(&String::from_utf8_lossy(&buf[..n]));
            }
            socket.write_all(b"HTTP/1.1 201 Created\r\nX-Answer: ok\r\nContent-Length: 4\r\nConnection: close\r\n\r\npong").await.unwrap();
            got
        });
        let reply = fetch(request(format!("http://127.0.0.1:{port}/a"))).await.unwrap();
        assert_eq!((reply.status, reply.body.as_str()), (201, B64.encode("pong").as_str()));
        assert_eq!(reply.headers.get("x-answer").map(String::as_str), Some("ok"));
        let got = seen.await.unwrap().to_lowercase();
        assert!(got.starts_with("post /a http/1.1") && got.contains("x-test: yes"));
    }

    #[tokio::test]
    async fn fetch_names_the_failure_like_urlsession() {
        assert_eq!(fetch(request("file:///c:/windows/win.ini".into())).await.unwrap_err(), "unsupportedURL");
        assert_eq!(fetch(request("nope".into())).await.unwrap_err(), "badURL");
        let free = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap().local_addr().unwrap().port();
        assert_eq!(fetch(request(format!("http://127.0.0.1:{free}/"))).await.unwrap_err(), "cannotConnectToHost");
    }
}
