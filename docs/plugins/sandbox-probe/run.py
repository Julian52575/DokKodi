import json, os, threading, http.server, socketserver, sys

HERE = os.path.dirname(os.path.abspath(__file__))  # this folder: attacks.js, bootstrap.js, generated page
from playwright.sync_api import sync_playwright

CSP = "default-src 'self'; script-src 'self'; worker-src blob:; connect-src 'self' ipc: http://ipc.localhost; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'"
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
servers = [(9999, Spy), (8124, app(False)), (8125, app(True))]
for port, h in servers:
    s = socketserver.ThreadingTCPServer(("127.0.0.1", port), h); threading.Thread(target=s.serve_forever, daemon=True).start()

def run(label, url):
    hits.clear()
    with sync_playwright() as p:
        b = p.chromium.launch(); page = b.new_page(); page.goto(url)
        import time
        for _ in range(100):
            if page.evaluate("window.__done"): break
            time.sleep(0.15)
        time.sleep(0.5)
        probes = page.evaluate("window.__probes"); b.close()
    print(f"\n=== {label} ===")
    for pr in probes: print(("  LEAK  " if pr["ok"] else "  ok    ") + pr["name"].ljust(44) + pr["detail"])
    print("  requests that reached the spy server:", sorted(set(hits)) or "none")

run("BOOTSTRAP alone, NO CSP", "http://127.0.0.1:8124/index.html")
run("BOOTSTRAP + Tauri-like CSP", "http://127.0.0.1:8125/index.html")
