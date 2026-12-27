/**
 * Design Engine: star systems made by a player, and the player's hand in the life on them. A player sets
 * causes (sunlight, gravity, air, water, inner heat) and gives life a push; what comes of it is up to the
 * same physics, chemistry and selection as everywhere else.
 */
import { LIQUID_KINDS, WATER_IN_OTHERS } from "./liquids.ts";
import { changeAir, gasAmount, METHANE_ENERGY, unitsPerAtm } from "./chemistry.ts";
import { changeRegion, getRegion } from "./environment.ts";
import { generatePlanet } from "./generator.ts";
import { GROUND_KINDS } from "./ground.ts";
import { domainOf, DOMAINS, limits, TRAITS } from "./genome.ts";
import { advance, createWorld } from "./index.ts";
import { generateOrganism, introduce } from "./origin.ts";
import { settlingBodies } from "./physics.ts";
import { advanceSystem, createSystem, meanStarlight, starOf, type StarSystem } from "./system.ts";
import type { Domain, Genome, GroundKind, Liquid, Role, Traits, World } from "./types.ts";

export type LifeKind = Domain | "none";
/** A game to play on a planet: beacons on foot, rings by ship, or meeting its life. */
export const CHALLENGES = ["run", "rings", "survey"] as const;
export type Challenge = (typeof CHALLENGES)[number];

export interface PlanetDesign {
  name: string;
  life: LifeKind;
  /** Compared with Earth. Decides the distance from the star. */
  sunlight: number;
  /** Earth = 1. */
  gravity: number;
  /** Air pressure, Earth = 1. */
  pressure: number;
  /** Share under the sea, 0..1. */
  water: number;
  /** What the sea is made of; water, if left out. */
  liquid?: Liquid;
  /** What the crust is made of; ordinary rock, if left out. */
  ground?: GroundKind;
  /** Paint over the ground, "#rrggbb". */
  colour?: string;
  /** Heat from below, 0.3 (quiet) to 30 (volcanic). */
  heat: number;
  /** Left out, one is chosen to suit the planet. */
  challenge?: Challenge;
}
export interface SystemDesign {
  /** Sun = 1. */
  star: number;
  seed: number;
  planets: PlanetDesign[];
}

/** One world for each kind of life the engine knows. */
export const SHOWCASE: SystemDesign = {
  star: 1, seed: 2,
  planets: [
    { name: "Silica", life: "silicon", sunlight: 6, gravity: 0.9, pressure: 3, water: 0.4, heat: 3, liquid: "sulphur" },
    { name: "Verdania", life: "organic", sunlight: 1, gravity: 0.9, pressure: 0.8, water: 0.55, heat: 1 },
    { name: "Automata", life: "machine", sunlight: 0.45, gravity: 0.6, pressure: 0.15, water: 0.4, heat: 1, liquid: "ammonia" },
  ],
};

const RANGES = { sunlight: [0.02, 30], gravity: [0.2, 3], pressure: [0.01, 20], water: [0, 1], heat: [0.3, 30] } as const;
/** Neighbouring orbits must differ by at least this ratio. */
const SPACING = 1.12;
const orbitOf = (star: number, sunlight: number) => Math.sqrt(starOf(star).luminosity / sunlight);

