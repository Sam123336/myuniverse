/** Runs the engine in its own thread, so that skipping a million years never holds up a frame. */
import {
  ageOf, awaken, build, inherited, multiply, teach, temper, transmute, unbuild, type Building, type BuildingKind, type GroundKind, type Nature,
  advanceSystem, chance, createDesignedSystem, CYCLES_PER_YEAR, domainOf, energyReport, favour, generateSystem, giftsOf, guide, introduce, leanings, liveThrough, nameFor, organismFor, prospects,
  LIQUID_KINDS, missingFor, react, sendLife, STEPS, terraform, type Gas, type Liquid, type Challenge, type LeapId, type Leaning, type Prospect, type Domain, type Orbit, type Role, type Star, type StarSystem, type SystemDesign, type Urge, type Work, type World,
  stock,
} from "../src/index.ts";
import { appearance, type Appearance } from "./appearance.ts";

export type Order =
  | { type: "start"; seed: number; design?: SystemDesign; saved?: string }
  | { type: "advance"; cycles: number }
  | { type: "skip"; years: number }
  | { type: "release"; planet: number; region: string; domain: Domain; role: Role }
  | { type: "stock"; planet: number; region: string }
  | { type: "favour"; planet: number; leap: LeapId }
  | { type: "guide"; planet: number; species: string; urge: Urge }
  | { type: "power"; planet: number; species: string; power: "awaken" | "teach" | "bless" | "smite" }
  | { type: "temper"; planet: number; species: string; nature: Nature }
  | { type: "transmute"; planet: number; ground: GroundKind }
  | { type: "build"; planet: number; building: Building; by?: string }
  | { type: "unbuild"; planet: number; at: Building["at"]; kind?: BuildingKind }
  | { type: "react"; planet: number; liquid: Liquid }
  | { type: "shape"; planet: number; region: string; work: Work }
  | { type: "send"; from: number; region: string; species: string; to: number; toRegion: string };
export interface SpeciesView {
  id: string;
  name: string;
  domain: Domain;
  role: Role;
  count: number;
  /** mm, average. */
  size: number;
  speed: number;
  /** Region id to number alive there. */
  where: Record<string, number>;
  /** Great steps this species carries on. */
  gifts: LeapId[];
  leanings: Leaning[];
  nature?: Nature | undefined;
  /** Of technology. */
  age: number;
}
export interface PlanetView {
  name: string;
  orbit: Orbit;
  gravity: number;
  pressure: number;
  liquid: Liquid;
  ground: GroundKind;
  buildings: Building[];
  /** The species with the highest technology, and how far that is. */
  people?: string | undefined;
  age: number;
  /** Gas that is too rare in the air to make this liquid. */
  lacking: Partial<Record<Liquid, Gas | undefined>>;
  gases: [string, number][];
  regions: { id: string; name: string; temperature: number; water: number; radiation: number; alive: number }[];
  species: SpeciesView[];
  /** Newest first. */
  events: { time: number; message: string }[];
  /** Great steps and impacts, newest first, then the latest decision a conscious species made. */
  milestones: { time: number; message: string }[];
  /** Entropy made since the world began, energy units per K, and the energy life took in and gave back as heat. */
  entropy: number;
  captured: number;
  wasteHeat: number;
  look: Appearance;
  challenge: Challenge;
  /** What may come next, and what has come: names of steps. */
  prospects: Prospect[];
  reached: { id: LeapId; name: string; by: string }[];
}
export interface SystemView {
  /** Decides the sky. */
  seed: number;
  time: number;
  /** Years that should have passed here since this state was saved. */
  away: number;
  star: Star;
  planets: PlanetView[];
  voyages: { by: string; from: number; to: number; arrives: number }[];
}

let system: StarSystem;
let seed = 0;
let away = 0;
let challenges: (Challenge | undefined)[] = [];
const DAY = 86_400_000;
/** While nobody looks, every real day is a million years here, for up to five days. */
export const YEARS_PER_DAY = 1e6;
const yearsSince = (at: unknown) => (typeof at === "number" ? Math.min(5, Math.max(0, (Date.now() - at) / DAY)) * YEARS_PER_DAY : 0);

function speciesView(world: World): SpeciesView[] {
  const { strains, species } = world;
  return [...Map.groupBy(strains, (s) => s.speciesId)].map(([id, group]) => {
    const count = group.reduce((n, s) => n + s.count, 0);
    const mean = (trait: "bodySize" | "movementSpeed") => group.reduce((n, s) => n + s.count * s.genome.traits[trait], 0) / count;
    const where: Record<string, number> = {};
    for (const s of group) where[s.regionId] = (where[s.regionId] ?? 0) + s.count;
    const { name, role } = species[id]!;
    return { id, name, role, domain: domainOf(group[0]!.genome), count, size: mean("bodySize"), speed: mean("movementSpeed"), where, gifts: giftsOf(world, id), leanings: leanings(world, id).slice(0, 3), nature: inherited(world, world.natures, id), age: ageOf(world, id) };
  }).sort((a, b) => b.count - a.count);
}

/** Share of the globe under water is fixed when a planet forms; remember it before climates change. */
let seas: number[] = [];

