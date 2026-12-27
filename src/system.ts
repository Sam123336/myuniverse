/**
 * Star System Engine: planets on orbits around a star, and life that travels between them.
 *
 * Orbits are exact two-body ellipses (Kepler). Planets do not pull on each other. Every planet is an
 * ordinary World with `physics`; the system changes its starlight and carries living things across.
 */
import { changeRegion, getRegion } from "./environment.ts";
import { registerSpecies } from "./evolution.ts";
import { createLivingWorld, type GeneratorOptions } from "./generator.ts";
import { bodyEnergy, distance, domainOf, DOMAINS } from "./genome.ts";
import { step } from "./index.ts";
import { settle } from "./origin.ts";
import { SECONDS_PER_CYCLE, updateSupply } from "./physics.ts";
import { poisson, random, type RandomState } from "./rng.ts";
import type { Config, Genome, Species, World } from "./types.ts";

export const CYCLES_PER_YEAR = 31_557_600 / SECONDS_PER_CYCLE;
/** Sunlight at 1 AU averaged over a whole globe: 1361 / 4 W/m2, in energy units per cycle. */
const SUNLIGHT = 34025;

export interface Star {
  /** Sun = 1. */
  mass: number;
  luminosity: number;
  /** K */
  temperature: number;
  /** Years. With both set, the star brightens as it ages and cannot outlive `lifetime`. */
  age?: number;
  lifetime?: number;
}

export interface Orbit {
  /** Half the long axis of the ellipse, in astronomical units. */
  axis: number;
  /** 0 = circle, towards 1 = ever longer ellipse. */
  eccentricity: number;
  /** Position at time 0 as a fraction of the year, from the closest point. */
  phase: number;
  /** Direction of the closest point, radians. */
  direction: number;
}

export interface Body {
  world: World;
  orbit: Orbit;
  /** Average light over the last step; region starlight is scaled from this to the next. */
  flux: number;
}

export interface Passenger {
  /** Species id on the planet it left. */
  speciesId: string;
  name: string;
  /** Where its species had come from before that, if not native there. */
  cameFrom?: Species["cameFrom"];
  genome: Genome;
  count: number;
  generation: number;
}

export interface Voyage {
  by: "meteor" | "spacecraft";
  /** Indexes into system.bodies. */
  from: number;
  to: number;
  toRegion: string;
  departed: number;
  arrives: number;
  passengers: Passenger[];
}

export interface StarSystem {
  star: Star;
  bodies: Body[];
  time: number;
  rngState: number;
  /** Meteor strikes that throw rock into space, per planet per cycle. */
  impactRate: number;
  voyages: Voyage[];
}

/** Age of the Sun as a share of its stable life. Its brightness is the reference for the scaling laws. */
const MIDDLE_AGE = 0.457;

/** An ordinary middle-aged star of this mass (solar masses). Main-sequence scaling laws. */
export function starOf(mass: number): Star {
  if (!(mass >= 0.1 && mass <= 20)) throw new RangeError("Star mass must be 0.1..20 suns");
  const lifetime = 1e10 * mass ** -2.5;
  return { mass, luminosity: mass ** 3.5, temperature: 5772 * mass ** 0.475, age: MIDDLE_AGE * lifetime, lifetime };
}

/** Let the star grow older. Stars brighten steadily while they burn hydrogen (Gough 1981). */
export function ageStar(star: Star, cycles: number): void {
  if (star.age === undefined || star.lifetime === undefined) return;
  const relative = (age: number) => 1 / (1 + 0.4 * (1 - age / star.lifetime! / MIDDLE_AGE));
  const before = relative(star.age);
  star.age += cycles / CYCLES_PER_YEAR;
  star.luminosity *= relative(star.age) / before;
}

// ---------- Orbits ----------

/** Length of the year in cycles (Kepler's third law). */
export const yearLength = (star: Star, orbit: Pick<Orbit, "axis">) =>
  CYCLES_PER_YEAR * Math.sqrt(orbit.axis ** 3 / star.mass);

