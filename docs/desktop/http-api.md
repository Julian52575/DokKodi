# Serveurs HTTP de l'application desktop

L'application desktop lance deux serveurs HTTP depuis son cœur Rust
(`desktop/src-tauri/src/api/`). Les deux démarrent dans `lib.rs` au lancement
de l'app et écrivent une ligne JSON par requête dans le dossier de logs de
l'app (`http.log`).

| Serveur | Écoute sur | Appelé par | Code |
| ------- | ---------- | ---------- | ---- |
| **API d'appairage** | `0.0.0.0:4242` (`DOKKODI_API_PORT`) | L'app mobile, via le réseau local | `api/routes/`, `core/pairing/` |
| **Serveur de médias** | `127.0.0.1`, port aléatoire | La webview desktop uniquement | `api/sources/` |

La webview lit les deux ports avec la commande Tauri `server_info`
(`{ "apiPort": 4242, "mediaPort": 41094 }`). Le CORS n'accepte que les
origines de la webview.

## API d'appairage

| Route | Corps | Réponse |
| ----- | ----- | ------- |
| `GET /api/v1/health` | | `{ "status": "ok", "name", "version" }` |
| `POST /api/v1/pairing/confirm` | `{ "token" }` | `{ "success": true, "access_token" }`, ou `401` si le jeton est inconnu, déjà utilisé ou expiré. |

| `POST /api/v1/remote/command` + `Authorization: Bearer <access_token>` | `{ "command": "up" \| "down" \| "left" \| "right" \| "ok" \| "back" }` | `204`, ou `401` si l'appareil n'est pas appairé. |

Le contenu du QR code vient de la commande Tauri `create_pairing_session`, et
non d'une route HTTP : seul l'écran du media center peut ouvrir un appairage.
Le jeton est valable 2 minutes, une seule fois. La commande annonce cette durée (`expiresInMs`), et l'écran
génère un nouveau code quand elle est écoulée. Les appareils appairés sont
gardés en mémoire : après un redémarrage, il faut appairer de nouveau.

## Serveur de médias

Il ne lit rien lui-même : il vérifie les sources de médias ajoutées par
l'utilisateur, liste leur catalogue et diffuse leurs fichiers vers l'élément
`<video>`, en transmettant l'en-tête `Range` pour que le lecteur puisse se
déplacer dans la vidéo. La webview ne peut pas lire le NAS directement :
WebKitGTK ne lit pas les URL `asset://` et le NAS n'envoie pas d'en-têtes CORS.

Seules les sources **DLNA/UPnP** sont prises en charge (la plupart des NAS,
Jellyfin, Plex, minidlna). DLNA passe par HTTP : aucun client SMB ou NFS natif
n'est nécessaire. Sa limite : une source ne montre que ce que son serveur DLNA
indexe.

**Sous-titres** : si le serveur DLNA annonce un fichier de sous-titres avec une
vidéo (SubRip ou WebVTT), le lecteur les affiche. Le serveur de médias convertit
le SubRip en WebVTT, seul format que lit un `<track>`. minidlna n'annonce que
`<nom de la vidéo>.srt`, placé à côté de la vidéo : ni `.vtt`, ni `.fr.srt`.

```mermaid
sequenceDiagram
    participant UI as Webview
    participant M as Serveur de médias
    participant N as NAS (DLNA)
    UI->>M: POST /sources {"address"}
    M->>N: GET /rootDesc.xml (description du périphérique)
    M->>N: Browse SOAP, toute l'arborescence
    M-->>UI: 201 source, ou code {"error"}
    UI->>M: GET /sources/{id}/media
    M->>N: Browse SOAP
    M-->>UI: catalogue
    UI->>M: GET /sources/{id}/media/{item} + Range
    M->>N: GET fichier + Range
    N-->>M: octets
    M-->>UI: octets, transmis au fil de l'eau
```

### Routes

| Route | Réponse |
| ----- | ------- |
| `GET /sources` | `[Source]`, les sources ajoutées jusqu'ici. |
| `POST /sources` `{ "address" }` | `201 Source` une fois toutes les vérifications passées, sinon une [erreur](#erreurs). |
| `DELETE /sources/{id}` | `204`, ou `404 unknown_source`. |
| `GET /sources/{id}/media` | `[Media]` : parcourt de nouveau la source, pour que les nouveaux fichiers du NAS apparaissent. |
| `GET /sources/{id}/media/{mediaId}` | Le fichier, `200` ou `206` avec `Content-Range`. `mediaId` est encodé pour l'URL (les ids DLNA contiennent `$`). Seuls les ids du catalogue sont servis : une requête ne peut pas désigner une URL arbitraire. |
| `GET /sources/{id}/media/{mediaId}/captions` | Les sous-titres en WebVTT, ou `404 no_captions` si le média n'en a pas ou si le fichier dépasse 2 Mo. |

```jsonc
// Source
{ "id": "3f2c…", "name": "DokKodi NAS", "address": "http://127.0.0.1:8200", "kind": "dlna", "mediaCount": 23 }
// Media
{ "id": "2$FF0$64$4$1$0", "title": "mrbeast_games", "kind": "video", "mime": "video/webm", "captions": true }
```

`address` vaut `hôte:port`, `http://hôte:port` ou l'URL complète de la
description du périphérique. Avec un hôte seul, le serveur essaie
`/rootDesc.xml`, `/description.xml`, `/dms/description.xml` et
`/DeviceDescription.xml`.

Une source n'est enregistrée que si elle passe toutes les vérifications, dans
cet ordre : adresse `http` valide, serveur qui répond, description de
périphérique UPnP, périphérique `MediaServer`, service `ContentDirectory`, puis
parcours complet du catalogue. Les sources vivent en mémoire : l'interface
garde les adresses et les rajoute au démarrage.

### Erreurs

`{ "error": "<code>", "detail": "<cause technique>" }`. L'interface affiche
son propre message pour chaque code ; `detail` sert aux logs et aux rapports
de bug.

| Code | Statut | Signification |
| ---- | ------ | ------------- |
| `invalid_address` | 400 | Adresse vide ou illisible. |
| `unsupported_protocol` | 400 | Pas `http://` (par ex. `smb://`, `nfs://`, `https://`). |
| `unreachable` | 502 | Connexion refusée ou délai dépassé. |
| `not_upnp` | 422 | Quelque chose répond, mais sans description de périphérique UPnP. |
| `not_media_server` | 422 | Un périphérique UPnP, mais pas un MediaServer (`detail` : son type). |
| `no_content_directory` | 422 | Un MediaServer sans service ContentDirectory. |
| `browse_failed` | 502 | Le serveur a refusé de lister son catalogue. |
| `already_added` | 409 | Une source pointant vers le même serveur est déjà ajoutée. |
| `unknown_source` / `unknown_media` | 404 | Source inconnue, ou id absent de son catalogue. |
| `no_captions` | 404 | Le média n'a pas de sous-titres utilisables. |

### Essayer

Avec le NAS de dev (`just nas-up`) et le port affiché par l'app au démarrage :

```bash
curl -X POST -H 'Content-Type: application/json' -d '{"address":"http://127.0.0.1:8200"}' http://127.0.0.1:<port>/sources
curl http://127.0.0.1:<port>/sources/<id>/media
curl -r 0-99 -o /dev/null -w '%{http_code}\n' "http://127.0.0.1:<port>/sources/<id>/media/<id du média encodé>"
```

Tests : `cargo test` les lance contre un faux serveur DLNA ;
`cargo test -- --ignored real_nas` en lance un contre le NAS de dev
(`DOKKODI_TEST_NAS` change son adresse).
