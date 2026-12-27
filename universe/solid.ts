/** Things that cannot be walked through: rounded bodies, and boxes. */
import { add, dot, length, scale, sub, unit, type Vec } from "./coordinates.ts";

export interface Solid {
  id: string;
  /** Ends of its middle line on the ground, km from the planet's centre. Equal for round things. */
  a: Vec;
  b: Vec;
  /** m around that line. */
  r: number;
  /** m above the line where it begins and ends. */
  low: number;
  high: number;
  /** Flat sides and ends instead of rounded ones. */
  boxed?: boolean;
  /** Too big to be passed by a ship. */
  massive?: boolean;
}
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** How far from the planet's centre the highest top under these feet is, km, or 0 with nothing to stand on. */
export function topUnder(at: Vec, solids: Iterable<Solid>): number {
  let best = 0;
  const up = unit(at);
  for (const s of solids) {
    const [line, from] = [sub(s.b, s.a), sub(at, s.a)];
    const long = length(line);
    const t = long ? dot(from, line) / long ** 2 : 0;
    if (s.boxed && (t < 0 || t > 1)) continue;
    const off = sub(from, scale(line, Math.min(1, Math.max(0, t))));
    const rise = dot(off, up) * 1000;
    if (rise < s.high - 0.35 || length(sub(off, scale(up, rise / 1000))) * 1000 > s.r) continue;
    best = Math.max(best, length(at) + (s.high + 0.02 - rise) / 1000);
  }
  return best;
}

/** Where something round (radius `r`, `tall` metres, feet at `at`) must be so that it is inside nothing. */
export function clearOf(at: Vec, r: number, tall: number, solids: Iterable<Solid>, skip?: (s: Solid) => boolean): Vec {
  let p = at;
  for (const s of solids) {
    const line = sub(s.b, s.a);
    const long = length(line) * 1000;
    if (length(sub(p, s.a)) * 1000 > long + s.r * 1.5 + r + s.high + tall || skip?.(s)) continue;
    const up = unit(p);
    const from = sub(p, s.a);
    const along = long ? dot(from, line) / (long / 1000) * 1000 : 0;
    const t = long ? Math.min(1, Math.max(0, along / long)) : 0;
    const off = sub(from, scale(line, t));
    const rise = dot(off, up) * 1000;
    if (rise >= s.high || rise + tall <= s.low) continue;
    if (s.boxed && long) {
      const ahead = scale(line, 1000 / long);
      const side = unit(cross(up, ahead));
      const x = dot(from, side) * 1000;
      const [dx, dz] = [s.r + r - Math.abs(x), Math.min(along, long - along) + r];
      if (dx <= 0 || dz <= 0) continue;
      p = add(p, dx < dz ? scale(side, ((x < 0 ? -1 : 1) * dx) / 1000) : scale(ahead, ((along < long / 2 ? -1 : 1) * dz) / 1000));
      continue;
    }
    const flat = sub(off, scale(up, dot(off, up)));
    const gap = length(flat) * 1000;
    if (gap >= s.r + r) continue;
    p = add(p, scale(gap > 1e-3 ? unit(flat) : unit(cross(up, Math.abs(up[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), (s.r + r - gap) / 1000));
  }
  return p;
}
