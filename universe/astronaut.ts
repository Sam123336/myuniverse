/** The traveller's looks, in metres: a pressure suit with working joints that walks, runs, swims and flies. */
import {
  Color, ConeGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, SphereGeometry, TorusGeometry, type BufferGeometry, type Material,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { both, join, part, relief, tube, type Paint } from "./shapes.ts";
import type { Walker } from "./walker.ts";

const [SUIT, SHADE, METAL, DARK, RUBBER] = [0xece8df, 0xcfcac0, 0x8d9298, 0x24272a, 0x3b3e42];
const block = (w: number, h: number, d: number, x: number, y: number, z: number, paint: Paint, r = 0.015) => part(new RoundedBoxGeometry(w, h, d, 3, r).translate(x, y, z), paint);
/** Bellows: the ribbed joints that let a stiff suit bend. */
const bellows = (r: number, y: number, count: number, x = 0) => Array.from({ length: count }, (_, i) => part(new TorusGeometry(r, 0.011, 8, 24).rotateX(Math.PI / 2).translate(x, y - i * 0.019, 0), SHADE));
const ring = (r: number, thick: number, x: number, y: number, z = 0) => part(new TorusGeometry(r, thick, 10, 32).rotateX(Math.PI / 2).translate(x, y, z), METAL);

export type Motion = Pick<Walker, "speed" | "walked" | "grounded" | "swimming" | "flying"> & Partial<Pick<Walker, "mount">>;

export class Astronaut {
  readonly group = new Group();
  private readonly body = new Group();
  private readonly chest = new Group();
  private readonly head = new Group();
  private readonly limbs: { hip: Group; knee: Group; end: Group; arm: boolean; side: number }[] = [];
  private readonly jets: Mesh[] = [];
  /** Stripes and patches in the pilot's colour. */
  private readonly trim = new MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });

  constructor(colour = "#e0762f") {
    const cloth = new MeshStandardMaterial({ vertexColors: true, roughness: 0.82, envMapIntensity: 0.25 });
    // Heavy cloth creases across the limbs and has a weave; metal and rubber stay smooth.
    relief(cloth, `float cloth_ = smoothstep(0.35, 0.6, vColor.g) * step(0.03, vColor.r - vColor.b); // Cloth is warm white, hard shells are cool.
      return cloth_ * (0.011 * noise3(p * vec3(7.0, 15.0, 7.0), 3u) + 0.005 * noise3(p * vec3(16.0, 38.0, 16.0), 4u) + 0.0007 * noise3(p * 190.0, 5u));`);
    const add = (to: Group, g: BufferGeometry, material: Material = cloth): Mesh => {
      const mesh = new Mesh(g, material);
      mesh.castShadow = mesh.receiveShadow = true;
      to.add(mesh);
      return mesh;
    };
    this.repaint(colour);
    add(this.body, join([tube([[0, 0.8, 0.005, 0.1, 0.09], [0, 0.88, 0.005, 0.165, 0.125], [0, 0.97, 0, 0.172, 0.13], [0, 1.03, 0, 0.158, 0.12]], SUIT, undefined, 28, 6), ring(0.16, 0.014, 0, 1.03).scale(1, 1, 0.8)]));
    this.chest.position.y = 1.03;
    this.body.add(this.chest);
    const up = (g: BufferGeometry) => g.translate(0, -1.03, 0);
    add(this.chest, up(join([
      tube([[0, 1.02, 0, 0.155, 0.118], [0, 1.1, 0, 0.168, 0.128], [0, 1.24, -0.005, 0.198, 0.148], [0, 1.36, 0, 0.2, 0.145], [0, 1.44, 0.005, 0.15, 0.125], [0, 1.49, 0.005, 0.11, 0.11]], SUIT, undefined, 32, 7),
      ring(0.122, 0.018, 0, 1.5, 0.005), ring(0.13, 0.01, 0, 1.475, 0.005),
      // Life support: a hard shell on the back with tanks, vents and a harness.
      block(0.36, 0.52, 0.15, 0, 1.25, 0.205, 0xd6d9dc, 0.04), block(0.3, 0.2, 0.05, 0, 1.33, 0.29, 0xc4c8cc, 0.02), block(0.24, 0.05, 0.03, 0, 1.1, 0.288, DARK, 0.01),
      ...Array.from({ length: 5 }, (_, i) => block(0.2, 0.008, 0.012, 0, 1.27 + i * 0.026, 0.316, DARK, 0.003)),
      ...both((s) => [part(new CylinderGeometry(0.047, 0.047, 0.32, 20).translate(s * 0.115, 1.06, 0.275), METAL), part(new SphereGeometry(0.047, 18, 8, 0, 7, 0, Math.PI / 2).translate(s * 0.115, 1.22, 0.275), METAL),
        part(new CylinderGeometry(0.028, 0.05, 0.07, 16, 1).translate(s * 0.115, 0.87, 0.275), DARK),
        // Shoulder bearing, strap, and the hose from pack to chest.
        part(new TorusGeometry(0.088, 0.016, 10, 28).rotateY(Math.PI / 2).rotateZ(s * -0.25).translate(s * 0.185, 1.385, 0), METAL),
        tube([[s * 0.1, 1.44, 0.14, 0.024, 0.006], [s * 0.112, 1.475, 0.02, 0.026, 0.006], [s * 0.115, 1.41, -0.125, 0.024, 0.006], [s * 0.1, 1.24, -0.158, 0.022, 0.006], [s * 0.13, 1.08, -0.13, 0.022, 0.006]], RUBBER, undefined, 10, 7),
        tube([[s * 0.14, 1.18, 0.2, 0.013], [s * 0.235, 1.2, 0.08, 0.013], [s * 0.2, 1.2, -0.1, 0.013], [s * 0.075, 1.21, -0.175, 0.013]], DARK, undefined, 10, 7)]),
      // Chest unit with dials.
      block(0.19, 0.125, 0.06, 0, 1.225, -0.168, 0xc2c6ca, 0.014), block(0.075, 0.045, 0.01, -0.038, 1.245, -0.2, 0x0b2a33, 0.004), block(0.063, 0.006, 0.012, -0.038, 1.25, -0.2005, 0x59e0ff, 0.002),
      ...[0, 1, 2].map((i) => part(new CylinderGeometry(0.011, 0.011, 0.02, 14).rotateX(Math.PI / 2).translate(0.03 + i * 0.026, 1.252, -0.203), i === 1 ? 0xc8382a : METAL)),
      ...[0, 1, 2, 3].map((i) => block(0.014, 0.022, 0.014, -0.06 + i * 0.04, 1.192, -0.202, DARK, 0.003)),
      block(0.4, 0.03, 0.02, 0, 1.085, -0.125, RUBBER, 0.006),
    ])));
    add(this.chest, up(join([block(0.26, 0.022, 0.004, 0, 1.465, 0.281, 0xffffff, 0.001), block(0.055, 0.04, 0.012, 0.12, 1.335, -0.133, 0xffffff, 0.005), ...both((s) => [block(0.012, 0.3, 0.006, s * 0.165, 1.27, 0.279, 0xffffff, 0.002)])])), this.trim);

    // Helmet: shell, frame, gold visor, lamps.
    this.head.position.y = 0.61;
    this.chest.add(this.head);
    add(this.head, join([
      part(new SphereGeometry(0.162, 40, 28).scale(0.96, 1.04, 1.06).translate(0, 0, 0.012), 0xeef0f2),
      tube([[0, -0.135, -0.075, 0.012], [0.105, -0.075, -0.115, 0.012], [0.142, 0.02, -0.085, 0.012], [0.1, 0.105, -0.088, 0.012], [0, 0.137, -0.092, 0.012], [-0.1, 0.105, -0.088, 0.012], [-0.142, 0.02, -0.085, 0.012], [-0.105, -0.075, -0.115, 0.012], [0, -0.135, -0.075, 0.012]], METAL, undefined, 10, 6),
      ...both((s) => [part(new CylinderGeometry(0.036, 0.04, 0.026, 24).rotateZ(Math.PI / 2).translate(s * 0.163, 0.01, 0.01), METAL), block(0.034, 0.03, 0.055, s * 0.142, 0.085, -0.05, SHADE, 0.008), part(new CylinderGeometry(0.0115, 0.0115, 0.01, 14).rotateX(Math.PI / 2).translate(s * 0.142, 0.085, -0.08), 0xfffbe8)]),
      part(new CylinderGeometry(0.003, 0.004, 0.13, 8).translate(0.15, 0.17, 0.06), DARK),
    ]));
    const visor = add(this.head, new SphereGeometry(0.151, 48, 32, 0, 2 * Math.PI, 0, Math.PI * 0.4).rotateX(-Math.PI / 2).scale(0.97, 0.94, 1.04),
      new MeshPhysicalMaterial({ color: 0xb87722, metalness: 1, roughness: 0.07, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.6 }));
    visor.position.set(0, 0.002, -0.018);

    for (const side of [-1, 1]) {
      const joint = (arm: boolean, to: Group, x: number, y: number, upper: BufferGeometry, fold: number, lower: BufferGeometry, wrist: number, end: BufferGeometry) => {
        const [hip, knee, last] = [new Group(), new Group(), new Group()];
        hip.position.set(side * x, y, 0);
        knee.position.y = -fold;
        last.position.y = -wrist;
        add(hip, upper);
        add(knee, lower);
        add(last, end);
        knee.add(last);
        hip.add(knee);
        to.add(hip);
        this.limbs.push({ hip, knee, end: last, arm, side });
        return { hip, knee };
      };
      const leg = joint(false, this.body, 0.093, 0.9,
        join([tube([[0, 0.02, 0.005, 0.085, 0.095], [0, -0.09, 0.003, 0.092, 0.1], [0, -0.22, 0, 0.081, 0.087], [0, -0.34, 0, 0.069, 0.073]], SUIT, undefined, 24, 6), ...bellows(0.068, -0.345, 4), block(0.06, 0.11, 0.028, side * 0.078, -0.17, 0, SHADE, 0.01)]), 0.4,
        join([tube([[0, 0.02, 0, 0.066, 0.068], [0, -0.06, 0.008, 0.071, 0.077], [0, -0.16, 0.013, 0.072, 0.08], [0, -0.28, 0.004, 0.06, 0.064]], SUIT, undefined, 24, 6), block(0.092, 0.1, 0.03, 0, -0.005, -0.068, SHADE, 0.014), ring(0.064, 0.012, 0, -0.29)]), 0.36,
        join([tube([[0, 0.07, 0.004, 0.064, 0.067], [0, 0, 0.006, 0.062, 0.07], [0, -0.05, -0.02, 0.06, 0.075], [0, -0.075, -0.09, 0.056, 0.048], [0, -0.085, -0.165, 0.045, 0.032], [0, -0.09, -0.195, 0.02, 0.014]], SHADE, undefined, 22, 6),
          block(0.128, 0.03, 0.285, 0, -0.115, -0.05, RUBBER, 0.012), ...Array.from({ length: 6 }, (_, i) => block(0.13, 0.014, 0.022, 0, -0.132, 0.065 - i * 0.045, DARK, 0.004)), block(0.13, 0.02, 0.02, 0, -0.03, -0.072, RUBBER, 0.006)]));
      const arm = joint(true, this.chest, 0.212, 0.355,
        join([tube([[-side * 0.03, 0.012, 0, 0.074, 0.078], [side * 0.012, -0.03, 0, 0.075, 0.078], [side * 0.022, -0.13, 0, 0.061, 0.064], [side * 0.025, -0.23, 0, 0.054, 0.057]], SUIT, undefined, 24, 6), ...bellows(0.053, -0.235, 4, side * 0.025)]), 0.27,
        join([tube([[side * 0.025, 0.02, 0, 0.052, 0.054], [side * 0.025, -0.07, 0, 0.055, 0.057], [side * 0.023, -0.2, 0, 0.044, 0.046]], SUIT, undefined, 24, 6), ring(0.045, 0.011, side * 0.023, -0.205), block(0.05, 0.075, 0.018, side * 0.024, -0.12, -0.052, DARK, 0.006), block(0.038, 0.05, 0.004, side * 0.024, -0.118, -0.062, 0x2a88a0, 0.001)]), 0.215,
        // Glove: palm, four fingers a little bent, and a thumb.
        join([tube([[side * 0.022, 0.012, 0, 0.041, 0.043], [side * 0.02, -0.03, 0, 0.028, 0.045], [side * 0.018, -0.085, -0.002, 0.024, 0.047], [side * 0.016, -0.1, -0.002, 0.018, 0.04]], RUBBER, undefined, 18, 5),
          ...[-0.034, -0.012, 0.011, 0.033].map((z, i) => tube([[side * 0.018, -0.088, z, 0.0125], [side * 0.012, -0.125 - 0.006 * (i % 3), z, 0.0125], [-side * 0.006, -0.155 - 0.006 * (i % 3), z, 0.011], [-side * 0.016, -0.166, z, 0.007]], DARK, undefined, 10, 4)),
          tube([[side * 0.01, -0.03, -0.036, 0.015], [-side * 0.004, -0.065, -0.058, 0.0135], [-side * 0.016, -0.095, -0.056, 0.008]], DARK, undefined, 10, 4)]));
      const band = (r: number, y: number, tall: number, x = 0) => part(new CylinderGeometry(r, r, tall, 28, 1, true).translate(x, y, 0), 0xffffff);
      add(leg.hip, band(0.0925, -0.24, 0.035).scale(1, 1, 1.03), this.trim);
      add(arm.hip, band(0.0655, -0.115, 0.035, side * 0.021), this.trim);
      const jet = new Mesh(new ConeGeometry(0.04, 0.6, 16, 1, true).rotateX(Math.PI).translate(side * 0.115, -0.5, 0.275), new MeshBasicMaterial({ color: 0x9fd0ff, transparent: true, opacity: 0.75, depthWrite: false }));
      this.jets.push(jet);
      this.chest.add(jet);
    }
    this.group.add(this.body);
  }

  repaint(colour: string): void {
    this.trim.color.copy(new Color(colour));
  }

  pose(m: Motion, seconds: number): void {
    const run = Math.min(1, Math.max(0, (m.speed - 2) / 7));
    const effort = Math.min(1, m.speed / 2);
    const stride = (m.walked / (0.75 + 0.75 * run)) * Math.PI;
    const breath = Math.sin(seconds * 1.5);
    for (const { hip, knee, end, arm, side } of this.limbs) {
      const turn = stride + (side > 0 === arm ? 0 : Math.PI);
      const [s, lead] = [Math.sin(turn), Math.cos(turn)];
      end.rotation.set(0, 0, 0);
      if (m.mount) {
        // Astride, hands at the neck, giving with every stride.
        hip.rotation.set(arm ? 0.75 + 0.08 * s * effort : 1.05, 0, arm ? side * 0.1 : side * 0.62);
        knee.rotation.x = arm ? 0.5 : -1.15;
      } else if (m.swimming) {
        const t = seconds * 3 + (side > 0 ? 0 : Math.PI);
        hip.rotation.set(arm ? 1.2 + 0.7 * Math.sin(t) : 0.35 * Math.sin(t * 1.6), 0, arm ? side * 0.5 : 0);
        knee.rotation.x = arm ? 0.4 : -0.3;
      } else if (!m.grounded) {
        hip.rotation.set(arm ? 0.3 : side > 0 ? 0.5 : 0.05, 0, arm ? side * 0.55 : side * 0.06);
        knee.rotation.x = arm ? 0.5 : side > 0 ? -0.8 : -0.35;
        if (!arm) end.rotation.x = -0.4;
      } else if (arm) {
        hip.rotation.set(s * effort * (0.4 + 0.45 * run) + 0.02 * breath, 0, side * (0.12 + 0.02 * breath));
        knee.rotation.x = 0.18 + effort * (0.12 + 1.15 * run) + 0.2 * effort * Math.max(0, s);
      } else {
        // The knee bends while the foot swings forward, and gives a little when it lands.
        const swing = Math.max(0, lead);
        hip.rotation.set(s * effort * (0.42 + 0.42 * run) + 0.1 * run, 0, side * 0.02);
        knee.rotation.x = -effort * (0.1 + (0.75 + 0.75 * run) * swing + 0.12 * Math.max(0, -lead) * Math.max(0, s));
        // Feet stay level on the ground and push off with the toes.
        end.rotation.x = -(hip.rotation.x + knee.rotation.x) * 0.75 - effort * 0.35 * Math.max(0, -s) * Math.max(0, lead + 0.4);
      }
    }
    const ground = m.grounded && !m.swimming && !m.mount;
    this.body.rotation.set(m.swimming ? -0.5 : -0.16 * run, 0, ground ? 0.025 * effort * Math.sin(stride) : 0);
    this.body.position.y = 0.012 + (ground ? effort * (0.015 + 0.03 * run) * Math.cos(stride * 2) : 0);
    // Shoulders turn against the hips; the head stays on course.
    this.chest.rotation.y = ground ? 0.12 * effort * Math.sin(stride) : 0;
    this.chest.scale.z = 1 + 0.008 * breath;
    this.head.rotation.set(0.12 * run, -this.chest.rotation.y + (effort < 0.1 ? 0.3 * Math.sin(seconds * 0.4) * Math.sin(seconds * 0.17) : 0), 0);
    for (const j of this.jets) {
      j.visible = m.flying;
      j.scale.y = 0.8 + 0.3 * Math.sin(seconds * 60);
    }
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.geometry.dispose();
      (o.material as Material).dispose();
    });
  }
}
