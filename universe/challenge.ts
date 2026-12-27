/** Games on a planet: run past beacons, fly through rings, or meet its life. Against the clock. */
import { AdditiveBlending, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, Quaternion, SphereGeometry, TorusGeometry, Vector3 } from "three";
import type { Challenge as Kind } from "../src/index.ts";
import { add, dot, length, scale, sub, unit, type Vec } from "./coordinates.ts";

export const RULES: Record<Kind, { title: string; how: string; foot: boolean }> = {
  run: { title: "Beacon run", how: "On foot: touch 8 beacons in order.", foot: true },
  rings: { title: "Ring flight", how: "By ship, low over the ground: fly through 8 rings.", foot: false },
  survey: { title: "Meet the locals", how: "On foot: get close to different kinds of life.", foot: true },
};
const COUNT = 8;
/** Metres within which a beacon or the middle of a ring counts. */
const TOUCH = { run: 3.5, rings: 26 };

const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export class Contest {
  readonly kind: Kind;
  readonly body: number;
  /** km from the planet's centre. */
  readonly points: Vec[] = [];
  readonly met = new Set<string>();
  readonly goal: number;
  seconds = 0;
  passed = 0;
  readonly group = new Group();

  /**
   * @param from where the player is, km from the planet's centre  @param ahead where they face
   * @param surface km from the centre to the ground in a direction  @param kinds sorts of life on the surface
   */
  constructor(kind: Kind, body: number, from: Vec, ahead: Vec, surface: (d: Vec) => number, kinds: number) {
    this.kind = kind;
    this.body = body;
    this.goal = kind === "survey" ? Math.min(3, kinds) : COUNT;
    if (kind === "survey") return;
    let at = from;
    let along = ahead;
    for (let i = 0; i < COUNT; i++) {
      const up = unit(at);
      along = unit(sub(along, scale(up, dot(along, up))));
      // A winding course: about 30 m between beacons, 450 m between rings.
      const turn = (kind === "run" ? 0.75 : 0.22) * Math.sin(i * 2.1 + from[0]);
      along = add(scale(along, Math.cos(turn)), scale(cross(up, along), Math.sin(turn)));
      const d = unit(add(at, scale(along, kind === "run" ? 0.024 + 0.004 * (i % 4) : i ? 0.45 : 0.6)));
      at = scale(d, surface(d) + (kind === "run" ? 0 : 0.11 + 0.035 * Math.sin(i * 1.7)));
      this.points.push(at);

      const mark = new Group();
      const glow = new MeshBasicMaterial({ color: 0xffa53c, transparent: true, opacity: 0.5, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
      if (kind === "run") mark.add(new Mesh(new CylinderGeometry(0.35, 0.5, 14, 20, 1, true).translate(0, 7, 0), glow), new Mesh(new SphereGeometry(0.4, 20, 14).translate(0, 1.1, 0), new MeshBasicMaterial({ color: 0xfff0c8 })));
      else mark.add(new Mesh(new TorusGeometry(24, 1.1, 14, 64), new MeshBasicMaterial({ color: 0xffb04a })), new Mesh(new TorusGeometry(24, 2.6, 10, 64), glow));
      mark.quaternion.copy(kind === "run" ? new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(...d)) : new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(...along)));
      this.group.add(mark);
    }
  }

  get done() {
    return this.passed >= this.goal;
  }
  /** Where to go next, if it is a place. */
  get next(): Vec | undefined {
    return this.points[this.passed];
  }

  /** @param at the player, km from the planet's centre  @param company the closest creature */
  step(dt: number, at: Vec, company: { id: string; distance: number } | null): void {
    if (this.done) return;
    this.seconds += dt;
    if (this.kind === "survey") {
      if (company && company.distance < 9) this.met.add(company.id);
      this.passed = this.met.size;
    } else if (length(sub(at, this.next!)) * 1000 < TOUCH[this.kind]) this.passed++;
  }

  /** @param eye the camera, km from the planet's centre */
  draw(eye: Vec, seconds: number): void {
    this.group.children.forEach((mark, i) => {
      mark.visible = i >= this.passed && i < this.passed + 3;
      mark.position.fromArray(scale(sub(this.points[i]!, eye), 1000));
      mark.scale.setScalar(i === this.passed ? 1 + 0.04 * Math.sin(seconds * 5) : 0.8);
    });
  }
  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      if (o instanceof Mesh) {
        o.geometry.dispose();
        (o.material as MeshBasicMaterial).dispose();
      }
    });
  }
}
