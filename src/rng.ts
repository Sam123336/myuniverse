/** Anything holding a generator state. World satisfies this, so the stream is saved with the world. */
export interface RandomState {
  rngState: number;
}

/** Uniform in [0, 1). mulberry32: tiny, 32-bit state, good enough for games, not for cryptography. */
export function random(s: RandomState): number {
  s.rngState = (s.rngState + 0x6d2b79f5) | 0;
  let t = s.rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Standard normal (Box-Muller). */
export function gaussian(s: RandomState): number {
  return Math.sqrt(-2 * Math.log(1 - random(s))) * Math.cos(2 * Math.PI * random(s));
}

/** Random whole number of events with the given expectation. */
export function poisson(s: RandomState, mean: number): number {
  if (mean <= 0) return 0;
  // Normal approximation: Knuth's loop is O(mean) and underflows for large means.
  if (mean > 50) return Math.max(0, Math.round(mean + Math.sqrt(mean) * gaussian(s)));
  const limit = Math.exp(-mean);
  let n = 0;
  for (let p = random(s); p > limit; p *= random(s)) n++;
  return n;
}
