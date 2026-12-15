import { cropToSquare } from "./imageResize";

/**
 * Solid colors for avatars without a picture. Each one keeps the white initial readable
 * (contrast ≥ 4.5:1, WCAG AA).
 */
export const AVATAR_COLORS = [
  "#1D4ED8", // blue
  "#4338CA", // indigo
  "#6D28D9", // violet
  "#A21CAF", // fuchsia
  "#BE185D", // pink
  "#B91C1C", // red
  "#C2410C", // orange
  "#B45309", // amber
  "#15803D", // green
  "#047857", // emerald
  "#0E7490", // cyan
] as const;

/** A random avatar color, different from `except` (to pick "another color"). */
export function randomAvatarColor(except?: string, random = Math.random): string {
  const choices = AVATAR_COLORS.filter((c) => c !== except);
  return choices[Math.floor(random() * choices.length)];
}

/** The first letter of the name, upper case; "?" while the name is empty. Handles accents and emoji. */
export function profileInitial(name: string): string {
  const first = [...name.trim()][0];
  return first ? first.toLocaleUpperCase() : "?";
}

export const AVATAR_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
export const AVATAR_MAX_BYTES = 10 * 1024 * 1024;

export type AvatarImageErrorCode = "type" | "size" | "invalid";

export class AvatarImageError extends Error {
  constructor(readonly code: AvatarImageErrorCode) {
    super(`avatar image: ${code}`);
    this.name = "AvatarImageError";
  }
}

const readAsDataUrl = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new AvatarImageError("invalid"));
    reader.readAsDataURL(file);
  });

/** Checks a dropped or chosen file and turns it into a small square picture. */
export async function readAvatarImage(file: File): Promise<string> {
  if (!AVATAR_TYPES.includes(file.type)) throw new AvatarImageError("type");
  if (file.size > AVATAR_MAX_BYTES) throw new AvatarImageError("size");
  const dataUrl = await readAsDataUrl(file);
  try {
    return await cropToSquare(dataUrl);
  } catch {
    throw new AvatarImageError("invalid");
  }
}
