/**
 * What lives around you, in view. Which kinds stand here, how many, how large and how fast follows from the
 * simulation; what they look like is invented. Life in the engine is millimetres small, so it is drawn about
 * a thousand times larger, or nobody would ever see it.
 */
import {
  BoxGeometry, CircleGeometry, Color, ConeGeometry, CylinderGeometry, DynamicDrawUsage, Group, HemisphereLight, InstancedBufferAttribute, InstancedMesh, Matrix4,
  MeshStandardMaterial, OctahedronGeometry, Quaternion, ShaderMaterial, SphereGeometry, Sprite, SpriteMaterial, CanvasTexture, SRGBColorSpace, TorusGeometry, Vector3, type BufferGeometry,
} from "three";
import { random, type RandomState } from "../src/rng.ts";
import type { Domain, Role } from "../src/index.ts";
import { add, dot, length, scale, sub, unit, type Vec } from "./coordinates.ts";
import type { PlanetModel } from "./planet.ts";
import { both, join, part, relief, tube, type Paint, type Ring, type Swing, making } from "./shapes.ts";
import { LIES, Minds, youngOf, type Animal, type Mind } from "./minds.ts";
import { NOISE } from "./shaders.ts";
import type { PlanetView, SpeciesView } from "./simulation.ts";
import type { GroundKind } from "../src/index.ts";
import { clearOf, type Solid } from "./solid.ts";
import { terrainSeed, tileAt, tilePoint, tileSize, type Tile } from "./terrain.ts";

// ---------- Bodies. About 1 high, feet at y = 0, facing -z. White takes the colour of the species. ----------

export const ball = (r: number, x: number, y: number, z: number, paint: Paint, sx = 1, sy = 1, sz = 1, swing?: Swing) =>
  part(new SphereGeometry(r, ...(making.coarse ? ([5, 4] as const) : ([14, 10] as const))).scale(sx, sy, sz).translate(x, y, z), paint, swing);
const eye = (x: number, y: number, z: number, r = 0.022) => [ball(r, x, y, z, 0x050505), ball(r * 0.35, x * 1.12, y + r * 0.55, z - r * 0.6, 0xffffff)];
export const gem = (r: number, tall: number, x: number, y: number, z: number, paint: Paint, rx = 0, rz = 0, swing?: Swing) =>
  part(new CylinderGeometry(r * 0.72, r, tall * 0.72, 6, 1).translate(0, tall * 0.36, 0).toNonIndexed().rotateX(rx).rotateZ(rz).translate(x, y, z), paint, swing);
export const point = (r: number, tall: number, x: number, y: number, z: number, paint: Paint, rx = 0, rz = 0, swing?: Swing) => [
  gem(r, tall, x, y, z, paint, rx, rz, swing),
  part(new ConeGeometry(r * 0.72, tall * 0.28, 6).translate(0, tall * 0.86, 0).rotateX(rx).rotateZ(rz).translate(x, y, z), paint, swing),
];
export const box = (w: number, h: number, d: number, x: number, y: number, z: number, paint: Paint, rx = 0, swing?: Swing) =>
  part(new BoxGeometry(w, h, d).rotateX(rx).translate(x, y, z), paint, swing);
export const rod = (r: number, tall: number, x: number, y: number, z: number, paint: Paint, rx = 0, rz = 0, swing?: Swing) =>
  part(new CylinderGeometry(r, r, tall, 10).rotateX(rx).rotateZ(rz).translate(x, y, z), paint, swing);

/** Pale belly, darker back, blending: like most real animals. */
const hide = (belly: number, back: number): Paint => {
  const [pale, plain, dark, c] = [new Color(0xf4ead8), new Color(0xe2e2e2), new Color(0x8a8a8a), new Color()];
  return (_x, y) => {
    const t = Math.min(1, Math.max(0, (y - belly + 0.06) / (back - belly + 0.06)));
    return (t < 0.4 ? c.lerpColors(pale, plain, t / 0.4) : c.lerpColors(plain, dark, (t - 0.4) / 0.6)).getHex();
  };
};
/** A leg with a knee: thigh, shin and foot. */
const leg = (x: number, z: number, hip: number, thick: number, phase: number, bend: number, angle = 0.42, claws = 0) => [
  tube([[x * 0.6, hip + 0.08, z, thick * 1.7, thick * 2.4], [x * 0.95, hip * 0.86, z - bend * 0.2, thick * 1.8, thick * 2.3], [x, hip * 0.62, z - bend * 0.1, thick * 1.15, thick * 1.35], [x, hip * 0.47, z + bend, thick * 0.92, thick * 1],
    [x, hip * 0.38, z + bend * 1.05, thick * 0.68], [x, hip * 0.16, z + bend * 0.3, thick * 0.58], [x, hip * 0.09, z, thick * 0.78], [x, 0.035, z - thick * 0.5, thick * 0.9, thick * 1.15], [x, 0, z - thick * 1.1, thick * 0.5, thick * 0.3]],
  (_x, y) => (y < 0.045 ? 0x2e2620 : 0xdadada), [hip, z, angle, phase], 14, 5),
  ...Array.from({ length: claws }, (_, i) => part(new ConeGeometry(thick * 0.24, thick * 1.5, 7).rotateX(-1.75).translate(x + (i - (claws - 1) / 2) * thick * 0.62, 0.022, z - thick * 1.75), 0x1c1814, [hip, z, angle, phase])),
];
/** An eye in its socket: lid, ball, and a glint. */
const look = (x: number, y: number, z: number, r: number) => [ball(r * 1.35, x * 0.94, y + r * 0.12, z + r * 0.25, 0x6a5c50), ...eye(x, y, z, r)];