/** Angle travelled since the closest point, counting full turns, and the distance to the star. */
function locate(star: Star, { axis, eccentricity: e, phase }: Orbit, time: number) {
  const turns = phase + time / yearLength(star, { axis });
  const full = Math.floor(turns);
  const mean = (turns - full) * 2 * Math.PI;
  // Kepler's equation, by Newton's method. Starting from pi is safe for every ellipse.
  let E = e > 0.8 ? Math.PI : mean;
  for (let i = 0; i < 50; i++) {
    const error = (E - e * Math.sin(E) - mean) / (1 - e * Math.cos(E));
    E -= error;
    if (Math.abs(error) < 1e-14) break;
  }
  const angle = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2));
  return { angle: angle + full * 2 * Math.PI, distance: axis * (1 - e * Math.cos(E)) };
}

/** Where a planet is, in AU with the star at the centre. */
export function positionOf(star: Star, orbit: Orbit, time: number): { x: number; y: number; distance: number } {
  const { angle, distance } = locate(star, orbit, time);
  return { x: distance * Math.cos(angle + orbit.direction), y: distance * Math.sin(angle + orbit.direction), distance };
}

/**
 * Average starlight on a planet over a year, per region of the globe, before reflection. A planet's
 * own `starlight` values should average to this.
 */
export const meanStarlight = (star: Star, { axis, eccentricity }: Pick<Orbit, "axis" | "eccentricity">) =>
  (SUNLIGHT * star.luminosity) / (axis ** 2 * Math.sqrt(1 - eccentricity ** 2));

/**
 * Average starlight between two moments. Equal areas in equal times means light received is exactly
 * proportional to the angle travelled, so this is right even when a step spans several years.
 */
export function starlightBetween(star: Star, orbit: Orbit, from: number, to: number): number {
  const turned = locate(star, orbit, to).angle - locate(star, orbit, from).angle;
  const steady = (2 * Math.PI * (to - from)) / yearLength(star, orbit);
  return (meanStarlight(star, orbit) * turned) / steady;
}

/** Put planets around a star. Their present `starlight` is taken as the average over their year. */
export function createSystem(
  star: Star,
  planets: { world: World; orbit: Orbit }[],
  seed: number,
  { impactRate = 0.002 }: { impactRate?: number } = {},
): StarSystem {
  if (!(star.mass > 0 && star.luminosity > 0 && star.temperature > 0)) throw new RangeError("A star needs mass, light and heat");
  if (!(impactRate >= 0 && impactRate <= 1)) throw new RangeError("impactRate must be 0..1");
  for (const { world, orbit } of planets) {
    const { name, physics } = world.planet;
    if (!physics) throw new RangeError(`${name} needs physics to orbit a star`);
    if (!(orbit.axis > 0 && orbit.eccentricity >= 0 && orbit.eccentricity < 1)) throw new RangeError(`${name}: impossible orbit`);
    if (world.time !== 0) throw new RangeError(`${name} must be new: all planets share one clock`);
  }
  return {
    star: { ...star },
    bodies: planets.map(({ world, orbit }) => {
      const own = structuredClone(world);
      own.planet.physics!.starTemperature = star.temperature;
      return { world: own, orbit: { ...orbit }, flux: meanStarlight(star, orbit) };
    }),
    time: 0,
    rngState: seed | 0,
    impactRate,
    voyages: [],
  };
}

export function stepSystem(system: StarSystem, dt = 1): void {
  for (const body of system.bodies) {
    // Scaling, rather than setting, keeps differences between regions and changes made by the player.
    const flux = starlightBetween(system.star, body.orbit, system.time, system.time + dt);
    for (const region of body.world.planet.regions) {
      region.physics!.starlight *= flux / body.flux;
      updateSupply(region);
    }
    body.flux = flux;
    step(body.world, dt);
  }
  system.time += dt;
  ageStar(system.star, dt);
  for (let i = 0; i < system.bodies.length; i++)
    if (random(system) < -Math.expm1(-system.impactRate * dt)) strike(system, i);
  const landing = system.voyages.filter((v) => v.arrives <= system.time);
  system.voyages = system.voyages.filter((v) => v.arrives > system.time);
  for (const v of landing) land(system, v);
}

export function advanceSystem(system: StarSystem, duration: number, dt = 1): void {
  if (!(duration >= 0 && Number.isFinite(duration))) throw new RangeError("duration must be finite and not negative");
  const end = system.time + duration;
  while (end - system.time > 1e-9) stepSystem(system, Math.min(dt, end - system.time));
}

