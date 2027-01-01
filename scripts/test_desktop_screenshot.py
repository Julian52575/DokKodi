"""Tests of desktop_screenshot.py. Run with `just scripts-check`, which builds the app first."""
import argparse
import contextlib
import io
import struct
import subprocess
import sys
import tempfile
import unittest
import zlib
from pathlib import Path
from unittest import mock

import desktop_screenshot as tool

SCRIPT = Path(tool.__file__)


def png_pixels(png: bytes) -> tuple[int, int, bytes]:
    """Reads back the PNGs the tool writes: one IDAT chunk, no filter."""
    width, height = struct.unpack(">II", png[16:24])
    start = png.index(b"IDAT") + 4
    raw = zlib.decompress(png[start:start + struct.unpack(">I", png[start - 8:start - 4])[0]])
    row = width * 3 + 1
    return width, height, b"".join(raw[y * row + 1:(y + 1) * row] for y in range(height))


class XwdToPng(unittest.TestCase):
    def xwd(self, bits_per_pixel=32) -> bytes:
        header = [0] * 25
        header[0], header[4], header[5], header[11], header[12], header[19] = 104, 2, 2, bits_per_pixel, 12, 1
        # 2x2 pixels, BGRX, each row padded from 8 to 12 bytes
        rows = bytes([3, 2, 1, 0, 6, 5, 4, 0]) + b"pad!" + bytes([9, 8, 7, 0, 12, 11, 10, 0]) + b"pad!"
        return struct.pack(">25I", *header) + b"nam\0" + b"\xff" * 12 + rows

    def test_keeps_size_and_colors(self):
        self.assertEqual(png_pixels(tool.xwd_to_png(self.xwd())), (2, 2, bytes(range(1, 13))))

    def test_refuses_another_pixel_format(self):
        with self.assertRaises(tool.StepError):
            tool.xwd_to_png(self.xwd(bits_per_pixel=16))


@unittest.skipUnless(sys.platform.startswith("linux"), "the tool only supports Linux")
class RealApp(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.out = Path(tmp.name) / "shot.png"

    def shoot(self, *args: str) -> subprocess.CompletedProcess:
        return subprocess.run([sys.executable, SCRIPT, self.out, *args], capture_output=True, text=True, timeout=60)

    def test_captures_a_still_page(self):
        run = self.shoot("--size", "900x700")
        self.assertEqual(run.returncode, 0, run.stderr)
        width, height, pixels = png_pixels(self.out.read_bytes())
        self.assertEqual((width, height), (900, 700))
        self.assertGreater(len(set(pixels)), 10, "the screenshot is blank")

    def test_runs_the_steps_in_order(self):
        run = self.shoot("--fill", "Adresse du serveur de médias=http://127.0.0.1:1", "--click", "Ajouter la source",
                         "--wait-text", "Serveur injoignable", "--click", "Extensions et appairage")
        self.assertEqual(run.returncode, 0, run.stderr)
        steps = [line.split(":")[0] for line in run.stdout.splitlines()][:4]
        self.assertEqual(steps, ["fill", "click", "wait_text", "click"])

    def test_clicks_a_small_target_far_from_the_corner(self):
        # Driven from here: no page of the app has such a button without a NAS or a plugin.
        class Page(tool.Page):
            clicked = None

            def add_target(self, _):
                self.js("""
                    const b = document.createElement("button");
                    b.textContent = "target";
                    b.style.cssText = "position: fixed; right: 0; bottom: 0; width: 16px; height: 16px; overflow: hidden";
                    b.onclick = () => { b.dataset.clicked = "yes"; };
                    document.body.append(b);""")

            def read_target(self, _):
                Page.clicked = self.js("return find(BUTTONS, 'target')[0].dataset.clicked;")

        args = argparse.Namespace(out=self.out, size="1280x1200", timeout=20, app=tool.APP,
                                  steps=[("add_target", ""), ("click", "target"), ("read_target", "")])
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as home, tempfile.TemporaryFile("w+") as log, \
                mock.patch.object(tool, "Page", Page), contextlib.redirect_stdout(io.StringIO()):
            tool.run(args, home, log)
        self.assertEqual(Page.clicked, "yes")

    def test_reports_a_missing_target(self):
        run = self.shoot("--timeout", "3", "--click", "No such button")
        self.assertNotEqual(run.returncode, 0)
        self.assertIn("No such button", run.stderr)
        self.assertIn("Ajouter la source", run.stdout)
        self.assertFalse(self.out.exists())
        self.assertTrue(self.out.with_name("shot-failed.png").exists())


if __name__ == "__main__":
    unittest.main()