const FORMS: Record<Domain, Record<Exclude<Role, "omnivore">, () => BufferGeometry>> = {
  organic: {
    // A palm-like tree: bent trunk, arching fronds, glowing fruit.
    producer: () => join([
      tube([[0, -0.05, 0, 0.07], [0.02, 0.12, 0, 0.045], [0.05, 0.4, 0.02, 0.034], [0.02, 0.66, 0.01, 0.028], [0, 0.74, 0, 0.03]], (_x, y) => (Math.floor(y * 40) % 2 ? 0x6b4d36 : 0x7d5d43), [0, 0, 0.02, 0], 9, 4),
      ...Array.from({ length: 11 }, (_, i) => {
        const [a, reach, up] = [i * 2.4, 0.34 + 0.08 * (i % 3), 0.1 + 0.07 * (i % 4)];
        const [c, s] = [Math.cos(a), Math.sin(a)];
        return tube([[0, 0.73, 0, 0.012, 0.01], [c * reach * 0.35, 0.76 + up, s * reach * 0.35, 0.055, 0.008], [c * reach * 0.75, 0.74 + up * 0.7, s * reach * 0.75, 0.06, 0.007], [c * reach * 1.15, 0.58 + up * 0.2, s * reach * 1.15, 0.004]],
          (x, _y, z) => (Math.hypot(x, z) > 0.3 ? 0xffffff : 0xc4c4c4), [0.7, 0, 0.05, i / 11], 6, 4);
      }),
      ...[0, 1, 2].map((i) => ball(0.035, 0.06 * Math.cos(i * 2.1), 0.69, 0.06 * Math.sin(i * 2.1), 0xffb25e)),
    ]),
    // Long-necked, heavy-bodied browser.
    grazer: () => join([
      tube([[0, 0.62, 0.6, 0.005], [0, 0.6, 0.54, 0.06, 0.07], [0, 0.61, 0.42, 0.125, 0.14], [0, 0.6, 0.26, 0.15, 0.165], [0, 0.575, 0.08, 0.165, 0.18], [0, 0.58, -0.1, 0.155, 0.185], [0, 0.63, -0.25, 0.12, 0.16], [0, 0.71, -0.35, 0.082, 0.115],
        [0, 0.83, -0.43, 0.058, 0.08], [0, 0.94, -0.48, 0.052, 0.062]], hide(0.47, 0.74), [0.6, 0, 0.015, 0], 26, 6),
      // Head: skull, muzzle, jaw, nostrils.
      tube([[0, 0.92, -0.455, 0.05, 0.06], [0, 0.985, -0.5, 0.06, 0.062], [0, 0.995, -0.565, 0.062, 0.056], [0, 0.965, -0.65, 0.042, 0.042], [0, 0.94, -0.73, 0.036, 0.034], [0, 0.93, -0.765, 0.012]], (_x, y, z) => (z < -0.71 ? 0x4a3f38 : y > 1 ? 0xb4b4b4 : 0xe8e4dc), [0.9, -0.46, 0.05, 0.1], 20, 6),
      tube([[0, 0.945, -0.53, 0.036, 0.02], [0, 0.925, -0.64, 0.028, 0.018], [0, 0.913, -0.735, 0.016, 0.01]], 0xd8ccba, [0.9, -0.46, 0.09, 0.3], 12, 4),
      ...Array.from({ length: 12 }, (_, i) => tube([[0, 0.99 - i * 0.026, -0.455 + i * 0.014, 0.008, 0.02], [0, 1.03 - i * 0.026, -0.43 + i * 0.016, 0.006, 0.014], [0, 1.045 - i * 0.027, -0.4 + i * 0.018, 0.001]], 0x4a3a2c, [0.6, 0, 0.03, i / 14], 6, 2)),
      ...both((s) => [...leg(s * 0.115, 0.36, 0.56, 0.036, s > 0 ? 0 : 0.5, 0.055), ...leg(s * 0.105, -0.2, 0.55, 0.033, s > 0 ? 0.25 : 0.75, -0.03), ...look(s * 0.056, 1.005, -0.575, 0.0165), ball(0.007, s * 0.018, 0.95, -0.757, 0x0c0806, 1, 1, 1),
        tube([[s * 0.045, 1.025, -0.505, 0.012], [s * 0.1, 1.07, -0.49, 0.03, 0.008], [s * 0.16, 1.085, -0.475, 0.022, 0.006], [s * 0.2, 1.08, -0.465, 0.002]], (x, y) => (Math.abs(x) > 0.08 && y < 1.08 ? 0xe0ac98 : 0xcfcfcf), [1.02, -0.5, 0.12, s > 0 ? 0.1 : 0.6], 12, 4),
        tube([[s * 0.026, 1.035, -0.525, 0.013], [s * 0.05, 1.12, -0.5, 0.011], [s * 0.06, 1.2, -0.52, 0.008], [s * 0.045, 1.27, -0.56, 0.002]], (_x, y) => (Math.floor(y * 70) % 2 ? 0xd8c8a4 : 0xb8a684), undefined, 10, 5)]),
      tube([[0, 0.64, 0.57, 0.02], [0, 0.55, 0.65, 0.014], [0, 0.42, 0.68, 0.012], [0, 0.36, 0.69, 0.026], [0, 0.26, 0.69, 0.003]], (_x, y) => (y < 0.4 ? 0x3c2f24 : 0xc4c4c4), [0.62, 0.55, 0.25, 0.25], 9, 4),
    ]),
    // Low, long and fast, with a heavy jaw and a ridge of spines.
    predator: () => join([
      tube([[0, 0.45, 1.2, 0.003], [0, 0.47, 0.95, 0.025], [0, 0.53, 0.68, 0.055], [0, 0.58, 0.45, 0.095, 0.11], [0, 0.59, 0.25, 0.105, 0.125], [0, 0.6, 0.05, 0.11, 0.14], [0, 0.6, -0.15, 0.135, 0.185], [0, 0.64, -0.33, 0.125, 0.165], [0, 0.71, -0.48, 0.09, 0.115], [0, 0.755, -0.57, 0.085, 0.09]], hide(0.5, 0.74), [0.6, 0, 0.03, 0], 26, 6),
      tube([[0, 0.745, -0.54, 0.085, 0.085], [0, 0.785, -0.63, 0.092, 0.078], [0, 0.78, -0.71, 0.08, 0.06], [0, 0.755, -0.82, 0.056, 0.045], [0, 0.74, -0.93, 0.045, 0.036], [0, 0.735, -0.965, 0.012]], (_x, y, z) => (z < -0.93 ? 0x201814 : y > 0.79 ? 0x9a9a9a : 0xe0dcd4), [0.72, -0.5, 0.03, 0.2], 22, 6),
      tube([[0, 0.7, -0.57, 0.066, 0.036], [0, 0.682, -0.72, 0.056, 0.026], [0, 0.682, -0.86, 0.038, 0.018], [0, 0.69, -0.92, 0.01]], 0xc8b49e, [0.71, -0.55, 0.12, 0.3], 14, 5), tube([[0, 0.71, -0.62, 0.04, 0.012], [0, 0.703, -0.8, 0.03, 0.01], [0, 0.708, -0.9, 0.008]], 0x9c3a34, [0.71, -0.55, 0.12, 0.3], 10, 3),
      ...Array.from({ length: 16 }, (_, i) => part(new ConeGeometry(0.014, 0.1 - Math.abs(i - 5) * 0.006, 6).rotateX(0.7).translate(0, [0.84, 0.83, 0.81, 0.79, 0.775, 0.765, 0.755, 0.75, 0.745, 0.74, 0.735, 0.725, 0.715, 0.7, 0.68, 0.65][i]!, -0.5 + i * 0.066), 0x4a231c)),
      ...both((s) => [...leg(s * 0.115, 0.4, 0.54, 0.035, s > 0 ? 0 : 0.5, 0.1, 0.6, 3), ...leg(s * 0.125, -0.28, 0.55, 0.036, s > 0 ? 0.55 : 0.05, -0.05, 0.6, 3), ...look(s * 0.076, 0.812, -0.695, 0.0165),
        ...Array.from({ length: 7 }, (_, i) => part(new ConeGeometry(0.0055 + (i === 1 ? 0.004 : 0), i === 1 ? 0.055 : 0.026, 6).rotateX(Math.PI).translate(s * (0.054 - i * 0.004), i === 1 ? 0.7 : 0.715, -0.9 + i * 0.034), 0xf6ecd4)),
        tube([[s * 0.06, 0.835, -0.6, 0.02], [s * 0.095, 0.895, -0.575, 0.022, 0.009], [s * 0.115, 0.95, -0.54, 0.002]], 0xbbbbbb, [0.83, -0.6, 0.1, s > 0 ? 0 : 0.5], 10, 4)]),
    ]),
    // A beetle with a split, shining shell.
    decomposer: () => join([
      ...both((s) => [ball(0.4, s * 0.02, 0.4, 0.12, (x) => (Math.abs(x) < 0.03 ? 0x111111 : 0xffffff), 0.85, 0.75, 1.25),
        ...[-0.25, 0.1, 0.42].map((z, i) => tube([[s * 0.2, 0.34, z, 0.04], [s * 0.48, 0.5, z * 1.25, 0.032], [s * 0.66, 0.18, z * 1.5, 0.022], [s * 0.76, 0, z * 1.7, 0.01]], 0x2c2420, [0.34, z, 0.35, (i % 2 ? 0.5 : 0) + (s > 0 ? 0.5 : 0)], 7, 3)),
        tube([[s * 0.08, 0.46, -0.6, 0.015], [s * 0.2, 0.68, -0.78, 0.011], [s * 0.32, 0.66, -0.98, 0.014]], 0x3a302a, [0.46, -0.6, 0.12, s > 0 ? 0 : 0.4], 6, 3), ...eye(s * 0.13, 0.42, -0.62, 0.045)]),
      ball(0.2, 0, 0.34, -0.48, 0x7a7a7a, 1, 0.8, 1), ball(0.36, 0, 0.27, 0.1, 0x2c2420, 0.85, 0.5, 1.2),
    ]),
  },
  silicon: {
    producer: () => join([
      ...point(0.12, 1, 0, -0.04, 0, 0xffffff), ...point(0.09, 0.72, 0.08, -0.03, 0.04, 0xe4e4e4, 0.1, -0.42), ...point(0.085, 0.64, -0.08, -0.03, 0.06, 0xf4f4f4, 0.25, 0.48),
      ...point(0.075, 0.55, 0, -0.03, -0.09, 0xd8d8d8, -0.55, 0.1), ...point(0.06, 0.42, 0.12, -0.02, -0.08, 0xffffff, -0.5, -0.65), ...point(0.055, 0.36, -0.12, -0.02, -0.06, 0xeaeaea, -0.35, 0.8),
      ...point(0.05, 0.3, 0.02, -0.02, 0.14, 0xffffff, 0.85, 0.1), part(new OctahedronGeometry(0.26, 1).scale(1.1, 0.28, 1.1), 0x6a6470),
    ]),
    // A slow walker of slabs, with a garden of crystals on its back.
    grazer: () => join([
      part(new OctahedronGeometry(0.4, 1).scale(0.85, 0.55, 1.25).translate(0, 0.5, 0.05), (_x, y) => (y > 0.5 ? 0xffffff : 0x7c7684)),
      part(new OctahedronGeometry(0.15, 1).scale(0.9, 0.8, 1.4).translate(0, 0.5, -0.58), 0xcfcfcf), ...both((s) => [ball(0.03, s * 0.09, 0.55, -0.7, 0x7ff5ff),
        ...[-0.28, 0.32].map((z, i) => gem(0.085, 0.68, s * 0.27, 0, z, 0x8a8494, 0, s * 0.14, [0.5, z, 0.3, (i ? 0.5 : 0) + (s > 0 ? 0.5 : 0)])),
        ...point(0.06, 0.34, s * 0.16, 0.62, 0.12, 0xffffff, 0.15, -s * 0.45), ...point(0.045, 0.26, s * 0.12, 0.62, -0.18, 0xffffff, -0.2, -s * 0.4)]),
      ...point(0.075, 0.48, 0, 0.64, 0.02, 0xffffff), ...point(0.06, 0.36, 0, 0.6, 0.3, 0xffffff, 0.45), ...point(0.045, 0.28, 0, 0.62, -0.26, 0xffffff, -0.4),
    ]),
    // Blades on six thin legs.
    predator: () => join([
      part(new OctahedronGeometry(0.2, 0).scale(0.8, 0.7, 2.3).translate(0, 0.62, 0.05), 0xffffff), part(new OctahedronGeometry(0.13, 0).scale(1, 0.8, 1.5).translate(0, 0.72, -0.48), 0xe6e6e6),
      ...both((s) => [ball(0.025, s * 0.07, 0.77, -0.56, 0xff5a3c),
        ...[-0.22, 0.06, 0.34].flatMap((z, i) => {
          const swing: Swing = [0.62, z, 0.45, (i % 2 ? 0.5 : 0) + (s > 0 ? 0.5 : 0)];
          return [tube([[s * 0.1, 0.62, z, 0.03], [s * 0.36, 0.86, z * 1.2, 0.028], [s * 0.5, 0.4, z * 1.5, 0.018], [s * 0.56, 0, z * 1.7, 0.004]], 0xb4b0c0, swing, 5, 2)];
        }),
        tube([[s * 0.1, 0.66, -0.4, 0.03], [s * 0.3, 0.92, -0.6, 0.04, 0.02], [s * 0.2, 0.74, -0.92, 0.035, 0.012], [s * 0.05, 0.5, -1.02, 0.002]], 0xffffff, [0.66, -0.4, 0.16, s > 0 ? 0.2 : 0.7], 5, 2)]),
      ...[0, 1, 2, 3].map((i) => part(new OctahedronGeometry(0.075 - i * 0.012, 0).scale(0.6, 2.1, 0.9).translate(0, 0.8 - i * 0.03, -0.12 + i * 0.17), 0xffffff)),
    ]),
    decomposer: () => join([
      part(new OctahedronGeometry(0.4, 1).scale(1, 0.8, 1.1).translate(0, 0.42, 0), (x, y) => ((Math.round(x * 9) + Math.round(y * 9)) % 2 ? 0xffffff : 0x8a8494)),
      ...both((s) => [-0.25, 0.05, 0.33].map((z, i) => gem(0.045, 0.42, s * 0.34, 0, z, 0x6a6470, 0, -s * 0.35, [0.4, z, 0.35, (i % 2 ? 0.5 : 0) + (s > 0 ? 0.5 : 0)]))),
      ...both((s) => [ball(0.035, s * 0.13, 0.46, -0.4, 0x9dffb0)]),
    ]),
  },
  machine: {
    // A tree of solar panels.
    producer: () => join([
      rod(0.16, 0.06, 0, 0.03, 0, 0x4c5157), rod(0.028, 0.8, 0, 0.42, 0, 0xb4b9bf), ball(0.045, 0, 0.84, 0, 0xffffff),
      ...[0, 1, 2, 3].flatMap((i) => {
        const [a, y, r] = [(i * Math.PI) / 2, 0.62 + 0.09 * (i % 2), 0.3];
        const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
        return [tube([[0, y - 0.1, 0, 0.014], [x * 0.5, y - 0.02, z * 0.5, 0.012], [x, y, z, 0.012]], 0x8d9399, undefined, 6, 2), box(0.36, 0.015, 0.36, x, y + 0.03, z, 0xffffff, 0.35), box(0.33, 0.018, 0.33, x, y + 0.034, z, 0x14306e, 0.35),
          ...[-0.08, 0.08].map((o) => box(0.33, 0.021, 0.008, x, y + 0.035 - o * 0.36, z + o, 0x6f86b8, 0.35))];
      }),
      part(new ConeGeometry(0.02, 0.12, 8).translate(0, 0.94, 0), 0xff6a2a),
    ]),
    // A six-wheeled rover with a mast and a cutting arm.
    grazer: () => join([
      box(0.5, 0.2, 0.86, 0, 0.42, 0.04, 0xffffff), box(0.42, 0.06, 0.74, 0, 0.55, 0.06, 0x14306e), box(0.52, 0.05, 0.88, 0, 0.33, 0.04, 0x3c4146), rod(0.025, 0.34, 0.12, 0.72, -0.26, 0xb4b9bf),
      box(0.2, 0.11, 0.12, 0.12, 0.92, -0.28, 0xf0f0f0), rod(0.035, 0.04, 0.075, 0.92, -0.35, 0x0a2028, Math.PI / 2), rod(0.035, 0.04, 0.165, 0.92, -0.35, 0x0a2028, Math.PI / 2), ball(0.018, 0.075, 0.92, -0.37, 0x59e6ff), ball(0.018, 0.165, 0.92, -0.37, 0x59e6ff),
      tube([[-0.14, 0.46, -0.38, 0.03], [-0.15, 0.68, -0.56, 0.026], [-0.14, 0.4, -0.78, 0.022], [-0.14, 0.24, -0.8, 0.03]], 0xd08a34, [0.46, -0.38, 0.14, 0.2], 8, 3), rod(0.006, 0.4, -0.2, 0.78, 0.4, 0x888888),
      ...both((s) => [box(0.04, 0.05, 0.74, s * 0.28, 0.27, 0.04, 0x70767c),
        ...[-0.32, 0.04, 0.4].flatMap((z) => [part(new TorusGeometry(0.105, 0.05, 8, 18).rotateY(Math.PI / 2).translate(s * 0.36, 0.155, z), 0x1d1f22), rod(0.07, 0.07, s * 0.36, 0.155, z, 0x8d9399, 0, Math.PI / 2)])]),
    ]),
    // A four-legged hunter of plates and pistons.
    predator: () => join([
      box(0.26, 0.2, 0.8, 0, 0.66, 0.05, 0xffffff), box(0.2, 0.1, 0.6, 0, 0.79, 0.08, 0x3c4146), box(0.28, 0.24, 0.16, 0, 0.66, -0.36, 0x565c62), box(0.18, 0.15, 0.26, 0, 0.78, -0.56, 0xffffff, 0.12), box(0.2, 0.035, 0.05, 0, 0.8, -0.69, 0xff3020),
      rod(0.05, 0.16, 0, 0.84, 0.3, 0x26282b), ...both((s) => [-0.3, 0.36].flatMap((z, i) => {
        const swing: Swing = [0.64, z, 0.5, (i ? 0.5 : 0) + (s > 0 ? 0.5 : 0)];
        return [part(new SphereGeometry(0.075, 12, 8).translate(s * 0.18, 0.64, z), 0x26282b, swing), tube([[s * 0.19, 0.62, z, 0.05, 0.06], [s * 0.2, 0.36, z + 0.13, 0.04]], 0xffffff, swing, 8, 2),
          tube([[s * 0.2, 0.38, z + 0.13, 0.032], [s * 0.2, 0.04, z - 0.02, 0.022]], 0x9aa0a6, swing, 8, 2), ball(0.04, s * 0.2, 0.36, z + 0.13, 0x26282b, 1, 1, 1, swing), box(0.07, 0.035, 0.13, s * 0.2, 0.018, z - 0.05, 0x1d1f22, 0, swing)];
      })),
    ]),
    decomposer: () => join([
      rod(0.26, 0.6, 0, 0.4, 0.02, 0xffffff, 0, Math.PI / 2), ...[-0.2, 0, 0.2].map((x) => rod(0.27, 0.03, x, 0.4, 0.02, 0x3c4146, 0, Math.PI / 2)), box(0.3, 0.16, 0.2, 0, 0.55, -0.3, 0x565c62), box(0.2, 0.05, 0.04, 0, 0.58, -0.41, 0xffc04a),
      ...both((s) => [box(0.12, 0.2, 0.86, s * 0.38, 0.12, 0.02, 0x1d1f22), box(0.13, 0.07, 0.7, s * 0.38, 0.13, 0.02, 0x70767c), tube([[s * 0.16, 0.5, -0.36, 0.03], [s * 0.26, 0.5, -0.62, 0.028], [s * 0.1, 0.32, -0.82, 0.012]], 0xd08a34, [0.5, -0.36, 0.22, s > 0 ? 0 : 0.5], 7, 3)]),
    ]),
  },
};
type Form = `ore ${GroundKind}` | Exclude<Role, "omnivore"> | "giant" | "hunter" | "flyer" | "town" | `sea ${Exclude<Role, "omnivore"> | "giant"}`;
/** Wings hinge along the body: a phase of 2 or more means flapping. A phase of 4 glows. */
const wing = (s: number, rings: [number, number, number, number, number][], paint: Paint, y: number, x: number) => tube(rings.map(([a, b, c, w, h]) => [s * a, b, c, w, h]), paint, [y, x, 0.7, 2], 10, 5);
const lamp = (w: number, h: number, d: number, x: number, y: number, z: number, paint = 0xffc46a) => box(w, h, d, x, y, z, paint, 0, [0, 0, 0, 4]);

