/** The ship's looks, in metres, nose towards -z. Everything is built from code; there are no model files. */
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DirectionalLight, DoubleSide, Group, HemisphereLight,
  Matrix4, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, RepeatWrapping, Scene, ShaderMaterial, SphereGeometry, SRGBColorSpace, Vector3,
  type Material, type Texture,
} from "three";
import { random, type RandomState } from "../src/rng.ts";

/** One rib of a hull: position along the ship, centre, half width, half height, 2 = ellipse and more = boxier. */
type Rib = [z: number, x: number, y: number, w: number, h: number, power: number];

/** A skin over ribs. */
function hull(ribs: Rib[], around = 40): BufferGeometry {
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  ribs.forEach(([z, x, y, w, h, power], j) => {
    for (let i = 0; i <= around; i++) {
      const a = (i / around) * 2 * Math.PI;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      position.push(x + w * Math.sign(c) * Math.abs(c) ** (2 / power), y + h * Math.sign(s) * Math.abs(s) ** (2 / power), z);
      uv.push((i / around) * 2, z / 12);
      if (j > 0 && i < around) {
        const [p, q] = [(j - 1) * (around + 1) + i, j * (around + 1) + i];
        index.push(p, p + 1, q, p + 1, q + 1, q);
      }
    }
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Plates with seams, bolts and wear, as colour and as height. */
function plating(): [Texture, Texture] {
  const size = 1024;
  const [colour, height] = [0, 1].map(() => Object.assign(document.createElement("canvas"), { width: size, height: size })) as [HTMLCanvasElement, HTMLCanvasElement];
  const [c, h] = [colour.getContext("2d")!, height.getContext("2d")!];
  c.fillStyle = "#d9d6cf";
  c.fillRect(0, 0, size, size);
  h.fillStyle = "#808080";
  h.fillRect(0, 0, size, size);
  const rng: RandomState = { rngState: 77 };
  const split = (x: number, y: number, w: number, d: number, depth: number): void => {
    if (depth > 0 && (random(rng) < 0.92 || depth > 4) && Math.max(w, d) > 46) {
      const cut = 0.3 + 0.4 * random(rng);
      if (w > d) return split(x, y, w * cut, d, depth - 1), split(x + w * cut, y, w * (1 - cut), d, depth - 1);
      return split(x, y, w, d * cut, depth - 1), split(x, y + d * cut, w, d * (1 - cut), depth - 1);
    }
    const shade = 200 + random(rng) * 24;
    c.fillStyle = random(rng) < 0.09 ? "#6f7377" : random(rng) < 0.04 ? "#a5583a" : `rgb(${shade} ${shade - 2} ${shade - 7})`;
    c.fillRect(x, y, w, d);
    const level = 118 + random(rng) * 24;
    h.fillStyle = `rgb(${level} ${level} ${level})`;
    h.fillRect(x, y, w, d);
    for (const g of [c, h]) {
      g.strokeStyle = g === c ? "rgb(70 70 72 / .75)" : "#202020";
      g.lineWidth = 2;
      g.strokeRect(x, y, w, d);
    }
    if (random(rng) < 0.3) for (let i = 8; i < w - 6; i += 12) h.fillRect(x + i, y + 6, 3, 3);
  };
  split(0, 0, size, size, 9);
  for (let i = 0; i < 260; i++) {
    c.fillStyle = `rgb(60 52 46 / ${0.02 + 0.05 * random(rng)})`;
    c.fillRect(random(rng) * size, random(rng) * size, 3 + 8 * random(rng), 30 + 150 * random(rng));
  }
  return [colour, height].map((canvas, i) => {
    const t = new CanvasTexture(canvas);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.anisotropy = 8;
    if (i === 0) t.colorSpace = SRGBColorSpace;
    return t;
  }) as Texture[] as [Texture, Texture];
}

const FLAME = /* glsl */ `
varying vec2 vUv; varying vec3 vN, vV;
uniform float uTime, uPower;
void main() {
  float along = 1.0 - vUv.y, facing = abs(dot(normalize(vN), normalize(vV)));
  float beads = 0.75 + 0.25 * cos(along * 46.0 - uTime * 50.0) * exp(-along * 4.0);
  float light = pow(facing, 1.8) * pow(1.0 - along, 2.4) * beads * uPower;
  gl_FragColor = vec4(mix(vec3(0.16, 0.42, 1.0), vec3(0.75, 0.90, 1.0), pow(1.0 - along, 5.0) * facing) * light * 2.6, 1.0);
}`;

/** Another pilot's ship: shares every shape with yours, but has its own paint and flames. */
export interface ShipCopy {
  body: Group;
  update: (thrust: number, seconds: number) => void;
  dispose: () => void;
}

export class ShipModel {
  readonly scene = new Scene();
  readonly body = new Group();
  readonly sun = new DirectionalLight(0xffffff, 3);
  /** Light mirrored by a nearby planet. */
  readonly bounce = new HemisphereLight(0x000000, 0xffffff, 0);
  /** Three legs that fold out near the ground. */
  readonly gear = new Group();
  private readonly flames: Mesh[] = [];
  private readonly fire = new ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPower: { value: 0 } }, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
    vertexShader: `varying vec2 vUv; varying vec3 vN, vV; void main() { vUv = uv; vec4 v = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -v.xyz; gl_Position = projectionMatrix * v; }`,
    fragmentShader: FLAME,
  });
  private readonly core = new MeshStandardMaterial({ color: 0x0a0d12, emissive: 0x8fc4ff, emissiveIntensity: 0.2 });
  private readonly beacon = new MeshStandardMaterial({ color: 0x200000, emissive: 0xff2a18, emissiveIntensity: 0 });
  private readonly textures: Texture[];
  /** Wings and engines wear the pilot's colour. */
  private readonly paint: MeshPhysicalMaterial;

  constructor() {
    const [map, bumpMap] = plating();
    this.textures = [map, bumpMap];
    const skin = new MeshPhysicalMaterial({ map, bumpMap, bumpScale: 1.6, roughness: 0.42, metalness: 0.35, clearcoat: 0.25, clearcoatRoughness: 0.35, side: DoubleSide });
    this.paint = skin.clone();
    const dark = new MeshStandardMaterial({ color: 0x24272b, bumpMap, bumpScale: 1.2, roughness: 0.5, metalness: 0.75, side: DoubleSide });
    const copper = new MeshStandardMaterial({ color: 0xa8623c, roughness: 0.32, metalness: 0.9, side: DoubleSide });
    const glass = new MeshPhysicalMaterial({ color: 0x0b1015, roughness: 0.06, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.03 });
    const add = (g: BufferGeometry, m: Material): Mesh => {
      const mesh = new Mesh(g, m);
      mesh.castShadow = mesh.receiveShadow = true;
      this.body.add(mesh);
      return mesh;
    };

    add(hull([
      [-14, 0, -0.35, 0.02, 0.02, 2], [-13.4, 0, -0.33, 0.35, 0.2, 2.1], [-11.5, 0, -0.2, 0.95, 0.55, 2.3], [-8, 0, 0, 1.65, 1.02, 2.6],
      [-3, 0, 0.1, 2.05, 1.35, 3], [2, 0, 0.12, 2.1, 1.42, 3.2], [6.5, 0, 0.1, 1.85, 1.28, 3.2], [9, 0, 0.08, 1.4, 1.02, 3], [9.4, 0, 0.08, 1.2, 0.86, 3],
    ], 56), skin);
    // Spine and keel break up the smooth body.
    add(hull([[-5, 0, 1.25, 0.05, 0.05, 3], [-4, 0, 1.4, 0.55, 0.3, 4], [6.5, 0, 1.36, 0.6, 0.36, 4], [8.4, 0, 1.1, 0.3, 0.15, 4]], 24), dark);
    add(hull([[-7, 0, -0.9, 0.05, 0.05, 3], [-5.5, 0, -1.15, 0.7, 0.3, 4], [6, 0, -1.2, 0.8, 0.36, 4], [8, 0, -0.9, 0.4, 0.15, 4]], 24), dark);
    const canopy = add(new SphereGeometry(1, 40, 20, 0, 2 * Math.PI, 0, Math.PI / 2), glass);
    canopy.scale.set(0.86, 0.8, 2.5);
    canopy.position.set(0, 0.62, -7.6);
    canopy.rotation.x = 0.07;
    const collar = add(new CylinderGeometry(1.27, 1.27, 0.35, 48, 1, true), copper);
    collar.rotation.x = Math.PI / 2;
    collar.scale.set(1.63, 1, 1.13);
    collar.position.set(0, 0.1, -2.6);

    for (const side of [-1, 1]) {
      // Swept wing, thin and tapering: ribs run outwards, so build it along z and turn it.
      const wing = add(hull([[0, 2.2, 0, 4.2, 0.26, 2.2], [3.4, 3.5, -0.1, 2.9, 0.17, 2.2], [6.2, 4.8, -0.25, 1.75, 0.1, 2.2], [6.4, 4.9, -0.25, 1.5, 0.02, 2.2]], 32), this.paint);
      wing.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      // Turning by +90 degrees sends +x to -z, so mirror the sweep on that side.
      if (side > 0) wing.scale.x = -1;
      wing.position.set(side * 1.7, -0.1, 0);

      const x = side * 4.6;
      add(hull([
        [-3.6, x, -0.2, 0.3, 0.3, 2], [-3.2, x, -0.2, 0.62, 0.62, 2], [-1, x, -0.2, 0.92, 0.92, 2.2], [4.5, x, -0.2, 1, 1, 2.3], [7.6, x, -0.2, 0.86, 0.86, 2.1], [8.4, x, -0.2, 0.7, 0.7, 2],
      ], 36), this.paint);
      for (const z of [-0.4, 4.9]) {
        const ring = add(new CylinderGeometry(1.03, 1.03, 0.22, 40, 1, true), z < 0 ? copper : dark);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(x, -0.2, z);
      }
      const bell = add(new CylinderGeometry(0.92, 0.55, 1.5, 40, 1, true), dark);
      bell.rotation.x = Math.PI / 2;
      bell.position.set(x, -0.2, 8.9);
      this.engine(x, -0.2, 9.1, 0.62, 13);
      const fin = add(hull([[0, 6, 0, 1.5, 0.09, 2.2], [2.4, 7.4, 0, 0.75, 0.05, 2.2], [2.5, 7.4, 0, 0.6, 0.01, 2.2]], 24), dark);
      // Its ribs run upwards and lean outwards; its length runs along the ship.
      const [lean, rise] = [Math.sin(0.32) * side, Math.cos(0.32)];
      fin.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(0, 0, 1), new Vector3(rise, -lean, 0), new Vector3(lean, rise, 0)));
      fin.position.set(x, 0.6, 0);
      const lamp = add(new SphereGeometry(0.09, 12, 8), this.beacon);
      lamp.position.set(side * 8.05, -0.35, 1.3);
    }
    for (const x of [-0.62, 0.62]) this.engine(x, 0.08, 9.45, 0.42, 8);

    for (const [x, z, top] of [[0, -7.6, -0.7], [-4.6, 3, -1], [4.6, 3, -1]] as const) {
      const [strut, foot] = [new Mesh(new CylinderGeometry(0.13, 0.17, 2.5 + top, 12), dark), new Mesh(new CylinderGeometry(0.42, 0.55, 0.16, 20), copper)];
      strut.position.set(x, (top - 2.5) / 2, z);
      foot.position.set(x, -2.52, z);
      for (const m of [strut, foot]) m.castShadow = m.receiveShadow = true;
      this.gear.add(strut, foot);
    }
    this.body.add(this.gear);

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.06;
    Object.assign(this.sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 90 });
    // Starlight from everywhere, so that the unlit side stays readable.
    this.scene.add(new HemisphereLight(0x9fb2cc, 0x4a4540, 0.16));
    this.scene.add(this.body, this.sun, this.sun.target, this.bounce);
  }

  private engine(x: number, y: number, z: number, radius: number, reach: number): void {
    const disc = new Mesh(new CylinderGeometry(radius, radius, 0.1, 32), this.core);
    disc.rotation.x = Math.PI / 2;
    disc.position.set(x, y, z);
    const cone = new CylinderGeometry(radius * 0.95, radius * 0.15, reach, 32, 24, true);
    cone.rotateX(-Math.PI / 2);
    cone.translate(0, 0, reach / 2);
    const flame = new Mesh(cone, this.fire);
    flame.position.set(x, y, z);
    this.flames.push(flame);
    this.body.add(disc, flame);
  }

  /**
   * @param sunward direction to the star  @param light its light here, after exposure and shadows of planets
   * @param focus middle of what should cast shadows  @param reach how far around it, m
   */
  update(sunward: Vector3, light: Vector3, thrust: number, seconds: number, focus = this.body.position, reach = 16): void {
    const top = Math.max(light.x, light.y, light.z, 1e-6);
    this.sun.color.setRGB(light.x / top, light.y / top, light.z / top);
    this.sun.intensity = top * 3.1;
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).addScaledVector(sunward, 45);
    const { camera } = this.sun.shadow;
    if (camera.right !== reach) {
      Object.assign(camera, { left: -reach, right: reach, top: reach, bottom: -reach });
      camera.updateProjectionMatrix();
    }
    const power = Math.abs(thrust);
    this.fire.uniforms.uTime!.value = seconds;
    this.fire.uniforms.uPower!.value = power;
    for (const f of this.flames) f.scale.z = 0.15 + 0.85 * power;
    this.core.emissiveIntensity = 0.04 + 5 * power;
    this.beacon.emissiveIntensity = seconds % 1.6 < 0.12 ? 14 : 0.3;
  }

  repaint(colour: string): void {
    // A little white keeps the plates and seams readable.
    this.paint.color.set(colour).lerp(new Color(0xffffff), 0.12);
  }
  copy(colour: string): ShipCopy {
    const body = this.body.clone();
    body.visible = false;
    const [paint, fire] = [this.paint.clone(), this.fire.clone()];
    paint.color.set(colour).lerp(new Color(0xffffff), 0.12);
    const flames: Mesh[] = [];
    body.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      if (o.material === this.paint) o.material = paint;
      else if (o.material === this.fire) {
        o.material = fire;
        flames.push(o);
      }
    });
    return {
      body,
      update: (thrust, seconds) => {
        fire.uniforms.uTime!.value = seconds;
        fire.uniforms.uPower!.value = Math.abs(thrust);
        for (const f of flames) f.scale.z = 0.15 + 0.85 * Math.abs(thrust);
      },
      dispose: () => {
        paint.dispose();
        fire.dispose();
      },
    };
  }

  dispose(): void {
    this.scene.traverse((o) => {
      if (o instanceof Mesh) {
        o.geometry.dispose();
        (o.material as Material).dispose();
      }
    });
    for (const t of this.textures) t.dispose();
    this.sun.dispose();
  }
}
