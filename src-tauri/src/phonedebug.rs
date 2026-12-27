use std::net::Ipv6Addr;
use std::path::{Path, PathBuf};
use std::time::Duration;

use plist::Value as Plist;
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager, State};
use tokio::io::{copy_bidirectional, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::time::{interval, timeout};

use crate::builder::valid_udid;
use crate::capture::{self, CaptureState, Route};
use crate::dap::{self, DapState};
use crate::diagnostics::windows_to_wsl;
use crate::env::sh_quote;
use crate::{installs, settings, trust, wsl};

const SERVICE: &str = "com.apple.internal.dt.remote.debugproxy";
const CONNECT_WAIT: Duration = Duration::from_secs(60);
const KEEP: Duration = Duration::from_secs(45);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhoneDebug {
    session: u64,
    program: String,
    commands: Vec<String>,
}

struct Bundle {
    dir: PathBuf,
    executable: String,
    id: String,
}

fn plain_name(name: &str) -> bool {
    !name.is_empty() && !name.starts_with('.') && !name.chars().any(|c| c.is_control() || matches!(c, '/' | '\\' | '"' | ':'))
}

fn bundle(root: &Path) -> Result<Bundle, String> {
    let dir = installs::newest_app(root).ok_or_else(|| t!("err.noProgram"))?;
    let info = Plist::from_file(dir.join("Info.plist")).map_err(|e| t!("err.infoPlistUnreadable", path = dir.display(), error = e))?;
    let get = |key: &str| info.as_dictionary().and_then(|d| d.get(key)).and_then(Plist::as_string).map(str::to_string);
    let executable = get("CFBundleExecutable").filter(|n| plain_name(n)).ok_or_else(|| t!("err.noProgram"))?;
    let id = get("CFBundleIdentifier").ok_or_else(|| t!("err.noBundleId"))?;
    Ok(Bundle { dir, executable, id })
}

fn code_files(dir: &Path, executable: &str) -> Vec<String> {
    let mut files = vec![executable.to_string()];
    let mut extra: Vec<String> = std::fs::read_dir(dir.join("Frameworks"))
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            let path = match name.strip_suffix(".framework") {
                Some(stem) => format!("{name}/{stem}"),
                None if name.ends_with(".dylib") => name.clone(),
                None => return None,
            };
            (plain_name(&name) && dir.join("Frameworks").join(&path).is_file()).then(|| format!("Frameworks/{path}"))
        })
        .collect();
    extra.sort();
    files.extend(extra);
    files
}

fn flat(file: &str) -> &str {
    file.rsplit('/').next().unwrap_or(file)
}

fn symbol_script(app: &str, out: &str, files: &[String]) -> String {
    let mut script = format!(
        "tool=\"$HOME/.swiftpm/swift-sdks/darwin.artifactbundle/toolset/bin/dsymutil\"\n[ -x \"$tool\" ] || tool=$(command -v dsymutil || command -v llvm-dsymutil) || {{ echo dsymutil >&2; exit 3; }}\ncd {} && mkdir -p {} || exit 4\n",
        sh_quote(app),
        sh_quote(out)
    );
    for file in files {
        let target = sh_quote(&format!("{out}/{}", flat(file)));
        let symbols = sh_quote(&format!("{out}/{}.dSYM", flat(file)));
        script.push_str(&format!("cp {} {target} && \"$tool\" {} -o {symbols} >/dev/null || exit 5\n", sh_quote(file), sh_quote(file)));
    }
    script
}

fn installed_path(apps: &str, bundle: &Bundle) -> Option<String> {
    let list: Value = apps.lines().find_map(|l| serde_json::from_str::<Value>(l).ok().filter(Value::is_array))?;
    let text = |app: &Value, key: &str| app.get(key).and_then(Value::as_str).unwrap_or_default().to_string();
    let suffix = format!(".{}", bundle.id);
    list.as_array()?
        .iter()
        .filter(|app| text(app, "CFBundleExecutable") == bundle.executable)
        .filter(|app| text(app, "CFBundleIdentifier") == bundle.id || text(app, "CFBundleIdentifier").ends_with(&suffix))
        .map(|app| text(app, "Path"))
        .find(|path| path.starts_with('/'))
}

