# Sonde de la sandbox

Des outils qui lancent un **plugin hostile** et le **vrai build** dans de vrais
moteurs de navigateur, pour mesurer ce que l'isolation tient réellement. Ce
sont des outils manuels (ils demandent un navigateur et des paquets système),
hors de la CI.

Générez le code d'amorçage que l'app injecte dans le Worker de chaque plugin :

```bash
cd desktop && node --experimental-strip-types -e \
  "import('./src/plugins/sandbox.ts').then(m=>require('fs').writeFileSync('../docs/plugins/sandbox-probe/bootstrap.js', m.BOOTSTRAP))"
cd ../docs/plugins/sandbox-probe
```

| Script | Moteur | Ce qu'il fait |
| ------ | ------ | ------------- |
| `run.py` | Chromium (WebView2 sous Windows) | ~25 attaques de `attacks.js` + un serveur espion qui enregistre chaque requête sortie. Demande `pip install playwright && playwright install chromium` |
| `run_webkit.py` | **WebKitGTK** (Tauri sous Linux) | les mêmes attaques. Demande `apt install xvfb python3-gi gir1.2-webkit2-4.1` ; se lance avec `xvfb-run -a python3 run_webkit.py` |
| `run_app_webkit.py` | **WebKitGTK** | charge `desktop/dist` avec la CSP de `tauri.conf.json` et un faux backend Tauri : les plugins démarrent et dessinent dans leurs slots, seul `plugin_fetch` atteint le réseau, les thèmes changent (captures `out_*.png`). Demande aussi `python3-gi-cairo` ; construisez d'abord l'interface |

Attendu : aucune ligne `LEAK` avec la CSP, et `import()` comme seule fuite sans
elle. Derniers résultats (Chromium 157, WebKitGTK 2.52.6) :
[Mesuré, pas supposé](../README.md#mesuré-pas-supposé).
