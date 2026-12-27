use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use plist::{Dictionary, Value as Plist};
use serde::Serialize;
use serde_json::Value;
use tauri::AppHandle;

use crate::pbx::{clean, expand, is_bundle, module_name, quote, Project, Requirement, Settings};
use crate::project::{self, ProjectInfo};

const SUPPORT: &str = "XWinCode";
const MARKER: &str = "XWinCode/import.json";
const SKIPPED: &[&str] = &["Pods", "Carthage", "node_modules", "DerivedData", "build", "xtool", "vendor"];
const APP: &str = "application";
const DROPPED: &[&str] = &["CFBundleExecutable", "CFBundleIdentifier", "CFBundlePackageType", "UIMainStoryboardFile", "UIMainStoryboardFile~ipad", "NSMainStoryboardFile"];

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub code: &'static str,
    pub items: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    pub packages: Vec<String>,
    pub projects: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct XcodeSummary {
    pub project: String,
    pub root: String,
    pub targets: Vec<String>,
    pub target: String,
    pub bundle_id: String,
    pub min_ios: String,
    pub swift_files: usize,
    pub images: usize,
    pub colors: usize,
    pub languages: Vec<String>,
    pub packages: Vec<String>,
    pub modules: Vec<String>,
    pub extensions: Vec<String>,
    pub notes: Vec<Note>,
    pub imported: bool,
}

struct Unit {
    module: String,
    dir: PathBuf,
    exclude: Vec<String>,
    sources: Vec<String>,
    dependencies: Vec<String>,
    settings: Vec<String>,
}

struct Extension {
    module: String,
    bundle_id: String,
    info: String,
    resources: Vec<String>,
}

struct Plan {
    summary: XcodeSummary,
    root: PathBuf,
    files: Vec<(String, Vec<u8>)>,
    copies: Vec<(String, PathBuf)>,
}

