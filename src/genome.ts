/** Organism and Genome System: survival compatibility, trait costs, inheritance and mutation. */
import { partialPressure } from "./environment.ts";
import { gaussian, random, type RandomState } from "./rng.ts";
import type { Config, Domain, Genome, Material, Planet, Region, Role, Traits } from "./types.ts";

/**
 * Allowed range and natural scale of each trait. `scale` is the size of "one clear difference":
 * it sets both mutation step size and how much the trait counts towards genetic distance.
 * `log` traits vary by ratio: doubling from 1 to 2 mm matters as much as from 10 to 20 mm.
 */
export const TRAITS: Record<keyof Traits, { min: number; max: number; scale: number; log?: true }> = {
  bodySize: { min: 0.1, max: 1000, scale: Math.LN2, log: true },
  temperatureMin: { min: -100, max: 200, scale: 15 },
  temperatureMax: { min: -100, max: 200, scale: 15 },
  gravityMin: { min: 0, max: 10, scale: 0.5 },
  gravityMax: { min: 0, max: 10, scale: 0.5 },
  radiationResistance: { min: 0, max: 1, scale: 0.25 },
  waterNeed: { min: 0.02, max: 1, scale: 0.25 },
  metabolism: { min: 0.1, max: 5, scale: 0.5 },
  movementSpeed: { min: 0, max: 5, scale: 0.5 },
  reproductionRate: { min: 0.05, max: 5, scale: 0.5 },
  lifespan: { min: 1, max: 500, scale: 10 },
  defence: { min: 0, max: 1, scale: 0.25 },
  eatsDetritus: { min: 0, max: 1, scale: 0.25 },
  eatsProducers: { min: 0, max: 1, scale: 0.25 },
  eatsConsumers: { min: 0, max: 1, scale: 0.25 },
};
export const TRAIT_NAMES = Object.keys(TRAITS) as (keyof Traits)[];

export interface DomainRules {
  /** What bodies are built from. */
  material: Material;
  /** °C between which this kind of body can work at all; tolerance cannot evolve beyond it. */
  temperature: { min: number; max: number };
  /** If false, dryness is harmless and waterNeed stays at its minimum. */
  needsWater: boolean;
  /** Speed of all life processes, organic = 1. */
  pace: number;
  /** Extra upkeep, e.g. constant repair. */
  upkeep: number;
}
/** Invented numbers. Organisms of different domains cannot digest each other or each other's remains. */
export const DOMAINS: Record<Domain, DomainRules> = {
  organic: { material: "carbon", temperature: { min: -100, max: 200 }, needsWater: true, pace: 1, upkeep: 0 },
  silicon: { material: "silicon", temperature: { min: 100, max: 700 }, needsWater: false, pace: 0.4, upkeep: 0 },
  machine: { material: "metal", temperature: { min: -200, max: 400 }, needsWater: false, pace: 1, upkeep: 0.03 },
};
export const domainOf = (g: Genome): Domain => g.domain ?? "organic";

/** Allowed range of a trait for this organism. */
export function limits(g: Genome, name: keyof Traits): { min: number; max: number } {
  const rules = DOMAINS[domainOf(g)];
  if (name === "waterNeed" && !rules.needsWater) return { min: TRAITS.waterNeed.min, max: TRAITS.waterNeed.min };
  return name === "temperatureMin" || name === "temperatureMax" ? rules.temperature : TRAITS[name];
}

const DIET_TRAITS = ["eatsDetritus", "eatsProducers", "eatsConsumers"] as const satisfies (keyof Traits)[];
const NON_DIET_TRAITS = TRAIT_NAMES.filter((n) => !(DIET_TRAITS as readonly string[]).includes(n));

/** Standard deviation of one mutation, in trait scales. */
const MUTATION_STEP = 0.2;
/** Chance that any given trait is touched by a mutation. */
const TRAIT_HIT_CHANCE = 0.25;

/** How far beyond its comfort range (°C) an organism can go before survival hits zero. */
const TEMPERATURE_MARGIN = 25;
const GRAVITY_MARGIN = 0.5;
const RADIATION_MARGIN = 0.5;

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

export function validateGenome(g: Genome): void {
  if (!Object.hasOwn(DOMAINS, domainOf(g))) throw new RangeError(`Unknown domain "${g.domain}"`);
  for (const name of TRAIT_NAMES) {
    const { min, max } = limits(g, name);
    const value = g.traits[name];
    if (!(value >= min && value <= max)) throw new RangeError(`Trait ${name}=${value} is outside ${min}..${max}`);
  }
  if (g.traits.temperatureMin > g.traits.temperatureMax || g.traits.gravityMin > g.traits.gravityMax)
    throw new RangeError("Tolerance minimum is above its maximum");
  if (!(g.mutationRate >= 0 && g.mutationRate <= 1)) throw new RangeError("mutationRate must be 0..1");
  const eats = DIET_TRAITS.some((n) => g.traits[n] > 0);
  if (g.energySource === "consumption" && !eats) throw new RangeError("A consumer needs a diet");
  if (g.energySource !== "consumption" && eats) throw new RangeError("Only consumers can have a diet");
  if (g.respiration && !(g.respiration.minPressure > 0)) throw new RangeError("respiration.minPressure must be positive");
}

/**
 * Role implied by digestion skills. A food counts if the skill for it is at least `threshold` of the
 * best skill; more than one makes an omnivore.
 */
