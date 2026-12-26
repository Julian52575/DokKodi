#!/usr/bin/env python3
"""Create a new plugin folder from a template.

Usage: python3 scripts/new_plugin.py NAME [--type widget|source|metadata|theme]
                                          [--id fr.myteam.name] [--author "Me"] [--dir plugins]

The result is checked like any plugin (`just plugins-check`) and is ready to pack (`just plugins-pack`).
"""
import argparse
import json
import re
import sys
from pathlib import Path

DEFAULT_DIR = Path(__file__).resolve().parent.parent / "plugins"
NAME = re.compile(r"^[a-z0-9][a-z0-9-]{1,40}$")
ID = re.compile(r"^[a-z0-9][a-z0-9.-]{0,63}$")
HEADER = '// @ts-check\n/// <reference path="../epikodi.d.ts" />\n\n'

WIDGET = HEADER + '''// A widget draws in the slots listed in manifest.json. It owns its UI: it tells the app WHAT to draw and
// WHERE, the app draws it (theme and accessibility included). No HTML, no CSS.

let clicks = 0;

async function draw() {
  const { name } = await epikodi.settings.get();
  await epikodi.ui.set("home.main", {
    type: "stack", card: true, direction: "column", gap: 2,
    children: [
      { type: "text", id: "message", text: `Hello, ${name}!`, size: "lg", bold: true },
      { type: "button", label: "Click me", action: "click", icon: "star" },
    ],
  });
}

epikodi.register({
  // a button of this plugin was pressed
  onAction(action) {
    // ui.update changes ONE component (found by its id) and keeps the rest
    if (action === "click") return epikodi.ui.update("home.main", "message", { text: `Clicked ${++clicks} times` });
  },
  // the user saved new settings: redraw
  onSettingsChanged: draw,
});

draw();
'''

SOURCE = HEADER + '''// A source plugin answers the app's search with contents that can be played, LEGALLY free ones.
// Every result needs a `license`, and its `streamUrl` must be https on a host listed in manifest.json.

epikodi.register({
  /** @param {string} query */
  async search(query) {
    // TODO: replace example.com (here and in manifest.json) by the API of your source.
    // const data = await epikodi.fetchJson(`https://example.com/search?q=${encodeURIComponent(query)}`);
    /** @type {SourceResult[]} */
    const results = [
      // { id: "sintel", title: "Sintel", year: 2010, streamUrl: "https://example.com/sintel.mp4",
      //   license: "CC BY 3.0", credit: "Blender Foundation" },
    ];
    return results;
  },
});
'''

METADATA = HEADER + '''// A metadata plugin answers with what it knows about a title (summary, poster, cast...), or null.

epikodi.register({
  /** @param {MetadataQuery} query */
  async getMetadata(query) {
    // TODO: replace example.com (here and in manifest.json) by the API of your provider.
    // const data = await epikodi.fetchJson(`https://example.com/info?title=${encodeURIComponent(query.title)}`);
    // const poster = await epikodi.fetchImage(data.posterUrl);   // an embedded image, never a remote URL
    // return { title: data.title, overview: data.summary, poster, credit: "Example (CC BY-SA)" };
    return null;
  },
});
'''

THEME = {
    "font": "sans",
    "scale": 1.1,
    "homeLayout": "grid",
    "colors": {  # every pair is checked for readability (WCAG AA) when the theme is installed
        "background": "#ffffff", "foreground": "#111111", "card": "#f3f4f6", "primary": "#0b5cad",
        "primaryForeground": "#ffffff", "muted": "#e5e7eb", "mutedForeground": "#374151",
        "border": "#6b7280", "destructive": "#b00020",
    },
}


def manifest(kind: str, id_: str, name: str, author: str) -> dict:
    base = {
        "id": id_, "name": name, "version": "0.1.0", "author": author,
        "description": f"TODO: what {name} does, in one sentence.", "type": kind,
    }
    if kind == "widget":
        return {**base, "main": "main.js", "permissions": ["settings", "ui"], "slots": ["home.main"],
                "settings": [{"key": "name", "label": "Name", "type": "text", "default": "world"}]}
    if kind in ("source", "metadata"):
        return {**base, "main": "main.js", "permissions": ["network"], "network": {"hosts": ["example.com"]}}
    return {**base, "permissions": [], "theme": THEME}  # theme: data only, no code


def create(name: str, kind: str, id_: str | None, author: str, root: Path) -> Path:
    if not NAME.match(name):
        raise SystemExit(f"invalid name {name!r}: lowercase letters, digits and dashes (2 to 41 characters)")
    id_ = id_ or f"local.{name}"
    if not ID.match(id_) or ".." in id_:
        raise SystemExit(f"invalid id {id_!r}: lowercase letters, digits, dots and dashes")
    folder = root / name
    if folder.exists():
        raise SystemExit(f"{folder} already exists: nothing was changed")

    folder.mkdir(parents=True)
    title = name.replace("-", " ").title()
    (folder / "manifest.json").write_text(json.dumps(manifest(kind, id_, title, author), indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    code = {"widget": WIDGET, "source": SOURCE, "metadata": METADATA}.get(kind)
    if code:
        (folder / "main.js").write_text(code, encoding="utf-8")
    return folder


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("name")
    p.add_argument("--type", choices=["widget", "source", "metadata", "theme"], default="widget")
    p.add_argument("--id")
    p.add_argument("--author", default="Me")
    p.add_argument("--dir", type=Path, default=DEFAULT_DIR, help="plugins folder (default: plugins/)")
    a = p.parse_args()
    folder = create(a.name, a.type, a.id, a.author, a.dir)
    print(f"created {folder}")
    print("next: edit manifest.json (description, id, hosts) and main.js, then")
    print("      just plugins-check   # manifest, code and types")
    print("      just plugins-pack    # builds plugins/dist/*.epkg, then install it in the app")


if __name__ == "__main__":
    sys.exit(main())
