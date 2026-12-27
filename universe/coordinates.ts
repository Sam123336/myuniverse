/**
 * Where things are. Three levels, so that no number ever has to hold both a galaxy and a ship:
 *
 *   universe   light years, for other stars (sky.ts)
 *   system     km from the star, for planets
 *   local      km from the centre of one body: the ship and cameras
 *
 * All of it is in 64-bit numbers. The graphics card only sees 32-bit offsets from the camera, which is
 * a floating origin that moves every frame.
 */
import type { Orbit, Star } from "../src/index.ts";
import { positionOf } from "../src/system.ts";

export type Vec = [number, number, number];
export const AU = 149_597_870.7;
export const LIGHT_YEAR = 9.4607e12;

/** The star is body -1. Planets are numbered as in the simulation. */
export const STAR = -1;
export interface Place {
  body: number;
  /** km from the centre of that body. */
  at: Vec;
}

export const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const length = (a: Vec) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: Vec): Vec => scale(a, 1 / (length(a) || 1));

/** Planets' positions around the star, in km. The orbital plane is horizontal. */
export function systemPositions(star: Star, orbits: Orbit[], time: number): Vec[] {
  return orbits.map((orbit) => {
    const { x, y } = positionOf(star, orbit, time);
    return [x * AU, 0, -y * AU];
  });
}

const centre = (body: number, positions: Vec[]): Vec => (body === STAR ? [0, 0, 0] : positions[body]!);

/** Offset from one place to another. Exact to a fraction of a millimetre if both share a body. */
export function offset(from: Place, to: Place, positions: Vec[]): Vec {
  const apart = sub(to.at, from.at);
  return from.body === to.body ? apart : add(apart, sub(centre(to.body, positions), centre(from.body, positions)));
}

/** Describe the same point from another body. Nothing moves. */
export const rebase = (place: Place, body: number, positions: Vec[]): Place =>
  body === place.body ? place : { body, at: offset({ body, at: [0, 0, 0] }, place, positions) };

/** The body a traveller should move along with: the nearest, but only once it is clearly nearer. */
export function dominantBody(place: Place, positions: Vec[]): number {
  let best = place.body;
  let distance = length(place.at) * 0.8;
  for (let body = STAR; body < positions.length; body++) {
    if (body === place.body) continue;
    const d = length(rebase(place, body, positions).at);
    if (d < distance) [best, distance] = [body, d];
  }
  return best;
}