/** What great steps in evolution look like. */
const GREAT: Record<Domain, Partial<Record<Form, () => BufferGeometry>>> = {
  organic: {
    // Four pillars, an endless neck and tail.
    giant: () => join([
      tube([[0, 0.2, 1.5, 0.003], [0, 0.26, 1.2, 0.018], [0, 0.36, 0.9, 0.04], [0, 0.46, 0.6, 0.08, 0.09], [0, 0.52, 0.36, 0.15, 0.17], [0, 0.53, 0.12, 0.195, 0.21], [0, 0.52, -0.1, 0.185, 0.2], [0, 0.56, -0.28, 0.13, 0.15], [0, 0.66, -0.44, 0.075, 0.09], [0, 0.8, -0.6, 0.052, 0.06], [0, 0.93, -0.76, 0.042, 0.046], [0, 1, -0.88, 0.036, 0.04]], hide(0.4, 0.68), [0.5, 0, 0.012, 0], 28, 7),
      tube([[0, 0.99, -0.86, 0.036, 0.038], [0, 1.02, -0.93, 0.045, 0.042], [0, 1.005, -1, 0.038, 0.03], [0, 0.985, -1.07, 0.034, 0.024], [0, 0.98, -1.095, 0.01]], hide(0.97, 1.05), [0.95, -0.85, 0.05, 0.2], 18, 5), tube([[0, 0.985, -0.93, 0.03, 0.014], [0, 0.965, -1.02, 0.026, 0.01], [0, 0.965, -1.075, 0.008]], 0xcfc2ae, [0.95, -0.85, 0.08, 0.3], 12, 4),
      ...Array.from({ length: 22 }, (_, i) => part(new ConeGeometry(0.014, 0.05, 5).translate(0, 0, 0).rotateX(0.3).translate(0, [0.99, 0.91, 0.82, 0.75, 0.71, 0.72, 0.735, 0.745, 0.75, 0.75, 0.745, 0.735, 0.72, 0.7, 0.675, 0.65, 0.61, 0.56, 0.52, 0.47, 0.43, 0.39][i]!, -0.78 + i * 0.077), 0x5a4a3c)),
      ...both((s) => [[0.34, 0], [-0.16, 0.3]].flatMap(([z, p], k) => [tube([[s * 0.09, 0.56, z!, 0.07, 0.1], [s * 0.135, 0.42, z! + (k ? 0 : 0.02), 0.072, 0.095], [s * 0.145, 0.24, z! + (k ? 0.01 : -0.01), 0.05, 0.056], [s * 0.145, 0.07, z!, 0.047, 0.05], [s * 0.145, 0, z! - 0.01, 0.058, 0.062]], (_x, y) => (y < 0.02 ? 0x4a4038 : 0xcccccc), [0.5, z!, 0.26, (s > 0 ? 0 : 0.5) + p!], 18, 5),
        ...[-1, 0, 1].map((n) => ball(0.016, s * 0.145 + n * 0.024, 0.014, z! - 0.055, 0x2c2620, 1, 0.8, 1, [0.5, z!, 0.26, (s > 0 ? 0 : 0.5) + p!]))])),
      ...both((s) => [...look(s * 0.041, 1.03, -0.955, 0.0095), ball(0.005, s * 0.012, 1.012, -1.082, 0x0c0806)]),
    ]),
    // On two legs, all jaw.
    hunter: () => join([
      tube([[0, 0.5, 1.1, 0.003], [0, 0.52, 0.85, 0.022], [0, 0.55, 0.6, 0.05, 0.06], [0, 0.58, 0.36, 0.09, 0.11], [0, 0.6, 0.15, 0.125, 0.16], [0, 0.62, -0.05, 0.135, 0.18], [0, 0.68, -0.22, 0.115, 0.15], [0, 0.78, -0.34, 0.085, 0.11], [0, 0.86, -0.42, 0.078, 0.09]], hide(0.5, 0.78), [0.6, 0.1, 0.02, 0], 26, 7),
      tube([[0, 0.85, -0.38, 0.078, 0.085], [0, 0.9, -0.48, 0.09, 0.088], [0, 0.895, -0.57, 0.078, 0.07], [0, 0.875, -0.69, 0.056, 0.052], [0, 0.862, -0.79, 0.042, 0.036], [0, 0.858, -0.815, 0.012]], hide(0.85, 0.95), [0.85, -0.4, 0.04, 0.2], 22, 6),
      tube([[0, 0.825, -0.43, 0.066, 0.034], [0, 0.79, -0.57, 0.054, 0.027], [0, 0.785, -0.7, 0.038, 0.02], [0, 0.79, -0.765, 0.01]], 0xc6b299, [0.84, -0.41, 0.16, 0.3], 16, 5), tube([[0, 0.83, -0.48, 0.042, 0.014], [0, 0.812, -0.62, 0.03, 0.011], [0, 0.812, -0.72, 0.008]], 0xa03c36, [0.84, -0.41, 0.16, 0.3], 10, 4),
      ...both((s) => [
        tube([[s * 0.07, 0.62, 0.12, 0.07, 0.12], [s * 0.13, 0.5, 0.08, 0.072, 0.11], [s * 0.14, 0.36, 0.0, 0.05, 0.065], [s * 0.14, 0.22, 0.12, 0.032, 0.038], [s * 0.14, 0.08, 0.06, 0.026], [s * 0.14, 0.03, 0.02, 0.036, 0.03], [s * 0.14, 0.012, -0.07, 0.03, 0.016]], (_x, y) => (y < 0.05 ? 0x5a4c40 : 0xcfcfcf), [0.6, 0.1, 0.55, s > 0 ? 0 : 0.5], 18, 6),
        ...[-1, 0, 1].map((n) => tube([[s * 0.14 + n * 0.012, 0.025, 0, 0.015], [s * 0.14 + n * 0.034, 0.016, -0.09, 0.013], [s * 0.14 + n * 0.046, 0.004, -0.14, 0.002]], (_x, _y, z) => (z < -0.095 ? 0x16120e : 0x5a4c40), [0.6, 0.1, 0.55, s > 0 ? 0 : 0.5], 8, 3)),
        tube([[s * 0.09, 0.66, -0.22, 0.026], [s * 0.115, 0.58, -0.25, 0.019], [s * 0.1, 0.56, -0.32, 0.013], [s * 0.09, 0.53, -0.34, 0.002]], 0xcfcfcf, [0.66, -0.22, 0.2, 0.2], 10, 4),
        ...look(s * 0.073, 0.935, -0.545, 0.0125), ball(0.03, s * 0.06, 0.965, -0.54, 0x8a8a8a, 0.8, 0.6, 1.5), ball(0.006, s * 0.02, 0.88, -0.8, 0x0c0806),
        ...Array.from({ length: 9 }, (_, i) => part(new ConeGeometry(0.0065, 0.032 + 0.012 * (i % 3), 6).rotateX(Math.PI).translate(s * (0.036 + i * 0.0042), 0.824, -0.775 + i * 0.032), 0xf4e9cf)),
        ...Array.from({ length: 7 }, (_, i) => part(new ConeGeometry(0.005, 0.026, 6).translate(s * (0.028 + i * 0.0048), 0.82, -0.735 + i * 0.036), 0xf4e9cf, [0.84, -0.41, 0.16, 0.3]))]),
    ]),
    // Leather wings on one long finger, a crest behind.
    flyer: () => join([
      tube([[0, 0.5, 0.42, 0.004], [0, 0.5, 0.3, 0.035], [0, 0.5, 0.1, 0.075, 0.08], [0, 0.51, -0.1, 0.08, 0.085], [0, 0.55, -0.24, 0.045], [0, 0.6, -0.34, 0.036], [0, 0.63, -0.42, 0.045], [0, 0.61, -0.55, 0.02, 0.022], [0, 0.59, -0.78, 0.003]], hide(0.46, 0.6), undefined, 20, 6),
      tube([[0, 0.65, -0.4, 0.014, 0.03], [0, 0.7, -0.28, 0.009, 0.03], [0, 0.74, -0.12, 0.003]], 0xd8643c, undefined, 9, 4),
      ...both((s) => [wing(s, [[0.05, 0.54, 0.02, 0.15, 0.022], [0.3, 0.6, 0, 0.14, 0.01], [0.62, 0.62, 0.06, 0.12, 0.007], [0.95, 0.57, 0.17, 0.07, 0.005], [1.25, 0.5, 0.3, 0.006, 0.003]], (x, _y, z) => (z < -0.03 || Math.abs(x) % 0.3 < 0.02 ? 0x8a7664 : 0xf0d8c0), 0.54, 0.05), ...look(s * 0.036, 0.645, -0.44, 0.009),
        tube([[s * 0.04, 0.46, 0.2, 0.018], [s * 0.05, 0.42, 0.34, 0.012], [s * 0.05, 0.42, 0.46, 0.003]], 0x9a8a7a, undefined, 8, 3)]),
    ]),
    // Round huts under thatch, with fires lit.
    town: () => join([[0, 0, 1], [-0.95, 0.35, 0.7], [0.85, 0.55, 0.75], [0.25, -0.95, 0.6]].flatMap(([x, z, k]) => [
      part(new CylinderGeometry(0.3 * k!, 0.33 * k!, 0.36 * k!, 28, 1).translate(x!, 0.18 * k!, z!), (_x, y) => (y > 0.2 ? 0xa88c68 : 0x8c7252)),
      tube([[x!, 0.31 * k!, z!, 0.45 * k!], [x!, 0.42 * k!, z!, 0.36 * k!], [x!, 0.62 * k!, z!, 0.17 * k!], [x!, 0.78 * k!, z!, 0.03 * k!]], (_x, y) => (Math.floor(y * 45) % 2 ? 0x9c8248 : 0x7e6636), undefined, 28, 5),
      lamp(0.13 * k!, 0.22 * k!, 0.03, x!, 0.12 * k!, z! - 0.325 * k!), lamp(0.03, 0.08 * k!, 0.09 * k!, x! + 0.315 * k!, 0.2 * k!, z!),
    ]).concat([part(new TorusGeometry(0.16, 0.035, 8, 18).rotateX(Math.PI / 2).translate(-0.3, 0.02, -0.55), 0x5c5650), ...[[0, 0, 0.3], [0.05, 0.03, 0.2], [-0.05, 0.02, 0.22], [0.01, -0.06, 0.17]].map(([x, z, h]) => part(new ConeGeometry(0.05, h!, 9).translate(-0.3 + x!, h! / 2, -0.55 + z!), (_x, y) => (y > 0.12 ? 0xffb030 : 0xf0500c), [0, 0, 0, 4]))])),
  },
  silicon: {
    giant: () => join([
      part(new OctahedronGeometry(0.36, 2).scale(0.9, 0.62, 1.35).translate(0, 0.6, 0.05), (_x, y) => (y > 0.62 ? 0xffffff : 0x7c7684)), part(new OctahedronGeometry(0.15, 1).scale(0.85, 0.8, 1.5).translate(0, 0.68, -0.56), 0xd8d8d8),
      ...both((s) => [ball(0.022, s * 0.085, 0.74, -0.68, 0x7ff5ff, 1, 1, 1, [0, 0, 0, 4]), ...[-0.32, 0.04, 0.4].flatMap((z, i) => [gem(0.075, 0.42, s * 0.36, 0.3, z, 0xa8a2b4, 0, s * 0.42, [0.62, z, 0.24, (i % 2 ? 0.5 : 0) + (s > 0 ? 0.5 : 0)]), gem(0.065, 0.46, s * 0.4, 0, z, 0x8a8494, 0, s * 0.06, [0.62, z, 0.24, (i % 2 ? 0.5 : 0) + (s > 0 ? 0.5 : 0)])]),
        ...[-0.24, 0.02, 0.28].flatMap((z, i) => point(0.05, 0.34 - 0.04 * i, s * 0.17, 0.72, z, 0xffffff, (i - 1) * 0.3, -s * 0.5))]),
      ...[-0.3, -0.05, 0.22, 0.45].flatMap((z, i) => point(0.075 - i * 0.006, [0.44, 0.62, 0.52, 0.34][i]!, 0, 0.74, z, 0xffffff, (i - 1.2) * 0.22)),
    ]),
    flyer: () => join([
      part(new OctahedronGeometry(0.14, 0).scale(0.7, 0.6, 2.6).translate(0, 0.5, 0), 0xffffff), ball(0.03, 0, 0.53, -0.26, 0x7ff5ff, 1, 1, 1, [0, 0, 0, 4]),
      ...both((s) => [0, 1, 2].map((i) => part(new OctahedronGeometry(0.2, 0).scale(1.5 - i * 0.3, 0.07, 0.5 - i * 0.1).rotateY(-s * 0.35).translate(s * (0.36 + i * 0.36), 0.52, 0.02 + i * 0.14), 0xffffff, [0.5, 0.06, 0.4, 2]))),
    ]),
    town: () => join([
      part(new OctahedronGeometry(0.62, 2).scale(1, 0.75, 1).translate(0, 0.12, 0), 0xcfc8e0), ...Array.from({ length: 9 }, (_, i) => point(0.11, 0.7 + 0.5 * ((i * 5) % 3) / 2, 0.72 * Math.cos(i * 0.7), -0.05, 0.72 * Math.sin(i * 0.7), 0xffffff, 0.12 * Math.sin(i * 0.7), -0.12 * Math.cos(i * 0.7))).flat(),
      lamp(0.16, 0.3, 0.06, 0, 0.15, -0.6, 0x9ff6ff), ...Array.from({ length: 6 }, (_, i) => ball(0.045, 0.52 * Math.cos(i * 1.05), 0.42, 0.52 * Math.sin(i * 1.05), 0x9ff6ff, 1, 1, 1, [0, 0, 0, 4])),
    ]),
  },
  machine: {
    giant: () => join([
      box(0.5, 0.3, 0.9, 0, 0.72, 0.05, 0xffffff), box(0.42, 0.14, 0.7, 0, 0.93, 0.08, 0x565c62), box(0.36, 0.04, 0.6, 0, 1.015, 0.08, 0x14306e), box(0.3, 0.24, 0.3, 0, 0.82, -0.54, 0xe8e8e8), box(0.32, 0.05, 0.06, 0, 0.86, -0.69, 0xff5030, 0, [0, 0, 0, 4]), box(0.54, 0.07, 0.94, 0, 0.58, 0.05, 0x3c4146),
      rod(0.035, 0.34, 0.14, 1.16, 0.32, 0x70767c), rod(0.035, 0.26, -0.14, 1.12, 0.32, 0x70767c),
      ...both((s) => [rod(0.03, 0.36, s * 0.2, 0.86, -0.72, 0x26282b, Math.PI / 2), ...[-0.3, 0.4].flatMap((z, i) => {
        const swing: Swing = [0.66, z, 0.3, (i ? 0.5 : 0) + (s > 0 ? 0.5 : 0)];
        return [part(new SphereGeometry(0.12, 20, 14).translate(s * 0.3, 0.66, z), 0x26282b, swing), box(0.13, 0.36, 0.17, s * 0.35, 0.47, z + 0.03, 0xffffff, 0.1, swing), rod(0.026, 0.34, s * 0.43, 0.42, z + 0.03, 0xb4b9bf, 0.1, 0, swing), box(0.1, 0.3, 0.12, s * 0.35, 0.19, z + 0.03, 0x9aa0a6, -0.12, swing), box(0.2, 0.06, 0.28, s * 0.35, 0.03, z, 0x26282b, 0, swing)];
      })]),
    ]),
    flyer: () => join([
      box(0.26, 0.12, 0.44, 0, 0.5, 0, 0xffffff), ball(0.07, 0, 0.45, -0.22, 0x101820), box(0.12, 0.02, 0.02, 0, 0.52, -0.23, 0x59e6ff, 0, [0, 0, 0, 4]),
      ...both((s) => [-0.3, 0.3].flatMap((z) => [box(0.34, 0.03, 0.04, s * 0.26, 0.53, z * 0.8, 0x565c62), part(new TorusGeometry(0.2, 0.014, 8, 30).rotateX(Math.PI / 2).translate(s * 0.44, 0.56, z), 0x3c4146), rod(0.035, 0.08, s * 0.44, 0.55, z, 0x26282b), part(new CylinderGeometry(0.185, 0.185, 0.004, 24).translate(s * 0.44, 0.58, z), 0x9aa0a6)])),
      ...both((s) => [rod(0.01, 0.4, s * 0.12, 0.38, 0, 0x3c4146, Math.PI / 2), rod(0.008, 0.1, s * 0.12, 0.42, 0.12, 0x3c4146), rod(0.008, 0.1, s * 0.12, 0.42, -0.12, 0x3c4146)]),
    ]),
    town: () => join([
      box(1.1, 0.5, 0.8, 0, 0.25, 0, 0xd0d3d6), box(1.14, 0.05, 0.84, 0, 0.5, 0, 0x565c62), box(0.5, 0.34, 0.5, -0.75, 0.17, 0.4, 0xb4b9bf), ...[0, 1, 2].map((i) => rod(0.085, 0.95 + 0.15 * i, 0.25 + i * 0.2, 0.75, 0.2, 0x8d9399)), ...[0, 1, 2].map((i) => rod(0.09, 0.05, 0.25 + i * 0.2, 1.2 + 0.075 * i, 0.2, 0xb0452c)),
      part(new CylinderGeometry(0.24, 0.24, 0.5, 28).translate(0.85, 0.25, -0.15), 0xe4e6e8), part(new SphereGeometry(0.24, 28, 10, 0, 7, 0, Math.PI / 2).translate(0.85, 0.5, -0.15), 0xe4e6e8),
      ...Array.from({ length: 6 }, (_, i) => lamp(0.1, 0.09, 0.02, -0.42 + i * 0.165, 0.34, -0.405)), lamp(0.22, 0.26, 0.02, -0.1, 0.13, -0.405, 0xff9a40), box(0.9, 0.02, 0.36, 0, 0.6, -0.15, 0x14306e, 0.35),
    ]),
  },
};
/** Lumps of what the planet is made of, 1 high. Real crystals: diamond grows in octahedra, salt and iron in cubes, quartz in prisms. */
const crystals = (n: number, make: (i: number, k: number) => BufferGeometry) => join(Array.from({ length: n }, (_, i) => {
  const k = i ? 0.3 + 0.35 * ((i * 0.618) % 1) : 1;
  const [a, r] = [i * 2.4, i ? 0.32 + 0.05 * i : 0];
  return make(i, k).translate(r * Math.cos(a), 0, r * Math.sin(a));
}));
const ORES: Record<Domain, Partial<Record<Form, () => BufferGeometry>>> = {
  organic: {},
  silicon: {
    "ore diamond": () => crystals(8, (i, k) => part(new OctahedronGeometry(0.42 * k, 0).rotateY(i).rotateX(0.25 * Math.sin(i * 3)).scale(1, 1.25, 1).translate(0, 0.42 * k, 0), 0xffffff)),
    "ore graphite": () => crystals(9, (i, k) => part(new CylinderGeometry(0.42 * k, 0.45 * k, 0.5 * k, 6).rotateX(0.25 * Math.sin(i * 2)).translate(0, 0.2 * k, 0), 0xffffff)),
    "ore salt": () => crystals(9, (i, k) => part(new BoxGeometry(0.62 * k, 0.62 * k, 0.62 * k).rotateY(i * 1.3).rotateX(0.2 * Math.sin(i * 2)).translate(0, 0.26 * k, 0), 0xffffff)),
    "ore silica": () => crystals(9, (i, k) => join(point(0.13 * k, k, 0, -0.04, 0, 0xffffff, 0.35 * Math.sin(i * 2.4), i ? -0.35 * Math.cos(i * 2.4) : 0))),
    "ore phosphorus": () => crystals(8, (i, k) => part(new OctahedronGeometry(0.4 * k, 2).scale(1.15, 0.8, 1).rotateY(i).translate(0, 0.2 * k, 0), i % 3 ? 0xffffff : 0x9dff8a, [0, 0, 0, i % 3 ? 0 : 4])),
  },
  machine: { "ore iron": () => crystals(8, (i, k) => part(new BoxGeometry(0.55 * k, 0.8 * k, 0.5 * k).rotateY(i * 1.1).rotateZ(0.3 * Math.sin(i * 2)).translate(0, 0.3 * k, 0), i % 2 ? 0xffffff : 0xb0a8a0)) },
};
const ORE_HUE: Record<GroundKind, [number, number, number]> = { rock: [0, 0, 0.5], graphite: [0.62, 0.08, 0.13], diamond: [0.55, 0.5, 0.85], phosphorus: [0.2, 0.55, 0.55], iron: [0.05, 0.12, 0.45], silica: [0.09, 0.45, 0.75], salt: [0.97, 0.35, 0.9] };
/** What grows on such ground takes its colours: hue, saturation and lightness of plants. */
const PLANTS: Partial<Record<GroundKind, [number, number, number]>> = { graphite: [0.33, 0.5, 0.2], diamond: [0.5, 0.35, 0.62], phosphorus: [0.19, 0.8, 0.46], iron: [0.03, 0.55, 0.34], silica: [0.11, 0.65, 0.48], salt: [0.93, 0.5, 0.6] };

