/**
 * What minds build: streets, houses, towers, vehicles and rockets. A city follows from who lives there and
 * how far their technology has come; the player's own buildings stand in the same style. Units: metres in a
 * flat frame around the middle of each place, km from the planet's centre outside.
 */
import {
  BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide, DynamicDrawUsage, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial,
  OctahedronGeometry, Quaternion, TorusGeometry, Vector3,
} from "three";
import type { Building, BuildingKind, Domain, GroundKind } from "../src/index.ts";
import { random, type RandomState } from "../src/rng.ts";
import { add, dot, length, scale, sub, unit, type Vec } from "./coordinates.ts";
import { ball, box, gem, point, regionAt, rod } from "./creatures.ts";
import type { PlanetModel } from "./planet.ts";
import { both, join, part, tube, type Paint, type Swing } from "./shapes.ts";
import type { PlanetView } from "./simulation.ts";
import type { Solid } from "./solid.ts";
import { terrainSeed } from "./terrain.ts";

export type Piece = Exclude<BuildingKind, "road" | "city"> | "flyer" | "rocket";
type Spot = [x: number, z: number];

// ---------- Plans ----------

export interface Plan {
  radius: number;
  streets: { points: Spot[]; closed: boolean }[];
  lots: { piece: Piece; x: number; z: number; turn: number; size: number }[];
}
const WIDE = 7;
/** Metres between points along a street. */
const STEP = 4;
const RADII = [0, 34, 64, 84, 112, 134, 150];

const walk = (corners: Spot[]): Spot[] => corners.slice(1).flatMap(([x, z], i): Spot[] => {
  const [u, v] = corners[i]!;
  const n = Math.max(1, Math.round(Math.hypot(x - u, z - v) / STEP));
  return Array.from({ length: n }, (_, k): Spot => [u + ((x - u) * k) / n, v + ((z - v) * k) / n]);
}).concat([corners.at(-1)!]);

/** Carbon life builds rings and spokes, silicon life six-sided crystals, machines a strict grid. */
export function plan(style: Domain, age: number, seed: number): Plan {
  const rng: RandomState = { rngState: seed | 0 };
  const radius = RADII[age] ?? 0;
  const streets: Plan["streets"] = [];
  const ring = (r: number, corners: number): Spot[] => Array.from({ length: corners + 1 }, (_, i): Spot => [r * Math.cos((i * 2 * Math.PI) / corners), r * Math.sin((i * 2 * Math.PI) / corners)]);
  if (age >= 2) {
    if (style === "machine") {
      const n = Math.floor((radius - 4) / 44);
      for (let i = -n; i <= n; i++) {
        const half = Math.sqrt(radius ** 2 - (i * 44) ** 2);
        streets.push({ points: walk([[i * 44, -half], [i * 44, half]]), closed: false }, { points: walk([[-half, i * 44], [half, i * 44]]), closed: false });
      }
    } else {
      const corners = style === "silicon" ? 6 : 48;
      const rings = [15, 52, 100, 146].filter((r) => r < radius);
      for (const r of rings) streets.push({ points: walk(ring(r, corners)), closed: true });
      for (let i = 0; i < 6; i++) {
        const [c, s] = [Math.cos((i * Math.PI) / 3), Math.sin((i * Math.PI) / 3)];
        streets.push({ points: walk([[c * 15, s * 15], [c * radius, s * radius]]), closed: false });
      }
    }
  }
  const lots: Plan["lots"] = [];
  const paved = streets.flatMap((s) => s.points);
  const place = (piece: Piece, x: number, z: number, turn: number, size: number) => {
    const r = Math.max(BODIES[piece][0], BODIES[piece][1]) * size;
    if (Math.hypot(x, z) < 6 + r || paved.some(([u, v]) => Math.hypot(u - x, v - z) < WIDE / 2 + 0.5 + r)) return;
    if (lots.some((l) => Math.hypot(l.x - x, l.z - z) < r + 0.8 + Math.max(BODIES[l.piece][0], BODIES[l.piece][1]) * l.size)) return;
    lots.push({ piece, x, z, turn, size });
  };
  const size = () => 0.85 + 0.3 * random(rng);
  if (age === 1) for (let i = 0; i < 14; i++) {
    const [a, r] = [i * 2.4, 14 + 1.35 * i];
    place(i % 6 === 5 ? "hall" : "house", r * Math.cos(a), r * Math.sin(a), Math.atan2(Math.cos(a), Math.sin(a)), size());
  }
  // Along the streets, facing them, with gaps here and there.
  for (const { points } of streets)
    for (let i = 0; i < points.length - 1; i++)
      for (const side of [-1, 1]) {
        const [[x, z], [u, v]] = [points[i]!, points[i + 1]!];
        const [far, chance, l] = [Math.hypot(x, z), random(rng), Math.hypot(u - x, v - z)];
        if (chance > 0.9) continue;
        const piece = age >= 4 && chance < 0.6 * (1.15 - far / radius) ? "tower" : chance > 0.76 ? "hall" : "house";
        const big = piece === "tower" ? size() * (1.2 - (0.55 * far) / radius) : size();
        const off = side * (WIDE / 2 + 1 + Math.max(BODIES[piece][0], BODIES[piece][1]) * big);
        const [nx, nz] = [-(v - z) / l, (u - x) / l];
        place(piece, x + nx * off, z + nz * off, Math.atan2(nx * side, nz * side), big);
      }
  if (age >= 2) lots.push({ piece: "monument", x: style === "machine" ? 22 : 0, z: style === "machine" ? 22 : 0, turn: 0, size: 1 });
  if (age >= 4)
    for (const { points } of streets)
      for (let i = 3; i < points.length - 1; i += 8) {
        const [[x, z], [u, v]] = [points[i]!, points[i + 1]!];
        const l = Math.hypot(u - x, v - z);
        const [a, b] = [x - ((v - z) / l) * 4.7, z + ((u - x) / l) * 4.7];
        if (paved.every(([p, q]) => Math.hypot(p - a, q - b) > 4.2)) lots.push({ piece: "lamp", x: a, z: b, turn: Math.atan2(a - x, b - z), size: 1 });
      }
  if (age >= 6) lots.push({ piece: "rocket", x: radius + 40, z: 12, turn: 0, size: 1 });
  return { radius, streets, lots };
}

// ---------- Shapes, in metres, with the front at -z. A last number of 4 glows, 5 is a wall of windows. ----------

