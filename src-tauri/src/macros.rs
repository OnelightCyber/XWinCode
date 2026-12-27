use std::path::Path;

const VERSION: &str = "1.5.0";
const X86: &str = "7df29da96778330189ff7ac984269db98f094b0d2d1741ab60a0af2da0f679f5";
const ARM: &str = "1b700f0c2cc3fdc0c58ee62f756b27579bf5cd2928f11abcb3440aeded189de0";
const SKIPPED: &[&str] = &[".build", ".git", ".swiftpm", "xtool", "node_modules"];
const USES: &[&str] = &["import SwiftData", "#Predicate", "#Expression", "#bundle"];

pub fn needed(root: &Path) -> bool {
    walkdir::WalkDir::new(root)
        .max_depth(16)
        .into_iter()
        .filter_entry(|e| e.depth() == 0 || !(e.file_type().is_dir() && SKIPPED.contains(&e.file_name().to_string_lossy().as_ref())))
        .flatten()
        .filter(|e| e.file_type().is_file() && e.path().extension().is_some_and(|x| x.eq_ignore_ascii_case("swift")))
        .filter_map(|e| std::fs::read(e.path()).ok())
        .any(|bytes| {
            let text = String::from_utf8_lossy(&bytes);
            USES.iter().any(|word| text.contains(word)) || (text.contains("#Preview") && (text.contains("import WidgetKit") || text.contains("import UIKit")))
        })
}

pub fn prelude() -> String {
    let adding = crate::env::sh_quote(&t!("task.macros", version = VERSION));
    let failed = crate::env::sh_quote(&t!("task.macrosFailed"));
    format!(
        r#"kit="$HOME/.swiftpm/swift-sdks/darwin.artifactbundle"
plugins="$kit/Developer/Platforms/iPhoneOS.platform/Developer/usr/lib/swift/host/plugins"
if [ -f "$kit/OpenAppleMacrosServer" ] && [ -d "$plugins" ] && {{ [ ! -e "$plugins/libSwiftDataMacros.so" ] || [ ! -e "$plugins/libFoundationMacros.so" ]; }}; then
echo {adding}
case "$(uname -m)" in aarch64) arch=aarch64 sum={ARM} ;; *) arch=x86_64 sum={X86} ;; esac
part=$(mktemp -d "$kit/.macros.XXXXXX")
if curl -fsSL --connect-timeout 10 --max-time 180 -o "$part/server.tgz" "https://github.com/xtool-org/OpenAppleMacros/releases/download/v{VERSION}/OpenAppleMacrosServer-$arch.tar.gz" && echo "$sum  $part/server.tgz" | sha256sum -c --status && tar -xzf "$part/server.tgz" -C "$part" OpenAppleMacrosServer && chmod 755 "$part/OpenAppleMacrosServer" && mv -f "$part/OpenAppleMacrosServer" "$kit/OpenAppleMacrosServer"; then
for folder in "$kit"/Developer/Platforms/*/Developer/usr/lib/swift/host/plugins; do [ -d "$folder" ] && touch "$folder/libSwiftDataMacros.so" "$folder/libFoundationMacros.so"; done
else
echo {failed}
fi
rm -rf "$part"
fi
"#
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_projects_that_use_the_macros_need_them() {
        let dir = std::env::temp_dir().join(format!("xwc-macros-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let sources = dir.join("Sources/App");
        let built = dir.join(".build/checkouts/Kit");
        std::fs::create_dir_all(&sources).unwrap();
        std::fs::create_dir_all(&built).unwrap();
        std::fs::write(sources.join("App.swift"), "import SwiftUI\n").unwrap();
        std::fs::write(built.join("Kit.swift"), "import SwiftData\n").unwrap();
        assert!(!needed(&dir));
        std::fs::write(sources.join("Card.swift"), "import WidgetKit\n#Preview(as: .systemSmall) { W() }\n").unwrap();
        assert!(needed(&dir));
        std::fs::remove_file(sources.join("Card.swift")).unwrap();
        std::fs::write(sources.join("Trip.swift"), "import SwiftData\n@Model final class Trip {}\n").unwrap();
        assert!(needed(&dir));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_download_is_pinned_and_checked() {
        let script = prelude();
        assert!(script.contains("/v1.5.0/") && script.contains(X86) && script.contains(ARM) && script.contains("sha256sum -c"));
    }
}
