// The front side of the QuickJS engines (plugin_runtime.rs), with the few Worker methods Plugin.ts uses.
import { Channel, invoke } from "@tauri-apps/api/core";

export type Sandbox = {
  onmessage: ((e: MessageEvent) => void) | null;
  onerror: (() => void) | null;
  /** The engine stopped the plugin, and says why. */
  onfatal?: ((why: string) => void) | null;
  postMessage(message: unknown): void;
  terminate(): void;
};

let cleanup: Promise<unknown> | undefined;

export function createSandbox(code: string): Sandbox {
  const channel = new Channel<string>();
  // Engines left by a previous load of this page are stopped first, once.
  cleanup ??= invoke("plugin_stop_all");
  const id = cleanup.then(() => invoke<number>("plugin_start", { code, onMessage: channel }));

  const sandbox: Sandbox = {
    onmessage: null,
    onerror: null,
    postMessage(message) {
      void id.then((engine) => invoke("plugin_post", { id: engine, message: JSON.stringify(message) }));
    },
    terminate() {
      channel.onmessage = () => undefined;
      void id.then((engine) => invoke("plugin_stop", { id: engine }));
    },
  };
  channel.onmessage = (json) => {
    const data = JSON.parse(json) as { type?: string; reason?: string };
    if (data.type === "fatal") sandbox.onfatal?.(String(data.reason));
    else sandbox.onmessage?.({ data } as MessageEvent);
  };
  id.catch(() => sandbox.onerror?.());
  return sandbox;
}
