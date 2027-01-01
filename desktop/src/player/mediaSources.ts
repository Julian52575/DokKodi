import { invoke } from "@tauri-apps/api/core";

export type MediaSource = { id: string; name: string; address: string; kind: string; mediaCount: number };
export type MediaEntry = { id: string; title: string; kind: "video" | "audio"; mime: string; captions: boolean };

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
  unknown_media: "Ce média n'existe plus sur la source.",
  unavailable: "Le serveur refuse de fournir ce média.",
  refused: "Lecture refusée : l'adresse du média n'est pas autorisée.",
  not_media: "Cette adresse ne mène pas à un média.",
  stream_failed: "Impossible d'ouvrir le flux vidéo.",
  server_down: "Impossible de contacter le serveur de médias de l'application.",
};

export class SourceError extends Error {
  constructor(
    readonly code: string,
    readonly detail = "",
  ) {
    super(MESSAGES[code] ?? `Erreur inattendue (${code}).`);
  }
}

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

let base: Promise<string> | null = null;
export function mediaBase(): Promise<string> {
  base ??= invoke<{ mediaPort: number } | null>("server_info").then((info) => {
    if (!info) {
      base = null;
      throw new SourceError("server_down");
    }
    return `http://127.0.0.1:${info.mediaPort}`;
  });
  return base;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${await mediaBase()}${path}`, init).catch(() => {
    throw new SourceError("server_down");
  });
  if (res.ok) return (res.status === 204 ? undefined : await res.json()) as T;
  const body = (await res.json().catch(() => ({}))) as { error?: string; detail?: string };
  throw new SourceError(body.error ?? `http_${res.status}`, body.detail);
}

export const listSources = () => call<MediaSource[]>("/sources");

export async function addSource(address: string): Promise<MediaSource> {
  const source = await call<MediaSource>("/sources", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ address }),
  });
  saveAddresses([...savedAddresses(), source.address]);
  return source;
}

export async function removeSource(source: MediaSource): Promise<void> {
  saveAddresses(savedAddresses().filter((a) => a !== source.address));
  await call<void>(`/sources/${source.id}`, { method: "DELETE" }).catch((e) => {
    if (!(e instanceof SourceError && e.code === "unknown_source")) throw e;
  });
}

export const listMedia = (sourceId: string) => call<MediaEntry[]>(`/sources/${sourceId}/media`);

/** DLNA ids hold `$` and `/`, hence the encoding. */
export const captionsUrl = (b: string, sourceId: string, mediaId: string) =>
  `${b}/sources/${sourceId}/media/${encodeURIComponent(mediaId)}/captions`;

/** Adds the saved addresses the server does not know yet; one failing NAS does not stop the others. */
export async function restoreSources(): Promise<{ sources: MediaSource[]; failed: { address: string; error: SourceError }[] }> {
  const known = await listSources();
  const saved = savedAddresses();
  const failed: { address: string; error: SourceError }[] = [];
  await Promise.all(
    saved
      .filter((a) => !known.some((s) => s.address === a))
      .map((address) =>
        addSource(address).catch((e: unknown) => {
          if (e instanceof SourceError && e.code !== "already_added") failed.push({ address, error: e });
        }),
      ),
  );
  // Read back from the server: a concurrent restore (React runs effects twice in dev) may have added a source this one was refused as a duplicate.
  // Both are put back in the saved order: the additions finish in any order.
  const rank = (s: { address: string }) => saved.indexOf(s.address);
  const byRank = (a: { address: string }, b: { address: string }) => rank(a) - rank(b);
  const sources = await listSources();
  sources.sort(byRank);
  failed.sort(byRank);
  return { sources, failed };
}