const [GLOW, WALL]: [Swing, Swing] = [[0, 0, 0, 4], [0, 0, 0, 5]];
/** Foundations reach down into slopes. */
const base = (w: number, d: number, paint: Paint) => box(w, 3.4, d, 0, -1.55, 0, paint);
const roof = (w: number, h: number, d: number, x: number, y: number, z: number, paint: Paint) => part(new ConeGeometry(Math.SQRT1_2, h, 4, 1).rotateY(Math.PI / 4).scale(w, 1, d).translate(x, y + h / 2, z), paint);
const wheel = (x: number, z: number, r: number) => [part(new CylinderGeometry(r, r, 0.34, 20).rotateZ(Math.PI / 2).translate(x, r, z), 0x16171a), part(new CylinderGeometry(r * 0.55, r * 0.55, 0.36, 12).rotateZ(Math.PI / 2).translate(x, r, z), 0xb8bcc0)];
const flame = (r: number, h: number, y: number, x = 0, z = 0) => part(new ConeGeometry(r, h, 20).rotateX(Math.PI).translate(x, y - h / 2, z), 0xffb060, GLOW);

const SHAPES: Record<Domain, Record<Piece, () => BufferGeometry>> = {
  organic: {
    house: () => join([
      base(8, 7, 0x8a8076), box(7.4, 3.2, 6.4, 0, 1.75, 0, 0xffffff), roof(8.8, 2.7, 7.8, 0, 3.3, 0, 0x9c4a30), box(0.8, 2.2, 0.8, 2.2, 5, 1.2, 0x7c5a48), box(1.1, 2.1, 0.12, 0, 1.2, -3.22, 0x5a3a24), box(1.7, 0.14, 1.2, 0, 2.55, -3.7, 0x5a3a24), box(1.7, 0.2, 1.1, 0, 0.12, -3.7, 0x8a8076),
      ...both((s) => [box(1.3, 1.2, 0.1, s * 2.3, 1.9, -3.2, 0xffd894, 0, GLOW), box(1.5, 0.12, 0.3, s * 2.3, 1.24, -3.28, 0xe8e0d4), box(0.1, 1.2, 1.3, s * 3.72, 1.9, 0.5, 0xffd894, 0, GLOW), box(0.09, 1.3, 0.14, s * 2.3, 1.9, -3.24, 0xe8e0d4)]),
    ]),
    tower: () => join([
      base(13, 13, 0x77736c), box(12, 5, 12, 0, 2.5, 0, 0xcfc8bc), box(11.4, 30, 11.4, 0, 20, 0, 0xffffff, 0, WALL), box(8, 9, 8, 0, 39.5, 0, 0xffffff, 0, WALL), box(12, 0.5, 12, 0, 35.2, 0, 0x8a8478), box(8.4, 0.5, 8.4, 0, 44.2, 0, 0x8a8478), rod(0.16, 8, 0, 48, 0, 0x9aa0a6), ball(0.35, 0, 52, 0, 0xff4030, 1, 1, 1, GLOW),
      box(5, 3, 0.2, 0, 1.8, -6.05, 0xffe2a8, 0, GLOW), box(6.4, 0.3, 2, 0, 3.6, -6.8, 0x5a564e),
    ]),
    hall: () => join([
      base(13.4, 10, 0x8a8076), box(12.6, 4.6, 9, 0, 2.4, 0, 0xffffff), box(13.2, 0.5, 9.6, 0, 4.9, 0, 0x6a655c), box(8.6, 2.4, 0.12, -1.4, 1.7, -4.52, 0xffe0a0, 0, GLOW), ...[0, 1, 2, 3, 4, 5].map((i) => box(1.6, 0.16, 1.8, -5.4 + i * 1.6, 3.4, -5.2, i % 2 ? 0xf0ece4 : 0xb8402c, 0.25)), box(1.6, 2.6, 0.12, 4.6, 1.4, -4.52, 0x4a3424),
      box(2.4, 1.4, 2.4, 3, 5.8, 1.6, 0x9aa0a6), box(5, 1.1, 0.24, -1.4, 5.5, -4.4, 0x59c8ff, 0, GLOW),
    ]),
    lamp: () => join([rod(0.09, 5, 0, 2.5, 0, 0x3c4044), rod(0.06, 1.6, 0, 5, -0.7, 0x3c4044, Math.PI / 2), box(0.34, 0.14, 0.8, 0, 4.92, -1.5, 0xffdf9c, 0, GLOW), rod(0.2, 0.5, 0, 0.2, 0, 0x3c4044)]),
    // A figure on a pedestal, arms raised to the sky.
    monument: () => join([
      part(new CylinderGeometry(3.4, 3.8, 3, 40).translate(0, -1.1, 0), 0xb8b0a4), part(new CylinderGeometry(1.6, 1.9, 2.4, 8).translate(0, 1.5, 0), 0xd8d0c4), tube([[0, 2.6, 0, 0.6, 0.4], [0, 4.4, 0, 0.55, 0.4], [0, 6, 0, 0.8, 0.45], [0, 6.7, 0, 0.3]], 0xc09048, undefined, 16, 6), ball(0.48, 0, 7.4, 0, 0xc09048, 0.9, 1.1, 1),
      ...both((s) => [tube([[s * 0.7, 6.3, 0, 0.26], [s * 1.3, 7.3, -0.2, 0.2], [s * 1.1, 8.8, -0.3, 0.14]], 0xc09048, undefined, 10, 4), tube([[s * 0.3, 2.6, 0, 0.36], [s * 0.35, 4.2, 0, 0.42]], 0xc09048, undefined, 10, 3)]), ball(0.4, 0, 9.4, -0.3, 0xffd070, 1, 1, 1, GLOW),
    ]),
    vehicle: () => join([
      tube([[0, 0.72, -2.15, 0.7, 0.2], [0, 0.76, -1.9, 0.92, 0.32], [0, 0.8, 0, 0.96, 0.38], [0, 0.82, 1.8, 0.92, 0.36], [0, 0.8, 2.1, 0.7, 0.24]], 0xffffff, undefined, 24, 6), tube([[0, 1.1, -1.05, 0.72, 0.1], [0, 1.36, -0.35, 0.72, 0.32], [0, 1.4, 0.7, 0.72, 0.34], [0, 1.12, 1.5, 0.7, 0.12]], 0x12181e, undefined, 20, 6), box(1.2, 0.05, 1.1, 0, 1.72, 0.2, 0xffffff),
      ...both((s) => [...wheel(s * 0.86, -1.35, 0.38), ...wheel(s * 0.86, 1.35, 0.38), box(0.36, 0.14, 0.08, s * 0.55, 0.82, -2.16, 0xfff2cc, 0, GLOW), box(0.36, 0.12, 0.08, s * 0.58, 0.86, 2.13, 0xff2418, 0, GLOW)]),
    ]),
    flyer: () => join([
      tube([[0, 0.5, -2.3, 0.3, 0.14], [0, 0.55, -1.6, 0.85, 0.35], [0, 0.6, 0.4, 0.95, 0.42], [0, 0.6, 2, 0.6, 0.28], [0, 0.6, 2.4, 0.2]], 0xffffff, undefined, 24, 6), tube([[0, 0.8, -1.4, 0.55, 0.1], [0, 1.05, -0.5, 0.62, 0.3], [0, 0.95, 0.9, 0.5, 0.1]], 0x12181e, undefined, 18, 5),
      ...both((s) => [-1.5, 1.5].flatMap((z) => [box(1, 0.1, 0.3, s * 1.2, 0.6, z, 0x3c4146), part(new TorusGeometry(0.62, 0.12, 10, 28).rotateX(Math.PI / 2).translate(s * 1.8, 0.6, z), 0x3c4146), part(new CylinderGeometry(0.5, 0.5, 0.06, 24).translate(s * 1.8, 0.56, z), 0x6fd0ff, GLOW)])),
    ]),
    rocket: () => join([
      tube([[0, 2, 0, 1.7], [0, 6, 0, 2.1], [0, 24, 0, 2.1], [0, 31, 0, 1.6], [0, 36, 0, 0.7], [0, 38, 0, 0.05]], (_x, y) => (y > 31 ? 0xc8402c : y > 22 && y < 23 ? 0x22262a : 0xf4f4f0), undefined, 32, 6), ...[0, 1, 2, 3].map((i) => box(0.24, 6, 3, 0, 4, 2.8, 0xc8402c).rotateY((i * Math.PI) / 2)), part(new CylinderGeometry(1.1, 1.7, 1.8, 28).translate(0, 1.1, 0), 0x3c4146), ball(0.5, 0, 28, -1.7, 0x101820, 1, 1, 0.5), flame(1.3, 11, 0.4),
    ]),
  },
  silicon: {
    house: () => join([part(new OctahedronGeometry(4, 2).scale(1, 0.85, 1), 0xffffff), ...Array.from({ length: 7 }, (_, i) => point(0.7, 3.4 + (i % 3), 3.4 * Math.cos(i * 0.9), 0, 3.4 * Math.sin(i * 0.9), 0xf0f0ff, 0.16 * Math.sin(i * 0.9), -0.16 * Math.cos(i * 0.9))).flat(), box(1.3, 2.2, 0.6, 0, 1.1, -3.6, 0x9ff6ff, 0, GLOW), ...[0, 1, 2, 3, 4].map((i) => ball(0.32, 2.7 * Math.cos(i * 1.3), 2.6, 2.7 * Math.sin(i * 1.3), 0x9ff6ff, 1, 1, 1, GLOW))]),
    tower: () => join([
      ...point(5, 48, 0, -2, 0, 0xffffff), ...Array.from({ length: 6 }, (_, i) => point(1.9, 17 + 6 * ((i * 5) % 3), 5 * Math.cos(i * 1.047), -2, 5 * Math.sin(i * 1.047), 0xe4e4f4, 0.05 * Math.sin(i * 1.047), -0.05 * Math.cos(i * 1.047))).flat(),
      ...[8, 16, 24, 31].map((y) => part(new CylinderGeometry(4.95 - y * 0.036, 5 - y * 0.036, 0.35, 6).translate(0, y, 0), 0x9ff6ff, GLOW)),
    ]),
    hall: () => join([part(new OctahedronGeometry(6.2, 2).scale(1, 0.55, 0.8), 0xd8d0ec), ...Array.from({ length: 9 }, (_, i) => point(0.8, 3 + 2.5 * ((i * 0.618) % 1), (i - 4) * 1.2, 1.6, 1.6 * Math.sin(i * 2), 0xffffff, 0.2 * Math.sin(i * 2), 0.08 * (4 - i))).flat(), box(4, 1.8, 0.8, 0, 0.9, -4.5, 0xffa8f0, 0, GLOW)]),
    lamp: () => join([gem(0.22, 2.4, 0, -0.2, 0, 0xb8b0d0), part(new OctahedronGeometry(0.5, 0).scale(0.7, 1.4, 0.7).translate(0, 3.6, 0), 0x9ff6ff, GLOW)]),
    monument: () => join([part(new CylinderGeometry(3.2, 3.8, 3, 6).translate(0, -1.1, 0), 0xb0a8c8), part(new TorusGeometry(3, 0.35, 4, 6).translate(0, 5, 0), 0xffffff), part(new TorusGeometry(2.1, 0.25, 4, 6).rotateY(1).translate(0, 5, 0), 0xe0d8f4), part(new OctahedronGeometry(1, 0).scale(1, 1.5, 1).translate(0, 5, 0), 0xffa8f0, GLOW)]),
    vehicle: () => join([part(new OctahedronGeometry(1, 1).scale(1.05, 0.42, 2.3).translate(0, 0.95, 0), 0xffffff), ...[-0.5, 0.2, 0.9].flatMap((z, i) => point(0.24, 1.1 - 0.2 * i, 0, 1.15, z, 0xf0ecff, 0.35)), box(1.1, 0.06, 3, 0, 0.42, 0, 0x7ff5ff, 0, GLOW), ...both((s) => [ball(0.13, s * 0.42, 1, -1.85, 0xffffff, 1, 1, 1, GLOW), ball(0.1, s * 0.4, 1, 1.9, 0xff5a9a, 1, 1, 1, GLOW)])]),
    flyer: () => join([part(new OctahedronGeometry(0.8, 0).scale(0.8, 0.5, 3).translate(0, 0.6, 0), 0xffffff), ...both((s) => [part(new OctahedronGeometry(1, 0).scale(2.2, 0.1, 0.8).rotateY(-s * 0.4).translate(s * 1.8, 0.6, 0.5), 0xe8e4ff)]), ball(0.25, 0, 0.6, 2, 0x7ff5ff, 1, 1, 1, GLOW)]),
    rocket: () => join([part(new OctahedronGeometry(3.4, 1).scale(1, 5.4, 1).translate(0, 19, 0), 0xffffff), ...Array.from({ length: 6 }, (_, i) => point(0.9, 13, 3.2 * Math.cos(i * 1.047), 1, 3.2 * Math.sin(i * 1.047), 0xe4dcf8, -0.1 * Math.sin(i * 1.047), 0.1 * Math.cos(i * 1.047))).flat(), part(new OctahedronGeometry(1.2, 0).translate(0, 22, -2.2), 0xffa8f0, GLOW), flame(1.6, 12, 2)]),
  },
  machine: {
    house: () => join([base(8, 7, 0x3c4146), box(7.4, 3.6, 6.4, 0, 1.9, 0, 0xffffff), box(7.8, 0.3, 6.8, 0, 3.8, 0, 0x565c62), box(3.2, 0.12, 5, -1.7, 4.3, 0, 0x14306e, 0.18), box(3.2, 0.12, 5, 1.7, 4.3, 0, 0x14306e, 0.18), box(2, 2.6, 0.14, 0, 1.4, -3.22, 0x26282b), box(2.2, 0.14, 0.16, 0, 2.85, -3.24, 0xffa040, 0, GLOW), ...both((s) => [box(0.12, 0.5, 4.6, s * 3.72, 2.7, 0, 0x59e6ff, 0, GLOW), box(0.7, 1.4, 1.2, s * 3.9, 0.9, 1.6, 0x8d9399)])]),
    tower: () => join([
      base(12, 12, 0x3c4146), box(10.6, 34, 10.6, 0, 17, 0, 0xffffff, 0, WALL), ...both((s) => both((t) => [box(1.2, 36, 1.2, s * 5.3, 17.5, t * 5.3, 0x565c62)])), ...[9, 18, 27].map((y) => box(11.6, 0.8, 11.6, 0, y, 0, 0x565c62)), box(7, 4, 7, 0, 36, 0, 0x8d9399), part(new CylinderGeometry(2.4, 0.4, 1.4, 28, 1).rotateX(0.7).translate(0, 40, 0), 0xd8dce0), rod(0.14, 9, 2.6, 42, 2.6, 0x9aa0a6), ball(0.32, 2.6, 46.6, 2.6, 0xff4030, 1, 1, 1, GLOW), box(4, 0.3, 0.2, 0, 5, -5.45, 0xffa040, 0, GLOW),
    ]),
    hall: () => join([
      base(13.4, 10, 0x3c4146), box(12.6, 5, 9, 0, 2.6, 0, 0xffffff), ...[0, 1, 2].map((i) => part(new CylinderGeometry(2.4, 2.4, 9, 3, 1).rotateX(Math.PI / 2).scale(0.86, 0.5, 1).translate(-4.2 + i * 4.2, 5.7, 0), 0x565c62)), ...[0, 1].map((i) => rod(0.6, 7, 4.2 + i * 1.6, 8.4, 3, 0x8d9399)), ...[0, 1].map((i) => rod(0.66, 0.5, 4.2 + i * 1.6, 11.6, 3, 0xb0452c)), box(6, 3.6, 0.14, -1.6, 1.9, -4.53, 0x26282b), box(6.2, 0.2, 0.2, -1.6, 3.9, -4.56, 0xffa040, 0, GLOW),
      part(new CylinderGeometry(1.5, 1.5, 4.4, 28).translate(5.4, 2.2, -5.8), 0xe4e6e8), tube([[5.4, 4.4, -5.8, 0.2], [5.4, 5.4, -4.6, 0.2], [5.2, 5, -3, 0.2]], 0xb4b9bf, undefined, 8, 4),
    ]),
    lamp: () => join([box(0.24, 6, 0.24, 0, 3, 0, 0x565c62), box(1.5, 0.5, 0.2, 0, 6, -0.15, 0xe8f4ff, 0, GLOW), box(0.7, 0.4, 0.7, 0, 0.1, 0, 0x3c4146)]),
    monument: () => join([base(6, 6, 0x565c62), box(1.4, 3, 1.4, 0, 1.4, 0, 0x8d9399), part(new TorusGeometry(2.6, 0.6, 12, 40).translate(0, 5.8, 0), 0xb87a3a), ...Array.from({ length: 12 }, (_, i) => box(0.8, 1, 1, 0, 3.5, 0, 0xb87a3a).rotateZ((i * Math.PI) / 6).translate(0, 5.8, 0)), ball(0.9, 0, 5.8, 0, 0x59e6ff, 1, 1, 1, GLOW)]),
    vehicle: () => join([
      box(1.9, 0.5, 4.8, 0, 0.95, 0, 0x3c4146), box(1.9, 1.3, 1.3, 0, 1.8, -1.7, 0xffffff), box(1.94, 0.3, 0.9, 0, 2.05, -1.95, 0x59e6ff, 0, GLOW), box(1.8, 1.1, 2.8, 0, 1.75, 0.8, 0xd8a040), ...[0, 1, 2].map((i) => box(1.86, 1.14, 0.1, 0, 1.75, -0.2 + i, 0x7a5a24)),
      ...both((s) => [...[-1.6, 0.2, 1.6].flatMap((z) => wheel(s * 0.95, z, 0.52)), box(0.4, 0.16, 0.08, s * 0.6, 1, -2.42, 0xfff2cc, 0, GLOW), box(0.3, 0.16, 0.08, s * 0.7, 1, 2.42, 0xff2418, 0, GLOW)]),
    ]),
    flyer: () => join([box(1.4, 0.6, 2.4, 0, 0.9, 0, 0xffffff), box(1.5, 0.8, 1.6, 0, 0.2, 0, 0xd8a040), box(1, 0.14, 0.1, 0, 1, -1.22, 0x59e6ff, 0, GLOW), ...both((s) => [-1.3, 1.3].flatMap((z) => [box(1.3, 0.14, 0.18, s * 1.2, 1.1, z, 0x565c62), part(new TorusGeometry(0.8, 0.06, 8, 28).rotateX(Math.PI / 2).translate(s * 1.9, 1.25, z), 0x3c4146), part(new CylinderGeometry(0.74, 0.74, 0.02, 24).translate(s * 1.9, 1.3, z), 0x9aa0a6)]))]),
    rocket: () => join([tube([[0, 2, 0, 2.4], [0, 26, 0, 2.4], [0, 30, 0, 1.4], [0, 33, 0, 0.2]], (_x, y) => (Math.floor(y / 6) % 2 ? 0xffffff : 0xb4b9bf), undefined, 8, 5), ...[0, 1, 2, 3].map((i) => join([rod(0.9, 14, 0, 9, 3, 0x8d9399), part(new ConeGeometry(0.9, 2.4, 16).translate(0, 17.2, 3), 0xb0452c)]).rotateY((i * Math.PI) / 2)), box(2, 0.4, 0.2, 0, 24, -2.4, 0x59e6ff, 0, GLOW), flame(1.8, 12, 1.6)]),
  },
};
/** Half width, half length and height of what stands in the way. */
const BODIES: Record<Piece, [number, number, number]> = { house: [3.9, 3.4, 5.5], tower: [6, 6, 46], hall: [6.5, 4.8, 5.5], lamp: [0.2, 0.2, 5], monument: [3, 3, 8], vehicle: [1, 2.2, 1.8], flyer: [1.4, 2, 1.4], rocket: [2.6, 2.6, 36] };
/** Metres in front of the builder at which a thing is set down. */
export const AHEAD: Record<BuildingKind, number> = { road: 2.5, house: 9, tower: 13, hall: 12, vehicle: 6, lamp: 3, monument: 8, city: 90 };

