/// <reference types="node" />
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { typecheckPlugins } from "../test-utils/typecheck";
import { PERMISSIONS, SLOTS } from "./types";
import { ICON_NAMES, SIZES, TONES } from "./ui/nodes";

const plugins = resolve(dirname(fileURLToPath(import.meta.url)), "../../../plugins");
const dts = readFileSync(resolve(plugins, "epikodi.d.ts"), "utf8");

/** The string literals of `type Name = ...;` in epikodi.d.ts. */
const literals = (name: string) => {
  const block = new RegExp(`type ${name} =([^;]*);`).exec(dts)?.[1] ?? "";
  return [...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
};

describe("plugins/epikodi.d.ts stays in line with the app", () => {
  it.each([
    ["Slot", Object.keys(SLOTS)],
    ["Tone", [...TONES]],
    ["Size", [...SIZES]],
    ["IconName", [...ICON_NAMES]],
  ])("%s lists exactly what the app accepts", (name, expected) => {
    expect(literals(name).sort()).toEqual([...expected].sort());
  });

  it("every permission the app knows is documented in the file", () => {
    for (const p of PERMISSIONS.filter((p) => p !== "ui" && p !== "settings" && p !== "storage" && p !== "network")) {
      expect(dts).toContain(p);
    }
  });

  it("the plugins of the repository type-check against it (as in an editor)", () => {
    expect(typecheckPlugins(plugins)).toEqual([]);
  });

  it("really catches mistakes (so a green check means something)", () => {
    const dir = mkdtempSync(join(tmpdir(), "dokkodi-types-"));
    try {
      writeFileSync(join(dir, "epikodi.d.ts"), dts);
      writeFileSync(join(dir, "jsconfig.json"), readFileSync(resolve(plugins, "jsconfig.json")));
      mkdirSync(join(dir, "bad"));
      writeFileSync(
        join(dir, "bad", "main.js"),
        `// @ts-check
epikodi.ui.set("lockscreen", { type: "text", text: "x" });              // unknown slot
epikodi.ui.set("home.main", { type: "icon", name: "skull" });           // unknown icon
epikodi.ui.set("home.main", { type: "html", html: "<b>x</b>" });        // unknown component
epikodi.fetchJsno("https://x");                                         // typo
epikodi.register({ onAction: (a) => a.toFixed() });                     // action is a string
epikodi.register({ search: () => [{ id: "1", title: "t" }] });          // no license, no stream
`,
      );
      const errors = typecheckPlugins(dir);
      expect(errors.length).toBeGreaterThanOrEqual(6);
      expect(errors.join("\n")).toContain("lockscreen");
      expect(errors.join("\n")).toContain("fetchJsno");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
