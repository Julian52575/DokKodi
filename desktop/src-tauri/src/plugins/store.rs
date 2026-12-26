//! On-disk plugin storage: install from a zip, list, uninstall.
//! No Tauri types here, so everything can be unit-tested.

use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
};

use serde_json::{Value, json};

const MANIFEST: &str = "manifest.json";
const ENTRY: &str = "main.js";
const ALLOWED: [&str; 3] = [MANIFEST, ENTRY, "icon.png"];
// Per-file cap, measured on the bytes actually read (a zip header can lie).
const MAX_FILE: u64 = 5_000_000;
const REQUIRED_STRINGS: [&str; 6] = ["id", "name", "version", "author", "description", "type"];

pub fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && !id.starts_with('.')
        && !id.contains("..")
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
}

/// Checks the manifest shape and returns the plugin id.
fn validate_manifest(m: &Value) -> Result<String, String> {
    for key in REQUIRED_STRINGS {
        match m[key].as_str() {
            Some(s) if !s.trim().is_empty() => {}
            _ => return Err(format!("manifeste invalide : « {key} » manquant")),
        }
    }
    let perms = m["permissions"]
        .as_array()
        .ok_or("manifeste invalide : « permissions » doit être une liste")?;
    if !perms.iter().all(Value::is_string) {
        return Err("manifeste invalide : « permissions » doit contenir des textes".into());
    }
    let id = m["id"].as_str().unwrap_or_default();
    if !valid_id(id) {
        return Err("id invalide".into());
    }
    Ok(id.to_string())
}

fn read_limited(reader: impl Read, what: &str) -> Result<Vec<u8>, String> {
    let mut buf = Vec::new();
    reader
        .take(MAX_FILE + 1)
        .read_to_end(&mut buf)
        .map_err(|e| e.to_string())?;
    if buf.len() as u64 > MAX_FILE {
        return Err(format!("{what} trop gros"));
    }
    Ok(buf)
}

/// Reads and validates `manifest.json` of an opened package. Returns the manifest and its id.
fn read_zip_manifest(zip: &mut zip::ZipArchive<fs::File>) -> Result<(Value, String), String> {
    let entry = zip
        .by_name(MANIFEST)
        .map_err(|_| format!("{MANIFEST} manquant"))?;
    let bytes = read_limited(entry, MANIFEST)?;
    let manifest: Value =
        serde_json::from_slice(&bytes).map_err(|e| format!("manifeste invalide : {e}"))?;
    let id = validate_manifest(&manifest)?;
    Ok((manifest, id))
}

/// Themes are pure data (colors, fonts…): they ship no code.
fn needs_code(manifest: &Value) -> bool {
    manifest["type"] != "theme"
}

/// Unzips a `.epkg` into `root/<id>` and returns its manifest.
/// The previous version is replaced only once the new one is fully written.
pub fn install_from_zip(zip_path: &Path, root: &Path) -> Result<Value, String> {
    let file = fs::File::open(zip_path).map_err(|e| e.to_string())?;
    let mut zip = zip::ZipArchive::new(file).map_err(|e| e.to_string())?;

    // Validate the manifest before extracting anything.
    let (manifest, id) = read_zip_manifest(&mut zip)?;

    fs::create_dir_all(root).map_err(|e| e.to_string())?;
    let staging = root.join(format!(".install-{id}"));
    if staging.exists() {
        fs::remove_dir_all(&staging).map_err(|e| e.to_string())?;
    }
    fs::create_dir_all(&staging).map_err(|e| e.to_string())?;

    let code_required = needs_code(&manifest);
    let result = extract_allowed(&mut zip, &staging).and_then(|()| {
        if !code_required || staging.join(ENTRY).is_file() {
            Ok(())
        } else {
            Err(format!("{ENTRY} manquant"))
        }
    });
    if let Err(e) = result {
        let _ = fs::remove_dir_all(&staging);
        return Err(e);
    }

    let dest = root.join(&id);
    if dest.exists() {
        fs::remove_dir_all(&dest).map_err(|e| e.to_string())?;
    }
    fs::rename(&staging, &dest).map_err(|e| e.to_string())?;
    Ok(manifest)
}