#[derive(Default)]
struct Notes(BTreeMap<&'static str, BTreeSet<String>>);

impl Notes {
    fn add(&mut self, code: &'static str, item: impl Into<String>) {
        self.0.entry(code).or_default().insert(item.into());
    }

    fn list(self) -> Vec<Note> {
        self.0.into_iter().map(|(code, items)| Note { code, items: items.into_iter().collect() }).collect()
    }
}

fn slash(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

pub(crate) fn extension(path: &Path) -> String {
    path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default()
}

pub(crate) fn file_name(path: &Path) -> String {
    path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default()
}

pub(crate) fn stem(path: &Path) -> String {
    path.file_stem().map(|n| n.to_string_lossy().to_string()).unwrap_or_default()
}

pub(crate) fn read_json(path: &Path) -> Option<Value> {
    serde_json::from_slice(&std::fs::read(path).ok()?).ok()
}

pub fn find(path: &Path) -> Found {
    let mut found = Found { packages: Vec::new(), projects: Vec::new() };
    if path.extension().is_some_and(|e| e == "xcodeproj") {
        found.projects.push(path.to_string_lossy().to_string());
        return found;
    }
    let start = if path.is_file() || path.extension().is_some_and(|e| e == "xcworkspace") { path.parent().unwrap_or(path) } else { path };
    let mut walker = walkdir::WalkDir::new(start).max_depth(4).sort_by_file_name().into_iter();
    while let Some(entry) = walker.next() {
        let Ok(entry) = entry else { continue };
        let name = entry.file_name().to_string_lossy().to_string();
        let full = entry.path().to_string_lossy().to_string();
        if entry.file_type().is_dir() && entry.depth() > 0 {
            if name.ends_with(".xcodeproj") {
                if entry.path().join("project.pbxproj").is_file() {
                    found.projects.push(full);
                }
                walker.skip_current_dir();
            } else if name.starts_with('.') || SKIPPED.contains(&name.as_str()) || is_bundle(entry.path()) {
                walker.skip_current_dir();
            }
        } else if name == "Package.swift" {
            found.packages.push(entry.path().parent().unwrap_or(start).to_string_lossy().to_string());
        }
        if found.projects.len() + found.packages.len() > 60 {
            break;
        }
    }
    let depth = |p: &String| p.matches(['/', '\\']).count();
    found.projects.sort_by_key(depth);
    found.packages.sort_by_key(depth);
    found
}

fn sweep(dir: &Path, members: &BTreeSet<PathBuf>, out: &mut Vec<PathBuf>) -> bool {
    let Ok(entries) = std::fs::read_dir(dir) else { return false };
    let mut entries: Vec<PathBuf> = entries.flatten().map(|e| e.path()).collect();
    entries.sort();
    let mut any = false;
    for path in entries {
        if file_name(&path).starts_with('.') {
            continue;
        }
        if members.contains(&path) {
            any = true;
        } else if path.is_dir() && !is_bundle(&path) && members.range(path.clone()..).next().is_some_and(|m| m.starts_with(&path)) {
            any |= sweep(&path, members, out);
        } else {
            out.push(path);
        }
    }
    any
}

fn common_dir(files: &BTreeSet<PathBuf>) -> Option<PathBuf> {
    let mut dir = files.first()?.parent()?.to_path_buf();
    for file in files {
        while !file.starts_with(&dir) {
            dir = dir.parent()?.to_path_buf();
        }
    }
    Some(dir)
}

fn identity(url: &str) -> String {
    let last = url.trim_end_matches('/').rsplit(['/', ':', '\\']).next().unwrap_or(url);
    last.strip_suffix(".git").unwrap_or(last).to_string()
}

fn relative(from: &Path, to: &Path) -> String {
    let a: Vec<_> = from.components().collect();
    let b: Vec<_> = to.components().collect();
    let same = a.iter().zip(&b).take_while(|(x, y)| x == y).count();
    let mut parts = vec!["..".to_string(); a.len() - same];
    parts.extend(b[same..].iter().map(|c| c.as_os_str().to_string_lossy().to_string()));
    if parts.is_empty() {
        ".".into()
    } else {
        parts.join("/")
    }
}

fn swift_settings(settings: &Settings, modern: &mut bool) -> Vec<String> {
    let get = |k: &str| settings.get(k).map(|v| expand(v, settings, 0)).unwrap_or_default();
    let yes = |k: &str| get(k) == "YES";
    let six = get("SWIFT_VERSION").starts_with('6');
    let mut out = vec![format!(".swiftLanguageMode({})", if six { ".v6" } else { ".v5" }), ".define(\"XWINCODE\")".to_string()];
    if get("SWIFT_DEFAULT_ACTOR_ISOLATION") == "MainActor" {
        *modern = true;
        out.push(".defaultIsolation(MainActor.self)".into());
    }
    let mut features: Vec<&str> = Vec::new();
    if yes("SWIFT_APPROACHABLE_CONCURRENCY") {
        features.extend(["InferIsolatedConformances", "NonisolatedNonsendingByDefault"]);
        if !six {
            features.extend(["DisableOutwardActorInference", "GlobalActorIsolatedTypesUsability", "InferSendableFromCaptures"]);
        }
    }
    for (key, feature) in [("MEMBER_IMPORT_VISIBILITY", "MemberImportVisibility"), ("EXISTENTIAL_ANY", "ExistentialAny"), ("INTERNAL_IMPORTS_BY_DEFAULT", "InternalImportsByDefault")] {
        if yes(&format!("SWIFT_UPCOMING_FEATURE_{key}")) {
            features.push(feature);
        }
    }
    out.extend(features.iter().map(|f| format!(".enableUpcomingFeature({})", quote(f))));
    for flag in get("SWIFT_ACTIVE_COMPILATION_CONDITIONS").split_whitespace() {
        if flag != "DEBUG" && flag != "XWINCODE" && flag.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
            out.push(format!(".define({})", quote(flag)));
        }
    }
    out
}

fn expand_plist(value: Plist, settings: &Settings) -> Plist {
    match value {
        Plist::String(s) => Plist::String(expand(&s, settings, 0)),
        Plist::Array(list) => Plist::Array(list.into_iter().map(|v| expand_plist(v, settings)).collect()),
        Plist::Dictionary(d) => Plist::Dictionary(d.into_iter().map(|(k, v)| (k, expand_plist(v, settings))).collect()),
        other => other,
    }
}

fn info_plist(root: &Path, settings: &Settings, app: bool, notes: &mut Notes) -> Dictionary {
    let get = |k: &str| settings.get(k).map(|v| expand(v, settings, 0)).filter(|v| !v.is_empty());
    let file = get("INFOPLIST_FILE").map(|f| clean(&root.join(f))).filter(|f| f.starts_with(root));
    let mut info = file.and_then(|f| Plist::from_file(f).ok()).map(|v| expand_plist(v, settings)).and_then(Plist::into_dictionary).unwrap_or_default();
    for key in DROPPED {
        if info.remove(key).is_some() && key.contains("Storyboard") {
            notes.add("storyboard", "Main");
        }
    }
    if info.remove("UILaunchStoryboardName").is_some() {
        info.insert("UILaunchScreen".into(), Plist::Dictionary(Dictionary::new()));
    }
    let list = |v: &str| Plist::Array(v.split_whitespace().map(|s| Plist::String(s.into())).collect());
    for (key, raw) in settings {
        let Some(name) = key.strip_prefix("INFOPLIST_KEY_") else { continue };
        let value = expand(raw, settings, 0);
        match name {
            "UILaunchScreen_Generation" if value == "YES" => {
                info.insert("UILaunchScreen".into(), Plist::Dictionary(Dictionary::new()));
            }
            "UIApplicationSceneManifest_Generation" if value == "YES" => {
                let mut scene = Dictionary::new();
                scene.insert("UIApplicationSupportsMultipleScenes".into(), Plist::Boolean(true));
                info.insert("UIApplicationSceneManifest".into(), Plist::Dictionary(scene));
            }
            "UISupportedInterfaceOrientations" | "UISupportedInterfaceOrientations_iPhone" => {
                info.insert("UISupportedInterfaceOrientations".into(), list(&value));
            }
            "UISupportedInterfaceOrientations_iPad" => {
                info.insert("UISupportedInterfaceOrientations~ipad".into(), list(&value));
            }
            "UIMainStoryboardFile" => notes.add("storyboard", value),
            "UILaunchStoryboardName" => {
                info.insert("UILaunchScreen".into(), Plist::Dictionary(Dictionary::new()));
            }
            _ if name.ends_with("_Generation") || value.is_empty() => {}
            _ => {
                let value = match value.as_str() {
                    "YES" => Plist::Boolean(true),
                    "NO" => Plist::Boolean(false),
                    _ => Plist::String(value),
                };
                info.insert(name.into(), value);
            }
        }
    }
    for (key, setting) in [("CFBundleShortVersionString", "MARKETING_VERSION"), ("CFBundleVersion", "CURRENT_PROJECT_VERSION")] {
        let set = info.get(key).and_then(Plist::as_string).is_some_and(|v| !v.is_empty());
        if let (false, Some(v)) = (set, get(setting)) {
            info.insert(key.into(), Plist::String(v));
        }
        if info.get(key).and_then(Plist::as_string) == Some("") {
            info.remove(key);
        }
    }
    if app && !info.contains_key("CFBundleDisplayName") {
        if let Some(name) = info.get("CFBundleName").and_then(Plist::as_string).map(str::to_string).filter(|n| !n.is_empty()).or_else(|| get("PRODUCT_NAME")) {
            info.insert("CFBundleDisplayName".into(), Plist::String(name));
        }
    }
    info.remove("CFBundleName");
    info
}

pub(crate) type Shade = [f64; 4];

#[derive(Default)]
struct Assets {
    colors: BTreeMap<String, (Shade, Option<Shade>)>,
    images: BTreeMap<String, (String, bool)>,
}

fn component(value: Option<&Value>) -> Option<f64> {
    let text = value?.as_str()?.trim();
    if let Some(hex) = text.strip_prefix("0x").or(text.strip_prefix("0X")) {
        return Some(f64::from(u32::from_str_radix(hex, 16).ok()?) / 255.0);
    }
    let number: f64 = text.parse().ok()?;
    Some(if text.contains('.') { number } else { number / 255.0 })
}

pub(crate) fn shade(entry: &Value) -> Option<Shade> {
    let parts = entry.get("color")?.get("components")?;
    let alpha = parts.get("alpha").and_then(Value::as_str).and_then(|a| a.parse().ok()).unwrap_or(1.0);
    if let Some(white) = component(parts.get("white")) {
        return Some([white, white, white, alpha]);
    }
    Some([component(parts.get("red"))?, component(parts.get("green"))?, component(parts.get("blue"))?, alpha])
}

pub(crate) fn is_dark(entry: &Value) -> bool {
    entry.get("appearances").and_then(Value::as_array).is_some_and(|a| a.iter().any(|x| x["value"] == "dark"))
}

pub(crate) fn has_appearance(entry: &Value) -> bool {
    entry.get("appearances").and_then(Value::as_array).is_some_and(|a| !a.is_empty())
}

pub(crate) fn asset_name(catalog: &Path, set: &Path) -> String {
    let mut name = stem(set);
    let mut dir = set.parent();
    while let Some(d) = dir.filter(|d| *d != catalog) {
        if read_json(&d.join("Contents.json")).is_some_and(|c| c["properties"]["provides-namespace"] == true) {
            name = format!("{}/{name}", file_name(d));
        }
        dir = d.parent();
    }
    name
}

fn read_catalog(catalog: &Path, assets: &mut Assets, copies: &mut Vec<(String, PathBuf)>, notes: &mut Notes) {
    for entry in walkdir::WalkDir::new(catalog).max_depth(12).sort_by_file_name().into_iter().flatten().filter(|e| e.file_type().is_dir()) {
        let set = entry.path();
        let kind = extension(set);
        if !matches!(kind.as_str(), "colorset" | "imageset" | "dataset" | "symbolset") {
            continue;
        }
        let name = asset_name(catalog, set);
        let contents = read_json(&set.join("Contents.json")).unwrap_or_default();
        let all = |key: &str| contents.get(key).and_then(Value::as_array).cloned().unwrap_or_default();
        match kind.as_str() {
            "colorset" => {
                let mine: Vec<Value> = all("colors").into_iter().filter(|c| matches!(c["idiom"].as_str(), None | Some("universal" | "iphone"))).collect();
                let light = mine.iter().find(|c| !has_appearance(c)).and_then(shade);
                let dark = mine.iter().find(|c| is_dark(c)).and_then(shade);
                match light {
                    Some(light) => {
                        assets.colors.entry(name).or_insert((light, dark));
                    }
                    None if name != "AccentColor" => notes.add("color", name),
                    None => {}
                }
            }
            "imageset" => {
                let template = contents["properties"]["template-rendering-intent"] == "template";
                let flat = name.replace('/', "-");
                let mut used = false;
                let mut vector = false;
                if assets.images.contains_key(&name) {
                    continue;
                }
                for image in all("images") {
                    let Some(file) = image["filename"].as_str().filter(|f| !f.contains(['/', '\\'])) else { continue };
                    if has_appearance(&image) || !matches!(image["idiom"].as_str(), None | Some("universal" | "iphone")) {
                        continue;
                    }
                    let source = set.join(file);
                    let ext = extension(&source);
                    if !matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "heic" | "gif" | "webp") {
                        vector = true;
                        continue;
                    }
                    let scale = image["scale"].as_str().filter(|s| *s != "1x").map(|s| format!("@{s}")).unwrap_or_default();
                    if source.is_file() {
                        copies.push((format!("{SUPPORT}/Images/{flat}{scale}.{ext}"), source));
                        assets.images.insert(name.clone(), (format!("{flat}.{ext}"), template));
                        used = true;
                    }
                }
                if !used && vector {
                    notes.add("vector", name);
                }
            }
            "dataset" => notes.add("asset", format!("{name}.dataset")),
            _ => notes.add("vector", name),
        }
    }
}

