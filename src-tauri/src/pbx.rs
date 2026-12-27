use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Component, Path, PathBuf};

use serde_json::{Map, Value};

const MAX_DEPTH: usize = 64;

struct Reader<'a> {
    bytes: &'a [u8],
    at: usize,
}

impl Reader<'_> {
    fn skip(&mut self) {
        loop {
            while self.bytes.get(self.at).is_some_and(|b| b.is_ascii_whitespace()) {
                self.at += 1;
            }
            let rest = &self.bytes[self.at.min(self.bytes.len())..];
            if rest.starts_with(b"//") {
                self.at += rest.iter().position(|b| *b == b'\n').unwrap_or(rest.len());
            } else if rest.starts_with(b"/*") {
                self.at += rest.windows(2).skip(2).position(|w| w == b"*/").map_or(rest.len(), |p| p + 4);
            } else {
                return;
            }
        }
    }

    fn peek(&mut self) -> Option<u8> {
        self.skip();
        self.bytes.get(self.at).copied()
    }

    fn take(&mut self, want: u8) -> Option<()> {
        (self.peek()? == want).then(|| self.at += 1)
    }

    fn text(&mut self) -> Option<String> {
        let first = self.peek()?;
        if first == b'"' || first == b'\'' {
            return self.quoted(first);
        }
        let start = self.at;
        while self.bytes.get(self.at).is_some_and(|b| b.is_ascii_alphanumeric() || b"_./$:-+@~%".contains(b) || *b >= 0x80) {
            self.at += 1;
        }
        (self.at > start).then(|| String::from_utf8_lossy(&self.bytes[start..self.at]).to_string())
    }

    fn quoted(&mut self, quote: u8) -> Option<String> {
        self.at += 1;
        let mut out: Vec<u8> = Vec::new();
        loop {
            let b = *self.bytes.get(self.at)?;
            self.at += 1;
            if b == quote {
                return Some(String::from_utf8_lossy(&out).to_string());
            }
            if b != b'\\' {
                out.push(b);
                continue;
            }
            let e = *self.bytes.get(self.at)?;
            self.at += 1;
            match e {
                b'n' => out.push(b'\n'),
                b't' => out.push(b'\t'),
                b'r' => out.push(b'\r'),
                b'U' => {
                    let hex = self.bytes.get(self.at..self.at + 4).and_then(|h| std::str::from_utf8(h).ok()).and_then(|h| u32::from_str_radix(h, 16).ok())?;
                    self.at += 4;
                    out.extend(char::from_u32(hex).unwrap_or('?').to_string().bytes());
                }
                other => out.push(other),
            }
        }
    }

    fn value(&mut self, depth: usize) -> Option<Value> {
        if depth > MAX_DEPTH {
            return None;
        }
        match self.peek()? {
            b'{' => {
                self.at += 1;
                let mut map = Map::new();
                while self.peek()? != b'}' {
                    let key = self.text()?;
                    self.take(b'=')?;
                    map.insert(key, self.value(depth + 1)?);
                    self.take(b';')?;
                }
                self.at += 1;
                Some(Value::Object(map))
            }
            b'(' => {
                self.at += 1;
                let mut list = Vec::new();
                while self.peek()? != b')' {
                    list.push(self.value(depth + 1)?);
                    if self.peek()? == b',' {
                        self.at += 1;
                    }
                }
                self.at += 1;
                Some(Value::Array(list))
            }
            b'<' => {
                let rest = &self.bytes[self.at..];
                self.at += rest.iter().position(|b| *b == b'>')? + 1;
                Some(Value::Null)
            }
            _ => self.text().map(Value::String),
        }
    }
}

pub fn parse(text: &str) -> Option<Value> {
    if text.trim_start().starts_with("<?xml") {
        return plist::from_bytes(text.as_bytes()).ok();
    }
    Reader { bytes: text.trim_start_matches('\u{feff}').as_bytes(), at: 0 }.value(0)
}

pub fn clean(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for part in path.components() {
        match part {
            Component::CurDir => {}
            Component::ParentDir if matches!(out.components().next_back(), Some(Component::Normal(_))) => {
                out.pop();
            }
            other => out.push(other),
        }
    }
    out
}