/** Bodies as seen from above, in parts of their height: from x, z to x, z, and how far around. The front is at -z. */
const OUTLINES: Partial<Record<Form | `${Domain} ${Form}`, [x: number, z: number, x2: number, z2: number, r: number][]>> = {
  "organic producer": [[0, 0, 0, 0, 0.06]], "silicon producer": [[0, 0, 0, 0, 0.18]], "machine producer": [[0, 0, 0, 0, 0.15]],
  grazer: [[0, -0.6, 0, 0.5, 0.17]], predator: [[0, -0.8, 0, 0.8, 0.14]], decomposer: [[0, -0.4, 0, 0.4, 0.38]],
  giant: [[0, -0.45, 0, 0.6, 0.2]], hunter: [[0, -0.6, 0, 0.7, 0.15]],
  "organic town": [[0, 0, 0, 0, 0.36], [-0.95, 0.35, -0.95, 0.35, 0.26], [0.85, 0.55, 0.85, 0.55, 0.28], [0.25, -0.95, 0.25, -0.95, 0.23]],
  "silicon town": [[0, 0, 0, 0, 0.8]], "machine town": [[-0.2, 0, 0.2, 0, 0.42], [-0.75, 0.4, -0.75, 0.4, 0.28], [0.85, -0.15, 0.85, -0.15, 0.25]],
  "sea grazer": [[0, -0.4, 0, 0.45, 0.12]], "sea predator": [[0, -0.7, 0, 0.7, 0.15]], "sea decomposer": [[0, 0, 0, 0, 0.24]], "sea giant": [[0, -0.8, 0, 0.7, 0.2]],
  "ore graphite": [[0, 0, 0, 0, 0.45]], "ore diamond": [[0, 0, 0, 0, 0.5]], "ore salt": [[0, 0, 0, 0, 0.5]], "ore silica": [[0, 0, 0, 0, 0.45]], "ore phosphorus": [[0, 0, 0, 0, 0.5]], "ore iron": [[0, 0, 0, 0, 0.5]],
};
/** Metres around you in which things are solid. */
const TOUCHABLE = 60;

