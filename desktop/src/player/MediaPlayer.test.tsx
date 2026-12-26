import { fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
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