const TINTS: Record<GroundKind, [number, number, number]> = { rock: [1, 1, 1], graphite: [0.62, 0.64, 0.7], diamond: [0.78, 0.94, 1.12], phosphorus: [0.86, 1.1, 0.66], iron: [0.86, 0.7, 0.62], silica: [1.12, 0.96, 0.74], salt: [1.1, 0.96, 1.02] };
const WALLS: Record<Domain, number[]> = { organic: [0xe8dcc4, 0xd8b08c, 0xc8d0c4, 0xe0d0d8, 0xb8c4d0], silicon: [0xc8b8ff, 0xa8d8ff, 0xffc0e8, 0xc0ffe8], machine: [0xd0d4d8, 0xb0b8c0, 0xc8bca8, 0xa8b4b8] };
const PAINTS = [0xc83c2c, 0x2c64b0, 0xe8e4dc, 0x2c2e32, 0xe0a828, 0x3c8c60, 0x9ca4ac];

/** One material for everything built: windows light up at dusk. */
const night = { value: 0 };
function walls(style: Domain, ghost = false): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ vertexColors: true, flatShading: style === "silicon", roughness: { organic: 0.75, silicon: 0.14, machine: 0.45 }[style], metalness: style === "machine" ? 0.45 : 0.02, transparent: ghost, opacity: ghost ? 0.5 : 1, side: style === "organic" ? 0 : DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = night;
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 limb; varying vec3 vBody, vFace; varying float vKind, vOwn;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBody = position; vFace = normal; vKind = limb.w; vOwn = float(gl_InstanceID % 97);");
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uNight; varying vec3 vBody, vFace; varying float vKind, vOwn; float lit_ = 0.0;\nfloat hash_(vec3 p) { return fract(sin(dot(p, vec3(12.99, 78.23, 37.72))) * 43758.5); }")
      .replace("#include <color_fragment>", `#include <color_fragment>
        if (vKind > 4.5 && abs(vFace.y) < 0.5) {
          float along_ = abs(vFace.x) > 0.5 ? vBody.z : vBody.x;
          vec2 grid_ = vec2(along_ / 1.9 + 0.5, vBody.y / 3.4), cell_ = floor(grid_), in_ = fract(grid_);
          vec2 soft_ = max(fwidth(grid_), vec2(0.01));
          vec2 edge_ = smoothstep(vec2(0.14, 0.24), vec2(0.14, 0.24) + soft_, in_) * (1.0 - smoothstep(vec2(0.86, 0.84), vec2(0.86, 0.84) + soft_, in_));
          float pane_ = mix(edge_.x * edge_.y, 0.45, clamp(max(soft_.x, soft_.y) * 1.5, 0.0, 1.0));
          lit_ = pane_ * step(0.42, hash_(vec3(cell_, vOwn + floor(vFace.x * 2.0) + floor(vFace.z * 4.0))));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.08, 0.11), pane_);
        }`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(1.0, 0.72, 0.38) * lit_ * (0.03 + 0.9 * uNight);
        if (vKind > 3.5 && vKind < 4.5) totalEmissiveRadiance += vColor.rgb * (0.25 + 1.6 * uNight);
        ${style === "silicon" ? "totalEmissiveRadiance += vColor.rgb * (0.03 + 0.3 * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.5)) * (0.5 + 0.5 * uNight);" : ""}`);
  };
  material.customProgramCacheKey = () => `city ${style}`;
  return material;
}
/** Asphalt with a broken line, paths of light, or steel tracks. */
function paving(style: Domain): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ color: { organic: 0x34353a, silicon: 0x6c64a0, machine: 0x5c6066 }[style], roughness: { organic: 0.9, silicon: 0.2, machine: 0.45 }[style], metalness: style === "machine" ? 0.6 : 0, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = night;
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 lane; varying vec2 vLane;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvLane = lane;");
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uNight; varying vec2 vLane;\nfloat stripe_(float x, float at, float wide) { float w = fwidth(x) + 0.001; return (1.0 - smoothstep(wide, wide + w, abs(x - at))) * min(1.0, wide * 3.0 / w); }")
      .replace("#include <color_fragment>", `#include <color_fragment>\n${{
        organic: "float line_ = stripe_(vLane.x, 0.0, 0.08) * step(0.5, fract(vLane.y / 6.0)) + stripe_(abs(vLane.x), 3.2, 0.06); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85), line_ * 0.9);",
        silicon: "float line_ = stripe_(vLane.x, 0.0, 0.12) + stripe_(abs(vLane.x), 3.3, 0.1);",
        machine: "float line_ = stripe_(abs(abs(vLane.x) - 1.75), 0.72, 0.09); diffuseColor.rgb *= 0.75 + 0.4 * step(0.35, fract(vLane.y / 1.5)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8), line_);",
      }[style]}`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\n${style === "silicon" ? "totalEmissiveRadiance += vec3(0.4, 0.9, 1.0) * line_ * (0.25 + 1.2 * uNight);" : ""}`);
  };
  material.customProgramCacheKey = () => `road ${style}`;
  return material;
}
const kept = new Map<string, unknown>();
const once = <T>(key: string, make: () => T): T => {
  if (!kept.has(key)) kept.set(key, make());
  return kept.get(key) as T;
};
const shapeOf = (style: Domain, piece: Piece) => once(`${style}/${piece}`, () => SHAPES[style][piece]());
const wallsOf = (style: Domain) => once(`walls ${style}`, () => walls(style));

