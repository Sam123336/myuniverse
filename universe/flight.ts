/**
 * Flying. Used for the ship and for the free camera. Speed is limited by the distance to the nearest
 * surface, so the same throttle crosses a solar system and skims a coastline, with nothing in between to
 * switch. Cruising is far faster than light: that is a rule of the game, not physics.
 */
import { Quaternion, Vector3 } from "three";
import { add, AU, dominantBody, dot, length, offset, rebase, scale, STAR, sub, unit, type Place, type Vec } from "./coordinates.ts";

export interface Controls {
  /** -1..1 each. */
  pitch: number;
  yaw: number;
  roll: number;
  /** Change of throttle. */
  thrust: number;
  brake: boolean;
}
export const IDLE: Controls = { pitch: 0, yaw: 0, roll: 0, thrust: 0, brake: false };

export interface Surroundings {
  positions: Vec[];
  /** km */
  starRadius: number;
  radii: number[];
  /** Height of the ground (or sea) in a direction from a planet's centre, km above its radius. */
  ground: (body: number, direction: Vec) => number;
}

const REACTION = 0.7;
const TURN = 0.9;
const MIN_CLEARANCE = 0.25;
const FASTEST = 0.12 * AU;

/** km/s at full throttle, this many km above the nearest surface. */
export const speedLimit = (altitude: number) => Math.min(FASTEST, Math.max(0.25, altitude * 0.4));

export class Flight {
  place: Place;
  /** km/s relative to the body it moves along with. */
  velocity: Vec = [0, 0, 0];
  heading = new Quaternion();
  throttle = 0;
  /** Smoothed turning rates, for banking and inertia. */
  spin = new Vector3();
  /** Body to fly to by itself. */
  autopilot: number | null = null;
  /** km above the nearest surface, and which body that is. */
  altitude = Infinity;
  nearest = STAR;

  constructor(place: Place) {
    this.place = place;
  }

  get speed() {
    return length(this.velocity);
  }
  get forward(): Vec {
    return new Vector3(0, 0, -1).applyQuaternion(this.heading).toArray();
  }

  face(direction: Vec, amount = 1): void {
    const now = new Vector3(0, 0, -1).applyQuaternion(this.heading);
    const turn = new Quaternion().setFromUnitVectors(now, new Vector3(...unit(direction)));
    this.heading.premultiply(new Quaternion().slerp(turn, amount)).normalize();
  }

  /** Roll towards level with the plane of the planets. */
  private level(amount: number): void {
    const f = new Vector3(...this.forward);
    const up = new Vector3(0, 1, 0).applyQuaternion(this.heading);
    const want = new Vector3(0, 1, 0).addScaledVector(f, -f.y);
    if (want.length() < 0.2) return;
    const angle = Math.atan2(up.clone().cross(want).dot(f), up.dot(want));
    this.heading.premultiply(new Quaternion().setFromAxisAngle(f, angle * amount)).normalize();
  }

  private measure(world: Surroundings): void {
    this.altitude = Infinity;
    for (let body = STAR; body < world.positions.length; body++) {
      const at = rebase(this.place, body, world.positions).at;
      const radius = body === STAR ? world.starRadius * 1.25 : world.radii[body]!;
      let altitude = length(at) - radius;
      if (body !== STAR && altitude < radius * 0.05) altitude -= world.ground(body, unit(at));
      if (altitude < this.altitude) [this.altitude, this.nearest] = [altitude, body];
    }
  }

