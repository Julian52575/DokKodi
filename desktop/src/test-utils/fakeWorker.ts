/// <reference types="node" />
import vm from "node:vm";
import { vi } from "vitest";

// A Worker stand-in that really runs the plugin source (BOOTSTRAP + main.js) in an isolated
// vm context, so tests go through the real sandbox and the real broker.

const sources = new Map<string, string>();
let nextUrl = 0;

class FakeBlob {
  text: string;
  constructor(parts: string[]) {
    this.text = parts.join("");
  }
}

// Globals a real Worker has and that BOOTSTRAP must remove.
const IO_GLOBALS = [
  "fetch", "XMLHttpRequest", "WebSocket", "WebTransport", "EventSource", "importScripts",
  "indexedDB", "caches", "BroadcastChannel", "Worker", "SharedWorker",
];

export class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  terminated = false;
  frozen = false;
  private scope: Record<string, unknown>;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private listeners: ((e: { data: unknown }) => void)[] = [];

  constructor(url: string) {
    FakeWorker.instances.push(this);
    const source = sources.get(url);
    if (source === undefined) throw new Error("unknown blob url");

    this.scope = {
      postMessage: (data: unknown) =>
        queueMicrotask(() => {
          if (!this.terminated) this.onmessage?.({ data: structuredClone(data) });
        }),
    };
    // a real Worker has timers (and they die with it); they use the host's, so tests can fake time
    const track = <T extends ReturnType<typeof setTimeout>>(t: T) => (this.timers.add(t), t);
    Object.assign(this.scope, {
      addEventListener: (type: string, fn: (e: { data: unknown }) => void) => {
        if (type === "message") this.listeners.push(fn);
      },
      Date,
      URL,
      URLSearchParams,
      setTimeout: (f: () => void, ms?: number) => track(setTimeout(f, ms)),
      setInterval: (f: () => void, ms?: number) => track(setInterval(f, ms)),
      clearTimeout: (t: ReturnType<typeof setTimeout>) => clearTimeout(t),
      clearInterval: (t: ReturnType<typeof setInterval>) => clearInterval(t),
    });
    for (const k of IO_GLOBALS) {
      this.scope[k] = () => {
        throw new Error(`${k}: real I/O reached the plugin`);
      };
    }
    vm.createContext(this.scope);
    try {
      vm.runInContext(`var self = this;\n${source}`, this.scope);
    } catch {
      // like a real Worker: a script that throws fires `error` asynchronously
      queueMicrotask(() => this.onerror?.());
    }
  }

  postMessage(data: unknown) {
    queueMicrotask(() => {
      if (this.terminated || this.frozen) return;
      const handler = this.scope.onmessage as ((e: { data: unknown }) => unknown) | undefined;
      void handler?.({ data: structuredClone(data) });
      this.listeners.forEach((fn) => fn({ data: structuredClone(data) }));
    });
  }

  terminate() {
    this.terminated = true;
    this.timers.forEach((t) => {
      clearTimeout(t);
      clearInterval(t);
    });
    this.timers.clear();
  }

  /** Simulates a plugin stuck in an infinite loop: it stops answering anything. */
  freeze() {
    this.frozen = true;
  }

  /** Simulates an uncaught error inside the worker. */
  fail() {
    this.onerror?.();
  }

  static get alive() {
    return FakeWorker.instances.filter((w) => !w.terminated);
  }
}

export function installFakeWorker() {
  FakeWorker.instances = [];
  sources.clear();
  vi.stubGlobal("Blob", FakeBlob);
  vi.stubGlobal("Worker", FakeWorker);
  Object.assign(URL, {
    createObjectURL: vi.fn((blob: unknown) => {
      const url = `blob:fake-${++nextUrl}`;
      sources.set(url, (blob as FakeBlob).text);
      return url;
    }),
    revokeObjectURL: vi.fn(),
  });
}

export function uninstallFakeWorker() {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(URL, "createObjectURL");
  Reflect.deleteProperty(URL, "revokeObjectURL");
}