// ---------- Places ----------

const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
interface Car {
  street: number;
  s: number;
  way: 1 | -1;
  pace: number;
  speed: number;
  taken: boolean;
}
const [ONE, UPRIGHT] = [new Vector3(1, 1, 1), new Vector3(0, 1, 0)];

/** A city, or a handful of things a player has set down. */
class Quarter {
  readonly group = new Group();
  readonly solids: Solid[] = [];
  readonly centre: Vec;
  readonly radius: number;
  private readonly axes: [Vec, Vec, Vec];
  private readonly roads: { points: Vector3[]; closed: boolean }[] = [];
  private readonly cars: Car[] = [];
  private readonly traffic: InstancedMesh | null = null;
  private readonly flyers: InstancedMesh | null = null;
  private readonly rocket: Mesh | null = null;
  private readonly pad = new Vector3();
  readonly style: Domain;

  constructor(style: Domain, ground: GroundKind, model: PlanetModel, centre: Vec, layout: Plan, traffic: boolean, seed: number) {
    this.style = style;
    this.centre = centre;
    this.radius = layout.radius;
    const up = unit(centre);
    const back = unit(cross(up, Math.abs(up[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    this.axes = [cross(up, back), up, back];
    this.group.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(...(this.axes.map((a) => new Vector3(...a)) as [Vector3, Vector3, Vector3])));
    /** m above the middle. */
    const height = (x: number, z: number) => {
      const d = unit(this.out(x, 0, z));
      return dot(sub(scale(d, model.look.radius + model.ground(d)), centre), up) * 1000;
    };
    const rng: RandomState = { rngState: seed | 0 };
    const tint = TINTS[ground];

    const [position, lane, index]: [number[], number[], number[]] = [[], [], []];
    for (const { points, closed } of layout.streets) {
      let way = 0;
      points.forEach(([x, z], i) => {
        const [a, b] = [points[i - 1] ?? (closed ? points.at(-2)! : points[i]!), points[i + 1] ?? (closed ? points[1]! : points[i]!)];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const [nx, nz] = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
        if (i) way += Math.hypot(x - points[i - 1]![0], z - points[i - 1]![1]);
        for (const side of [-1, -0.5, 0, 0.5, 1]) {
          const [u, v] = [x + (nx * side * WIDE) / 2, z + (nz * side * WIDE) / 2];
          position.push(u, height(u, v) + 0.14, v);
          lane.push((side * WIDE) / 2, way);
          const n = position.length / 3 - 1;
          if (i && side < 1) index.push(n - 5, n, n - 4, n - 4, n, n + 1);
        }
      });
      this.roads.push({ closed, points: points.map(([x, z]) => new Vector3(x, height(x, z) + 0.14, z)) });
    }
    if (index.length) {
      const g = new BufferGeometry();
      g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
      g.setAttribute("lane", new BufferAttribute(new Float32Array(lane), 2));
      g.setIndex(index);
      g.computeVertexNormals();
      const road = new Mesh(g, once(`paving ${style}`, () => paving(style)));
      road.receiveShadow = true;
      this.group.add(road);
    }

    const colour = new Color();
    for (const [piece, lots] of Map.groupBy(layout.lots, (l) => l.piece)) {
      if (piece === "rocket") {
        const { x, z } = lots[0]!;
        this.rocket = new Mesh(shapeOf(style, piece), wallsOf(style));
        this.rocket.castShadow = true;
        this.pad.set(x, height(x, z), z);
        this.group.add(this.rocket);
      } else {
        const mesh = this.crowd(piece, lots.length);
        lots.forEach(({ x, z, turn, size }, i) => {
          const y = Math.min(...[[0, 0], [2, 2], [-2, -2], [2, -2], [-2, 2]].map(([u, v]) => height(x + u!, z + v!)));
          mesh.setMatrixAt(i, new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(UPRIGHT, turn), new Vector3(size, size, size)));
          const paints = piece === "vehicle" ? PAINTS : piece === "house" || piece === "tower" || piece === "hall" ? WALLS[style] : [0xffffff];
          colour.set(paints[Math.floor(random(rng) * paints.length)]!);
          mesh.setColorAt(i, colour.setRGB(colour.r * tint[0], colour.g * tint[1], colour.b * tint[2]));
        });
      }
      for (const { x, z, turn, size } of lots) {
        const [w, d, high] = BODIES[piece].map((k) => k * size) as [number, number, number];
        const y = height(x, z);
        const [s, c] = [Math.sin(turn) * d, Math.cos(turn) * d];
        this.solids.push({ id: `${piece} ${this.solids.length}`, a: this.out(x - s, y, z - c), b: this.out(x + s, y, z + c), r: w, low: -3, high, boxed: piece !== "lamp" && piece !== "monument", massive: high > 4 });
      }
    }
    if (!traffic) return;
    for (const [street, road] of this.roads.entries()) {
      const pace = 6 + 5 * random(rng);
      const n = Math.min(6, Math.floor((road.points.length * STEP) / 44));
      for (let i = 0; i < n; i++) this.cars.push({ street, s: ((i + random(rng) * 0.4) / n) * road.points.length * STEP, way: i % 2 ? 1 : -1, pace, speed: pace, taken: false });
    }
    if (this.cars.length) {
      this.traffic = this.crowd("vehicle", this.cars.length);
      this.cars.forEach((_, i) => this.traffic!.setColorAt(i, colour.set(PAINTS[Math.floor(random(rng) * PAINTS.length)]!)));
    }
    if (layout.lots.some((l) => l.piece === "tower") && layout.radius >= RADII[5]!) {
      this.flyers = this.crowd("flyer", 16);
      for (let i = 0; i < 16; i++) this.flyers.setColorAt(i, colour.set(PAINTS[i % PAINTS.length]!));
    }
  }

  private crowd(piece: Piece, n: number): InstancedMesh {
    const mesh = new InstancedMesh(shapeOf(this.style, piece), wallsOf(this.style), n);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }
  /** From this frame to km from the planet's centre, and back. */
  out(x: number, y: number, z: number): Vec {
    return add(this.centre, scale(add(add(scale(this.axes[0], x), scale(this.axes[1], y)), scale(this.axes[2], z)), 1e-3));
  }
  in(at: Vec): Vector3 {
    const d = scale(sub(at, this.centre), 1000);
    return new Vector3(dot(d, this.axes[0]), dot(d, this.axes[1]), dot(d, this.axes[2]));
  }

  /** @returns the vehicles, as things one can bump into */
  update(eye: Vec, walker: Vec | null, dt: number, seconds: number): Solid[] {
    this.group.position.fromArray(scale(sub(this.centre, eye), 1000));
    const moving: Solid[] = [];
    const you = walker && this.in(walker);
    const [m, q] = [new Matrix4(), new Quaternion()];
    this.cars.forEach((car, i) => {
      const { points, closed } = this.roads[car.street]!;
      const long = (points.length - 1) * STEP;
      const spot = (s: number) => {
        const k = Math.min(long - 1e-3, Math.max(0, s)) / STEP;
        return points[Math.floor(k)]!.clone().lerp(points[Math.floor(k) + 1]!, k % 1);
      };
      const here = spot(car.s);
      const ahead = spot(car.s + 0.5).sub(spot(car.s - 0.5)).multiplyScalar(car.way).normalize();
      const side = new Vector3().crossVectors(ahead, UPRIGHT).normalize();
      // Change sides gently where the street ends.
      here.addScaledVector(side, 1.8 * (closed ? 1 : Math.min(1, Math.min(car.s, long - car.s) / 6)));
      // Brake for people and for the one in front. ponytail: nobody gives way at crossings.
      const blocked = (p: Vector3) => {
        const d = p.clone().sub(here);
        const front = d.dot(ahead);
        return front > 0 && front < 9 && Math.abs(d.dot(side)) < 2.2 && Math.abs(d.y) < 3;
      };
      const queue = this.cars.some((o) => o !== car && !o.taken && o.street === car.street && o.way === car.way && (o.s - car.s) * car.way > 0 && (o.s - car.s) * car.way < 8);
      car.speed += ((you && blocked(you)) || queue ? -14 : 4) * dt;
      car.speed = Math.min(car.pace, Math.max(0, car.speed));
      car.s += car.way * car.speed * dt;
      if (closed) car.s = (car.s + long) % long;
      else if (car.s <= 0 || car.s >= long) [car.way, car.s] = [car.s <= 0 ? 1 : -1, Math.min(long, Math.max(0, car.s))];
      const stand = new Vector3().crossVectors(side, ahead);
      q.setFromRotationMatrix(m.makeBasis(side, stand, ahead.clone().negate()));
      this.traffic!.setMatrixAt(i, m.compose(here, q, car.taken ? new Vector3(0, 0, 0) : ONE));
      if (car.taken) return;
      const [a, b] = [here.clone().addScaledVector(ahead, 1.4), here.clone().addScaledVector(ahead, -1.4)];
      moving.push({ id: `car ${i}`, a: this.out(a.x, a.y, a.z), b: this.out(b.x, b.y, b.z), r: 1.05, low: -1, high: 1.6 });
    });
    if (this.traffic) this.traffic.instanceMatrix.needsUpdate = true;
    if (this.flyers) {
      for (let i = 0; i < 16; i++) {
        const [r, high] = [this.radius * (0.35 + 0.05 * i), 26 + 4.5 * (i % 7)];
        const way = i % 2 ? 1 : -1;
        const a = ((seconds * (14 + (i % 5) * 3)) / r + i) * way;
        m.compose(new Vector3(r * Math.cos(a), high + 2 * Math.sin(seconds * 0.4 + i), r * Math.sin(a)), q.setFromAxisAngle(UPRIGHT, -a - (way > 0 ? Math.PI : 0)), ONE);
        this.flyers.setMatrixAt(i, m);
      }
      this.flyers.instanceMatrix.needsUpdate = true;
    }
    if (this.rocket) {
      // One leaves every two minutes, and the next is ready 40 s later.
      const t = seconds % 120;
      const flying = t > 60 ? t - 60 : 0;
      this.rocket.visible = flying < 22 || t < 60;
      this.rocket.position.copy(this.pad).y += 2.6 * flying ** 2.2 - (flying ? 0 : 1);
      if (t < 20 && seconds > 120) this.rocket.visible = false;
    }
    return moving;
  }

  /** A vehicle within reach, and a way to take it. */
  carAt(at: Vec, reach: number): Car | undefined {
    if (!this.traffic) return undefined;
    const p = this.in(at);
    const m = new Matrix4();
    const place = new Vector3();
    return this.cars.find((c, i) => {
      this.traffic!.getMatrixAt(i, m);
      return !c.taken && place.setFromMatrixPosition(m).distanceTo(p) < reach;
    });
  }
  nearRoad(at: Vec, reach: number): boolean {
    const p = this.in(at);
    return this.roads.some((r) => r.points.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < reach));
  }
  dispose(): void {
    for (const thing of this.group.children) if (thing instanceof InstancedMesh) thing.dispose();
      else if (thing instanceof Mesh && thing !== this.rocket) thing.geometry.dispose();
  }
}

/** Flat, dry ground for a first city: the best of many places in the regions where its builders live. */
export function siteFor(model: PlanetModel, view: PlanetView, people: string): Vec | null {
  const where = view.species.find((s) => s.id === people)?.where ?? {};
  let [best, score] = [null as Vec | null, Infinity];
  for (let i = 0; i < 700; i++) {
    const y = 1 - (2 * i + 1) / 700;
    const r = Math.sqrt(1 - y * y);
    const d: Vec = [r * Math.cos(i * 2.4), y, r * Math.sin(i * 2.4)];
    if (!where[regionAt(d)] || model.isSea(d)) continue;
    const side = unit(cross(d, [0, 1, 0]));
    const ahead = cross(d, side);
    const around = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.5, 0.5], [-0.5, -0.5]].map(([u, v]) => unit(add(d, scale(add(scale(side, u!), scale(ahead, v!)), 0.13 / model.look.radius))));
    if (around.some((p) => model.isSea(p))) continue;
    const heights = [d, ...around].map((p) => model.ground(p));
    const s = (Math.max(...heights) - Math.min(...heights)) * 1000 - 6 * Math.log10(where[regionAt(d)]!);
    if (s < score) [best, score] = [d, s];
  }
  return best;
}
/** Whose way of building is copied here: of those who know most, else of whoever suits the ground. */
export const styleOf = (view: PlanetView): Domain =>
  view.species.find((s) => s.id === view.people)?.domain ?? view.species[0]?.domain ?? ({ diamond: "silicon", silica: "silicon", salt: "silicon", iron: "machine" } as Partial<Record<GroundKind, Domain>>)[view.ground] ?? "organic";

