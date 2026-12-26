import { expect, it } from "vitest";
import { withKeys } from "./keys";

it("gives every item a unique key, even duplicates", () => {
  expect(withKeys(["a", "b", "a"], (s) => s)).toEqual([
    { key: "0:a", item: "a" },
    { key: "0:b", item: "b" },
    { key: "1:a", item: "a" },
  ]);
});

it("keeps the key of an item when another one is inserted before it", () => {
  const keyOfB = (items: string[]) => withKeys(items, (s) => s).find((k) => k.item === "b")?.key;
  expect(keyOfB(["new", "a", "b"])).toBe(keyOfB(["a", "b"]));
});
