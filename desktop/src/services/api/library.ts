import { listMedia, mediaBase, mediaUrl, restoreSources, type MediaEntry } from "@/player/mediaSources";
import { ApiError, toApiError } from "./errors";

/**
 * The videos the home screen offers, gathered from every media source. The fields marked
 * "later" are not sent by the backend yet: the UI already shows them when they are present.
 */
export type VideoItem = {
  /** `${sourceId}/${mediaId}`: unique across sources. */
  key: string;
  sourceId: string;
  sourceName: string;
  mediaId: string;
  title: string;
  mime: string;
  /** Container shown on the card: `mp4`, `webm`, `x-matroska` → `mkv`. */
  format: string;
  /** Later: artwork and metadata from the backend. */
  posterUrl?: string;
  backdropUrl?: string;
  year?: number;
  durationSeconds?: number;
  synopsis?: string;
};

export type LibrarySource = { id: string; name: string; items: VideoItem[] };

export type VideoLibrary = {
  sources: LibrarySource[];
  /** Sources that could not be restored or listed: the others are still shown. */
  failures: { source: string; error: ApiError }[];
};

const FORMATS: Record<string, string> = { "x-matroska": "mkv", quicktime: "mov", "x-msvideo": "avi" };
const formatOf = (mime: string) => {
  const sub = mime.split("/")[1] ?? "";
  return (FORMATS[sub] ?? sub).toUpperCase();
};

export const itemKey = (sourceId: string, mediaId: string) => `${sourceId}/${mediaId}`;

const toVideo = (source: { id: string; name: string }, m: MediaEntry): VideoItem => ({
  key: itemKey(source.id, m.id),
  sourceId: source.id,
  sourceName: source.name,
  mediaId: m.id,
  title: m.title,
  mime: m.mime,
  format: formatOf(m.mime),
});

/** Every video of every source. Throws only when no source can be read at all (server down…). */
export async function getVideoLibrary(signal?: AbortSignal): Promise<VideoLibrary> {
  const { sources, failed } = await restoreSources().catch((e: unknown) => {
    throw toApiError(e);
  });
  if (signal?.aborted) throw new ApiError("aborted");

  const listed = await Promise.allSettled(sources.map((s) => listMedia(s.id, signal)));
  const failures: VideoLibrary["failures"] = failed.map((f) => ({ source: f.address, error: toApiError(f.error) }));
  const result: LibrarySource[] = [];
  listed.forEach((r, i) => {
    const source = sources[i];
    if (r.status === "rejected") failures.push({ source: source.name, error: toApiError(r.reason) });
    else result.push({ id: source.id, name: source.name, items: r.value.filter((m) => m.kind === "video").map((m) => toVideo(source, m)) });
  });
  return { sources: result, failures };
}

/** The URL the `<video>` element plays: the media server relays the NAS's bytes. */
export async function streamUrl(sourceId: string, mediaId: string): Promise<string> {
  return mediaUrl(await mediaBase(), sourceId, mediaId);
}
