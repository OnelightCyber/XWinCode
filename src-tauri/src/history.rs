use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Manager};

const KEEP: usize = 50;
const MAX_SNAPSHOT: usize = 2 * 1024 * 1024;

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    id: String,
    time: i64,
    size: u64,
}

fn fnv(text: &str) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in text.bytes() {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    hash
}

fn key(path: &Path) -> String {
    let full = dunce::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let norm = full.to_string_lossy().replace('/', "\\").to_lowercase();
    format!("{:016x}", fnv(&norm))
}

fn base(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_local_data_dir().ok().map(|d| d.join("history"))
}

fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

fn entries(dir: &Path) -> Vec<(i64, PathBuf, u64)> {
    let mut list: Vec<(i64, PathBuf, u64)> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let stamp = e.file_name().to_str()?.parse::<i64>().ok()?;
            let size = e.metadata().ok()?.len();
            Some((stamp, e.path(), size))
        })
        .collect();
    list.sort_by_key(|e| std::cmp::Reverse(e.0));
    list
}

fn snapshot(dir: &Path, contents: &str) -> std::io::Result<()> {
    if contents.len() > MAX_SNAPSHOT {
        return Ok(());
    }
    let list = entries(dir);
    if let Some((_, latest, _)) = list.first() {
        if std::fs::read_to_string(latest).ok().as_deref() == Some(contents) {
            return Ok(());
        }
    }
    std::fs::create_dir_all(dir)?;
    let mut stamp = now_ms();
    if let Some((last, _, _)) = list.first() {
        stamp = stamp.max(last + 1);
    }
    std::fs::write(dir.join(stamp.to_string()), contents)?;
    for (_, old, _) in list.into_iter().skip(KEEP - 1) {
        let _ = std::fs::remove_file(old);
    }
    Ok(())
}

fn record_in(root: &Path, path: &Path, contents: &str) {
    let dir = root.join(key(path));
    if !dir.exists() {
        if let Ok(old) = std::fs::read_to_string(path) {
            if old != contents {
                let _ = snapshot(&dir, &old);
            }
        }
    }
    let _ = snapshot(&dir, contents);
}

pub fn record(app: &AppHandle, path: &Path, contents: &str) {
    if let Some(root) = base(app) {
        record_in(&root, path, contents);
    }
}

fn list_in(root: &Path, path: &Path) -> Vec<HistoryEntry> {
    entries(&root.join(key(path))).into_iter().map(|(time, _, size)| HistoryEntry { id: time.to_string(), time, size }).collect()
}

fn read_in(root: &Path, path: &Path, id: &str) -> Result<String, String> {
    if id.is_empty() || id.len() > 20 || !id.chars().all(|c| c.is_ascii_digit()) {
        return Err(t!("err.historyMissing"));
    }
    std::fs::read_to_string(root.join(key(path)).join(id)).map_err(|_| t!("err.historyMissing"))
}

#[tauri::command(async)]
pub fn history_list(app: AppHandle, path: String) -> Vec<HistoryEntry> {
    base(&app).map(|root| list_in(&root, Path::new(&path))).unwrap_or_default()
}

#[tauri::command(async)]
pub fn history_read(app: AppHandle, path: String, id: String) -> Result<String, String> {
    let root = base(&app).ok_or_else(|| t!("err.historyMissing"))?;
    read_in(&root, Path::new(&path), &id)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("xwc-history-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn keeps_the_original_then_each_new_version() {
        let dir = scratch("versions");
        let store = dir.join("store");
        let file = dir.join("App.swift");
        std::fs::write(&file, "v1").unwrap();
        record_in(&store, &file, "v2");
        std::fs::write(&file, "v2").unwrap();
        record_in(&store, &file, "v2");
        record_in(&store, &file, "v3");
        let list = list_in(&store, &file);
        assert_eq!(list.len(), 3);
        let texts: Vec<String> = list.iter().map(|e| read_in(&store, &file, &e.id).unwrap()).collect();
        assert_eq!(texts, ["v3", "v2", "v1"]);
        assert!(list.windows(2).all(|w| w[0].time > w[1].time));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn trims_to_the_newest_snapshots() {
        let dir = scratch("trim");
        let store = dir.join("store");
        let file = dir.join("Big.swift");
        for i in 0..(KEEP + 7) {
            record_in(&store, &file, &format!("version {i}"));
        }
        let list = list_in(&store, &file);
        assert_eq!(list.len(), KEEP);
        assert_eq!(read_in(&store, &file, &list[0].id).unwrap(), format!("version {}", KEEP + 6));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_ids_that_are_not_timestamps() {
        let dir = scratch("ids");
        let store = dir.join("store");
        let file = dir.join("A.swift");
        record_in(&store, &file, "a");
        assert!(read_in(&store, &file, "../../secret").is_err());
        assert!(read_in(&store, &file, "").is_err());
        assert_eq!(key(&dir.join("a.swift")), key(&dir.join("A.SWIFT")));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
