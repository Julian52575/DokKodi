// What the app offers to plugins besides the UI: the media library and the player.
// These are INTERFACES, so an implementation can change without any plugin changing: implement the
// same interface and call `setServices`. The library is still in memory (no SQLite yet).

import { useSyncExternalStore } from "react";

export type MediaKind = "movie" | "episode" | "track" | "podcast";
export type LibraryItem = { id: string; title: string; kind: MediaKind; year?: number; origin?: MediaOrigin };
export type LibraryQuery = { kind?: MediaKind; text?: string; limit: number };

export interface LibraryService {
  query(q: LibraryQuery): Promise<LibraryItem[]>;
  add(item: LibraryItem): Promise<void>;
  subscribe(fn: () => void): () => void;
}

/** Where a media comes from. Only the Rust player (`player.rs`) opens it. */
export type MediaOrigin = { kind: "nas"; sourceId: string; mediaId: string } | { kind: "plugin"; pluginId: string; url: string };
export type Playable = { title: string; origin: MediaOrigin; captions?: string };

export type PlaybackEvent = { kind: "play" | "pause" | "resume" | "stop" | "ended" | "seek"; title?: string; position: number };
export type PlayerState = { status: "stopped" | "playing" | "paused"; title?: string; origin?: MediaOrigin; captions?: string; position: number };

export interface PlayerService {
  play(media: Playable): void;
  pause(): void;
  resume(): void;
  stop(): void;
  seek(seconds: number): void;
  /** From the `<video>`: how far it is. Not an event, plugins read it with state(). */
  progress(seconds: number): void;
  /** From the `<video>`: it reached the end. resume() plays it again. */
  ended(): void;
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

/** What should be playing. `MediaPlayer` makes the `<video>` follow it, and reports back what the user does there. */
export function createPlayer(): PlayerService {
  let state: PlayerState = { status: "stopped", position: 0 };
  const listeners = new Set<(e: PlaybackEvent) => void>();
  // The state is updated BEFORE announcing, so a listener that reads state() sees the new one.
  const emit = (kind: PlaybackEvent["kind"], from: PlayerState = state) =>
    listeners.forEach((l) => l({ kind, title: from.title, position: from.position }));
  return {
    play(media) {
      // A copy, so that each playback has its own origin object, even of the same media.
      state = { status: "playing", title: media.title, origin: { ...media.origin }, captions: media.captions, position: 0 };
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
    progress(seconds) {
      if (state.status !== "stopped") state = { ...state, position: seconds };
    },
    ended() {
      if (state.status === "stopped") return;
      state = { ...state, status: "paused" };
      emit("ended");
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

let current: Services = { library: createMemoryLibrary(), player: createPlayer() };
export const getServices = () => current;
export const setServices = (s: Services) => {
  current = s;
};

export function usePlayerState(): PlayerState {
  const { player } = getServices();
  return useSyncExternalStore(player.subscribe, player.state);
}
