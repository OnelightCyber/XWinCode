use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};
use tokio::io::AsyncReadExt;
use tokio::sync::oneshot;

use crate::env;

const LIMIT: Duration = Duration::from_secs(30 * 60);

#[derive(Default)]
pub struct CloneState(Mutex<Option<oneshot::Sender<()>>>);

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Source {
    pub url: String,
    pub branch: Option<String>,
    pub name: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Progress {
    percent: Option<u8>,
    detail: String,
}

fn part_ok(part: &str) -> bool {
    !part.is_empty() && !part.starts_with('-') && !part.chars().all(|c| c == '.') && part.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
}

pub fn read_link(text: &str) -> Option<Source> {
    let text = text.trim().trim_start_matches("git clone ").trim();
    let text = text.split(['?', '#']).next()?.trim_end_matches('/');
    if text.is_empty() || text.contains(char::is_whitespace) {
        return None;
    }
    let named = |url: String, last: &str, branch: Option<String>| {
        let name = last.strip_suffix(".git").unwrap_or(last).to_string();
        part_ok(&name).then_some(Source { url, branch, name })
    };
    if let Some(rest) = text.strip_prefix("git@").or(text.strip_prefix("ssh://git@")) {
        let (host, path) = rest.split_once([':', '/'])?;
        let parts: Vec<&str> = path.split('/').collect();
        let good = part_ok(host) && parts.len() >= 2 && parts.iter().all(|p| part_ok(p));
        return good.then(|| named(text.to_string(), parts[parts.len() - 1], None)).flatten();
    }
    let bare = text.strip_prefix("https://").or(text.strip_prefix("http://")).unwrap_or(text);
    let mut parts: Vec<&str> = bare.split('/').collect();
    if !text.contains("://") && parts.len() == 2 && !parts[0].contains('.') {
        parts.insert(0, "github.com");
    }
    if text.contains("://") && !text.starts_with("http") {
        return None;
    }
    let host = parts[0].strip_prefix("www.").unwrap_or(parts[0]);
    let (name, port) = host.split_once(':').unwrap_or((host, "443"));
    if parts.len() < 3 || !name.contains('.') || !part_ok(name) || port.parse::<u16>().is_err() {
        return None;
    }
    let mut end = parts.len();
    let mut branch = None;
    if let Some(at) = parts.iter().position(|p| matches!(*p, "tree" | "blob")).filter(|at| *at >= 3) {
        branch = parts.get(at + 1).filter(|b| part_ok(b)).map(|b| b.to_string());
        end = if parts[at - 1] == "-" { at - 1 } else { at };
    } else if host == "github.com" {
        end = end.min(3);
    }
    let path = &parts[1..end];
    if path.len() < 2 || !path.iter().all(|p| part_ok(p)) {
        return None;
    }
    let last = path[path.len() - 1];
    let mut url = format!("https://{host}/{}", path.join("/"));
    if !last.ends_with(".git") {
        url.push_str(".git");
    }
    named(url, last, branch)
}

fn percent_of(line: &str) -> Option<u8> {
    let at = line.find('%')?;
    let digits: String = line[..at].chars().rev().take_while(char::is_ascii_digit).collect();
    let value: u32 = digits.chars().rev().collect::<String>().parse().ok()?;
    let value = value.min(100);
    let overall = if line.contains("Receiving") {
        value * 85 / 100
    } else if line.contains("Resolving") {
        85 + value * 10 / 100
    } else if line.contains("Updating") {
        95 + value * 5 / 100
    } else {
        return None;
    };
    u8::try_from(overall).ok()
}

async fn run(report: impl Fn(Progress), source: &Source, target: &Path, mut cancel: oneshot::Receiver<()>) -> Result<(), String> {
    let git = env::which("git").ok_or_else(|| t!("err.gitMissing"))?;
    let mut cmd = env::command(git);
    cmd.args(["-c", "core.longpaths=true", "-c", "protocol.ext.allow=never", "-c", "protocol.file.allow=never", "clone", "--progress", "--recurse-submodules"]);
    if let Some(branch) = &source.branch {
        cmd.args(["--branch", branch]);
    }
    let mut child = cmd
        .arg("--")
        .arg(&source.url)
        .arg(target)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("LC_ALL", "C")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| e.to_string())?;
    let mut stderr = child.stderr.take().ok_or_else(|| t!("err.gitFailed"))?;
    let mut tail: Vec<String> = Vec::new();
    let mut line = Vec::new();
    let mut buffer = [0u8; 4096];
    let stop = tokio::time::sleep(LIMIT);
    tokio::pin!(stop);
    loop {
        let read = tokio::select! {
            read = stderr.read(&mut buffer) => read.map_err(|e| e.to_string())?,
            _ = &mut cancel => {
                let _ = child.kill().await;
                return Err(t!("clone.cancelled"));
            }
            _ = &mut stop => {
                let _ = child.kill().await;
                return Err(t!("err.timeout"));
            }
        };
        if read == 0 {
            break;
        }
        for byte in &buffer[..read] {
            if *byte != b'\r' && *byte != b'\n' {
                line.push(*byte);
                continue;
            }
            let text = String::from_utf8_lossy(&line).trim().to_string();
            line.clear();
            if text.is_empty() {
                continue;
            }
            if let Some(percent) = percent_of(&text) {
                report(Progress { percent: Some(percent), detail: text });
            } else {
                tail.push(text);
                if tail.len() > 40 {
                    tail.remove(0);
                }
            }
        }
    }
    let status = child.wait().await.map_err(|e| e.to_string())?;
    if status.success() {
        return Ok(());
    }
    let said = tail.iter().filter(|l| l.starts_with("fatal:") || l.starts_with("error:") || l.starts_with("remote: ")).cloned().collect::<Vec<_>>().join("\n");
    let private = said.contains("could not read Username") || said.contains("Repository not found") || said.contains("Authentication failed");
    Err(if private { t!("clone.notFound", url = source.url) } else if said.is_empty() { t!("err.gitFailed") } else { said })
}

