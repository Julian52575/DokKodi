// Types of the plugin API, for editors and `just plugins-check`. Reference: docs/plugins/README.md.
// The lists below must match the app: desktop/src/plugins/epikodi-types.test.ts checks them.

type Slot = "header.left" | "header.right" | "home.top" | "home.main" | "home.bottom" | "footer";

type Tone = "default" | "muted" | "primary" | "success" | "warning" | "danger";

type Size = "sm" | "md" | "lg" | "xl";

type IconName =
  | "sun" | "cloud-sun" | "cloud" | "cloud-rain" | "cloud-drizzle" | "cloud-snow" | "cloud-lightning" | "cloud-fog"
  | "moon" | "wind" | "thermometer" | "droplets" | "clock" | "timer" | "calendar" | "music" | "film" | "tv" | "play"
  | "pause" | "star" | "heart" | "bell" | "wifi" | "wifi-off" | "volume" | "info" | "warning" | "check" | "x"
  | "refresh" | "settings";

interface UIBase {
  /** Target of `epikodi.ui.update`. Letters, digits, `_`, `.` and `-`, 40 characters at most. */
  id?: string;
  /** Accessible name. */
  label?: string;
}

interface StackNode extends UIBase {
  type: "stack";
  direction?: "row" | "column";
  /** 0 to 6. */
  gap?: number;
  align?: "start" | "center" | "end";
  justify?: "start" | "center" | "end" | "between";
  wrap?: boolean;
  /** Draws a bordered box. */
  card?: boolean;
  children?: UINode[];
}

interface TextNode extends UIBase {
  type: "text";
  text: string | number;
  size?: Size;
  tone?: Tone;
  bold?: boolean;
}

/** Without a `label`, an icon is decoration and hidden from screen readers. */
interface IconNode extends UIBase {
  type: "icon";
  name: IconName;
  size?: Size;
  tone?: Tone;
}

interface ImageNode extends UIBase {
  type: "image";
  /** An embedded `data:image/...;base64,...`, as returned by `epikodi.fetchImage`. */
  src: string;
  alt?: string;
  /** 8 to 256. */
  width?: number;
}

interface ButtonNode extends UIBase {
  type: "button";
  label: string;
  /** Passed to the `onAction` hook. */
  action: string;
  value?: string | number;
  icon?: IconName;
}

interface ListItem {
  title: string;
  subtitle?: string;
  image?: string;
  action: string;
  value?: string | number;
}

interface ListNode extends UIBase {
  type: "list";
  /** 1 to 4. */
  columns?: number;
  /** 20 at most. */
  items: ListItem[];
}

/** Enter sends the text to `onAction(action, text)`. */
interface InputNode extends UIBase {
  type: "input";
  id: string;
  label: string;
  action: string;
  placeholder?: string;
  value?: string | number;
}

interface ProgressNode extends UIBase {
  type: "progress";
  /** 0 to 1. */
  value: number;
  label: string;
}

type UINode = StackNode | TextNode | IconNode | ImageNode | ButtonNode | ListNode | InputNode | ProgressNode;

/** The props to change. The `type` and `id` of a component never change. */
type UIPatch<N = UINode> = N extends UINode ? Partial<Omit<N, "type" | "id">> : never;

type MediaKind = "movie" | "episode" | "track" | "podcast";

/** An answer of a `source` plugin. */
interface SourceResult {
  id: string;
  title: string;
  year?: number;
  /** https, on a host of `network.hosts`. */
  streamUrl: string;
  /** Mandatory: legal contents only. */
  license: string;
  /** An embedded image, see `epikodi.fetchImage`. */
  poster?: string;
  credit?: string;
}

interface MetadataQuery {
  title: string;
  year?: number;
  kind: MediaKind;
}

/** An answer of a `metadata` plugin. */
interface Metadata {
  title: string;
  overview?: string;
  /** An embedded image, see `epikodi.fetchImage`. */
  poster?: string;
  cast?: string[];
  genres?: string[];
  rating?: number;
  runtime?: number;
  credit?: string;
}

interface PlaybackEvent {
  kind: "play" | "pause" | "resume" | "stop" | "ended" | "seek";
  title?: string;
  position: number;
}

interface PlayerState {
  status: "stopped" | "playing" | "paused";
  title?: string;
  position: number;
}

interface LibraryItem {
  id: string;
  title: string;
  kind: MediaKind;
  year?: number;
}

interface Hooks {
  /** A button, a list item or an input with this `action` was used. */
  onAction?(action: string, value?: string): unknown;
  /** The user saved new settings. */
  onSettingsChanged?(): unknown;
  /** Permission: `playback.events`. */
  onPlaybackEvent?(event: PlaybackEvent): unknown;
  /** `source` plugins. */
  search?(query: string): SourceResult[] | Promise<SourceResult[]>;
  /** `metadata` plugins. */
  getMetadata?(query: MetadataQuery): Metadata | null | Promise<Metadata | null>;
}

declare const epikodi: {
  /** Call it once, at load time. */
  register(hooks: Hooks): void;
  /** Permission: `network`. https, on a host of `network.hosts`. */
  fetchJson(url: string): Promise<any>;
  /** Permission: `network`. Returns a `data:` URI. */
  fetchImage(url: string): Promise<string>;
  /** Permission: `settings`. */
  readonly settings: {
    get(): Promise<Record<string, any>>;
  };
  /** Permission: `storage`. */
  readonly storage: {
    get(key: string): Promise<string | null>;
    set(key: string, value: string): Promise<void>;
    remove(key: string): Promise<void>;
  };
  /** Permission: `library.read`. */
  readonly library: {
    query(query?: { kind?: MediaKind; text?: string; limit?: number }): Promise<LibraryItem[]>;
  };
  readonly player: {
    /** Permission: `playback.control`. */
    pause(): Promise<void>;
    /** Permission: `playback.control`. */
    resume(): Promise<void>;
    /** Permission: `playback.control`. */
    stop(): Promise<void>;
    /** Permission: `playback.control`. */
    seek(seconds: number): Promise<void>;
    /** Permission: `playback.events`. */
    state(): Promise<PlayerState>;
  };
  /** Permission: `ui`, only in the `slots` of the manifest. 30 calls per second at most. */
  readonly ui: {
    /** Replaces everything this plugin shows in the slot. */
    set(slot: Slot, tree: UINode): Promise<void>;
    /** Changes one component, found by its `id`. */
    update(slot: Slot, id: string, patch: UIPatch): Promise<void>;
    remove(slot: Slot): Promise<void>;
  };
};

// The worker globals a plugin may use. `fetch`, `WebSocket` and the like do not exist there.
declare function setTimeout(callback: (...args: any[]) => void, ms?: number, ...args: any[]): number;
declare function setInterval(callback: (...args: any[]) => void, ms?: number, ...args: any[]): number;
declare function clearTimeout(id: number | null | undefined): void;
declare function clearInterval(id: number | null | undefined): void;

declare const console: Record<"debug" | "info" | "log" | "warn" | "error", (...data: any[]) => void>;

declare class URLSearchParams {
  constructor(init?: string | Record<string, string> | string[][]);
  append(name: string, value: string): void;
  get(name: string): string | null;
  set(name: string, value: string): void;
  toString(): string;
}

declare class URL {
  constructor(url: string, base?: string);
  hash: string;
  host: string;
  hostname: string;
  href: string;
  pathname: string;
  search: string;
  readonly searchParams: URLSearchParams;
  toString(): string;
}
