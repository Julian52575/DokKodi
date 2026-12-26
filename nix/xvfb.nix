# Xvfb, the virtual screen of scripts/desktop_screenshot.py (Linux only).
# Upstream publishes source only. The newest prebuilt build is
# nixpkgs-unstable's, downloaded from cache.nixos.org, never compiled here. The
# version is asserted so a `nix flake update` that moves it fails loudly.
# Bump: `nix flake update nixpkgs-unstable`, then the version below.
{ unstable, ... }:
let version = "21.1.24"; in
assert unstable.xvfb.version == version; unstable.xvfb
