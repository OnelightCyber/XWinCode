use std::path::Path;

use base64::Engine;
use serde::Deserialize;
use tauri::{AppHandle, State};

use crate::bridge;
use crate::diagnostics::windows_to_wsl;
use crate::env::{self, sh_quote};
use crate::process::{TaskManager, TaskSpec};
use crate::project::{self, ProjectKind};
use crate::{settings, wsl};

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Destination {
    Local,
    AnyIos,
    Device { udid: String },
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildRequest {
    pub root: String,
    pub action: String,
    pub configuration: String,
    pub destination: Destination,
    #[serde(default)]
    pub filter: Option<String>,
}

pub fn valid_filter(filter: &str) -> bool {
    !filter.is_empty() && filter.len() <= 400 && !filter.starts_with('-') && !filter.chars().any(char::is_control)
}

pub fn valid_udid(udid: &str) -> bool {
    !udid.is_empty() && udid.len() <= 64 && udid.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

pub fn connection_flag(app: &AppHandle) -> &'static str {
    match settings::load(app).ios_connection.as_str() {
        "usb" => " --usb",
        "network" => " --network",
        _ => "",
    }
}

const OVERLAYS: &str = r#"ulimit -n 262144 2>/dev/null || ulimit -n "$(ulimit -Hn)" 2>/dev/null || true
sdk="$HOME/.swiftpm/swift-sdks/darwin.artifactbundle/toolset-swb.json"
if [ -f "$sdk" ] && ! grep -q swiftCompiler "$sdk"; then sed -i '/"schemaVersion"/a "swiftCompiler": { "extraCLIOptions": ["-Xfrontend", "-enable-cross-import-overlays"] },' "$sdk"; fi
"#;

const RELAY: &str = r#"relay="${XDG_CACHE_HOME:-$HOME/.cache}/xwincode/bin"
if command -v swift >/dev/null && [ "$(command -v swift)" != "$relay/swift" ] && mkdir -p "$relay" && cat > "$relay/swift.$$" <<'END'
#!/bin/bash
last=
builder=
for word; do
[ "$last" = --package-path ] && builder=$word
last=$word
done
pins="$builder/../../Package.resolved"
case $builder in */.xtool-tmp)
[ -f "$pins" ] && cp "$pins" "$builder/"
grep -qs '"-ObjC"' "$builder/Package.swift" || sed -i 's/"-Xlinker", "_NSExtensionMain",/"-Xlinker", "_NSExtensionMain", "-Xlinker", "-ObjC",/' "$builder/Package.swift" ;;
esac
case " $* " in *" describe --type json "*) if command -v python3 >/dev/null; then "$XWINCODE_SWIFT" "$@" | python3 -I -c "$(base64 -d <<< @DESCRIBE@)"; exit "${PIPESTATUS[0]}"; fi ;; esac
exec "$XWINCODE_SWIFT" "$@"
END
then
chmod 755 "$relay/swift.$$" && mv -f "$relay/swift.$$" "$relay/swift" && export XWINCODE_SWIFT="$(command -v swift)" PATH="$relay:$PATH"
fi
"#;

fn relay() -> String {
    let script = include_str!("../scripts/describe.py").replace("\r\n", "\n");
    RELAY.replace("@DESCRIBE@", &base64::engine::general_purpose::STANDARD.encode(script))
}

fn prelude(root: &Path) -> String {
    let macros = if crate::macros::needed(root) { crate::macros::prelude() } else { String::new() };
    format!("{OVERLAYS}{macros}{}{}", crate::catalogs::prelude(), relay())
}

