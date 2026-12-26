import type { Slot } from "../types";
import { patchNode, sanitizeTree, type UINode } from "./nodes";

// What every plugin currently shows, per slot. React reads it with useSyncExternalStore,
// so each change builds a new `state` object (never mutate the old one).
export type Contribution = { pluginId: string; tree: UINode };
type State = Partial<Record<Slot, Contribution[]>>;

const EMPTY: Contribution[] = []; // stable reference, or useSyncExternalStore re-renders forever
let state: State = {};
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function setSlot(slot: Slot, next: Contribution[]) {
  const copy = { ...state };
  next.sort((a, b) => a.pluginId.localeCompare(b.pluginId));
  if (next.length > 0) copy[slot] = next;
  else delete copy[slot];
  state = copy;
  emit();
}
const others = (slot: Slot, pluginId: string) => (state[slot] ?? []).filter((c) => c.pluginId !== pluginId);

export const uiStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  getState: (): State => state,
  slot: (slot: Slot): Contribution[] => state[slot] ?? EMPTY,

  /** Replaces what `pluginId` shows in `slot`. */
  set(pluginId: string, slot: Slot, raw: unknown) {
    const tree = sanitizeTree(raw);
    if (!tree) throw new Error("composant invalide");
    setSlot(slot, [...others(slot, pluginId), { pluginId, tree }]);
  },

  /** Changes one node (found by its `id`) of what `pluginId` shows in `slot`. */
  update(pluginId: string, slot: Slot, id: string, patch: unknown) {
    const current = (state[slot] ?? []).find((c) => c.pluginId === pluginId);
    if (!current) throw new Error("rien à modifier dans cette zone");
    const tree = patchNode(current.tree, id, patch);
    if (!tree) throw new Error(`modification invalide ou composant « ${id} » introuvable`);
    setSlot(slot, [...others(slot, pluginId), { pluginId, tree }]);
  },

  remove(pluginId: string, slot: Slot) {
    setSlot(slot, others(slot, pluginId));
  },

  /** Removes everything a plugin shows (it stopped, crashed or was disabled). */
  clear(pluginId: string) {
    let changed = false;
    const next: State = {};
    for (const [slot, list] of Object.entries(state) as [Slot, Contribution[]][]) {
      const kept = list.filter((c) => c.pluginId !== pluginId);
      changed ||= kept.length !== list.length;
      if (kept.length > 0) next[slot] = kept;
    }
    if (changed) {
      state = next;
      emit();
    }
  },

  reset() {
    state = {};
    emit();
  },
};
