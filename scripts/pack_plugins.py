#!/usr/bin/env python3
"""Pack every plugin folder of plugins/ into plugins/dist/<folder>.epkg (a flat zip) and write the
SHA-256 of each package in plugins/dist/SHA256SUMS (to publish with the release).

Usage: python3 scripts/pack_plugins.py [--dir plugins] [folder ...]
"""
import argparse
import hashlib
import json
import re
import sys
import zipfile
from pathlib import Path

DEFAULT_DIR = Path(__file__).resolve().parent.parent / "plugins"
REQUIRED = ("id", "name", "version", "author", "description", "type")
FILES = ("manifest.json", "main.js", "icon.png")  # the only files the app extracts
MAX_FILE = 5_000_000  # the app refuses larger files
SEMVER = re.compile(r"^\d+\.\d+\.\d+$")
# `import()` loads remote code and cannot be blocked at runtime: the app refuses such code.
FORBIDDEN = re.compile(r"\bimport\s*(\(|\.meta)")


def check(folder: Path) -> dict:
    name = folder.name
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    missing = [k for k in REQUIRED if not manifest.get(k)]
    if missing or not isinstance(manifest.get("permissions"), list):
        raise SystemExit(f"{name}: invalid manifest ({missing or 'permissions'})")
    if not SEMVER.match(str(manifest["version"])):
        raise SystemExit(f"{name}: version {manifest['version']!r} must look like 1.2.3 (semantic versioning)")
    main = folder / "main.js"
    if manifest["type"] != "theme":  # a theme is data only
        if not main.is_file():
            raise SystemExit(f"{name}: main.js is missing")
        if FORBIDDEN.search(main.read_text(encoding="utf-8")):
            raise SystemExit(f"{name}: import() is not allowed in a plugin")
    for f in FILES:
        if (folder / f).is_file() and (folder / f).stat().st_size > MAX_FILE:
            raise SystemExit(f"{name}: {f} is larger than {MAX_FILE // 1_000_000} MB")
    return manifest


def pack(folder: Path, dist: Path) -> Path:
    check(folder)
    dist.mkdir(exist_ok=True)
    out = dist / f"{folder.name}.epkg"
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for name in FILES:
            if (folder / name).is_file():
                z.write(folder / name, name)  # at the root of the zip, not in a subfolder
    return out


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("folders", nargs="*")
    p.add_argument("--dir", type=Path, default=DEFAULT_DIR)
    a = p.parse_args()
    root, dist = a.dir, a.dir / "dist"
    names = a.folders or sorted(d.name for d in root.iterdir() if (d / "manifest.json").is_file())
    sums = []
    for name in names:
        out = pack(root / name, dist)
        digest = hashlib.sha256(out.read_bytes()).hexdigest()
        sums.append(f"{digest}  {out.name}")
        print(f"{out.relative_to(root.parent)}  sha256 {digest[:16]}…")
    (dist / "SHA256SUMS").write_text("\n".join(sums) + "\n", encoding="utf-8")


if __name__ == "__main__":
    sys.exit(main())
