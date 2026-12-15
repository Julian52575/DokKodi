import { vi } from "vitest";
import type { MediaEntry, MediaSource } from "@/player/mediaSources";

export const MEDIA_BASE = "http://127.0.0.1:5555";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/**
 * A fake media server for `fetch`: `sources` it already knows, their `media`, and per-route
 * failures (`fail["/sources/s2/media"] = "browse_failed"`). Stub it with `vi.stubGlobal("fetch", …)`.
 */
export function fakeMediaServer({
  sources = [] as MediaSource[],
  media = {} as Record<string, MediaEntry[]>,
  fail = {} as Record<string, string>,
} = {}) {
  return vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace(MEDIA_BASE, "");
    if (fail[path]) return json({ error: fail[path] }, fail[path] === "server_error" ? 500 : 422);
    if (path === "/sources" && init?.method === "POST") return json({ error: "unreachable" }, 422);
    if (path === "/sources") return json(sources);
    const m = /^\/sources\/([^/]+)\/media$/.exec(path);
    if (m && media[m[1]]) return json(media[m[1]]);
    return json({ error: "unknown_source" }, 404);
  });
}

export const nas: MediaSource = { id: "s1", name: "Living-room NAS", address: "10.0.0.2:8200", kind: "dlna", mediaCount: 3 };
export const backup: MediaSource = { id: "s2", name: "Backup", address: "10.0.0.3:8200", kind: "dlna", mediaCount: 1 };

export const nasMedia: MediaEntry[] = [
  { id: "64$1", title: "Big Buck Bunny", kind: "video", mime: "video/mp4" },
  { id: "64$2", title: "Sintel", kind: "video", mime: "video/x-matroska" },
  { id: "64$3", title: "Theme song", kind: "audio", mime: "audio/wav" },
];
export const backupMedia: MediaEntry[] = [{ id: "9", title: "Élephants Dream", kind: "video", mime: "video/webm" }];
