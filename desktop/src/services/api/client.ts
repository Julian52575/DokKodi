import { invoke } from "@tauri-apps/api/core";
import { ApiError, toApiError } from "./errors";

/**
 * The one door to the backend: every HTTP call of the webview goes through `request`, which
 * finds the server, applies a timeout, retries what is worth retrying and turns every failure
 * into an `ApiError`. Feature modules (`library.ts`, `progress.ts`, `player/mediaSources.ts`…)
 * only describe their routes.
 */

export type ServerInfo = { apiPort: number; mediaPort: number };

let info: Promise<ServerInfo> | null = null;

/** The ports of the Rust servers, asked once; a failure is not kept, so the next call asks again. */
export function serverInfo(): Promise<ServerInfo> {
  if (!info) {
    const asked = invoke<ServerInfo | null>("server_info").then(
      (i) => {
        if (!i) throw new ApiError("server_down");
        return i;
      },
      (e: unknown) => {
        throw new ApiError("server_down", e instanceof Error ? e.message : String(e));
      },
    );
    info = asked;
    asked.catch(() => {
      if (info === asked) info = null;
    });
  }
  return info;
}

/** Asks the ports again on the next call (the servers restarted; tests). */
export function forgetServerInfo() {
  info = null;
}

/** The loopback media server: sources, catalogs and streams. */
export const mediaBaseUrl = async () => `http://127.0.0.1:${(await serverInfo()).mediaPort}`;

export type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Sent as JSON. */
  body?: unknown;
  /** Cancels the call (a page left before the answer); it then fails with `aborted`. */
  signal?: AbortSignal;
  /** Default 30 s. Catalog browsing walks the whole NAS, so its routes ask for more. */
  timeoutMs?: number;
  /** Extra attempts for retryable failures (server down, timeout, 5xx). Default 0. */
  retries?: number;
  /** Wait before the first retry, doubled each time. Default 300 ms. */
  retryDelayMs?: number;
};

export const DEFAULT_TIMEOUT_MS = 30_000;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { retries = 0, retryDelayMs = 300 } = options;
  for (let attempt = 0; ; attempt++) {
    try {
      return await once<T>(path, options);
    } catch (e) {
      const error = toApiError(e);
      if (attempt >= retries || !error.retryable || options.signal?.aborted) throw error;
      await wait(retryDelayMs * 2 ** attempt);
    }
  }
}

async function once<T>(path: string, { method = "GET", body, signal, timeoutMs = DEFAULT_TIMEOUT_MS }: RequestOptions): Promise<T> {
  if (signal?.aborted) throw new ApiError("aborted");
  const base = await mediaBaseUrl();

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const forwardAbort = () => controller.abort();
  signal?.addEventListener("abort", forwardAbort);

  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (e) {
    if (signal?.aborted) throw new ApiError("aborted");
    if (timedOut) throw new ApiError("timeout");
    throw new ApiError("server_down", e instanceof Error ? e.message : String(e));
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", forwardAbort);
  }

  if (res.ok) {
    if (res.status === 204) return undefined as T;
    try {
      return (await res.json()) as T;
    } catch {
      throw new ApiError("bad_response", path, res.status);
    }
  }
  const payload = (await res.json().catch(() => ({}))) as { error?: unknown; detail?: unknown };
  throw new ApiError(
    typeof payload.error === "string" ? payload.error : `http_${res.status}`,
    typeof payload.detail === "string" ? payload.detail : "",
    res.status,
  );
}