const HUES: Record<Domain, [base: number, spread: number, saturation: number, light: number]> = {
  organic: [0.085, 0.09, 0.36, 0.5], silicon: [0.62, 0.45, 0.7, 0.66], machine: [0.08, 0.9, 0.3, 0.72],
};

/** Bodies bend sideways like a fish's, more towards the tail. */
const SWIM: Swing = [0, 0, 0.09, 3.2];
/** A flat fin: a line of rings, thin across. */
const fin = (rings: [number, number, number, number, number][], paint: Paint, swing: Swing = SWIM) => tube(rings as Ring[], paint, swing, 10, 4);
/** Life in open water. The surface is at y = 0; what lies below it can only be guessed. */
const SEA: Record<Domain, Partial<Record<Form, () => BufferGeometry>>> = {
  organic: {
    // Weed that reaches the light: floating leaves, bladders and tips.
    "sea producer": () => join([...Array.from({ length: 9 }, (_, i) => {
      const [c, s, r] = [Math.cos(i * 2.4), Math.sin(i * 2.4), 0.12 + 0.055 * i];
      return [tube([[c * r * 0.3, -0.06, s * r * 0.3, 0.01], [c * r, 0.012, s * r, 0.07, 0.008], [c * (r + 0.17), 0.02, s * (r + 0.17), 0.085, 0.007], [c * (r + 0.36), 0.004, s * (r + 0.36), 0.004]], (x, _y, z) => (Math.hypot(x, z) > 0.4 ? 0xffffff : 0xa8a8a8), [0, 0, 0.015, i / 9], 9, 4), ball(0.022, c * r * 0.8, 0.02, s * r * 0.8, 0xd8b060)];
    }).flat(), ...Array.from({ length: 6 }, (_, i) => tube([[0.1 * Math.cos(i), -0.05, 0.1 * Math.sin(i), 0.012], [0.12 * Math.cos(i), 0.12 + 0.03 * i, 0.12 * Math.sin(i), 0.03, 0.006], [0.2 * Math.cos(i), 0.22 + 0.035 * i, 0.2 * Math.sin(i), 0.003]], 0xe8e8e8, [0, 0, 0.08, i / 6], 8, 4))]),
    // A quick, blunt fish that leaps.
    "sea grazer": () => join([
      tube([[0, 0.02, -0.52, 0.012], [0, 0.02, -0.47, 0.05, 0.055], [0, 0.03, -0.32, 0.088, 0.125], [0, 0.03, -0.1, 0.095, 0.155], [0, 0.02, 0.15, 0.065, 0.11], [0, 0.02, 0.38, 0.026, 0.048], [0, 0.02, 0.5, 0.014, 0.04]], hide(-0.1, 0.12), SWIM, 24, 6),
      fin([[0, 0.02, 0.46, 0.01, 0.035], [0, 0.02, 0.56, 0.007, 0.11], [0, 0.02, 0.68, 0.003, 0.19]], 0xb0a890), fin([[0, 0.16, -0.18, 0.008, 0.02], [0, 0.22, -0.02, 0.006, 0.06], [0, 0.17, 0.16, 0.004, 0.03]], 0x9a9080),
      ...both((s) => [fin([[s * 0.08, -0.02, -0.24, 0.02, 0.006], [s * 0.18, -0.05, -0.14, 0.05, 0.005], [s * 0.25, -0.07, -0.04, 0.004, 0.003]], 0xc8bea8), ...look(s * 0.072, 0.055, -0.4, 0.018),
        ...Array.from({ length: 3 }, (_, i) => tube([[s * 0.09, 0.1 - i * 0.012, -0.26 + i * 0.014, 0.003], [s * 0.1, 0.02, -0.235 + i * 0.014, 0.004], [s * 0.088, -0.06, -0.255 + i * 0.014, 0.003]], 0x6a4038, SWIM, 6, 3))]),
    ]),
    // Long and grey, with a fin that cuts the surface.
    "sea predator": () => join([
      tube([[0, -0.05, -0.86, 0.012], [0, -0.05, -0.78, 0.06, 0.045], [0, -0.05, -0.55, 0.12, 0.115], [0, -0.05, -0.25, 0.145, 0.155], [0, -0.05, 0.05, 0.125, 0.14], [0, -0.03, 0.4, 0.062, 0.075], [0, -0.01, 0.68, 0.022, 0.034]], hide(-0.16, 0.06), SWIM, 28, 7),
      fin([[0, 0.06, -0.16, 0.014, 0.05], [0, 0.2, -0.06, 0.011, 0.06], [0, 0.36, 0.06, 0.005, 0.02]], 0x868686), fin([[0, 0, 0.64, 0.012, 0.03], [0, 0.14, 0.78, 0.009, 0.05], [0, 0.34, 0.93, 0.003, 0.012]], 0x868686), fin([[0, 0, 0.66, 0.012, 0.03], [0, -0.13, 0.78, 0.004, 0.02]], 0x868686),
      ...both((s) => [fin([[s * 0.11, -0.1, -0.32, 0.075, 0.014], [s * 0.3, -0.13, -0.14, 0.055, 0.009], [s * 0.46, -0.16, 0.02, 0.008, 0.003]], 0x8c8c8c), ...look(s * 0.092, -0.01, -0.66, 0.012),
        ...Array.from({ length: 5 }, (_, i) => tube([[s * 0.137, 0.02, -0.42 + i * 0.03, 0.003], [s * 0.146, -0.05, -0.41 + i * 0.03, 0.004], [s * 0.132, -0.12, -0.42 + i * 0.03, 0.003]], 0x3a3634, SWIM, 6, 3)),
        ...Array.from({ length: 6 }, (_, i) => part(new ConeGeometry(0.008, 0.03, 6).rotateX(Math.PI).translate(s * (0.02 + i * 0.009), -0.075, -0.79 + i * 0.022), 0xf6f0e0, SWIM))]),
    ]),
    // A drifting bell.
    "sea decomposer": () => join([
      part(new SphereGeometry(0.24, 30, 12, 0, 7, 0, Math.PI * 0.55).scale(1, 0.7, 1), (x, y, z) => (y > 0.13 ? 0xf4e4f0 : Math.floor(Math.atan2(z, x) * 5) % 2 ? 0xe8b8d0 : 0xf8dcec), [0, 0, 0.05, 0]),
      ...Array.from({ length: 10 }, (_, i) => tube([[0.2 * Math.cos(i * 0.63), 0, 0.2 * Math.sin(i * 0.63), 0.012], [0.24 * Math.cos(i * 0.63), -0.2, 0.24 * Math.sin(i * 0.63), 0.008], [0.2 * Math.cos(i * 0.63), -0.5, 0.2 * Math.sin(i * 0.63), 0.002]], 0xf0c8dc, [0, 0, 0.2, i / 10], 6, 4)),
    ]),
    // A sea dragon: barrel body, four paddles, and a neck that searches above the waves.
    "sea giant": () => join([
      tube([[0, -0.02, 0.95, 0.004], [0, -0.02, 0.7, 0.035], [0, -0.03, 0.42, 0.11, 0.1], [0, -0.03, 0.1, 0.2, 0.165], [0, -0.03, -0.18, 0.17, 0.15], [0, 0.03, -0.38, 0.085, 0.09], [0, 0.18, -0.52, 0.052, 0.056], [0, 0.38, -0.6, 0.042, 0.044], [0, 0.55, -0.68, 0.038, 0.038], [0, 0.64, -0.77, 0.035]], hide(-0.05, 0.12), [0, 0, 0.02, 3.2], 28, 7),
      tube([[0, 0.63, -0.75, 0.035], [0, 0.66, -0.83, 0.045, 0.038], [0, 0.645, -0.92, 0.034, 0.024], [0, 0.63, -1.0, 0.02, 0.014], [0, 0.628, -1.015, 0.005]], hide(0.61, 0.69), [0.6, -0.7, 0.05, 0.2], 18, 5), tube([[0, 0.625, -0.82, 0.034, 0.012], [0, 0.605, -0.92, 0.024, 0.009], [0, 0.605, -0.99, 0.007]], 0xc8bca4, [0.6, -0.7, 0.1, 0.35], 12, 4),
      ...both((s) => [...look(s * 0.038, 0.675, -0.86, 0.009), ...[[-0.2, 0], [0.32, 0.4]].map(([z, p]) => tube([[s * 0.15, -0.06, z!, 0.07, 0.022], [s * 0.36, -0.07, z! + 0.07, 0.08, 0.014], [s * 0.56, -0.06, z! + 0.18, 0.01, 0.004]], 0x9c9c9c, [-0.05, z!, 0.35, p!], 12, 5)),
        ...Array.from({ length: 7 }, (_, i) => part(new ConeGeometry(0.004, 0.022, 5).rotateX(Math.PI).translate(s * (0.012 + i * 0.003), 0.617, -0.995 + i * 0.02), 0xf4ead4))]),
    ]),
  },
  silicon: {
    "sea producer": () => join(Array.from({ length: 9 }, (_, i) => point(0.05, 0.2 + 0.09 * (i % 4), 0.26 * Math.cos(i * 2.4) * Math.sqrt(i / 4), -0.08, 0.26 * Math.sin(i * 2.4) * Math.sqrt(i / 4), 0xffffff, 0.3 * Math.sin(i * 2.4), -0.3 * Math.cos(i * 2.4))).flat()),
    "sea grazer": () => join([part(new OctahedronGeometry(0.15, 0).scale(0.6, 0.9, 3), 0xffffff, SWIM), part(new OctahedronGeometry(0.13, 0).scale(0.12, 1.3, 1).translate(0, 0, 0.48), 0xc8c0dc, SWIM), ...both((s) => [ball(0.02, s * 0.05, 0.05, -0.3, 0x7ff5ff, 1, 1, 1, [0, 0, 0, 4])])]),
    "sea predator": () => join([part(new OctahedronGeometry(0.17, 1).scale(0.8, 0.8, 4), 0xd8d0e8, SWIM), ...[-0.2, 0, 0.22].flatMap((z, i) => point(0.05, 0.34 - i * 0.07, 0, 0.06, z, 0xffffff, 0.5, 0, SWIM)), ...both((s) => [ball(0.022, s * 0.07, 0.06, -0.48, 0xff7a9a, 1, 1, 1, [0, 0, 0, 4])])]),
    "sea decomposer": () => join([part(new OctahedronGeometry(0.22, 1).scale(1, 0.6, 1), 0xf0e8ff), ball(0.06, 0, 0.12, 0, 0x7ff5ff, 1, 1, 1, [0, 0, 0, 4])]),
    "sea giant": () => join([part(new OctahedronGeometry(0.3, 2).scale(0.9, 0.55, 2.6), (_x, y) => (y > 0.05 ? 0xffffff : 0x7c7684), SWIM), ...Array.from({ length: 7 }, (_, i) => point(0.06, 0.45 - Math.abs(i - 2) * 0.07, 0, 0.08, -0.45 + i * 0.16, 0xffffff, 0.25, 0, SWIM)).flat(), ...both((s) => [ball(0.022, s * 0.13, 0.08, -0.6, 0x7ff5ff, 1, 1, 1, [0, 0, 0, 4])])]),
  },
  machine: {
    "sea producer": () => join([box(0.8, 0.06, 0.6, 0, 0.02, 0, 0x565c62), box(0.36, 0.02, 0.54, -0.19, 0.16, 0, 0x14306e, 0), box(0.36, 0.02, 0.54, 0.19, 0.16, 0, 0x14306e, 0), rod(0.02, 0.5, 0, 0.27, 0, 0xc8ccd0), lamp(0.05, 0.05, 0.05, 0, 0.54, 0, 0xff5030)]),
    "sea grazer": () => join([part(new CylinderGeometry(0.11, 0.11, 0.7, 24).rotateX(Math.PI / 2), 0xffffff), part(new SphereGeometry(0.11, 24, 14).translate(0, 0, -0.35), 0xe8e8e8), part(new ConeGeometry(0.11, 0.22, 24).rotateX(Math.PI / 2).translate(0, 0, 0.46), 0x565c62), box(0.07, 0.14, 0.16, 0, 0.15, -0.05, 0xd0d4d8), rod(0.008, 0.2, 0, 0.3, -0.05, 0x3c4146), lamp(0.09, 0.03, 0.02, 0, 0.17, -0.135, 0x59e6ff), box(0.4, 0.02, 0.1, 0, 0, 0.36, 0x565c62)]),
    "sea predator": () => join([tube([[0, 0, -0.85, 0.02], [0, 0, -0.5, 0.13, 0.07], [0, 0, 0.1, 0.17, 0.09], [0, 0, 0.6, 0.12, 0.07], [0, 0, 0.68, 0.02]], 0xffffff, undefined, 8, 5), box(0.12, 0.13, 0.34, 0, 0.13, 0.1, 0x3c4146), lamp(0.13, 0.025, 0.02, 0, 0.15, -0.08, 0xff3020), ...both((s) => [rod(0.018, 0.4, s * 0.1, 0.12, -0.3, 0x26282b, Math.PI / 2), box(0.02, 0.26, 0.16, s * 0.13, 0.16, 0.52, 0x8d9399, -0.4)])]),
    "sea decomposer": () => join([part(new CylinderGeometry(0.2, 0.26, 0.16, 28).translate(0, 0.04, 0), 0xffffff), part(new CylinderGeometry(0.06, 0.12, 0.4, 16).translate(0, 0.3, 0), 0xb0452c), lamp(0.07, 0.07, 0.07, 0, 0.54, 0)]),
    "sea giant": () => join([tube([[0, 0.02, -1, 0.02, 0.1], [0, 0.02, -0.7, 0.13, 0.12], [0, 0, -0.2, 0.2, 0.13], [0, 0, 0.6, 0.19, 0.13], [0, 0, 0.72, 0.17, 0.11]], 0xb4b9bf, undefined, 12, 6), box(0.32, 0.03, 1.1, 0, 0.13, 0, 0x565c62), box(0.24, 0.22, 0.2, 0, 0.25, 0.4, 0xffffff), box(0.25, 0.04, 0.02, 0, 0.3, 0.29, 0x59e6ff, 0, [0, 0, 0, 4]), rod(0.025, 0.5, 0.08, 0.5, 0.42, 0x3c4146), rod(0.02, 0.6, 0, 0.4, -0.25, 0xe0a020, -0.7), box(0.2, 0.12, 0.24, 0, 0.2, 0.05, 0xb0452c), box(0.2, 0.12, 0.24, 0, 0.2, -0.45, 0x2a6a8a)]),
  },
};

