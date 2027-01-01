import { describe, expect, it, vi } from "vitest";
import { createMemoryLibrary, createPlayer, getServices, setServices } from "./services";

describe("memory library", () => {
  const item = (id: string, title: string, kind: "movie" | "track" = "movie") => ({ id, title, kind });

  it("adds without duplicates, filters by kind and text, and limits", async () => {
    const lib = createMemoryLibrary();
    await lib.add(item("1", "Sintel"));
    await lib.add(item("1", "Sintel again"));
    await lib.add(item("2", "Big Buck Bunny"));
    await lib.add(item("3", "Song", "track"));
    expect(await lib.query({ limit: 10 })).toHaveLength(3);
    expect(await lib.query({ kind: "track", limit: 10 })).toHaveLength(1);
    expect((await lib.query({ text: "BUNNY", limit: 10 }))[0].id).toBe("2");
    expect(await lib.query({ limit: 1 })).toHaveLength(1);
  });

  it("notifies subscribers until they unsubscribe", async () => {
    const lib = createMemoryLibrary();
    const fn = vi.fn();
    const off = lib.subscribe(fn);
    await lib.add(item("1", "A"));
    off();
    await lib.add(item("2", "B"));
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe("player", () => {
  it("follows play, pause, resume, seek, stop and emits an event for each", () => {
    const p = createPlayer();
    const events: string[] = [];
    p.subscribe((e) => events.push(e.kind));

    p.play({ title: "Sintel", origin: { kind: "plugin", pluginId: "a.a", url: "https://archive.org/x.mp4" } });
    expect(p.state()).toMatchObject({ status: "playing", title: "Sintel" });
    p.pause();
    expect(p.state().status).toBe("paused");
    p.resume();
    p.seek(42);
    expect(p.state().position).toBe(42);
    p.stop();
    expect(p.state()).toEqual({ status: "stopped", position: 0 });
    expect(events).toEqual(["play", "pause", "resume", "seek", "stop"]);
  });

  it("ignores commands that make no sense in the current state", () => {
    const p = createPlayer();
    const fn = vi.fn();
    p.subscribe(fn);
    p.pause();
    p.resume();
    p.seek(5);
    p.stop();
    expect(fn).not.toHaveBeenCalled();
    p.play({ title: "A", origin: { kind: "plugin", pluginId: "a.a", url: "u" } });
    p.resume(); // already playing
    p.pause();
    p.pause(); // already paused
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("follows the video: progress is silent, the end pauses and can be replayed", () => {
    const p = createPlayer();
    const events: string[] = [];
    p.subscribe((e) => events.push(`${e.kind} ${e.position}`));
    p.progress(3);
    p.ended();
    expect(p.state()).toEqual({ status: "stopped", position: 0 });

    p.play({ title: "A", origin: { kind: "nas", sourceId: "s", mediaId: "m" } });
    p.progress(12);
    p.ended();
    expect(p.state()).toMatchObject({ status: "paused", position: 12 });
    p.resume();
    expect(events).toEqual(["play 0", "ended 12", "resume 12"]);
  });

  it("stops notifying after unsubscribe", () => {
    const p = createPlayer();
    const fn = vi.fn();
    p.subscribe(fn)();
    p.play({ title: "A", origin: { kind: "plugin", pluginId: "a.a", url: "u" } });
    expect(fn).not.toHaveBeenCalled();
  });
});

describe("services registry", () => {
  it("lets the app replace the services with real ones", () => {
    const before = getServices();
    const fake = { library: createMemoryLibrary(), player: createPlayer() };
    setServices(fake);
    expect(getServices()).toBe(fake);
    setServices(before);
  });
});