fn app_icon(catalogs: &[PathBuf], wanted: &str) -> Option<PathBuf> {
    let set = catalogs.iter().flat_map(|c| walkdir::WalkDir::new(c).max_depth(8).into_iter().flatten()).map(|e| e.into_path()).find(|p| p.is_dir() && file_name(p) == format!("{wanted}.appiconset"))?;
    let contents = read_json(&set.join("Contents.json"))?;
    let images = contents["images"].as_array()?;
    let mut best: Option<(u64, PathBuf)> = None;
    for image in images.iter().filter(|i| !has_appearance(i)) {
        let Some(file) = image["filename"].as_str().filter(|f| !f.contains(['/', '\\'])) else { continue };
        let path = set.join(file);
        let Some(size) = png_width(&path) else { continue };
        if best.as_ref().is_none_or(|(b, _)| size > *b) {
            best = Some((size, path));
        }
    }
    best.map(|(_, p)| p)
}

fn png_width(path: &Path) -> Option<u64> {
    use std::io::Read;
    let mut head = [0u8; 24];
    std::fs::File::open(path).ok()?.read_exact(&mut head).ok()?;
    head.starts_with(b"\x89PNG").then(|| u64::from(u32::from_be_bytes([head[16], head[17], head[18], head[19]])))
}

const KEYWORDS: &[&str] = &["default", "in", "is", "as", "class", "struct", "enum", "case", "let", "var", "func", "import", "return", "self", "switch", "where", "while", "for", "if", "else", "do", "try", "true", "false", "nil", "init", "static", "public", "private", "internal", "extension", "protocol", "repeat", "break", "continue", "operator", "super", "throw", "guard", "defer"];

fn symbol(name: &str, suffix: &str) -> Option<String> {
    let mut out = String::new();
    for word in name.split(|c: char| !c.is_ascii_alphanumeric()).filter(|w| !w.is_empty()) {
        if out.is_empty() {
            let upper = word.chars().take_while(|c| c.is_ascii_uppercase()).count();
            let lower = if upper > 1 && upper < word.len() { upper - 1 } else { upper };
            out.push_str(&word[..lower].to_lowercase());
            out.push_str(&word[lower..]);
        } else {
            out.push_str(&word[..1].to_uppercase());
            out.push_str(&word[1..]);
        }
    }
    if let Some(short) = out.strip_suffix(suffix).filter(|s| !s.is_empty()) {
        out = short.to_string();
    }
    if out.is_empty() || out.starts_with(|c: char| c.is_ascii_digit()) {
        return None;
    }
    Some(if KEYWORDS.contains(&out.as_str()) { format!("`{out}`") } else { out })
}

const TAKEN: &[&str] = &["red", "orange", "yellow", "green", "mint", "teal", "cyan", "blue", "indigo", "purple", "pink", "brown", "white", "gray", "black", "clear", "primary", "secondary", "magenta", "darkGray", "lightGray", "label", "link", "separator", "accentColor", "tint", "tintColor", "background", "foreground"];

pub(crate) const ASSETS: &str = include_str!("../scripts/Assets.swift");

fn asset_code(assets: &Assets) -> String {
    let shade = |s: &Shade| format!("[{}]", s.iter().map(|c| format!("{c:.4}")).collect::<Vec<_>>().join(", "));
    let or = |lines: Vec<String>| if lines.is_empty() { "[:]".to_string() } else { format!("[\n{}\n    ]", lines.join("\n")) };
    let colors = or(assets.colors.iter().map(|(n, (l, d))| format!("        {}: ({}, {}),", quote(n), shade(l), shade(d.as_ref().unwrap_or(l)))).collect());
    let images = or(assets.images.iter().map(|(n, (f, t))| format!("        {}: ({}, {t}),", quote(n), quote(f))).collect());
    let mut seen = BTreeSet::new();
    let color_symbols: Vec<(String, &String)> = assets.colors.keys().filter(|n| !n.contains('/')).filter_map(|n| Some((symbol(n, "Color")?, n))).filter(|(s, _)| !TAKEN.contains(&s.as_str()) && seen.insert(s.clone())).collect();
    let mut seen = BTreeSet::new();
    let image_symbols: Vec<(String, &String)> = assets.images.keys().filter(|n| !n.contains('/')).filter_map(|n| Some((symbol(n, "Image")?, n))).filter(|(s, _)| seen.insert(s.clone())).collect();
    let each = |list: &[(String, &String)], line: &dyn Fn(&str, &str) -> String| list.iter().map(|(s, n)| line(s, &quote(n))).collect::<Vec<_>>().join("\n");
    let accent = if assets.colors.contains_key("AccentColor") { "\n    static var accentColor: Color { Color(\"AccentColor\") }" } else { "" };
    let mut out = ASSETS.replace("\r\n", "\n");
    for (key, value) in [
        ("%home%", ".main".to_string()),
        ("%accent%", accent.to_string()),
        ("%color_statics%", each(&color_symbols, &|s, n| format!("    static var {s}: Color {{ Color({n}) }}"))),
        ("%color_styles%", each(&color_symbols, &|s, n| format!("    static var {s}: Color {{ Color({n}) }}"))),
        ("%colors%", colors),
        ("%image_statics%", each(&image_symbols, &|s, n| format!("    static let {s} = XWinCodeImage(name: {n})"))),
        ("%images%", images),
        ("%ui_statics%", each(&color_symbols, &|s, n| format!("    static var {s}: UIColor {{ XWinCodeAssets.color({n}) ?? .clear }}"))),
    ] {
        out = out.replace(key, &value);
    }
    format!("#if XWINCODE\n{out}#endif\n")
}

