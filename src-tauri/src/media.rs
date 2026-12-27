use std::collections::HashMap;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, Once};
use std::time::{Duration, SystemTime};

use futures_util::StreamExt;
use reqwest::header::{CONTENT_RANGE, CONTENT_TYPE, RANGE, USER_AGENT};
use tauri::http::{Request, Response, StatusCode};
use tauri::{AppHandle, Manager, State};
use tokio::sync::Semaphore;

use crate::canvas::{find_resource, AGENT, HTTP};
use crate::trust;

pub const SCHEME: &str = "canvasmedia";
const CHUNK: u64 = 2 * 1024 * 1024;
const MAX_WHOLE: usize = 64 * 1024 * 1024;
const MAX_TILE: usize = 1024 * 1024;
const TILE_AGE: Duration = Duration::from_secs(30 * 24 * 3600);
const TILE_BUDGET: u64 = 150 * 1024 * 1024;
const MAX_SOURCES: usize = 64;

static TILE_SLOTS: Semaphore = Semaphore::const_new(4);
static TRIM: Once = Once::new();

#[derive(Clone)]
enum Source {
    File(PathBuf),
    Remote(String),
}

#[derive(Default)]
pub struct MediaState(Mutex<HashMap<String, Source>>);

fn token() -> Result<String, String> {
    let mut bytes = [0u8; 16];
    getrandom::getrandom(&mut bytes).map_err(|e| e.to_string())?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

#[tauri::command(async)]
pub fn canvas_media(app: AppHandle, state: State<'_, MediaState>, root: String, url: String) -> Result<Option<String>, String> {
    trust::require(&app, &root)?;
    let source = if let Some(name) = url.strip_prefix("bundle:") {
        match find_resource(Path::new(&root), name) {
            Some(path) => Source::File(path),
            None => return Ok(None),
        }
    } else if reqwest::Url::parse(&url).is_ok_and(|u| matches!(u.scheme(), "http" | "https")) {
        Source::Remote(url)
    } else {
        return Ok(None);
    };
    let id = token()?;
    let mut map = state.0.lock().unwrap_or_else(|e| e.into_inner());
    if map.len() >= MAX_SOURCES {
        map.clear();
    }
    map.insert(id.clone(), source);
    Ok(Some(format!("http://{SCHEME}.localhost/{id}")))
}

fn wanted(range: Option<&str>) -> (u64, Option<u64>) {
    let spec = range.and_then(|r| r.trim().strip_prefix("bytes=")).and_then(|r| r.split(',').next()).unwrap_or("0-");
    let (from, to) = spec.split_once('-').unwrap_or((spec, ""));
    (from.trim().parse().unwrap_or(0), to.trim().parse().ok())
}

fn mime(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).unwrap_or_default().to_ascii_lowercase().as_str() {
        "mp3" => "audio/mpeg",
        "m4a" | "aac" => "audio/mp4",
        "wav" => "audio/wav",
        "webm" => "video/webm",
        _ => "video/mp4",
    }
}

fn failed(status: StatusCode) -> Response<Vec<u8>> {
    let mut reply = Response::new(Vec::new());
    *reply.status_mut() = status;
    reply
}

pub fn refused() -> Response<Vec<u8>> {
    failed(StatusCode::FORBIDDEN)
}

fn partial(kind: &str, from: u64, total: u64, body: Vec<u8>) -> Response<Vec<u8>> {
    let last = from + (body.len() as u64).saturating_sub(1);
    Response::builder()
        .status(StatusCode::PARTIAL_CONTENT)
        .header("Content-Type", kind)
        .header("Accept-Ranges", "bytes")
        .header("Content-Range", format!("bytes {from}-{last}/{total}"))
        .header("Content-Length", body.len())
        .body(body)
        .unwrap_or_else(|_| failed(StatusCode::INTERNAL_SERVER_ERROR))
}

