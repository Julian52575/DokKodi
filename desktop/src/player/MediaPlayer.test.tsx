import { fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryLibrary, createPlayer, setServices, type PlayerService } from "@/plugins/services";
import { MediaPlayer } from "./MediaPlayer";

// jsdom has no text tracks.
let track: { mode: string };
let textTracks: EventTarget;
beforeEach(() => {
  track = { mode: "disabled" };
  textTracks = new EventTarget();
  Object.defineProperty(HTMLTrackElement.prototype, "track", { configurable: true, get: () => track });
  Object.defineProperty(HTMLMediaElement.prototype, "textTracks", { configurable: true, get: () => textTracks });
});
afterEach(() => {
  Reflect.deleteProperty(HTMLTrackElement.prototype, "track");
  Reflect.deleteProperty(HTMLMediaElement.prototype, "textTracks");
});

function change(mode: string) {
  track.mode = mode;
  textTracks.dispatchEvent(new Event("change"));
}

it("keeps the captions on when the webview disables them, however often", () => {
  render(<MediaPlayer src="/v" captions="/c" />);
  expect(track.mode).toBe("showing");
  change("disabled");
  expect(track.mode).toBe("showing");
  change("disabled");
  expect(track.mode).toBe("showing");
});

it.each(["pointerDown", "keyDown"] as const)("lets the user turn them off (%s)", (event) => {
  const { container } = render(<MediaPlayer src="/v" captions="/c" />);
  fireEvent[event](container.querySelector("video")!);
  change("disabled");
  expect(track.mode).toBe("disabled");
});

it("says when there are no captions, and turns nothing on", () => {
  const { container } = render(<MediaPlayer src="/v" />);
  expect(container.querySelector("video")).toHaveAttribute("src", "/v");
  const el = container.querySelector("track")!;
  expect(el).toHaveAttribute("label", "Aucun sous-titre");
  expect(el).not.toHaveAttribute("src");
  expect(el).not.toHaveAttribute("default");
  expect(track.mode).toBe("disabled");
});

describe("in step with the player service", () => {
  let player: PlayerService;
  let events: string[];
  let video: HTMLVideoElement;
  let paused: boolean;

  beforeEach(() => {
    player = createPlayer();
    setServices({ library: createMemoryLibrary(), player });
    player.play({ title: "Film", origin: { kind: "nas", sourceId: "s", mediaId: "m" } });
    events = [];
    player.subscribe((e) => events.push(e.kind));
    paused = true;
    // Like a webview: play() and pause() fire their event.
    vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockImplementation(() => paused);
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(async function (this: HTMLMediaElement) {
      paused = false;
      fireEvent.play(this);
    });
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) {
      paused = true;
      fireEvent.pause(this);
    });
  });
  afterEach(() => vi.restoreAllMocks());

  const mount = () => {
    const r = render(<MediaPlayer src="/v" />);
    video = r.container.querySelector("video")!;
    return r;
  };

  it("starts, and obeys the commands of the app and its plugins without echoing them", () => {
    mount();
    expect(paused).toBe(false);
    player.pause();
    expect(paused).toBe(true);
    player.resume();
    expect(paused).toBe(false);
    player.seek(42);
    expect(video.currentTime).toBe(42);
    fireEvent.seeking(video);
    expect(events).toEqual(["pause", "resume", "seek"]);
  });

  it("reports what the user does on the video", () => {
    mount();
    video.pause();
    expect(player.state().status).toBe("paused");
    void video.play();
    video.currentTime = 90;
    fireEvent.seeking(video);
    video.currentTime = 91;
    fireEvent.timeUpdate(video);
    expect(player.state()).toMatchObject({ status: "playing", position: 91 });
    fireEvent.ended(video);
    expect(events).toEqual(["pause", "resume", "seek", "ended"]);
  });

  it("does not start when it was paused, and starts where it was moved, before the stream opened", () => {
    player.seek(30);
    player.pause();
    mount();
    expect(paused).toBe(true);
    expect(video.currentTime).toBe(30);
  });

  it("says it is paused when the webview refuses to start", async () => {
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValue(new DOMException("", "NotAllowedError"));
    mount();
    await vi.waitFor(() => expect(player.state().status).toBe("paused"));
  });

  it("no longer touches the player once removed", () => {
    mount().unmount();
    fireEvent.pause(video);
    expect(player.state().status).toBe("playing");
  });
});