fn unit_value(entry: &Value, plural: &mut bool) -> Option<String> {
    if let Some(v) = entry["stringUnit"]["value"].as_str() {
        return Some(v.to_string());
    }
    let variations = entry.get("variations")?;
    if let Some(p) = variations.get("plural") {
        *plural = true;
        return unit_value(p.get("other")?, plural);
    }
    unit_value(variations.get("device")?.get("other")?, plural)
}

fn string_tables(file: &Path, notes: &mut Notes) -> BTreeMap<String, String> {
    let mut out: BTreeMap<String, String> = BTreeMap::new();
    let Some(Value::Object(strings)) = read_json(file).map(|mut c| c["strings"].take()) else { return out };
    let mut plural = false;
    for (key, entry) in &strings {
        for (language, value) in entry["localizations"].as_object().into_iter().flatten() {
            let safe = language.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
            if let Some(text) = unit_value(value, &mut plural).filter(|_| safe) {
                let escaped = |s: &str| s.replace('\\', "\\\\").replace('"', "\\\"").replace('\n', "\\n");
                out.entry(language.clone()).or_default().push_str(&format!("\"{}\" = \"{}\";\n", escaped(key), escaped(&text)));
            }
        }
    }
    if plural {
        notes.add("plural", file_name(file));
    }
    out
}

struct Sorted {
    resources: Vec<PathBuf>,
    catalogs: Vec<PathBuf>,
    tables: Vec<PathBuf>,
    lproj: BTreeMap<String, BTreeSet<PathBuf>>,
}

fn sort_files(root: &Path, files: &BTreeSet<PathBuf>, notes: &mut Notes) -> Sorted {
    let mut out = Sorted { resources: Vec::new(), catalogs: Vec::new(), tables: Vec::new(), lproj: BTreeMap::new() };
    let mut names = BTreeSet::new();
    for file in files {
        let name = file_name(file);
        let ext = extension(file);
        if !file.starts_with(root) {
            notes.add("outside", name);
            continue;
        }
        if let Some(dir) = file.parent().filter(|p| extension(p) == "lproj" && matches!(ext.as_str(), "strings" | "stringsdict")) {
            let language = stem(dir);
            if language != "Base" {
                out.lproj.entry(language).or_default().insert(dir.to_path_buf());
            }
            continue;
        }
        match ext.as_str() {
            "swift" | "h" | "hpp" | "pch" | "modulemap" | "entitlements" | "xcconfig" | "md" | "storekit" | "xctestplan" | "docc" | "playground" => {}
            "plist" if name.ends_with("Info.plist") => {}
            "xcassets" => out.catalogs.push(file.clone()),
            "xcstrings" => out.tables.push(file.clone()),
            "m" | "mm" | "c" | "cc" | "cpp" | "s" => notes.add("objc", name),
            "storyboard" | "xib" => {
                if stem(file) != "LaunchScreen" {
                    notes.add("storyboard", name);
                }
            }
            "xcdatamodeld" | "xcdatamodel" | "xcmappingmodel" => notes.add("coredata", name),
            "metal" | "mlmodel" | "mlpackage" | "intentdefinition" | "rcproject" | "icon" => notes.add("asset", name),
            _ if !file.exists() => {}
            _ if names.insert(name.clone()) => out.resources.push(file.clone()),
            _ => notes.add("duplicate", name),
        }
    }
    out
}

