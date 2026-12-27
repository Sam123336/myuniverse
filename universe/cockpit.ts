/** The view from the pilot's seat: canopy frame, dashboard with working screens, stick and throttle. Metres, eye at zero. */
import {
  BoxGeometry, CanvasTexture, Color, CylinderGeometry, DirectionalLight, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, PointLight, Quaternion, Scene, SphereGeometry, SRGBColorSpace, Vector3,
  type BufferGeometry, type Texture,
} from "three";
import { both, join, part, tube } from "./shapes.ts";

const [DARK, GREY, LIGHT, RED, AMBER] = [0x1b1e22, 0x3a3f45, 0x82888e, 0xc8382a, 0xffb454];
const box = (w: number, h: number, d: number, x: number, y: number, z: number, paint: number, tilt = 0) => part(new BoxGeometry(w, h, d).rotateX(tilt).translate(x, y, z), paint);

export interface Readings {
  speed: string;
  height: string;
  place: string;
  throttle: number;
  /** Local up, in the ship's own axes. */
  up: Vector3;
  /** Direction to the target in the ship's own axes, and its name and distance. */
  target: { to: Vector3; name: string; range: string } | null;
  /** Planets: share of the farthest orbit, angle, and whether chosen. */
  map: { r: number; angle: number; chosen: boolean }[];
  /** The ship on that map. */
  here: { r: number; angle: number };
}

export class Cockpit {
  readonly scene = new Scene();
  private readonly root = new Group();
  private readonly stick = new Group();
  private readonly lever = new Group();
  private readonly sun = new DirectionalLight(0xffffff, 1);
  private readonly sky = new HemisphereLight(0xbcd0ea, 0x5a4c40, 1.5);
  private readonly screens: { g: CanvasRenderingContext2D; texture: CanvasTexture }[] = [];
  private drawn = -1;

