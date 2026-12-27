import json
import os
import re
import sys

raw = sys.stdin.read()
try:
    package = json.loads(raw[raw.index("{"):])
    with open(os.path.join(package["path"], "Package.swift"), encoding="utf-8") as file:
        excluded = re.search(r"exclude\s*:\s*\[[^\]]*xcassets", file.read())
    tools = [int(n) for n in re.findall(r"\d+", str(package.get("tools_version") or "99"))]
    excluded = excluded or tools < [5, 3]
    for target in package.get("targets") or []:
        if excluded or target.get("resources") or target.get("module_type") != "SwiftTarget":
            continue
        home = os.path.join(package["path"], target["path"])
        found = [os.path.join(top, name) for top, names, _ in os.walk(home) for name in names if name.endswith(".xcassets")]
        if found:
            target["resources"] = [{"path": path, "rule": {"process": {}}} for path in found]
    raw = json.dumps(package)
except (ValueError, KeyError, OSError):
    pass
sys.stdout.write(raw)