fn build(project_path: &Path, wanted: Option<&str>) -> Result<Plan, String> {
    let unreadable = || t!("xc.unreadable", path = file_name(project_path));
    let project = Project::load(project_path).ok_or_else(unreadable)?;
    let root = project.root.clone();
    if !root.is_dir() {
        return Err(unreadable());
    }
    let apps: Vec<String> = project.targets().into_iter().filter(|t| project.product_type(t) == APP && project.is_ios(t)).collect();
    if apps.is_empty() {
        return Err(t!("xc.noApp", path = file_name(project_path)));
    }
    let app = apps.iter().find(|t| Some(project.name(t).as_str()) == wanted).unwrap_or(&apps[0]).clone();
    let mut notes = Notes::default();
    let settings = project.settings(&app);
    let get = |k: &str| settings.get(k).map(|v| expand(v, &settings, 0)).filter(|v| !v.is_empty());

    let mut queue = vec![app.clone()];
    let mut order: Vec<String> = Vec::new();
    let mut extensions: Vec<String> = Vec::new();
    while let Some(target) = queue.pop() {
        if order.contains(&target) || order.len() > 200 {
            continue;
        }
        order.push(target.clone());
        for dep in project.dependencies(&target) {
            let kind = project.product_type(&dep);
            if kind.starts_with("framework") || kind.starts_with("library.static") || kind.starts_with("library.dynamic") {
                queue.push(dep);
            } else if kind.contains("extension") && target == app {
                if !extensions.contains(&dep) {
                    extensions.push(dep);
                }
            } else {
                notes.add("target", project.name(&dep));
            }
        }
    }

    let packages = project.packages();
    let mut modern = false;
    let mut units: Vec<Unit> = Vec::new();
    let mut taken: BTreeSet<PathBuf> = BTreeSet::new();
    let mut used: Vec<Requirement> = Vec::new();
    let mut everything: BTreeSet<PathBuf> = BTreeSet::new();
    let mut names: BTreeSet<String> = BTreeSet::new();
    let mut shared: Vec<(String, String)> = Vec::new();
    let mut swift_files = 0;
    let mut made: Vec<Extension> = Vec::new();
    let mut files: Vec<(String, Vec<u8>)> = Vec::new();
    let mut app_dir = root.clone();
    let mut modules: BTreeMap<String, String> = BTreeMap::new();
    for target in order.iter().chain(&extensions) {
        let own = project.settings(target);
        let module = module_name(&own.get("PRODUCT_MODULE_NAME").or(own.get("PRODUCT_NAME")).map(|v| expand(v, &own, 0)).filter(|v| !v.is_empty()).unwrap_or_else(|| project.name(target)));
        modules.insert(target.clone(), module);
    }

    order.sort_by_key(|t| *t != app);
    let all: Vec<String> = order.iter().chain(&extensions).cloned().collect();
    for target in &all {
        let label = project.name(target);
        let is_extension = extensions.contains(target);
        let own = project.settings(target);
        let members = project.members(target).files;
        let swift: BTreeSet<PathBuf> = members.iter().filter(|f| extension(f) == "swift" && f.is_file()).filter(|f| f.starts_with(&root)).cloned().collect();
        for f in members.iter().filter(|f| extension(f) == "swift" && !f.starts_with(&root)) {
            notes.add("outside", file_name(f));
        }
        if swift.is_empty() {
            if *target == app {
                return Err(t!("xc.noSwift", target = label));
            }
            notes.add("target", label);
            continue;
        }
        let both: BTreeSet<PathBuf> = swift.intersection(&taken).cloned().collect();
        if !names.insert(modules[target].clone()) || (!both.is_empty() && !is_extension) {
            notes.add("target", label);
            continue;
        }
        if own.get("SWIFT_OBJC_BRIDGING_HEADER").is_some_and(|h| !h.is_empty()) {
            notes.add("objc", format!("{label}: bridging header"));
        }
        if project.has_scripts(target) {
            notes.add("script", label.clone());
        }
        taken.extend(swift.iter().cloned());
        swift_files += swift.len() - both.len();
        let mut swift: BTreeSet<PathBuf> = swift.difference(&both).cloned().collect();
        let mut borrowed = both;
        let mut dir = common_dir(&swift).unwrap_or_else(|| root.clone());
        let home = if swift.is_empty() || dir == root {
            if is_extension {
                borrowed.append(&mut swift);
                dir = root.join(SUPPORT).join("Shared").join(&modules[target]);
            }
            dir.clone()
        } else {
            dir.join("XWinCodeShared")
        };
        if *target == app {
            app_dir = dir.clone();
        }
        let mut leftover = Vec::new();
        sweep(&dir, &swift, &mut leftover);
        leftover.retain(|p| *p != home);
        let mut sources = Vec::new();
        if dir == root {
            let first = |p: &Path| p.strip_prefix(&root).ok().and_then(|r| r.components().next()).map(|c| c.as_os_str().to_string_lossy().to_string());
            sources = swift.iter().filter_map(|f| first(f)).collect::<BTreeSet<String>>().into_iter().collect();
            leftover.retain(|p| !matches!(file_name(p).as_str(), "xtool" | SUPPORT));
            leftover.extend([root.join("xtool"), root.join(SUPPORT)]);
        }
        if !swift.is_empty() || !borrowed.is_empty() {
            let mut seen = BTreeSet::new();
            for file in &borrowed {
                let (Ok(from), Ok(to)) = (file.strip_prefix(&root).map(slash), home.strip_prefix(&root).map(slash)) else { continue };
                let name = if seen.insert(file_name(file)) { file_name(file) } else { from.replace('/', "-") };
                shared.push((from, format!("{to}/{name}")));
            }
        }
        if !borrowed.is_empty() {
            for unit in units.iter_mut().filter(|u| home.starts_with(&u.dir)) {
                if let Ok(rel) = home.strip_prefix(&unit.dir).map(slash) {
                    if !unit.exclude.iter().any(|e| rel == *e || rel.starts_with(&format!("{e}/"))) {
                        unit.exclude.push(rel);
                    }
                }
            }
        }
        let exclude: Vec<String> = if dir.starts_with(root.join(SUPPORT)) { Vec::new() } else { leftover.iter().filter_map(|p| p.strip_prefix(&dir).ok()).map(slash).collect() };

        let mut dependencies: Vec<String> = project.dependencies(target).iter().filter(|d| order.contains(d)).filter_map(|d| modules.get(d)).map(|m| quote(m)).collect();
        for (product, requirement) in project.products(target) {
            let Some(requirement) = requirement.or_else(|| maker(&packages, &product)) else {
                notes.add("package", product);
                continue;
            };
            let id = match &requirement {
                Requirement::Local(p) => file_name(p),
                Requirement::Remote { url, .. } => identity(url),
            };
            dependencies.push(format!(".product(name: {}, package: {})", quote(&product), quote(&id)));
            let known = used.iter().any(|r| match r {
                Requirement::Local(p) => file_name(p).eq_ignore_ascii_case(&id),
                Requirement::Remote { url, .. } => identity(url).eq_ignore_ascii_case(&id),
            });
            if !known {
                used.push(requirement);
            }
        }
        if is_extension {
            let module = modules[target].clone();
            let sorted = sort_files(&root, &members, &mut notes);
            let info = info_plist(&root, &own, false, &mut notes);
            let path = format!("{SUPPORT}/{module}-Info.plist");
            files.push((path.clone(), plist_bytes(info)?));
            let id = own.get("PRODUCT_BUNDLE_IDENTIFIER").map(|v| expand(v, &own, 0)).unwrap_or_default();
            made.push(Extension { module, bundle_id: id, info: path, resources: sorted.resources.iter().filter_map(|p| p.strip_prefix(&root).ok()).map(slash).collect() });
        } else {
            everything.extend(members);
        }
        units.push(Unit { module: modules[target].clone(), dir, exclude, sources, dependencies, settings: swift_settings(&own, &mut modern) });
    }
    if root.join("Podfile").is_file() {
        notes.add("pods", "Podfile");
    }

    let sorted = sort_files(&root, &everything, &mut notes);
    let mut assets = Assets::default();
    let mut copies: Vec<(String, PathBuf)> = Vec::new();
    for catalog in &sorted.catalogs {
        read_catalog(catalog, &mut assets, &mut copies, &mut notes);
    }
    let mut resources: BTreeSet<String> = sorted.resources.iter().filter_map(|p| p.strip_prefix(&root).ok()).map(slash).collect();
    resources.extend(copies.iter().map(|(to, _)| to.clone()));

    let mut tables: BTreeMap<String, Vec<(String, String)>> = BTreeMap::new();
    for file in &sorted.tables {
        for (language, text) in string_tables(file, &mut notes) {
            tables.entry(language).or_default().push((format!("{}.strings", stem(file)), text));
        }
    }
    let languages: BTreeSet<String> = tables.keys().chain(sorted.lproj.keys()).cloned().collect();
    for language in &languages {
        let dirs = sorted.lproj.get(language).cloned().unwrap_or_default();
        let made = tables.remove(language).unwrap_or_default();
        if made.is_empty() && dirs.len() == 1 {
            resources.extend(dirs.iter().filter_map(|d| d.strip_prefix(&root).ok()).map(slash));
            continue;
        }
        let home = format!("{SUPPORT}/Localization/{language}.lproj");
        for dir in &dirs {
            for file in std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| matches!(extension(p).as_str(), "strings" | "stringsdict")) {
                copies.push((format!("{home}/{}", file_name(&file)), file));
            }
        }
        files.extend(made.into_iter().map(|(name, text)| (format!("{home}/{name}"), text.into_bytes())));
        resources.insert(home);
    }

    let module = modules[&app].clone();
    if !(assets.colors.is_empty() && assets.images.is_empty()) {
        let home = app_dir.strip_prefix(&root).map(slash).unwrap_or_default();
        let home = if home.is_empty() { units[0].sources.iter().find(|s| root.join(s).is_dir()).cloned().unwrap_or_default() } else { home };
        let name = if home.is_empty() { "XWinCodeAssets.swift".to_string() } else { format!("{home}/XWinCodeAssets.swift") };
        if home.is_empty() {
            units[0].sources.push(name.clone());
        }
        units[0].exclude.retain(|e| !e.ends_with("XWinCodeAssets.swift"));
        files.push((name, asset_code(&assets).into_bytes()));
    }

    let bundle_id = get("PRODUCT_BUNDLE_IDENTIFIER").unwrap_or_else(|| format!("com.example.{}", module.replace('_', "-")));
    let wanted_ios = get("IPHONEOS_DEPLOYMENT_TARGET").filter(|v| v.split('.').count() <= 3 && v.split('.').all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()))).unwrap_or_else(|| "17.0".into());
    let major: u32 = wanted_ios.split('.').next().and_then(|m| m.parse().ok()).unwrap_or(17);
    let min_ios = if major < 16 && !made.is_empty() {
        notes.add("minimum", format!("iOS {wanted_ios} → 16.0"));
        "16.0".to_string()
    } else if major < 13 {
        "13.0".to_string()
    } else {
        wanted_ios
    };

    let info = info_plist(&root, &settings, true, &mut notes);
    files.push((format!("{SUPPORT}/Info.plist"), plist_bytes(info)?));
    let mut icon = None;
    if let Some(source) = app_icon(&sorted.catalogs, &get("ASSETCATALOG_COMPILER_APPICON_NAME").unwrap_or_else(|| "AppIcon".into())) {
        icon = Some(format!("{SUPPORT}/AppIcon.png"));
        copies.push((format!("{SUPPORT}/AppIcon.png"), source));
    }
    let entitlements = get("CODE_SIGN_ENTITLEMENTS").map(|e| clean(&root.join(e))).filter(|p| p.is_file()).and_then(|p| p.strip_prefix(&root).ok().map(slash));
    let entitlements = entitlements.filter(|rel| {
        let plain = std::fs::read_to_string(root.join(rel)).is_ok_and(|t| !t.contains("$("));
        if !plain {
            notes.add("entitlements", rel.clone());
        }
        plain
    });

    let marker = serde_json::json!({ "project": relative(&root, project_path), "target": project.name(&app), "shared": shared });
    for (from, to) in &shared {
        files.push((to.clone(), shared_copy(&root, from)?));
    }
    files.push((MARKER.into(), format!("{marker:#}\n").into_bytes()));
    files.push(("Package.swift".into(), manifest(&module, &min_ios, modern, &units, &used, &made, &root).into_bytes()));
    files.push(("xtool.yml".into(), yml(&bundle_id, &module, icon.as_deref(), entitlements.as_deref(), &resources, &made).into_bytes()));

    let summary = XcodeSummary {
        project: file_name(project_path),
        root: root.to_string_lossy().to_string(),
        targets: apps.iter().map(|t| project.name(t)).collect(),
        target: project.name(&app),
        bundle_id,
        min_ios,
        swift_files,
        images: assets.images.len(),
        colors: assets.colors.len(),
        languages: languages.into_iter().collect(),
        packages: used
            .iter()
            .map(|r| match r {
                Requirement::Local(p) => file_name(p),
                Requirement::Remote { url, .. } => identity(url),
            })
            .collect(),
        modules: units.iter().skip(1).filter(|u| !made.iter().any(|e| e.module == u.module)).map(|u| u.module.clone()).collect(),
        extensions: made.iter().map(|e| e.module.clone()).collect(),
        notes: notes.list(),
        imported: root.join(MARKER).is_file(),
    };
    Ok(Plan { summary, root, files, copies })
}

