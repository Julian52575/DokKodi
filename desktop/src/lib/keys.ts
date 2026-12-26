/** Pairs each item with a unique React key: `id(item)`, numbered when several items share it. */
export function withKeys<T>(items: readonly T[], id: (item: T) => string): { key: string; item: T }[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const base = id(item);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return { key: `${n}:${base}`, item };
  });
}
