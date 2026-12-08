# WSL: the desktop window stays blank, then the app quits

**Error:** `just desktop-dev` prints
`Could not create default EGL display: EGL_BAD_PARAMETER. Aborting...`; the
window stays blank, then the app exits with
`The web page process stopped (Crashed); quitting.`

**Occurrences:** 2026-12-08 (WSL2, WSLg, WebKitGTK 4.1 from Nix).

**Cause:** WebKitGTK renders the page in a child process that needs an EGL
display. WSL gives Linux no GPU device (`/dev/dri` is missing), and Nix's
WebKit does not look for the host's EGL drivers in `/usr`, so the child finds
none and aborts.

**Solution:** `nix develop` handles it: on WSL its shell hook points WebKit at
Nix's own Mesa and renders on the CPU (llvmpipe):

```bash
export __EGL_VENDOR_LIBRARY_DIRS=<mesa>/share/glvnd/egl_vendor.d
export LD_LIBRARY_PATH=<libglvnd>/lib:$LD_LIBRARY_PATH
export LIBGL_ALWAYS_SOFTWARE=1 WEBKIT_DISABLE_DMABUF_RENDERER=1
```

If it still happens, check that the shell is the repo's (`echo
$__EGL_VENDOR_LIBRARY_DIRS` is set) and re-enter it after a `nix flake update`,
so Mesa and WebKit come from the same nixpkgs. Rendering on the CPU is slower;
it is enough for development.

Before 2026-12-08 the crash took 30-40 s to be reported, because WSL wrote a
~5.6 GB core dump per crash to
`C:\Users\<you>\AppData\Local\Temp\wsl-crashes\` (up to 10 kept). The app now
skips core dumps (`DOKKODI_CORE_DUMP_LIMIT=1` in `desktop/.env`); delete any
old dumps there by hand.
