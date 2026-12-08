# Disque plein : WSL plante avec peu d'espace libre

**Erreur :** WSL plante ou se fige pendant un build ; le disque Windows n'a plus
que quelques Go libres alors que `df` dans WSL indique des centaines de Go.

**Occurrences :** 2026-10-26 (WSL2, Ubuntu 24.04).

**Cause :** le disque virtuel de WSL (`ext4.vhdx`) ne fait que grossir : le
disque Windows se remplit alors que `df` dans WSL affiche toujours le 1 To
virtuel. Le projet ajoute environ 10 Go pour le travail desktop et environ
20 Go avec le build Android :

| Élément | Taille |
| ------- | ------ |
| `desktop/src-tauri/target` (build debug, `line-tables-only`) | ~1,7 Go |
| `desktop/node_modules`, `mobile/node_modules` | ~0,75 Go |
| Outils Nix (Rust, JDK, Node, bibliothèques WebKit/GTK) | ~4 Go |
| SDK Android, caches Gradle, NDK, `mobile/android` | 6–9 Go |
| Émulateur Android et image système | 3–5 Go |

**Solution :**

- Travail desktop uniquement : mettre `ANDROID_SDK_INSTALL=0` dans `.env`.
- `cargo clean` dans `desktop/src-tauri` supprime la sortie de build.
- Libérer le store Nix avec `nix-collect-garbage` ; voir
  [Storage optimization](https://wiki.nixos.org/wiki/Storage_optimization)
  (garbage collection automatique, `nix-store --optimise`, `nix-collect-garbage -d`).
  Les chemins qu'aucune racine GC ne référence sont supprimés puis
  re-téléchargés au prochain `nix develop`.
- Rendre l'espace à Windows, depuis PowerShell, après avoir supprimé des fichiers :

  ```powershell
  wsl --shutdown
  wsl --manage <distro> --set-sparse true
  ```
