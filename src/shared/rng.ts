/** Mulberry32 over any object that stores its state in `rng`, so state serialises with its owner. */
export interface HasRng { rng: number }

export function random(o: HasRng): number {
  o.rng = (o.rng + 0x6d2b79f5) | 0;
  let t = o.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const range = (o: HasRng, lo: number, hi: number): number => lo + random(o) * (hi - lo);
/** Integer in [lo, hi], both included. */
export const int = (o: HasRng, lo: number, hi: number): number => lo + Math.floor(random(o) * (hi - lo + 1));
export const chance = (o: HasRng, p: number): boolean => random(o) < p;
export function pick<T>(o: HasRng, xs: readonly T[]): T {
  if (xs.length === 0) throw new Error('pick from an empty list');
  return xs[Math.floor(random(o) * xs.length)]!;
}
export function weighted<T>(o: HasRng, xs: readonly (readonly [T, number])[]): T {
  const total = xs.reduce((s, [, w]) => s + w, 0);
  if (total <= 0) throw new Error('weighted needs a positive total');
  let roll = random(o) * total;
  for (const [x, w] of xs) if ((roll -= w) < 0) return x;
  return xs[xs.length - 1]![0];
}
/** In-place Fisher-Yates. */
export function shuffle<T>(o: HasRng, xs: T[]): T[] {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(random(o) * (i + 1));
    [xs[i], xs[j]] = [xs[j]!, xs[i]!];
  }
  return xs;
}
export function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h | 0;
}
