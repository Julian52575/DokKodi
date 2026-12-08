import { describe, expect, it } from "vitest";
import { LIMITS, patchNode, sanitizeTree, type StackNode, type UINode } from "./nodes";

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const stack = (children: unknown[], extra: object = {}) => ({ type: "stack", children, ...extra });

describe("sanitizeTree: valid nodes", () => {
  it("applies defaults", () => {
    expect(sanitizeTree({ type: "text", text: "Hi" })).toEqual({ type: "text", text: "Hi", size: "md", tone: "default" });
    expect(sanitizeTree({ type: "stack" })).toEqual({ type: "stack", direction: "column", gap: 2, children: [] });
  });

  it("keeps every supported node", () => {
    const tree = sanitizeTree(
      stack(
        [
          { type: "text", id: "t", text: "T", size: "xl", tone: "danger", bold: true },
          { type: "icon", name: "sun", size: "lg", tone: "primary", label: "Soleil" },
          { type: "image", src: PNG, alt: "logo", width: 64 },
          { type: "button", label: "Go", action: "go", icon: "refresh" },
          { type: "progress", value: 0.5, label: "Charge" },
        ],
        { direction: "row", gap: 3, align: "center", justify: "between", wrap: true, card: true, label: "Groupe" },
      ),
    ) as StackNode;
    expect(tree).toMatchObject({ direction: "row", gap: 3, align: "center", justify: "between", wrap: true, card: true, label: "Groupe" });
    expect(tree.children.map((c) => c.type)).toEqual(["text", "icon", "image", "button", "progress"]);
    expect(tree.children[0]).toMatchObject({ id: "t", bold: true, size: "xl", tone: "danger" });
    expect(tree.children[1]).toMatchObject({ label: "Soleil" });
    expect(tree.children[3]).toMatchObject({ icon: "refresh" });
  });

  it("accepts numbers as text and clamps numeric props", () => {
    expect(sanitizeTree({ type: "text", text: 12 })).toMatchObject({ text: "12" });
    expect(sanitizeTree({ type: "stack", gap: 99 })).toMatchObject({ gap: 6 });
    expect(sanitizeTree({ type: "stack", gap: -4 })).toMatchObject({ gap: 0 });
    expect(sanitizeTree({ type: "progress", value: 7, label: "x" })).toMatchObject({ value: 1 });
    expect(sanitizeTree({ type: "progress", value: -1, label: "x" })).toMatchObject({ value: 0 });
    expect(sanitizeTree({ type: "image", src: PNG, alt: "a", width: 99999 })).toMatchObject({ width: LIMITS.imageWidth });
    expect(sanitizeTree({ type: "image", src: PNG, alt: "a" })).toMatchObject({ width: 48 });
    expect(sanitizeTree({ type: "image", src: PNG })).toMatchObject({ alt: "" });
  });

  it("falls back to defaults for unknown sizes, tones and layout values", () => {
    expect(sanitizeTree({ type: "text", text: "x", size: "huge", tone: "pink" })).toMatchObject({ size: "md", tone: "default" });
    expect(sanitizeTree({ type: "stack", direction: "diagonal", align: "x", justify: "y" })).toEqual({
      type: "stack", direction: "column", gap: 2, children: [],
    });
  });

  it("clips long texts and ignores invalid ids", () => {
    const t = sanitizeTree({ type: "text", text: "x".repeat(1000), id: "bad id!", label: "y".repeat(1000) }) as UINode;
    expect((t as { text: string }).text).toHaveLength(LIMITS.text);
    expect(t.label).toHaveLength(LIMITS.label);
    expect(t.id).toBeUndefined();
  });
});

describe("sanitizeTree: list, input and button value", () => {
  it("keeps a list with its items and clamps the columns", () => {
    const t = sanitizeTree({
      type: "list", columns: 9, label: "Résultats",
      items: [{ title: "A", subtitle: "s", image: PNG, action: "open", value: "42", extra: 1 }, { title: "B", action: "open" }],
    });
    expect(t).toEqual({
      type: "list", columns: 4, label: "Résultats",
      items: [{ title: "A", subtitle: "s", image: PNG, action: "open", value: "42" }, { title: "B", action: "open" }],
    });
    expect(sanitizeTree({ type: "list", items: [] })).toMatchObject({ columns: 1, items: [] });
  });

  it("drops invalid items: no title, bad action, remote image", () => {
    const t = sanitizeTree({
      type: "list",
      items: [{ action: "a" }, { title: "x", action: "bad action" }, "x", null, { title: "ok", action: "a", image: "https://evil.example.com/i.png" }],
    }) as { items: { image?: string }[] };
    expect(t.items).toHaveLength(1);
    expect(t.items[0].image).toBeUndefined();
  });

  it("limits the number of items and the size of their pictures", () => {
    const items = Array.from({ length: 100 }, () => ({ title: "x", action: "a" }));
    expect((sanitizeTree({ type: "list", items }) as { items: unknown[] }).items).toHaveLength(LIMITS.items);
    const big = "data:image/png;base64," + "A".repeat(LIMITS.itemImageChars);
    expect((sanitizeTree({ type: "list", items: [{ title: "x", action: "a", image: big }] }) as { items: { image?: string }[] }).items[0].image).toBeUndefined();
  });

  it("counts list items in the node budget", () => {
    const items = Array.from({ length: 20 }, () => ({ title: "x", action: "a" }));
    const tree = sanitizeTree({ type: "stack", children: [{ type: "list", items }, { type: "list", items }, { type: "list", items }, { type: "list", items }, { type: "list", items }] }) as StackNode;
    const total = tree.children.reduce((n, c) => n + (c.type === "list" ? c.items.length : 0), 0);
    expect(total).toBeLessThan(LIMITS.nodes);
  });

  it("needs an id, a label and an action for an input", () => {
    expect(sanitizeTree({ type: "input", id: "q", label: "Recherche", action: "search", placeholder: "Titre", value: "x" })).toEqual({
      type: "input", id: "q", label: "Recherche", action: "search", placeholder: "Titre", value: "x",
    });
    expect(sanitizeTree({ type: "input", label: "x", action: "a" })).toBeNull();
    expect(sanitizeTree({ type: "input", id: "q", action: "a" })).toBeNull();
    expect(sanitizeTree({ type: "input", id: "q", label: "x" })).toBeNull();
  });

  it("keeps a button value as text", () => {
    expect(sanitizeTree({ type: "button", label: "Go", action: "go", value: 15 })).toMatchObject({ value: "15" });
  });
});

