import type { Manifest } from "../plugins/types";

export function makeManifest(over: Partial<Manifest> = {}): Manifest {
  return {
    id: "test.plugin",
    name: "Test",
    version: "1.0.0",
    author: "Me",
    description: "A test plugin",
    type: "widget",
    permissions: ["storage", "settings"],
    ...over,
  };
}
