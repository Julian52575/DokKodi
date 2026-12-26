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
type Sanitizer = (raw: Raw, base: Base, budget: Budget, depth: number) => UINode | null;

/** `v` rounded and kept between `min` and `max`, or `fallback` when it is not a number. */
const clamp = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === "number" ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
const isAction = (v: unknown): v is string => typeof v === "string" && ID.test(v);
const isIconName = (v: unknown): v is IconName => (ICON_NAMES as readonly unknown[]).includes(v);
const isDataImage = (v: unknown, maxChars: number): v is string =>
  typeof v === "string" && v.length <= maxChars && DATA_IMAGE.test(v);
const isAlign = (v: unknown): v is NonNullable<StackNode["align"]> => v === "start" || v === "center" || v === "end";
const isJustify = (v: unknown): v is NonNullable<StackNode["justify"]> => isAlign(v) || v === "between";

function sanitizeStack(raw: Raw, base: Base, budget: Budget, depth: number): StackNode {
  const node: StackNode = {
    ...base,
    type: "stack",
    direction: raw.direction === "row" ? "row" : "column",
    gap: clamp(raw.gap, 0, 6, 2),
    children: [],
  };
  if (isAlign(raw.align)) node.align = raw.align;
  if (isJustify(raw.justify)) node.justify = raw.justify;
  if (raw.wrap === true) node.wrap = true;
  if (raw.card === true) node.card = true;
  for (const c of Array.isArray(raw.children) ? raw.children : []) {
    const child = sanitize(c, budget, depth + 1);
    if (child) node.children.push(child);
  }
  return node;
}

function sanitizeText(raw: Raw, base: Base): TextNode | null {
  const text = clip(raw.text, LIMITS.text);
  if (text === undefined) return null;
  const node: TextNode = { ...base, type: "text", text, size: oneOf(SIZES, raw.size, "md"), tone: oneOf(TONES, raw.tone, "default") };
  if (raw.bold === true) node.bold = true;
  return node;
}

function sanitizeIcon(raw: Raw, base: Base): IconNode | null {
  if (!isIconName(raw.name)) return null;
  return { ...base, type: "icon", name: raw.name, size: oneOf(SIZES, raw.size, "md"), tone: oneOf(TONES, raw.tone, "default") };
}

function sanitizeImage(raw: Raw, base: Base): ImageNode | null {
  if (!isDataImage(raw.src, LIMITS.imageChars)) return null;
  const width = clamp(raw.width, 8, LIMITS.imageWidth, 48);
  return { ...base, type: "image", src: raw.src, alt: clip(raw.alt, LIMITS.label) ?? "", width };
}

function sanitizeButton(raw: Raw, base: Base): ButtonNode | null {
  const label = clip(raw.label, 100);
  if (!label || !isAction(raw.action)) return null;
  const node: ButtonNode = { ...base, type: "button", label, action: raw.action };
  const value = clip(raw.value, LIMITS.value);
  if (value !== undefined) node.value = value;
  if (isIconName(raw.icon)) node.icon = raw.icon;
  return node;
}

function sanitizeItem(raw: unknown): ListItem | null {
  if (!isRaw(raw)) return null;
  const title = clip(raw.title, 100);
  if (!title || !isAction(raw.action)) return null;
  const item: ListItem = { title, action: raw.action };
  const subtitle = clip(raw.subtitle, 150);
  if (subtitle) item.subtitle = subtitle;
  if (isDataImage(raw.image, LIMITS.itemImageChars)) item.image = raw.image;
  const value = clip(raw.value, LIMITS.value);
  if (value !== undefined) item.value = value;
  return item;
}

function sanitizeList(raw: Raw, base: Base, budget: Budget): ListNode {
  const items: ListItem[] = [];
  for (const r of Array.isArray(raw.items) ? raw.items : []) {
    if (items.length === LIMITS.items || budget.left <= 0) break;
    const item = sanitizeItem(r);
    if (!item) continue;
    budget.left -= 1;
    items.push(item);
  }
  return { ...base, type: "list", columns: clamp(raw.columns, 1, 4, 1), items };
}

function sanitizeInput(raw: Raw, base: Base): InputNode | null {
  const label = clip(raw.label, LIMITS.label);
  if (!base.id || !label || !isAction(raw.action)) return null;
  const node: InputNode = { ...base, id: base.id, type: "input", label, action: raw.action };
  const placeholder = clip(raw.placeholder, 100);
  if (placeholder) node.placeholder = placeholder;
  const value = clip(raw.value, LIMITS.value);
  if (value !== undefined) node.value = value;
  return node;
}

function sanitizeProgress(raw: Raw, base: Base): ProgressNode | null {
  const label = clip(raw.label, LIMITS.label);
  if (typeof raw.value !== "number" || !Number.isFinite(raw.value) || !label) return null;
  return { ...base, type: "progress", value: Math.min(1, Math.max(0, raw.value)), label };
}

// A Map, not an object: a plugin-chosen type such as "constructor" must find nothing.
const SANITIZERS = new Map<unknown, Sanitizer>([
  ["stack", sanitizeStack],
  ["text", sanitizeText],
  ["icon", sanitizeIcon],
  ["image", sanitizeImage],
  ["button", sanitizeButton],
  ["list", sanitizeList],
  ["input", sanitizeInput],
  ["progress", sanitizeProgress],
]);

function sanitize(raw: unknown, budget: Budget, depth: number): UINode | null {
  if (!isRaw(raw) || depth > LIMITS.depth || budget.left <= 0) return null;
  budget.left -= 1;
  return SANITIZERS.get(raw.type)?.(raw, common(raw), budget, depth) ?? null;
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
