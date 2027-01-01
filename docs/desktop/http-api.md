# Serveurs HTTP de l'application desktop

L'application desktop lance deux serveurs HTTP depuis son cœur Rust
(`desktop/src-tauri/src/api/`). Les deux démarrent dans `lib.rs` au lancement
de l'app et écrivent une ligne JSON par requête dans le dossier de logs de
l'app (`http.log`).

| Serveur | Écoute sur | Appelé par | Code |
| ------- | ---------- | ---------- | ---- |
| **API d'appairage** | `0.0.0.0:4242` (`DOKKODI_API_PORT`) | L'app mobile, via le réseau local | `api/routes/`, `core/pairing/` |
| **Serveur de médias** | `127.0.0.1`, port aléatoire | La webview desktop uniquement | `api/sources/`, `player.rs` |

La webview lit les deux ports avec la commande Tauri `server_info`
(`{ "apiPort": 4242, "mediaPort": 41094 }`). Le CORS n'accepte que les
origines de la webview.

## API d'appairage

| Route | Corps | Réponse |
| ----- | ----- | ------- |
| `GET /api/v1/health` | | `{ "status": "ok", "name", "version" }` |
| `POST /api/v1/pairing/session` | | `{ "type": "epikodi_pairing", "version": 1, "host", "port", "token" }` : le contenu du QR code. Le jeton est valable 2 minutes, une seule fois. |
| `POST /api/v1/pairing/confirm` | `{ "token" }` | `{ "success": true, "access_token" }`, ou `401` si le jeton est inconnu, déjà utilisé ou expiré. |

## Serveur de médias

Il vérifie les sources de médias ajoutées par l'utilisateur, liste leur
catalogue et sert les [flux du lecteur](#flux-du-lecteur) à l'élément
`<video>`. La webview ne peut pas lire le NAS directement : WebKitGTK ne lit
pas les URL `asset://` et le NAS n'envoie pas d'en-têtes CORS.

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
    UI->>M: open_stream {origin} (commande Tauri)
    M->>N: GET fichier, 1 octet (vérification)
    M-->>UI: {id, url} du flux
    UI->>M: GET /player/streams/{id} + Range
    M->>N: GET fichier + Range
    N-->>M: octets
    M-->>UI: octets, transmis au fil de l'eau
    UI->>M: close_stream {id} (commande Tauri)
```

### Flux du lecteur

Chaque lecture a son propre flux, tenu par le lecteur Rust
(`desktop/src-tauri/src/player.rs`). L'interface décrit le média avec la
commande `open_stream` ; Rust vérifie l'origine, l'ouvre et renvoie une adresse
locale, la seule que lit `<video>`. L'en-tête `Range` est transmis à l'origine
pour pouvoir se déplacer dans la vidéo. Le flux n'est ni converti ni décodé :
c'est le travail de la webview. `close_stream` ferme le flux à l'arrêt ou au
changement de média.

| Origine | Vérifications |
| ------- | ------------- |
| `{ "kind": "nas", "sourceId", "mediaId" }` | Le média est dans le catalogue de la source. |
| `{ "kind": "plugin", "pluginId", "url" }` | Les règles de `plugin_fetch` : https, hôte déclaré par le plugin et accepté par l'utilisateur, adresse IP publique. Une redirection n'est suivie que vers un hôte autorisé ou un de ses sous-domaines. La réponse doit être de type vidéo ou audio. |

![Un film trouvé par un plugin, lu par un flux du lecteur Rust](./plugin-stream.png)

*Image : Sintel, © Blender Foundation, CC BY 3.0.*

Une ouverture refusée renvoie `{ "error", "detail" }`, avec les codes des
[erreurs](#erreurs). Les commandes Tauri sont hors de portée des plugins.

### Routes

| Route | Réponse |
| ----- | ------- |
| `GET /sources` | `[Source]`, les sources ajoutées jusqu'ici. |
| `POST /sources` `{ "address" }` | `201 Source` une fois toutes les vérifications passées, sinon une [erreur](#erreurs). |
| `DELETE /sources/{id}` | `204`, ou `404 unknown_source`. |
| `GET /sources/{id}/media` | `[Media]` : parcourt de nouveau la source, pour que les nouveaux fichiers du NAS apparaissent. |
| `GET /player/streams/{id}` | Le média du flux, `200` ou `206` avec `Content-Range`, ou `404 unknown_stream`. Seul un flux ouvert par `open_stream` est servi : une requête ne peut pas désigner une URL arbitraire. |
| `GET /sources/{id}/media/{mediaId}/captions` | Les sous-titres en WebVTT (`mediaId` est encodé pour l'URL : les ids DLNA contiennent `$`), ou `404 no_captions` si le média n'en a pas ou si le fichier dépasse 2 Mo. |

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
| `unknown_stream` | 404 | Flux inconnu ou déjà fermé. |
| `unavailable` | `open_stream` | L'origine répond par une erreur HTTP (`detail` : son statut). |
| `refused` | `open_stream` | L'adresse donnée par le plugin enfreint une règle. |
| `not_media` | `open_stream` | L'adresse ne mène ni à une vidéo ni à de l'audio (`detail` : son type). |

### Essayer

Avec le NAS de dev (`just nas-up`) et le port affiché par l'app au démarrage :

```bash
curl -X POST -H 'Content-Type: application/json' -d '{"address":"http://127.0.0.1:8200"}' http://127.0.0.1:<port>/sources
curl http://127.0.0.1:<port>/sources/<id>/media
```

Un flux ne s'ouvre que depuis l'app, par `open_stream`.

Tests : `cargo test` les lance contre un faux serveur DLNA ;
`cargo test -- --ignored real_nas` en lance un contre le NAS de dev
(`DOKKODI_TEST_NAS` change son adresse), et `real_web_stream` un contre
archive.org.
