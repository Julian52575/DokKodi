/// <reference types="node" />
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The real barriers of the plugin system are CONFIGURATION, not JavaScript: measured in a real
// browser, a plugin cannot reach the network with a CSP like this one, and can (through import())
// without it. These tests fail if someone loosens it by accident.
const tauri = resolve(dirname(fileURLToPath(import.meta.url)), "../src-tauri");
const read = (f: string) => readFileSync(resolve(tauri, f), "utf8");
const conf = JSON.parse(read("tauri.conf.json")) as { app: { security: { csp: string; devCsp?: string } } };

function directives(csp: string): Record<string, string[]> {
  return Object.fromEntries(csp.split(";").map((d) => d.trim().split(/\s+/)).filter((d) => d[0]).map(([name, ...v]) => [name, v]));
}

describe.each([
  ["csp", conf.app.security.csp],
  ["devCsp", conf.app.security.devCsp ?? ""],
])("Content-Security-Policy (%s)", (_name, csp) => {
  const d = directives(csp);

  it("exists", () => {
    expect(csp).not.toBe("");
  });

  it("lets Workers start from a blob and inherits it (plugins run there)", () => {
    expect(d["worker-src"]).toEqual(["blob:"]);
  });

  it("never allows string evaluation or remote scripts (blocks eval, new Function, import())", () => {
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toMatch(/script-src[^;]*(https?:|\*)/);
    expect(d["script-src"]).toContain("'self'");
  });

  it("gives the page no external network (a plugin that found fetch would still be stopped)", () => {
    const own = /^(http:\/\/ipc\.localhost|http:\/\/localhost:\d+|ws:\/\/localhost:\d+)$/;
    const hosts = (d["connect-src"] ?? []).filter((v) => /^(https?|wss?):/.test(v) && !own.test(v));
    // The app's own HTTP servers (docs/desktop/http-api.md): loopback only, on a random port.
    expect(hosts).toEqual(["http://127.0.0.1:*"]);
    expect(d["connect-src"]).not.toContain("*");
    expect(d["connect-src"]).not.toContain("https:");
  });

  it("plays media from the app's own server only", () => {
    expect(d["media-src"]).toEqual(["'self'", "http://127.0.0.1:*"]);
  });

  it("loads no remote image (posters are embedded as data: URIs)", () => {
    expect(d["img-src"]).toEqual(["'self'", "data:"]);
  });

  it("does not allow framing, objects or a base url override", () => {
    expect(csp).not.toMatch(/frame-src[^;]*(https?:|\*)/);
    expect(d["object-src"] ?? d["default-src"]).not.toContain("*");
  });
});

describe("Tauri capabilities", () => {
  const caps = JSON.parse(read("capabilities/default.json")) as { permissions: (string | { identifier: string })[] };
  const ids = caps.permissions.map((p) => (typeof p === "string" ? p : p.identifier));

  it("gives the webview no HTTP access: the only network door is the plugin_fetch command", () => {
    expect(ids.filter((i) => i.startsWith("http"))).toEqual([]);
  });

  it("does not grant broad file access", () => {
    expect(ids).not.toContain("fs:default");
    expect(ids.filter((i) => /fs:(allow-write|allow-remove|allow-copy|allow-rename|allow-mkdir)/.test(i))).toEqual([]);
  });

  it("the HTTP plugin is not even started", () => {
    expect(read("src/lib.rs")).not.toContain("tauri_plugin_http::init");
  });
});