/** km within which cities are drawn, and own buildings. */
const [FAR, NEAR] = [5, 0.7];

export class Cities {
  readonly group = new Group();
  readonly solids: Solid[] = [];
  private readonly quarters = new Map<string, Quarter>();
  private anchor: Vec | null = null;
  private readonly ghost = new Mesh<BufferGeometry, MeshStandardMaterial>();
  private readonly mine = new Mesh<BufferGeometry, MeshStandardMaterial>();
  private readonly plank = new Mesh(box(WIDE, 0.2, WIDE, 0, 0.1, 0, 0xffffff), new MeshStandardMaterial({ color: 0xffb04a, transparent: true, opacity: 0.6 }));

  constructor() {
    this.group.add(this.ghost, this.mine, this.plank);
    this.ghost.visible = this.mine.visible = this.plank.visible = false;
    this.mine.castShadow = true;
  }

  /** @param focus the player  @param hidden a building that is just being driven */
  update(eye: Vec, focus: Vec, model: PlanetModel, view: PlanetView, sunward: Vec, dt: number, seconds: number, onFoot: boolean): void {
    const style = styleOf(view);
    const look = `${style} ${view.ground} ${view.name} ${model.look.sea.toFixed(3)}`;
    const wanted = new Map<string, () => Quarter>();
    const at = (d: Vec) => scale(d, model.look.radius + model.ground(d));
    for (const b of view.buildings) {
      if (b.kind !== "city" || length(sub(at(b.at), focus)) > FAR) continue;
      // Where nobody has a mind yet, a city is all the player's work.
      const age = Math.max(view.people ? 1 : 4, view.age);
      const seed = terrainSeed(b.at.join());
      wanted.set(`${b.at.join()} ${age} ${look}`, () => new Quarter(style, view.ground, model, at(b.at), plan(style, age, seed), true, seed));
    }
    const own = view.buildings.filter((b) => b.kind !== "city" && length(sub(scale(b.at, length(focus)), focus)) < NEAR);
    if (own.length) {
      if (!this.anchor || length(sub(this.anchor, focus)) > NEAR / 2) this.anchor = at(unit(focus));
      const anchor = this.anchor;
      wanted.set(`own ${anchor.join()} ${JSON.stringify(own)} ${look}`, () => new Quarter(style, view.ground, model, anchor, this.layOut(anchor, own), false, 7));
    } else this.anchor = null;
    for (const [key, quarter] of this.quarters)
      if (!wanted.has(key)) {
        this.group.remove(quarter.group);
        quarter.dispose();
        this.quarters.delete(key);
      }
    for (const [key, make] of wanted)
      if (!this.quarters.has(key)) {
        const quarter = make();
        this.quarters.set(key, quarter);
        this.group.add(quarter.group);
      }
    night.value = 1 - Math.min(1, Math.max(0, (dot(unit(focus), sunward) + 0.08) / 0.25));
    this.solids.length = 0;
    for (const q of this.quarters.values()) {
      const cars = q.update(eye, onFoot ? focus : null, dt, seconds);
      if (length(sub(q.centre, focus)) * 1000 > q.radius + 900) continue;
      for (const s of [...q.solids, ...cars]) if (length(sub(s.a, focus)) < 0.09) this.solids.push(s);
    }
  }