/** Skin in shader form: swinging limbs, and patterns too fine for corners. */
function skin(domain: Domain): MeshStandardMaterial {
  const material = new MeshStandardMaterial({
    vertexColors: true, flatShading: domain === "silicon", roughness: { organic: 0.62, silicon: 0.16, machine: 0.42 }[domain], metalness: domain === "machine" ? 0.35 : 0, envMapIntensity: domain === "organic" ? 0.2 : 1,
  });
  const pattern = {
    organic: `float patch_ = fbm(vBody * vec3(8.0, 6.0, 9.0), uint(vOwn * 997.0), 3), fine_ = fbm(vBody * 40.0, 5u, 2);
      diffuseColor.rgb *= mix(0.62, 1.1, smoothstep(-0.25, 0.22, patch_)) * (1.0 + 0.22 * fine_);`,
    silicon: `diffuseColor.rgb *= 0.75 + 0.35 * noise3(vBody * 9.0, 6u);`,
    machine: `vec3 seam_ = abs(fract(vBody * 7.0) - 0.5); float line_ = smoothstep(0.485, 0.497, max(seam_.y, seam_.z));
      diffuseColor.rgb *= (1.0 - 0.5 * line_) * (0.88 + 0.22 * noise3(vBody * 16.0, 7u)) * mix(1.0, 0.68, smoothstep(0.35, 0.0, vBody.y + 0.2 * noise3(vBody * 6.0, 8u)));`,
  }[domain];
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 limb; attribute vec2 gait; varying vec3 vBody; varying float vOwn, vGlow;")
      .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>
        bool flaps_ = limb.w > 1.5 && limb.w < 3.0;
        vGlow = step(3.5, limb.w);
        float bend_ = limb.w >= 3.0 ? 0.0 : flaps_ ? limb.z * sin(gait.x) * sign(position.x) : limb.z * gait.y * sin(gait.x + limb.w * 6.2831853), cb_ = cos(bend_), sb_ = sin(bend_);
        mat2 turn_ = mat2(cb_, sb_, -sb_, cb_);
        if (flaps_) objectNormal.xy = turn_ * objectNormal.xy; else objectNormal.yz = turn_ * objectNormal.yz;
        vBody = position; vOwn = fract(float(gl_InstanceID % 7) * 0.143);`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        if (flaps_) { vec2 root_ = vec2(limb.y * sign(position.x), limb.x); transformed.xy = root_ + turn_ * (transformed.xy - root_); }
        else transformed.yz = limb.xy + turn_ * (transformed.yz - limb.xy);
        // Swimmers bend from side to side.
        if (limb.w >= 3.0 && limb.w < 3.5) transformed.x += limb.z * (0.3 + 0.7 * gait.y) * sin(gait.x - position.z * 4.0) * smoothstep(-0.5, 0.7, position.z);
        // Ribs rise and fall.
        transformed.x *= 1.0 + 0.012 * sin(gait.x * 0.5 + 1.0) * step(limb.z, 0.05);`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `precision highp int;\n#include <common>\nvarying vec3 vBody; varying float vOwn, vGlow;\n${NOISE}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${pattern}`)
      // Wet eyes shine, whatever covers the rest.
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nif (max(vColor.r, max(vColor.g, vColor.b)) < 0.03) roughnessFactor = 0.05;")
      .replace("#include <emissivemap_fragment>", domain === "silicon"
        // Light trapped inside the crystal comes out at the edges.
        ? "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * (0.05 + 0.4 * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.5) + 2.0 * vGlow);"
        // Light catches the tips of fur along the outline.
        : domain === "organic" ? "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * 1.3 * vGlow; diffuseColor.rgb *= 1.0 + 0.7 * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 3.0);"
        : "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * 1.3 * vGlow;");
  };
  relief(material, {
    // Short fur lying backwards, over skin with folds; plates and pits; brushed metal with dents.
    organic: "float bare_ = step(0.03, vColor.g); return bare_ * (0.006 * noise3(p * vec3(60.0, 60.0, 14.0), 11u) + 0.004 * noise3(p * vec3(140.0, 140.0, 30.0), 12u) + 0.008 * noise3(p * 13.0, 13u));",
    silicon: "return 0.004 * noise3(p * 24.0, 14u);",
    machine: "return 0.004 * noise3(p * 9.0, 15u) + 0.0012 * noise3(p * vec3(20.0, 200.0, 20.0), 16u);",
  }[domain]);
  material.customProgramCacheKey = () => domain;
  return material;
}

/** Soft dark patches under everything that stands: the ground itself takes no shadows. */
export function blobs(limit: number): InstancedMesh<BufferGeometry, ShaderMaterial> {
  const mesh = new InstancedMesh(new CircleGeometry(1, 20).rotateX(-Math.PI / 2), new ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    vertexShader: "varying vec2 vAt; void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }",
    fragmentShader: "varying vec2 vAt; void main() { float d = 1.0 - dot(vAt, vAt); gl_FragColor = vec4(0.0, 0.0, 0.0, 0.6 * d * d); }",
  }), limit);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  return mesh;
}

// ---------- What they feel, shown over their heads ----------

/** Metres within which feelings can be read. */
const READABLE = 60;
/** The most pressing one, or none while all is well. */
export function sign(m: Mind, meat: boolean): string {
  if (m.doing === "dead") return "💀";
  if (m.doing === "flee") return "😱";
  if (m.doing === "hunt") return "🎯";
  if (m.doing === "guard") return "🛡️";
  if (m.doing === "sleep") return "💤";
  if (m.doing === "court") return "❤️";
  if (m.doing === "eat" || m.doing === "scavenge") return meat ? "🍖" : "🌿";
  if (m.grown < 1 && m.age < 15) return "🐣";
  if (m.hunger > 0.75) return "🤤";
  if (m.doing === "rest" && m.breath < 0.6) return "😮‍💨";
  return m.tired > 0.8 ? "🥱" : "";
}
const signs = new Map<string, SpriteMaterial>();
function signMaterial(text: string): SpriteMaterial {
  let material = signs.get(text);
  if (!material) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const c = canvas.getContext("2d")!;
    c.fillStyle = "rgba(250,248,242,.92)";
    c.arc(64, 64, 62, 0, 7);
    c.fill();
    c.font = "76px sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "#fff";
    c.fillText(text, 64, 70);
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    signs.set(text, (material = new SpriteMaterial({ map, depthWrite: false })));
  }
  return material;
}

// ---------- Where they are ----------

/** km across one cell of the grid on which living things are placed. */
const CELL = 0.013;
/** Cells drawn on each side. */
const REACH = 15;
const LIMIT = 220;
/** km above the ground up to which life is drawn. */
const CEILING = 0.8;

/** Latitude bands, as the ground is coloured. */
export const regionAt = (up: Vec) => (Math.abs(up[1]) < 0.37 ? "equator" : Math.abs(up[1]) < 0.77 ? "middle" : "poles");
/** Share of the ground that is occupied, from the number alive. */
export const crowding = (alive: number) => Math.min(0.45, Math.log10(1 + alive) * 0.075);
/** Metres tall on screen, from millimetres. Rooted life is drawn larger. */
export const drawnSize = (mm: number, role: Role) => (role === "producer" ? 2 : 0.75) * (1.2 + 1.2 * Math.log10(Math.max(0.1, mm) / 0.1));

