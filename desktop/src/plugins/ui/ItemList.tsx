import { useRef, useState } from "react";
import type { ListItem } from "./nodes";

type Props = {
  items: ListItem[];
  columns: number;
  label?: string;
  onActivate: (item: ListItem) => void;
};

/** Items you move through with the arrow keys (one tab stop, like a TV menu); Enter activates. */
export function ItemList({ items, columns, label, onActivate }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  const active = Math.min(current, Math.max(0, items.length - 1));

  function onKeyDown(e: React.KeyboardEvent) {
    const buttons = [...ref.current!.querySelectorAll<HTMLButtonElement>("button")];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const step: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns };
    let next = at + (step[e.key] ?? 0);
    if (e.key === "Home") next = 0;
    if (e.key === "End") next = buttons.length - 1;
    if (!(e.key in step) && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    if (next >= 0 && next < buttons.length) buttons[next].focus();
  }

  return (
    <div
      ref={ref}
      role="group"
      aria-label={label}
      onKeyDown={onKeyDown}
      className="grid gap-3"
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    >
      {items.map((it, i) => (
        <button
          key={i}
          type="button"
          tabIndex={i === active ? 0 : -1}
          onFocus={() => setCurrent(i)}
          onClick={() => onActivate(it)}
          className="flex items-center gap-3 rounded-xl border bg-card p-3 text-left text-card-foreground outline-none focus-visible:ring-4 focus-visible:ring-ring"
        >
          {it.image && <img src={it.image} alt="" className="h-16 w-12 shrink-0 rounded object-cover" />}
          <span className="min-w-0">
            <span className="block font-medium">{it.title}</span>
            {it.subtitle && <span className="block text-sm text-muted-foreground">{it.subtitle}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}