  /** The player's things, in the frame that a quarter around this place will have. */
  private layOut(centre: Vec, own: Building[]): Plan {
    const up = unit(centre);
    const back = unit(cross(up, Math.abs(up[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    const right = cross(up, back);
    const flat = (d: Vec): Spot => {
      const v = scale(sub(scale(d, length(centre)), centre), 1000);
      return [dot(v, right), dot(v, back)];
    };
    return {
      radius: 0,
      streets: own.filter((b) => b.kind === "road" && b.to).map((b) => ({ points: walk([flat(b.at), flat(b.to!)]), closed: false })),
      lots: own.filter((b) => b.kind !== "road").map((b) => {
        const [x, z] = flat(b.at);
        const f = b.face ?? right;
        return { piece: b.kind as Piece, x, z, turn: Math.atan2(-dot(f, right), -dot(f, back)), size: 1 };
      }),
    };
  }

  /** What stands at a place: a city, whose people live there, or a plot of its own. */
  covers(at: Vec): "city" | "plot" | undefined {
    for (const q of this.quarters.values()) {
      if (q.radius) {
        if (length(sub(q.centre, at)) * 1000 < q.radius + 6) return "city";
      } else if (q.nearRoad(at, 6) || q.solids.some((s) => length(sub(scale(add(s.a, s.b), 0.5), at)) * 1000 < s.r + 4)) return "plot";
    }
    return undefined;
  }
  /** Take a passing car. True if there was one. */
  take(at: Vec, reach = 4.5): boolean {
    for (const q of this.quarters.values()) {
      const car = q.carAt(at, reach);
      if (car) return (car.taken = true);
    }
    return false;
  }
  within(at: Vec, reach: number): boolean {
    return [...this.quarters.values()].some((q) => q.carAt(at, reach));
  }

  /** Show what is about to be built, or the vehicle being driven. Places in m from the eye. */
  show(what: "ghost" | "mine", kind: BuildingKind | null, style: Domain, at: Vec = [0, 0, 0], face: Vec = [0, 0, -1], up: Vec = [0, 1, 0]): void {
    const flat = kind === "road" || kind === "city";
    const mesh = what === "mine" ? this.mine : this.ghost;
    if (what === "ghost") this.plank.visible = flat;
    mesh.visible = kind !== null && !flat;
    if (kind === null) return;
    const target = flat ? this.plank : mesh;
    if (!flat) {
      mesh.geometry = shapeOf(style, kind as Piece);
      mesh.material = what === "mine" ? wallsOf(style) : once(`ghost ${style}`, () => walls(style, true));
    }
    const back = scale(unit(sub(face, scale(up, dot(face, up)))), -1);
    target.position.fromArray(at);
    target.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(...cross(up, back)), new Vector3(...up), new Vector3(...back)));
  }
  get count() {
    return this.quarters.size;
  }
}