#[tauri::command]
pub fn clone_read(text: String) -> Option<Source> {
    read_link(&text)
}

#[tauri::command]
pub async fn clone_start(app: AppHandle, state: State<'_, CloneState>, text: String, location: String) -> Result<String, String> {
    let source = read_link(&text).ok_or_else(|| t!("clone.badLink"))?;
    let parent = PathBuf::from(&location);
    if !parent.is_absolute() {
        return Err(t!("err.pathOutsideProject", path = location));
    }
    let target = parent.join(&source.name);
    if target.exists() {
        return Err(t!("err.folderExists", path = target.display()));
    }
    std::fs::create_dir_all(&parent).map_err(|e| e.to_string())?;
    let (tx, rx) = oneshot::channel();
    if let Some(old) = state.0.lock().unwrap().replace(tx) {
        let _ = old.send(());
    }
    let done = run(|p| drop(app.emit("clone://progress", p)), &source, &target, rx).await;
    if done.is_err() && target.is_dir() {
        let doomed = target.clone();
        let _ = tokio::task::spawn_blocking(move || clear(&doomed)).await;
    }
    done.map(|_| target.to_string_lossy().to_string())
}

fn clear(dir: &Path) {
    for entry in walkdir::WalkDir::new(dir).into_iter().flatten().filter(|e| e.file_type().is_file()) {
        if let Ok(meta) = entry.metadata() {
            let mut permissions = meta.permissions();
            if permissions.readonly() {
                #[allow(clippy::permissions_set_readonly_false)]
                permissions.set_readonly(false);
                let _ = std::fs::set_permissions(entry.path(), permissions);
            }
        }
    }
    let _ = std::fs::remove_dir_all(dir);
}

#[tauri::command]
pub fn clone_cancel(state: State<'_, CloneState>) {
    if let Some(tx) = state.0.lock().unwrap().take() {
        let _ = tx.send(());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(text: &str) -> Option<(String, Option<String>, String)> {
        read_link(text).map(|s| (s.url, s.branch, s.name))
    }

    #[test]
    fn understands_links() {
        let kit = Some(("https://github.com/a/Kit.git".to_string(), None, "Kit".to_string()));
        for text in ["https://github.com/a/Kit", "github.com/a/Kit/", "a/Kit", " git clone https://github.com/a/Kit.git ", "https://www.github.com/a/Kit?tab=readme", "https://github.com/a/Kit/issues/12"] {
            assert_eq!(read(text), kit, "{text}");
        }
        assert_eq!(read("https://github.com/a/Kit/tree/dev/Sources"), Some(("https://github.com/a/Kit.git".into(), Some("dev".into()), "Kit".into())));
        assert_eq!(read("https://gitlab.com/g/sub/Kit/-/tree/main"), Some(("https://gitlab.com/g/sub/Kit.git".into(), Some("main".into()), "Kit".into())));
        assert_eq!(read("git@github.com:a/Kit.git").map(|s| s.2), Some("Kit".into()));
    }

    #[test]
    fn refuses_tricks() {
        for text in ["", "Kit", "--upload-pack=x/y", "ext::sh -c x", "file:///c/x/y", "https://github.com/a/..", "https://user:pw@github.com/a/b", "git@-oProxy:a/b", "a/-b", "https://github.com/a/b c"] {
            assert_eq!(read(text), None, "{text}");
        }
    }

    #[tokio::test]
    #[ignore]
    async fn real_clone() {
        let dir = std::env::temp_dir().join("xwc-clone-test");
        clear(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let seen = std::sync::Mutex::new(Vec::new());
        let source = read_link("https://github.com/apple/swift-argument-parser/tree/main").unwrap();
        let target = dir.join(&source.name);
        let (keep, rx) = oneshot::channel();
        run(|p| seen.lock().unwrap().push(p.percent), &source, &target, rx).await.unwrap();
        drop(keep);
        assert!(target.join("Package.swift").is_file() && !seen.lock().unwrap().is_empty());
        let missing = read_link("https://github.com/apple/this-repository-is-not-there").unwrap();
        let (_keep, rx) = oneshot::channel();
        let said = run(|_| (), &missing, &dir.join("missing"), rx).await.unwrap_err();
        assert!(said.contains("this-repository-is-not-there"), "{said}");
        let (stop, rx) = oneshot::channel();
        let _ = stop.send(());
        assert!(run(|_| (), &source, &dir.join("stopped"), rx).await.is_err());
        clear(&dir);
        assert!(!dir.exists());
    }

    #[test]
    fn progress() {
        assert_eq!(percent_of("Receiving objects:  50% (5/10), 1 MiB"), Some(42));
        assert_eq!(percent_of("Resolving deltas: 100% (3/3), done."), Some(95));
        assert_eq!(percent_of("remote: Counting objects: 10%"), None);
    }
}