interface Cell {
  /** Middle of the walk, km from the planet's centre, and the two directions in which it reaches, m. */
  at: Vec;
  ahead: Vec;
  aside: Vec;
  /** Over water: home of what swims, or of anything once it is frozen. */
  wet: boolean;
  /** Land and sea both within a walk. */
  shore: boolean;
  /** Metres from the surface to the bottom, where there is a sea. */
  water: number;
  chance: number;
  pick: number;
  phase: number;
}
/** Metres between repeated layers of swimmers. */
const LAYER = 24;
/** Stands in where nothing lives. */
const NOBODY: SpeciesView = { id: "", name: "", domain: "organic", role: "producer", count: 0, size: 1, speed: 0, where: {}, gifts: [], leanings: [], age: 0 };
/** Two in five stay at the top. */
const depthOf = (cell: Cell) => Math.min(cell.water * 0.8, cell.phase < 0.4 ? 0 : (cell.phase - 0.4) * 1.6 * LAYER);
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

const [X, Z] = [new Vector3(1, 0, 0), new Vector3(0, 0, 1)];

export class Creatures {
  /** In metres from the camera. */
  readonly group = new Group();
  shown = 0;
  /** Closest to the given point, and how far, m. */
  nearest: { species: SpeciesView; distance: number; swims: boolean; mind: Mind | undefined } | null = null;
  /** Everything near that cannot be walked through. */
  readonly solids: Solid[] = [];
  /** Set from outside: where a city or a building leaves no room for plants, its people, and what stands there. */
  city: { covers: (at: Vec) => "city" | "plot" | undefined; people?: string | undefined; solids: Solid[]; walker?: Solid | undefined } = { covers: () => undefined, solids: [] };
  /** Those close enough to be watched think for themselves. */
  readonly minds = new Minds();
  /** The nearest land animal one could climb on. */
  rideable: { id: string; species: string; name: string; distance: number; tall: number; seat: number; pace: number } | null = null;
  /** The animal last climbed on. It keeps its place near you, wherever it was at home before. */
  private steed: { key: string; species: string; ridden: boolean } | null = null;
  private readonly backs = new Map<string, number>();
  private before = 0;
  private readonly sky = new HemisphereLight(0xffffff, 0x8a7a6a, 0.5);
  private readonly meshes = new Map<string, InstancedMesh<BufferGeometry, MeshStandardMaterial>>();
  private readonly shade = blobs(LIMIT * 6);
  private readonly sprites: Sprite[] = [];
  private readonly cells = new Map<string, Cell>();
  private planet: PlanetModel | null = null;

  constructor() {
    for (const domain of Object.keys(FORMS) as Domain[]) {
      const material = skin(domain);
      for (const [role, form] of Object.entries({ ...FORMS[domain], ...GREAT[domain], ...SEA[domain], ...ORES[domain] })) {
        for (const far of [false, true]) {
          making.coarse = far;
          const geometry = form();
          making.coarse = false;
          geometry.setAttribute("gait", new InstancedBufferAttribute(new Float32Array(LIMIT * 2), 2).setUsage(DynamicDrawUsage));
          const mesh = new InstancedMesh(geometry, material, LIMIT);
          mesh.instanceMatrix.setUsage(DynamicDrawUsage);
          mesh.frustumCulled = false;
          // Shadows are only sharp near you anyway.
          mesh.castShadow = mesh.receiveShadow = !far;
          mesh.setColorAt(0, new Color());
          this.meshes.set(`${domain}/${role}${far ? "/far" : ""}`, mesh);
          this.group.add(mesh);
        }
      }
    }
    this.group.add(this.shade, this.sky);
  }

  /**
   * @param eye camera, km from the planet's centre  @param focus point to look for company around, likewise
   * @param light starlight there, after exposure
   * @param ship where a ship stands or hovers; nothing lives right under it
   * @param onFoot whether the focus is a traveller, whom animals notice
   */
  update(eye: Vec, focus: Vec, altitude: number, planet: PlanetModel, view: PlanetView, sunward: Vec, light: Vector3, seconds: number, ship: Vec | null = null, onFoot = false): void {
    if (planet !== this.planet) {
      this.planet = planet;
      this.cells.clear();
    }
    this.shown = 0;
    let shades = 0;
    let signed = 0;
    this.solids.length = 0;
    this.nearest = this.rideable = null;
    this.group.visible = altitude < CEILING;
    if (!this.group.visible) return this.cells.clear();

    const up = unit(focus);
    if (this.steed && !this.steed.ridden && length(sub(this.cells.get(this.steed.key)?.at ?? [0, 0, 0], focus)) > 0.1) {
      this.cells.delete(this.steed.key);
      this.steed = null;
    }
    // Life is laid out over the surface; a diver looks at it from their own depth.
    const under = planet.under ? Math.max(0, (planet.look.radius + planet.ground(up) - length(focus)) * 1000) : 0;
    const above = under ? scale(up, planet.look.radius + planet.ground(up)) : focus;
    const { freezing, boiling } = planet.look;
    const top = Math.max(light.x, light.y, light.z, 1e-6);
    this.sky.color.setRGB(light.x / top, light.y / top, light.z / top);
    this.sky.position.fromArray(up);
    this.sky.intensity = top * (0.06 + 0.8 * Math.min(1, Math.max(0, dot(up, sunward) + 0.1)));

    // ponytail: minds only within 110 m of you, each looking at all others; a grid if hundreds should think.
    const thinkers: Animal[] = [];
    const level = Math.round(Math.log2((tileSize(0) * planet.look.radius) / CELL));
    const home = tileAt(up, level);
    // ponytail: only cells on the same side of the cube, so life ends right at a cube edge.
    let budget = this.cells.size ? 150 : 1000;
    const wanted = new Set<string>();
    const counts = new Map<string, number>();
    const tilt = new Quaternion();
    const [m, q, face, right, size] = [new Matrix4(), new Quaternion(), new Vector3(), new Vector3(), new Vector3()];
    const byRegion = new Map<string, [SpeciesView, number][]>();
    const colour = new Color();
    for (const [key, tile] of this.around(home)) {
          const own = key === this.steed?.key ? view.species.find((s) => s.id === this.steed!.species) : undefined;
          wanted.add(key);
          let cell = this.cells.get(key);
          if (!cell) {
            if (budget-- <= 0) continue;
            this.cells.set(key, (cell = this.settle(tile, view.name)));
          }
          const region = regionAt(unit(cell.at));
          let locals = byRegion.get(region);
          // Plants outnumber animals by far, but animals are what there is to watch.
          if (!locals) byRegion.set(region, (locals = view.species.filter((s) => s.where[region]).map((s) => [s, Math.log10(1 + s.where[region]!) * (s.role === "producer" ? 0.45 : 1)])));
          const total = locals.reduce((n, [, w]) => n + w, 0);
          const here = view.regions.find((r) => r.id === region);
          const built = this.city.covers(cell.at);
          const citizen = built === "city" && cell.phase > 0.3 ? view.species.find((s) => s.id === this.city.people) : undefined;
          const lives = !!own || total > 0 && cell.chance <= crowding(here?.alive ?? 0);
          const ore = !lives && !citizen && !built && !cell.wet && view.ground !== "rock" && cell.phase < 0.3;
          if (!lives && !ore && !(citizen && cell.chance < 0.6)) continue;
          let left = cell.pick * total;
          const species = own ?? citizen ?? (locals.find(([, w]) => (left -= w) < 0) ?? locals[0])?.[0] ?? view.species[0] ?? NOBODY;
          const role = species.role === "omnivore" ? "predator" : species.role;
          const [giant, flies] = [species.gifts.includes("giants"), species.gifts.includes("flight")];
          const liquid = (here?.temperature ?? 0) > freezing && (here?.temperature ?? 0) < boiling;
          const swims = cell.wet && liquid && !flies;
          const builder = !ore && !built && cell.phase < 0.07 && !cell.wet ? view.species.find((s) => s.gifts.includes("towns") && s.where[region]) : undefined;
          const form: Form = ore ? `ore ${view.ground}` : builder ? "town" : swims ? `sea ${giant ? "giant" : role}` : flies ? "flyer" : giant ? (role === "predator" && species.domain === "organic" ? "hunter" : "giant") : role;
          const domain = ore ? (view.ground === "iron" ? "machine" : "silicon") : (builder ?? species).domain;
          const name = `${domain}/${form}${length(sub(this.minds.all.get(key)?.at ?? cell.at, focus)) > (giant || builder ? 0.06 : 0.03) ? "/far" : ""}`;
          const body = `${domain}/${form}`;
          const roams = role !== "producer" && !builder && !ore;
          if (built && !roams) continue;
          if (cell.shore && roams && !flies && liquid && !this.minds.all.has(key)) {
            // Rounds near the water would cross the shore: such animals stay home until they can look where they go.
            if (length(sub(cell.at, above)) > 0.11) continue;
          }
          const tall = ore ? 0.8 + 5 * cell.pick ** 3 : drawnSize(species.size, species.role) * (0.75 + 0.5 * cell.phase) * (builder ? 0 : giant ? 3.2 : role === "producer" && species.gifts.includes("forest") ? 2.2 : 1) + (builder ? 4.5 : 0);

          // A grown one, and its young if it has any.
          for (const id of roams && this.minds.all.has(youngOf(key)) ? [key, youngOf(key)] : [key]) {
            const n = counts.get(name) ?? 0;
            if (n >= LIMIT) break;
            // Roaming life walks in rounds, now slower, now faster.
            let at = cell.at;
            let [gait, swing] = [seconds * 1.1 + cell.phase * 6, 1];
            const mind = this.minds.all.get(id);
            let [sink, lean, roll] = [0, 0, 0];
            let seen = 1;
            let deep = 0;
            if (swims && roams) {
              // Swimmers fill the sea in layers, repeated all the way down; the one nearest to the diver is drawn.
              const own = mind?.deep ?? depthOf(cell);
              deep = own + LAYER * Math.max(0, Math.round((under - own) / LAYER));
              const bottom = cell.water - 0.6 * tall;
              if (deep > bottom) deep = Math.max(0, own < bottom ? own : bottom);
              if (under) seen = Math.min(1, Math.max(0, (LAYER * 0.55 - Math.abs(deep - under)) / 3 + (deep < LAYER ? 1 : 0)));
            } else if (swims) {
              // Weed grows on the bottom wherever light still reaches it, and drifts at the top elsewhere.
              if (cell.water < 45 && (cell.pick * 977) % 1 < 0.7) deep = cell.water;
              else if (under > 60) continue;
            }
            if (roams) {
              const reach = (flies ? 14 : 4) + 7 * cell.pick;
              const pace = (flies ? 4 : 1) * (0.35 + 0.8 * Math.min(2.5, species.speed)) * (0.6 + 0.4 * tall);
              const way = pace * (seconds + 3.2 * Math.sin(seconds * 0.27 + cell.phase * 6)) + cell.phase * 60;
              const [c, s] = [Math.cos(way / reach), Math.sin(way / reach)];
              at = add(cell.at, scale(add(scale(cell.ahead, c), scale(cell.aside, s)), reach / 1000));
              face.fromArray(add(scale(cell.ahead, -s), scale(cell.aside, c)));
              [gait, swing] = [(way / tall) * 3.4, Math.min(1, 0.25 + 0.86 * (1 + 0.864 * Math.cos(seconds * 0.27 + cell.phase * 6)))];
              if (!flies && length(sub(cell.at, above)) < (mind ? 0.13 : 0.11))
                thinkers.push({ id, species: species.id, home: cell.at, at: cell.shore ? cell.at : at, deep: swims ? depthOf(cell) : 0, hunts: role === "predator", grazes: species.role === "omnivore", scavenges: role === "decomposer", swims, tall, pace: (0.35 + 0.8 * Math.min(2.5, species.speed)) * (0.6 + 0.4 * tall) * (swims ? 1.6 : 1), herd: species.gifts.includes("herds"), smart: species.gifts.includes("mind"), nature: species.nature });
              if (mind) {
                at = mind.at;
                face.fromArray(mind.heading);
                [gait, swing] = [(mind.walked / tall) * 3.4 + (swims ? seconds * 1.5 : 0), Math.min(1, 0.1 + mind.speed)];
                if (mind.doing === "dead") roll = 1.45 * Math.min(1, (LIES - mind.left) / 0.7);
                else if (mind.doing === "sleep" && !swims) [sink, lean, gait] = [0.36 * tall * mind.grown * Math.min(1, 1 - mind.speed), 0.06, seconds * 1.2];
                else if (mind.doing === "rest" && !swims) sink = 0.18 * tall * mind.grown * Math.min(1, 1 - mind.speed);
                else if (mind.doing === "eat" && !swims) lean = -0.2;
              }
              const d = unit(at);
              // Nearby, feet follow the ground; far away nobody can tell.
              if (mind?.doing !== "carry") at = scale(d, planet.look.radius + (length(sub(at, eye)) < 0.07 ? planet.ground(d) : length(cell.at) - planet.look.radius) + (flies ? (7 + 9 * cell.phase + 1.5 * Math.sin(seconds * 0.6 + cell.pick * 9)) / 1000 : 0));
              if (flies) gait = seconds * (5 + 3 * cell.pick);
              if (swims) {
                // Fish leap now and then, the others rise and sink with the waves.
                const beat = seconds * 0.9 + cell.phase * 40;
                const leap = role === "grazer" && !giant && Math.floor(beat / Math.PI) % 3 === 0 ? Math.sin(beat % Math.PI) : -0.04;
                if (roll) sink = 0.05 * tall;
                else {
                  sink = -(0.42 * (deep < 1 ? Math.max(0, leap) : 0) + 0.03 * Math.sin(beat * 0.8)) * tall;
                  if (leap > 0 && deep < 1) lean = 0.7 * Math.cos(beat % Math.PI);
                }
              }
              at = scale(d, length(at) - (sink + deep) / 1000);
            } else {
              if (deep) at = scale(at, 1 - deep / 1000 / length(at));
              face.fromArray(cell.ahead).applyAxisAngle(right.fromArray(unit(at)), cell.phase * 6.28);
            }
            if (ship && !mind && !builder && length(sub(at, ship)) < 0.013) continue;
            const place = scale(sub(at, eye), 1000) as Vec;
            const stand = new Vector3(...unit(at));
            face.addScaledVector(stand, -face.dot(stand)).normalize().negate(); // Bodies look along -z.
            right.crossVectors(stand, face).normalize();
            q.setFromRotationMatrix(m.makeBasis(right, stand, face));
            if (lean) q.multiply(tilt.setFromAxisAngle(X, lean));
            if (roll) q.multiply(tilt.setFromAxisAngle(Z, roll));
            // Grow into view at the edge instead of popping up.
            const away = length(sub(at, focus)) * 1000;
            if (seen <= 0) continue;
            const grown = tall * seen * (mind?.grown ?? 1) * Math.min(1, Math.max(0.001, (REACH * CELL * 1000 - away) / 25));
            size.setScalar(grown);
            if (away < TOUCHABLE && !flies && mind?.doing !== "dead")
              (OUTLINES[`${domain} ${form}`] ?? OUTLINES[form] ?? []).forEach(([x, z, x2, z2, r]) => {
                const spot = (u: number, v: number) => add(at, scale(add(scale(right.toArray(), u), scale(face.toArray(), v)), grown / 1000));
                this.solids.push({ id, a: spot(x, z), b: spot(x2, z2), r: r * grown, low: swims ? -0.2 * grown : -1, high: (form === "producer" ? 0.7 : swims ? 0.2 : 0.95) * grown, massive: tall > 5 && role !== "producer" });
              });
            counts.set(name, n + 1);
            const mesh = this.meshes.get(name)!;
            mesh.setMatrixAt(n, m.compose(new Vector3(...place), q, size));
            (mesh.geometry.getAttribute("gait") as InstancedBufferAttribute).setXY(n, gait, swing);
            const [hue, spread, saturation, lightness] = ore ? [ORE_HUE[view.ground][0], 0.04, ORE_HUE[view.ground][1], ORE_HUE[view.ground][2]] : builder ? [0.1, 0, 0.12, 0.8] : role === "producer" && PLANTS[view.ground] ? [PLANTS[view.ground]![0], 0.1, PLANTS[view.ground]![1], PLANTS[view.ground]![2]] : role === "producer" && species.domain === "organic" ? [0.27, 0.22, 0.55, 0.36] : HUES[domain];
            const own = ((terrainSeed(species.id + view.name) >>> 0) % 997) / 997 - 0.5;
            mesh.setColorAt(n, colour.setHSL((hue! + spread! * own + 1) % 1, saturation!, lightness! * (0.88 + 0.24 * cell.phase)));
            this.shown++;
            if (!swims && shades < LIMIT * 6) this.shade.setMatrixAt(shades++, m.compose(new Vector3(...place), q, size.set(grown * 0.5, grown * 0.5, grown * (roams ? 0.75 : 0.5))));
            if (!ore && away < (this.nearest?.distance ?? Infinity)) this.nearest = { species: builder ?? species, distance: away, swims, mind };
            if (mind && !swims && !flies && mind.grown === 1 && mind.doing !== "dead" && away < (this.rideable?.distance ?? Infinity))
              this.rideable = { id, species: species.id, name: species.name, distance: away, tall, seat: this.backOf(body) * tall, pace: (0.35 + 0.8 * Math.min(2.5, species.speed)) * (0.6 + 0.4 * tall) };
            const shows = mind && away < READABLE && onFoot ? sign(mind, role === "predator" || role === "decomposer") : "";
            if (shows && typeof document !== "undefined") {
              const sprite = (this.sprites[signed] ??= new Sprite());
              if (!sprite.parent) this.group.add(sprite);
              sprite.material = signMaterial(shows);
              // Smaller with distance, but never too small to read.
              const wide = 0.32 + 0.022 * length(place);
              sprite.position.set(...place).addScaledVector(stand, (mind!.doing === "dead" ? 0.5 : 1.05) * grown + 0.7 * wide);
              sprite.scale.setScalar(wide);
              sprite.visible = true;
              signed++;
            }
          }
        }
    for (let i = signed; i < this.sprites.length; i++) this.sprites[i]!.visible = false;
    const dt = seconds - this.before;
    this.before = seconds;
    const cold = new Map(view.regions.map((r) => [r.id, r.temperature <= freezing || r.temperature >= boiling]));
    this.minds.step(Math.min(0.1, Math.max(0, dt)), thinkers, onFoot && under < 30 ? above : null, (p, swims) => (planet.isSea(unit(p)) && !cold.get(regionAt(unit(p)))) === swims, (a, m) => this.makeRoom(a, m), dot(up, sunward) < 0);
    for (const key of this.cells.keys()) if (!wanted.has(key)) this.cells.delete(key);
    this.shade.count = shades;
    this.shade.instanceMatrix.needsUpdate = true;
    for (const [name, mesh] of this.meshes) {
      mesh.count = counts.get(name) ?? 0;
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = mesh.geometry.getAttribute("gait").needsUpdate = true;
    }
  }

