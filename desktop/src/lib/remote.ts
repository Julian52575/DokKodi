// Turns the phone remote's buttons into focus moves and clicks on the desktop screen.
import { useEffect, useRef } from "react";
import { listen } from "@tauri-apps/api/event";

export type RemoteCommand = "up" | "down" | "left" | "right" | "ok" | "back";

const TARGETS = "button, input, select, textarea, a[href], video[controls]";
const MARK = "data-remote-focus";

/** What the remote can reach: only the dialog when one is open, never a hidden section. */
function targets(): HTMLElement[] {
  const root: ParentNode = document.querySelector("dialog[open]") ?? document;
  return [...root.querySelectorAll<HTMLElement>(TARGETS)].filter(
    (el) => !el.matches(":disabled") && !el.closest("[hidden]"),
  );
}

function focus(el: HTMLElement) {
  document.querySelectorAll(`[${MARK}]`).forEach((old) => old.removeAttribute(MARK));
  el.setAttribute(MARK, "");
  el.focus();
  el.scrollIntoView?.({ block: "nearest" });
}

const center = (el: Element) => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};

/** Focuses the closest element in that direction; being out of line costs double. */
function move(direction: "up" | "down" | "left" | "right") {
  const all = targets();
  const from = all.find((el) => el === document.activeElement);
  if (!from) {
    if (all[0]) focus(all[0]);
    return;
  }
  const a = center(from);
  const horizontal = direction === "left" || direction === "right";
  const sign = direction === "right" || direction === "down" ? 1 : -1;
  let best: { el: HTMLElement; score: number } | null = null;
  for (const el of all) {
    const b = center(el);
    const ahead = sign * (horizontal ? b.x - a.x : b.y - a.y);
    if (el === from || ahead <= 1) continue;
    const score = ahead + 2 * Math.abs(horizontal ? b.y - a.y : b.x - a.x);
    if (!best || score < best.score) best = { el, score };
  }
  if (best) focus(best.el);
}

export function runRemoteCommand(command: RemoteCommand, goHome: () => void) {
  const active = document.activeElement as HTMLElement | null;
  if (command === "back") {
    const dialog = document.querySelector("dialog[open]");
    if (!dialog) return goHome();
    const from = active && dialog.contains(active) ? active : dialog;
    from.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    return;
  }
  if (command !== "ok") return move(command);
  if (!active || !targets().includes(active)) return move("down");
  if (active instanceof HTMLVideoElement) {
    if (active.paused) void active.play();
    else active.pause();
    return;
  }
  active.click();
}

const KEYS: Record<string, RemoteCommand> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Enter: "ok",
  Escape: "back",
};

/** Is a field with its on-screen keyboard open? It then takes the commands. */
const isVirtualKeyboardActive = () => !!document.activeElement?.closest("[data-remote-keyboard]");

export function useRemoteControl(goHome: () => void) {
  const home = useRef(goHome);
  home.current = goHome;

  useEffect(() => {
    // Télécommande du téléphone
    const stop = listen<RemoteCommand>("remote-command", (e) => {
      if (isVirtualKeyboardActive()) {
        window.dispatchEvent(new CustomEvent("virtual-keyboard-remote-command", { detail: e.payload }));
        return;
      }
      runRemoteCommand(e.payload, home.current);
    });
    stop.catch(() => undefined);

    // Clavier physique : on ignore une touche déjà traitée par un champ ou une fenêtre.
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isVirtualKeyboardActive()) return;
      const command = KEYS[event.key];
      if (!command) return;
      event.preventDefault();
      runRemoteCommand(command, home.current);
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      void stop.then((unlisten) => unlisten()).catch(() => undefined);
    };
  }, []);
}