fn strings(value: Option<&Value>) -> Vec<String> {
    match value {
        Some(Value::Array(list)) => list.iter().filter_map(|v| v.as_str().map(str::to_string)).collect(),
        Some(Value::String(s)) => s.split_whitespace().map(str::to_string).collect(),
        _ => Vec::new(),
    }
}

pub type Settings = BTreeMap<String, String>;

fn setting_name(key: &str) -> Option<&str> {
    match key.split_once('[') {
        None => Some(key),
        Some((name, condition)) if condition.starts_with("sdk=iphoneos") => Some(name),
        _ => None,
    }
}

fn modified(value: String, modifier: &str) -> String {
    let swap = |keep: fn(char) -> bool, with: char| value.chars().map(|c| if keep(c) { c } else { with }).collect::<String>();
    match modifier {
        "rfc1034identifier" => swap(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.', '-'),
        "c99extidentifier" | "identifier" => module_name(&value),
        "lower" => value.to_lowercase(),
        "upper" => value.to_uppercase(),
        _ => value,
    }
}

pub fn module_name(name: &str) -> String {
    let out: String = name.chars().map(|c| if c.is_ascii_alphanumeric() || c == '_' { c } else { '_' }).collect();
    if out.starts_with(|c: char| c.is_ascii_digit()) || out.is_empty() {
        format!("_{out}")
    } else {
        out
    }
}

pub fn expand(text: &str, settings: &Settings, depth: usize) -> String {
    if depth > 12 {
        return String::new();
    }
    let mut out = String::new();
    let mut rest = text;
    while let Some(at) = rest.find('$') {
        out.push_str(&rest[..at]);
        let after = &rest[at + 1..];
        let close = match after.chars().next() {
            Some('(') => ')',
            Some('{') => '}',
            _ => {
                out.push('$');
                rest = after;
                continue;
            }
        };
        let mut level = 0;
        let end = after.char_indices().find(|(_, c)| {
            if *c == '(' || *c == '{' {
                level += 1;
            } else if *c == ')' || *c == '}' {
                level -= 1;
            }
            level == 0 && *c == close
        });
        let Some((end, _)) = end else {
            out.push('$');
            rest = after;
            continue;
        };
        let inner = expand(&after[1..end], settings, depth + 1);
        let mut parts = inner.split(':');
        let name = parts.next().unwrap_or_default();
        let mut value = settings.get(name).map(|v| expand(v, settings, depth + 1)).unwrap_or_default();
        for m in parts {
            value = match m.strip_prefix("default=") {
                Some(fallback) if value.is_empty() => fallback.to_string(),
                Some(_) => value,
                None => modified(value, m),
            };
        }
        out.push_str(&value);
        rest = &after[end + 1..];
    }
    out.push_str(rest);
    out
}

pub struct Project {
    objects: Map<String, Value>,
    main: String,
    pub root: PathBuf,
    paths: HashMap<String, PathBuf>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Requirement {
    Local(PathBuf),
    Remote { url: String, rule: String },
}

#[derive(Debug, Clone, Default)]
pub struct Members {
    pub files: BTreeSet<PathBuf>,
}

impl Project {
    pub fn load(project: &Path) -> Option<Project> {
        let text = std::fs::read(project.join("project.pbxproj")).ok()?;
        let mut parsed = parse(&String::from_utf8_lossy(&text))?;
        let main = parsed.get("rootObject")?.as_str()?.to_string();
        let Value::Object(objects) = parsed.get_mut("objects")?.take() else { return None };
        let home = project.parent()?;
        let extra = objects.get(&main)?.get("projectDirPath").and_then(Value::as_str).unwrap_or_default().to_string();
        let root = clean(&home.join(extra));
        let mut out = Project { objects, main, root, paths: HashMap::new() };
        let group = out.project()?.get("mainGroup")?.as_str()?.to_string();
        out.walk(&group, out.root.clone(), 0);
        Some(out)
    }

    fn project(&self) -> Option<&Value> {
        self.objects.get(&self.main)
    }

    fn get(&self, id: &str) -> Option<&Value> {
        self.objects.get(id)
    }

    fn field<'a>(&'a self, id: &str, key: &str) -> Option<&'a str> {
        self.get(id)?.get(key)?.as_str()
    }

    fn list(&self, id: &str, key: &str) -> Vec<String> {
        strings(self.get(id).and_then(|o| o.get(key)))
    }

    fn walk(&mut self, id: &str, base: PathBuf, depth: usize) {
        if depth > MAX_DEPTH || self.paths.contains_key(id) {
            return;
        }
        let Some(object) = self.get(id) else { return };
        let path = object.get("path").and_then(Value::as_str).unwrap_or_default();
        let here = match object.get("sourceTree").and_then(Value::as_str) {
            Some("SOURCE_ROOT") => clean(&self.root.join(path)),
            Some("<group>") | None => clean(&base.join(path)),
            Some("<absolute>") => PathBuf::from(path),
            _ => return,
        };
        let children = strings(object.get("children"));
        self.paths.insert(id.to_string(), here.clone());
        for child in children {
            self.walk(&child, here.clone(), depth + 1);
        }
    }

    pub fn targets(&self) -> Vec<String> {
        self.list(&self.main, "targets").into_iter().filter(|id| self.field(id, "isa") == Some("PBXNativeTarget")).collect()
    }

    pub fn name(&self, target: &str) -> String {
        self.field(target, "name").unwrap_or_default().to_string()
    }

    pub fn product_type(&self, target: &str) -> &str {
        self.field(target, "productType").and_then(|t| t.strip_prefix("com.apple.product-type.")).unwrap_or_default()
    }

    fn config(&self, list: Option<&str>, wanted: &str) -> Option<&str> {
        let all = strings(self.get(list?)?.get("buildConfigurations"));
        let id = all.iter().find(|id| self.field(id, "name") == Some(wanted)).or(all.first())?;
        self.objects.get_key_value(id).map(|(k, _)| k.as_str())
    }

    fn layer(&self, config: &str, out: &mut Settings) {
        let mut put = |key: &str, value: String| {
            let Some(name) = setting_name(key) else { return };
            let before = out.get(name).cloned().unwrap_or_default();
            out.insert(name.to_string(), value.replace("$(inherited)", &before).replace("${inherited}", &before).trim().to_string());
        };
        if let Some(file) = self.field(config, "baseConfigurationReference").and_then(|id| self.paths.get(id)) {
            for (k, v) in xcconfig(file, 0) {
                put(&k, v);
            }
        }
        if let Some(Value::Object(map)) = self.get(config).and_then(|c| c.get("buildSettings")) {
            for (k, v) in map {
                match v {
                    Value::Array(_) => put(k, strings(Some(v)).join(" ")),
                    Value::String(s) => put(k, s.clone()),
                    _ => {}
                }
            }
        }
    }

    pub fn settings(&self, target: &str) -> Settings {
        let name = self.name(target);
        let mut out = Settings::from([
            ("TARGET_NAME".to_string(), name.clone()),
            ("PRODUCT_NAME".to_string(), name.clone()),
            ("SRCROOT".to_string(), String::from(".")),
            ("PROJECT_DIR".to_string(), String::from(".")),
        ]);
        for owner in [self.main.as_str(), target] {
            if let Some(config) = self.config(self.field(owner, "buildConfigurationList"), "Release") {
                self.layer(config, &mut out);
            }
        }
        if out.get("PRODUCT_NAME").is_some_and(|p| p.contains("PRODUCT_NAME")) {
            out.insert("PRODUCT_NAME".into(), name);
        }
        out
    }

    pub fn is_ios(&self, target: &str) -> bool {
        let settings = self.settings(target);
        let sdk = settings.get("SDKROOT").map(String::as_str).unwrap_or_default();
        let platforms = settings.get("SUPPORTED_PLATFORMS").map(String::as_str).unwrap_or_default();
        sdk.starts_with("iphone") || platforms.contains("iphoneos") || (sdk.is_empty() && settings.contains_key("IPHONEOS_DEPLOYMENT_TARGET"))
    }

    pub fn dependencies(&self, target: &str) -> Vec<String> {
        self.list(target, "dependencies").iter().filter_map(|d| self.field(d, "target").map(str::to_string)).filter(|t| self.field(t, "isa") == Some("PBXNativeTarget")).collect()
    }

    pub fn has_scripts(&self, target: &str) -> bool {
        self.list(target, "buildPhases").iter().any(|p| self.field(p, "isa") == Some("PBXShellScriptBuildPhase"))
    }

    pub fn members(&self, target: &str) -> Members {
        let mut out = Members::default();
        for phase in self.list(target, "buildPhases") {
            if !matches!(self.field(&phase, "isa"), Some("PBXSourcesBuildPhase" | "PBXResourcesBuildPhase")) {
                continue;
            }
            for file in self.list(&phase, "files") {
                let Some(reference) = self.field(&file, "fileRef") else { continue };
                let children = if self.field(reference, "isa") == Some("PBXVariantGroup") { self.list(reference, "children") } else { vec![reference.to_string()] };
                out.files.extend(children.iter().filter_map(|c| self.paths.get(c).cloned()));
            }
        }
        let owned = self.list(target, "fileSystemSynchronizedGroups");
        let synced: Vec<String> = self.objects.iter().filter(|(_, o)| o.get("isa").and_then(Value::as_str) == Some("PBXFileSystemSynchronizedRootGroup")).map(|(id, _)| id.clone()).collect();
        for group in synced {
            let Some(base) = self.paths.get(&group) else { continue };
            let listed: Vec<PathBuf> = self
                .list(&group, "exceptions")
                .iter()
                .filter(|e| self.field(e, "target") == Some(target))
                .flat_map(|e| self.list(e, "membershipExceptions"))
                .map(|p| clean(&base.join(p)))
                .collect();
            if owned.contains(&group) {
                out.files.extend(files_in(base).into_iter().filter(|f| !listed.iter().any(|x| f.starts_with(x))));
            } else {
                out.files.extend(listed);
            }
        }
        out
    }

    pub fn packages(&self) -> Vec<Requirement> {
        let mut out: Vec<Requirement> = self.list(&self.main, "packageReferences").iter().filter_map(|id| self.requirement(id)).collect();
        for (id, object) in &self.objects {
            let folder = object.get("isa").and_then(Value::as_str) == Some("PBXFileReference");
            if let Some(path) = self.paths.get(id).filter(|p| folder && p.join("Package.swift").is_file()) {
                let found = Requirement::Local(path.clone());
                if !out.contains(&found) {
                    out.push(found);
                }
            }
        }
        out
    }

    fn requirement(&self, id: &str) -> Option<Requirement> {
        if let Some(path) = self.field(id, "relativePath") {
            return Some(Requirement::Local(clean(&self.root.join(path))));
        }
        let url = self.field(id, "repositoryURL")?.to_string();
        let rule = self.get(id)?.get("requirement")?;
        let get = |k: &str| rule.get(k).and_then(Value::as_str).unwrap_or_default();
        let rule = match get("kind") {
            "upToNextMajorVersion" => format!("from: {}", quote(get("minimumVersion"))),
            "upToNextMinorVersion" => format!(".upToNextMinor(from: {})", quote(get("minimumVersion"))),
            "exactVersion" => format!("exact: {}", quote(get("version"))),
            "versionRange" => format!("{}..<{}", quote(get("minimumVersion")), quote(get("maximumVersion"))),
            "branch" => format!("branch: {}", quote(get("branch"))),
            "revision" => format!("revision: {}", quote(get("revision"))),
            _ => return None,
        };
        Some(Requirement::Remote { url, rule })
    }

    pub fn products(&self, target: &str) -> Vec<(String, Option<Requirement>)> {
        let mut ids = self.list(target, "packageProductDependencies");
        for phase in self.list(target, "buildPhases") {
            ids.extend(self.list(&phase, "files").iter().filter_map(|f| self.field(f, "productRef").map(str::to_string)));
        }
        let mut seen = BTreeSet::new();
        ids.iter()
            .filter(|id| seen.insert(id.to_string()))
            .filter_map(|id| {
                let name = self.field(id, "productName").filter(|n| !n.starts_with("plugin:"))?.to_string();
                Some((name, self.field(id, "package").and_then(|p| self.requirement(p))))
            })
            .collect()
    }
}