// ---------- Travel ----------

/** Chance that a strike digs into a buried habitat below, if there is one. */
const DEEP_STRIKE = 0.2;
/** Share of local organisms thrown into space towards another planet, at zero gravity. Invented. */
const EJECTED = 0.02;
/** Share that survives being launched and landing again. */
const SHOCK_SURVIVAL = 0.3;
/** Loss per year in space for organisms without any resistance to radiation. Invented. */
const SPACE_LOSS = 0.5;

/** Travel time on the cheapest path between two orbits (Hohmann transfer), in cycles. */
export const transferTime = (star: Star, from: Orbit, to: Orbit) =>
  yearLength(star, { axis: (from.axis + to.axis) / 2 }) / 2;

/** Take living things off a planet. Their matter and energy leave with them. */
function board(world: World, strain: World["strains"][number], count: number): Passenger {
  const { speciesId, genome, generation } = strain;
  strain.count -= count;
  world.planet.physics!.ledger!.imported -= count * bodyEnergy(genome);
  const { name, cameFrom } = world.species[speciesId]!;
  return { speciesId, name, ...(cameFrom && { cameFrom }), genome: structuredClone(genome), count, generation };
}

function pick<T>(rng: RandomState, items: T[], weight: (item: T) => number): T | undefined {
  let left = random(rng) * items.reduce((sum, x) => sum + weight(x), 0);
  return items.find((x) => (left -= weight(x)) < 0);
}
const isLit = (r: World["planet"]["regions"][number]) => r.physics!.starlight > 0;

/** A meteor heats the ground it hits and may throw rock, with whatever lives in it, to another planet. */
function strike(system: StarSystem, from: number): void {
  const { world, orbit } = system.bodies[from]!;
  const { regions, gravity } = world.planet;
  let region = pick(system, regions.filter(isLit), () => 1) ?? regions[0]!;
  const buried = region.neighbours.map((id) => getRegion(world.planet, id)).filter((r) => !isLit(r));
  if (buried.length > 0 && random(system) < DEEP_STRIKE) region = buried[0]!;
  const warming = 5 * 40 ** random(system);

  const targets = system.bodies.map((body, i) => ({ body, i })).filter(({ i }) => i !== from);
  // Neighbouring orbits exchange most rock, and heavy planets catch more of it.
  const target = pick(system, targets, ({ body }) =>
    body.world.planet.gravity * Math.exp(-1.5 * Math.abs(Math.log(body.orbit.axis / orbit.axis))));
  const passengers: Passenger[] = [];
  if (target)
    for (const s of world.strains) {
      if (s.regionId !== region.id) continue;
      const count = Math.min(s.count, poisson(system, s.count * EJECTED * (warming / 200) * Math.exp(-gravity)));
      if (count > 0) passengers.push(board(world, s, count));
    }
  world.strains = world.strains.filter((s) => s.count > 0);
  changeRegion(world, region.id, { temperature: region.temperature + warming }, `A meteor struck ${region.name}`);
  if (!target || passengers.length === 0) return;
  const landing = target.body.world.planet.regions;
  system.voyages.push({
    by: "meteor", from, to: target.i, passengers,
    toRegion: (pick(system, landing.filter(isLit), () => 1) ?? landing[0]!).id,
    departed: system.time,
    // Rocks drift: anything from a direct path to many detours.
    arrives: system.time + transferTime(system.star, orbit, target.body.orbit) * (1 - 3 * Math.log(1 - random(system))),
  });
}

/**
 * Send organisms by spacecraft. They travel protected and arrive alive; whether they can live there is
 * up to the planet.
 */