/** Designs arrive in web addresses, so nothing about them is taken for granted. */
export function checkDesign(input: unknown): SystemDesign {
  const fail = (why: string): never => {
    throw new RangeError(why);
  };
  const d = input as SystemDesign;
  if (typeof d !== "object" || d === null || !Array.isArray(d.planets)) return fail("That is not a star system");
  if (!(typeof d.star === "number" && d.star >= 0.4 && d.star <= 1.6)) fail("The star must have 0.4 to 1.6 times the Sun's mass");
  if (!Number.isSafeInteger(d.seed)) fail("The seed must be a whole number");
  if (d.planets.length < 1 || d.planets.length > 6) fail("A system needs 1 to 6 planets");
  const planets = d.planets.map((p): PlanetDesign => {
    const name = String(p?.name ?? "").trim().slice(0, 20);
    if (!name) fail("Every planet needs a name");
    if (p.life !== "none" && !Object.hasOwn(DOMAINS, p.life)) fail(`${name}: unknown kind of life`);
    for (const [key, [lo, hi]] of Object.entries(RANGES)) {
      const value = p[key as keyof typeof RANGES];
      if (!(typeof value === "number" && value >= lo && value <= hi)) fail(`${name}: ${key} must be ${lo} to ${hi}`);
    }
    const { life, sunlight, gravity, pressure, water, heat, challenge, liquid, ground, colour } = p;
    if (challenge !== undefined && !CHALLENGES.includes(challenge)) fail(`${name}: unknown challenge`);
    if (liquid !== undefined && !LIQUID_KINDS.includes(liquid)) fail(`${name}: unknown liquid`);
    if (ground !== undefined && !GROUND_KINDS.includes(ground)) fail(`${name}: unknown ground`);
    if (colour !== undefined && !/^#[0-9a-f]{6}$/i.test(String(colour))) fail(`${name}: unknown colour`);
    return { name, life, sunlight, gravity, pressure, water, heat, ...(challenge && { challenge }), ...(liquid && { liquid }), ...(ground && { ground }), ...(colour && { colour }) };
  }).sort((a, b) => b.sunlight - a.sunlight);
  if (new Set(planets.map((p) => p.name)).size < planets.length) fail("Two planets have the same name");
  planets.forEach((p, i) => {
    const inner = planets[i - 1];
    if (inner && orbitOf(d.star, p.sunlight) / orbitOf(d.star, inner.sunlight) < SPACING)
      fail(`${inner.name} and ${p.name} are too close together. Give them more different amounts of sunlight`);
  });
  return { star: d.star, seed: d.seed, planets };
}

const NAMES: Record<Domain, Record<Role, string>> = {
  organic: { producer: "Fronds", grazer: "Grazers", predator: "Hunters", decomposer: "Scavengers", omnivore: "Foragers" },
  silicon: { producer: "Crystals", grazer: "Shard-eaters", predator: "Glass hunters", decomposer: "Dust-eaters", omnivore: "Lithovores" },
  machine: { producer: "Solar units", grazer: "Strippers", predator: "Reavers", decomposer: "Salvagers", omnivore: "Harvesters" },
};
const BODIES: Record<Role, Partial<Traits>> = {
  producer: {},
  decomposer: { bodySize: 2, movementSpeed: 0.8, eatsDetritus: 1 },
  grazer: { bodySize: 4, movementSpeed: 0.8, eatsProducers: 1 },
  predator: { bodySize: 20, movementSpeed: 1.3, metabolism: 1.2, eatsConsumers: 1 },
  omnivore: { bodySize: 4, movementSpeed: 0.8, eatsDetritus: 0.7, eatsConsumers: 0.7 },
};

/** An organism of this kind, roughly suited to a region. Fails if the kind cannot exist there at all. */
export function organismFor(world: World, regionId: string, domain: Domain, role: Role): Genome {
  const region = getRegion(world.planet, regionId);
  const { min, max } = DOMAINS[domain].temperature;
  if (region.temperature < min || region.temperature > max)
    throw new RangeError(`${region.name} is ${Math.round(region.temperature)} °C. ${domain === "organic" ? "Carbon" : domain === "silicon" ? "Silicon" : "Machine"} life works between ${min} and ${max} °C`);
  const plain = generateOrganism(world.planet, region, world, domain);
  const genome: Genome = { ...plain, ...(role !== "producer" && { energySource: "consumption" as const }), traits: { ...plain.traits, ...BODIES[role] } };
  for (const name of ["temperatureMin", "temperatureMax"] as const) genome.traits[name] = Math.min(max, Math.max(min, genome.traits[name]));
  return genome;
}
export const nameFor = (domain: Domain, role: Role) => NAMES[domain][role];

const SURFACE = ["equator", "middle", "poles"];
const alive = (world: World) => world.strains.reduce((n, s) => n + s.count, 0);

/** Try out a group of newcomers in a copy of the world, and return the first that last. */
function tryOut(world: World, regionId: string, domain: Domain, role: Role, count: number, cycles: number): Genome | undefined {
  for (let i = 0; i < 12; i++) {
    const genome = organismFor(world, regionId, domain, role);
    const trial = structuredClone(world);
    trial.config.originRate = 0;
    const { id } = introduce(trial, "Trial", genome, regionId, count);
    advance(trial, cycles, 4);
    const kin = trial.strains.filter((s) => s.speciesId === id || trial.species[s.speciesId]?.parentId === id).reduce((n, s) => n + s.count, 0);
    if (kin >= count && alive(trial) > kin * (role === "producer" ? 0 : 1)) return genome;
  }
  return undefined;
}

/** Build a designed system and let its first life settle for a few years. */
export function createDesignedSystem(input: SystemDesign): StarSystem {
  const design = checkDesign(input);
  const star = starOf(design.star);
  const planets = design.planets.map((p, i) => {
    const seed = (design.seed * 1009 + i * 7919) | 0;
    const orbit = { axis: orbitOf(design.star, p.sunlight), eccentricity: 0, phase: ((i * 0.381966 + 0.1) % 1), direction: 0 };
    const { name, gravity, pressure, heat, liquid = "water" } = p;
    const water = p.water * (liquid === "water" ? 1 : WATER_IN_OTHERS);
    const planet = generatePlanet(seed, {
      guaranteeLife: false, starTemperature: star.temperature, starlight: meanStarlight(star, orbit), causes: { name, gravity, pressure, water, heat, ...(p.ground && { ground: p.ground }) },
    });
    if (liquid !== "water") planet.sea = { liquid, share: p.water };
    if (p.colour) planet.colour = p.colour;
    const world = createWorld(planet, seed, { originRate: 0.002 });
    if (p.life === "none") return { world, orbit };
    const { min, max } = DOMAINS[p.life].temperature;
    let settled = false;
    for (const { id, temperature, name: place } of world.planet.regions) {
      // Carbon life begins in liquid water. It may spread into the cold later.
      if (temperature < (p.life === "organic" ? 0 : min) || temperature > (p.life === "organic" ? 120 : max)) continue;
      const genome = tryOut(world, id, p.life, "producer", 100, 200);
      if (!genome) continue;
      introduce(world, `${nameFor(p.life, "producer")} of the ${place}`, genome, id, 100);
      settled = true;
    }
    if (!settled) {
      const hottest = Math.round(Math.max(...world.planet.regions.map((r) => r.temperature)));
      const coldest = Math.round(Math.min(...world.planet.regions.map((r) => r.temperature)));
      const needs = { organic: "liquid water and mild warmth", silicon: "100 to 700 °C", machine: "-200 to 400 °C and enough light" }[p.life];
      throw new RangeError(`No ${p.life} life survives on ${name}, which is ${coldest} to ${hottest} °C. It needs ${needs}. Change its sunlight, air or water`);
    }
    return { world, orbit };
  });
  const system = createSystem(star, planets, design.seed);
  advanceSystem(system, 200, 4);
  // Plant-eaters come once there is something to eat, and only where they do not eat themselves to death.
  system.bodies.forEach(({ world }, i) => {
    const { life } = design.planets[i]!;
    if (life === "none") return;
    for (const id of SURFACE) {
      const { temperature, name: place } = getRegion(world.planet, id);
      const { min, max } = DOMAINS[life].temperature;
      if (temperature < min || temperature > max || !world.strains.some((s) => s.regionId === id)) continue;
      // Hunters last, and none where there is nothing to hunt.
      for (const role of ["grazer", "omnivore"] as const) {
        const genome = tryOut(world, id, life, role, 20, 400);
        if (!genome) break;
        introduce(world, `${nameFor(life, role)} of the ${place}`, genome, id, 20);
      }
    }
  });
  advanceSystem(system, 100, 4);
  return system;
}

// ---------- The player's hand ----------

/** What a player can urge a species to do. Each is a small push with its usual costs; selection has the last word. */
export const URGES = ["hunt", "graze", "scavenge", "grow", "shrink", "breed", "armour", "roam", "adapt", "spread"] as const;
export type Urge = (typeof URGES)[number];

/** @param note what to write in the history */
export function guide(world: World, speciesId: string, urge: Urge, note?: string): void {
  const next = structuredClone(world);
  const strains = next.strains.filter((s) => s.speciesId === speciesId);
  const species = next.species[speciesId];
  if (!species || strains.length === 0) throw new RangeError("That species is no longer alive");
  if (!URGES.includes(urge)) throw new RangeError("Unknown urge");
  const diet = ({ hunt: "eatsConsumers", graze: "eatsProducers", scavenge: "eatsDetritus" } as const)[urge as "hunt"];
  if (diet && strains[0]!.genome.energySource !== "consumption")
    throw new RangeError(`${species.name} live on light or minerals and have no mouths. Guide a species that eats`);

  if (urge === "spread") {
    for (const s of strains) {
      const { neighbours } = getRegion(next.planet, s.regionId);
      for (const id of neighbours) {
        const count = Math.floor((s.count * 0.3) / neighbours.length);
        if (count === 0) continue;
        s.count -= count;
        next.strains.push({ ...structuredClone(s), regionId: id, count });
      }
    }
    // Bodies carry their matter along; only each region's own stock stays put.
  } else
    settlingBodies(next, () => {
      for (const { genome, regionId } of strains) {
        const t = genome.traits;
        const push = (name: keyof Traits, by: number) => {
          const { min, max } = limits(genome, name);
          t[name] = Math.min(max, Math.max(min, TRAITS[name].log ? t[name] * Math.exp(by) : t[name] + by));
        };
        if (diet) for (const name of ["eatsConsumers", "eatsProducers", "eatsDetritus"] as const) push(name, name === diet ? 0.35 : -0.35);
        else if (urge === "grow") push("bodySize", Math.LN2 / 2);
        else if (urge === "shrink") push("bodySize", -Math.LN2 / 2);
        else if (urge === "breed") push("reproductionRate", 0.3);
        else if (urge === "armour") push("defence", 0.2);
        else if (urge === "roam") push("movementSpeed", 0.4);
        else {
          const { temperature, radiation, water } = getRegion(next.planet, regionId);
          const off = Math.min(15, Math.max(-15, temperature - (t.temperatureMin + t.temperatureMax) / 2));
          push("temperatureMin", off);
          push("temperatureMax", off);
          push("radiationResistance", Math.min(0.25, Math.max(-0.25, radiation - t.radiationResistance)));
          if (water < t.waterNeed) push("waterNeed", Math.max(-0.25, water - t.waterNeed));
        }
      }
    });
  if (next.planet.regions.some((r) => r.physics && Object.values(r.physics.free).some((x) => x < 0)))
    throw new RangeError(`There is not enough ${DOMAINS[domainOf(strains[0]!.genome)].material} left for bigger bodies`);
  next.events.push({ time: next.time, type: "environment", speciesId, message: note ?? `You urged ${species.name} to ${urge}` });
  Object.assign(world, next);
}

export type Work = "brighten" | "dim" | "thicken" | "thin" | "rain" | "dry" | "meteor";

/** Change a planet. Sunlight, air and water last; the heat of a meteor radiates away again. */
export function terraform(world: World, work: Work, regionId: string, note?: string): void {
  const { planet } = world;
  const target = getRegion(planet, regionId);
  const tell = (message: string) => void world.events.push({ time: world.time, type: "environment", message });
  if (work === "thicken") {
    changeAir(planet, { carbonDioxide: 0.25 * unitsPerAtm(planet) });
    tell("You released carbon dioxide: the air holds more heat");
  } else if (work === "thin") {
    const methane = 0.4 * gasAmount(planet, "methane");
    changeAir(planet, { carbonDioxide: -0.4 * gasAmount(planet, "carbonDioxide"), methane: -methane });
    // Methane is fuel, and leaves with the energy it holds.
    if (planet.physics) planet.physics.ledger!.imported -= methane * METHANE_ENERGY;
    tell("You took greenhouse gases out of the air");
  } else if (work === "brighten" || work === "dim") {
    const k = work === "brighten" ? 1.25 : 0.8;
    for (const r of planet.regions) if (r.light > 0) changeRegion(world, r.id, { light: r.light * k }, `${r.name}: ${work === "dim" ? "shades in orbit dim" : "mirrors in orbit brighten"} the sunlight`);
  } else if (work === "rain" || work === "dry")
    changeRegion(world, regionId, { water: Math.min(1, Math.max(0, target.water + (work === "rain" ? 0.2 : -0.2))) }, `You made ${target.name} ${work === "rain" ? "wetter" : "drier"}`);
  else if (work === "meteor") changeRegion(world, regionId, { temperature: target.temperature + 80 }, note ?? `You dropped a meteor on ${target.name}`);
  else throw new RangeError("Unknown work");
}

/** Bring in plant-eaters and those who hunt them, where something grows. Kinds that last if there are any; nature decides about the others. */
export function stock(world: World, regionId: string): void {
  const grows = world.strains.filter((s) => s.regionId === regionId && s.genome.energySource !== "consumption").sort((a, b) => b.count - a.count)[0];
  const place = getRegion(world.planet, regionId).name;
  if (!grows) throw new RangeError(`Nothing grows in the ${place}, so animals would starve. Release a producer first`);
  const domain = grows.genome.domain ?? "organic";
  // Worked out on a copy, so that a refusal changes nothing.
  const next = structuredClone(world);
  for (const [role, count] of [["grazer", 600], ["predator", 240]] as const)
    introduce(next, `${nameFor(domain, role)} of the ${place}`, tryOut(next, regionId, domain, role, count / 6, 150) ?? organismFor(next, regionId, domain, role), regionId, count);
  Object.assign(world, next);
}