describe("sanitizeTree: hostile input", () => {
  it.each([
    ["not an object", "x"],
    ["null", null],
    ["an array", []],
    ["an unknown type", { type: "html", html: "<script>alert(1)</script>" }],
    ["a text without text", { type: "text" }],
    ["a text with an object", { type: "text", text: { a: 1 } }],
    ["an unknown icon", { type: "icon", name: "skull" }],
    ["a remote image", { type: "image", src: "https://evil.example.com/p.png", alt: "" }],
    ["a javascript: image", { type: "image", src: "javascript:alert(1)", alt: "" }],
    ["an html data image", { type: "image", src: "data:text/html;base64,PHNjcmlwdD4=", alt: "" }],
    ["a data image with a quote", { type: "image", src: 'data:image/png;base64,AA" onerror="x', alt: "" }],
    ["a huge image", { type: "image", src: "data:image/png;base64," + "A".repeat(LIMITS.imageChars), alt: "" }],
    ["a button without label", { type: "button", action: "a" }],
    ["a button with a bad action", { type: "button", label: "x", action: "a b" }],
    ["a button without action", { type: "button", label: "x" }],
    ["a progress without label", { type: "progress", value: 0.1 }],
    ["a progress with NaN", { type: "progress", value: NaN, label: "x" }],
    ["a progress with a text value", { type: "progress", value: "1", label: "x" }],
  ])("rejects %s", (_l, raw) => {
    expect(sanitizeTree(raw)).toBeNull();
  });

  it("drops bad children but keeps the good ones", () => {
    const tree = sanitizeTree(stack([{ type: "text", text: "ok" }, { type: "script" }, null, "x", { type: "text" }])) as StackNode;
    expect(tree.children).toHaveLength(1);
  });

  it("ignores unknown props such as style, class or html", () => {
    const t = sanitizeTree({ type: "text", text: "x", style: "position:fixed", className: "hidden", dangerouslySetInnerHTML: {} });
    expect(t).toEqual({ type: "text", text: "x", size: "md", tone: "default" });
  });

  it("limits the depth", () => {
    let raw: unknown = { type: "text", text: "deep" };
    for (let i = 0; i < 20; i++) raw = stack([raw]);
    let depth = 0;
    for (let n = sanitizeTree(raw) as UINode | undefined; n?.type === "stack"; n = n.children[0]) depth++;
    expect(depth).toBeLessThanOrEqual(LIMITS.depth + 1);
  });

  it("limits the number of nodes", () => {
    const tree = sanitizeTree(stack(Array.from({ length: 1000 }, () => ({ type: "text", text: "x" })))) as StackNode;
    expect(tree.children).toHaveLength(LIMITS.nodes - 1);
  });
});

describe("patchNode", () => {
  const base = sanitizeTree(
    stack([{ type: "text", id: "time", text: "10:00" }, stack([{ type: "text", id: "deep", text: "a" }], { id: "box" })]),
  ) as UINode;

  it("changes one node, wherever it is", () => {
    const a = patchNode(base, "time", { text: "10:01", tone: "primary" }) as StackNode;
    expect(a.children[0]).toMatchObject({ id: "time", text: "10:01", tone: "primary" });
    const b = patchNode(base, "deep", { text: "b" }) as StackNode;
    expect(((b.children[1] as StackNode).children[0] as { text: string }).text).toBe("b");
  });

  it("cannot change the type or the id of a node", () => {
    const a = patchNode(base, "time", { type: "icon", name: "sun", id: "other", text: "x" }) as StackNode;
    expect(a.children[0]).toMatchObject({ type: "text", id: "time", text: "x" });
  });

  it("can replace the children of a stack", () => {
    const a = patchNode(base, "box", { children: [{ type: "text", text: "new" }] }) as StackNode;
    expect((a.children[1] as StackNode).children).toHaveLength(1);
  });

  it("is validated like any tree", () => {
    const a = patchNode(base, "time", { text: { evil: true } });
    expect(a).toBeNull();
  });

  it("returns null for an unknown id or a bad patch, and does not modify the original", () => {
    expect(patchNode(base, "nope", { text: "x" })).toBeNull();
    expect(patchNode(base, "time", "x")).toBeNull();
    expect(patchNode(base, "time", null)).toBeNull();
    expect((base as StackNode).children[0]).toMatchObject({ text: "10:00" });
  });
});
