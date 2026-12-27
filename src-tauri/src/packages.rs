use std::collections::HashMap;
use std::path::Path;

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

const MANIFEST: &str = "Package.swift";
const RESOLVED: &str = "Package.resolved";
const MAX_MANIFEST: u64 = 512 * 1024;

#[derive(Serialize, Debug, PartialEq, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PackageDep {
    pub identity: String,
    pub name: String,
    pub location: String,
    pub local: bool,
    pub direct: bool,
    pub requirement: String,
    pub version: Option<String>,
    pub branch: Option<String>,
    pub revision: Option<String>,
}

#[derive(Serialize, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PackageInfo {
    pub manifest: bool,
    pub resolved: bool,
    pub dependencies: Vec<PackageDep>,
    pub targets: Vec<String>,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AddPackage {
    pub url: String,
    pub rule: String,
    pub value: String,
    pub product: String,
    pub target: String,
}

fn code_mask(src: &str) -> Vec<bool> {
    let b = src.as_bytes();
    let mut mask = vec![true; b.len()];
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'/' && b.get(i + 1) == Some(&b'/') {
            while i < b.len() && b[i] != b'\n' {
                mask[i] = false;
                i += 1;
            }
        } else if b[i] == b'/' && b.get(i + 1) == Some(&b'*') {
            let mut depth = 0;
            while i < b.len() {
                if b[i] == b'/' && b.get(i + 1) == Some(&b'*') {
                    depth += 1;
                    mask[i] = false;
                    mask[i + 1] = false;
                    i += 2;
                } else if b[i] == b'*' && b.get(i + 1) == Some(&b'/') {
                    depth -= 1;
                    mask[i] = false;
                    mask[i + 1] = false;
                    i += 2;
                    if depth == 0 {
                        break;
                    }
                } else {
                    mask[i] = false;
                    i += 1;
                }
            }
        } else if b[i] == b'"' {
            let triple = b[i..].starts_with(b"\"\"\"");
            let close: &[u8] = if triple { b"\"\"\"" } else { b"\"" };
            let open_end = (i + close.len()).min(b.len());
            for m in &mut mask[i..open_end] {
                *m = false;
            }
            i = open_end;
            while i < b.len() {
                if b[i] == b'\\' {
                    let stop = (i + 2).min(b.len());
                    for m in &mut mask[i..stop] {
                        *m = false;
                    }
                    i = stop;
                    continue;
                }
                if b[i..].starts_with(close) {
                    for m in &mut mask[i..i + close.len()] {
                        *m = false;
                    }
                    i += close.len();
                    break;
                }
                if !triple && b[i] == b'\n' {
                    break;
                }
                mask[i] = false;
                i += 1;
            }
        } else {
            i += 1;
        }
    }
    mask
}

pub(crate) struct Source<'a> {
    pub(crate) text: &'a str,
    mask: Vec<bool>,
}

impl<'a> Source<'a> {
    pub(crate) fn new(text: &'a str) -> Self {
        Self { text, mask: code_mask(text) }
    }

    fn code(&self, i: usize) -> bool {
        self.mask.get(i).copied().unwrap_or(false)
    }

    pub(crate) fn closing(&self, open: usize) -> Option<usize> {
        let b = self.text.as_bytes();
        let mut depth = 0i32;
        for (i, &c) in b.iter().enumerate().skip(open) {
            if !self.code(i) {
                continue;
            }
            match c {
                b'(' | b'[' | b'{' => depth += 1,
                b')' | b']' | b'}' => {
                    depth -= 1;
                    if depth == 0 {
                        return Some(i);
                    }
                }
                _ => {}
            }
        }
        None
    }

    pub(crate) fn calls(&self, name: &str, from: usize, to: usize) -> Vec<(usize, usize, usize)> {
        let needle = format!("{name}(");
        let mut out = Vec::new();
        let mut at = from;
        while let Some(pos) = self.text[at..to].find(&needle) {
            let start = at + pos;
            at = start + needle.len();
            if !self.code(start) {
                continue;
            }
            let before = self.text[..start].chars().next_back();
            if !name.starts_with('.') && before.is_some_and(|c| c.is_alphanumeric() || c == '_' || c == '.') {
                continue;
            }
            let open = start + needle.len() - 1;
            if let Some(close) = self.closing(open) {
                if close < to {
                    out.push((start, open, close));
                }
            }
        }
        out
    }

