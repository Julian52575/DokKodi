import json
import re
import tomllib
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NPM_PINNED = re.compile(r"~?\d+\.\d+\.\d+(-[\w.]+)?")
CARGO_PINNED = re.compile(r"[=~]\d+\.\d+\.\d+(-[\w.]+)?")


def cargo_tables(node):
    for key, value in node.items():
        if key.endswith("dependencies"):
            yield value
        elif isinstance(value, dict):
            yield from cargo_tables(value)


class PinnedDependencies(unittest.TestCase):
    def test_npm(self):
        for app in ("desktop", "mobile"):
            package = json.loads((ROOT / app / "package.json").read_text())
            for section in ("dependencies", "devDependencies", "overrides"):
                for name, spec in package.get(section, {}).items():
                    with self.subTest(app=app, name=name):
                        self.assertRegex(spec, rf"^{NPM_PINNED.pattern}$")

    def test_cargo(self):
        manifest = tomllib.loads((ROOT / "desktop/src-tauri/Cargo.toml").read_text())
        for table in cargo_tables(manifest):
            for name, spec in table.items():
                version = spec if isinstance(spec, str) else spec.get("version", "")
                with self.subTest(name=name):
                    self.assertRegex(version, rf"^{CARGO_PINNED.pattern}$")


if __name__ == "__main__":
    unittest.main()
