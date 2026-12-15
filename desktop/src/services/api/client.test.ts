import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { forgetServerInfo, mediaBaseUrl, request } from "./client";
import { ApiError, toApiError } from "./errors";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  forgetServerInfo();
  vi.mocked(invoke).mockReset().mockResolvedValue({ apiPort: 4242, mediaPort: 5555 });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("serverInfo", () => {
  it("asks the ports once", async () => {
    expect(await mediaBaseUrl()).toBe("http://127.0.0.1:5555");
    await mediaBaseUrl();
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("fails with server_down, and asks again next time", async () => {
    vi.mocked(invoke).mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("no ipc"));
    await expect(mediaBaseUrl()).rejects.toMatchObject({ code: "server_down" });
    await expect(mediaBaseUrl()).rejects.toMatchObject({ code: "server_down", detail: "no ipc" });
    expect(await mediaBaseUrl()).toBe("http://127.0.0.1:5555");
    expect(invoke).toHaveBeenCalledTimes(3);
  });
});

describe("request", () => {
  it("sends JSON and reads JSON", async () => {
    const fetch = vi.fn(async () => json({ id: "s1" }, 201));
    vi.stubGlobal("fetch", fetch);
    expect(await request("/sources", { method: "POST", body: { address: "a" } })).toEqual({ id: "s1" });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://127.0.0.1:5555/sources");
    expect(init).toMatchObject({ method: "POST", body: '{"address":"a"}', headers: { "Content-Type": "application/json" } });
  });

  it("returns nothing on 204", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
    expect(await request("/x", { method: "DELETE" })).toBeUndefined();
  });

  it("keeps the server's error code and detail", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "not_upnp", detail: "no root" }, 422)));
    const e = await request("/x").catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e).toMatchObject({ code: "not_upnp", detail: "no root", status: 422, retryable: false });
  });

  it("falls back to the HTTP status", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("oops", { status: 503 })));
    await expect(request("/x")).rejects.toMatchObject({ code: "http_503", retryable: true });
  });

  it("reports an unreadable success as bad_response", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 200 })));
    await expect(request("/x")).rejects.toMatchObject({ code: "bad_response" });
  });

  it("reports a network failure as server_down", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    await expect(request("/x")).rejects.toMatchObject({ code: "server_down", retryable: true });
  });

  it("gives up after the timeout", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_: string, init: RequestInit) =>
          new Promise((_r, reject) => init.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))),
      ),
    );
    const pending = request("/slow", { timeoutMs: 1000 }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await pending).toMatchObject({ code: "timeout" });
  });

  it("stops when the caller aborts", async () => {
    const controller = new AbortController();
    vi.stubGlobal(
      "fetch",
      vi.fn((_: string, init: RequestInit) => {
        controller.abort();
        return Promise.reject(init.signal!.aborted ? new DOMException("aborted", "AbortError") : new Error("not forwarded"));
      }),
    );
    await expect(request("/x", { signal: controller.signal, retries: 2 })).rejects.toMatchObject({ code: "aborted" });
    await expect(request("/x", { signal: controller.signal })).rejects.toMatchObject({ code: "aborted" });
  });

  it("retries what is retryable, not the rest", async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("down"))
      .mockResolvedValueOnce(json({ error: "boom" }, 500))
      .mockResolvedValueOnce(json(["ok"]));
    vi.stubGlobal("fetch", fetch);
    expect(await request("/x", { retries: 2, retryDelayMs: 0 })).toEqual(["ok"]);
    expect(fetch).toHaveBeenCalledTimes(3);

    const refused = vi.fn(async () => json({ error: "already_added" }, 409));
    vi.stubGlobal("fetch", refused);
    await expect(request("/x", { retries: 3, retryDelayMs: 0 })).rejects.toMatchObject({ code: "already_added" });
    expect(refused).toHaveBeenCalledTimes(1);
  });
});

describe("toApiError", () => {
  it("keeps codes and wraps the rest", () => {
    const api = new ApiError("timeout");
    expect(toApiError(api)).toBe(api);
    expect(toApiError({ code: "unreachable", detail: "d" })).toMatchObject({ code: "unreachable", detail: "d" });
    expect(toApiError({ code: "x", detail: 3 })).toMatchObject({ code: "x", detail: "" });
    expect(toApiError(new Error("bad"))).toMatchObject({ code: "unknown", detail: "bad" });
    expect(toApiError("str")).toMatchObject({ code: "unknown", detail: "str" });
    expect(new ApiError("c", "d").message).toBe("c: d");
  });
});