fn service_port(services: &str) -> Option<u16> {
    let list: Value = services.lines().find_map(|l| serde_json::from_str::<Value>(l).ok().filter(|v| v.get(SERVICE).is_some()))?;
    let port = list.get(SERVICE)?.get("Port")?;
    port.as_u64().or_else(|| port.as_str()?.parse().ok())?.try_into().ok().filter(|p| *p > 0)
}

fn opening(address: &str, port: u16) -> Option<[u8; 20]> {
    let ip: Ipv6Addr = address.parse().ok()?;
    let mut bytes = [0u8; 20];
    bytes[..16].copy_from_slice(&ip.octets());
    bytes[16..].copy_from_slice(&u32::from(port).to_le_bytes());
    Some(bytes)
}

fn quoted(path: &Path) -> String {
    format!("\"{}\"", path.to_string_lossy().trim_start_matches(r"\\?\").replace('\\', "/"))
}

fn commands(root: &Path, out: &Path, files: &[String], device_app: &str, port: u16) -> Vec<String> {
    let executable = &files[0];
    let mut list = vec!["platform select remote-ios".to_string()];
    for (i, file) in files.iter().enumerate() {
        let name = flat(file);
        let verb = if i == 0 { "target create" } else { "target modules add" };
        list.push(format!("{verb} {}", quoted(&out.join(name))));
        list.push(format!("target symbols add {}", quoted(&out.join(format!("{name}.dSYM")).join("Contents").join("Resources").join("DWARF").join(name))));
    }
    let drive: String = root.to_string_lossy().trim_start_matches(r"\\?\").chars().take(2).collect();
    if drive.ends_with(':') {
        list.push(format!("settings set target.source-map \"{}\" \"{drive}/\"", windows_to_wsl(&format!("{drive}\\")).trim_end_matches('/')));
    }
    let remote = serde_json::to_string(&format!("{}/{executable}", device_app.trim_end_matches('/'))).unwrap_or_default();
    list.push(format!("script lldb.debugger.GetSelectedTarget().module[0].SetPlatformFileSpec(lldb.SBFileSpec({remote}, False))"));
    list.push("script lldb.debugger.SetAsync(True)".to_string());
    list.push(format!("process connect --plugin gdb-remote connect://127.0.0.1:{port}"));
    list.push("process launch --stop-at-entry".to_string());
    list
}

async fn relay(app: AppHandle, listener: TcpListener, tunnel: u16, header: [u8; 20]) {
    let Ok(Ok((mut near, _))) = timeout(CONNECT_WAIT, listener.accept()).await else { return };
    drop(listener);
    let Ok(mut far) = TcpStream::connect(("127.0.0.1", tunnel)).await else { return };
    let _ = near.set_nodelay(true);
    let _ = far.set_nodelay(true);
    if far.write_all(&header).await.is_err() {
        return;
    }
    let mut tick = interval(KEEP);
    let copy = copy_bidirectional(&mut near, &mut far);
    tokio::pin!(copy);
    loop {
        tokio::select! {
            _ = &mut copy => return,
            _ = tick.tick() => capture::keep(&app).await,
        }
    }
}

async fn debug_port(app: &AppHandle, route: &Route, udid: &str) -> Result<u16, String> {
    if let Some(port) = service_port(&route.ask(&["rsd", "ls"], udid, 30).await.unwrap_or_default()) {
        return Ok(port);
    }
    route.mount(app, udid).await;
    service_port(&route.ask(&["rsd", "ls"], udid, 30).await.unwrap_or_default()).ok_or_else(|| t!("err.debugService"))
}

#[tauri::command]
pub async fn dap_start_phone(app: AppHandle, state: State<'_, DapState>, phone: State<'_, CaptureState>, root: String, udid: String) -> Result<PhoneDebug, String> {
    trust::require(&app, &root)?;
    if !valid_udid(&udid) {
        return Err(t!("err.invalidDevice"));
    }
    dap::close(&state).await;
    let project = PathBuf::from(&root);
    let bundle = bundle(&project)?;
    let files = code_files(&bundle.dir, &bundle.executable);
    let mark: String = Sha256::digest(root.to_lowercase().as_bytes()).iter().take(6).map(|b| format!("{b:02x}")).collect();
    let out = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("debug").join(mark);
    let _ = tokio::fs::remove_dir_all(&out).await;
    tokio::fs::create_dir_all(&out).await.map_err(|e| e.to_string())?;
    let script = symbol_script(&windows_to_wsl(&bundle.dir.to_string_lossy()), &windows_to_wsl(&out.to_string_lossy()), &files);
    let distro = settings::load(&app).wsl_distro;
    let (symbols, route) = tokio::join!(wsl::run(&distro, &script, 180), capture::route(&app, &phone, &udid));
    let (done, _, problem) = symbols?;
    if !done {
        return Err(t!("err.debugSymbols", error = problem.lines().last().unwrap_or_default()));
    }
    let route = route?;
    let (apps, service) = tokio::join!(route.ask(&["apps"], &udid, 40), debug_port(&app, &route, &udid));
    let device_app = installed_path(&apps?, &bundle).ok_or_else(|| t!("err.debugNotInstalled", name = bundle.executable))?;
    let header = opening(&route.address, service?).ok_or_else(|| t!("err.debugService"))?;
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    tauri::async_runtime::spawn(relay(app.clone(), listener, route.tunnel, header));
    let session = dap::open(&app, &state, &root).await?;
    let list = commands(&project, &out, &files, &device_app, port);
    Ok(PhoneDebug { session, program: bundle.executable, commands: list })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Bundle {
        Bundle { dir: PathBuf::from(r"C:\p\xtool\Demo.app"), executable: "Demo".into(), id: "com.example.Demo".into() }
    }

    #[test]
    fn finds_the_app_on_the_phone() {
        let apps = concat!(
            "{\"level\":\"info\",\"msg\":\"hello\"}\n",
            r#"[{"CFBundleIdentifier":"com.other.Demo2","CFBundleExecutable":"Demo","Path":"/private/a/Demo.app"},{"CFBundleIdentifier":"XTL-AB12.com.example.Demo","CFBundleExecutable":"Demo","Path":"/private/b/Demo.app"}]"#
        );
        assert_eq!(installed_path(apps, &sample()).as_deref(), Some("/private/b/Demo.app"));
        assert_eq!(installed_path("[]", &sample()), None);
    }

    #[test]
    fn reads_the_debug_port() {
        assert_eq!(service_port(r#"{"com.apple.internal.dt.remote.debugproxy":{"Port":50488},"x":{"Port":1}}"#), Some(50488));
        assert_eq!(service_port(r#"{"x":{"Port":1}}"#), None);
        assert_eq!(service_port(r#"{"com.apple.internal.dt.remote.debugproxy":{"Port":0}}"#), None);
    }

    #[test]
    fn opens_the_tunnel_with_address_then_port() {
        let bytes = opening("fd12::1", 0x0102).unwrap();
        assert_eq!(&bytes[..2], &[0xfd, 0x12]);
        assert_eq!(bytes[15], 1);
        assert_eq!(&bytes[16..], &[2, 1, 0, 0]);
        assert!(opening("not an address", 1).is_none());
    }

    #[test]
    fn writes_the_debugger_commands() {
        let files = vec!["Demo".to_string(), "Frameworks/Kit.framework/Kit".to_string()];
        let list = commands(Path::new(r"\\?\D:\My Apps\Demo"), Path::new(r"C:\Users\A B\debug\1"), &files, "/private/x/Demo.app", 4000);
        assert!(list.contains(&r#"settings set target.source-map "/mnt/d" "D:/""#.to_string()));
        assert!(list.contains(&r#"target create "C:/Users/A B/debug/1/Demo""#.to_string()));
        assert!(list.contains(&r#"target symbols add "C:/Users/A B/debug/1/Kit.dSYM/Contents/Resources/DWARF/Kit""#.to_string()));
        assert!(list.iter().any(|c| c.contains(r#"SBFileSpec("/private/x/Demo.app/Demo", False)"#)));
        assert_eq!(list.last().unwrap(), "process launch --stop-at-entry");
    }

    #[test]
    fn copies_and_reads_symbols_with_quotes() {
        let script = symbol_script("/mnt/c/it's/Demo.app", "/mnt/c/out", &["Demo".to_string()]);
        assert!(script.contains(&sh_quote("/mnt/c/it's/Demo.app")));
        assert!(script.contains(&format!("-o {}", sh_quote("/mnt/c/out/Demo.dSYM"))));
    }
}
