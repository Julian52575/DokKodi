import { invoke } from "@tauri-apps/api/core";
import { expect, it, vi } from "vitest";

vi.unmock("@/plugins/runtime");
const channels: { onmessage: (json: string) => void }[] = [];
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (command: string) => (command === "plugin_start" ? 7 : undefined)),
  Channel: class {
    onmessage = () => undefined;
    constructor() {
      channels.push(this);
    }
  },
}));

it("talks to the engine and reports why it was stopped", async () => {
  const { createSandbox } = await import("./runtime");
  const sandbox = createSandbox("code");
  sandbox.onmessage = vi.fn();
  sandbox.onfatal = vi.fn();
  sandbox.postMessage({ type: "ping" });
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith("plugin_post", { id: 7, message: '{"type":"ping"}' }));

  channels[0].onmessage('{"type":"pong"}');
  expect(sandbox.onmessage).toHaveBeenCalledWith({ data: { type: "pong" } });
  channels[0].onmessage('{"type":"fatal","reason":"mémoire dépassée"}');
  expect(sandbox.onfatal).toHaveBeenCalledWith("mémoire dépassée");

  sandbox.terminate();
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith("plugin_stop", { id: 7 }));
});
