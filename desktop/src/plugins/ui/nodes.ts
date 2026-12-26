// The UI vocabulary of plugins. A plugin never sends HTML: it sends a tree of these nodes,
// the app checks it here, then draws it with its own React components (theme + accessibility
// stay under the app's control). Anything that does not fit is dropped, not repaired.

export const TONES = ["default", "muted", "primary", "success", "warning", "danger"] as const;
export type Tone = (typeof TONES)[number];

export const SIZES = ["sm", "md", "lg", "xl"] as const;
export type Size = (typeof SIZES)[number];

export const ICON_NAMES = [
  "sun", "cloud-sun", "cloud", "cloud-rain", "cloud-drizzle", "cloud-snow", "cloud-lightning", "cloud-fog",
  "moon", "wind", "thermometer", "droplets", "clock", "timer", "calendar", "music", "film", "tv", "play",
  "pause", "star", "heart", "bell", "wifi", "wifi-off", "volume", "info", "warning", "check", "x",
  "refresh", "settings",
] as const;
export type IconName = (typeof ICON_NAMES)[number];

type Base = { id?: string; label?: string };
export type StackNode = Base & {
  type: "stack";
  direction: "row" | "column";
  gap: number;
  align?: "start" | "center" | "end";
  justify?: "start" | "center" | "end" | "between";
  wrap?: boolean;
  card?: boolean;
  children: UINode[];
};
export type TextNode = Base & { type: "text"; text: string; size: Size; tone: Tone; bold?: boolean };
export type IconNode = Base & { type: "icon"; name: IconName; size: Size; tone: Tone };
export type ImageNode = Base & { type: "image"; src: string; alt: string; width: number };
export type ButtonNode = Base & { type: "button"; label: string; action: string; value?: string; icon?: IconName };
export type ListItem = { title: string; subtitle?: string; image?: string; action: string; value?: string };
/** Cards or rows navigable with the arrow keys; Enter activates the focused one. */
export type ListNode = Base & { type: "list"; columns: number; items: ListItem[] };
/** A text field; Enter sends its text to the plugin's onAction(action, text). `id` is required. */
export type InputNode = Base & { type: "input"; id: string; label: string; placeholder?: string; value?: string; action: string };
export type ProgressNode = Base & { type: "progress"; value: number; label: string };
export type UINode = StackNode | TextNode | IconNode | ImageNode | ButtonNode | ProgressNode | ListNode | InputNode;

export const LIMITS = { nodes: 80, depth: 6, text: 300, label: 200, imageChars: 150_000, imageWidth: 256, items: 20, itemImageChars: 60_000, value: 300 };

const ID = /^[\w.-]{1,40}$/;
// Only embedded raster/SVG pictures: an <img> never runs scripts, and nothing is fetched.
export const DATA_IMAGE = /^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/;

type Raw = Record<string, unknown>;
const isRaw = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
const oneOf = <T extends string>(list: readonly T[], v: unknown, fallback: T): T =>
  typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : fallback;
const clip = (v: unknown, max: number): string | undefined =>
  typeof v === "string" || typeof v === "number" ? String(v).slice(0, max) : undefined;

function common(raw: Raw): Base {
  const out: Base = {};
  if (typeof raw.id === "string" && ID.test(raw.id)) out.id = raw.id;
  const label = clip(raw.label, LIMITS.label);
  if (label) out.label = label;
  return out;
}

type Budget = { left: number };