    pub(crate) fn label(&self, open: usize, close: usize, label: &str) -> Option<usize> {
        let b = self.text.as_bytes();
        let mut depth = 0i32;
        let mut i = open + 1;
        while i < close {
            if self.code(i) {
                match b[i] {
                    b'(' | b'[' | b'{' => depth += 1,
                    b')' | b']' | b'}' => depth -= 1,
                    _ => {
                        if depth == 0 && self.text[i..].starts_with(label) {
                            let prev = self.text[..i].chars().next_back();
                            let after = self.text[i + label.len()..].trim_start();
                            if !prev.is_some_and(|c| c.is_alphanumeric() || c == '_') && after.starts_with(':') {
                                return Some(i);
                            }
                        }
                    }
                }
            }
            i += 1;
        }
        None
    }

    fn string_after(&self, label_at: usize, label: &str) -> Option<(String, usize, usize)> {
        let rest = &self.text[label_at + label.len()..];
        let colon = rest.find(':')?;
        let after = &rest[colon + 1..];
        let quote = after.len() - after.trim_start().len();
        let start = label_at + label.len() + colon + 1 + quote;
        if self.text.as_bytes().get(start) != Some(&b'"') {
            return None;
        }
        let b = self.text.as_bytes();
        let mut i = start + 1;
        while i < b.len() && b[i] != b'"' && b[i] != b'\n' {
            i += if b[i] == b'\\' { 2 } else { 1 };
        }
        if b.get(i) != Some(&b'"') {
            return None;
        }
        Some((self.text[start + 1..i].to_string(), start, i + 1))
    }

    pub(crate) fn arg(&self, open: usize, close: usize, label: &str) -> Option<String> {
        let at = self.label(open, close, label)?;
        self.string_after(at, label).map(|(v, _, _)| v)
    }

    pub(crate) fn package_call(&self) -> Option<(usize, usize)> {
        self.calls("Package", 0, self.text.len()).first().map(|&(_, open, close)| (open, close))
    }

    pub(crate) fn indent_at(&self, pos: usize) -> String {
        let line_start = self.text[..pos].rfind('\n').map_or(0, |i| i + 1);
        self.text[line_start..].chars().take_while(|c| *c == ' ' || *c == '\t').collect()
    }
}

fn repo_name(location: &str) -> String {
    let trimmed = location.trim_end_matches(['/', '\\']);
    let last = trimmed.rsplit(['/', '\\', ':']).next().unwrap_or(trimmed);
    last.strip_suffix(".git").unwrap_or(last).to_string()
}

pub fn identity_of(location: &str) -> String {
    repo_name(location).to_lowercase()
}

