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
  /** Straight up (1) or down (-1), near a planet. */
  lift: number;
}
export const IDLE: Controls = { pitch: 0, yaw: 0, roll: 0, thrust: 0, brake: false, lift: 0 };

export interface Surroundings {
  positions: Vec[];
  /** km */
  starRadius: number;
  radii: number[];
  /** Height of the ground (or sea) in a direction from a planet's centre, km above its radius. */
  ground: (body: number, direction: Vec) => number;
  /** Bottom of the sea likewise, or undefined where there is no liquid. */
  bed?: (body: number, direction: Vec) => number | undefined;
}

const REACTION = 0.7;
const TURN = 0.9;
/** km from the star's or, in level flight, the ground's surface. */
const MIN_CLEARANCE = 0.008;
/** km from the ship's middle to the feet of its landing gear. */
export const GEAR = 0.0026;
const FASTEST = 0.12 * AU;

/** km/s at full throttle, this many km above the nearest surface. */
export const speedLimit = (altitude: number) => Math.min(FASTEST, Math.max(0.012, altitude * 0.4));

/** Direction straight out of the ground, slopes included, a few metres around a point. */
export function slopeAt(world: Pick<Surroundings, "ground" | "radii">, body: number, up: Vec, reach = 0.006): Vec {
  const side = unit(Math.abs(up[1]) < 0.9 ? [up[2], 0, -up[0]] : [0, -up[2], up[1]]);
  const ahead: Vec = [up[1] * side[2] - up[2] * side[1], up[2] * side[0] - up[0] * side[2], up[0] * side[1] - up[1] * side[0]];
  const step = reach / world.radii[body]!;
  const rise = (way: Vec) => (world.ground(body, unit(add(up, scale(way, step)))) - world.ground(body, unit(sub(up, scale(way, step))))) / (2 * reach);
  return unit(sub(sub(up, scale(side, rise(side))), scale(ahead, rise(ahead))));
}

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
  /** Where on that body to land, as a direction from its centre. Without it, stop at a viewpoint in space. */
  site: Vec | null = null;
  /** What to face on landing, likewise; without it, away from the star. */
  sight: Vec | null = null;
  /** km above the nearest surface, and which body that is. */
  altitude = Infinity;
  nearest = STAR;
  /** Standing on its gear. Any thrust or lift takes off again. */
  landed = false;
  /** Below the surface of a sea: then the bottom is the ground. */
  diving = false;
  /** km under the surface. */
  depth = 0;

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

  /** Roll towards level with the plane of the planets, or with the ground. */
  private level(amount: number, above: Vec = [0, 1, 0]): void {
    const f = new Vector3(...this.forward);
    const up = new Vector3(0, 1, 0).applyQuaternion(this.heading);
    const sky = new Vector3(...above);
    const want = sky.addScaledVector(f, -f.dot(sky));
    if (want.length() < 0.2) return;
    const angle = Math.atan2(up.clone().cross(want).dot(f), up.dot(want));
    this.heading.premultiply(new Quaternion().setFromAxisAngle(f, angle * amount)).normalize();
  }

  /** Turn so that the ship's back points along `up`. */
  private settle(up: Vec, amount: number): void {
    const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0).applyQuaternion(this.heading), new Vector3(...up));
    this.heading.premultiply(new Quaternion().slerp(turn, amount)).normalize();
  }

  private measure(world: Surroundings): void {
    this.altitude = Infinity;
    for (let body = STAR; body < world.positions.length; body++) {
      const at = rebase(this.place, body, world.positions).at;
      const radius = body === STAR ? world.starRadius * 1.25 : world.radii[body]!;
      let altitude = length(at) - radius;
      if (body !== STAR && altitude < radius * 0.05) {
        const d = unit(at);
        const above = altitude - world.ground(body, d);
        const bed = this.diving ? world.bed?.(body, d) : undefined;
        this.depth = bed === undefined ? 0 : Math.max(0, -above);
        altitude = bed === undefined ? above : altitude - bed;
        if (above > GEAR * 1.5 || bed === undefined) this.diving = false;
      }
      if (altitude < this.altitude) [this.altitude, this.nearest] = [altitude, body];
    }
  }

  step(dt: number, controls: Controls, world: Surroundings): void {
    const { positions } = world;
    // Always move along with the nearest body: planets race through their orbits when time runs fast.
    this.place = rebase(this.place, dominantBody(this.place, positions), positions);
    this.measure(world);
    const ease = 1 - Math.exp(-dt / REACTION);
    const solid = this.nearest !== STAR;
    const up = unit(rebase(this.place, this.nearest, positions).at);
    // Standing on a sea, down means under.
    if (this.landed && !this.diving && controls.lift < 0 && solid && world.bed?.(this.nearest, up) !== undefined) {
      this.diving = true;
      this.landed = false;
      this.place = { body: this.place.body, at: add(this.place.at, scale(up, -0.004)) };
      this.measure(world);
    }
    if (this.landed) {
      if (this.autopilot === null && controls.lift <= 0 && controls.thrust <= 0) {
        this.velocity = [0, 0, 0];
        this.throttle = 0;
        this.spin.set(0, 0, 0);
        this.settle(slopeAt(world, this.nearest, up), 1 - Math.exp(-dt * 4));
        return;
      }
      this.landed = false;
      this.place = { body: this.place.body, at: add(this.place.at, scale(up, 0.001)) };
    }
    // Opening the throttle on the ground lifts off first.
    const lift = !solid ? 0 : controls.lift || Number(controls.thrust > 0 && this.altitude < 0.015);

    if (controls.pitch || controls.yaw || controls.roll || controls.thrust || controls.brake || controls.lift) this.autopilot = this.site = null;
    const limit = Math.min(speedLimit(Math.max(0, this.altitude)), this.diving ? 0.02 + 0.25 * Math.min(this.altitude, this.depth) : Infinity);
    let wanted: Vec;
    if (this.autopilot !== null) wanted = this.steer(dt, this.autopilot, world);
    else {
      this.throttle = Math.min(1, Math.max(-0.3, this.throttle + controls.thrust * dt * 0.6));
      if (controls.brake) this.throttle *= Math.exp(-dt * 6);
      if (Math.abs(this.throttle) < 0.004 && !controls.thrust) this.throttle = 0;
      this.spin.lerp(new Vector3(controls.pitch, controls.yaw, controls.roll * 1.6), 1 - Math.exp(-dt * 5));
      const turn = this.spin.clone().multiplyScalar(TURN * dt);
      this.heading.multiply(new Quaternion(turn.x / 2, turn.y / 2, turn.z / 2, 1)).normalize();
      wanted = add(scale(this.forward, this.throttle * limit), scale(up, lift * limit * 0.6));
      // Coming down, the ship levels itself for its gear.
      if (lift < 0 && this.altitude < 0.5) this.settle(up, 1 - Math.exp(-dt * 1.5));
    }

    this.velocity = add(this.velocity, scale(sub(wanted, this.velocity), ease));
    // Near a surface the limit falls quickly; never let inertia carry the ship through it.
    const cap = limit * 1.3;
    if (this.speed > cap) this.velocity = scale(this.velocity, cap / this.speed);
    this.place = { body: this.place.body, at: add(this.place.at, scale(this.velocity, dt)) };

    this.measure(world);
    // Fast level flight keeps clear of the ground; coming down on purpose reaches it.
    const landing = solid && lift <= 0 && (lift < 0 || this.site !== null || this.throttle < 0.05 || dot(this.forward, up) < -0.25);
    const clearance = landing ? GEAR : MIN_CLEARANCE;
    if (this.altitude < clearance) {
      const at = rebase(this.place, this.nearest, positions).at;
      const out = unit(at);
      const sinking = dot(this.velocity, out);
      // Rise gently from low to level flight, but never stay below the ground.
      const rise = Math.max(GEAR - this.altitude, Math.min(clearance - this.altitude, dt * 0.02));
      this.place = rebase({ body: this.nearest, at: add(at, scale(out, rise)) }, this.place.body, positions);
      if (sinking < 0) this.velocity = sub(this.velocity, scale(out, sinking));
      this.altitude += rise;
      if (landing && sinking <= 0) {
        this.landed = true;
        this.velocity = [0, 0, 0];
        this.throttle = 0;
        this.autopilot = this.site = null;
      }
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
    // To land, first fly to a point high above the site, then come straight down.
    const { site } = this;
    const descending = site !== null && this.place.body === target && dot(unit(this.place.at), site) > 0.9995;
    const goal: Place = {
      body: target, at: !site ? view : scale(site, descending ? radius + world.ground(target, site) + GEAR / 2 : 1.6 * radius),
    };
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
      // Low above that same world, the way round starts upwards; anything else would press the ship to the ground.
      if (body === this.nearest && this.altitude < r * 0.3) {
        const up = unit(scale(to, -1));
        aim = unit(add(sub(aim, scale(up, dot(aim, up))), scale(up, 0.6)));
      }
    }
    const arrived = !site && left < radius * 0.02;
    // On the last stretch, turn from the direction of travel to the sight itself.
    let sight = unit(offset(this.place, { body: target, at: [0, 0, 0] }, positions));
    let near = Math.min(1, Math.max(0, 1 - left / (radius * 6)));
    if (descending) {
      // Low down, look along the ground with the star behind, or at what is worth seeing.
      const away = this.sight ? scale(sub(this.sight, site), -1) : sunward;
      const level = unit(sub(away, scale(site, dot(away, site))));
      sight = unit(add(scale(level, -1), scale(site, -0.12 * length(level))));
      near = Math.min(1, Math.max(0, 1 - left / 40));
    }
    this.face(unit(add(scale(aim, 1 - near), scale(sight, near))), 1 - Math.exp(-dt * 1.8));
    this.level(1 - Math.exp(-dt * 1.2), descending ? site : undefined);
    this.spin.multiplyScalar(Math.exp(-dt * 4));
    const lined = Math.max(0, dot(this.forward, aim)) ** 4;
    this.throttle = Math.min(1, this.throttle + dt * 0.7);
    const speed = Math.min(speedLimit(Math.max(0, this.altitude)), Math.max(left * 0.55, 0.004)) * Math.max(near, lined);
    if (arrived) {
      this.autopilot = null;
      this.throttle = 0;
    }
    // Slide along the planned path even while the nose already turns to the planet.
    return scale(aim, speed * this.throttle);
  }
}
