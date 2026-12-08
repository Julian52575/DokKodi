import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { VideoPlayer, type MediaEntry } from "./VideoPlayer";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const catalog: MediaEntry[] = [
  { id: "gumball-1", title: "Gumball 1", subtitles: [] },
  { id: "mrbeast-games", title: "MrBeast Games", subtitles: [{ id: "mrbeast-games-fr-vtt", lang: "fr", label: "Français" }] },
];

beforeEach(() => {
  vi.mocked(invoke).mockResolvedValue({ apiPort: 4242, mediaPort: 5555 });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(catalog))));
});
afterEach(() => vi.unstubAllGlobals());

it("plays the chosen media from the media server, with its subtitles", async () => {
  const { container } = render(<VideoPlayer />);
  await userEvent.click(await screen.findByRole("button", { name: "MrBeast Games" }));

  expect(fetch).toHaveBeenCalledWith("http://127.0.0.1:5555/media");
  const video = container.querySelector("video")!;
  expect(video.getAttribute("src")).toBe("http://127.0.0.1:5555/media/mrbeast-games");
  const track = video.querySelector("track")!;
  expect(track.getAttribute("src")).toBe("http://127.0.0.1:5555/media/mrbeast-games-fr-vtt");
  expect(track.getAttribute("srclang")).toBe("fr");
});

it("says so when the media server cannot be reached", async () => {
  vi.mocked(fetch).mockRejectedValue(new TypeError("offline"));
  render(<VideoPlayer />);
  expect(await screen.findByRole("alert")).toHaveTextContent("serveur de médias");
});
