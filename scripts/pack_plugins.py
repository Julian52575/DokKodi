#!/usr/bin/env python3
"""Pack every plugin folder of plugins/ into plugins/dist/<folder>.epkg (a flat zip).

Usage: python3 scripts/pack_plugins.py [folder ...]
"""
import json
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "plugins"
DIST = ROOT / "dist"
REQUIRED = ("id", "name", "version", "author", "description", "type")
FILES = ("manifest.json", "main.js", "icon.png")  # the only files the app extracts


def pack(folder: Path) -> Path:
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    missing = [k for k in REQUIRED if not manifest.get(k)]
    if missing or not isinstance(manifest.get("permissions"), list):
        raise SystemExit(f"{folder.name}: invalid manifest ({missing or 'permissions'})")
    if manifest["type"] != "theme" and not (folder / "main.js").is_file():  # a theme is data only
        raise SystemExit(f"{folder.name}: main.js is missing")

    DIST.mkdir(exist_ok=True)
    out = DIST / f"{folder.name}.epkg"
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for name in FILES:
            if (folder / name).is_file():
                z.write(folder / name, name)  # at the root of the zip, not in a subfolder
    return out


def main() -> None:
    names = sys.argv[1:] or sorted(p.name for p in ROOT.iterdir() if (p / "manifest.json").is_file())
    for name in names:
        print(pack(ROOT / name).relative_to(ROOT.parent))


if __name__ == "__main__":
    main()
