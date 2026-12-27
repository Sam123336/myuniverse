/**
 * The shape of the land, and which pieces of it to draw. `landHeight` must stay the same sum as `land` in
 * shaders.ts: the ship collides with this one and the eye sees that one.
 */
import type { Vec } from "./coordinates.ts";

const hash = (x: number, y: number, z: number, seed: number): number => {
  let h = Math.imul(x, 0x8da6b343) ^ Math.imul(y, 0xd8163841) ^ Math.imul(z, 0xcb1ab31f) ^ seed;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 2147483648 - 1;
};
const smooth = (w: number) => w * w * w * (w * (w * 6 - 15) + 10);
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Smooth noise, -1..1. */
export function noise(x: number, y: number, z: number, seed: number): number {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const [u, v, w] = [smooth(x - i), smooth(y - j), smooth(z - k)];
  const row = (dj: number, dk: number) => {
    const a = hash(i, j + dj, k + dk, seed);
    return a + (hash(i + 1, j + dj, k + dk, seed) - a) * u;
  };
  const plane = (dk: number) => {
    const a = row(0, dk);
    return a + (row(1, dk) - a) * v;
  };
  const a = plane(0);
  return a + (plane(1) - a) * w;
}

function craters(x: number, y: number, z: number, seed: number): number {
  const [i, j, k] = [Math.floor(x - 0.5), Math.floor(y - 0.5), Math.floor(z - 0.5)];
  let h = 0;
  for (let n = 0; n < 8; n++) {
    const [a, b, c] = [i + (n & 1), j + ((n >> 1) & 1), k + (n >> 2)];
    const at = (s: number) => hash(a, b, c, seed + s) * 0.5 + 0.5;
    const r = 0.08 + 0.22 * at(3) ** 2;
    const d = Math.hypot(x - a - 0.25 - 0.5 * at(0), y - b - 0.25 - 0.5 * at(1), z - c - 0.25 - 0.5 * at(2)) / r;
    if (d < 1) h += r * (1.4 * d ** 4 - 1);
    else if (d < 1.6) h += r * 0.4 * (1 - (d - 1) / 0.6) ** 2;
  }
  return h;
}

export const OCTAVES = 17;
/** Height of bare rock at a point on the unit sphere, about -1..1. */
export function landHeight([x, y, z]: Vec | number[], seed: number, cratered: number, octaves = OCTAVES): number {
  let [qx, qy, qz] = [x! * 1.7, y! * 1.7, z! * 1.7];
  let [base, ridges, mask, a, b] = [0, 0, 0, 0.5, 0.5];
  for (let i = 0; i < octaves; i++) {
    const v = noise(qx, qy, qz, seed + i * 101);
    if (i < 6) base += a * v;
    if (i === 3) mask = smoothstep(-0.08, 0.45, base);
    if (i >= 3) {
      const r = 1 - Math.abs(v);
      ridges += b * (r * r - 0.5);
      // Small hills are steeper than whole mountain ranges.
      b *= i < 6 ? 0.5 : 0.62;
    }
    a *= 0.5;
    // Turn each layer, so that the grid behind the noise never shows, and halve its size.
    [qx, qy, qz] = [
      2.02 * (0.8 * qy + 0.6 * qz), 2.02 * (-0.8 * qx + 0.36 * qy - 0.48 * qz), 2.02 * (-0.6 * qx - 0.48 * qy + 0.64 * qz),
    ];
  }
  let h = base + (0.2 + 0.7 * mask) * ridges;
  if (cratered > 0)
    for (let i = 0, f = 3; i < 4; i++, f *= 2.7) h += (cratered * 1.3 * craters(x! * f, y! * f, z! * f, seed + 7000 + i * 13)) / f ** 0.75;
  return h;
}

