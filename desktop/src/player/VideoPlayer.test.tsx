import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { VideoPlayer } from "./VideoPlayer";
import type { MediaEntry, MediaSource } from "./mediaSources";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const BASE = "http://127.0.0.1:5555";
const nas: MediaSource = { id: "s1", name: "DokKodi NAS", address: "10.0.0.2:8200", kind: "dlna", mediaCount: 2 };
const media: MediaEntry[] = [
  { id: "64$1", title: "Gumball 1", kind: "video", mime: "video/x-matroska" },
  { id: "64$2", title: "MrBeast Games", kind: "video", mime: "video/webm" },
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
  vi.mocked(invoke).mockResolvedValue({ apiPort: 4242, mediaPort: 5555 });
});
afterEach(() => vi.unstubAllGlobals());

async function addNas(user = userEvent.setup()) {
  const input = await screen.findByLabelText("Adresse du serveur de médias");
  await user.clear(input);
  await user.type(input, "10.0.0.2:8200");
  await user.click(screen.getByRole("button", { name: "Ajouter la source" }));
  return user;
}

it("adds a NAS, confirms it, lists its media and plays one", async () => {
  vi.stubGlobal("fetch", server());
  const { container } = render(<VideoPlayer />);
  const user = await addNas();

  expect(await screen.findByRole("status")).toHaveTextContent("serveur DLNA valide, 2 média(s)");
  expect(fetch).toHaveBeenCalledWith(`${BASE}/sources`, expect.objectContaining({ method: "POST", body: '{"address":"10.0.0.2:8200"}' }));
  await user.click(await screen.findByRole("button", { name: /MrBeast Games/ }));

  expect(container.querySelector("video")!.getAttribute("src")).toBe(`${BASE}/sources/s1/media/64%242`);
  expect(JSON.parse(localStorage.getItem("dokkodi.sources")!)).toEqual(["10.0.0.2:8200"]);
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

it("says so when the media server cannot be reached", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
  render(<VideoPlayer />);
  expect(await screen.findByRole("alert")).toHaveTextContent("serveur de médias");
});
