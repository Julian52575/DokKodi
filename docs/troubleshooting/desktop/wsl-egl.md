# WSL : la fenêtre desktop reste blanche, puis l'app quitte

**Erreur :** `just desktop-dev` affiche
`Could not create default EGL display: EGL_BAD_PARAMETER. Aborting...` ; la
fenêtre reste blanche, puis l'app se ferme avec
`The web page process stopped (Crashed); quitting.`

**Occurrences :** 2026-12-08 (WSL2, WSLg, WebKitGTK 4.1 depuis Nix).

**Cause :** WebKitGTK affiche la page dans un processus enfant qui a besoin
d'un display EGL. WSL ne donne aucun périphérique GPU à Linux (`/dev/dri`
n'existe pas), et le WebKit de Nix ne cherche pas les pilotes EGL de l'hôte
dans `/usr` : le processus enfant n'en trouve aucun et s'arrête.

**Solution :** `nix develop` s'en charge : sous WSL, son shell hook fait
utiliser à WebKit le Mesa de Nix, avec un rendu sur le CPU (llvmpipe) :

```bash
export __EGL_VENDOR_LIBRARY_DIRS=<mesa>/share/glvnd/egl_vendor.d
export LD_LIBRARY_PATH=<libglvnd>/lib:$LD_LIBRARY_PATH
export LIBGL_ALWAYS_SOFTWARE=1 WEBKIT_DISABLE_DMABUF_RENDERER=1
```

Si le problème persiste, vérifier que le shell est bien celui du dépôt
(`echo $__EGL_VENDOR_LIBRARY_DIRS` renvoie une valeur) et y rentrer de nouveau
après un `nix flake update`, pour que Mesa et WebKit viennent du même nixpkgs.
Le rendu sur le CPU est plus lent ; il suffit pour le développement.

Avant le 2026-12-08, le crash mettait 30 à 40 s à être signalé, car WSL
écrivait un core dump d'environ 5,6 Go par crash dans
`C:\Users\<vous>\AppData\Local\Temp\wsl-crashes\` (jusqu'à 10 conservés).
L'app ne produit plus de core dump (`DOKKODI_CORE_DUMP_LIMIT=1` dans
`desktop/.env`) ; supprimer à la main les anciens dumps de ce dossier.
