use std::path::{Path, PathBuf};

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::AppHandle;

use crate::projcfg::in_project;
use crate::xcode::{asset_name, extension, file_name, has_appearance, is_dark, read_json, shade, stem, Shade};

const PICTURES: &[&str] = &["png", "jpg", "jpeg", "heic", "gif", "webp", "svg", "pdf"];
const SKIPPED: &[&str] = &[".build", ".git", ".swiftpm", "xtool", "node_modules"];

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Catalog {
    path: String,
    name: String,
    colors: Vec<ColorSet>,
    images: Vec<ImageSet>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ColorSet {
    name: String,
    path: String,
    light: Option<Shade>,
    dark: Option<Shade>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ImageSet {
    name: String,
    path: String,
    template: bool,
    pictures: Vec<Picture>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Picture {
    path: String,
    scale: u8,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewPicture {
    scale: u8,
    data: Option<String>,
}

fn text(path: &Path) -> String {
    path.to_string_lossy().to_string()
}

fn plain(entry: &Value) -> bool {
    matches!(entry["idiom"].as_str(), None | Some("universal" | "iphone")) && entry.get("display-gamut").is_none()
}

fn only_dark(entry: &Value) -> bool {
    is_dark(entry) && entry["appearances"].as_array().is_some_and(|a| a.len() == 1)
}

fn scale_of(entry: &Value) -> u8 {
    match entry["scale"].as_str() {
        Some("2x") => 2,
        Some("3x") => 3,
        _ => 1,
    }
}

fn entries(contents: &Value, key: &str) -> Vec<Value> {
    contents.get(key).and_then(Value::as_array).cloned().unwrap_or_default()
}

fn read(catalog: &Path) -> Catalog {
    let mut out = Catalog { path: text(catalog), name: file_name(catalog), colors: Vec::new(), images: Vec::new() };
    for entry in walkdir::WalkDir::new(catalog).max_depth(12).sort_by_file_name().into_iter().flatten().filter(|e| e.file_type().is_dir()) {
        let set = entry.path();
        let kind = extension(set);
        if kind != "colorset" && kind != "imageset" {
            continue;
        }
        let name = asset_name(catalog, set);
        let contents = read_json(&set.join("Contents.json")).unwrap_or_default();
        if kind == "colorset" {
            let colors = entries(&contents, "colors");
            let light = colors.iter().find(|c| plain(c) && !has_appearance(c)).and_then(shade);
            let dark = colors.iter().find(|c| plain(c) && only_dark(c)).and_then(shade);
            out.colors.push(ColorSet { name, path: text(set), light, dark });
        } else {
            let pictures = entries(&contents, "images")
                .iter()
                .filter(|i| plain(i) && !has_appearance(i))
                .filter_map(|i| {
                    let path = set.join(i["filename"].as_str().filter(|f| !f.contains(['/', '\\']))?);
                    (PICTURES.contains(&extension(&path).as_str()) && path.is_file()).then(|| Picture { path: text(&path), scale: scale_of(i) })
                })
                .collect();
            let template = contents["properties"]["template-rendering-intent"] == "template";
            out.images.push(ImageSet { name, path: text(set), template, pictures });
        }
    }
    out
}

fn catalogs(root: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut walk = walkdir::WalkDir::new(root).max_depth(10).sort_by_file_name().into_iter();
    while let Some(entry) = walk.next() {
        let Ok(entry) = entry else { continue };
        if !entry.file_type().is_dir() || entry.depth() == 0 {
            continue;
        }
        let name = entry.file_name().to_string_lossy();
        if extension(entry.path()) == "xcassets" {
            out.push(entry.path().to_path_buf());
            walk.skip_current_dir();
        } else if SKIPPED.contains(&name.as_ref()) {
            walk.skip_current_dir();
        }
    }
    out
}

fn set_folder(root: &Path, set: &str, kind: &str) -> Result<PathBuf, String> {
    let rel = Path::new(set).strip_prefix(root).map_err(|_| t!("err.pathOutsideProject", path = set))?;
    let path = in_project(root, &rel.to_string_lossy())?;
    let name = stem(&path);
    let inside = path.ancestors().skip(1).any(|a| extension(a) == "xcassets");
    let good = !name.trim().is_empty() && name.trim() == name && !name.starts_with('.') && !name.contains(['<', '>', ':', '"', '|', '?', '*', '/', '\\', '%']) && !name.chars().any(char::is_control);
    if extension(&path) != kind || !inside || !good {
        return Err(t!("err.assetName"));
    }
    Ok(path)
}

fn save(set: &Path, contents: &Value) -> Result<(), String> {
    std::fs::create_dir_all(set).map_err(|e| e.to_string())?;
    let mut out = serde_json::to_string_pretty(contents).map_err(|e| e.to_string())?;
    out.push('\n');
    std::fs::write(set.join("Contents.json"), out).map_err(|e| e.to_string())
}

fn info() -> Value {
    json!({ "author": "xcode", "version": 1 })
}

fn opened(set: &Path, fresh: bool) -> Result<Value, String> {
    if fresh && set.exists() {
        return Err(t!("err.nameTaken"));
    }
    let mut contents = read_json(&set.join("Contents.json")).filter(Value::is_object).unwrap_or_else(|| json!({}));
    if contents.get("info").is_none() {
        contents["info"] = info();
    }
    Ok(contents)
}

fn color_entry(shade: &Shade, dark: bool) -> Value {
    let part = |v: f64| format!("{:.3}", v.clamp(0.0, 1.0));
    let mut entry = json!({
        "idiom": "universal",
        "color": { "color-space": "srgb", "components": { "red": part(shade[0]), "green": part(shade[1]), "blue": part(shade[2]), "alpha": part(shade[3]) } }
    });
    if dark {
        entry["appearances"] = json!([{ "appearance": "luminosity", "value": "dark" }]);
    }
    entry
}

fn write_color(set: &Path, light: &Shade, dark: Option<&Shade>, fresh: bool) -> Result<(), String> {
    let mut contents = opened(set, fresh)?;
    let mut colors = vec![color_entry(light, false)];
    colors.extend(dark.map(|d| color_entry(d, true)));
    colors.extend(entries(&contents, "colors").into_iter().filter(|c| !(plain(c) && (!has_appearance(c) || only_dark(c)))));
    contents["colors"] = Value::Array(colors);
    save(set, &contents)
}

fn decoded(data: &str) -> Result<(Vec<u8>, &'static str), String> {
    let raw = data.rsplit_once(";base64,").map_or(data, |(_, d)| d);
    let bytes = B64.decode(raw.trim()).map_err(|_| t!("err.imageInvalid"))?;
    let kind = if bytes.starts_with(b"\x89PNG") {
        "png"
    } else if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        "jpg"
    } else {
        return Err(t!("err.imageInvalid"));
    };
    Ok((bytes, kind))
}

fn write_image(set: &Path, template: bool, pictures: &[NewPicture], fresh: bool) -> Result<Vec<PathBuf>, String> {
    let mut contents = opened(set, fresh)?;
    let mut ready = Vec::new();
    for picture in pictures {
        if !(1..=3).contains(&picture.scale) {
            return Err(t!("err.imageInvalid"));
        }
        ready.push((picture.scale, picture.data.as_deref().map(decoded).transpose()?));
    }
    std::fs::create_dir_all(set).map_err(|e| e.to_string())?;
    let mut images = entries(&contents, "images");
    let mut dropped = Vec::new();
    for (scale, data) in ready {
        let same = |i: &Value| plain(i) && !has_appearance(i) && scale_of(i) == scale;
        dropped.extend(images.iter().filter(|i| same(i)).filter_map(|i| i["filename"].as_str().map(str::to_string)));
        images.retain(|i| !same(i));
        let mut entry = json!({ "idiom": "universal", "scale": format!("{scale}x") });
        if let Some((bytes, kind)) = data {
            let mark = if scale > 1 { format!("@{scale}x") } else { String::new() };
            let name = format!("{}{mark}.{kind}", stem(set));
            std::fs::write(set.join(&name), bytes).map_err(|e| e.to_string())?;
            entry["filename"] = Value::String(name);
        }
        images.push(entry);
    }
    images.sort_by_key(|i| (has_appearance(i), scale_of(i)));
    let unused = dropped.into_iter().filter(|f| !f.contains(['/', '\\']) && !images.iter().any(|i| i["filename"].as_str().is_some_and(|n| n.eq_ignore_ascii_case(f)))).map(|f| set.join(f)).filter(|p| p.is_file()).collect();
    contents["images"] = Value::Array(images);
    if template {
        contents["properties"]["template-rendering-intent"] = json!("template");
    } else if let Some(properties) = contents.get_mut("properties").and_then(Value::as_object_mut) {
        properties.remove("template-rendering-intent");
    }
    save(set, &contents)?;
    Ok(unused)
}

fn home(root: &Path) -> PathBuf {
    let sources = root.join("Sources");
    let main = walkdir::WalkDir::new(if sources.is_dir() { &sources } else { root })
        .max_depth(6)
        .sort_by_file_name()
        .into_iter()
        .filter_entry(|e| e.depth() == 0 || !SKIPPED.contains(&e.file_name().to_string_lossy().as_ref()))
        .flatten()
        .filter(|e| extension(e.path()) == "swift")
        .find(|e| {
            let code = std::fs::read_to_string(e.path()).unwrap_or_default();
            code.contains("@main") && code.contains(": App")
        });
    let Some(file) = main else { return if sources.is_dir() { sources } else { root.to_path_buf() } };
    let mut dir = file.path().parent().unwrap_or(root).to_path_buf();
    while let Some(up) = dir.parent().filter(|u| *u != sources && *u != root && dir != sources && dir != root) {
        dir = up.to_path_buf();
    }
    dir
}

#[tauri::command(async)]
pub fn asset_catalogs(root: String) -> Vec<Catalog> {
    catalogs(Path::new(&root)).iter().map(|c| read(c)).collect()
}

#[tauri::command(async)]
pub fn asset_create(app: AppHandle, root: String) -> Result<String, String> {
    crate::trust::require(&app, &root)?;
    let path = home(Path::new(&root)).join("Assets.xcassets");
    if !path.join("Contents.json").is_file() {
        save(&path, &json!({ "info": info() }))?;
    }
    Ok(text(&path))
}

#[tauri::command(async)]
pub fn asset_color(app: AppHandle, root: String, set: String, light: Shade, dark: Option<Shade>, fresh: bool) -> Result<(), String> {
    crate::trust::require(&app, &root)?;
    write_color(&set_folder(Path::new(&root), &set, "colorset")?, &light, dark.as_ref(), fresh)
}

#[tauri::command(async)]
pub fn asset_image(app: AppHandle, root: String, set: String, template: bool, pictures: Vec<NewPicture>, fresh: bool) -> Result<(), String> {
    crate::trust::require(&app, &root)?;
    let set = set_folder(Path::new(&root), &set, "imageset")?;
    for file in write_image(&set, template, &pictures, fresh)? {
        trash::delete(&file).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const PNG: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

    fn project(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("xwc-assets-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("Sources/Shop/Views")).unwrap();
        std::fs::write(root.join("Sources/Shop/Views/ShopApp.swift"), "@main\nstruct ShopApp: App {}\n").unwrap();
        root
    }

    #[test]
    fn a_color_is_created_changed_and_keeps_what_it_does_not_know() {
        let root = project("color");
        assert_eq!(home(&root), root.join("Sources/Shop"));
        let catalog = root.join("Sources/Shop/Assets.xcassets");
        let set = set_folder(&root, &text(&catalog.join("Brand.colorset")), "colorset").unwrap();
        write_color(&set, &[1.0, 0.5, 0.0, 1.0], None, true).unwrap();
        assert!(write_color(&set, &[1.0, 0.5, 0.0, 1.0], None, true).is_err());
        let mut contents = read_json(&set.join("Contents.json")).unwrap();
        contents["colors"].as_array_mut().unwrap().push(json!({ "idiom": "watch", "color": { "components": { "white": "1.0" } } }));
        save(&set, &contents).unwrap();
        write_color(&set, &[0.0, 0.0, 1.0, 0.5], Some(&[1.0, 1.0, 1.0, 1.0]), false).unwrap();
        let found = catalogs(&root);
        assert_eq!(found, [catalog]);
        let brand = &read(&found[0]).colors[0];
        assert_eq!((brand.name.as_str(), brand.light, brand.dark), ("Brand", Some([0.0, 0.0, 1.0, 0.5]), Some([1.0; 4])));
        assert_eq!(entries(&read_json(&set.join("Contents.json")).unwrap(), "colors").len(), 3);
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn an_image_holds_one_picture_for_each_scale() {
        let root = project("image");
        let catalog = root.join("Sources/Shop/Assets.xcassets");
        std::fs::create_dir_all(catalog.join("box")).unwrap();
        std::fs::write(catalog.join("box/Contents.json"), r#"{"properties":{"provides-namespace":true}}"#).unwrap();
        let set = set_folder(&root, &text(&catalog.join("box/Lid.imageset")), "imageset").unwrap();
        let picture = |scale, data: Option<&str>| NewPicture { scale, data: data.map(str::to_string) };
        write_image(&set, true, &[picture(1, Some(PNG)), picture(2, Some(&format!("data:image/png;base64,{PNG}"))), picture(3, None)], true).unwrap();
        let lid = &read(&catalog).images[0];
        assert_eq!((lid.name.as_str(), lid.template), ("box/Lid", true));
        assert_eq!(lid.pictures.iter().map(|p| (p.scale, file_name(Path::new(&p.path)))).collect::<Vec<_>>(), [(1, "Lid.png".to_string()), (2, "Lid@2x.png".to_string())]);
        let unused = write_image(&set, false, &[picture(1, None)], false).unwrap();
        assert_eq!(unused, [set.join("Lid.png")]);
        let lid = &read(&catalog).images[0];
        assert!(!lid.template && lid.pictures.len() == 1);
        assert!(write_image(&set, false, &[picture(1, Some("bm90IGFuIGltYWdl"))], false).is_err());
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_set_stays_inside_a_catalog_of_the_project() {
        let root = project("paths");
        let catalog = root.join("Sources/Shop/Assets.xcassets");
        for bad in ["Sources/Shop/Brand.colorset", "Sources/Shop/Assets.xcassets/.colorset", "Sources/Shop/Assets.xcassets/a?b.colorset", "Sources/Shop/Assets.xcassets/Brand.imageset", "Sources/Shop/Assets.xcassets/../../../../x.xcassets/a.colorset"] {
            assert!(set_folder(&root, &text(&root.join(bad)), "colorset").is_err(), "{bad}");
        }
        assert!(set_folder(&root, "C:/Windows/a.xcassets/b.colorset", "colorset").is_err());
        assert!(set_folder(&root, &text(&catalog.join("Brand.colorset")), "colorset").is_ok());
        std::fs::remove_dir_all(&root).unwrap();
    }
}
