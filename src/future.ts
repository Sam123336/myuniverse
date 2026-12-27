/**
 * Chance Engine: what evolution may come up with next. The rest of the engine changes traits a little at a
 * time; this adds the rare great steps (giants, wings, speech, a mind). Nothing is scripted: each step has a
 * chance that follows from the state of the world, the dice come from the world's own generator, and a
 * step taken can be lost again when its bearers die out. The rates are game tuning, not science.
 */
import { AGE_NAMES, AGE_RATE, ageOf, inherited, OLDEST } from "./ages.ts";
import { guide, terraform, type Urge } from "./design.ts";
import { getRegion } from "./environment.ts";
import { registerSpecies } from "./evolution.ts";
import { domainOf, limits, meanTraits, TRAITS } from "./genome.ts";
import { settlingBodies } from "./physics.ts";
import { random } from "./rng.ts";
import { skipYears } from "./deeptime.ts";
import type { StarSystem } from "./system.ts";
import type { Domain, LeapId, Strain, Traits, World } from "./types.ts";

interface Step {
  /** Name for each kind of life. */
  names: Record<Domain, string>;
  /** Must be alive on this planet first; its bearers take this step. */
  after?: LeapId;
  /** Expected number per million years, where conditions are neither good nor bad. */
  rate: number;
  tell: (who: string, domain: Domain) => string;
}
/** Life that eats and moves on the surface carries every step but the first. */
export const STEPS: Record<LeapId, Step> = {
  forest: { names: { organic: "Great forests", silicon: "Crystal spires", machine: "Power towers" }, rate: 1, tell: (w) => `${w} learned to grow tall` },
  giants: { names: { organic: "Giants, like dinosaurs", silicon: "Crystal titans", machine: "Walking colossi" }, rate: 1, tell: (w) => `${w} appeared: far larger than anything before them` },
  flight: { names: { organic: "Wings", silicon: "Gliding shards", machine: "Rotors" }, rate: 0.8, tell: (w) => `${w} took to the air` },
  herds: { names: { organic: "Herds", silicon: "Clusters", machine: "Swarms" }, rate: 1.6, tell: (w) => `${w} began to live together` },
  signals: { names: { organic: "Language", silicon: "Resonant song", machine: "A shared network" }, after: "herds", rate: 1.2, tell: (w) => `${w} began to talk to each other` },
  tools: { names: { organic: "Tools", silicon: "Shaped stone", machine: "Self-made parts" }, after: "signals", rate: 1, tell: (w) => `${w} made their first tools` },
  mind: { names: { organic: "Consciousness", silicon: "A slow mind", machine: "Self-awareness" }, after: "tools", rate: 0.7, tell: (w) => `${w} became aware of themselves. From now on they decide for themselves` },
  towns: { names: { organic: "Villages", silicon: "Crystal halls", machine: "Factories" }, after: "mind", rate: 1.4, tell: (w) => `${w} built their first settlement` },
};
export const LEAPS = Object.keys(STEPS) as LeapId[];
/** A rock from space, per million years. */
const IMPACTS = 0.12;
const PACE: Record<Domain, number> = { organic: 1, silicon: 0.8, machine: 1.4 };
const NEW_NAMES = { giants: { organic: "Thunder lizards", silicon: "Crystal titans", machine: "Colossi" }, flight: { organic: "Skywings", silicon: "Shard gliders", machine: "Sky drones" } } as const;
const SURFACE = new Set(["equator", "middle", "poles"]);

const heads = (strains: Strain[]) => strains.reduce((n, s) => n + s.count, 0);
const surface = (world: World) => world.strains.filter((s) => SURFACE.has(s.regionId));
const animals = (world: World) => surface(world).filter((s) => s.genome.energySource === "consumption");

