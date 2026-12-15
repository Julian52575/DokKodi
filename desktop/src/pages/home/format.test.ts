import { expect, it } from "vitest";
import { formatTime, initials, normalize, percent, posterBackground } from "./format";

it("formats durations", () => {
  expect(formatTime(0)).toBe("0:00");
  expect(formatTime(754.9)).toBe("12:34");
  expect(formatTime(3723)).toBe("1:02:03");
  expect(formatTime(-4)).toBe("0:00");
});

it("derives card helpers", () => {
  expect(initials("Big Buck Bunny")).toBe("BB");
  expect(initials("sintel")).toBe("SI");
  expect(initials("!!!")).toBe("?");
  expect(normalize("Éléphant")).toBe("elephant");
  expect(posterBackground("Sintel")).toBe(posterBackground("Sintel"));
  expect(posterBackground("Sintel")).toMatch(/^linear-gradient/);
  expect(percent(30, 120)).toBe(25);
  expect(percent(5, 0)).toBe(0);
  expect(percent(200, 100)).toBe(100);
});
