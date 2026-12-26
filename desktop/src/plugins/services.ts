// What the app offers to plugins besides the UI: the media library and the player.
// These are INTERFACES with an in-memory implementation, so plugins work today. When the real
// library (SQLite…) and the real player (libmpv…) exist, implement the same interfaces and call
// `setServices`: no plugin has to change.

export type MediaKind = "movie" | "episode" | "track" | "podcast";
export type LibraryItem = { id: string; title: string; kind: MediaKind; year?: number; url?: string };
export type LibraryQuery = { kind?: MediaKind; text?: string; limit: number };

export interface LibraryService {
  query(q: LibraryQuery): Promise<LibraryItem[]>;
  add(item: LibraryItem): Promise<void>;
  subscribe(fn: () => void): () => void;
}

export type PlaybackEvent = { kind: "play" | "pause" | "resume" | "stop" | "ended" | "seek"; title?: string; position: number };
export type PlayerState = { status: "stopped" | "playing" | "paused"; title?: string; url?: string; position: number };

export interface PlayerService {
  play(media: { title: string; url: string }): void;
  pause(): void;
  resume(): void;
  stop(): void;
  seek(seconds: number): void;
  state(): PlayerState;
  /** Playback events (also forwarded to plugins that asked for `playback.events`). */
  subscribe(fn: (e: PlaybackEvent) => void): () => void;
}

export function createMemoryLibrary(): LibraryService {
  const items: LibraryItem[] = [];
  const listeners = new Set<() => void>();
  return {
    async query({ kind, text, limit }) {
      const t = text?.toLowerCase();
      return items.filter((i) => (!kind || i.kind === kind) && (!t || i.title.toLowerCase().includes(t))).slice(0, limit);
    },
    async add(item) {
      if (!items.some((i) => i.id === item.id)) items.push(item);
      listeners.forEach((l) => l());
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}

/** A player that only keeps the state and emits events: it plays nothing (no libmpv yet). */
export function createMemoryPlayer(): PlayerService {
  let state: PlayerState = { status: "stopped", position: 0 };
  const listeners = new Set<(e: PlaybackEvent) => void>();
  // The state is updated BEFORE announcing, so a listener that reads state() sees the new one.
  const emit = (kind: PlaybackEvent["kind"], from: PlayerState = state) =>
    listeners.forEach((l) => l({ kind, title: from.title, position: from.position }));
  return {
    play(media) {
      state = { status: "playing", title: media.title, url: media.url, position: 0 };
      emit("play");
    },
    pause() {
      if (state.status !== "playing") return;
      state = { ...state, status: "paused" };
      emit("pause");
    },
    resume() {
      if (state.status !== "paused") return;
      state = { ...state, status: "playing" };
      emit("resume");
    },
    stop() {
      if (state.status === "stopped") return;
      const last = state;
      state = { status: "stopped", position: 0 };
      emit("stop", last);
    },
    seek(seconds) {
      if (state.status === "stopped") return;
      state = { ...state, position: seconds };
      emit("seek");
    },
    state: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}

export type Services = { library: LibraryService; player: PlayerService };

let current: Services = { library: createMemoryLibrary(), player: createMemoryPlayer() };
export const getServices = () => current;
export const setServices = (s: Services) => {
  current = s;
};