/** The living species that carries a step on: whoever took it, or their most numerous descendants. */
export function bearer(world: World, leap: LeapId): string | undefined {
  const taken = world.leaps?.find((l) => l.id === leap);
  const given = () => world.granted && world.strains.find((s) => granted(world, s.speciesId, leap))?.speciesId;
  if (!taken) return given();
  const alive = new Map<string, number>();
  for (const s of world.strains) alive.set(s.speciesId, (alive.get(s.speciesId) ?? 0) + s.count);
  if (alive.has(taken.speciesId)) return taken.speciesId;
  const descends = (id: string | null | undefined): boolean => !!id && (id === taken.speciesId || descends(world.species[id]?.parentId));
  return [...alive].filter(([id]) => descends(id)).sort((a, b) => b[1] - a[1])[0]?.[0] ?? given();
}
const granted = (world: World, speciesId: string, leap: LeapId) => !!inherited(world, world.granted, speciesId)?.includes(leap);
/** Steps a species has inherited. */
export const giftsOf = (world: World, speciesId: string): LeapId[] => LEAPS.filter((id) => bearer(world, id) === speciesId || granted(world, speciesId, id));
/** Everyone alive with a mind. */
const minded = (world: World) => [...new Set(world.strains.map((s) => s.speciesId))].filter((id) => giftsOf(world, id).includes("mind"));

export interface Prospect {
  id: LeapId;
  name: string;
  /** Chance within the next million years, 0..1. */
  chance: number;
  /** What helps or hinders. */
  why: string;
}

/** Who could take a step, how likely, and why. */
function outlook(world: World, id: LeapId): { rate: number; who: string; why: string } | undefined {
  if (bearer(world, id)) return undefined;
  const step = STEPS[id];
  const { planet } = world;
  const pool = id === "forest" ? surface(world).filter((s) => s.genome.energySource !== "consumption") : animals(world);
  if (heads(pool) < 8) return undefined;
  const groups = [...Map.groupBy(pool, (s) => s.speciesId)].sort((a, b) => heads(b[1]) - heads(a[1]));
  const who = step.after ? bearer(world, step.after) : groups[0]![0];
  if (!who || !groups.some(([g]) => g === who)) return undefined;
  const number = heads(groups.find(([g]) => g === who)![1]);
  const domain = domainOf(pool[0]!.genome);
  let rate = step.rate * PACE[domain] * Math.min(1.5, Math.max(0.3, Math.log10(number) / 2.5));
  let why = number > 300 ? "there are many of them" : "they are few";
  if (id === "giants") {
    const plenty = heads(surface(world)) / heads(pool);
    rate *= Math.min(1.6, Math.max(0.4, 1.2 / planet.gravity)) * (plenty > 40 ? 1.3 : 0.7);
    why = `${planet.gravity < 1 ? "weak gravity helps" : "strong gravity hinders"}, food is ${plenty > 40 ? "plentiful" : "short"}`;
  } else if (id === "flight") {
    const air = planet.atmosphere.pressure / planet.gravity;
    rate *= Math.min(2, Math.max(0.05, Math.sqrt(air)));
    why = air > 0.7 ? "the air is thick enough to carry them" : "the air is thin";
  } else if (id === "forest") {
    rate *= Math.min(1.5, Math.max(0.4, 1.1 / planet.gravity));
    why = planet.gravity < 1 ? "weak gravity lets them grow tall" : "strong gravity holds them down";
  } else if (id === "herds" && pool.some((s) => s.genome.traits.eatsConsumers > 0.4)) {
    rate *= 1.4;
    why = "hunters make company useful";
  } else if (step.after) why = `they already have ${STEPS[step.after].names[domain].toLowerCase()}`;
  return { rate: rate * 2 ** (world.nudges?.[id] ?? 0), who, why };
}

/** What may come next, most likely first. */
export function prospects(world: World): Prospect[] {
  return LEAPS.flatMap((id) => {
    const o = outlook(world, id);
    return o ? [{ id, name: STEPS[id].names[domainOf(world.strains.find((s) => s.speciesId === o.who)!.genome)], chance: -Math.expm1(-o.rate), why: o.why }] : [];
  }).sort((a, b) => b.chance - a.chance);
}