  /** The animal being ridden first, wherever it came from, then every cell from here outwards. */
  private *around(home: Tile): Generator<[string, Tile]> {
    const steed = this.steed && this.cells.has(this.steed.key) ? this.steed.key : null;
    if (steed) yield [steed, home];
    for (let ring = 0; ring <= REACH; ring++)
      for (let j = -ring; j <= ring; j++)
        for (let i = -ring; i <= ring; i += Math.abs(j) === ring ? 1 : Math.max(1, 2 * ring)) {
          const tile: Tile = { ...home, x: home.x + i, y: home.y + j };
          const key = `${tile.x}/${tile.y}`;
          if (tile.x >= 0 && tile.y >= 0 && tile.x < 2 ** home.level && tile.y < 2 ** home.level && key !== steed) yield [key, tile];
        }
  }

  /** How high the middle of the back is, for a body 1 high. */
  private backOf(body: string): number {
    let back = this.backs.get(body);
    if (back === undefined) {
      const p = this.meshes.get(body)!.geometry.getAttribute("position");
      back = 0.3;
      for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i)) < 0.06 && Math.abs(p.getZ(i)) < 0.12) back = Math.max(back, p.getY(i));
      this.backs.set(body, back);
    }
    return back;
  }

  /** Climb on the nearest animal. */
  mount(): void {
    const { id, species } = this.rideable!;
    const key = id.replace("+", "");
    // Places belong to the older one: a grown young animal changes with it.
    const [older, younger] = [this.minds.all.get(key), this.minds.all.get(youngOf(key))];
    if (id !== key && older && younger) {
      this.minds.all.set(key, younger);
      this.minds.all.set(id, older);
    }
    this.steed = { key, species, ridden: true };
    Object.assign(this.cells.get(key)!, { shore: false, wet: false });
  }
  /** It goes where its rider goes. False if it is no longer there to do so. */
  carry(at: Vec, heading: Vec, speed: number, walked: number): boolean {
    const [mind, cell] = [this.minds.all.get(this.steed?.key ?? ""), this.cells.get(this.steed?.key ?? "")];
    if (!mind || !cell || mind.doing === "dead") return false;
    Object.assign(mind, { doing: "carry", at, heading, speed, walked, prey: null });
    cell.at = at;
    return true;
  }
  dismount(): void {
    const mind = this.minds.all.get(this.steed?.key ?? "");
    if (this.steed) this.steed.ridden = false;
    if (mind && mind.doing !== "dead") Object.assign(mind, { doing: "watch", left: 6 });
  }
  /** Not in the way of its own rider. */
  get steedId(): string | null {
    return this.steed?.ridden ? this.steed.key : null;
  }

  /** Animals walk around each other, around plants, buildings and you; only a hunter may touch its prey. */
  private makeRoom(a: Animal, m: Mind): Vec {
    let at = m.at;
    const lift = scale(unit(at), -m.deep / 1000);
    const mine = (s: Solid) => s.id === a.id || s.id === m.prey || youngOf(s.id) === youngOf(a.id) || this.minds.all.get(s.id)?.prey === a.id;
    const { walker, solids } = this.city;
    for (const all of [this.solids, solids, walker && a.tall < 3 ? [walker] : []])
      for (const ahead of [0.5, -0.2]) {
        const reach = add(scale(m.heading, (ahead * a.tall) / 1000), a.swims ? lift : [0, 0, 0]);
        const here = add(at, reach);
        const free = clearOf(here, 0.17 * a.tall, a.tall, all, mine);
        if (free !== here) at = add(at, sub(free, here));
      }
    return at;
  }

  private settle(tile: Tile, name: string): Cell {
    const rng: RandomState = { rngState: Math.imul(tile.x, 0x8da6b343) ^ Math.imul(tile.y, 0xd8163841) ^ Math.imul(tile.face + 1, 0xcb1ab31f) ^ terrainSeed(name) };
    const d = tilePoint(tile, random(rng), random(rng));
    const ahead = unit(cross(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    const aside = cross(d, ahead);
    const wet = this.planet!.isSea(d);
    const step = 0.011 / this.planet!.look.radius;
    const shore = [ahead, aside, scale(ahead, -1), scale(aside, -1)].some((v) => this.planet!.isSea(unit(add(d, scale(v, step)))) !== wet);
    return { at: scale(d, this.planet!.look.radius + this.planet!.ground(d)), ahead, aside, wet, shore, water: wet ? (this.planet!.ground(d) - this.planet!.bed(d)) * 1000 : 0, chance: random(rng), pick: random(rng), phase: random(rng) };
  }
}
