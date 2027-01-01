import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { NowPlaying } from "./NowPlaying";
import { createMemoryLibrary, createPlayer, setServices, type MediaOrigin, type PlayerService } from "./services";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const origin = (n: number): MediaOrigin => ({ kind: "plugin", pluginId: "a.a", url: `https://h.example.com/${n}.mp4` });
type Opening = { resolve: (id: string) => void; reject: (error: unknown) => void };
let openings: Opening[];
let player: PlayerService;

beforeEach(() => {
  openings = [];
  player = createPlayer();
  setServices({ library: createMemoryLibrary(), player });
  vi.mocked(invoke)
    .mockReset()
    .mockImplementation((cmd) =>
      cmd === "open_stream"
        ? new Promise((resolve, reject) =>
            openings.push({ resolve: (id) => resolve({ id, url: `http://127.0.0.1:1/player/streams/${id}` }), reject }),
          )
        : Promise.resolve(undefined),
    );
});

const play = (n: number) => act(async () => player.play({ title: `Film ${n}`, origin: origin(n) }));
const closed = () => vi.mocked(invoke).mock.calls.filter(([c]) => c === "close_stream").map(([, a]) => (a as { id: string }).id);

it("plays a plugin's media through a stream of the Rust player, and closes it on stop", async () => {
  const { container } = render(<NowPlaying />);
  await play(1);
  expect(invoke).toHaveBeenCalledWith("open_stream", { origin: origin(1) });
  expect(screen.getByText("Ouverture du flux…")).toBeInTheDocument();
  await act(async () => openings[0].resolve("one"));
  expect(container.querySelector("video")).toHaveAttribute("src", "http://127.0.0.1:1/player/streams/one");
  expect(container.innerHTML).not.toContain("h.example.com");

  await act(async () => player.stop());
  expect(container.querySelector("video")).toBeNull();
  expect(closed()).toEqual(["one"]);
});

it("plays the last media asked for, whichever stream opens first", async () => {
  const { container } = render(<NowPlaying />);
  await play(1);
  await play(2);
  await act(async () => openings[1].resolve("two"));
  await act(async () => openings[0].resolve("one"));
  expect(container.querySelector("video")).toHaveAttribute("src", expect.stringMatching(/two$/));
  expect(closed()).toEqual(["one"]);
});

it("opens a new stream when the same media is played again", async () => {
  render(<NowPlaying />);
  await play(1);
  await play(1);
  expect(openings).toHaveLength(2);
});

it("says why a stream cannot be opened, until something else is played", async () => {
  render(<NowPlaying />);
  await play(1);
  await act(async () => openings[0].reject({ error: "refused", detail: "x" }));
  expect(screen.getByRole("alert")).toHaveTextContent("n'est pas autorisée");
  expect(player.state().status).toBe("stopped");
  await play(2);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("stops and says so when the video cannot be read", async () => {
  const { container } = render(<NowPlaying />);
  await play(1);
  await act(async () => openings[0].resolve("one"));
  fireEvent.error(container.querySelector("video")!);
  expect(screen.getByRole("alert")).toHaveTextContent("Lecture impossible");
  expect(closed()).toEqual(["one"]);
});