fn extract_allowed(zip: &mut zip::ZipArchive<fs::File>, dest: &Path) -> Result<(), String> {
    for i in 0..zip.len() {
        let entry = zip.by_index(i).map_err(|e| e.to_string())?;
        // `enclosed_name` refuses "../" and absolute paths (zip-slip).
        let Some(rel) = entry.enclosed_name() else {
            continue;
        };
        let name = rel.to_string_lossy().to_string();
        if entry.is_dir() || !ALLOWED.contains(&name.as_str()) {
            continue;
        }
        let bytes = read_limited(entry, &name)?;
        fs::write(dest.join(&name), bytes).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Installed plugins as `{ manifest, code }`. Broken folders are skipped.
pub fn list(root: &Path) -> Result<Vec<Value>, String> {
    if !root.exists() {
        return Ok(vec![]);
    }
    let mut out = vec![];
    for e in fs::read_dir(root).map_err(|e| e.to_string())? {
        let dir: PathBuf = e.map_err(|e| e.to_string())?.path();
        let hidden = dir
            .file_name()
            .is_some_and(|n| n.to_string_lossy().starts_with('.'));
        if hidden || !dir.is_dir() {
            continue;
        }
        let Ok(m) = fs::read_to_string(dir.join(MANIFEST)) else {
            continue;
        };
        let Ok(manifest) = serde_json::from_str::<Value>(&m) else {
            continue;
        };
        let code = fs::read_to_string(dir.join(ENTRY)).ok();
        let Some(code) = code.or_else(|| (!needs_code(&manifest)).then(String::new)) else {
            continue;
        };
        // The folder name must match the id, otherwise uninstall would miss it.
        let same_id = validate_manifest(&manifest)
            .is_ok_and(|id| dir.file_name().is_some_and(|n| n.to_string_lossy() == id));
        if same_id {
            out.push(json!({ "manifest": manifest, "code": code }));
        }
    }
    out.sort_by_key(|p| p["manifest"]["id"].as_str().unwrap_or_default().to_string());
    Ok(out)
}

/// Packages found in a folder (a "local catalog"), as `{ path, manifest }`. Nothing is installed.
pub fn catalog(dir: &Path) -> Result<Vec<Value>, String> {
    let mut out = vec![];
    for e in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let path = e.map_err(|e| e.to_string())?.path();
        if path.extension().is_none_or(|x| x != "epkg") {
            continue;
        }
        let Ok(file) = fs::File::open(&path) else {
            continue;
        };
        let Ok(mut zip) = zip::ZipArchive::new(file) else {
            continue;
        };
        if let Ok((manifest, _)) = read_zip_manifest(&mut zip) {
            out.push(json!({ "path": path.to_string_lossy(), "manifest": manifest }));
        }
    }
    out.sort_by_key(|p| p["manifest"]["id"].as_str().unwrap_or_default().to_string());
    Ok(out)
}

pub fn uninstall(root: &Path, id: &str) -> Result<(), String> {
    if !valid_id(id) {
        return Err("id invalide".into());
    }
    super::grants::revoke(root, id);
    fs::remove_dir_all(root.join(id)).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::Write,
        sync::atomic::{AtomicU32, Ordering},
    };

    static COUNTER: AtomicU32 = AtomicU32::new(0);

    /// Fresh empty temp dir, removed on drop.
    struct Tmp(PathBuf);
    impl Tmp {
        fn new() -> Self {
            let n = COUNTER.fetch_add(1, Ordering::SeqCst);
            let dir = std::env::temp_dir().join(format!("dokkodi-test-{}-{n}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).unwrap();
            Tmp(dir)
        }
        fn root(&self) -> PathBuf {
            self.0.join("plugins")
        }
        fn zip(&self, name: &str, files: &[(&str, &[u8])]) -> PathBuf {
            let path = self.0.join(name);
            let mut w = zip::ZipWriter::new(fs::File::create(&path).unwrap());
            for (n, data) in files {
                w.start_file(*n, zip::write::SimpleFileOptions::default())
                    .unwrap();
                w.write_all(data).unwrap();
            }
            w.finish().unwrap();
            path
        }
    }
    impl Drop for Tmp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn manifest(id: &str, version: &str) -> String {
        json!({
            "id": id, "name": "Test", "version": version, "author": "Me",
            "description": "d", "type": "widget", "permissions": ["storage"]
        })
        .to_string()
    }

    #[test]
    fn valid_id_accepts_reverse_dns_and_rejects_paths() {
        assert!(valid_id("fr.monequipe.meteo"));
        assert!(valid_id("a-b"));
        for bad in ["", ".hidden", "a..b", "a/b", "a\\b", "été", &"x".repeat(65)] {
            assert!(!valid_id(bad), "{bad:?} should be rejected");
        }
    }

    #[test]
    fn installs_and_lists_a_plugin() {
        let t = Tmp::new();
        let m = manifest("a.b", "1.0.0");
        let z = t.zip("a.epkg", &[(MANIFEST, m.as_bytes()), (ENTRY, b"// code")]);

        let installed = install_from_zip(&z, &t.root()).unwrap();
        assert_eq!(installed["id"], "a.b");

        let all = list(&t.root()).unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0]["manifest"]["version"], "1.0.0");
        assert_eq!(all[0]["code"], "// code");
    }

    #[test]
    fn ignores_files_that_are_not_allowed() {
        let t = Tmp::new();
        let m = manifest("a.b", "1.0.0");
        let z = t.zip(
            "a.epkg",
            &[
                (MANIFEST, m.as_bytes()),
                (ENTRY, b"x"),
                ("evil.sh", b"rm -rf /"),
                ("sub/main.js", b"nested"),
            ],
        );
        install_from_zip(&z, &t.root()).unwrap();

        let dir = t.root().join("a.b");
        assert!(!dir.join("evil.sh").exists());
        assert!(!dir.join("sub").exists());
    }

    #[test]
    fn zip_slip_entries_never_leave_the_plugin_folder() {
        let t = Tmp::new();
        let m = manifest("a.b", "1.0.0");
        let z = t.zip(
            "a.epkg",
            &[
                (MANIFEST, m.as_bytes()),
                (ENTRY, b"x"),
                ("../evil.txt", b"pwned"),
                ("../../evil2.txt", b"pwned"),
            ],
        );
        install_from_zip(&z, &t.root()).unwrap();

        assert!(!t.root().join("evil.txt").exists());
        assert!(!t.0.join("evil.txt").exists());
        assert!(!t.0.join("evil2.txt").exists());
    }

    #[test]
    fn rejects_bad_manifests() {
        let t = Tmp::new();
        let cases: Vec<(&str, Vec<u8>)> = vec![
            ("not json", b"{nope".to_vec()),
            ("missing name", br#"{"id":"a.b","version":"1","author":"x","description":"d","type":"widget","permissions":[]}"#.to_vec()),
            ("permissions not a list", br#"{"id":"a.b","name":"n","version":"1","author":"x","description":"d","type":"widget","permissions":"network"}"#.to_vec()),
            ("permissions not texts", br#"{"id":"a.b","name":"n","version":"1","author":"x","description":"d","type":"widget","permissions":[1]}"#.to_vec()),
            ("path in id", manifest("../evil", "1").into_bytes()),
        ];
        for (label, body) in cases {
            let z = t.zip("bad.epkg", &[(MANIFEST, &body), (ENTRY, b"x")]);
            assert!(install_from_zip(&z, &t.root()).is_err(), "{label}");
        }
        assert!(list(&t.root()).unwrap().is_empty());
    }

    #[test]
    fn rejects_zip_without_manifest_or_main() {
        let t = Tmp::new();
        let m = manifest("a.b", "1.0.0");

        let z = t.zip("1.epkg", &[(ENTRY, b"x")]);
        assert!(install_from_zip(&z, &t.root()).is_err());

        let z = t.zip("2.epkg", &[(MANIFEST, m.as_bytes())]);
        let err = install_from_zip(&z, &t.root()).unwrap_err();
        assert!(err.contains(ENTRY));
        assert!(!t.root().join("a.b").exists());
        assert!(!t.root().join(".install-a.b").exists());
    }

    #[test]
    fn rejects_files_over_the_size_limit() {
        let t = Tmp::new();
        let m = manifest("a.b", "1.0.0");
        let big = vec![b'a'; (MAX_FILE + 1) as usize];
        let z = t.zip("big.epkg", &[(MANIFEST, m.as_bytes()), (ENTRY, &big)]);
        assert!(
            install_from_zip(&z, &t.root())
                .unwrap_err()
                .contains("trop gros")
        );
    }

    #[test]
    fn rejects_a_file_that_is_not_a_zip() {
        let t = Tmp::new();
        let path = t.0.join("fake.epkg");
        fs::write(&path, b"hello").unwrap();
        assert!(install_from_zip(&path, &t.root()).is_err());
        assert!(install_from_zip(&t.0.join("missing.epkg"), &t.root()).is_err());
    }

    #[test]
    fn update_replaces_the_old_version() {
        let t = Tmp::new();
        let v1 = manifest("a.b", "1.0.0");
        let v2 = manifest("a.b", "2.0.0");
        install_from_zip(
            &t.zip("1.epkg", &[(MANIFEST, v1.as_bytes()), (ENTRY, b"one")]),
            &t.root(),
        )
        .unwrap();
        install_from_zip(
            &t.zip("2.epkg", &[(MANIFEST, v2.as_bytes()), (ENTRY, b"two")]),
            &t.root(),
        )
        .unwrap();

        let all = list(&t.root()).unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0]["manifest"]["version"], "2.0.0");
        assert_eq!(all[0]["code"], "two");
    }

    #[test]
    fn failed_update_keeps_the_old_version() {
        let t = Tmp::new();
        let v1 = manifest("a.b", "1.0.0");
        let v2 = manifest("a.b", "2.0.0");
        install_from_zip(
            &t.zip("1.epkg", &[(MANIFEST, v1.as_bytes()), (ENTRY, b"one")]),
            &t.root(),
        )
        .unwrap();
        // v2 has no main.js: the install must fail and v1 must survive.
        assert!(
            install_from_zip(&t.zip("2.epkg", &[(MANIFEST, v2.as_bytes())]), &t.root()).is_err()
        );

        let all = list(&t.root()).unwrap();
        assert_eq!(all[0]["manifest"]["version"], "1.0.0");
    }

    #[test]
    fn uninstall_removes_the_folder_and_checks_the_id() {
        let t = Tmp::new();
        let m = manifest("a.b", "1.0.0");
        install_from_zip(
            &t.zip("a.epkg", &[(MANIFEST, m.as_bytes()), (ENTRY, b"x")]),
            &t.root(),
        )
        .unwrap();

        assert!(uninstall(&t.root(), "../a.b").is_err());
        uninstall(&t.root(), "a.b").unwrap();
        assert!(list(&t.root()).unwrap().is_empty());
        assert!(uninstall(&t.root(), "a.b").is_err());
    }

    #[test]
    fn list_skips_broken_hidden_and_mismatched_folders() {
        let t = Tmp::new();
        let root = t.root();
        fs::create_dir_all(root.join("no-files")).unwrap();
        fs::create_dir_all(root.join(".install-x")).unwrap();
        fs::write(root.join("stray-file"), b"x").unwrap();

        fs::create_dir_all(root.join("bad-json")).unwrap();
        fs::write(root.join("bad-json").join(MANIFEST), b"{").unwrap();
        fs::write(root.join("bad-json").join(ENTRY), b"x").unwrap();

        // Folder name differs from the manifest id.
        fs::create_dir_all(root.join("other")).unwrap();
        fs::write(root.join("other").join(MANIFEST), manifest("a.b", "1")).unwrap();
        fs::write(root.join("other").join(ENTRY), b"x").unwrap();

        assert!(list(&root).unwrap().is_empty());
    }

    fn theme_manifest(id: &str) -> String {
        json!({
            "id": id, "name": "T", "version": "1.0.0", "author": "Me",
            "description": "d", "type": "theme", "permissions": []
        })
        .to_string()
    }

    #[test]
    fn a_theme_needs_no_main_js() {
        let t = Tmp::new();
        let m = theme_manifest("t.t");
        let z = t.zip("t.epkg", &[(MANIFEST, m.as_bytes())]);
        install_from_zip(&z, &t.root()).unwrap();

        let all = list(&t.root()).unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0]["code"], "");
    }

    #[test]
    fn a_widget_without_main_js_is_still_refused_and_not_listed() {
        let t = Tmp::new();
        let root = t.root();
        let m = manifest("a.b", "1");
        assert!(install_from_zip(&t.zip("a.epkg", &[(MANIFEST, m.as_bytes())]), &root).is_err());
        // a widget folder whose main.js disappeared is skipped too
        fs::create_dir_all(root.join("a.b")).unwrap();
        fs::write(root.join("a.b").join(MANIFEST), m).unwrap();
        assert!(list(&root).unwrap().is_empty());
    }

    #[test]
    fn catalog_lists_valid_packages_without_installing() {
        let t = Tmp::new();
        let dir = t.0.join("catalog");
        fs::create_dir_all(&dir).unwrap();
        let m = manifest("b.b", "1.0.0");
        let a = manifest("a.a", "2.0.0");
        for (name, id_manifest) in [("b.epkg", &m), ("a.epkg", &a)] {
            let z = t.zip(name, &[(MANIFEST, id_manifest.as_bytes()), (ENTRY, b"x")]);
            fs::rename(z, dir.join(name)).unwrap();
        }
        fs::write(dir.join("broken.epkg"), b"nope").unwrap();
        fs::write(dir.join("notes.txt"), b"nope").unwrap();
        let no_manifest = t.zip("nm.epkg", &[(ENTRY, b"x")]);
        fs::rename(no_manifest, dir.join("nm.epkg")).unwrap();

        let found = catalog(&dir).unwrap();
        let ids: Vec<_> = found
            .iter()
            .map(|p| p["manifest"]["id"].as_str().unwrap())
            .collect();
        assert_eq!(ids, ["a.a", "b.b"]);
        assert!(found[0]["path"].as_str().unwrap().ends_with("a.epkg"));
        assert!(list(&t.root()).unwrap().is_empty());
        assert!(catalog(&t.0.join("missing")).is_err());
    }

    #[test]
    fn list_on_a_missing_root_is_empty() {
        let t = Tmp::new();
        assert!(list(&t.0.join("nope")).unwrap().is_empty());
    }
}
