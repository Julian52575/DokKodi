import { mediaBaseUrl, request, type RequestOptions } from "@/services/api/client";
import { ApiError, toApiError } from "@/services/api/errors";

export type MediaSource = { id: string; name: string; address: string; kind: string; mediaCount: number };
export type MediaEntry = { id: string; title: string; kind: "video" | "audio"; mime: string };

const MESSAGES: Record<string, string> = {
  invalid_address: "Adresse invalide. Exemple : 192.168.1.20:8200.",
  unsupported_protocol: "Protocole non pris en charge. Seuls les serveurs DLNA/UPnP (http://) le sont pour l'instant, pas SMB ni NFS.",
  unreachable: "Serveur injoignable. Vérifiez l'adresse, le port et que le NAS est allumé.",
  not_upnp: "Aucun serveur DLNA/UPnP à cette adresse. Activez le serveur DLNA du NAS et indiquez son port.",
  not_media_server: "Ce périphérique UPnP n'est pas un serveur de médias.",
  no_content_directory: "Ce serveur de médias ne permet pas de parcourir son catalogue.",
  browse_failed: "Le serveur a refusé de lister son catalogue.",
  already_added: "Cette source est déjà ajoutée.",
  unknown_source: "Cette source n'existe plus.",
  server_down: "Impossible de contacter le serveur de médias de l'application.",
};

/** An `ApiError` with a ready-made French sentence, for the sources panel. */
export class SourceError extends ApiError {
  constructor(code: string, detail = "", status?: number) {
    super(code, detail, status);
    this.name = "SourceError";
    this.message = MESSAGES[code] ?? `Erreur inattendue (${code}).`;
  }
}

const asSourceError = (e: unknown) => {
  const a = toApiError(e);
  return a instanceof SourceError ? a : new SourceError(a.code, a.detail, a.status);
};

/** Browsing walks the NAS's whole tree: a big catalog takes a while. */
const BROWSE_TIMEOUT_MS = 120_000;

const STORAGE_KEY = "dokkodi.sources";

/** The server keeps sources in memory only, so the addresses are kept here and added again at startup. */
export const savedAddresses = (): string[] => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((a): a is string => typeof a === "string") : [];
  } catch {
    return [];
  }
};
const saveAddresses = (a: string[]) => localStorage.setItem(STORAGE_KEY, JSON.stringify([...new Set(a)]));

export const mediaBase = (): Promise<string> => mediaBaseUrl().catch((e: unknown) => {
  throw asSourceError(e);
});

/** Every route goes through the shared client (`services/api/client.ts`). */
const call = <T>(path: string, options?: RequestOptions) =>
  request<T>(path, options).catch((e: unknown) => {
    throw asSourceError(e);
  });

export const listSources = () => call<MediaSource[]>("/sources");

export async function addSource(address: string): Promise<MediaSource> {
  const source = await call<MediaSource>("/sources", { method: "POST", body: { address }, timeoutMs: BROWSE_TIMEOUT_MS });
  saveAddresses([...savedAddresses(), source.address]);
  return source;
}

export async function removeSource(source: MediaSource): Promise<void> {
  saveAddresses(savedAddresses().filter((a) => a !== source.address));
  await call<void>(`/sources/${source.id}`, { method: "DELETE" }).catch((e) => {
    if (!(e instanceof SourceError && e.code === "unknown_source")) throw e;
  });
}

export const listMedia = (sourceId: string, signal?: AbortSignal) =>
  call<MediaEntry[]>(`/sources/${sourceId}/media`, { signal, timeoutMs: BROWSE_TIMEOUT_MS });

/** DLNA ids hold `$` and `/`, hence the encoding. */
export const mediaUrl = (b: string, sourceId: string, mediaId: string) => `${b}/sources/${sourceId}/media/${encodeURIComponent(mediaId)}`;

/** Adds the saved addresses the server does not know yet; one failing NAS does not stop the others. */
export async function restoreSources(): Promise<{ sources: MediaSource[]; failed: { address: string; error: SourceError }[] }> {
  const known = await listSources();
  const failed: { address: string; error: SourceError }[] = [];
  for (const address of savedAddresses().filter((a) => !known.some((s) => s.address === a))) {
    try {
      await addSource(address);
    } catch (e) {
      if (e instanceof SourceError && e.code !== "already_added") failed.push({ address, error: e });
    }
  }
  // Read back from the server: a concurrent restore (React runs effects twice in dev) may have added a source this one was refused as a duplicate.
  return { sources: await listSources(), failed };
}
