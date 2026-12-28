import { afterEach, expect, it, vi } from "vitest";
import { runRemoteCommand } from "./remote";

afterEach(() => {
  document.body.innerHTML = "";
});

function place(id: string, left: number, top: number) {
  const el = document.getElementById(id)!;
  el.getBoundingClientRect = () => ({ left, top, width: 10, height: 10 }) as DOMRect;
  return el;
}

it("moves between buttons, activates one and goes back", () => {
  document.body.innerHTML = '<button id="a"></button><button id="b"></button><button id="c"></button>';
  const a = place("a", 0, 0);
  const b = place("b", 100, 0);
  const c = place("c", 0, 100);
  const home = vi.fn();
  const click = vi.fn();
  c.addEventListener("click", click);

  runRemoteCommand("down", home);
  expect(document.activeElement).toBe(a);
  runRemoteCommand("right", home);
  expect(document.activeElement).toBe(b);
  runRemoteCommand("left", home);
  runRemoteCommand("down", home);
  expect(document.activeElement).toBe(c);
  runRemoteCommand("ok", home);
  expect(click).toHaveBeenCalled();
  runRemoteCommand("up", home);
  expect(document.activeElement).toBe(a);
  runRemoteCommand("back", home);
  expect(home).toHaveBeenCalled();
});

it("closes an open dialog instead of leaving the screen", () => {
  document.body.innerHTML = '<dialog open><button id="x"></button></dialog>';
  const keydown = vi.fn();
  document.body.addEventListener("keydown", keydown, { once: true });
  const home = vi.fn();
  runRemoteCommand("back", home);
  expect(keydown).toHaveBeenCalled();
  expect(home).not.toHaveBeenCalled();
});