pub fn quote(text: &str) -> String {
    let mut out = String::from("\"");
    for c in text.chars() {
        match c {
            '"' | '\\' => out.extend(['\\', c]),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if c.is_control() => {}
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn xcconfig(file: &Path, depth: usize) -> Vec<(String, String)> {
    let mut out = Vec::new();
    let Ok(text) = std::fs::read_to_string(file) else { return out };
    for line in text.lines() {
        let line = line.split("//").next().unwrap_or_default().trim();
        if let Some(rest) = line.strip_prefix("#include") {
            let name = rest.trim_start_matches('?').trim().trim_matches('"');
            if let Some(dir) = file.parent().filter(|_| depth < 8) {
                out.extend(xcconfig(&dir.join(name), depth + 1));
            }
        } else if let Some(at) = line.find('=') {
            let at = line.find("]=").or(line.find("] =")).map_or(at, |b| b + line[b..].find('=').unwrap_or(0));
            out.push((line[..at].trim().to_string(), line[at + 1..].trim().trim_end_matches(';').to_string()));
        }
    }
    out
}

pub fn is_bundle(path: &Path) -> bool {
    let ext = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    matches!(ext.as_str(), "xcassets" | "xcdatamodeld" | "xcdatamodel" | "lproj" | "icon" | "bundle" | "framework" | "xcframework" | "docc" | "playground" | "scnassets" | "arobject" | "xcmappingmodel" | "mlpackage")
}

pub fn files_in(dir: &Path) -> BTreeSet<PathBuf> {
    let mut out = BTreeSet::new();
    let mut walker = walkdir::WalkDir::new(dir).max_depth(24).into_iter();
    while let Some(entry) = walker.next() {
        let Ok(entry) = entry else { continue };
        if entry.depth() == 0 {
            continue;
        }
        let hidden = entry.file_name().to_string_lossy().starts_with('.');
        if entry.file_type().is_dir() {
            let lproj = entry.path().extension().is_some_and(|e| e == "lproj");
            if hidden || (is_bundle(entry.path()) && !lproj) {
                walker.skip_current_dir();
                if !hidden {
                    out.insert(entry.into_path());
                }
            }
        } else if !hidden && entry.file_type().is_file() {
            out.insert(entry.into_path());
        }
        if out.len() > 50_000 {
            break;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_openstep_text() {
        let v = parse("// !$*UTF8*$!\n{\n a = 1; /* note */ \"b c\" = (x, \"y \\\"z\\\"\", );\n d = { e = <0fbd77>; f = /* A.swift */ A.swift; };\n}").unwrap();
        assert_eq!(v["a"], "1");
        assert_eq!(v["b c"][1], "y \"z\"");
        assert_eq!(v["d"]["f"], "A.swift");
        assert!(parse("{ a = ").is_none());
        assert!(parse(&"(".repeat(100_000)).is_none());
    }

    #[test]
    fn expands_settings() {
        let s = Settings::from([("PRODUCT_NAME".into(), "$(TARGET_NAME)".into()), ("TARGET_NAME".into(), "My App".into()), ("LOOP".into(), "$(LOOP)".into())]);
        assert_eq!(expand("com.x.$(PRODUCT_NAME:rfc1034identifier)", &s, 0), "com.x.My-App");
        assert_eq!(expand("${PRODUCT_NAME:c99extidentifier}", &s, 0), "My_App");
        assert_eq!(expand("$(MISSING:default=ok) 5$", &s, 0), "ok 5$");
        assert_eq!(expand("$(LOOP)", &s, 0), "");
        assert_eq!(expand("$(BROKEN", &s, 0), "$(BROKEN");
    }

    #[test]
    fn quotes_for_swift() {
        assert_eq!(quote("a\"\\(x)\n"), "\"a\\\"\\\\(x)\\n\"");
        assert_eq!(module_name("2 Go-App"), "_2_Go_App");
    }

    #[test]
    fn cleans_paths() {
        assert_eq!(clean(Path::new("a/./b/../c")), PathBuf::from("a/c"));
        assert_eq!(clean(Path::new("../a")), PathBuf::from("../a"));
    }
}
