# NAS local

Un NAS jetable pour le développement local. Un conteneur Alpine sert le
dossier `nas/assets/` en **SMB**, **NFS** et **DLNA**, pour tester les apps
sur de vrais partages réseau.

## Démarrage

Nécessite Docker et `just` (fournis par `nix develop` ou votre installation).

```bash
cp .env.example .env   # une fois ; définit NAS_PORT
just nas-up            # construit l'image et démarre le NAS
```

`nas-up` affiche les adresses. Depuis l'hôte :

| Protocole | Adresse                                                           |
| --------- | ----------------------------------------------------------------- |
| SMB       | `smb://localhost:1445/assets` (invité, sans mot de passe)         |
| NFS       | `localhost:/srv/assets`, monter avec `-o nfsvers=3,tcp,port=2049,mountport=2049` |
| DLNA      | `http://127.0.0.1:8200` (`NAS_PORT` ; utiliser l'IP, pas `localhost`) |

Dans l'app desktop, la section *Vidéos* propose `http://127.0.0.1:8200` comme
adresse de source : cliquer sur *Ajouter la source* pour parcourir et lire le
NAS en DLNA.

Autres recettes :

```bash
just nas-down   # arrête le conteneur
just nas-rm     # supprime le conteneur et l'image (les fichiers sont gardés)
```

## Fichiers

`nas/assets/` est **ignoré par git** et monté dans le conteneur : les fichiers
ajoutés ou supprimés sur l'hôte apparaissent aussitôt.

Git ne suit que l'arborescence (un `.gitkeep` dans chaque dossier final) : elle
existe sans rien décompresser. `nas/assets.tar.zst` est la copie suivie des
fichiers d'exemple. Quand `nas/assets/` ne contient que des `.gitkeep`, le
conteneur l'extrait au démarrage. Les fichiers existants ne sont jamais
écrasés. Pour repartir de zéro, supprimer les fichiers (garder les `.gitkeep`)
et relancer `just nas-up`.

**Sous-titres** : pour qu'une vidéo en ait en DLNA, placer à côté d'elle un
fichier SubRip du même nom (`film.mkv` et `film.srt`). minidlna ignore les
`.vtt` et les suffixes de langue (`film.fr.srt`). Les trois `mrbeast_games` en
ont, en français, tirés de `subtitle/vtt/mrbeast_games.fr.vtt`.

Pour mettre l'archive à jour après avoir modifié les fichiers :

```bash
tar -C nas/assets -c . | zstd -19 -o nas/assets.tar.zst
```

## Notes

- SMB est publié sur `1445` car l'hôte occupe souvent `445`. NFS utilise `2049`.
- La découverte automatique DLNA ne traverse pas le réseau bridge de Docker :
  saisir l'adresse à la main dans le client.
