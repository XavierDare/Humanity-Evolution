// Deterministic randomness and noise for procedural generation.

export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Rng = ReturnType<typeof mulberry>;
export const pick = <T,>(r: Rng, a: readonly T[]): T => a[Math.floor(r() * a.length)];
export const range = (r: Rng, lo: number, hi: number) => lo + r() * (hi - lo);
export const irange = (r: Rng, lo: number, hi: number) => Math.floor(lo + r() * (hi - lo + 1));

/** Smooth 2D value noise with octaves, periodic in x (planets wrap east-west visually). */
export function makeNoise(seed: number) {
  const perm = new Uint8Array(512);
  const r = mulberry(seed);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const grad = (h: number) => (h / 255) * 2 - 1;
  const fade = (t: number) => t * t * (3 - 2 * t);
  const v = (x: number, y: number, period: number) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const X0 = ((xi % period) + period) % period, X1 = (X0 + 1) % period;
    const Y0 = yi & 255, Y1 = (yi + 1) & 255;
    const a = grad(perm[perm[X0 & 255] + Y0]), b = grad(perm[perm[X1 & 255] + Y0]);
    const c = grad(perm[perm[X0 & 255] + Y1]), d = grad(perm[perm[X1 & 255] + Y1]);
    const u = fade(xf), w = fade(yf);
    return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w;
  };
  return (x: number, y: number, period: number, octaves = 4) => {
    let amp = 1, freq = 1, sum = 0, norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += v(x * freq, y * freq, period * freq) * amp;
      norm += amp; amp *= 0.5; freq *= 2;
    }
    return sum / norm; // roughly -1..1
  };
}

const SYL_A = ['ka', 've', 'tor', 'ul', 'mir', 'sa', 'dre', 'on', 'ix', 'ae', 'lo', 'quen', 'ra', 'zan', 'thi', 'bel', 'cor', 'nym', 'os', 'phe'];
export function makeName(r: Rng) {
  const n = irange(r, 2, 3);
  let s = '';
  for (let i = 0; i < n; i++) s += pick(r, SYL_A);
  return s[0].toUpperCase() + s.slice(1);
}