/** The player favours a step: twice as likely, up to eight times. */
export function favour(world: World, id: LeapId): void {
  if (!Object.hasOwn(STEPS, id) || !outlook(world, id)) throw new RangeError("Nobody here could take that step now");
  const nudges = (world.nudges ??= {});
  if ((nudges[id] ?? 0) >= 3) throw new RangeError("You cannot favour this any further. The rest is chance");
  nudges[id] = (nudges[id] ?? 0) + 1;
}

/** Split a new species off, half its parent's numbers, with changed traits. Fails if bodies lack material. */
function branch(world: World, parentId: string, name: string, change: Partial<Record<keyof Traits, number>>): string | undefined {
  const next = structuredClone(world);
  const parents = next.strains.filter((s) => s.speciesId === parentId && s.count > 1);
  if (!parents.length) return undefined;
  const taken = Object.values(world.species).some((s) => s.name === name);
  settlingBodies(next, () => {
    const young = parents.map((s): Strain => {
      const count = Math.floor(s.count / 2);
      s.count -= count;
      const genome = structuredClone(s.genome);
      for (const [key, by] of Object.entries(change) as [keyof Traits, number][]) {
        const { min, max } = limits(genome, key);
        genome.traits[key] = Math.min(max, Math.max(min, TRAITS[key].log ? genome.traits[key] * Math.exp(by) : genome.traits[key] + by));
      }
      return { ...s, count, genome };
    });
    const { id } = registerSpecies(next, taken ? `${name} ${next.nextSpeciesNumber}` : name, { ...young[0]!.genome, traits: meanTraits(young) }, "speciation", parentId);
    for (const s of young) s.speciesId = id;
    next.strains.push(...young);
  });
  if (next.planet.regions.some((r) => r.physics && Object.values(r.physics.free).some((x) => x < 0))) return undefined;
  Object.assign(world, next);
  return `sp${world.nextSpeciesNumber - 1}`;
}

function take(world: World, id: LeapId, who: string): void {
  const domain = domainOf(world.strains.find((s) => s.speciesId === who)!.genome);
  let speciesId: string | undefined = who;
  if (id === "giants") for (const size of [1.6, 1, 0.5]) if ((speciesId = branch(world, who, NEW_NAMES.giants[domain], { bodySize: size, lifespan: 10 }))) break;
  if (id === "flight") speciesId = branch(world, who, NEW_NAMES.flight[domain], { movementSpeed: 0.8, bodySize: -0.4 });
  if (!speciesId) return;
  world.leaps = [...(world.leaps ?? []).filter((l) => l.id !== id), { id, speciesId, time: world.time }];
  if (world.nudges) delete world.nudges[id];
  world.events.push({ time: world.time, type: "leap", speciesId, message: STEPS[id].tell(world.species[speciesId]!.name, domain) });
}

export interface Leaning {
  urge: Urge;
  /** Shares that add up to 1. */
  chance: number;
  why: string;
}
/** What a species is inclined to do about its situation. Those with a mind act on it; others can be urged to. */
export function leanings(world: World, speciesId: string): Leaning[] {
  const own = world.strains.filter((s) => s.speciesId === speciesId);
  if (!own.length) return [];
  const mean = meanTraits(own);
  const eats = own[0]!.genome.energySource === "consumption";
  const home = getRegion(world.planet, own.reduce((a, b) => (b.count > a.count ? b : a)).regionId);
  const near = world.strains.filter((s) => s.regionId === home.id && s.speciesId !== speciesId);
  const hunters = heads(near.filter((s) => s.genome.traits.eatsConsumers > 0.4));
  const food = heads(near.filter((s) => s.genome.energySource !== "consumption"));
  const off = Math.max(0, home.temperature - mean.temperatureMax, mean.temperatureMin - home.temperature);
  const [last, before] = world.species[speciesId]!.history.slice(-2).reverse();
  const shrinking = last && before ? last.population < before.population * 0.8 : false;
  const all: [Urge, number, string][] = [
    ["adapt", 0.4 + off / 8, off > 1 ? `${home.name} does not suit them` : "to be safe from change"],
    ["breed", shrinking ? 2 : 0.5, shrinking ? "their numbers are falling" : "to be more"],
    ["grow", eats && food > 40 * heads(own) ? 1.2 : 0.3, "larger bodies last longer"],
    ["spread", heads(own) > 300 ? 1 : 0.2, "home is getting crowded"],
  ];
  if (eats) {
    all.push(["roam", food < 20 * heads(own) ? 1.4 : 0.3, "to find food further away"]);
    if (food < 5 * heads(own)) all.push(["scavenge", 0.8, "living food is short"]);
    if (hunters > 0) all.push(["armour", 1.6, "hunters live nearby"]);
    else if (heads(near.filter((s) => s.genome.energySource === "consumption")) > heads(own)) all.push(["hunt", 0.5, "there is much to hunt"]);
  }
  const sum = all.reduce((n, [, w]) => n + w, 0);
  return all.map(([urge, w, why]) => ({ urge, chance: w / sum, why })).sort((a, b) => b.chance - a.chance);
}