export function sendLife(
  system: StarSystem,
  trip: { from: number; fromRegion: string; speciesId: string; count: number; to: number; toRegion: string },
): Voyage {
  const { from, to } = trip;
  const [source, target] = [system.bodies[from], system.bodies[to]];
  if (!source || !target || from === to) throw new RangeError("from and to must be two different planets");
  getRegion(target.world.planet, trip.toRegion);
  const group = source.world.strains.filter((s) => s.speciesId === trip.speciesId && s.regionId === trip.fromRegion);
  if (!Number.isInteger(trip.count) || trip.count <= 0) throw new RangeError("count must be a positive whole number");
  if (group.reduce((n, s) => n + s.count, 0) < trip.count) throw new RangeError("Not that many organisms there");
  let left = trip.count;
  const passengers: Passenger[] = [];
  for (const s of group.sort((a, b) => b.count - a.count)) {
    const count = Math.min(left, s.count);
    if (count > 0) passengers.push(board(source.world, s, count));
    left -= count;
  }
  source.world.strains = source.world.strains.filter((s) => s.count > 0);
  // ponytail: no launch windows or fuel; use positionOf to add them when spacecraft become gameplay.
  const voyage: Voyage = {
    by: "spacecraft", from, to, toRegion: trip.toRegion, passengers,
    departed: system.time, arrives: system.time + transferTime(system.star, source.orbit, target.orbit),
  };
  system.voyages.push(voyage);
  return voyage;
}

/** Arrival: the living join the planet, the dead become food for scavengers. Nothing is lost on the way. */
function land(system: StarSystem, voyage: Voyage): void {
  const { world } = system.bodies[voyage.to]!;
  const origin = system.bodies[voyage.from]!.world.planet.name;
  const region = getRegion(world.planet, voyage.toRegion);
  const years = (voyage.arrives - voyage.departed) / CYCLES_PER_YEAR;
  for (const p of voyage.passengers) {
    const { genome } = p;
    const survival = voyage.by === "spacecraft" ? 1 :
      SHOCK_SURVIVAL * Math.exp(-SPACE_LOSS * years * (1 - genome.traits.radiationResistance));
    const alive = voyage.by === "spacecraft" ? p.count : Math.min(p.count, poisson(system, p.count * survival));
    const dead = p.count - alive;
    world.planet.physics!.ledger!.imported += p.count * bodyEnergy(genome);
    region.detritus += dead * bodyEnergy(genome);
    region.physics!.remains[DOMAINS[domainOf(genome)].material] += dead * genome.traits.bodySize;
    if (alive === 0) continue;
    // Later arrivals of the same kind join those already here, and travellers returning home their own species.
    const kin = Object.values(world.species).find((s: Species) =>
      s.status === "extant" &&
      ((s.cameFrom?.planet === origin && s.cameFrom.speciesId === p.speciesId) ||
        (p.cameFrom?.planet === world.planet.name && p.cameFrom.speciesId === s.id)) &&
      distance(s.reference.traits, genome.traits) < world.config.speciationDistance);
    const species = kin ?? registerSpecies(world, p.name, structuredClone(genome), "arrived");
    if (!kin) species.cameFrom = { planet: origin, speciesId: p.speciesId };
    settle(world, species, region.id, alive, `from ${origin} by ${voyage.by}`, genome, p.generation);
  }
}

// ---------- Generation ----------

/**
 * A star with two to six planets. Distances follow from the star's brightness, so every system has
 * planets in or near the temperate zone. Each planet starts with its own life unless switched off.
 */
export function generateSystem(seed: number, options: GeneratorOptions = {}, config: Partial<Config> = {}): StarSystem {
  const rng: RandomState = { rngState: seed ^ 0x5bd1e995 };
  const between = (lo: number, hi: number) => lo + random(rng) * (hi - lo);
  const star = starOf(0.4 * 4 ** random(rng));
  const planets: { world: World; orbit: Orbit }[] = [];
  let axis = between(0.3, 0.8) * Math.sqrt(star.luminosity);
  for (let n = 2 + Math.floor(random(rng) * 5); n > 0; n--) {
    // Wide spacing and mild ellipses, so that orbits never cross.
    const orbit = { axis, eccentricity: 0.15 * random(rng) ** 2, phase: random(rng), direction: between(0, 2 * Math.PI) };
    const setting = { ...options, starTemperature: star.temperature, starlight: meanStarlight(star, orbit) };
    planets.push({ orbit, world: createLivingWorld(Math.floor(random(rng) * 2 ** 32), setting, config) });
    axis *= between(1.4, 2);
  }
  return createSystem(star, planets, seed);
}
