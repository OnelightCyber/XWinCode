use std::path::Path;

use plist::{Dictionary, Value};
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::packages::{insert_item, write_manifest, Source};
use crate::projcfg::{min_ios_of, with_min_ios, xtool_yml, yml_get, yml_set};

const FAMILIES: &[&str] = &["systemSmall", "systemMedium", "systemLarge", "accessoryCircular", "accessoryRectangular"];

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewWidget {
    pub name: String,
    pub design: String,
    pub families: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct MadeWidget {
    pub file: String,
}

fn valid_name(name: &str) -> bool {
    name.len() <= 60 && name.starts_with(|c: char| c.is_ascii_uppercase()) && name.chars().all(|c| c.is_ascii_alphanumeric())
}

fn spaced(name: &str) -> String {
    let mut out = String::new();
    for c in name.trim_end_matches("Widget").chars() {
        if c.is_ascii_uppercase() && out.ends_with(|p: char| p.is_ascii_lowercase() || p.is_ascii_digit()) {
            out.push(' ');
        }
        out.push(c);
    }
    if out.is_empty() { name.to_string() } else { out }
}

fn literal(text: &str) -> String {
    text.replace('\\', "").replace('"', "'")
}

fn list_of(src: &Source, label: &str) -> Result<(usize, usize, String), String> {
    let bad = || t!("err.packageManifest");
    let (open, close) = src.package_call().ok_or_else(bad)?;
    let at = src.label(open, close, label).ok_or_else(bad)?;
    let bracket = src.text[at..close].find('[').map(|i| at + i).ok_or_else(bad)?;
    let end = src.closing(bracket).ok_or_else(bad)?;
    Ok((bracket, end, src.indent_at(at)))
}

pub(crate) fn libraries(manifest: &str) -> Vec<String> {
    let src = Source::new(manifest);
    let Some((open, close)) = src.package_call() else { return Vec::new() };
    src.calls(".library", open, close).into_iter().filter_map(|(_, o, c)| src.arg(o, c, "name")).collect()
}

fn folder_for(manifest: &str, name: &str) -> Result<String, String> {
    let src = Source::new(manifest);
    let (open, close) = src.package_call().ok_or_else(|| t!("err.packageManifest"))?;
    let mut sources = false;
    for kind in [".target", ".executableTarget", ".testTarget", ".macro"] {
        for (_, o, c) in src.calls(kind, open, close) {
            if src.arg(o, c, "name").as_deref() == Some(name) {
                return Err(t!("err.widgetExists", name = name));
            }
            match src.arg(o, c, "path").as_deref().map(|p| p.trim_start_matches("./").trim_end_matches('/')) {
                Some("" | ".") => return Err(t!("err.widgetLayout")),
                Some("Sources") => sources = true,
                _ => {}
            }
        }
    }
    Ok(if sources { format!("Widgets/{name}") } else { format!("Sources/{name}") })
}

fn with_target(manifest: &str, name: &str, folder: &str) -> Result<String, String> {
    let src = Source::new(manifest);
    let (bracket, end, base) = list_of(&src, "products")?;
    let item = format!(".library(\n{base}        name: \"{name}\",\n{base}        targets: [\"{name}\"]\n{base}    ),");
    let next = insert_item(manifest, &src, bracket, end, &item, &base);
    let src = Source::new(&next);
    let (bracket, end, base) = list_of(&src, "targets")?;
    let path = if folder.starts_with("Sources/") { String::new() } else { format!("{base}        path: \"{folder}\",\n") };
    let item = format!(".target(\n{base}        name: \"{name}\",\n{path}{base}        exclude: [\"Info.plist\"]\n{base}    ),");
    Ok(insert_item(&next, &src, bracket, end, &item, &base))
}

fn with_extension(yml: &str, name: &str, info: &str) -> String {
    let lines: Vec<&str> = yml.lines().collect();
    let Some(at) = lines.iter().position(|l| l.starts_with("extensions:")) else {
        return format!("{}\nextensions:\n  - product: {name}\n    infoPath: {info}\n", yml.trim_end());
    };
    let indent: String = lines.get(at + 1).filter(|l| l.trim_start().starts_with('-')).map_or("  ".into(), |l| l.chars().take_while(|c| *c == ' ').collect());
    let mut out: Vec<String> = lines.iter().map(|l| l.to_string()).collect();
    out[at] = "extensions:".into();
    out.insert(at + 1, format!("{indent}- product: {name}\n{indent}  infoPath: {info}"));
    out.join("\n") + "\n"
}

fn info_plist(title: &str) -> Dictionary {
    let mut point = Dictionary::new();
    point.insert("NSExtensionPointIdentifier".into(), Value::String("com.apple.widgetkit-extension".into()));
    let mut info = Dictionary::new();
    info.insert("CFBundleDisplayName".into(), Value::String(title.into()));
    info.insert("NSExtension".into(), Value::Dictionary(point));
    info
}

fn swift(name: &str, design: &str, families: &[String], old: bool) -> Result<String, String> {
    let body = match design {
        "day" => include_str!("../widgets/Day.swift"),
        "countdown" => include_str!("../widgets/Countdown.swift"),
        "note" => include_str!("../widgets/Note.swift"),
        other => return Err(t!("err.unknownTemplate", template = other)),
    };
    let background = if old {
        "\nextension View {\n    @ViewBuilder\n    func widgetBackground(_ style: some ShapeStyle) -> some View {\n        if #available(iOS 17.0, *) {\n            containerBackground(style, for: .widget)\n        } else {\n            frame(maxWidth: .infinity, maxHeight: .infinity).padding().background(style)\n        }\n    }\n}\n"
    } else {
        ""
    };
    let list = families.iter().map(|f| format!(".{f}")).collect::<Vec<_>>().join(", ");
    let mut out = body.replace("\r\n", "\n") + background;
    if old {
        out = out.replace(".containerBackground(.background, for: .widget)", ".widgetBackground(.background)");
    }
    for (key, value) in [
        ("day", t!("tpl.widget.day")),
        ("left", t!("tpl.widget.left")),
        ("days", t!("tpl.widget.days")),
        ("event", t!("tpl.widget.event")),
        ("note1", t!("tpl.widget.note1")),
        ("note2", t!("tpl.widget.note2")),
        ("note3", t!("tpl.widget.note3")),
    ] {
        out = out.replace(&format!("%{key}%"), &literal(&value));
    }
    Ok(out.replace("%title%", &spaced(name)).replace("%families%", &list).replace("Template", name))
}

fn prepare(root: &Path, request: &NewWidget) -> Result<(String, String, String, String), String> {
    let name = request.name.trim();
    if !valid_name(name) {
        return Err(t!("err.widgetName"));
    }
    if request.families.is_empty() || !request.families.iter().all(|f| FAMILIES.contains(&f.as_str())) {
        return Err(t!("err.widgetSizes"));
    }
    if root.join("XWinCode/import.json").is_file() {
        return Err(t!("err.widgetImported"));
    }
    let (_, yml) = xtool_yml(root)?;
    let manifest = std::fs::read_to_string(root.join("Package.swift")).map_err(|_| t!("err.packageManifest"))?;
    let folder = folder_for(&manifest, name)?;
    if root.join(&folder).exists() {
        return Err(t!("err.widgetExists", name = name));
    }
    let mut next_yml = yml;
    if yml_get(&next_yml, "product").is_none() {
        let known = libraries(&manifest);
        let [app] = known.as_slice() else { return Err(t!("err.widgetProduct")) };
        next_yml = yml_set(&next_yml, "product", app);
    }
    next_yml = with_extension(&next_yml, name, &format!("{folder}/Info.plist"));
    let mut next = with_target(&manifest, name, &folder)?;
    let major = min_ios_of(&manifest).and_then(|v| v.split('.').next()?.parse::<u32>().ok());
    if major.is_some_and(|v| v < 16) {
        next = with_min_ios(&next, "16.0").unwrap_or(next);
    }
    let old = major.is_none_or(|v| v < 17);
    let code = swift(name, &request.design, &request.families, old)?;
    Ok((folder, next_yml, next, code))
}

#[tauri::command(async)]
pub fn widget_add(app: AppHandle, root: String, request: NewWidget) -> Result<MadeWidget, String> {
    crate::trust::require(&app, &root)?;
    let root = Path::new(&root);
    let (folder, yml, manifest, code) = prepare(root, &request)?;
    let name = request.name.trim();
    let dir = root.join(&folder);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = dir.join(format!("{name}.swift"));
    std::fs::write(&file, code).map_err(|e| e.to_string())?;
    plist::to_file_xml(dir.join("Info.plist"), &info_plist(&spaced(name))).map_err(|e| e.to_string())?;
    let config = root.join("xtool.yml");
    crate::history::record(&app, &config, &yml);
    std::fs::write(&config, yml).map_err(|e| e.to_string())?;
    write_manifest(&app, root, &manifest)?;
    Ok(MadeWidget { file: file.to_string_lossy().to_string() })
}

#[cfg(test)]
mod tests {
    use super::*;

    const MANIFEST: &str = "let package = Package(\n    name: \"Demo\",\n    platforms: [.iOS(.v17)],\n    products: [\n        .library(\n            name: \"Demo\",\n            targets: [\"Demo\"]\n        ),\n    ],\n    targets: [\n        .target(\n            name: \"Demo\"\n        ),\n    ]\n)\n";

    #[test]
    fn adds_product_and_target() {
        let next = with_target(MANIFEST, "DayWidget", "Sources/DayWidget").unwrap();
        assert_eq!(libraries(&next), ["Demo", "DayWidget"]);
        assert!(next.contains("exclude: [\"Info.plist\"]"), "{next}");
        assert!(!next.contains(",,") && !next.contains("path:"), "{next}");
        assert!(folder_for(&next, "DayWidget").is_err());
        assert_eq!(folder_for(MANIFEST, "DayWidget").unwrap(), "Sources/DayWidget");
        let rooted = MANIFEST.replace("            name: \"Demo\"\n        ),\n    ]\n", "            name: \"Demo\",\n            path: \".\"\n        ),\n    ]\n");
        assert!(folder_for(&rooted, "DayWidget").is_err());
        let sources = rooted.replace("\".\"", "\"Sources\"");
        assert_eq!(folder_for(&sources, "DayWidget").unwrap(), "Widgets/DayWidget");
    }

    #[test]
    fn edits_xtool_config() {
        let one = with_extension("version: 1\nbundleID: a.b\n", "One", "Sources/One/Info.plist");
        assert_eq!(one, "version: 1\nbundleID: a.b\nextensions:\n  - product: One\n    infoPath: Sources/One/Info.plist\n");
        let two = with_extension(&one, "Two", "Sources/Two/Info.plist");
        assert_eq!(two.matches("- product:").count(), 2);
        assert_eq!(two.matches("extensions:").count(), 1);
    }

    #[test]
    fn writes_every_design() {
        let blanks = regex::Regex::new("%[a-z0-9]+%").unwrap();
        for design in ["day", "countdown", "note"] {
            for old in [false, true] {
                let code = swift("DayWidget", design, &["systemSmall".into(), "accessoryCircular".into()], old).unwrap();
                assert!(!blanks.is_match(&code) && !code.contains("Template") && !code.contains("//"), "{code}");
                assert_eq!(code.contains("widgetBackground"), old);
                assert!(code.contains("[.systemSmall, .accessoryCircular]") && code.contains("struct DayWidget: Widget"));
            }
        }
        assert!(valid_name("DayWidget") && !valid_name("day") && !valid_name("Day Widget") && !valid_name(""));
        assert_eq!(spaced("DayLeftWidget"), "Day Left");
    }

    #[test]
    #[ignore]
    fn sample_project() {
        let root = std::path::PathBuf::from(std::env::var("WIDGET_ROOT").unwrap());
        for (name, design) in [("DayWidget", "day"), ("TripWidget", "countdown"), ("NoteWidget", "note")] {
            let request = NewWidget { name: name.into(), design: design.into(), families: FAMILIES.iter().map(|f| f.to_string()).collect() };
            let (folder, yml, manifest, code) = prepare(&root, &request).unwrap();
            std::fs::create_dir_all(root.join(&folder)).unwrap();
            std::fs::write(root.join(&folder).join(format!("{name}.swift")), code).unwrap();
            plist::to_file_xml(root.join(&folder).join("Info.plist"), &info_plist(&spaced(name))).unwrap();
            std::fs::write(root.join("xtool.yml"), yml).unwrap();
            std::fs::write(root.join("Package.swift"), manifest).unwrap();
        }
    }
}