fn collapse(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn requirement_of(src: &Source, open: usize, close: usize) -> String {
    let mut parts = Vec::new();
    let b = src.text.as_bytes();
    let mut depth = 0i32;
    let mut start = open + 1;
    for (i, &c) in b.iter().enumerate().take(close + 1).skip(open + 1) {
        let at_end = i == close;
        if !at_end && src.code(i) {
            match c {
                b'(' | b'[' | b'{' => depth += 1,
                b')' | b']' | b'}' => depth -= 1,
                _ => {}
            }
        }
        if at_end || (src.code(i) && depth == 0 && c == b',') {
            let piece = src.text[start..i].trim();
            let skip = ["url:", "path:", "name:", "id:"].iter().any(|l| piece.starts_with(l));
            if !piece.is_empty() && !skip {
                parts.push(collapse(piece));
            }
            start = i + 1;
        }
    }
    parts.join(", ")
}

fn manifest_deps(text: &str) -> (Vec<PackageDep>, Vec<String>) {
    let src = Source::new(text);
    let Some((open, close)) = src.package_call() else {
        return (Vec::new(), Vec::new());
    };
    let mut deps = Vec::new();
    if let Some(label) = src.label(open, close, "dependencies") {
        if let Some(bracket) = text[label..close].find('[').map(|i| label + i) {
            if let Some(end) = src.closing(bracket) {
                for (_, o, c) in src.calls(".package", bracket, end) {
                    let (location, local) = match (src.arg(o, c, "url"), src.arg(o, c, "path")) {
                        (Some(url), _) => (url, false),
                        (None, Some(path)) => (path, true),
                        _ => continue,
                    };
                    let name = src.arg(o, c, "name").unwrap_or_else(|| repo_name(&location));
                    deps.push(PackageDep {
                        identity: identity_of(&location),
                        name,
                        location,
                        local,
                        direct: true,
                        requirement: requirement_of(&src, o, c),
                        version: None,
                        branch: None,
                        revision: None,
                    });
                }
            }
        }
    }
    let mut targets = Vec::new();
    for kind in [".target", ".executableTarget", ".testTarget", ".macro"] {
        for (_, o, c) in src.calls(kind, open, close) {
            if let Some(name) = src.arg(o, c, "name") {
                targets.push((o, name));
            }
        }
    }
    targets.sort_by_key(|(o, _)| *o);
    let mut names: Vec<String> = Vec::new();
    for (_, name) in targets {
        if !names.contains(&name) {
            names.push(name);
        }
    }
    (deps, names)
}

pub fn resolved_pins(text: &str) -> Vec<PackageDep> {
    let Ok(json) = serde_json::from_str::<serde_json::Value>(text) else {
        return Vec::new();
    };
    let pins = json.get("pins").or_else(|| json.get("object").and_then(|o| o.get("pins")));
    let Some(pins) = pins.and_then(|p| p.as_array()) else {
        return Vec::new();
    };
    pins.iter()
        .filter_map(|pin| {
            let location = pin.get("location").or_else(|| pin.get("repositoryURL")).and_then(|v| v.as_str())?.to_string();
            let identity = pin.get("identity").and_then(|v| v.as_str()).map(str::to_lowercase).unwrap_or_else(|| identity_of(&location));
            let state = pin.get("state");
            let field = |k: &str| state.and_then(|s| s.get(k)).and_then(|v| v.as_str()).map(str::to_string);
            Some(PackageDep {
                name: pin.get("package").and_then(|v| v.as_str()).map(str::to_string).unwrap_or_else(|| repo_name(&location)),
                identity,
                local: pin.get("kind").and_then(|v| v.as_str()) == Some("localSourceControl"),
                location,
                direct: false,
                requirement: String::new(),
                version: field("version"),
                branch: field("branch"),
                revision: field("revision"),
            })
        })
        .collect()
}

fn merge(direct: Vec<PackageDep>, pins: Vec<PackageDep>) -> Vec<PackageDep> {
    let mut by_id: HashMap<String, PackageDep> = pins.into_iter().map(|p| (p.identity.clone(), p)).collect();
    let mut out: Vec<PackageDep> = direct
        .into_iter()
        .map(|d| match by_id.remove(&d.identity) {
            Some(pin) => PackageDep { version: pin.version, branch: pin.branch, revision: pin.revision, ..d },
            None => d,
        })
        .collect();
    let mut rest: Vec<PackageDep> = by_id.into_values().collect();
    rest.sort_by(|a, b| a.identity.cmp(&b.identity));
    out.extend(rest);
    out
}

fn read_limited(path: &Path) -> Option<String> {
    let meta = std::fs::metadata(path).ok()?;
    if meta.len() > MAX_MANIFEST {
        return None;
    }
    std::fs::read_to_string(path).ok()
}

fn info_of(root: &Path) -> PackageInfo {
    let Some(manifest) = read_limited(&root.join(MANIFEST)) else {
        return PackageInfo::default();
    };
    let (direct, targets) = manifest_deps(&manifest);
    let resolved = read_limited(&root.join(RESOLVED));
    let pins = resolved.as_deref().map(resolved_pins).unwrap_or_default();
    PackageInfo { manifest: true, resolved: resolved.is_some(), dependencies: merge(direct, pins), targets }
}

fn safe_text(text: &str) -> bool {
    !text.is_empty() && text.len() <= 400 && !text.chars().any(|c| c == '"' || c == '\\' || c.is_control())
}

fn valid_url(url: &str) -> bool {
    safe_text(url) && !url.contains(char::is_whitespace) && (url.starts_with("https://") || url.starts_with("http://") || url.starts_with("git@") || url.starts_with("ssh://"))
}

fn valid_version(v: &str) -> bool {
    !v.is_empty() && v.len() <= 64 && v.chars().next().is_some_and(|c| c.is_ascii_digit()) && v.chars().all(|c| c.is_ascii_alphanumeric() || ".+-".contains(c))
}

fn valid_ref(v: &str) -> bool {
    safe_text(v) && !v.contains(char::is_whitespace) && !v.starts_with('-') && v.len() <= 120
}

fn valid_ident(v: &str) -> bool {
    !v.is_empty() && v.len() <= 120 && v.chars().all(|c| c.is_alphanumeric() || "_-.".contains(c))
}

fn package_line(req: &AddPackage) -> Result<String, String> {
    let url = req.url.trim();
    let value = req.value.trim();
    if !valid_url(url) {
        return Err(t!("err.packageUrl"));
    }
    let tail = match req.rule.as_str() {
        "from" if valid_version(value) => format!("from: \"{value}\""),
        "minor" if valid_version(value) => format!(".upToNextMinor(from: \"{value}\")"),
        "exact" if valid_version(value) => format!("exact: \"{value}\""),
        "branch" if valid_ref(value) => format!("branch: \"{value}\""),
        "revision" if valid_ref(value) && value.chars().all(|c| c.is_ascii_hexdigit()) => format!("revision: \"{value}\""),
        _ => return Err(t!("err.packageVersion")),
    };
    Ok(format!(".package(url: \"{url}\", {tail})"))
}

pub(crate) fn insert_item(text: &str, src: &Source, bracket: usize, end: usize, item: &str, base: &str) -> String {
    let inner = &text[bracket + 1..end];
    let unit = "    ";
    if inner.trim().is_empty() {
        return format!("{}[\n{base}{unit}{item}\n{base}]{}", &text[..bracket], &text[end + 1..]);
    }
    let mut last = end;
    while last > bracket + 1 && text.as_bytes()[last - 1].is_ascii_whitespace() {
        last -= 1;
    }
    let comma = src.code(last - 1) && text.as_bytes()[last - 1] == b',';
    let sep = if comma { "" } else { "," };
    if inner.contains('\n') {
        let indent = src.indent_at(last - 1);
        format!("{}{sep}\n{indent}{item}{}", &text[..last], &text[last..])
    } else {
        format!("{}{sep} {item}{}", &text[..last], &text[last..])
    }
}

fn add_package_dependency(text: &str, line: &str, identity: &str) -> Result<String, String> {
    let src = Source::new(text);
    let (open, close) = src.package_call().ok_or_else(|| t!("err.packageManifest"))?;
    let (existing, _) = manifest_deps(text);
    if existing.iter().any(|d| d.identity == identity) {
        return Err(t!("err.packageExists"));
    }
    if let Some(label) = src.label(open, close, "dependencies") {
        let bracket = text[label..close].find('[').map(|i| label + i).ok_or_else(|| t!("err.packageManifest"))?;
        let end = src.closing(bracket).ok_or_else(|| t!("err.packageManifest"))?;
        let base = src.indent_at(label);
        return Ok(insert_item(text, &src, bracket, end, line, &base));
    }
    let targets = src.label(open, close, "targets").ok_or_else(|| t!("err.packageManifest"))?;
    let base = src.indent_at(targets);
    Ok(format!("{}dependencies: [\n{base}    {line},\n{base}],\n{base}{}", &text[..targets], &text[targets..]))
}

fn add_product(text: &str, target: &str, product: &str, package: &str) -> Result<String, String> {
    let src = Source::new(text);
    let (open, close) = src.package_call().ok_or_else(|| t!("err.packageManifest"))?;
    let item = format!(".product(name: \"{product}\", package: \"{package}\")");
    for kind in [".target", ".executableTarget", ".testTarget", ".macro"] {
        for (_, o, c) in src.calls(kind, open, close) {
            if src.arg(o, c, "name").as_deref() != Some(target) {
                continue;
            }
            if let Some(label) = src.label(o, c, "dependencies") {
                let bracket = text[label..c].find('[').map(|i| label + i).ok_or_else(|| t!("err.packageManifest"))?;
                let end = src.closing(bracket).ok_or_else(|| t!("err.packageManifest"))?;
                let base = src.indent_at(label);
                return Ok(insert_item(text, &src, bracket, end, &item, &base));
            }
            let at = src.label(o, c, "name").ok_or_else(|| t!("err.packageManifest"))?;
            let (_, _, after) = src.string_after(at, "name").ok_or_else(|| t!("err.packageManifest"))?;
            if text[o..c].contains('\n') {
                let base = src.indent_at(at);
                return Ok(format!("{},\n{base}dependencies: [\n{base}    {item},\n{base}]{}", &text[..after], &text[after..]));
            }
            return Ok(format!("{}, dependencies: [{item}]{}", &text[..after], &text[after..]));
        }
    }
    Err(t!("err.packageTarget"))
}

fn removal_range(text: &str, src: &Source, start: usize, end: usize) -> (usize, usize) {
    let b = text.as_bytes();
    let mut j = end;
    while j < b.len() && (b[j] == b' ' || b[j] == b'\t') {
        j += 1;
    }
    if j < b.len() && b[j] == b',' && src.code(j) {
        let comma_end = j + 1;
        let line_start = text[..start].rfind('\n').map_or(0, |i| i + 1);
        let line_end = text[comma_end..].find('\n').map_or(text.len(), |i| comma_end + i + 1);
        if text[line_start..start].trim().is_empty() && text[comma_end..line_end].trim().is_empty() {
            return (line_start, line_end);
        }
        let mut z = comma_end;
        while z < b.len() && (b[z] == b' ' || b[z] == b'\t') {
            z += 1;
        }
        return (start, z);
    }
    let mut k = start;
    while k > 0 && b[k - 1].is_ascii_whitespace() {
        k -= 1;
    }
    if k > 0 && b[k - 1] == b',' && src.code(k - 1) {
        return (k - 1, end);
    }
    (start, end)
}

fn remove_dependency(text: &str, identity: &str) -> Result<String, String> {
    let src = Source::new(text);
    let (open, close) = src.package_call().ok_or_else(|| t!("err.packageManifest"))?;
    let mut ranges: Vec<(usize, usize)> = Vec::new();
    for (s, o, c) in src.calls(".package", open, close) {
        let location = src.arg(o, c, "url").or_else(|| src.arg(o, c, "path"));
        if location.is_some_and(|l| identity_of(&l) == identity) {
            ranges.push(removal_range(text, &src, s, c + 1));
        }
    }
    if ranges.is_empty() {
        return Err(t!("err.packageMissing"));
    }
    for (s, o, c) in src.calls(".product", open, close) {
        if src.arg(o, c, "package").is_some_and(|p| p.to_lowercase() == identity) {
            ranges.push(removal_range(text, &src, s, c + 1));
        }
    }
    ranges.sort_by_key(|r| std::cmp::Reverse(r.0));
    let mut out = text.to_string();
    for (a, z) in ranges {
        out.replace_range(a..z, "");
    }
    Ok(out)
}

fn capitalized(part: &str) -> String {
    let mut c = part.chars();
    c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
}

pub fn suggested_product(url: &str) -> String {
    let name = repo_name(url);
    let base = name.strip_prefix("swift-").unwrap_or(&name);
    if !base.contains(['-', '_']) && !name.starts_with("swift-") {
        return base.to_string();
    }
    base.split(['-', '_']).filter(|p| !p.is_empty()).map(capitalized).collect()
}

pub(crate) fn write_manifest(app: &AppHandle, root: &Path, text: &str) -> Result<(), String> {
    let path = root.join(MANIFEST);
    crate::history::record(app, &path, text);
    std::fs::write(&path, text).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn package_info(root: String) -> PackageInfo {
    info_of(Path::new(&root))
}

#[tauri::command(async)]
pub fn package_add(app: AppHandle, root: String, request: AddPackage) -> Result<(), String> {
    crate::trust::require(&app, &root)?;
    let root = Path::new(&root);
    let text = read_limited(&root.join(MANIFEST)).ok_or_else(|| t!("err.packageManifest"))?;
    let line = package_line(&request)?;
    let identity = identity_of(request.url.trim());
    let mut next = add_package_dependency(&text, &line, &identity)?;
    let product = request.product.trim();
    let target = request.target.trim();
    if !product.is_empty() && !target.is_empty() {
        if !valid_ident(product) || !valid_ident(target) {
            return Err(t!("err.packageProduct"));
        }
        next = add_product(&next, target, product, &repo_name(request.url.trim()))?;
    }
    write_manifest(&app, root, &next)
}

#[tauri::command(async)]
pub fn package_remove(app: AppHandle, root: String, identity: String) -> Result<(), String> {
    crate::trust::require(&app, &root)?;
    let root = Path::new(&root);
    let text = read_limited(&root.join(MANIFEST)).ok_or_else(|| t!("err.packageManifest"))?;
    let next = remove_dependency(&text, &identity.to_lowercase())?;
    write_manifest(&app, root, &next)
}

#[tauri::command]
pub fn package_suggest(url: String) -> String {
    suggested_product(url.trim())
}

#[cfg(test)]
mod tests {
    use super::*;

    const APP: &str = r#"// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "HelloApp",
    platforms: [.iOS(.v17)],
    targets: [
        .executableTarget(name: "HelloApp"),
        .testTarget(
            name: "HelloAppTests",
            dependencies: ["HelloApp"]
        ),
    ]
)
"#;

    const WITH_DEPS: &str = r#"// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "Tool",
    dependencies: [
        .package(url: "https://github.com/apple/swift-argument-parser.git", from: "1.3.0"),
        // .package(url: "https://github.com/commented/out", from: "1.0.0"),
        .package(path: "../LocalKit"),
        .package(url: "https://github.com/apple/swift-collections", "1.0.0"..<"2.0.0"),
    ],
    targets: [
        .executableTarget(
            name: "Tool",
            dependencies: [
                .product(name: "ArgumentParser", package: "swift-argument-parser"),
                .product(name: "Collections", package: "swift-collections"),
            ]
        ),
    ]
)
"#;

    const RESOLVED_V2: &str = r#"{
  "pins" : [
    { "identity" : "swift-argument-parser", "kind" : "remoteSourceControl", "location" : "https://github.com/apple/swift-argument-parser.git", "state" : { "revision" : "41982a3656a71c768319979febd796c6fd111d5c", "version" : "1.5.0" } },
    { "identity" : "swift-collections", "kind" : "remoteSourceControl", "location" : "https://github.com/apple/swift-collections", "state" : { "revision" : "671108c96644956dddcd89dd59c203dcdb36cec7", "version" : "1.1.4" } },
    { "identity" : "swift-numerics", "kind" : "remoteSourceControl", "location" : "https://github.com/apple/swift-numerics", "state" : { "branch" : "main", "revision" : "e0ec0f5f3af6f3e4d5e7a35e2cde26b1fe6a1d8b" } }
  ],
  "version" : 2
}"#;

    #[test]
    fn reads_direct_dependencies_and_targets() {
        let (deps, targets) = manifest_deps(WITH_DEPS);
        assert_eq!(deps.len(), 3);
        assert_eq!(deps[0].identity, "swift-argument-parser");
        assert_eq!(deps[0].name, "swift-argument-parser");
        assert_eq!(deps[0].requirement, r#"from: "1.3.0""#);
        assert!(deps[1].local);
        assert_eq!(deps[1].identity, "localkit");
        assert_eq!(deps[2].requirement, r#""1.0.0"..<"2.0.0""#);
        assert_eq!(targets, vec!["Tool"]);
        let (none, app_targets) = manifest_deps(APP);
        assert!(none.is_empty());
        assert_eq!(app_targets, vec!["HelloApp", "HelloAppTests"]);
    }

    #[test]
    fn merges_resolved_pins() {
        let (deps, _) = manifest_deps(WITH_DEPS);
        let merged = merge(deps, resolved_pins(RESOLVED_V2));
        assert_eq!(merged[0].version.as_deref(), Some("1.5.0"));
        assert!(merged[0].direct);
        let numerics = merged.iter().find(|d| d.identity == "swift-numerics").unwrap();
        assert!(!numerics.direct);
        assert_eq!(numerics.branch.as_deref(), Some("main"));
        let v1 = r#"{"object":{"pins":[{"package":"Alamofire","repositoryURL":"https://github.com/Alamofire/Alamofire.git","state":{"branch":null,"revision":"abc","version":"5.9.1"}}]},"version":1}"#;
        let pins = resolved_pins(v1);
        assert_eq!(pins[0].identity, "alamofire");
        assert_eq!(pins[0].version.as_deref(), Some("5.9.1"));
    }

    fn req(url: &str, rule: &str, value: &str) -> AddPackage {
        AddPackage { url: url.into(), rule: rule.into(), value: value.into(), product: String::new(), target: String::new() }
    }

    #[test]
    fn adds_a_dependency_and_product_to_a_bare_manifest() {
        let line = package_line(&req("https://github.com/apple/swift-collections", "from", "1.1.0")).unwrap();
        let next = add_package_dependency(APP, &line, "swift-collections").unwrap();
        let next = add_product(&next, "HelloApp", "Collections", "swift-collections").unwrap();
        assert!(next.contains("    dependencies: [\n        .package(url: \"https://github.com/apple/swift-collections\", from: \"1.1.0\"),\n    ],\n    targets: ["));
        assert!(next.contains(r#".executableTarget(name: "HelloApp", dependencies: [.product(name: "Collections", package: "swift-collections")]),"#));
        let (deps, _) = manifest_deps(&next);
        assert_eq!(deps.len(), 1);
        let tests = add_product(&next, "HelloAppTests", "Collections", "swift-collections").unwrap();
        assert!(tests.contains("            dependencies: [\"HelloApp\", .product(name: \"Collections\", package: \"swift-collections\")]"));
        assert!(add_package_dependency(&next, &line, "swift-collections").is_err());
        assert!(add_product(&next, "Nope", "X", "y").is_err());
    }

    #[test]
    fn appends_to_existing_lists() {
        let line = package_line(&req("https://github.com/apple/swift-algorithms.git", "exact", "1.2.0")).unwrap();
        let next = add_package_dependency(WITH_DEPS, &line, "swift-algorithms").unwrap();
        assert!(next.contains("\"1.0.0\"..<\"2.0.0\"),\n        .package(url: \"https://github.com/apple/swift-algorithms.git\", exact: \"1.2.0\")\n    ],"));
        let next = add_product(&next, "Tool", "Algorithms", "swift-algorithms").unwrap();
        assert!(next.contains("package: \"swift-collections\"),\n                .product(name: \"Algorithms\", package: \"swift-algorithms\")\n            ]"));
        assert_eq!(manifest_deps(&next).0.len(), 4);
    }

    #[test]
    fn removes_a_dependency_and_its_products() {
        let next = remove_dependency(WITH_DEPS, "swift-collections").unwrap();
        assert!(!next.contains("swift-collections"));
        assert!(next.contains(".package(path: \"../LocalKit\"),\n    ],"));
        assert!(next.contains("package: \"swift-argument-parser\"),\n            ]"));
        let next = remove_dependency(&next, "swift-argument-parser").unwrap();
        assert!(!next.contains("argument-parser"));
        assert!(next.contains("// .package(url: \"https://github.com/commented/out\""));
        assert_eq!(manifest_deps(&next).0.len(), 1);
        assert!(remove_dependency(&next, "nothing").is_err());
    }

    #[test]
    fn validates_input() {
        assert!(package_line(&req("https://x.y/a\", from: \"1\")", "from", "1.0.0")).is_err());
        assert!(package_line(&req("file:///etc", "from", "1.0.0")).is_err());
        assert!(package_line(&req("https://github.com/a/b", "from", "v1")).is_err());
        assert!(package_line(&req("https://github.com/a/b", "branch", "-x")).is_err());
        assert!(package_line(&req("https://github.com/a/b", "revision", "xyz")).is_err());
        assert_eq!(package_line(&req("https://github.com/a/b", "minor", "2.1.0")).unwrap(), ".package(url: \"https://github.com/a/b\", .upToNextMinor(from: \"2.1.0\"))");
        assert_eq!(package_line(&req("git@github.com:a/b.git", "branch", "main")).unwrap(), ".package(url: \"git@github.com:a/b.git\", branch: \"main\")");
    }

    #[test]
    fn suggests_product_names() {
        assert_eq!(suggested_product("https://github.com/apple/swift-collections.git"), "Collections");
        assert_eq!(suggested_product("https://github.com/apple/swift-argument-parser"), "ArgumentParser");
        assert_eq!(suggested_product("https://github.com/Alamofire/Alamofire.git"), "Alamofire");
        assert_eq!(suggested_product("https://github.com/SnapKit/SnapKit/"), "SnapKit");
        assert_eq!(identity_of("git@github.com:pointfreeco/swift-composable-architecture.git"), "swift-composable-architecture");
    }

    #[test]
    fn masks_strings_and_comments() {
        let src = Source::new("let a = \"(\" // )\n/* ( /* ) */ */ (x)");
        let open = src.text.rfind('(').unwrap();
        assert_eq!(src.closing(open), Some(src.text.len() - 1));
        assert!(!src.code(9));
    }
}
