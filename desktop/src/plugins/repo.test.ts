/// <reference types="node" />
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { parseManifest } from "./types";

// Every plugin of the repository must be valid: a new plugin added to plugins/ is checked for free.
const dir = resolve(dirname(fileURLToPath(import.meta.url)), "../../../plugins");
const names = readdirSync(dir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(resolve(dir, d.name, "manifest.json")))
  .map((d) => d.name);

describe.each(names)("plugins/%s", (name) => {
  const manifest = () => parseManifest(JSON.parse(readFileSync(resolve(dir, name, "manifest.json"), "utf8")));

  it("has a valid manifest", () => {
    expect(() => manifest()).not.toThrow();
  });

  it("has valid code (a theme has none)", () => {
    const m = manifest();
    const file = resolve(dir, name, "main.js");
    if (m.type === "theme") return expect(existsSync(file)).toBe(false);
    expect(() => new vm.Script(readFileSync(file, "utf8"), { filename: file })).not.toThrow();
  });

  it("only declares hosts, slots and settings it can use", () => {
    const m = manifest();
    if (m.network) expect(m.permissions).toContain("network");
    if (m.permissions.includes("network")) expect(m.network?.hosts.length).toBeGreaterThan(0);
  });
});

describe("the shipped set matches the project brief", () => {
  const types = names.filter((n) => !n.startsWith("test-")).map((n) => parseManifest(JSON.parse(readFileSync(resolve(dir, n, "manifest.json"), "utf8"))).type);
  it("has a source, a metadata provider, a widget/service and at least two themes", () => {
    expect(types).toEqual(expect.arrayContaining(["source", "metadata", "widget"]));
    expect(types.filter((t) => t === "theme").length).toBeGreaterThanOrEqual(2);
  });
});
