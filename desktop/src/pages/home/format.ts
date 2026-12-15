/** "1:02:03" or "12:34". */
export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/** Case- and accent-insensitive form, for search. */
export const normalize = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Up to two letters standing for the title on a card without artwork. */
export function initials(title: string): string {
  const words = title.replace(/[^\p{L}\p{N}\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2)).toUpperCase();
}

/** A stable, decorative gradient per title, for cards without artwork (the title is always written). */
export function posterBackground(title: string): string {
  let hash = 0;
  for (const c of title) hash = (hash * 31 + c.codePointAt(0)!) | 0;
  const hue = Math.abs(hash) % 360;
  return `linear-gradient(135deg, hsl(${hue} 55% 34%), hsl(${(hue + 50) % 360} 60% 16%))`;
}

export const percent = (position: number, duration: number) => (duration > 0 ? Math.min(100, Math.round((position / duration) * 100)) : 0);
