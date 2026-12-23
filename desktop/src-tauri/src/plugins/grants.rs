//! What the user accepted for each plugin, kept on the Rust side.
//! The webview tells Rust the current consent (`sync`); Rust then enforces it on its own for
//! the network, so a bug in the JavaScript broker cannot open more than the user allowed.

use std::{collections::HashMap, fs, path::Path};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::store::valid_id;

#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
pub struct Grant {
    pub permissions: Vec<String>,
    pub hosts: Vec<String>,
    pub slots: Vec<String>,
}

fn dir(root: &Path) -> std::path::PathBuf {
    root.join(".grants")
}

/// Replaces ALL stored consents by `grants`: the consent of a plugin that is no longer approved
/// (disabled, removed, updated with new permissions) disappears at once.
pub fn sync(root: &Path, grants: &HashMap<String, Grant>) -> Result<(), String> {
    let d = dir(root);
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    for e in fs::read_dir(&d).map_err(|e| e.to_string())? {
        let path = e.map_err(|e| e.to_string())?.path();
        let keep = path
            .file_stem()
            .and_then(|s| s.to_str())
            .is_some_and(|id| grants.contains_key(id));
        if !keep {
            let _ = fs::remove_file(&path);
        }
    }
    for (id, grant) in grants {
        if !valid_id(id) {
            return Err("id invalide".into());
        }
        let json = serde_json::to_string(grant).map_err(|e| e.to_string())?;
        fs::write(d.join(format!("{id}.json")), json).map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn revoke(root: &Path, id: &str) {
    if valid_id(id) {
        let _ = fs::remove_file(dir(root).join(format!("{id}.json")));
    }
}

pub fn load(root: &Path, id: &str) -> Option<Grant> {
    if !valid_id(id) {
        return None;
    }
    serde_json::from_str(&fs::read_to_string(dir(root).join(format!("{id}.json"))).ok()?).ok()
}

/// Hosts a plugin may call: the ones in its INSTALLED manifest that the user also accepted,
/// and only if the user granted `network`. Anything else is an error.
pub fn network_hosts(root: &Path, id: &str) -> Result<Vec<String>, String> {
    if !valid_id(id) {
        return Err("id invalide".into());
    }
    let grant = load(root, id).ok_or("aucune autorisation pour cette extension")?;
    if !grant.permissions.iter().any(|p| p == "network") {
        return Err("permission « network » refusée".into());
    }
    let manifest: Value = serde_json::from_str(
        &fs::read_to_string(root.join(id).join("manifest.json"))
            .map_err(|_| "extension introuvable")?,
    )
    .map_err(|e| e.to_string())?;
    let declared: Vec<&str> = manifest["network"]["hosts"]
        .as_array()
        .map(|a| a.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default();
    let allowed: Vec<String> = grant
        .hosts
        .iter()
        .filter(|h| declared.iter().any(|d| d.eq_ignore_ascii_case(h)))
        .cloned()
        .collect();
    if allowed.is_empty() {
        return Err("aucun hôte autorisé".into());
    }
    Ok(allowed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    static N: AtomicU32 = AtomicU32::new(0);

    struct Tmp(std::path::PathBuf);
    impl Tmp {
        fn new() -> Self {
            let n = N.fetch_add(1, Ordering::SeqCst);
            let p = std::env::temp_dir().join(format!("dokkodi-grants-{}-{n}", std::process::id()));
            let _ = fs::remove_dir_all(&p);
            fs::create_dir_all(&p).unwrap();
            Tmp(p)
        }
        fn install(&self, id: &str, hosts: &[&str]) {
            fs::create_dir_all(self.0.join(id)).unwrap();
            let m = serde_json::json!({ "id": id, "network": { "hosts": hosts } });
            fs::write(self.0.join(id).join("manifest.json"), m.to_string()).unwrap();
        }
    }
    impl Drop for Tmp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn grant(perms: &[&str], hosts: &[&str]) -> Grant {
        Grant {
            permissions: perms.iter().map(|s| s.to_string()).collect(),
            hosts: hosts.iter().map(|s| s.to_string()).collect(),
            slots: vec![],
        }
    }
    fn map(entries: &[(&str, Grant)]) -> HashMap<String, Grant> {
        entries
            .iter()
            .map(|(k, v)| (k.to_string(), v.clone()))
            .collect()
    }

    #[test]
    fn allows_the_hosts_that_are_both_declared_and_accepted() {
        let t = Tmp::new();
        t.install("a.a", &["api.example.com", "cdn.example.com"]);
        sync(
            &t.0,
            &map(&[(
                "a.a",
                grant(&["network"], &["api.example.com", "other.example.com"]),
            )]),
        )
        .unwrap();
        // "cdn" was not accepted, "other" is not in the manifest
        assert_eq!(network_hosts(&t.0, "a.a").unwrap(), ["api.example.com"]);
    }

    #[test]
    fn refuses_without_consent_or_without_the_network_permission() {
        let t = Tmp::new();
        t.install("a.a", &["api.example.com"]);
        assert!(
            network_hosts(&t.0, "a.a")
                .unwrap_err()
                .contains("aucune autorisation")
        );
        sync(
            &t.0,
            &map(&[("a.a", grant(&["storage"], &["api.example.com"]))]),
        )
        .unwrap();
        assert!(network_hosts(&t.0, "a.a").unwrap_err().contains("network"));
    }

    #[test]
    fn a_grant_cannot_add_hosts_the_manifest_does_not_declare() {
        let t = Tmp::new();
        t.install("a.a", &["api.example.com"]);
        sync(
            &t.0,
            &map(&[("a.a", grant(&["network"], &["evil.example.com"]))]),
        )
        .unwrap();
        assert!(
            network_hosts(&t.0, "a.a")
                .unwrap_err()
                .contains("aucun hôte")
        );
    }

    #[test]
    fn sync_replaces_everything_so_revoked_consent_disappears() {
        let t = Tmp::new();
        t.install("a.a", &["h.example.com"]);
        t.install("b.b", &["h.example.com"]);
        sync(
            &t.0,
            &map(&[
                ("a.a", grant(&["network"], &["h.example.com"])),
                ("b.b", grant(&["network"], &["h.example.com"])),
            ]),
        )
        .unwrap();
        assert!(network_hosts(&t.0, "b.b").is_ok());

        sync(
            &t.0,
            &map(&[("a.a", grant(&["network"], &["h.example.com"]))]),
        )
        .unwrap();
        assert!(network_hosts(&t.0, "a.a").is_ok());
        assert!(network_hosts(&t.0, "b.b").is_err());

        sync(&t.0, &HashMap::new()).unwrap();
        assert!(load(&t.0, "a.a").is_none());
    }

    #[test]
    fn revoke_and_load_check_the_id() {
        let t = Tmp::new();
        sync(&t.0, &map(&[("a.a", grant(&["network"], &[]))])).unwrap();
        assert_eq!(load(&t.0, "a.a").unwrap().permissions, ["network"]);
        revoke(&t.0, "a.a");
        assert!(load(&t.0, "a.a").is_none());
        revoke(&t.0, "../x"); // ignored, does not escape
        assert!(load(&t.0, "../a.a").is_none());
        assert!(network_hosts(&t.0, "../a.a").is_err());
    }

    #[test]
    fn sync_refuses_a_path_as_id() {
        let t = Tmp::new();
        assert!(sync(&t.0, &map(&[("../evil", grant(&[], &[]))])).is_err());
    }

    #[test]
    fn an_uninstalled_plugin_has_no_hosts_even_with_a_grant() {
        let t = Tmp::new();
        sync(
            &t.0,
            &map(&[("gone.gone", grant(&["network"], &["h.example.com"]))]),
        )
        .unwrap();
        assert!(
            network_hosts(&t.0, "gone.gone")
                .unwrap_err()
                .contains("introuvable")
        );
    }
}
