#!/usr/bin/env python3
"""Run the desktop app on a virtual screen, act on its page, and save a screenshot.

Linux only, from the Nix dev shell (Xvfb, WebKitWebDriver). `just desktop-screenshot` builds the
app first. The steps run in the order given; each one waits for its target to show up:

  just desktop-screenshot home.png
  just desktop-screenshot nas.png --click "Ajouter la source" --wait-text "DLNA valide"
"""
import argparse
import json
import os
import signal
import socket
import struct
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import zlib
from pathlib import Path

APP = Path(__file__).resolve().parent.parent / "desktop/src-tauri/target/debug/desktop"
ELEMENT = "element-6066-11e4-a52e-4f735466cecf"  # the W3C WebDriver key of an element reference

# An element's label is its aria-label, its own text, or its whole text. An exact match wins, so
# "gumball_1" does not hit "gumball_10".
JS_LIB = """
const visible = (e) => e.getClientRects().length > 0;
const clean = (s) => (s || "").replace(/\\s+/g, " ").trim();
const labels = (e) => [
  e.getAttribute("aria-label"),
  [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join(" "),
  e.innerText,
  ...[...(e.labels || [])].map((l) => l.textContent),
  e.placeholder,
].map(clean).filter(Boolean);
const all = (css) => [...document.querySelectorAll(css)].filter(visible);
const BUTTONS = "button, a[href], summary, [role=button], [role=tab], input[type=checkbox], input[type=radio]";
const FIELDS = "input:not([type=checkbox]):not([type=radio]), textarea, select";
const find = (css, name) => {
  const els = all(css).filter((e) => !e.disabled);
  const exact = els.filter((e) => labels(e).includes(name));
  return exact.length ? exact : els.filter((e) => labels(e).some((l) => l.includes(name)));
};
"""


class StepError(Exception):
    pass


class Page:
    """The few WebDriver commands the steps need."""

    def __init__(self, driver_url: str, timeout: float):
        self.url, self.timeout = driver_url, timeout

    def call(self, method: str, path: str, body: dict | None = None):
        req = urllib.request.Request(
            self.url + path, method=method, data=None if body is None else json.dumps(body).encode(),
            headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as res:
                return json.load(res)["value"]
        except urllib.error.HTTPError as e:
            value = json.load(e)["value"]
            raise StepError(f"WebDriver: {value.get('error')}: {value.get('message')}") from None

    def start(self, app: Path) -> None:
        options = {"webkitgtk:browserOptions": {"binary": str(app), "args": []}}
        session = self.call("POST", "/session", {"capabilities": {"alwaysMatch": options}})
        self.url += f"/session/{session['sessionId']}"

    def js(self, script: str, *args):
        return self.call("POST", "/execute/sync", {"script": JS_LIB + script, "args": list(args)})

    def until(self, what: str, probe):
        """Polls `probe` until it returns something truthy."""
        end = time.monotonic() + self.timeout
        while True:
            found = probe()
            if found:
                return found
            if time.monotonic() > end:
                raise StepError(f"timed out after {self.timeout:g} s waiting for {what}")
            time.sleep(0.1)

    def find(self, kind: str, name: str) -> str:
        found = self.until(f"{kind.lower()} {name!r}", lambda: self.js(f"return find({kind}, arguments[0]);", name))
        if len(found) > 1:
            raise StepError(f"{name!r} matches {len(found)} elements, give a more exact label")
        return found[0][ELEMENT]

    def click(self, name: str) -> None:
        self.call("POST", f"/element/{self.find('BUTTONS', name)}/click", {})

    def fill(self, value: str) -> None:
        label, sep, text = value.partition("=")
        if not sep:
            raise StepError(f"--fill needs LABEL=TEXT, got {value!r}")
        field = self.find("FIELDS", label)
        self.call("POST", f"/element/{field}/clear", {})
        self.call("POST", f"/element/{field}/value", {"text": text})

    def wait_text(self, text: str) -> None:
        self.until(f"text {text!r}", lambda: self.js("return clean(document.body.innerText).includes(arguments[0]);", text))

    def wait_video(self, seconds: str) -> None:
        def probe():
            video = self.js("""
                const v = document.querySelector("video");
                return v && { time: v.currentTime, paused: v.paused, width: v.videoWidth, height: v.videoHeight,
                              error: v.error && (v.error.message || `code ${v.error.code}`) };""")
            if video and video["error"]:
                raise StepError(f"the video failed to play: {video['error']}")
            return video if video and not video["paused"] and video["time"] >= float(seconds) else None

        v = self.until(f"a video playing past {seconds} s", probe)
        print(f"video: playing at {v['time']:.2f} s, {v['width']}x{v['height']}")

    def describe(self) -> None:
        """Prints what the next run could act on."""
        for kind in ("BUTTONS", "FIELDS"):
            print(f"{kind.lower()}: {json.dumps(self.js(f'return all({kind}).map((e) => labels(e)[0] || e.tagName);'), ensure_ascii=False)}")


def xwd_to_png(xwd: bytes) -> bytes:
    """Converts Xvfb's framebuffer file (XWD, 32 bits per pixel, BGRX) to a PNG."""
    header = struct.unpack(">25I", xwd[:100])
    header_size, width, height = header[0], header[4], header[5]
    bits_per_pixel, stride, colors = header[11], header[12], header[19]
    if bits_per_pixel != 32:
        raise StepError(f"unexpected framebuffer format: {bits_per_pixel} bits per pixel")
    start = header_size + colors * 12
    rows = bytearray()
    for y in range(height):
        line = xwd[start + y * stride:][:width * 4]
        rgb = bytearray(width * 3)
        rgb[0::3], rgb[1::3], rgb[2::3] = line[2::4], line[1::4], line[0::4]
        rows += b"\0" + rgb

    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(bytes(rows))) + chunk(b"IEND", b""))


