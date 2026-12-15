import { beforeEach, expect, it } from "vitest";
import { clearProgress, getProgress, listProgress, saveProgress } from "./progress";

const entry = { key: "s1/1", sourceId: "s1", mediaId: "1", title: "Sintel", position: 60, duration: 600 };

beforeEach(() => localStorage.clear());

it("saves, lists (most recent first) and clears per profile", async () => {
  await saveProgress("p1", entry);
  await new Promise((r) => setTimeout(r, 2));
  await saveProgress("p1", { ...entry, key: "s1/2", mediaId: "2" });
  expect((await listProgress("p1")).map((p) => p.key)).toEqual(["s1/2", "s1/1"]);
  expect(await listProgress("p2")).toEqual([]);
  expect(await getProgress("p1", "s1/1")).toMatchObject({ position: 60 });
  await clearProgress("p1", "s1/1");
  expect(await getProgress("p1", "s1/1")).toBeNull();
});

it("forgets finished and barely started videos", async () => {
  await saveProgress("p1", entry);
  await saveProgress("p1", { ...entry, position: 590 });
  expect(await getProgress("p1", entry.key)).toBeNull();
  await saveProgress("p1", { ...entry, position: 2 });
  expect(await getProgress("p1", entry.key)).toBeNull();
});

it("ignores corrupted storage", async () => {
  localStorage.setItem("dokkodi.progress.p1", "{not json");
  expect(await listProgress("p1")).toEqual([]);
  localStorage.setItem("dokkodi.progress.p1", JSON.stringify({ a: { key: "a" }, b: { ...entry, updatedAt: 1 } }));
  expect((await listProgress("p1")).map((p) => p.key)).toEqual(["s1/1"]);
  localStorage.setItem("dokkodi.progress.p1", "42");
  expect(await listProgress("p1")).toEqual([]);
});