fn slice(path: &Path, from: u64, to: Option<u64>) -> std::io::Result<Response<Vec<u8>>> {
    let mut file = std::fs::File::open(path)?;
    let total = file.metadata()?.len();
    if from >= total {
        return Ok(failed(StatusCode::RANGE_NOT_SATISFIABLE));
    }
    let end = to.unwrap_or(u64::MAX).min(from + CHUNK - 1).min(total - 1);
    let mut body = vec![0u8; (end + 1).saturating_sub(from) as usize];
    file.seek(SeekFrom::Start(from))?;
    file.read_exact(&mut body)?;
    Ok(partial(mime(path), from, total, body))
}

async fn remote(url: &str, from: u64, to: Option<u64>) -> Option<Response<Vec<u8>>> {
    let http = HTTP.as_ref()?;
    let end = to.unwrap_or(u64::MAX).min(from.saturating_add(CHUNK - 1));
    let reply = http.get(url).header(USER_AGENT, AGENT).header(RANGE, format!("bytes={from}-{end}")).timeout(Duration::from_secs(60)).send().await.ok()?;
    let status = reply.status();
    if !status.is_success() {
        return Some(failed(StatusCode::from_u16(status.as_u16()).unwrap_or(StatusCode::BAD_GATEWAY)));
    }
    let kind = reply.headers().get(CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("video/mp4").to_string();
    let total = reply.headers().get(CONTENT_RANGE).and_then(|v| v.to_str().ok()).and_then(|v| v.rsplit('/').next()).and_then(|v| v.parse::<u64>().ok());
    let limit = if total.is_some() { CHUNK as usize } else { MAX_WHOLE };
    let mut body = Vec::new();
    let mut stream = reply.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.ok()?;
        if body.len() + chunk.len() > limit {
            return Some(failed(StatusCode::PAYLOAD_TOO_LARGE));
        }
        body.extend_from_slice(&chunk);
    }
    if let Some(total) = total {
        return Some(partial(&kind, from, total, body));
    }
    let total = body.len() as u64;
    if from >= total {
        return Some(failed(StatusCode::RANGE_NOT_SATISFIABLE));
    }
    Some(partial(&kind, from, total, body.split_off(from as usize)))
}

pub async fn serve(app: AppHandle, request: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let id = request.uri().path().trim_matches('/').to_string();
    let source = app.state::<MediaState>().0.lock().unwrap_or_else(|e| e.into_inner()).get(&id).cloned();
    let (from, to) = wanted(request.headers().get(RANGE.as_str()).and_then(|v| v.to_str().ok()));
    match source {
        Some(Source::File(path)) => tauri::async_runtime::spawn_blocking(move || slice(&path, from, to))
            .await
            .ok()
            .and_then(Result::ok)
            .unwrap_or_else(|| failed(StatusCode::NOT_FOUND)),
        Some(Source::Remote(url)) => remote(&url, from, to).await.unwrap_or_else(|| failed(StatusCode::BAD_GATEWAY)),
        None => failed(StatusCode::NOT_FOUND),
    }
}

fn trim(dir: &Path, budget: u64) {
    let mut files: Vec<(SystemTime, u64, PathBuf)> = walkdir::WalkDir::new(dir)
        .into_iter()
        .flatten()
        .filter(|e| e.file_type().is_file())
        .filter_map(|e| {
            let meta = e.metadata().ok()?;
            Some((meta.modified().ok()?, meta.len(), e.into_path()))
        })
        .collect();
    let mut total: u64 = files.iter().map(|f| f.1).sum();
    files.sort_by_key(|f| f.0);
    for (_, size, path) in files {
        if total <= budget {
            break;
        }
        if std::fs::remove_file(path).is_ok() {
            total -= size;
        }
    }
}

fn fresh(path: &Path) -> bool {
    std::fs::metadata(path).and_then(|m| m.modified()).is_ok_and(|at| SystemTime::now().duration_since(at).map_or(true, |age| age < TILE_AGE))
}

