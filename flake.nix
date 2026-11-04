{
  description = "DokKodi dev environment: Nix + Just, Tauri desktop app and Expo Android app";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-25.05";
  # Newest prebuilt packages, for the tools with no official binary release
  # (see nix/openssl.nix, nix/curl.nix).
  inputs.nixpkgs-unstable.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

  outputs = { self, nixpkgs, nixpkgs-unstable }:
    let
      systems = [ "x86_64-linux" "aarch64-linux" "x86_64-darwin" "aarch64-darwin" ];
      forAllSystems = f:
        nixpkgs.lib.genAttrs systems (system:
          f nixpkgs.legacyPackages.${system}
            # unstable no longer supports Intel Macs; nix/ falls back to stable there
            (if system == "x86_64-darwin" then null else nixpkgs-unstable.legacyPackages.${system}));
    in
    {
      devShells = forAllSystems (pkgs: unstable:
        let
          gstPlugins = pkgs.lib.optionals pkgs.stdenv.isLinux (with pkgs.gst_all_1; [
            gst-plugins-base
            gst-plugins-good
            gst-plugins-bad
            gst-libav
          ]);
        in {
        default = pkgs.mkShell {
          # Pinned tools first, so they win on PATH over any nixpkgs copy.
          packages = import ./nix/tools.nix { inherit pkgs unstable; } ++ (with pkgs; [
            pkg-config
          ] ++ lib.optionals stdenv.isLinux [
            # Tauri's Linux system libraries: upstream ships no binaries
            webkitgtk_4_1
            gtk3
            libsoup_3
            librsvg
            glib
            openssl
            nspr
          ] ++ gstPlugins);

          # WebKitGTK loads these at runtime to play <video>; without them nothing plays.
          GST_PLUGIN_SYSTEM_PATH_1_0 = pkgs.lib.optionalString pkgs.stdenv.isLinux
            (pkgs.lib.makeSearchPathOutput "lib" "lib/gstreamer-1.0" gstPlugins);

          # The Tauri binary links GTK and WebKit dynamically; point the loader
          # at them so `cargo run` works on hosts that are not NixOS.
          LD_LIBRARY_PATH = pkgs.lib.optionalString pkgs.stdenv.isLinux
            (pkgs.lib.makeLibraryPath (with pkgs; [
              webkitgtk_4_1 gtk3 libsoup_3 librsvg glib openssl
              cairo pango gdk-pixbuf harfbuzz atk dbus
              # React Native DevTools is a prebuilt Electron binary
              nss nspr alsa-lib cups expat libdrm libgbm libxkbcommon
              xorg.libX11 xorg.libXcomposite xorg.libXdamage xorg.libXext
              xorg.libXfixes xorg.libXrandr xorg.libxcb
            ]));

          shellHook = pkgs.lib.optionalString pkgs.stdenv.isLinux ''
            # --- WSL graphics --------------------------------------------
            # WSL has no /dev/dri and Nix's WebKit ignores the host's EGL
            # drivers, so the page process aborts; render with Nix's Mesa on
            # the CPU (docs/troubleshooting/desktop/wsl-egl.md).
            if [ -n "''${WSL_DISTRO_NAME:-}" ] || grep -qi microsoft /proc/version 2>/dev/null; then
              export __EGL_VENDOR_LIBRARY_DIRS=${pkgs.mesa}/share/glvnd/egl_vendor.d
              export LD_LIBRARY_PATH=${pkgs.libglvnd}/lib''${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}
              export LIBGL_ALWAYS_SOFTWARE=1 WEBKIT_DISABLE_DMABUF_RENDERER=1
            fi
          '' + ''
            # --- .env ----------------------------------------------------
            if [ ! -e .env ] && [ -f .env.example ]; then
              cp .env.example .env && echo "env: created .env from .env.example"
            fi
            # Carry over variables added to .env.example since .env was made.
            if [ -f .env ] && [ -f .env.example ]; then
              for key in $(sed -nE 's/^([A-Za-z_][A-Za-z0-9_]*)=.*/\1/p' .env.example); do
                if ! grep -qE "^$key=" .env; then
                  grep -E "^$key=" .env.example >> .env
                  echo "env: added $key from .env.example"
                fi
              done
            fi
            # Any value starting with `change-me-` is a placeholder secret:
            # replace it once, so re-entering the shell never rotates it.
            if [ -f .env ] && command -v openssl >/dev/null 2>&1; then
              for key in $(sed -nE 's/^([A-Za-z_][A-Za-z0-9_]*)="?change-me-.*/\1/p' .env); do
                # -i.bak: works with both GNU and BSD (macOS) sed
                sed -i.bak "s|^$key=.*|$key=$(openssl rand -hex 32)|" .env && rm -f .env.bak
                echo "env: generated $key (openssl rand -hex 32)"
              done
            fi
            if [ -f .env ]; then
              set -a
              . ./.env
              set +a
            fi

            # --- host compiler paths -------------------------------------
            # A host CPATH (e.g. /usr/include from ~/.bashrc) leaks the host's
            # glibc headers into every compiler, and the Android NDK's clang
            # then fails on them (`bits/wordsize.h` not found).
            unset CPATH C_INCLUDE_PATH CPLUS_INCLUDE_PATH OBJC_INCLUDE_PATH LIBRARY_PATH

            # --- Android SDK ---------------------------------------------
            # Installed outside the Nix store (it is large) on the first
            # interactive entry, once you have accepted Google's licences;
            # skipped when present. Set ANDROID_SDK_INSTALL=0 in .env to opt out.
            : "''${ANDROID_HOME:=$HOME/Android/Sdk}"
            export ANDROID_HOME
            export PATH="$ANDROID_HOME/platform-tools:$PATH"
            if [ ! -d "$ANDROID_HOME/platform-tools" ] && [ "''${ANDROID_SDK_INSTALL:-1}" != 0 ]; then
              if [ -t 0 ] && [ -t 1 ]; then
                echo "android: no SDK at $ANDROID_HOME. Installing it means accepting Google's licences:"
                echo "           https://developer.android.com/studio/terms"
                echo "           (sdkmanager --licenses lists the others; read them with it first if you prefer)"
                read -r -p "android: accept them and install the SDK? [y/N] " android_answer
                case "$android_answer" in
                  [yY]*)
                    mkdir -p "$ANDROID_HOME"
                    yes | sdkmanager --sdk_root="$ANDROID_HOME" --licenses >/dev/null \
                      && sdkmanager --sdk_root="$ANDROID_HOME" "platform-tools" \
                      || echo "android: SDK install did not finish; re-enter the shell to retry" >&2 ;;
                  *) echo "android: skipped; re-enter the shell to be asked again (ANDROID_SDK_INSTALL=0 stops the question)" ;;
                esac
              else
                echo "android: no SDK at $ANDROID_HOME -- enter 'nix develop' in a terminal to install it" >&2
              fi
            fi

            # --- disk usage ----------------------------------------------
            # The store grows unbounded: warn past 10 GiB. Sum the sizes Nix
            # already recorded (~3s); `du` walks every file (~30s on WSL2).
            nix_bytes=$(nix path-info --all --json 2>/dev/null | jq '(.info // .) | [.[].narSize] | add' 2>/dev/null)
            if [ "''${nix_bytes:-0}" -ge 10737418240 ] 2>/dev/null; then
              echo "nix: warning -- /nix/store is $((nix_bytes / 1073741824)) GiB; reclaim with 'nix-collect-garbage -d'" >&2
            fi

            # --- Conventional Commits hook ------------------------------
            # Point git at the in-repo hooks so `.githooks/commit-msg` runs
            # (git's default .git/hooks/ is not version-controlled); it execs
            # `.githooks/check-conventional-commit-msg`. Local feedback only --
            # the enforced gate is the PR-title check in
            # .github/workflows/check-conventional-commit-pr-title.yml.
            if git rev-parse --is-inside-work-tree >/dev/null 2>&1 \
               && [ "$(git config --local core.hooksPath 2>/dev/null || true)" != ".githooks" ]; then
              git config --local core.hooksPath .githooks
              echo "git: commit-msg hook enabled (.githooks -- Conventional Commits)"
            fi

            echo "dev shell ready -- run 'just' to see available commands. Using node $(node --version), $(rustc --version)" | lolcat
          '';
        };
      });
    };
}
