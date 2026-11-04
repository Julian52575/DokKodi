/// <reference types="node" />
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Without this import Tailwind and the theme variables (--background…) are never loaded:
// the app is unstyled and themes seem to do nothing.
describe("entry point", () => {
  it("loads the global stylesheet", () => {
    const main = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "main.tsx"), "utf8");
    expect(main).toMatch(/import\s+["']\.\/App\.css["']/);
  });
});
