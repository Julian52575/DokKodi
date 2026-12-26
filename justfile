set dotenv-load := true
set shell := ["bash", "-eu", "-c"]
export NAS_PORT := env("NAS_PORT", "8200")

# List available recipes
default:
    @just --list

#### Setup

# Install the dependencies of both apps from their lockfiles
install:
    cd desktop && npm ci
    cd mobile && npm ci

# (internal) install each app's dependencies when node_modules is missing
_deps:
    [ -d desktop/node_modules ] || (cd desktop && npm ci)
    [ -d mobile/node_modules ] || (cd mobile && npm ci)

#### Run

# Run both apps: the desktop window and the Expo dev server (Ctrl-C stops both)
[parallel]
dev: desktop-dev mobile-start

#### Desktop (Tauri)

# Run the desktop app with hot reload
desktop-dev: _deps
    cd desktop && npm run tauri dev

# Build the desktop installers into desktop/src-tauri/target/release/bundle
desktop-build:
    cd desktop && npm run tauri build

# Lint, test (with coverage) and build the desktop app, then fmt, clippy and test the Rust crate
desktop-check:
    cd desktop && npm run lint && npm test && npm run build
    cd desktop/src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test

# Test the Rust crate and write its coverage to desktop/src-tauri/coverage/lcov.info (paths relative to the repo, for SonarQube)
desktop-rust-coverage:
    mkdir -p desktop/src-tauri/coverage
    cd desktop/src-tauri && cargo llvm-cov --locked --lcov --output-path coverage/lcov.info
    sed -i.bak "s|^SF:$PWD/|SF:|" desktop/src-tauri/coverage/lcov.info && rm desktop/src-tauri/coverage/lcov.info.bak
    cd desktop/src-tauri && cargo llvm-cov report --summary-only

# Build the app, run it headlessly and save a screenshot, e.g. `just desktop-screenshot out.png --click "Extensions et appairage"` (Linux)
[positional-arguments]
desktop-screenshot *args: _desktop-debug
    python3 scripts/desktop_screenshot.py "$@"

# Test the scripts of scripts/, against the real app for the screenshot tool
scripts-check: _desktop-debug
    python3 -m unittest discover -s scripts -v

# (internal) build a debug app with the page embedded: it needs no dev server
_desktop-debug: _deps
    cd desktop && npm run tauri build -- --debug --no-bundle

# Pack every plugin of plugins/ into plugins/dist/<name>.epkg (+ SHA256SUMS)
plugins-pack:
    python3 scripts/pack_plugins.py

# Create a plugin from a template: `just plugin-new my-plugin widget` (types: widget, source, metadata, theme)
plugin-new name type="widget":
    python3 scripts/new_plugin.py "{{name}}" --type "{{type}}"

# Check every plugin of plugins/: manifest, code and types (the same checks an editor shows)
plugins-check: _deps
    cd desktop && npx vitest run src/plugins/repo.test.ts src/plugins/epikodi-types.test.ts

#### Mobile (Expo, Android)

# Start the Expo dev server
mobile-start: _deps
    cd mobile && npm run start

# Build and run the app on a connected device or emulator
mobile-android: _deps
    cd mobile && npm run android

# Generate the native Android project in mobile/android (git-ignored)
mobile-prebuild: _deps
    cd mobile && npx expo prebuild --platform android

# Build a release APK for one CPU architecture (a local build is ~4x cheaper than CI's universal APK)
mobile-apk abi="arm64-v8a": mobile-prebuild
    cd mobile/android && ./gradlew assembleRelease --no-daemon --console=plain -x lint -PreactNativeArchitectures={{abi}}

# Lint, type-check and test (with coverage) the mobile app
mobile-check:
    cd mobile && npm run lint && npx tsc --noEmit && npm test

#### NAS (local dev media server: SMB + NFS + DLNA)

# Build and start the NAS, serving nas/assets (the folder is mounted, so new files appear live)
nas-up:
    mkdir -p nas/assets
    docker build -t dokkodi-nas nas
    docker rm -f dokkodi-nas > /dev/null 2>&1 || true
    docker run -d --init --name dokkodi-nas -e NAS_PORT -p 1445:445 -p 2049:2049 -p $NAS_PORT:$NAS_PORT -v "$PWD/nas/assets:/srv/assets" dokkodi-nas
    @echo "NAS up: smb://localhost:1445/assets | nfs localhost:/srv/assets (port=2049,mountport=2049) | dlna http://127.0.0.1:$NAS_PORT"

# Stop the NAS container (keeps the container and image)
nas-down:
    docker stop dokkodi-nas

# Remove the NAS container and image (nas/assets is untouched)
nas-rm:
    docker rm -f dokkodi-nas
    docker rmi dokkodi-nas

#### Everything

# Run every check, as CI does
ci: desktop-check mobile-check scripts-check lint-workflows

#### Lint

# Lint every workflow: syntax + shellcheck, security audit, schema
lint-workflows:
    actionlint
    zizmor .github/
    check-jsonschema --builtin-schema vendor.github-workflows .github/workflows/*.yml