/** Those with a mind choose for themselves, with the odds that `leanings` gives. */
function decide(world: World): void {
  const those = minded(world);
  if (!those.length) return;
  const id = those[Math.floor(random(world) * those.length)]!;
  const options = leanings(world, id);
  let dice = random(world);
  const choice = options.find((o) => (dice -= o.chance) < 0) ?? options[0]!;
  const { name } = world.species[id]!;
  try {
    guide(world, id, choice.urge, `${name} decided to ${choice.urge}: ${choice.why}`);
  } catch {
    // Not possible now. They will think of something else another time.
  }
}

/** Roll the dice for a span of time that has just passed. */
export function chance(world: World, years: number): void {
  if (!(years > 0)) return;
  const spans = Math.min(8, Math.max(1, Math.ceil(years / 125_000)));
  for (let i = 0; i < spans; i++)
    for (const id of LEAPS) {
      const o = outlook(world, id);
      if (o && random(world) < -Math.expm1((-o.rate * years) / spans / 1e6)) take(world, id, o.who);
    }
  for (const id of minded(world)) {
    let age = Math.max(ageOf(world, id), Number(giftsOf(world, id).includes("towns")));
    const before = age;
    for (let left = years; age < OLDEST; age++) if ((left += Math.log(1 - random(world)) * (1e6 / AGE_RATE)) < 0) break;
    if (age === before && age === ageOf(world, id)) continue;
    (world.ages ??= {})[id] = age;
    if (age > before) world.events.push({ time: world.time, type: "leap", speciesId: id, message: `${world.species[id]!.name} reached a new age: ${AGE_NAMES[domainOf(world.strains.find((s) => s.speciesId === id)!.genome)][age]!.toLowerCase()}` });
  }
  if (random(world) < -Math.expm1((-IMPACTS * years) / 1e6)) {
    const place = world.planet.regions.filter((r) => SURFACE.has(r.id))[Math.floor(random(world) * 3)]!;
    terraform(world, "meteor", place.id, `An asteroid struck ${place.name}`);
  }
  // One big choice a year, but history books only keep a few.
  for (let i = 0; i < Math.min(3, Math.ceil(years)); i++) if (random(world) < -Math.expm1(-years)) decide(world);
}

/** Let ages pass on every planet, with all that chance brings along the way. */
export function liveThrough(system: StarSystem, years: number): void {
  const spans = Math.max(1, Math.ceil(years / 500_000));
  // Beyond a few million years only the last ones are lived in detail.
  const lived = Math.min(spans, 12);
  if (spans > lived) skipYears(system, (years * (spans - lived)) / spans);
  for (let i = 0; i < lived; i++) {
    skipYears(system, years / spans, { detail: years > 1e5 ? 8 : 40 });
    for (const { world } of system.bodies) chance(world, years / spans);
  }
  // Consequences need a moment to show.
  if (years > 1000) skipYears(system, 2);
}
