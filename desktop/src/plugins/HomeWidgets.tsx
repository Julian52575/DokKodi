import type { HomeBlock } from "./types";

export function HomeWidgets({ blocks }: { blocks: HomeBlock[] }) {
  if (blocks.length === 0) return null;
  return (
    <section aria-label="Extensions de l'accueil">
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {blocks.flatMap((b) =>
          b.items.map((it, i) => (
            <li key={`${b.pluginId}-${i}`} className="rounded-xl border bg-card p-4 text-card-foreground">
              <span aria-hidden={it.a11yLabel ? "true" : undefined}>
                <strong className="block text-lg">
                  {it.title}
                </strong>
                {it.subtitle && <span className="text-sm text-muted-foreground">
                  {it.subtitle}
                  </span>
                  }
              </span>
              {it.a11yLabel && <span className="sr-only">{it.a11yLabel}</span>}
            </li>
          )),
        )}
      </ul>
    </section>
  );
}