export function roleOf(g: Genome, threshold = 0.5): Role {
  if (g.energySource !== "consumption") return "producer";
  const { eatsDetritus, eatsProducers, eatsConsumers } = g.traits;
  const least = threshold * Math.max(eatsDetritus, eatsProducers, eatsConsumers);
  const roles: Role[] = [];
  if (eatsDetritus >= least) roles.push("decomposer");
  if (eatsProducers >= least) roles.push("grazer");
  if (eatsConsumers >= least) roles.push("predator");
  return roles.length === 1 ? roles[0]! : "omnivore";
}

/** 1 inside [lo, hi], falling linearly to 0 at `margin` outside it. */
function band(x: number, lo: number, hi: number, margin: number): number {
  return clamp(1 - Math.max(lo - x, x - hi, 0) / margin, 0, 1);
}

/**
 * Survival compatibility of a genome with a habitat, 0 (cannot live) to 1 (ideal).
 *
 * A weighted PRODUCT, not a weighted sum: with a sum, perfect gravity would let an organism
 * survive lethal heat. Here any factor at 0 is fatal. Energy is not included; food depends on
 * competitors, so it is handled by the ecosystem.
 */
export function compatibility(g: Genome, region: Region, planet: Planet, weights: Config["weights"]): number {
  const t = g.traits;
  const breath = g.respiration
    ? Math.min(1, partialPressure(planet, g.respiration.gas) / g.respiration.minPressure)
    : 1;
  return (
    band(region.temperature, t.temperatureMin, t.temperatureMax, TEMPERATURE_MARGIN) ** weights.temperature *
    band(planet.gravity, t.gravityMin, t.gravityMax, GRAVITY_MARGIN) ** weights.gravity *
    band(region.radiation, 0, t.radiationResistance, RADIATION_MARGIN) ** weights.radiation *
    (DOMAINS[domainOf(g)].needsWater ? Math.min(1, region.water / t.waterNeed) : 1) ** weights.water *
    breath ** weights.atmosphere
  );
}

/**
 * Energy needed just to stay alive, per unit of tissue. Every advantage costs something here;
 * without these trade-offs evolution would simply push every trait to its maximum.
 */
export function maintenance(t: Traits): number {
  const [d, p, c] = [t.eatsDetritus, t.eatsProducers, t.eatsConsumers];
  return (
    0.02 +
    0.1 * t.metabolism ** 2 +
    0.001 * (t.temperatureMax - t.temperatureMin) +
    0.02 * (t.gravityMax - t.gravityMin) +
    0.1 * t.radiationResistance +
    0.05 * (1 - t.waterNeed) +
    0.03 * t.movementSpeed +
    0.03 * t.reproductionRate +
    0.05 * t.defence +
    // Each digestive skill costs a little. Combining them costs extra, because one gut cannot be
    // ideal for everything: plants and flesh need very different ones, meat and carrion similar ones.
    // This is what keeps specialists competitive with omnivores.
    0.02 * (d + p + c) +
    0.6 * p * (d + c) +
    0.25 * d * c +
    0.002 * t.lifespan
  );
}

/**
 * Energy it takes to build one organism, passed on when it is eaten or decays. It follows from
 * vitalRates: births * size / reproductionRate = the energy surplus spent on them. Charging and
 * refunding the same amount is what stops food chains from producing free energy.
 */
export function bodyEnergy(g: Genome): number {
  return g.traits.bodySize / g.traits.reproductionRate;
}

/** Copy of the parent genome with small random changes. The parent is untouched. */
export function mutate(parent: Genome, rng: RandomState): Genome {
  const traits = { ...parent.traits };
  const names = parent.energySource === "consumption" ? TRAIT_NAMES : NON_DIET_TRAITS;
  const guaranteed = Math.floor(random(rng) * names.length);
  names.forEach((name, i) => {
    if (i !== guaranteed && random(rng) >= TRAIT_HIT_CHANCE) return;
    const { scale, log } = TRAITS[name];
    const { min, max } = limits(parent, name);
    const change = gaussian(rng) * scale * MUTATION_STEP;
    traits[name] = clamp(log ? traits[name] * Math.exp(change) : traits[name] + change, min, max);
  });
  if (traits.temperatureMin > traits.temperatureMax)
    [traits.temperatureMin, traits.temperatureMax] = [traits.temperatureMax, traits.temperatureMin];
  if (traits.gravityMin > traits.gravityMax)
    [traits.gravityMin, traits.gravityMax] = [traits.gravityMax, traits.gravityMin];
  return { ...parent, traits };
}

/** Euclidean distance between trait sets, in trait scales. */
export function distance(a: Traits, b: Traits): number {
  let sum = 0;
  for (const name of TRAIT_NAMES) {
    const { scale, log } = TRAITS[name];
    sum += ((log ? Math.log(a[name] / b[name]) : a[name] - b[name]) / scale) ** 2;
  }
  return Math.sqrt(sum);
}

/** Population-weighted average traits. */
export function meanTraits(groups: { count: number; genome: Genome }[]): Traits {
  const total = groups.reduce((sum, g) => sum + g.count, 0);
  if (total <= 0) throw new Error("Cannot average an empty population");
  const mean = {} as Traits;
  for (const name of TRAIT_NAMES)
    mean[name] = groups.reduce((sum, g) => sum + g.genome.traits[name] * g.count, 0) / total;
  return mean;
}
