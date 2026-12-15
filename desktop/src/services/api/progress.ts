/**
 * Where each profile stopped in each video. Kept in localStorage until the backend stores it:
 * the functions are already async, so moving them onto `request()` will not change any caller.
 */

export type WatchProgress = {
  key: string;
  sourceId: string;
  mediaId: string;
  title: string;
  /** Seconds. */
  position: number;
  duration: number;
  /** ms since epoch. */
  updatedAt: number;
};

/** Past this share of the video it counts as watched and leaves "Continue watching". */
export const FINISHED_RATIO = 0.95;
/** Before this many seconds nothing is worth resuming. */
export const MIN_POSITION = 5;

const storageKey = (profileId: string) => `dokkodi.progress.${profileId}`;

const isProgress = (v: unknown): v is WatchProgress =>
  !!v &&
  typeof v === "object" &&
  ["key", "sourceId", "mediaId", "title"].every((k) => typeof (v as Record<string, unknown>)[k] === "string") &&
  ["position", "duration", "updatedAt"].every((k) => Number.isFinite((v as Record<string, unknown>)[k]));

function read(profileId: string): Record<string, WatchProgress> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(storageKey(profileId)) ?? "{}");
    if (!raw || typeof raw !== "object") return {};
    return Object.fromEntries(Object.entries(raw).filter(([, v]) => isProgress(v))) as Record<string, WatchProgress>;
  } catch {
    return {};
  }
}

const write = (profileId: string, all: Record<string, WatchProgress>) => localStorage.setItem(storageKey(profileId), JSON.stringify(all));

/** Most recent first. */
export async function listProgress(profileId: string): Promise<WatchProgress[]> {
  return Object.values(read(profileId)).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getProgress(profileId: string, key: string): Promise<WatchProgress | null> {
  return read(profileId)[key] ?? null;
}

/** Saves the position; a video near its end, or barely started, is forgotten instead. */
export async function saveProgress(profileId: string, entry: Omit<WatchProgress, "updatedAt">): Promise<void> {
  const all = read(profileId);
  const finished = entry.duration > 0 && entry.position / entry.duration >= FINISHED_RATIO;
  if (finished || entry.position < MIN_POSITION) delete all[entry.key];
  else all[entry.key] = { ...entry, updatedAt: Date.now() };
  write(profileId, all);
}

export async function clearProgress(profileId: string, key: string): Promise<void> {
  const all = read(profileId);
  delete all[key];
  write(profileId, all);
}
