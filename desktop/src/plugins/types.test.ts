import { describe, expect, it } from "vitest";
import { parseManifest } from "./types";

const base = {
  id: "a.b", name: "N", version: "1.0.0", author: "A", description: "D", type: "widget", permissions: ["network", "network"],
};

describe("parseManifest", () => {
  it("accepts a valid manifest and removes duplicated permissions", () => {
    const m = parseManifest({
      ...base,
      network: { hosts: ["api.example.com"] },
      settings: [{ key: "city", label: "Ville", type: "text", default: "Paris" }],
    });
    expect(m.permissions).toEqual(["network"]);
    expect(m.network?.hosts).toEqual(["api.example.com"]);
    expect(m.settings?.[0].default).toBe("Paris");
  });

  it("accepts the ui permission with known slots", () => {
    const m = parseManifest({ ...base, permissions: ["ui"], slots: ["header.left", "home.main", "home.main"] });
    expect(m.slots).toEqual(["header.left", "home.main"]);
  });

  it("accepts a plugin with no permission at all", () => {
    expect(parseManifest({ ...base, permissions: [] }).permissions).toEqual([]);
  });

  it.each([
    ["not an object", "x"],
    ["null", null],
    ["an array", []],
    ["missing id", { ...base, id: undefined }],
    ["blank name", { ...base, name: "  " }],
    ["unknown type", { ...base, type: "malware" }],
    ["permissions missing", { ...base, permissions: undefined }],
    ["permissions as text", { ...base, permissions: "network" }],
    ["unknown permission", { ...base, permissions: ["root"] }],
    ["network not an object", { ...base, network: "api.example.com" }],
    ["hosts not a list", { ...base, network: { hosts: "api.example.com" } }],
    ["host not a text", { ...base, network: { hosts: [1] } }],
    ["empty host", { ...base, network: { hosts: [""] } }],
    ["ui without slots", { ...base, permissions: ["ui"] }],
    ["slots without ui", { ...base, permissions: [], slots: ["home.main"] }],
    ["unknown slot", { ...base, permissions: ["ui"], slots: ["lockscreen"] }],
    ["slot name from the prototype", { ...base, permissions: ["ui"], slots: ["constructor"] }],
    ["slots not a list", { ...base, permissions: ["ui"], slots: "home.main" }],
    ["settings not a list", { ...base, settings: {} }],
    ["setting not an object", { ...base, settings: ["x"] }],
    ["unknown setting type", { ...base, settings: [{ key: "k", label: "L", type: "color", default: "x" }] }],
    ["default of the wrong type", { ...base, settings: [{ key: "k", label: "L", type: "number", default: "x" }] }],
  ])("rejects %s", (_label, raw) => {
    expect(() => parseManifest(raw)).toThrow();
  });
});
