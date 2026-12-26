import { useSyncExternalStore } from "react";
import { dispatchAction } from "../loader";
import type { Slot as SlotName } from "../types";
import { NodeView } from "./NodeView";
import { uiStore } from "./uiStore";

/** A place of the app where plugins can draw. Renders nothing while no plugin uses it. */
export function Slot({ name, className }: Readonly<{ name: SlotName; className?: string }>) {
  const items = useSyncExternalStore(uiStore.subscribe, () => uiStore.slot(name));
  if (items.length === 0) return null;
  return (
    <div data-slot-name={name} className={className}>
      {items.map((c) => (
        <div key={c.pluginId} data-plugin={c.pluginId}>
          <NodeView node={c.tree} onAction={(action, value) => void dispatchAction(c.pluginId, action, value)} />
        </div>
      ))}
    </div>
  );
}