fn valid_tile(z: u32, x: u32, y: u32) -> bool {
    z <= 19 && x < 1 << z && y < 1 << z
}

#[tauri::command]
pub async fn canvas_tile(app: AppHandle, z: u32, x: u32, y: u32) -> Result<tauri::ipc::Response, String> {
    if !valid_tile(z, x, y) {
        return Err("badURL".into());
    }
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("map-tiles");
    TRIM.call_once(|| {
        let dir = dir.clone();
        std::thread::spawn(move || trim(&dir, TILE_BUDGET));
    });
    let path = dir.join(z.to_string()).join(x.to_string()).join(format!("{y}.png"));
    if fresh(&path) {
        if let Ok(bytes) = tokio::fs::read(&path).await {
            return Ok(tauri::ipc::Response::new(bytes));
        }
    }
    let _slot = TILE_SLOTS.acquire().await.map_err(|e| e.to_string())?;
    let http = HTTP.as_ref().ok_or("cannotLoadFromNetwork")?;
    let got = async {
        let reply = http
            .get(format!("https://tile.openstreetmap.org/{z}/{x}/{y}.png"))
            .header(USER_AGENT, AGENT)
            .timeout(Duration::from_secs(20))
            .send()
            .await
            .ok()?
            .error_for_status()
            .ok()?;
        let bytes = reply.bytes().await.ok()?;
        (bytes.len() <= MAX_TILE && bytes.starts_with(b"\x89PNG")).then(|| bytes.to_vec())
    }
    .await;
    match got {
        Some(bytes) => {
            if let Some(parent) = path.parent() {
                if tokio::fs::create_dir_all(parent).await.is_ok() {
                    let _ = tokio::fs::write(&path, &bytes).await;
                }
            }
            Ok(tauri::ipc::Response::new(bytes))
        }
        None => tokio::fs::read(&path).await.map(tauri::ipc::Response::new).map_err(|_| "notConnectedToInternet".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ranges_are_read_like_a_browser_sends_them() {
        assert_eq!(wanted(None), (0, None));
        assert_eq!(wanted(Some("bytes=100-")), (100, None));
        assert_eq!(wanted(Some("bytes=5-9")), (5, Some(9)));
        assert_eq!(wanted(Some("nonsense")), (0, None));
    }

    #[test]
    fn files_are_served_in_slices() {
        let path = std::env::temp_dir().join(format!("xwc-media-{}.mp4", std::process::id()));
        std::fs::write(&path, b"0123456789").unwrap();
        let reply = slice(&path, 2, Some(4)).unwrap();
        assert_eq!((reply.status(), reply.body().as_slice()), (StatusCode::PARTIAL_CONTENT, b"234".as_slice()));
        assert_eq!(reply.headers()["Content-Range"], "bytes 2-4/10");
        assert_eq!(slice(&path, 4, None).unwrap().body().as_slice(), b"456789");
        assert_eq!(slice(&path, 10, None).unwrap().status(), StatusCode::RANGE_NOT_SATISFIABLE);
        assert!(slice(&path, 4, Some(2)).unwrap().body().is_empty());
        std::fs::remove_file(&path).ok();
    }

    #[test]
    fn tiles_outside_the_world_are_refused() {
        assert!(valid_tile(0, 0, 0) && valid_tile(3, 7, 7));
        assert!(!valid_tile(3, 8, 0) && !valid_tile(20, 0, 0));
    }

    #[test]
    fn the_tile_cache_drops_the_oldest_files() {
        let dir = std::env::temp_dir().join(format!("xwc-tiles-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("old.png"), [0u8; 60]).unwrap();
        std::thread::sleep(Duration::from_millis(30));
        std::fs::write(dir.join("new.png"), [0u8; 60]).unwrap();
        trim(&dir, 100);
        assert!(!dir.join("old.png").exists() && dir.join("new.png").exists());
        std::fs::remove_dir_all(&dir).ok();
    }
}
