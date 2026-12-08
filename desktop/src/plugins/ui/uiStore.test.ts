import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StackNode } from "./nodes";
import { uiStore } from "./uiStore";

const text = (t: string) => ({ type: "text", text: t });

beforeEach(() => uiStore.reset());

describe("uiStore", () => {
  it("shows what a plugin set, replaces it on a second set", () => {
    uiStore.set("a.a", "home.main", text("one"));
    uiStore.set("a.a", "home.main", text("two"));
    expect(uiStore.slot("home.main")).toHaveLength(1);
    expect(uiStore.slot("home.main")[0].tree).toMatchObject({ text: "two" });
  });

  it("keeps plugins apart and orders them by id", () => {
    uiStore.set("b.b", "home.main", text("B"));
    uiStore.set("a.a", "home.main", text("A"));
    expect(uiStore.slot("home.main").map((c) => c.pluginId)).toEqual(["a.a", "b.b"]);
  });

  it("rejects an invalid tree and keeps the previous one", () => {
    uiStore.set("a.a", "home.main", text("ok"));
    expect(() => uiStore.set("a.a", "home.main", { type: "html" })).toThrow("composant invalide");
    expect(uiStore.slot("home.main")[0].tree).toMatchObject({ text: "ok" });
  });

  it("updates one node", () => {
    uiStore.set("a.a", "header.right", { type: "stack", children: [{ type: "text", id: "t", text: "1" }] });
    uiStore.update("a.a", "header.right", "t", { text: "2" });
    expect(((uiStore.slot("header.right")[0].tree as StackNode).children[0] as { text: string }).text).toBe("2");
  });

  it("refuses to update what does not exist", () => {
    expect(() => uiStore.update("a.a", "header.right", "t", {})).toThrow("rien à modifier");
    uiStore.set("a.a", "header.right", { type: "stack", children: [{ type: "text", id: "t", text: "1" }] });
    expect(() => uiStore.update("a.a", "header.right", "nope", { text: "x" })).toThrow("introuvable");
  });

  it("removes a slot of a plugin, and everything of a plugin with clear()", () => {
    uiStore.set("a.a", "home.main", text("1"));
    uiStore.set("a.a", "footer", text("2"));
    uiStore.set("b.b", "footer", text("3"));
    uiStore.remove("a.a", "home.main");
    expect(uiStore.slot("home.main")).toEqual([]);
    uiStore.clear("a.a");
    expect(uiStore.slot("footer").map((c) => c.pluginId)).toEqual(["b.b"]);
  });

  it("notifies subscribers only when something changed, and returns a stable empty list", () => {
    const listener = vi.fn();
    const off = uiStore.subscribe(listener);
    expect(uiStore.slot("footer")).toBe(uiStore.slot("home.top"));
    uiStore.clear("nobody");
    expect(listener).not.toHaveBeenCalled();
    uiStore.set("a.a", "footer", text("x"));
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    uiStore.set("a.a", "footer", text("y"));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("gives a new state object on each change (React relies on it)", () => {
    const before = uiStore.getState();
    uiStore.set("a.a", "footer", text("x"));
    expect(uiStore.getState()).not.toBe(before);
  });
});