function sanitize(raw: unknown, budget: Budget, depth: number): UINode | null {
  if (!isRaw(raw) || depth > LIMITS.depth || budget.left <= 0) return null;
  budget.left -= 1;
  const base = common(raw);

  switch (raw.type) {
    case "stack": {
      const children = Array.isArray(raw.children) ? raw.children : [];
      const node: StackNode = {
        ...base,
        type: "stack",
        direction: raw.direction === "row" ? "row" : "column",
        gap: typeof raw.gap === "number" ? Math.min(6, Math.max(0, Math.round(raw.gap))) : 2,
        children: [],
      };
      if (raw.align === "start" || raw.align === "center" || raw.align === "end") node.align = raw.align;
      if (["start", "center", "end", "between"].includes(raw.justify as string)) node.justify = raw.justify as StackNode["justify"];
      if (raw.wrap === true) node.wrap = true;
      if (raw.card === true) node.card = true;
      for (const c of children) {
        const child = sanitize(c, budget, depth + 1);
        if (child) node.children.push(child);
      }
      return node;
    }
    case "text": {
      const text = clip(raw.text, LIMITS.text);
      if (text === undefined) return null;
      const node: TextNode = { ...base, type: "text", text, size: oneOf(SIZES, raw.size, "md"), tone: oneOf(TONES, raw.tone, "default") };
      if (raw.bold === true) node.bold = true;
      return node;
    }
    case "icon": {
      if (!(ICON_NAMES as readonly unknown[]).includes(raw.name)) return null;
      return { ...base, type: "icon", name: raw.name as IconName, size: oneOf(SIZES, raw.size, "md"), tone: oneOf(TONES, raw.tone, "default") };
    }
    case "image": {
      const src = raw.src;
      if (typeof src !== "string" || src.length > LIMITS.imageChars || !DATA_IMAGE.test(src)) return null;
      const width = typeof raw.width === "number" ? Math.min(LIMITS.imageWidth, Math.max(8, Math.round(raw.width))) : 48;
      return { ...base, type: "image", src, alt: clip(raw.alt, LIMITS.label) ?? "", width };
    }
    case "button": {
      const label = clip(raw.label, 100);
      if (!label || typeof raw.action !== "string" || !ID.test(raw.action)) return null;
      const node: ButtonNode = { ...base, type: "button", label, action: raw.action };
      const value = clip(raw.value, LIMITS.value);
      if (value !== undefined) node.value = value;
      if ((ICON_NAMES as readonly unknown[]).includes(raw.icon)) node.icon = raw.icon as IconName;
      return node;
    }
    case "list": {
      const items: ListItem[] = [];
      for (const r of Array.isArray(raw.items) ? raw.items : []) {
        if (items.length === LIMITS.items || budget.left <= 0) break;
        if (!isRaw(r)) continue;
        const title = clip(r.title, 100);
        if (!title || typeof r.action !== "string" || !ID.test(r.action)) continue;
        budget.left -= 1;
        const item: ListItem = { title, action: r.action };
        const subtitle = clip(r.subtitle, 150);
        if (subtitle) item.subtitle = subtitle;
        if (typeof r.image === "string" && r.image.length <= LIMITS.itemImageChars && DATA_IMAGE.test(r.image)) item.image = r.image;
        const value = clip(r.value, LIMITS.value);
        if (value !== undefined) item.value = value;
        items.push(item);
      }
      const columns = typeof raw.columns === "number" ? Math.min(4, Math.max(1, Math.round(raw.columns))) : 1;
      return { ...base, type: "list", columns, items };
    }
    case "input": {
      const label = clip(raw.label, LIMITS.label);
      if (!base.id || !label || typeof raw.action !== "string" || !ID.test(raw.action)) return null;
      const node: InputNode = { ...base, id: base.id, type: "input", label, action: raw.action };
      const placeholder = clip(raw.placeholder, 100);
      if (placeholder) node.placeholder = placeholder;
      const value = clip(raw.value, LIMITS.value);
      if (value !== undefined) node.value = value;
      return node;
    }
    case "progress": {
      const label = clip(raw.label, LIMITS.label);
      if (typeof raw.value !== "number" || !Number.isFinite(raw.value) || !label) return null;
      return { ...base, type: "progress", value: Math.min(1, Math.max(0, raw.value)), label };
    }
    default:
      return null;
  }
}

/** Validates a tree sent by a plugin. Returns null when the root itself is not acceptable. */
export const sanitizeTree = (raw: unknown): UINode | null => sanitize(raw, { left: LIMITS.nodes }, 0);

/** Replaces the props of the node with this `id` (its type and id cannot change), then re-validates everything. */
export function patchNode(tree: UINode, id: string, patch: unknown): UINode | null {
  if (!isRaw(patch)) return null;
  let found = false;
  let valid = true;
  const walk = (n: UINode): unknown => {
    if (n.id === id) {
      found = true;
      const merged = { ...n, ...patch, type: n.type, id: n.id };
      // an invalid patch is refused, not applied by silently dropping the node
      valid = sanitizeTree(merged) !== null;
      return merged;
    }
    return n.type === "stack" ? { ...n, children: n.children.map(walk) } : n;
  };
  const next = walk(tree);
  return found && valid ? sanitizeTree(next) : null;
}
