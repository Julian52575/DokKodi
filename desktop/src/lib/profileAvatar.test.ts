import { beforeEach, expect, it, vi } from "vitest";
import { cropToSquare } from "./imageResize";
import { AVATAR_COLORS, AVATAR_MAX_BYTES, profileInitial, randomAvatarColor, readAvatarImage } from "./profileAvatar";

vi.mock("./imageResize", () => ({ cropToSquare: vi.fn(async (src?: string) => `square:${String(src).split(";")[0]}`) }));

beforeEach(() => vi.mocked(cropToSquare).mockClear());

const file = (type: string, size = 10) => new File([new Uint8Array(size)], "pic", { type });

it("takes the first letter of the name", () => {
  expect(profileInitial("  arthur ")).toBe("A");
  expect(profileInitial("élodie")).toBe("É");
  expect(profileInitial("😀 smile")).toBe("😀");
  expect(profileInitial("   ")).toBe("?");
});

it("picks a random color from the palette, other than the current one", () => {
  expect(AVATAR_COLORS).toContain(randomAvatarColor());
  expect(randomAvatarColor(undefined, () => 0)).toBe(AVATAR_COLORS[0]);
  expect(randomAvatarColor(AVATAR_COLORS[0], () => 0)).toBe(AVATAR_COLORS[1]);
  for (let i = 0; i < 50; i++) expect(randomAvatarColor("#B91C1C")).not.toBe("#B91C1C");
});

it("reads a supported image into a square picture", async () => {
  expect(await readAvatarImage(file("image/png"))).toBe("square:data:image/png");
  expect(cropToSquare).toHaveBeenCalledTimes(1);
});

it("refuses other files, too large ones and undecodable ones", async () => {
  await expect(readAvatarImage(file("application/pdf"))).rejects.toMatchObject({ code: "type" });
  await expect(readAvatarImage(file("image/svg+xml"))).rejects.toMatchObject({ code: "type" });
  await expect(readAvatarImage(file("image/jpeg", AVATAR_MAX_BYTES + 1))).rejects.toMatchObject({ code: "size" });
  vi.mocked(cropToSquare).mockRejectedValueOnce(new Error("decode"));
  await expect(readAvatarImage(file("image/webp"))).rejects.toMatchObject({ code: "invalid" });
});