function planetView(world: World, orbit: Orbit, i: number): PlanetView {
  const { planet, strains } = world;
  const look = appearance(world, system.star, planet.sea?.share ?? seas[i]);
  seas[i] = look.sea;
  const energy = energyReport(world)!;
  const species = speciesView(world);
  const people = species.filter((s) => s.age > 0 && s.gifts.includes("mind")).sort((a, b) => b.age - a.age)[0];
  return {
    name: planet.name, orbit, gravity: planet.gravity, pressure: planet.atmosphere.pressure,
    gases: Object.entries(planet.atmosphere.composition).sort((a, b) => b[1] - a[1]),
    regions: planet.regions.map((r) => ({
      id: r.id, name: r.name, temperature: r.temperature, water: r.water, radiation: r.radiation,
      alive: strains.reduce((n, s) => n + (s.regionId === r.id ? s.count : 0), 0),
    })),
    species, ground: planet.ground ?? "rock", buildings: world.buildings ?? [], people: people?.id, age: people?.age ?? 0,
    milestones: [world.events.filter((e) => e.type === "leap" || /asteroid/.test(e.message)).slice(-6).reverse(), world.events.filter((e) => / decided to /.test(e.message)).slice(-1)].flat().map(({ time, message }) => ({ time, message })),
    events: world.events.slice(-12).reverse().map(({ time, message }) => ({ time, message })),
    entropy: energy.entropy, captured: energy.captured, wasteHeat: energy.wasteHeat,
    look,
    liquid: planet.sea?.liquid ?? "water",
    lacking: Object.fromEntries(LIQUID_KINDS.map((k) => [k, missingFor(world, k)])),
    // Dry worlds are for running, thin air for flying, and the rest for meeting whoever lives there.
    challenge: challenges[i] ?? (planet.atmosphere.pressure < 0.4 ? "rings" : look.sea < 0.2 ? "run" : "survey"),
    prospects: prospects(world),
    reached: species.flatMap((s) => s.gifts.map((id) => ({ id, name: STEPS[id].names[s.domain], by: s.name }))),
  };
}

const worldOf = (planet: number): World => {
  const body = system.bodies[planet];
  if (!body) throw new RangeError("No such planet");
  return body.world;
};

export function obey(order: Order): SystemView {
  if (order.type === "start") {
    seed = order.seed;
    away = 0;
    if (order.saved) {
      let at: unknown;
      ({ system, seas, seed = seed, challenges = [], at } = JSON.parse(order.saved) as { system: StarSystem; seas: number[]; seed?: number; challenges?: Challenge[]; at?: number });
      away = yearsSince(at);
    } else {
      challenges = order.design?.planets.map((p) => p.challenge) ?? [];
      seas = [];
      if (order.design) system = createDesignedSystem(order.design);
      else {
        system = generateSystem(order.seed);
        // A short while, so that the founders have spread.
        advanceSystem(system, 200, 4);
      }
    }
  } else if (order.type === "advance") {
    advanceSystem(system, order.cycles, 4);
    for (const { world } of system.bodies) chance(world, order.cycles / CYCLES_PER_YEAR);
  } else if (order.type === "skip") {
    liveThrough(system, order.years);
    away = 0;
  }
  else if (order.type === "send")
    sendLife(system, {
      from: order.from, fromRegion: order.region, speciesId: order.species, to: order.to, toRegion: order.toRegion,
      count: Math.min(500, Math.ceil((speciesView(worldOf(order.from)).find((s) => s.id === order.species)?.where[order.region] ?? 0) / 4)),
    });
  else {
    const world = worldOf(order.planet);
    if (order.type === "stock") stock(world, order.region);
    else if (order.type === "favour") favour(world, order.leap);
    else if (order.type === "guide") guide(world, order.species, order.urge);
    else if (order.type === "power") {
      if (order.power === "awaken") awaken(world, order.species);
      else if (order.power === "teach") teach(world, order.species);
      else multiply(world, order.species, order.power);
    } else if (order.type === "temper") temper(world, order.species, order.nature);
    else if (order.type === "transmute") transmute(world, order.ground);
    else if (order.type === "build") {
      build(world, order.building);
      if (order.by) world.events.push({ time: world.time, type: "leap", message: `${order.by} founded their first city` });
    } else if (order.type === "unbuild") unbuild(world, order.at, order.kind);
    else if (order.type === "react") {
      world.planet.sea ??= { liquid: "water", share: seas[order.planet]! };
      react(world, order.liquid);
    } else if (order.type === "shape") terraform(world, order.work, order.region);
    else {
      const { domain, role, region } = order;
      introduce(world, `${nameFor(domain, role)} ${world.nextSpeciesNumber}`, organismFor(world, region, domain, role), region, role === "producer" ? 200 : role === "predator" ? 10 : 40);
    }
  }
  return { seed, away, time: system.time, star: system.star, planets: system.bodies.map((b, i) => planetView(b.world, b.orbit, i)),
    voyages: system.voyages.map(({ by, from, to, arrives }) => ({ by, from, to, arrives })) };
}
/** Everything, as text, to carry on from later. */
export const save = () => JSON.stringify({ system, seas, seed, challenges, at: Date.now() - (away / YEARS_PER_DAY) * DAY });

// Only in a worker: tests and the page import this file for its types and `obey`.
if (typeof self !== "undefined" && typeof document === "undefined" && "postMessage" in self)
  self.onmessage = ({ data }: MessageEvent<Order>) => {
    try {
      const view = obey(data);
      self.postMessage({ type: data.type, view, saved: save() });
    } catch (error) {
      self.postMessage({ type: data.type, error: String(error instanceof Error ? error.message : error) });
    }
  };