  step(dt: number, controls: Controls, world: Surroundings): void {
    const { positions } = world;
    // Always move along with the nearest body: planets race through their orbits when time runs fast.
    this.place = rebase(this.place, dominantBody(this.place, positions), positions);
    this.measure(world);
    const ease = 1 - Math.exp(-dt / REACTION);

    if (controls.pitch || controls.yaw || controls.roll || controls.thrust || controls.brake) this.autopilot = null;
    const limit = speedLimit(Math.max(0, this.altitude));
    let wanted: Vec;
    if (this.autopilot !== null) wanted = this.steer(dt, this.autopilot, world);
    else {
      this.throttle = Math.min(1, Math.max(-0.3, this.throttle + controls.thrust * dt * 0.6));
      if (controls.brake) this.throttle *= Math.exp(-dt * 6);
      if (Math.abs(this.throttle) < 0.004 && !controls.thrust) this.throttle = 0;
      this.spin.lerp(new Vector3(controls.pitch, controls.yaw, controls.roll * 1.6), 1 - Math.exp(-dt * 5));
      const turn = this.spin.clone().multiplyScalar(TURN * dt);
      this.heading.multiply(new Quaternion(turn.x / 2, turn.y / 2, turn.z / 2, 1)).normalize();
      wanted = scale(this.forward, this.throttle * limit);
    }

    this.velocity = add(this.velocity, scale(sub(wanted, this.velocity), ease));
    // Near a surface the limit falls quickly; never let inertia carry the ship through it.
    const cap = limit * 1.3;
    if (this.speed > cap) this.velocity = scale(this.velocity, cap / this.speed);
    this.place = { body: this.place.body, at: add(this.place.at, scale(this.velocity, dt)) };

    this.measure(world);
    if (this.altitude < MIN_CLEARANCE) {
      const at = rebase(this.place, this.nearest, positions).at;
      const up = unit(at);
      this.place = rebase({ body: this.nearest, at: add(at, scale(up, MIN_CLEARANCE - this.altitude)) }, this.place.body, positions);
      const sinking = dot(this.velocity, up);
      if (sinking < 0) this.velocity = sub(this.velocity, scale(up, sinking));
      this.altitude = MIN_CLEARANCE;
    }
  }

  /** Fly to a viewpoint above the sunlit side of a body, around anything in the way. Returns the velocity to aim for. */
  private steer(dt: number, target: number, world: Surroundings): Vec {
    const { positions } = world;
    const radius = target === STAR ? world.starRadius : world.radii[target]!;
    const sunward = target === STAR ? unit(this.place.at) : unit(scale(positions[target]!, -1));
    // A little to the side and above, so that day, night and the edge of the air are all in view.
    const side: Vec = [-sunward[2], 0, sunward[0]];
    const view = target === STAR ? scale(sunward, 5 * radius)
      : scale(unit(add(add(scale(sunward, 0.75), scale(side, 0.62)), [0, 0.28, 0])), 2.9 * radius);
    const goal: Place = { body: target, at: view };
    const way = offset(this.place, goal, positions);
    const left = length(way);

    let aim = unit(way);
    for (let body = STAR; body < positions.length; body++) {
      const r = (body === STAR ? world.starRadius * 1.6 : world.radii[body]!) * 1.5;
      const to = offset(this.place, { body, at: [0, 0, 0] }, positions);
      const along = dot(to, aim);
      if (along <= 0 || along > left) continue;
      const miss = sub(scale(aim, along), to);
      if (length(miss) >= r) continue;
      const out = length(miss) > r * 1e-3 ? unit(miss) : ([0, 1, 0] as Vec);
      aim = unit(add(to, scale(out, r * 1.5)));
    }
    const arrived = left < radius * 0.02;
    // On the last stretch, turn from the direction of travel to the sight itself.
    const sight = unit(offset(this.place, { body: target, at: [0, 0, 0] }, positions));
    const near = Math.min(1, Math.max(0, 1 - left / (radius * 6)));
    this.face(unit(add(scale(aim, 1 - near), scale(sight, near))), 1 - Math.exp(-dt * 1.8));
    this.level(1 - Math.exp(-dt * 1.2));
    this.spin.multiplyScalar(Math.exp(-dt * 4));
    const lined = Math.max(0, dot(this.forward, aim)) ** 4;
    this.throttle = Math.min(1, this.throttle + dt * 0.7);
    const speed = Math.min(speedLimit(Math.max(0, this.altitude)), left * 0.55) * Math.max(near, lined);
    if (arrived) {
      this.autopilot = null;
      this.throttle = 0;
    }
    // Slide along the planned path even while the nose already turns to the planet.
    return scale(aim, speed * this.throttle);
  }
}