#[tauri::command]
pub async fn start_build(
    app: AppHandle,
    tasks: State<'_, TaskManager>,
    request: BuildRequest,
) -> Result<u64, String> {
    crate::trust::require(&app, &request.root)?;
    crate::xcode::refresh_shared(Path::new(&request.root));
    let root = Path::new(&request.root);
    let info = project::inspect(root)?;
    let cfg = match request.configuration.as_str() {
        "release" => "release",
        _ => "debug",
    };

    let spec = if info.kind == ProjectKind::IosApp {
        let device_udid = match &request.destination {
            Destination::Device { udid } if valid_udid(udid) => Some(udid.clone()),
            Destination::Device { .. } => return Err(t!("err.invalidDevice")),
            _ => None,
        };
        let (label, prelude, command) = match request.action.as_str() {
            "build" => (t!("task.build", name = info.name), prelude(root), format!("xtool dev build -c {cfg}")),
            "run" => {
                let Some(udid) = device_udid else {
                    return Err(t!("err.runNeedsDevice"));
                };
                let conn = connection_flag(&app);
                (t!("task.runIos", name = info.name), format!("{}{}", prelude(root), bridge::wsl_prelude()?), format!("xtool dev run -c {cfg} -u {}{conn}", sh_quote(&udid)))
            }
            "archive" => (t!("task.archiveIos", name = info.name), prelude(root), "xtool dev build -c release --ipa".to_string()),
            "clean" => (
                t!("task.clean", name = info.name),
                String::new(),
                format!("rm -rf .build xtool && echo {}", sh_quote(&t!("task.cleaned"))),
            ),
            "resolve" => (t!("task.resolve", name = info.name), String::new(), "swift package resolve".to_string()),
            "update" => (t!("task.update", name = info.name), String::new(), "swift package update".to_string()),
            "test" => return Err(t!("err.iosTests")),
            other => return Err(t!("err.unknownAction", action = other)),
        };
        let distro = settings::load(&app).wsl_distro;
        TaskSpec {
            label,
            program: wsl::exe(),
            args: wsl::script_args(&distro, Some(&request.root), &format!("{prelude}{command}")),
            cwd: None,
            display: Some(command),
        }
    } else {
        if !matches!(request.destination, Destination::Local) {
            return Err(t!("err.windowsPackage"));
        }
        let swift = env::which("swift").ok_or_else(|| t!("err.swiftMissing"))?;
        let (label, args): (String, Vec<&str>) = match request.action.as_str() {
            "build" => (t!("task.build", name = info.name), vec!["build", "-c", cfg]),
            "run" => {
                if info.kind == ProjectKind::Library {
                    return Err(t!("err.libraryRun"));
                }
                (t!("task.run", name = info.name), vec!["run", "-c", cfg])
            }
            "test" => {
                let mut args = vec!["test", "-c", cfg];
                if let Some(filter) = request.filter.as_deref() {
                    if !valid_filter(filter) {
                        return Err(t!("err.testFilter"));
                    }
                    args.extend(["--filter", filter]);
                }
                (t!("task.test", name = info.name), args)
            }
            "clean" => (t!("task.clean", name = info.name), vec!["package", "clean"]),
            "archive" => (t!("task.archive", name = info.name), vec!["build", "-c", "release"]),
            "resolve" => (t!("task.resolve", name = info.name), vec!["package", "resolve"]),
            "update" => (t!("task.update", name = info.name), vec!["package", "update"]),
            other => return Err(t!("err.unknownAction", action = other)),
        };
        TaskSpec {
            label,
            program: swift,
            display: Some(format!("swift {}", args.join(" "))),
            args: args.into_iter().map(String::from).collect(),
            cwd: Some(root.to_path_buf()),
        }
    };

    tasks.spawn(app.clone(), spec).await
}

#[tauri::command]
pub async fn install_app(
    app: AppHandle,
    tasks: State<'_, TaskManager>,
    udid: String,
    path: String,
) -> Result<u64, String> {
    if !valid_udid(&udid) {
        return Err(t!("err.invalidDevice"));
    }
    if !Path::new(&path).exists() {
        return Err(t!("err.fileNotFound"));
    }
    let command = format!("xtool install -u {}{} {}", sh_quote(&udid), connection_flag(&app), sh_quote(&windows_to_wsl(&path)));
    let script = format!("{}{command}", bridge::wsl_prelude()?);
    let distro = settings::load(&app).wsl_distro;
    let name = Path::new(&path).file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
    tasks
        .spawn(
            app.clone(),
            TaskSpec {
                label: t!("task.install", name = name),
                program: wsl::exe(),
                args: wsl::script_args(&distro, None, &script),
                cwd: None,
                display: Some(command),
            },
        )
        .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_prelude_fits_a_windows_command_line() {
        let text = format!("{OVERLAYS}{}{}{}", crate::macros::prelude(), crate::catalogs::prelude(), relay());
        assert!(!text.contains("@DESCRIBE@") && text.len() < 26_000 && !text.contains('\r'), "{}", text.len());
        assert!(text.contains("ulimit -n") && text.contains("actool") && text.contains("exec \"$XWINCODE_SWIFT\""));
    }

    #[test]
    #[ignore]
    fn write_prelude() {
        std::fs::write(std::env::var("PRELUDE_OUT").unwrap(), format!("{OVERLAYS}{}{}{}", crate::macros::prelude(), crate::catalogs::prelude(), relay())).unwrap();
    }
}
