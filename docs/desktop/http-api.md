# Desktop HTTP servers

The desktop app runs two HTTP servers from its Rust core
(`desktop/src-tauri/src/api/`). Both are started in `lib.rs` when the app
starts and log one JSON line per request to the app's log folder
(`http.log`).

| Server | Listens on | Who calls it | Code |
| ------ | ---------- | ------------ | ---- |
| **Pairing API** | `0.0.0.0:4242` (`DOKKODI_API_PORT`) | The mobile app, over the LAN | `api/routes/`, `core/pairing/` |
| **Media server** | `127.0.0.1`, random port | The desktop webview only | `api/sources/` |

The webview reads both ports with the `server_info` Tauri command
(`{ "apiPort": 4242, "mediaPort": 41094 }`). CORS admits only the webview's
origins.

## Pairing API

| Route | Body | Answer |
| ----- | ---- | ------ |
| `GET /api/v1/health` | | `{ "status": "ok", "name", "version" }` |
| `POST /api/v1/pairing/session` | | `{ "type": "epikodi_pairing", "version": 1, "host", "port", "token" }`: what the QR code holds. The token is valid 2 minutes, once. |
| `POST /api/v1/pairing/confirm` | `{ "token" }` | `{ "success": true, "access_token" }`, or `401` if the token is unknown, used or expired. |

## Media server

It plays nothing itself: it checks the media sources the user adds, lists
their catalog and streams their files to the `<video>` element, passing
`Range` through so the player can seek. The webview cannot read the NAS
directly: WebKitGTK does not play `asset://` URLs and the NAS sends no CORS
headers.

Only **DLNA/UPnP** sources are supported (most NAS, Jellyfin, Plex,
minidlna). DLNA runs over HTTP, so no native SMB or NFS client is needed.
Its limit: a source shows only what its DLNA server indexes, so sidecar
subtitles (`.vtt`) are not listed.

```mermaid
sequenceDiagram
    participant UI as Webview
    participant M as Media server
    participant N as NAS (DLNA)
    UI->>M: POST /sources {"address"}
    M->>N: GET /rootDesc.xml (device description)
    M->>N: SOAP Browse, whole tree
    M-->>UI: 201 source, or {"error"} code
    UI->>M: GET /sources/{id}/media
    M->>N: SOAP Browse
    M-->>UI: catalog
    UI->>M: GET /sources/{id}/media/{item} + Range
    M->>N: GET file + Range
    N-->>M: bytes
    M-->>UI: bytes, streamed as they come
```

### Routes

| Route | Answer |
| ----- | ------ |
| `GET /sources` | `[Source]`, the sources added so far. |
| `POST /sources` `{ "address" }` | `201 Source` once every check passed, otherwise an [error](#errors). |
| `DELETE /sources/{id}` | `204`, or `404 unknown_source`. |
| `GET /sources/{id}/media` | `[Media]`: browses the source again, so new files on the NAS show up. |
| `GET /sources/{id}/media/{mediaId}` | The file, `200` or `206` with `Content-Range`. `mediaId` is URL-encoded (DLNA ids hold `$`). Only ids from the catalog are served, so a request cannot name an arbitrary URL. |

```jsonc
// Source
{ "id": "3f2c…", "name": "DokKodi NAS", "address": "http://127.0.0.1:8200", "kind": "dlna", "mediaCount": 23 }
// Media
{ "id": "2$FF0$64$4$1$0", "title": "mrbeast_games", "kind": "video", "mime": "video/webm" }
```

`address` is `host:port`, `http://host:port` or the full URL of the device
description. With a bare host, the server tries `/rootDesc.xml`,
`/description.xml`, `/dms/description.xml` and `/DeviceDescription.xml`.

A source is stored only if it passes every check, in this order: a valid
`http` address, an answering server, a UPnP device description, a
`MediaServer` device, a `ContentDirectory` service, and a full Browse.
Sources live in memory: the UI keeps the addresses and adds them again at
startup.

### Errors

`{ "error": "<code>", "detail": "<technical cause>" }`. The UI shows its own
message per code; `detail` is for logs and bug reports.

| Code | Status | Meaning |
| ---- | ------ | ------- |
| `invalid_address` | 400 | Empty or unparsable address. |
| `unsupported_protocol` | 400 | Not `http://` (e.g. `smb://`, `nfs://`, `https://`). |
| `unreachable` | 502 | Connection refused or timed out. |
| `not_upnp` | 422 | Something answered, but no UPnP device description. |
| `not_media_server` | 422 | A UPnP device, but not a MediaServer (`detail`: its type). |
| `no_content_directory` | 422 | A MediaServer without a ContentDirectory service. |
| `browse_failed` | 502 | The server refused to list its catalog. |
| `already_added` | 409 | A source with the same server is already added. |
| `unknown_source` / `unknown_media` | 404 | No such source, or no such id in its catalog. |

### Try it

With the dev NAS (`just nas-up`) and the port the app prints at startup:

```bash
curl -X POST -H 'Content-Type: application/json' -d '{"address":"http://127.0.0.1:8200"}' http://127.0.0.1:<port>/sources
curl http://127.0.0.1:<port>/sources/<id>/media
curl -r 0-99 -o /dev/null -w '%{http_code}\n' "http://127.0.0.1:<port>/sources/<id>/media/<url-encoded media id>"
```

Tests: `cargo test` runs them against a fake DLNA server;
`cargo test -- --ignored real_nas` runs one against the dev NAS
(`DOKKODI_TEST_NAS` overrides its address).
