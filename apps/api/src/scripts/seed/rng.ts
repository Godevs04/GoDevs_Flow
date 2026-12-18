/** Deterministic PRNG (mulberry32) so seeded screens are reproducible. */
export function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)]!;
  const weighted = <T>(xs: readonly T[], w: (x: T) => number) => {
    const total = xs.reduce((s, x) => s + w(x), 0);
    let r = next() * total;
    for (const x of xs) if ((r -= w(x)) <= 0) return x;
    return xs[xs.length - 1]!;
  };
  const chance = (p: number) => next() < p;
  const sample = <T>(xs: readonly T[], n: number) => {
    const c = [...xs];
    const out: T[] = [];
    while (c.length && out.length < n) out.push(c.splice(Math.floor(next() * c.length), 1)[0]!);
    return out;
  };
  return { next, int, pick, weighted, chance, sample };
}
export type Rng = ReturnType<typeof rng>;