fn plist_bytes(info: Dictionary) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    Plist::Dictionary(info).to_writer_xml(&mut out).map_err(|e| e.to_string())?;
    out.push(b'\n');
    Ok(out)
}

fn maker(packages: &[Requirement], product: &str) -> Option<Requirement> {
    let local: Vec<(&Requirement, String)> = packages
        .iter()
        .filter_map(|r| match r {
            Requirement::Local(p) => Some((r, std::fs::read_to_string(p.join("Package.swift")).ok()?)),
            Requirement::Remote { .. } => None,
        })
        .collect();
    let declares = local.iter().find(|(_, m)| crate::widget::libraries(m).iter().any(|l| l == product));
    declares.or_else(|| local.iter().find(|(_, m)| m.contains(&quote(product)))).map(|(r, _)| (*r).clone())
}

fn manifest(module: &str, min_ios: &str, modern: bool, units: &[Unit], packages: &[Requirement], extensions: &[Extension], root: &Path) -> String {
    let block = |key: &str, items: &[String], pad: &str| {
        if items.is_empty() {
            String::new()
        } else {
            format!("{pad}{key}: [\n{}{pad}],\n", items.iter().map(|i| format!("{pad}    {i},\n")).collect::<String>())
        }
    };
    let quoted = |items: &[String]| items.iter().map(|i| quote(i)).collect::<Vec<_>>();
    let products: Vec<String> = std::iter::once(module).chain(extensions.iter().map(|e| e.module.as_str())).map(|m| format!(".library(name: {0}, targets: [{0}])", quote(m))).collect();
    let dependencies: Vec<String> = packages
        .iter()
        .map(|p| match p {
            Requirement::Local(path) => format!(".package(path: {})", quote(&relative(root, path))),
            Requirement::Remote { url, rule } => format!(".package(url: {}, {rule})", quote(url)),
        })
        .collect();
    let targets: String = units
        .iter()
        .map(|u| {
            let mut fields = format!("            name: {},\n", quote(&u.module));
            fields += &block("dependencies", &u.dependencies, "            ");
            fields += &format!("            path: {},\n", quote(&relative(root, &u.dir)));
            fields += &block("exclude", &quoted(&u.exclude), "            ");
            fields += &block("sources", &quoted(&u.sources), "            ");
            fields += &block("swiftSettings", &u.settings, "            ");
            let fields = fields.trim_end().trim_end_matches(',');
            format!("        .target(\n{fields}\n        ),\n")
        })
        .collect();
    format!(
        "// swift-tools-version: {}\nimport PackageDescription\n\nlet package = Package(\n    name: {},\n    platforms: [\n        .iOS({}),\n    ],\n{}{}    targets: [\n{targets}    ]\n)\n",
        if modern { "6.2" } else { "6.0" },
        quote(module),
        quote(min_ios),
        block("products", &products, "    "),
        block("dependencies", &dependencies, "    "),
    )
}

