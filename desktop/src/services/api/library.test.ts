import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { backup, backupMedia, fakeMediaServer, nas, nasMedia } from "@/test-utils/mediaServer";
import { forgetServerInfo } from "./client";
import { getVideoLibrary, itemKey, streamUrl } from "./library";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

beforeEach(() => {
  localStorage.clear();
  forgetServerInfo();
  vi.mocked(invoke).mockResolvedValue({ apiPort: 4242, mediaPort: 5555 });
});
afterEach(() => vi.unstubAllGlobals());

it("gathers the videos of every source", async () => {
  vi.stubGlobal("fetch", fakeMediaServer({ sources: [nas, backup], media: { s1: nasMedia, s2: backupMedia } }));
  const library = await getVideoLibrary();
  expect(library.failures).toEqual([]);
  expect(library.sources.map((s) => s.name)).toEqual(["Living-room NAS", "Backup"]);
  expect(library.sources[0].items).toEqual([
    expect.objectContaining({ key: "s1/64$1", title: "Big Buck Bunny", format: "MP4", sourceName: "Living-room NAS" }),
    expect.objectContaining({ key: "s1/64$2", format: "MKV" }),
  ]);
});

it("keeps the readable sources when one fails, and reports the others", async () => {
  localStorage.setItem("dokkodi.sources", JSON.stringify(["10.0.0.9:8200"]));
  vi.stubGlobal("fetch", fakeMediaServer({ sources: [nas, backup], media: { s1: nasMedia }, fail: { "/sources/s2/media": "browse_failed" } }));
  const library = await getVideoLibrary();
  expect(library.sources.map((s) => s.id)).toEqual(["s1"]);
  expect(library.failures).toEqual([
    { source: "10.0.0.9:8200", error: expect.objectContaining({ code: "unreachable" }) },
    { source: "Backup", error: expect.objectContaining({ code: "browse_failed" }) },
  ]);
});

it("fails as a whole when the server cannot be reached", async () => {
  vi.mocked(invoke).mockResolvedValue(null);
  await expect(getVideoLibrary()).rejects.toMatchObject({ code: "server_down" });
});

it("stops when aborted", async () => {
  vi.stubGlobal("fetch", fakeMediaServer({ sources: [nas], media: { s1: nasMedia } }));
  const controller = new AbortController();
  controller.abort();
  await expect(getVideoLibrary(controller.signal)).rejects.toMatchObject({ code: "aborted" });
});

it("builds stream URLs", async () => {
  expect(await streamUrl("s1", "64$1")).toBe("http://127.0.0.1:5555/sources/s1/media/64%241");
  expect(itemKey("a", "b")).toBe("a/b");
});
