import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { NowPlaying } from "@/plugins/NowPlaying";
import { createMemoryLibrary, createPlayer, getServices, setServices } from "@/plugins/services";
import { VideoPlayer } from "./VideoPlayer";
import { restoreSources, type MediaEntry, type MediaSource } from "./mediaSources";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const BASE = "http://127.0.0.1:5555";
const nas: MediaSource = { id: "s1", name: "DokKodi NAS", address: "10.0.0.2:8200", kind: "dlna", mediaCount: 2 };
const media: MediaEntry[] = [
  { id: "64$1", title: "Gumball 1", kind: "video", mime: "video/x-matroska", captions: false },
  { id: "64$2", title: "MrBeast Games", kind: "video", mime: "video/webm", captions: true },
];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** The media server's routes; `refuse` makes POST /sources fail with that code. */
function server({ refuse = "" } = {}) {
  let known: MediaSource[] = [];
  return vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace(BASE, "");
    if (path === "/sources" && init?.method === "POST") {
      if (refuse) return json({ error: refuse, detail: "" }, 422);
      known = [nas];
      return json(nas, 201);
    }
    if (path === "/sources") return json(known);
    if (path === "/sources/s1/media") return json(media);
    if (path === "/sources/s1" && init?.method === "DELETE") {
      known = [];
      return new Response(null, { status: 204 });
    }
    return json({ error: "unknown_source" }, 404);
  });
}

beforeEach(() => {
  localStorage.clear();
  setServices({ library: createMemoryLibrary(), player: createPlayer() });
  let streams = 0;
  vi.mocked(invoke)
    .mockReset()
    .mockImplementation(async (cmd) => {
      if (cmd === "server_info") return { apiPort: 4242, mediaPort: 5555 };
      if (cmd === "open_stream") return { id: `st${++streams}`, url: `${BASE}/player/streams/st${streams}` };
      return undefined;
    });
});
afterEach(() => vi.unstubAllGlobals());

const renderPlayer = () =>
  render(
    <>
      <NowPlaying />
      <VideoPlayer />
    </>,
  );

async function addNas(user = userEvent.setup()) {
  const input = await screen.findByLabelText("Adresse du serveur de médias");
  await user.clear(input);
  await user.type(input, "10.0.0.2:8200");
  await user.click(screen.getByRole("button", { name: "Ajouter la source" }));
  return user;
}

it("adds a NAS, confirms it, lists its media and plays one", async () => {
  vi.stubGlobal("fetch", server());
  const { container } = renderPlayer();
  const user = await addNas();

  expect(await screen.findByRole("status")).toHaveTextContent("serveur DLNA valide, 2 média(s)");
  expect(fetch).toHaveBeenCalledWith(`${BASE}/sources`, expect.objectContaining({ method: "POST", body: '{"address":"10.0.0.2:8200"}' }));
  await user.click(await screen.findByRole("button", { name: /MrBeast Games/ }));

  await waitFor(() => expect(container.querySelector("video")).toHaveAttribute("src", `${BASE}/player/streams/st1`));
  expect(invoke).toHaveBeenCalledWith("open_stream", { origin: { kind: "nas", sourceId: "s1", mediaId: "64$2" } });
  expect(JSON.parse(localStorage.getItem("dokkodi.sources")!)).toEqual(["10.0.0.2:8200"]);
});

it("shows the captions of the media that have some", async () => {
  vi.stubGlobal("fetch", server());
  const { container } = renderPlayer();
  const user = await addNas();

  await user.click(await screen.findByRole("button", { name: /MrBeast Games/ }));
  await waitFor(() => expect(container.querySelector("track")).toBeInTheDocument());
  const track = container.querySelector("track")!;
  expect(track).toHaveAttribute("src", `${BASE}/sources/s1/media/64%242/captions`);
  expect(track).toHaveAttribute("kind", "captions");
  expect(track).toHaveAttribute("default");
  expect(container.querySelector("video")).toHaveAttribute("crossorigin", "anonymous");

  await user.click(screen.getByRole("button", { name: /Gumball 1/ }));
  await waitFor(() => expect(container.querySelector("video")).toHaveAttribute("src", `${BASE}/player/streams/st2`));
  expect(invoke).toHaveBeenCalledWith("close_stream", { id: "st1" });
  expect(container.querySelector("track")).not.toHaveAttribute("src");
});

