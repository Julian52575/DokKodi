import type { KeyboardEvent } from "react";

/**
 * Arrow-key navigation for the "10-foot" interface (keyboard or remote control). Mark each
 * line of focusable things `data-nav-row` and each focusable thing `data-nav-item`, then hand
 * the container's keydown to `handleArrowKeys`: ←/→ move inside a row, ↑/↓ to the row above or
 * below, at the closest position.
 */

const items = (row: Element) => Array.from(row.querySelectorAll<HTMLElement>("[data-nav-item]"));

export function handleArrowKeys(event: KeyboardEvent<HTMLElement>, { smooth = true } = {}): boolean {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
  const item = (event.target as HTMLElement).closest<HTMLElement>("[data-nav-item]");
  const row = item?.closest<HTMLElement>("[data-nav-row]");
  if (!item || !row || !event.currentTarget.contains(row)) return false;

  const inRow = items(row);
  const index = inRow.indexOf(item);
  let next: HTMLElement | undefined;

  if (event.key === "ArrowLeft") next = inRow[index - 1];
  else if (event.key === "ArrowRight") next = inRow[index + 1];
  else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
    const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-nav-row]")).filter((r) => items(r).length > 0);
    const step = event.key === "ArrowUp" ? -1 : 1;
    const target = rows[rows.indexOf(row) + step];
    if (target) {
      const targetItems = items(target);
      next = targetItems[Math.min(index, targetItems.length - 1)];
    }
  } else return false;

  if (!next) return false;
  event.preventDefault();
  next.focus({ preventScroll: true });
  next.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: smooth ? "smooth" : "auto" });
  return true;
}
