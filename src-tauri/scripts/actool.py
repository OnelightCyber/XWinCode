#!/usr/bin/env python3
import json
import os
import plistlib
import re
import shutil
import sys

MARK = "XWinCode asset catalogs"
TEMPLATE = r"""@TEMPLATE@"""
KEYWORDS = set("default in is as class struct enum case let var func import return self switch where while for if else do try true false nil init static public private internal extension protocol repeat break continue operator super throw guard defer".split())
PICTURES = {".png", ".jpg", ".jpeg", ".heic", ".gif", ".webp"}
FLAGS = {"--notices", "--warnings", "--errors", "--compress-pngs"}


def parse(argv):
    options, catalogs, at = {}, [], 0
    while at < len(argv):
        word = argv[at]
        if word in FLAGS:
            options[word] = "YES"
        elif word.startswith("--"):
            at += 1
            options[word] = argv[at] if at < len(argv) else ""
        else:
            catalogs.append(word)
        at += 1
    return options, catalogs


def contents(folder):
    try:
        with open(os.path.join(folder, "Contents.json"), encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def component(text):
    text = str(text).strip()
    if text.lower().startswith("0x"):
        return int(text, 16) / 255
    return float(text) if "." in text else float(text) / 255


def shade(entry):
    try:
        parts = entry["color"]["components"]
        alpha = float(parts.get("alpha", 1))
        if "white" in parts:
            white = component(parts["white"])
            return [white, white, white, alpha]
        return [component(parts[k]) for k in ("red", "green", "blue")] + [alpha]
    except (KeyError, TypeError, ValueError):
        return None


def universal(entry):
    return entry.get("idiom") in (None, "universal", "iphone")


def read(catalog, colors, images, copies):
    spaces = {catalog: ""}
    for folder, children, _ in os.walk(catalog):
        children.sort()
        kind = os.path.splitext(folder)[1]
        data = contents(folder)
        prefix = spaces.get(os.path.dirname(folder), "") if folder != catalog else ""
        properties = data.get("properties") or {}
        own = os.path.splitext(os.path.basename(folder))[0]
        spaces[folder] = prefix + os.path.basename(folder) + "/" if folder != catalog and properties.get("provides-namespace") is True else prefix
        name = prefix + own
        if kind == ".colorset" and name not in colors:
            mine = [c for c in data.get("colors") or [] if universal(c)]
            light = next((shade(c) for c in mine if not c.get("appearances")), None)
            dark = next((shade(c) for c in mine if any(a.get("value") == "dark" for a in c.get("appearances") or [])), None)
            if light:
                colors[name] = (light, dark or light)
        elif kind == ".imageset" and name not in images:
            for image in data.get("images") or []:
                file = image.get("filename")
                if not file or image.get("appearances") or not universal(image) or "/" in file:
                    continue
                source = os.path.join(folder, file)
                ending = os.path.splitext(file)[1].lower()
                if ending not in PICTURES or not os.path.isfile(source):
                    continue
                scale = image.get("scale")
                mark = "@" + scale if scale and scale != "1x" else ""
                flat = name.replace("/", "-")
                copies.append((source, flat + mark + ending))
                images[name] = (flat + ending, properties.get("template-rendering-intent") == "template")
            if name not in images:
                print("warning: %s.imageset has no PNG or JPEG picture and was skipped" % name)


def symbol(name, suffix):
    out = ""
    for word in re.findall("[A-Za-z0-9]+", name):
        if out:
            out += word[0].upper() + word[1:]
            continue
        upper = len(re.match("[A-Z]*", word).group())
        lower = upper - 1 if 1 < upper < len(word) else upper
        out = word[:lower].lower() + word[lower:]
    if out.endswith(suffix) and len(out) > len(suffix):
        out = out[: -len(suffix)]
    if not out or out[0].isdigit():
        return None
    return "`%s`" % out if out in KEYWORDS else out


def quote(text):
    return '"' + text.replace("\\", "\\\\").replace('"', '\\"') + '"'


def symbols(names, suffix):
    found = {}
    for name in sorted(names):
        made = symbol(name, suffix) if "/" not in name else None
        if made:
            found.setdefault(made, name)
    return found.items()


def table(lines):
    return "[\n%s\n    ]" % "\n".join(lines) if lines else "[:]"


def swift(colors, images):
    tint = lambda s: "[%s]" % ", ".join("%.4f" % c for c in s)
    values = {
        "%home%": "bundle ?? .module",
        "%accent%": "",
        "%color_styles%": "",
        "%ui_statics%": "",
        "%color_statics%": "    init(_ resource: XWinCodeColor) {\n        self.init(resource.name)\n    }",
        "%colors%": table(["        %s: (%s, %s)," % (quote(n), tint(l), tint(d)) for n, (l, d) in sorted(colors.items())]),
        "%images%": table(["        %s: (%s, %s)," % (quote(n), quote(f), "true" if t else "false") for n, (f, t) in sorted(images.items())]),
        "%image_statics%": "\n".join("    static let %s = XWinCodeImage(name: %s)" % (s, quote(n)) for s, n in symbols(images, "Image")),
    }
    out = TEMPLATE
    for key, value in values.items():
        out = out.replace(key, value)
    statics = "\n".join("    static let %s = XWinCodeColor(name: %s)" % (s, quote(n)) for s, n in symbols(colors, "Color"))
    return out + "\nnonisolated struct XWinCodeColor: Hashable, Sendable {\n    let name: String\n%s\n}\n" % statics


def write(path, data):
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(path, "wb") as f:
        f.write(data)


def main():
    options, catalogs = parse(sys.argv[1:])
    if "--version" in options:
        sys.stdout.write(plistlib.dumps({"com.apple.actool.version": {"bundle-version": "24000", "short-bundle-version": "27.0"}}).decode())
        return
    colors, images, copies = {}, {}, []
    for catalog in catalogs:
        read(os.path.abspath(catalog), colors, images, copies)
    code = options.get("--generate-swift-asset-symbols")
    if code:
        write(code, swift(colors, images).encode())
    elif "--compile" in options:
        os.makedirs(options["--compile"], exist_ok=True)
        for source, name in copies:
            shutil.copyfile(source, os.path.join(options["--compile"], name))
    if "--generate-objc-asset-symbols" in options:
        write(options["--generate-objc-asset-symbols"], b"")
    for key in ("--generate-asset-symbol-index", "--output-partial-info-plist"):
        if key in options:
            write(options[key], plistlib.dumps({}))
    if "--export-dependency-info" in options:
        write(options["--export-dependency-info"], b"\x00actool\x00" + b"".join(b"\x10" + os.path.abspath(c).encode() + b"\x00" for c in catalogs))


main()