fn yml(bundle_id: &str, module: &str, icon: Option<&str>, entitlements: Option<&str>, resources: &BTreeSet<String>, extensions: &[Extension]) -> String {
    let text = |s: &str| {
        let plain = !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || "./_-".contains(c)) && s.starts_with(|c: char| c.is_ascii_alphabetic());
        if plain {
            s.to_string()
        } else {
            serde_json::to_string(s).unwrap_or_default()
        }
    };
    let mut out = format!("version: 1\nbundleID: {}\nproduct: {}\ninfoPath: {SUPPORT}/Info.plist\n", text(bundle_id), text(module));
    if let Some(icon) = icon {
        out += &format!("iconPath: {icon}\n");
    }
    if let Some(path) = entitlements {
        out += &format!("entitlementsPath: {}\n", text(path));
    }
    if !resources.is_empty() {
        out += "resources:\n";
        out.extend(resources.iter().map(|r| format!("  - {}\n", text(r))));
    }
    if !extensions.is_empty() {
        out += "extensions:\n";
    }
    for e in extensions {
        out += &format!("  - product: {}\n    infoPath: {}\n", text(&e.module), text(&e.info));
        if !e.bundle_id.is_empty() {
            out += &format!("    bundleID: {}\n", text(&e.bundle_id));
        }
        if !e.resources.is_empty() {
            out += "    resources:\n";
            out.extend(e.resources.iter().map(|r| format!("      - {}\n", text(r))));
        }
    }
    out
}

fn shared_copy(root: &Path, from: &str) -> Result<Vec<u8>, String> {
    let source = crate::projcfg::in_project(root, from)?;
    let text = std::fs::read_to_string(&source).map_err(|e| t!("err.fileUnreadable", path = source.display(), error = e))?;
    Ok(format!("#if XWINCODE\n#sourceLocation(file: {}, line: 1)\n{}\n#sourceLocation()\n#endif\n", quote(from), text.trim_start_matches('\u{feff}')).into_bytes())
}

pub fn refresh_shared(root: &Path) {
    let Some(marker) = read_json(&root.join(MARKER)) else { return };
    for pair in marker["shared"].as_array().into_iter().flatten() {
        let (Some(from), Some(to)) = (pair[0].as_str(), pair[1].as_str()) else { continue };
        let Ok(target) = crate::projcfg::in_project(root, to) else { continue };
        if !to.contains("XWinCode") || extension(&target) != "swift" {
            continue;
        }
        if let Ok(fresh) = shared_copy(root, from) {
            if std::fs::read(&target).ok().as_deref() != Some(fresh.as_slice()) {
                let _ = std::fs::write(&target, fresh);
            }
        }
    }
}

fn keep_out_of_git(root: &Path) {
    let info = root.join(".git").join("info");
    if !info.is_dir() {
        return;
    }
    let path = info.join("exclude");
    let mut text = std::fs::read_to_string(&path).unwrap_or_default();
    for line in ["/.build", "/xtool"] {
        if !text.lines().any(|l| l.trim() == line) {
            if !text.is_empty() && !text.ends_with('\n') {
                text.push('\n');
            }
            text.push_str(line);
            text.push('\n');
        }
    }
    let _ = std::fs::write(path, text);
}

fn pinned(project_path: &Path) -> Option<String> {
    let mut spots = vec![project_path.join("project.xcworkspace")];
    let around = project_path.parent().and_then(|p| std::fs::read_dir(p).ok());
    spots.extend(around.into_iter().flatten().flatten().map(|e| e.path()).filter(|p| extension(p) == "xcworkspace"));
    spots
        .iter()
        .filter_map(|p| std::fs::read_to_string(p.join("xcshareddata/swiftpm/Package.resolved")).ok())
        .map(|text| (crate::packages::resolved_pins(&text).len(), text))
        .filter(|(count, _)| *count > 0)
        .max_by_key(|(count, _)| *count)
        .map(|(_, text)| text)
}

fn import(project_path: &Path, target: Option<&str>) -> Result<PathBuf, String> {
    let ours = |root: &Path| root.join(MARKER).is_file();
    let plan = build(project_path, target)?;
    for name in ["Package.swift", "xtool.yml"] {
        if plan.root.join(name).exists() && !ours(&plan.root) {
            return Err(t!("xc.exists", name = name));
        }
    }
    if ours(&plan.root) {
        for part in ["Images", "Localization", "Shared"] {
            let old = crate::projcfg::in_project(&plan.root, &format!("{SUPPORT}/{part}"))?;
            if old.is_dir() {
                std::fs::remove_dir_all(old).map_err(|e| e.to_string())?;
            }
        }
    }
    let place = |rel: &str| -> Result<PathBuf, String> {
        let path = crate::projcfg::in_project(&plan.root, rel)?;
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        Ok(path)
    };
    for (rel, source) in &plan.copies {
        let real = std::fs::canonicalize(source).map_err(|e| e.to_string())?;
        if real.starts_with(std::fs::canonicalize(&plan.root).map_err(|e| e.to_string())?) {
            std::fs::copy(source, place(rel)?).map_err(|e| e.to_string())?;
        }
    }
    for (rel, bytes) in &plan.files {
        std::fs::write(place(rel)?, bytes).map_err(|e| e.to_string())?;
    }
    if !plan.root.join("Package.resolved").exists() {
        if let Some(text) = pinned(project_path) {
            std::fs::write(place("Package.resolved")?, text).map_err(|e| e.to_string())?;
        }
    }
    keep_out_of_git(&plan.root);
    Ok(plan.root)
}

#[tauri::command(async)]
pub fn find_projects(path: String) -> Found {
    find(Path::new(&path))
}

#[tauri::command(async)]
pub fn xcode_inspect(path: String, target: Option<String>) -> Result<XcodeSummary, String> {
    build(Path::new(&path), target.as_deref()).map(|p| p.summary)
}

