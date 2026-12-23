"""Loads the REAL build (desktop/dist) in WebKitGTK with the CSP of tauri.conf.json and a fake Tauri backend,
then switches themes and takes screenshots (out_*.png). Needs: xvfb python3-gi python3-gi-cairo gir1.2-webkit2-4.1.
Usage: (cd desktop && npm run build) && xvfb-run -a python3 run_app_webkit.py
"""
import json, os, threading, http.server, socketserver, time
import gi
gi.require_version("Gtk", "3.0"); gi.require_version("WebKit2", "4.1")
from gi.repository import Gtk, WebKit2, GLib

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))  # repository root
CSP = json.load(open(f"{ROOT}/desktop/src-tauri/tauri.conf.json"))["app"]["security"]["csp"]
print("CSP in use:", CSP)

def plugin(name):
    d = f"{ROOT}/plugins/{name}"
    code = open(f"{d}/main.js").read() if os.path.exists(f"{d}/main.js") else ""
    return {"manifest": json.load(open(f"{d}/manifest.json")), "code": code}
PLUGINS = [plugin(n) for n in ["meteo", "horloge", "veille", "theme-salon-sombre", "theme-clair-contraste"]]

# What the fake Tauri backend answers (plugin_fetch stands for the Rust command)
def fake_backend():
    return """
    const PLUGINS = %s;
    // the user already accepted these plugins
    for (const p of PLUGINS) if (p.manifest.type !== 'theme') localStorage.setItem('granted:' + p.manifest.id,
      JSON.stringify({ permissions: p.manifest.permissions, hosts: (p.manifest.network||{}).hosts || [], slots: p.manifest.slots || [] }));
    window.__fetches = [];
    window.__TAURI_INTERNALS__ = {
      transformCallback: () => 0,
      invoke: async (cmd, args) => {
        if (cmd === 'list_plugins') return PLUGINS;
        if (cmd === 'sync_grants') return null;
        if (cmd === 'plugin_fetch') {
          window.__fetches.push(args.url);
          if (args.url.includes('geocoding')) return JSON.stringify({ results: [{ name: 'Paris', latitude: 48.85, longitude: 2.35 }] });
          return JSON.stringify({ current: { temperature_2m: 12.4, weather_code: 3 } });
        }
        return null;
      },
    };
    """ % json.dumps(PLUGINS)

class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=f"{ROOT}/desktop/dist", **k)
    def end_headers(self):
        self.send_header("Content-Security-Policy", CSP); super().end_headers()
    def log_message(self, *a): pass
socketserver.TCPServer.allow_reuse_address = True
threading.Thread(target=socketserver.ThreadingTCPServer(("127.0.0.1", 8126), H).serve_forever, daemon=True).start()

win = Gtk.OffscreenWindow(); win.set_default_size(1100, 900)
ucm = WebKit2.UserContentManager()
ucm.add_script(WebKit2.UserScript(fake_backend(), WebKit2.UserContentInjectedFrames.ALL_FRAMES, WebKit2.UserScriptInjectionTime.START, None, None))
wv = WebKit2.WebView.new_with_user_content_manager(ucm)
wv.set_size_request(1100, 900); win.add(wv); win.show_all()
console = []
wv.get_settings().set_enable_write_console_messages_to_stdout(False)

def js(code, cb): wv.evaluate_javascript(code, -1, None, None, None, lambda s, r, _: cb(json.loads(s.evaluate_javascript_finish(r).to_string())), None)
PROBE = """JSON.stringify({
  header: (document.querySelector('header')||{}).innerText || '',
  main: (document.querySelector('main')||{}).innerText || '',
  footer: (document.querySelector('footer')||{}).innerText || '',
  bodyBg: getComputedStyle(document.body).backgroundColor,
  bodyColor: getComputedStyle(document.body).color,
  font: getComputedStyle(document.documentElement).fontFamily.slice(0, 40),
  fontSize: getComputedStyle(document.documentElement).fontSize,
  homeCols: (document.querySelector('[data-slot-name="home.main"]')||{className:''}).className,
  errors: Array.from(document.querySelectorAll('[role=status] p')).map(p => p.innerText),
  fetches: window.__fetches })"""

def snapshot(path, then):
    def done(src, res, _):
        src.get_snapshot_finish(res).write_to_png(path); then()
    wv.get_snapshot(WebKit2.SnapshotRegion.VISIBLE, WebKit2.SnapshotOptions.NONE, None, done, None)

def report(label, d):
    print(f"\n--- {label}")
    print("  header :", d["header"].replace("\n", " | "))
    print("  body bg:", d["bodyBg"], " text:", d["bodyColor"])
    print("  font   :", d["font"], " size:", d["fontSize"])
    print("  home   :", d["homeCols"])
    print("  errors :", d["errors"] or "none", " fetched hosts:", sorted({u.split('/')[2] for u in d["fetches"]}))

STEPS = [("default theme", None, os.path.join(HERE, "out_default.png")), ("Salon sombre", "Salon sombre", os.path.join(HERE, "out_dark.png")), ("Clair contrasté", "Clair contrasté", os.path.join(HERE, "out_light.png")), ("back to default", "Thème par défaut", os.path.join(HERE, "out_back.png"))]

def step(i):
    if i >= len(STEPS): Gtk.main_quit(); return
    label, theme, png = STEPS[i]
    def after_click(_):
        def probe_later():
            js(PROBE, lambda d: (report(label, d), snapshot(png, lambda: step(i + 1))))
            return False
        GLib.timeout_add(700, probe_later)
    if theme is None:
        # wait for the plugins to have drawn
        t0 = time.time()
        def wait():
            def got(d):
                if "12 °C" in d["header"] or time.time() - t0 > 20: after_click(None)
                else: GLib.timeout_add(300, wait)
            js(PROBE, got); return False
        wait()
    else:
        click = "(() => { const li = [...document.querySelectorAll('li')].find(l => l.innerText.includes(%s)); [...li.querySelectorAll('button')].find(b => b.innerText.startsWith('Util')).click(); return JSON.stringify(true); })()" % json.dumps(theme)
        js(click, after_click)

wv.load_uri("http://127.0.0.1:8126/index.html")
GLib.timeout_add(1500, lambda: (step(0), False)[1])
GLib.timeout_add(60000, Gtk.main_quit)
Gtk.main()
