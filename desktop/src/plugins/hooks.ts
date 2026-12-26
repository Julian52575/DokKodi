import { DATA_IMAGE } from "./ui/nodes";

// What `source` and `metadata` plugins answer to the app. Like everything that comes from a plugin,
// it is validated field by field before the rest of the app sees it.

export type SourceResult = {
  id: string;
  title: string;
  year?: number;
  streamUrl: string;
  /** Embedded image (data URI), never a remote URL. */
  poster?: string;
  license: string;
  credit?: string;
};

export type MetadataQuery = { title: string; year?: number; kind: "movie" | "episode" | "track" | "podcast" };
export type Metadata = {
  title: string;
  overview?: string;
  poster?: string;
  cast: string[];
  genres: string[];
  rating?: number;
  runtime?: number;
  credit?: string;
};

const MAX_RESULTS = 20;
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number): string | undefined => (typeof v === "string" && v.trim() !== "" ? v.slice(0, max) : undefined);
const num = (v: unknown, min: number, max: number): number | undefined =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : undefined;
const poster = (v: unknown): string | undefined => (typeof v === "string" && v.length <= 150_000 && DATA_IMAGE.test(v) ? v : undefined);
const list = (v: unknown, max: number): string[] =>
  Array.isArray(v) ? v.map((x) => str(x, 80)).filter((x): x is string => !!x).slice(0, max) : [];

/** The stream is played by the app's player: it must be https and on a host the plugin declared. */
function streamAllowed(url: string, hosts: string[]): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && hosts.includes(u.hostname);
  } catch {
    return false;
  }
}

export function sanitizeSourceResults(raw: unknown, hosts: string[]): SourceResult[] {
  if (!Array.isArray(raw)) return [];
  const out: SourceResult[] = [];
  for (const r of raw) {
    if (!isRec(r)) continue;
    const id = str(r.id, 100);
    const title = str(r.title, 150);
    const license = str(r.license, 100); // legal contents only: a license is mandatory
    const streamUrl = str(r.streamUrl, 500);
    if (!id || !title || !license || !streamUrl || !streamAllowed(streamUrl, hosts)) continue;
    const item: SourceResult = { id, title, license, streamUrl };
    const year = num(r.year, 1850, 2100);
    if (year !== undefined) item.year = Math.round(year);
    const p = poster(r.poster);
    if (p) item.poster = p;
    const credit = str(r.credit, 150);
    if (credit) item.credit = credit;
    out.push(item);
    if (out.length === MAX_RESULTS) break;
  }
  return out;
}

export function sanitizeMetadata(raw: unknown): Metadata | null {
  if (!isRec(raw)) return null;
  const title = str(raw.title, 150);
  if (!title) return null;
  const m: Metadata = { title, cast: list(raw.cast, 20), genres: list(raw.genres, 10) };
  const overview = str(raw.overview, 2000);
  if (overview) m.overview = overview;
  const p = poster(raw.poster);
  if (p) m.poster = p;
  const rating = num(raw.rating, 0, 10);
  if (rating !== undefined) m.rating = rating;
  const runtime = num(raw.runtime, 1, 1000);
  if (runtime !== undefined) m.runtime = Math.round(runtime);
  const credit = str(raw.credit, 150);
  if (credit) m.credit = credit;
  return m;
}

export function sanitizeMetadataQuery(raw: unknown): MetadataQuery {
  const o = isRec(raw) ? raw : {};
  const kinds = ["movie", "episode", "track", "podcast"] as const;
  const kind = kinds.find((k) => k === o.kind) ?? "movie";
  const q: MetadataQuery = { title: str(o.title, 150) ?? "", kind };
  const year = num(o.year, 1850, 2100);
  if (year !== undefined) q.year = Math.round(year);
  return q;
}