/** The height below which this share of the globe lies. */
export function seaLevel(share: number, seed: number, cratered: number): number {
  if (share <= 0.01) return -9;
  const n = 6000;
  const heights = Array.from({ length: n }, (_, i) => {
    const y = 1 - (2 * i + 1) / n;
    const r = Math.sqrt(1 - y * y);
    const angle = i * 2.399963229728653;
    return landHeight([r * Math.cos(angle), y, r * Math.sin(angle)], seed, cratered, 7);
  }).sort((a, b) => a - b);
  // Even a water world keeps a few islands.
  return heights[Math.floor(Math.min(0.94, share * 0.94) * n)]!;
}

export const terrainSeed = (name: string) => [...name].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) | 0;

// ---------- Tiles: a cube blown up to a sphere, each side split in four again and again near the eye ----------

export interface Tile {
  face: number;
  level: number;
  x: number;
  y: number;
}
export const tileKey = (t: Tile) => `${t.face}/${t.level}/${t.x}/${t.y}`;
export const childrenOf = ({ face, level, x, y }: Tile): Tile[] =>
  [0, 1, 2, 3].map((i) => ({ face, level: level + 1, x: 2 * x + (i & 1), y: 2 * y + (i >> 1) }));

/** Direction from the planet's centre to a point of a tile; u and v run over 0..1. */
export function tilePoint({ face, level, x, y }: Tile, u: number, v: number): Vec {
  const size = 2 / 2 ** level;
  // The tangent keeps tiles at the corners of the cube about as large as those in the middle.
  const a = Math.tan((-1 + (x + u) * size) * (Math.PI / 4));
  const b = Math.tan((-1 + (y + v) * size) * (Math.PI / 4));
  const l = 1 / Math.sqrt(1 + a * a + b * b);
  switch (face) {
    case 0: return [l, b * l, -a * l];
    case 1: return [-l, b * l, a * l];
    case 2: return [a * l, l, -b * l];
    case 3: return [a * l, -l, b * l];
    case 4: return [a * l, b * l, l];
    default: return [-a * l, b * l, -l];
  }
}

/** The tile of this level that a direction points at. */
export function tileAt([x, y, z]: Vec, level: number): Tile {
  const [ax, ay, az] = [Math.abs(x), Math.abs(y), Math.abs(z)];
  const [face, a, b] = ax >= ay && ax >= az ? (x > 0 ? [0, -z / ax, y / ax] : [1, z / ax, y / ax])
    : ay >= az ? (y > 0 ? [2, x / ay, -z / ay] : [3, x / ay, z / ay])
    : z > 0 ? [4, x / az, y / az] : [5, -x / az, y / az];
  const cell = (t: number) => Math.min(2 ** level - 1, Math.floor(((Math.atan(t) / (Math.PI / 4) + 1) / 2) * 2 ** level));
  return { face, level, x: cell(a), y: cell(b) };
}

/** Corners about 2 m apart, so that feet and wheels meet the ground that is drawn. */
export const DEEPEST = 17;
/** Edge length of a tile as a share of the planet's radius. */
export const tileSize = (level: number) => Math.PI / 2 / 2 ** level;

/** Whether a tile seen from `eye` (in planet radii from the centre) needs splitting. */
export function needsSplit(tile: Tile, eye: Vec, detail: number, deepest = DEEPEST): boolean {
  if (tile.level >= deepest) return false;
  const c = tilePoint(tile, 0.5, 0.5);
  const size = tileSize(tile.level);
  const distance = Math.hypot(eye[0] - c[0], eye[1] - c[1], eye[2] - c[2]) - size * 0.6;
  return distance < size * detail;
}

/** Whether all of a tile lies beyond the horizon. `highest`: tallest mountain in planet radii. */
export function beyondHorizon(tile: Tile, eye: Vec, highest: number): boolean {
  const height = Math.hypot(...eye);
  const c = tilePoint(tile, 0.5, 0.5);
  const angle = Math.acos(Math.min(1, Math.max(-1, (c[0] * eye[0] + c[1] * eye[1] + c[2] * eye[2]) / height)));
  const reach = Math.acos(Math.min(1, 1 / Math.max(1, height))) + Math.acos(1 / (1 + highest));
  return angle - tileSize(tile.level) * 0.85 > reach;
}
