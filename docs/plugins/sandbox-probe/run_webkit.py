"""Runs attacks.js in WebKitGTK (the engine of Tauri on Linux). Needs: xvfb python3-gi gir1.2-webkit2-4.1.
Usage: xvfb-run -a python3 run_webkit.py   (generate bootstrap.js first, see README.md)
"""
import json, os, threading, http.server, socketserver, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))  # attacks.js, bootstrap.js, generated page
import gi
gi.require_version("Gtk", "3.0"); gi.require_version("WebKit2", "4.1")
from gi.repository import Gtk, WebKit2, GLib

CSP = "default-src 'self'; script-src 'self'; worker-src blob:; connect-src 'self' ipc: http://ipc.localhost; img-src 'self' data:; style-src 'self' 'unsafe-inline'"
hits = []
class Spy(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        hits.append(self.path); self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", "*"); self.send_header("Content-Type", "text/javascript"); self.end_headers(); self.wfile.write(b"0")
    do_POST = do_GET
    def log_message(self, *a): pass
def app(csp):
    class H(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **k): super().__init__(*a, directory=HERE, **k)
        def end_headers(self):
            if csp: self.send_header("Content-Security-Policy", CSP)
            super().end_headers()
        def log_message(self, *a): pass
    return H
open(os.path.join(HERE, "index.html"),"w").write('<!doctype html><script src="/page.js"></script>')
open(os.path.join(HERE, "page.js"),"w").write('''
window.__probes = []; window.__done = false;
(async () => {
  const [boot, attacks] = await Promise.all(["/bootstrap.js", "/attacks.js"].map((u) => fetch(u).then((r) => r.text())));
  const w = new Worker(URL.createObjectURL(new Blob([boot, "\\n", attacks])));
  w.onmessage = (e) => { if (e.data.type === "probe") window.__probes.push(e.data); if (e.data.type === "done") window.__done = true; };
  w.onerror = (e) => { window.__probes.push({ name: "WORKER ERROR", ok: false, detail: e.message }); window.__done = true; };
})();
''')

socketserver.TCPServer.allow_reuse_address = True
for port, h in [(9999, Spy), (8124, app(False)), (8125, app(True))]:
    threading.Thread(target=socketserver.ThreadingTCPServer(("127.0.0.1", port), h).serve_forever, daemon=True).start()

def run(label, url):
    hits.clear(); out = {}
    win = Gtk.OffscreenWindow(); wv = WebKit2.WebView(); win.add(wv); win.show_all(); wv.load_uri(url)
    started = time.time()
    def done(src, res, _):
        try:
            data = json.loads(src.evaluate_javascript_finish(res).to_string())
        except Exception as e:
            data = {"done": False, "err": str(e)}
        if data.get("done") or time.time() - started > 25:
            out.update(data); GLib.timeout_add(800, Gtk.main_quit)   # leave time for late requests
        else:
            GLib.timeout_add(250, poll)
    def poll():
        wv.evaluate_javascript("JSON.stringify({done: window.__done === true, probes: window.__probes || []})", -1, None, None, None, done, None)
        return False
    GLib.timeout_add(500, poll); Gtk.main(); win.destroy()
    print(f"\n=== {label} ===")
    for pr in out.get("probes", []): print(("  LEAK  " if pr["ok"] else "  ok    ") + pr["name"].ljust(44) + pr["detail"])
    if not out.get("done"): print("  (did not finish)", out)
    print("  requests that reached the spy server:", sorted(set(hits)) or "none")

print("WebKitGTK", WebKit2.get_major_version(), WebKit2.get_minor_version(), WebKit2.get_micro_version())
run("WebKitGTK: BOOTSTRAP alone, NO CSP", "http://127.0.0.1:8124/index.html")
run("WebKitGTK: BOOTSTRAP + Tauri-like CSP", "http://127.0.0.1:8125/index.html")
