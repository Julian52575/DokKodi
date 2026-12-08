import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ICONS } from "./icons";
import { ItemList } from "./ItemList";
import type { IconName, Size, Tone, UINode } from "./nodes";

// Fixed class names (no plugin-provided CSS): the theme decides how every tone looks.
const TONE: Record<Tone, string> = {
  default: "text-foreground",
  muted: "text-muted-foreground",
  primary: "text-primary",
  success: "text-green-700 dark:text-green-400",
  warning: "text-amber-700 dark:text-amber-400",
  danger: "text-destructive",
};
const TEXT_SIZE: Record<Size, string> = { sm: "text-sm", md: "text-base", lg: "text-xl", xl: "text-3xl" };
const ICON_SIZE: Record<Size, string> = { sm: "size-4", md: "size-6", lg: "size-8", xl: "size-12" };
const GAP = ["gap-0", "gap-1", "gap-2", "gap-3", "gap-4", "gap-5", "gap-6"];
const ALIGN = { start: "items-start", center: "items-center", end: "items-end" };
const JUSTIFY = { start: "justify-start", center: "justify-center", end: "justify-end", between: "justify-between" };

function PluginIcon({ name, size, tone, label }: { name: IconName; size: Size; tone: Tone; label?: string }) {
  const Icon = ICONS[name];
  // an icon without a label is decoration: hidden from screen readers
  return label ? (
    <Icon role="img" aria-label={label} className={`${ICON_SIZE[size]} ${TONE[tone]}`} />
  ) : (
    <Icon aria-hidden="true" className={`${ICON_SIZE[size]} ${TONE[tone]}`} />
  );
}

type Props = { node: UINode; onAction: (action: string, value?: string) => void };

function InputView({ node, onAction }: { node: Extract<UINode, { type: "input" }>; onAction: Props["onAction"] }) {
  const [text, setText] = useState(node.value ?? "");
  useEffect(() => setText(node.value ?? ""), [node.value]);
  return (
    <label className="flex flex-col gap-1 text-sm">
      {node.label}
      <input
        value={text}
        placeholder={node.placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && onAction(node.action, text)}
        className="h-11 rounded-lg border bg-background px-3 text-base text-foreground outline-none focus-visible:ring-4 focus-visible:ring-ring"
      />
    </label>
  );
}

export function NodeView({ node, onAction }: Props) {
  switch (node.type) {
    case "stack":
      return (
        <div
          role={node.label ? "group" : undefined}
          aria-label={node.label}
          className={[
            "flex",
            node.direction === "row" ? "flex-row" : "flex-col",
            GAP[node.gap],
            node.align ? ALIGN[node.align] : "",
            node.justify ? JUSTIFY[node.justify] : "",
            node.wrap ? "flex-wrap" : "",
            node.card ? "rounded-xl border bg-card p-4 text-card-foreground" : "",
          ].join(" ")}
        >
          {node.children.map((c, i) => (
            <NodeView key={c.id ?? i} node={c} onAction={onAction} />
          ))}
        </div>
      );
    case "text":
      return <span className={`${TEXT_SIZE[node.size]} ${TONE[node.tone]} ${node.bold ? "font-semibold" : ""}`}>{node.text}</span>;
    case "icon":
      return <PluginIcon name={node.name} size={node.size} tone={node.tone} label={node.label} />;
    case "image":
      return <img src={node.src} alt={node.alt} width={node.width} className="max-w-full" />;
    case "button": {
      const Icon = node.icon ? ICONS[node.icon] : null;
      return (
        <Button variant="outline" onClick={() => onAction(node.action, node.value)}>
          {Icon && <Icon aria-hidden="true" />}
          {node.label}
        </Button>
      );
    }
    case "list":
      return <ItemList items={node.items} columns={node.columns} label={node.label} onActivate={(it) => onAction(it.action, it.value)} />;
    case "input":
      return <InputView node={node} onAction={onAction} />;
    case "progress":
      return (
        <div
          role="progressbar"
          aria-label={node.label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(node.value * 100)}
          className="h-2 w-full min-w-24 overflow-hidden rounded-full bg-muted"
        >
          <div className="h-full bg-primary" style={{ width: `${node.value * 100}%` }} />
        </div>
      );
  }
}
