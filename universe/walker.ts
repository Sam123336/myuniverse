/** Someone on foot: walking, running, jumping, swimming, under the planet's own gravity. Units: metres, except `place`. */
import { add, dot, length, scale, sub, unit, type Place, type Vec } from "./coordinates.ts";

export interface Steps {
  /** -1..1 each, as seen by the camera. */
  ahead: number;
  right: number;
  run: boolean;
  /** Held: jump, then jetpack. */
  jump: boolean;
  /** 0..1, downwards in a liquid. */
  dive: number;
  /** Up or down in which the camera looks, -1..1: a diver swims where they look. */
  tilt: number;
}
export interface Ground {
  /** km */
  radius: number;
  /** Height above that radius in a direction, km. The surface of the sea counts as ground. */
  height: (direction: Vec) => number;
  /** Deep, liquid water there. */
  water: (direction: Vec) => boolean;
  /** Bottom of the sea, km above the radius; the ground elsewhere. */
  bed: (direction: Vec) => number;
  /** Earth = 1. */
  gravity: number;
  /** Where one has to be so as not to stand inside something. */
  clear?: (at: Vec) => Vec;
  /** Top of what one could stand on there, km from the centre, or 0. */
  stand?: (at: Vec) => number;
}

const WALK = 3.2;
const RUN = 11;
/** How deep a swimmer hangs in the water. */
const DRAUGHT = 1.15;
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const flat = (v: Vec, up: Vec): Vec => unit(sub(v, scale(up, dot(v, up))));

export class Walker {
  place: Place;
  /** Along the ground, and up. */
  speed = 0;
  rise = 0;
  /** Where the body and where the camera look, both along the ground. */
  facing: Vec;
  gaze: Vec;
  grounded = true;
  swimming = false;
  flying = false;
  /** Metres of liquid above the feet. */
  depth = 0;
  /** Metres to the bottom. */
  clear = 0;
  /** At the wheel of a vehicle: fast, on the ground, and not into the sea. */
  riding = false;
  /** On the back of an animal instead: how fast it walks and runs, m/s, and how high one sits, m. */
  mount: { walk: number; run: number; seat: number } | null = null;
  /** Distance walked, for the swing of the legs. */
  walked = 0;

  constructor(place: Place, gaze: Vec) {
    this.place = place;
    this.gaze = this.facing = flat(gaze, unit(place.at));
  }
  get up(): Vec {
    return unit(this.place.at);
  }

  /** Turn the camera around, in radians to the left. */
  turn(angle: number): void {
    const { up } = this;
    this.gaze = flat(add(scale(this.gaze, Math.cos(angle)), scale(cross(up, this.gaze), Math.sin(angle))), up);
  }

  step(dt: number, steps: Steps, ground: Ground): void {
    let { up } = this;
    const right = cross(this.gaze, up);
    const wish = add(scale(this.gaze, steps.ahead), scale(right, steps.right));
    const push = Math.min(1, length(wish));
    this.swimming = ground.water(up);
    this.depth = 0;
    const top = this.mount ? this.mount[steps.run ? "run" : "walk"] : this.riding ? (steps.run ? 30 : 13) : (this.swimming ? 0.5 : 1) * (steps.run ? RUN : WALK) * (this.flying ? 1.4 : 1);
    this.speed += (push * top - this.speed) * (1 - Math.exp(-dt * (this.riding ? 1.2 : this.grounded ? 9 : 2.5)));
    if (push > 0.05) {
      // Straight behind there is no nearer side to turn to, so begin with a quarter turn.
      const to = dot(unit(wish), this.facing) < -0.95 ? cross(up, this.facing) : unit(wish);
      this.facing = flat(add(this.facing, scale(sub(to, this.facing), 1 - Math.exp(-dt * (this.riding ? 2.5 : 10)))), up);
    }

    const from = this.height(ground);
    const start = this.place.at;
    let at = add(start, scale(this.facing, (this.speed * dt) / 1000));
    if (this.riding && ground.water(unit(at)) && !ground.water(up)) at = start;
    at = ground.clear?.(at) ?? at;
    // Held up by something, legs and wheels slow down too.
    const got = dot(sub(at, start), this.facing) * 1000;
    if (got < this.speed * dt * 0.9) this.speed = Math.max(0, Math.min(this.speed, got / dt + 0.4));
    this.place = { body: this.place.body, at };
    up = this.up;
    [this.facing, this.gaze] = [flat(this.facing, up), flat(this.gaze, up)];
    this.walked += this.speed * dt;

    if (this.swimming && !this.flying && this.dive(dt, steps, ground, push)) return;
    const pull = 9.81 * ground.gravity;
    const wasGrounded = this.grounded;
    if (steps.jump && wasGrounded && (!this.riding || this.mount)) this.rise = this.mount ? 5 : 3.4;
    this.flying = steps.jump && !this.riding && !wasGrounded && (this.flying || this.rise < 2);
    if (this.flying) this.rise = Math.min(9, this.rise + 9 * dt);
    else this.rise -= pull * dt;
    let height = this.height(ground);
    // Follow the ground downhill instead of hopping off every bump.
    if (wasGrounded && this.rise <= 0 && height < 0.6 && height > from - 1) height = 0;
    height += this.rise * dt;
    this.grounded = height <= 0;
    if (this.grounded) [height, this.rise] = [0, 0];
    this.place = { body: this.place.body, at: scale(up, ground.radius + this.floor(ground, up) + height / 1000) };
  }

  /** Under the surface, thrusters carry the suit where it wants to go. False when it floats at the top. */
  private dive(dt: number, steps: Steps, ground: Ground, push: number): boolean {
    const { up } = this;
    const top = ground.radius + this.floor(ground, up);
    const bottom = ground.radius + ground.bed(up);
    const now = (length(this.place.at) - top) * 1000;
    this.depth = Math.max(0, (ground.radius + ground.height(up) - length(this.place.at)) * 1000);
    this.clear = Math.max(0, (length(this.place.at) - bottom) * 1000);
    if (now > 0.05 || (now > -0.02 && steps.dive <= 0)) return false;
    const wish = Math.min(1, Math.max(-1, Number(steps.jump) - steps.dive + (now < -0.3 ? push * steps.tilt * Math.sign(steps.ahead || 1) : 0)));
    // The more room, the faster: the deepest trench is some seconds away, not an hour.
    const room = wish > 0 ? -now : this.clear;
    this.rise += (wish * Math.min(300, (steps.run ? 7 : 3) + 0.35 * room) - this.rise) * (1 - Math.exp(-dt * 3));
    const next = Math.min(0, Math.max((bottom - top) * 1000, now + this.rise * dt));
    if (next === 0) this.rise = 0;
    this.grounded = next === 0;
    this.place = { body: this.place.body, at: scale(up, top + next / 1000) };
    return true;
  }

  private floor(ground: Ground, up: Vec): number {
    if (this.swimming) return Math.max(ground.bed(up), ground.height(up) - DRAUGHT / 1000);
    return Math.max(ground.height(up), this.riding ? 0 : (ground.stand?.(this.place.at) ?? 0) - ground.radius);
  }
  /** Metres above the ground. */
  height(ground: Ground): number {
    const { up } = this;
    return (length(this.place.at) - ground.radius - this.floor(ground, up)) * 1000;
  }
}
