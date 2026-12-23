# Sandbox probe

Tools that run a **hostile plugin** and the **real build** in real browser engines, to measure what the
isolation really holds. They are manual tools (they need a browser and system packages), not part of the CI.

Generate the bootstrap that the app injects in every plugin Worker:

```bash
cd desktop && node --experimental-strip-types -e \
  "import('./src/plugins/sandbox.ts').then(m=>require('fs').writeFileSync('../docs/plugins/sandbox-probe/bootstrap.js', m.BOOTSTRAP))"
cd ../docs/plugins/sandbox-probe
```

| Script | Engine | What it does |
| ------ | ------ | ------------ |
| `run.py` | Chromium (WebView2 on Windows) | ~25 attacks from `attacks.js` + a spy server that records every request that gets out. Needs `pip install playwright && playwright install chromium` |
| `run_webkit.py` | **WebKitGTK** (Tauri on Linux) | same attacks. Needs `apt install xvfb python3-gi gir1.2-webkit2-4.1`, run with `xvfb-run -a python3 run_webkit.py` |
| `run_app_webkit.py` | **WebKitGTK** | loads `desktop/dist` with the CSP of `tauri.conf.json` and a fake Tauri backend: plugins start, draw in their slots, only `plugin_fetch` reaches the network, themes switch (screenshots `out_*.png`). Also needs `python3-gi-cairo`; build the front first |

Expected: no `LEAK` line with the CSP, and `import()` as the only leak without it.
Last results (Chromium 157, WebKitGTK 2.52.6): see `docs/plugins/README.md`, section *Measured, not assumed*.