#[tauri::command(async)]
pub fn xcode_import(app: AppHandle, path: String, target: Option<String>) -> Result<ProjectInfo, String> {
    let root = import(Path::new(&path), target.as_deref())?;
    project::open_project(app, root.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(root: &Path, rel: &str, text: &str) {
        let path = root.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    fn sample(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("xwincode-xc-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        write(&root, "Shop.xcodeproj/project.pbxproj", include_str!("../../tests/xcode/project.pbxproj"));
        write(&root, "Shop/ShopApp.swift", "import SwiftUI\n@main struct ShopApp: App { var body: some Scene { WindowGroup { Text(\"hi\") } } }\n");
        write(&root, "Shop/Views/Home.swift", "import SwiftUI\n");
        write(&root, "Shop/Skip.swift", "import SwiftUI\n");
        write(&root, "Shop/data.json", "{}");
        write(&root, "Shop/Info.plist", "<?xml version=\"1.0\"?><plist version=\"1.0\"><dict><key>CFBundleIdentifier</key><string>x</string><key>Api</key><string>$(API_HOST)/v1</string></dict></plist>");
        write(&root, "Shop/Localizable.xcstrings", r#"{"sourceLanguage":"en","strings":{"Hello \"you\"":{"localizations":{"fr":{"stringUnit":{"state":"translated","value":"Salut"}}}}}}"#);
        write(&root, "Shop/Assets.xcassets/Brand Color.colorset/Contents.json", r#"{"colors":[{"idiom":"universal","color":{"components":{"red":"0xFF","green":"0.500","blue":"0","alpha":"1.000"}}}]}"#);
        write(&root, "Shop/Assets.xcassets/photo.imageset/Contents.json", r#"{"images":[{"idiom":"universal","scale":"2x","filename":"p.png"}]}"#);
        write(&root, "Shop/Assets.xcassets/photo.imageset/p.png", "x");
        write(&root, "ShopWidget/Widget.swift", "import WidgetKit\n");
        write(&root, "ShopWidget/Info.plist", "<?xml version=\"1.0\"?><plist version=\"1.0\"><dict><key>NSExtension</key><dict><key>NSExtensionPointIdentifier</key><string>com.apple.widgetkit-extension</string></dict></dict></plist>");
        root
    }

    #[test]
    fn converts_a_project() {
        let root = sample("ok");
        let found = find(&root);
        assert_eq!((found.projects.len(), found.packages.len()), (1, 0));
        let project = PathBuf::from(&found.projects[0]);
        let plan = build(&project, None).unwrap();
        let s = &plan.summary;
        assert_eq!((s.target.as_str(), s.bundle_id.as_str(), s.min_ios.as_str()), ("Shop", "com.demo.Shop", "18.0"));
        assert_eq!((s.swift_files, s.images, s.colors), (3, 1, 1));
        assert_eq!(s.packages, ["swift-collections"]);
        assert_eq!(s.extensions, ["ShopWidget"]);
        assert_eq!(s.languages, ["fr"]);
        import(&project, None).unwrap();
        let manifest = std::fs::read_to_string(root.join("Package.swift")).unwrap();
        for piece in ["swift-tools-version: 6.2", ".iOS(\"18.0\")", "path: \"Shop\"", "\"Skip.swift\"", "\"Assets.xcassets\"", ".product(name: \"Collections\", package: \"swift-collections\")", "from: \"1.1.0\"", ".defaultIsolation(MainActor.self)", "path: \"ShopWidget\""] {
            assert!(manifest.contains(piece), "missing {piece} in\n{manifest}");
        }
        let yml = std::fs::read_to_string(root.join("xtool.yml")).unwrap();
        for piece in ["bundleID: com.demo.Shop\n", "- Shop/data.json", "- \"XWinCode/Images/photo@2x.png\"", "- XWinCode/Localization/fr.lproj", "product: ShopWidget", "bundleID: com.demo.Shop.Widget"] {
            assert!(yml.contains(piece), "missing {piece} in\n{yml}");
        }
        let info = Plist::from_file(root.join("XWinCode/Info.plist")).unwrap().into_dictionary().unwrap();
        assert_eq!(info.get("Api").and_then(Plist::as_string), Some("api.demo.com/v1"));
        assert_eq!(info.get("NSCameraUsageDescription").and_then(Plist::as_string), Some("Scan"));
        assert!(!info.contains_key("CFBundleIdentifier"));
        let code = std::fs::read_to_string(root.join("Shop/XWinCodeAssets.swift")).unwrap();
        assert!(code.contains("static var brand: Color") && code.contains("[1.0000, 0.5000, 0.0000, 1.0000]"));
        assert_eq!(std::fs::read_to_string(root.join("XWinCode/Localization/fr.lproj/Localizable.strings")).unwrap(), "\"Hello \\\"you\\\"\" = \"Salut\";\n");
        assert!(!root.join("Package.resolved").exists());
        let pins = |n: usize| {
            let list: Vec<_> = (0..n).map(|i| serde_json::json!({ "identity": format!("kit{i}"), "kind": "remoteSourceControl", "location": format!("https://example.com/kit{i}"), "state": { "revision": "abc", "version": "1.0.0" } })).collect();
            serde_json::json!({ "pins": list, "version": 2 }).to_string()
        };
        write(&root, "Shop.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved", &pins(1));
        write(&root, "Shop.xcworkspace/xcshareddata/swiftpm/Package.resolved", &pins(2));
        import(&project, Some("Shop")).unwrap();
        assert_eq!(std::fs::read_to_string(root.join("Package.resolved")).unwrap(), pins(2));
        write(&root, "Package.resolved", &pins(3));
        import(&project, Some("Shop")).unwrap();
        assert_eq!(std::fs::read_to_string(root.join("Package.resolved")).unwrap(), pins(3));
        assert!(build(&project, None).unwrap().summary.imported);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn never_replaces_a_package() {
        let root = sample("keep");
        write(&root, "Package.swift", "mine");
        assert!(import(&root.join("Shop.xcodeproj"), None).is_err());
        assert_eq!(std::fs::read_to_string(root.join("Package.swift")).unwrap(), "mine");
        assert!(!root.join("XWinCode").exists());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_product_comes_from_the_package_that_declares_it() {
        let root = std::env::temp_dir().join(format!("xwc-maker-{}", std::process::id()));
        write(&root, "Client/Package.swift", "let package = Package(name: \"Client\", products: [.library(name: \"Client\", targets: [\"Client\"])], dependencies: [.package(name: \"Models\", path: \"../Models\")])\n");
        write(&root, "Models/Package.swift", "let package = Package(name: \"Models\", products: [.library(name: \"Models\", targets: [\"Models\"])])\n");
        let packages = [Requirement::Local(root.join("Client")), Requirement::Local(root.join("Models"))];
        let from = |product: &str| maker(&packages, product).and_then(|r| match r {
            Requirement::Local(p) => Some(file_name(&p)),
            Requirement::Remote { .. } => None,
        });
        assert_eq!(from("Models").as_deref(), Some("Models"));
        assert_eq!(from("Client").as_deref(), Some("Client"));
        assert_eq!(from("Other"), None);
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    #[ignore]
    fn real_projects() {
        for path in std::env::var("XC_PATHS").unwrap_or_default().split(';').filter(|p| !p.is_empty()) {
            let found = find(Path::new(path));
            println!("== {path} {} projects, {} packages", found.projects.len(), found.packages.len());
            for project in found.projects.iter().take(4) {
                match import(Path::new(project), None).and_then(|_| build(Path::new(project), None)) {
                    Ok(plan) => println!("{}", serde_json::to_string(&plan.summary).unwrap()),
                    Err(e) => println!("{project}: {e}"),
                }
            }
        }
    }

    #[test]
    fn names_symbols() {
        assert_eq!(symbol("AccentColor", "Color").as_deref(), Some("accent"));
        assert_eq!(symbol("brand-blue", "Color").as_deref(), Some("brandBlue"));
        assert_eq!(symbol("URLIcon", "Image").as_deref(), Some("urlIcon"));
        assert_eq!(symbol("default", "Image").as_deref(), Some("`default`"));
        assert_eq!(symbol("3d", "Image"), None);
    }

    #[test]
    fn relative_paths() {
        assert_eq!(relative(Path::new("/a/b"), Path::new("/a/c/d")), "../c/d");
        assert_eq!(relative(Path::new("/a"), Path::new("/a")), ".");
        assert_eq!(identity("git@github.com:x/Kit.git"), "Kit");
    }
}