  constructor(colour: string) {
    const nose = new Color(colour).getHex();
    const metal = new MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35, envMapIntensity: 0.25 });
    const add = (to: Group, g: BufferGeometry, material: MeshStandardMaterial | MeshBasicMaterial = metal) => {
      const mesh = new Mesh(g, material);
      to.add(mesh);
      return mesh;
    };
    add(this.root, join([
      // Dashboard with a padded brow, and the wall below it.
      tube([[-0.98, -0.44, -0.62, 0.05, 0.05], [-0.6, -0.36, -0.9, 0.055, 0.07], [0, -0.33, -1, 0.055, 0.08], [0.6, -0.36, -0.9, 0.055, 0.07], [0.98, -0.44, -0.62, 0.05, 0.05]], DARK, undefined, 16, 8),
      box(1.5, 0.42, 0.08, 0, -0.62, -0.93, GREY, -0.42), box(1.9, 0.5, 0.05, 0, -0.98, -0.8, DARK), box(2.2, 0.04, 2.6, 0, -1.2, 0.1, DARK),
      // The canopy: two rails that meet at the nose, and hoops across.
      ...both((s) => [
        tube([[s * 0.14, -0.3, -1.75, 0.025], [s * 0.62, 0.12, -1.15, 0.03], [s * 0.82, 0.38, -0.4, 0.034], [s * 0.84, 0.44, 0.5, 0.036]], GREY, undefined, 10, 8),
        tube([[s * 0.2, -0.4, -1.8, 0.03], [s * 0.85, -0.36, -1.02, 0.045], [s * 1.02, -0.3, -0.3, 0.05], [s * 1.04, -0.28, 0.6, 0.05]], GREY, undefined, 10, 8),
        // Side consoles with switches.
        box(0.3, 0.42, 1.3, s * 0.9, -0.72, 0, GREY), box(0.27, 0.02, 1.2, s * 0.9, -0.5, 0, DARK),
        ...Array.from({ length: 14 }, (_, i) => box(0.022, 0.03, 0.022, s * (0.82 + 0.055 * (i % 4)), -0.485, -0.48 + 0.09 * Math.floor(i / 4), [LIGHT, RED, LIGHT, AMBER][(i * 7 + (s > 0 ? 1 : 0)) % 4]!, 0.3)),
        // Knees of the suit, just in view.
        tube([[s * 0.16, -0.95, 0.15, 0.1], [s * 0.2, -0.74, -0.3, 0.095, 0.1], [s * 0.2, -0.76, -0.46, 0.085], [s * 0.19, -1.1, -0.6, 0.075]], 0xe6e3dc, undefined, 14, 5),
      ]),
      tube([[-0.84, 0.4, -0.3, 0.03], [-0.55, 0.68, -0.32, 0.03], [0, 0.78, -0.33, 0.03], [0.55, 0.68, -0.32, 0.03], [0.84, 0.4, -0.3, 0.03]], GREY, undefined, 10, 8),
      tube([[-0.5, 0.03, -1.3, 0.022], [-0.26, 0.24, -1.3, 0.022], [0, 0.31, -1.3, 0.022], [0.26, 0.24, -1.3, 0.022], [0.5, 0.03, -1.3, 0.022]], GREY, undefined, 10, 8),
      // The ship's nose ahead.
      tube([[0, -0.86, -1.7, 0.9, 0.36], [0, -0.95, -3.4, 0.72, 0.32], [0, -1.1, -5.2, 0.4, 0.2], [0, -1.2, -6.6, 0.03, 0.02]], (x, _y, z) => (Math.abs(x) < 0.12 || (z < -4.2 && z > -4.6) ? nose : 0xc9c6bf), undefined, 28, 8),
      // Overhead panel.
      box(0.5, 0.05, 0.3, 0, 0.72, 0.02, DARK, 0.2), ...Array.from({ length: 10 }, (_, i) => box(0.026, 0.02, 0.026, -0.18 + 0.09 * (i % 5), 0.69, -0.04 + 0.09 * Math.floor(i / 5), i % 3 ? LIGHT : AMBER)),
    ]));
    for (const [i, [x, w, turn]] of ([[-0.41, 0.34, 0.3], [0, 0.38, 0], [0.41, 0.34, -0.3]] as const).entries()) {
      const canvas = Object.assign(document.createElement("canvas"), { width: 512, height: 320 });
      const texture = new CanvasTexture(canvas);
      texture.colorSpace = SRGBColorSpace;
      this.screens.push({ g: canvas.getContext("2d")!, texture });
      const screen = add(this.root, new PlaneGeometry(w, w * 0.625), new MeshBasicMaterial({ map: texture }));
      screen.rotation.set(-0.42, turn, 0, "YXZ");
      screen.position.set(x, -0.485, i === 1 ? -0.88 : -0.83);
      const rim = add(this.root, box(w + 0.035, w * 0.625 + 0.035, 0.03, 0, 0, 0, DARK));
      rim.rotation.copy(screen.rotation);
      rim.position.copy(screen.position).add(new Vector3(0, 0, -0.02).applyEuler(screen.rotation));
    }
    add(this.stick, join([
      tube([[0, 0, 0, 0.02], [0, 0.16, 0, 0.018], [0, 0.2, 0.01, 0.026], [0, 0.31, -0.01, 0.024], [0, 0.34, -0.02, 0.03, 0.02]], (_x, y) => (y > 0.18 ? DARK : LIGHT), undefined, 14, 4), part(new SphereGeometry(0.01, 10, 8).translate(0, 0.345, -0.03), RED),
      // A gloved hand around it.
      ...Array.from({ length: 4 }, (_, i) => tube([[0.035, 0.295 - i * 0.027, 0.02, 0.013], [0.028, 0.295 - i * 0.027, -0.03, 0.013], [-0.012, 0.293 - i * 0.027, -0.045, 0.013], [-0.034, 0.291 - i * 0.027, -0.02, 0.011]], 0x4a4e53, undefined, 8, 3)),
      tube([[0.03, 0.25, 0.02, 0.04, 0.05], [0.05, 0.22, 0.09, 0.045], [0.08, 0.16, 0.2, 0.05], [0.14, 0.04, 0.44, 0.07]], (_x, _y, z) => (z < 0.13 ? 0x4a4e53 : 0xe6e3dc), undefined, 14, 4),
    ]));
    this.stick.position.set(0.02, -0.98, -0.42);
    this.stick.scale.setScalar(1.15);
    add(this.lever, join([box(0.02, 0.18, 0.03, 0, 0.09, 0, LIGHT), part(new CylinderGeometry(0.025, 0.025, 0.11, 14).rotateZ(Math.PI / 2).translate(0, 0.19, 0), RED)]));
    this.lever.position.set(-0.76, -0.5, -0.25);
    const lamp = new PointLight(0xffb878, 0.7, 3);
    lamp.position.set(0, 0.5, 0.1);
    this.root.add(this.stick, this.lever, lamp);
    // Sit a little lower, so that the screens are in view with eyes ahead.
    for (const part of this.root.children) part.position.y += 0.1;
    this.scene.add(this.root, this.sun, this.sun.target, this.sky);
  }

  /** @param sunward to the star  @param light its light, after exposure */
  update(heading: Quaternion, sunward: Vector3, light: Vector3, environment: Texture | null, input: { pitch: number; yaw: number; roll: number }, r: Readings, seconds: number, dt: number): void {
    this.root.quaternion.copy(heading);
    this.scene.environment = environment;
    this.scene.environmentIntensity = 2;
    const top = Math.max(light.x, light.y, light.z, 1e-6);
    this.sun.color.setRGB(light.x / top, light.y / top, light.z / top);
    this.sun.intensity = top * 2;
    this.sun.position.copy(sunward).multiplyScalar(10);
    this.sky.position.copy(new Vector3(0, 1, 0).applyQuaternion(heading));
    const ease = 1 - Math.exp(-dt * 10);
    this.stick.rotation.x += (input.pitch * 0.25 - this.stick.rotation.x) * ease;
    this.stick.rotation.z += ((input.yaw * 0.8 + input.roll * 0.5) * 0.28 - this.stick.rotation.z) * ease;
    this.lever.rotation.x += (0.5 - r.throttle * 1.1 - this.lever.rotation.x) * ease;
    if (seconds - this.drawn < 0.12) return;
    this.drawn = seconds;
    this.paint(r);
  }

  private paint(r: Readings): void {
    const [left, middle, right] = this.screens as [(typeof this.screens)[0], (typeof this.screens)[0], (typeof this.screens)[0]];
    const text = (g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, colour = "#d8ecf5", align: CanvasTextAlign = "left") => {
      Object.assign(g, { font: `500 ${size}px Barlow, sans-serif`, fillStyle: colour, textAlign: align });
      g.fillText(s, x, y, 480);
    };
    for (const { g } of this.screens) {
      g.fillStyle = "#06141c";
      g.fillRect(0, 0, 512, 320);
    }
    {
      const { g } = left;
      text(g, "SPEED", 24, 44, 24, "#6f9fb3");
      text(g, r.speed, 24, 106, 62);
      text(g, "HEIGHT", 24, 158, 24, "#6f9fb3");
      text(g, r.height, 24, 206, 44);
      text(g, r.place, 24, 246, 26, "#6f9fb3");
      g.fillStyle = "#17323f";
      g.fillRect(24, 272, 464, 22);
      g.fillStyle = r.throttle < 0 ? "#ff7a5c" : "#ffb454";
      g.fillRect(24, 272, 464 * Math.min(1, Math.abs(r.throttle)), 22);
    }
    {
      // Horizon: roll and pitch against the ground below.
      const { g } = middle;
      const { up } = r;
      g.save();
      g.beginPath();
      g.rect(0, 0, 512, 320);
      g.clip();
      g.translate(256, 160);
      g.rotate(-Math.atan2(up.x, up.y));
      const pitch = Math.asin(Math.max(-1, Math.min(1, -up.z))) * 230;
      g.fillStyle = "#1d4d74";
      g.fillRect(-500, -900 - pitch, 1000, 900);
      g.fillStyle = "#5b4128";
      g.fillRect(-500, -pitch, 1000, 900);
      g.fillStyle = "#e8f4fa";
      for (let i = -8; i <= 8; i++) g.fillRect(i ? -34 : -500, -pitch + i * 40 - 1, i ? 68 : 1000, i ? 2 : 3);
      g.restore();
      g.strokeStyle = "#ffb454";
      g.lineWidth = 5;
      g.beginPath();
      for (const s of [-1, 1]) g.moveTo(256 + s * 90, 160), g.lineTo(256 + s * 36, 160), g.lineTo(256 + s * 24, 174);
      g.stroke();
      if (r.target) {
        // The dot is where the target is: steer it to the middle.
        const { to } = r.target;
        const off = Math.acos(Math.max(-1, Math.min(1, -to.z)));
        const k = (Math.min(1, off / 1.4) * 135) / Math.max(1e-6, Math.hypot(to.x, to.y));
        g.fillStyle = "#5cc8ff";
        g.beginPath();
        g.arc(256 + to.x * k, 160 - to.y * k, 11, 0, 7);
        g.fill();
        text(g, `${r.target.name}  ${r.target.range}`, 256, 306, 26, "#bfe8ff", "center");
      }
    }
    {
      const { g } = right;
      g.strokeStyle = "#21485a";
      g.lineWidth = 2;
      const [cx, cy, size] = [256, 160, 142];
      const dot = (p: { r: number; angle: number }, radius: number, colour: string) => {
        g.fillStyle = colour;
        g.beginPath();
        g.arc(cx + Math.cos(p.angle) * p.r * size, cy + Math.sin(p.angle) * p.r * size, radius, 0, 7);
        g.fill();
      };
      for (const p of r.map) {
        g.beginPath();
        g.arc(cx, cy, p.r * size, 0, 7);
        g.stroke();
      }
      dot({ r: 0, angle: 0 }, 9, "#ffe6a8");
      for (const p of r.map) dot(p, p.chosen ? 9 : 6, p.chosen ? "#5cc8ff" : "#8fb3c2");
      dot(r.here, 5, "#ffb454");
      text(g, "SYSTEM", 20, 38, 24, "#6f9fb3");
    }
    for (const { texture } of this.screens) texture.needsUpdate = true;
  }
}