def screenshot(screen_dir: str, out: Path) -> None:
    # Not WebDriver's screenshot command: it waits for a repaint, which a still page never does.
    time.sleep(0.3)  # let the last change reach the screen
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(xwd_to_png(Path(screen_dir, "Xvfb_screen0").read_bytes()))
    print(f"screenshot: {out}")


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def start_screen(size: str, screen_dir: str, log) -> tuple[subprocess.Popen, str]:
    # High numbers: never shadow the user's own display. No unix socket file: WSL mounts
    # /tmp/.X11-unix read-only, and the abstract socket is enough.
    for number in range(90, 120):
        ready, ready_w = os.pipe()
        xvfb = subprocess.Popen(
            ["Xvfb", f":{number}", "-screen", "0", f"{size}x24", "-fbdir", screen_dir,
             "-dpi", "96",  # Xvfb's default of 100 makes WebKit zoom the page, and the driver's clicks then miss
             "-nolisten", "unix", "-nolisten", "tcp", "-displayfd", str(ready_w)],
            pass_fds=[ready_w], stdout=log, stderr=log, start_new_session=True)
        os.close(ready_w)
        with os.fdopen(ready) as pipe:
            if pipe.readline().strip():  # empty when Xvfb exits, e.g. the number is taken
                return xvfb, f":{number}"
        xvfb.wait()
    raise StepError("Xvfb did not start")


def app_env(display: str, home: str) -> dict[str, str]:
    env = {k: v for k, v in os.environ.items() if k != "WAYLAND_DISPLAY"}
    return env | {
        "DISPLAY": display,
        "GDK_BACKEND": "x11",
        "TAURI_WEBVIEW_AUTOMATION": "true",  # lets WebKitWebDriver control the webview
        "NO_AT_BRIDGE": "1",
        "PULSE_SERVER": "unix:/nonexistent",  # no sound on the user's speakers
        "DOKKODI_API_PORT": str(free_port()),  # an app may already be running
        # A fresh profile each run: no saved source, no installed plugin, and the user's stay untouched.
        "XDG_DATA_HOME": f"{home}/data",
        "XDG_CONFIG_HOME": f"{home}/config",
        "XDG_CACHE_HOME": f"{home}/cache",
    }


def stop(process: subprocess.Popen) -> None:
    # The whole group: the driver's children are the app and its web processes.
    try:
        os.killpg(process.pid, signal.SIGTERM)
        process.wait(timeout=5)
    except subprocess.TimeoutExpired:
        os.killpg(process.pid, signal.SIGKILL)
        process.wait()
    except ProcessLookupError:
        pass


def run(args: argparse.Namespace, home: str, log) -> None:
    processes: list[subprocess.Popen] = []
    try:
        xvfb, display = start_screen(args.size, home, log)
        processes.append(xvfb)
        port = free_port()
        processes.append(subprocess.Popen(
            ["WebKitWebDriver", f"--port={port}"], env=app_env(display, home), stdout=log, stderr=log, start_new_session=True))
        page = Page(f"http://127.0.0.1:{port}", args.timeout)

        def driver_up():
            try:
                return page.call("GET", "/status")
            except OSError:
                return None

        page.until("WebKitWebDriver", driver_up)
        page.start(args.app)
        try:
            width, height = map(int, args.size.split("x"))
            page.call("POST", "/window/rect", {"x": 0, "y": 0, "width": width, "height": height})
            page.until("the page", lambda: page.js("return document.readyState === 'complete' && all('h1').length > 0;"))
            for step, value in args.steps:
                print(f"{step}: {value}")
                getattr(page, step)(value)
            screenshot(home, args.out)
        except (StepError, OSError):
            screenshot(home, args.out.with_name(f"{args.out.stem}-failed.png"))
            page.describe()
            raise
        page.describe()
    finally:
        for process in reversed(processes):
            stop(process)


class Step(argparse.Action):
    """Collects every step option in one list, to keep their order."""

    def __call__(self, parser, namespace, value, option_string=None):
        namespace.steps = [*namespace.steps, (self.dest, value)]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("out", type=Path, help="PNG file to write")
    parser.add_argument("--click", action=Step, metavar="LABEL", help="click a button or link by its text or aria-label")
    parser.add_argument("--fill", action=Step, metavar="LABEL=TEXT", help="replace the content of a field")
    parser.add_argument("--wait-text", action=Step, metavar="TEXT", help="wait until the page shows a text")
    parser.add_argument("--wait-video", action=Step, metavar="SECONDS", help="wait until a video has played that far")
    parser.add_argument("--size", default="1280x800", metavar="WxH", help="window size (default: %(default)s)")
    parser.add_argument("--timeout", type=float, default=20, help="seconds each step may wait (default: %(default)s)")
    parser.add_argument("--app", type=Path, default=APP, help="app binary (default: the debug build)")
    parser.set_defaults(steps=[])
    args = parser.parse_args()
    if not sys.platform.startswith("linux"):
        sys.exit("Linux only: WebKitWebDriver cannot drive the webviews of Windows and macOS")
    if not args.app.exists():
        sys.exit(f"{args.app} not found: run `just desktop-screenshot`, which builds it")

    # The app may still be writing to its profile while it stops.
    with tempfile.TemporaryDirectory(prefix="dokkodi-", ignore_cleanup_errors=True) as home, \
            tempfile.TemporaryFile("w+") as log:
        try:
            run(args, home, log)
        except (StepError, OSError) as e:
            log.seek(0)
            # Xvfb's keymap warnings start with ">".
            tail = [line for line in log if not line.startswith(">")][-20:]
            sys.exit(f"{''.join(tail)}error: {e}")


if __name__ == "__main__":
    main()
