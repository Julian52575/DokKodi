/**
 * Every failed backend call ends up as an `ApiError`. It carries a stable `code`, never a
 * sentence: the UI turns the code into text in the user's language (`errors.<code>` in
 * `src/i18n/messages.ts`), so changing the language also changes the errors already shown.
 */

/** Codes the client itself produces; the server adds its own (`unreachable`, `not_upnp`…). */
export type ClientErrorCode = "server_down" | "timeout" | "aborted" | "bad_response" | "unknown";

/** Worth trying again: the server or the network may come back. */
const RETRYABLE = new Set<string>(["server_down", "timeout", "unreachable"]);

export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly detail = "",
    readonly status?: number,
  ) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "ApiError";
  }

  get retryable(): boolean {
    return RETRYABLE.has(this.code) || (this.status ?? 0) >= 500;
  }
}

/** Turns anything thrown into an `ApiError`, keeping the code of errors that already have one. */
export function toApiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  if (e && typeof e === "object" && "code" in e && typeof e.code === "string") {
    const detail = "detail" in e && typeof e.detail === "string" ? e.detail : "";
    return new ApiError(e.code, detail);
  }
  return new ApiError("unknown", e instanceof Error ? e.message : String(e));
}