it("suggests the local dev NAS", async () => {
  vi.stubGlobal("fetch", server());
  render(<VideoPlayer />);
  expect(await screen.findByLabelText("Adresse du serveur de médias")).toHaveValue("http://127.0.0.1:8200");
});

it("explains why a source is refused and does not keep it", async () => {
  vi.stubGlobal("fetch", server({ refuse: "not_media_server" }));
  render(<VideoPlayer />);
  await addNas();

  expect(await screen.findByRole("alert")).toHaveTextContent("n'est pas un serveur de médias");
  expect(screen.queryByRole("list", { name: "Sources" })).toBeNull();
  expect(localStorage.getItem("dokkodi.sources")).toBeNull();
});

it("lists a source the server already has when adding it again", async () => {
  let added = false;
  const base = server();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === `${BASE}/sources` && init?.method === "POST") return json({ error: "already_added" }, 409);
      if (url === `${BASE}/sources`) return json(added ? [nas] : ((added = true), []));
      return base(url, init);
    }),
  );
  render(<VideoPlayer />);
  await addNas();

  expect(await screen.findByRole("alert")).toHaveTextContent("déjà ajoutée");
  expect(await screen.findByRole("button", { name: "DokKodi NAS" })).toBeInTheDocument();
});

it("adds the saved sources again at startup, and forgets a removed one", async () => {
  localStorage.setItem("dokkodi.sources", JSON.stringify(["10.0.0.2:8200"]));
  vi.stubGlobal("fetch", server());
  const user = userEvent.setup();
  render(<VideoPlayer />);

  const list = await screen.findByRole("list", { name: "Sources" });
  expect(within(list).getByRole("button", { name: "DokKodi NAS" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Retirer DokKodi NAS" }));

  expect(screen.queryByRole("list", { name: "Sources" })).toBeNull();
  expect(JSON.parse(localStorage.getItem("dokkodi.sources")!)).toEqual([]);
});

it("restores the sources in the saved order, whichever answers first", async () => {
  const addresses = ["10.0.0.1:8200", "10.0.0.2:8200", "10.0.0.3:8200", "10.0.0.4:8200"];
  localStorage.setItem("dokkodi.sources", JSON.stringify(addresses));
  const known: MediaSource[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== "POST") return json(known);
      const { address } = JSON.parse(init.body as string) as { address: string };
      const n = addresses.indexOf(address);
      await new Promise((r) => setTimeout(r, (4 - n) * 10)); // the first saved answers last
      if (n % 2 === 1) return json({ error: "unreachable" }, 502);
      known.push({ ...nas, id: `s${n}`, name: address, address });
      return json(known[known.length - 1], 201);
    }),
  );

  const { sources, failed } = await restoreSources();
  expect(sources.map((s) => s.address)).toEqual([addresses[0], addresses[2]]);
  expect(failed.map((f) => f.address)).toEqual([addresses[1], addresses[3]]);
});

it("says so when the media server cannot be reached", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
  render(<VideoPlayer />);
  expect(await screen.findByRole("alert")).toHaveTextContent("serveur de médias");
});

it("stops the playback of a source that is removed", async () => {
  vi.stubGlobal("fetch", server());
  renderPlayer();
  const user = await addNas();
  await user.click(await screen.findByRole("button", { name: /Gumball 1/ }));
  expect(getServices().player.state().title).toBe("Gumball 1");

  await user.click(screen.getByRole("button", { name: "Retirer DokKodi NAS" }));
  expect(getServices().player.state().status).toBe("stopped");
  expect(screen.queryByRole("region", { name: "Lecture en cours" })).toBeNull();
});
