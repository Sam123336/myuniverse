/** Universal Life Engine, Phase 1. Public entry point; knows nothing about rendering or UI. */
import { disperse } from "./ecosystem.ts";
import { chemistryStep } from "./chemistry.ts";
import { validatePlanet } from "./environment.ts";
import { applyMutations, detectSpeciation, mergeStrains, recordHistory } from "./evolution.ts";
import { tryNaturalOrigin } from "./origin.ts";
import { physicsStep, settlingBodies, startPhysics } from "./physics.ts";
import { updatePopulations } from "./population.ts";
import { DEFAULT_CONFIG, type Config, type Planet, type World } from "./types.ts";

export * from "./types.ts";
export { foodWeb, vulnerability, type FoodWebLink } from "./ecosystem.ts";
export { gasAmount } from "./chemistry.ts";
export { changeRegion, getRegion } from "./environment.ts";
export { createLivingWorld, generatePlanet, type GeneratorOptions } from "./generator.ts";
export { skipYears, type Moment, type SkipOptions } from "./deeptime.ts";
export {
  advanceSystem, createSystem, CYCLES_PER_YEAR, generateSystem, meanStarlight, positionOf, sendLife,
  starlightBetween, starOf, stepSystem, transferTime, yearLength,
  type Body, type Orbit, type Passenger, type Star, type StarSystem, type Voyage,
} from "./system.ts";
export { compatibility, domainOf, DOMAINS, meanTraits, roleOf, validateGenome } from "./genome.ts";
export {
  emissivity, energyReport, matter, SECONDS_PER_CYCLE, settleClimate, type EnergyReport, type MatterReport, type StoredEnergy,
} from "./physics.ts";
export {
  checkDesign, createDesignedSystem, guide, nameFor, organismFor, SHOWCASE, stock, terraform, URGES,
  CHALLENGES, type Challenge, type LifeKind, type PlanetDesign, type SystemDesign, type Urge, type Work,
} from "./design.ts";
export { boilingPoint, LIQUID_KINDS, LIQUIDS, missingFor, react, stateOf } from "./liquids.ts";
export { GROUND_KINDS, GROUNDS, transmute } from "./ground.ts";
export { AGE_NAMES, ageOf, inherited, OLDEST } from "./ages.ts";
export { awaken, build, BUILDINGS, multiply, NATURES, teach, temper, unbuild } from "./gods.ts";
export { bearer, chance, favour, giftsOf, LEAPS, leanings, liveThrough, prospects, STEPS, type Leaning, type Prospect } from "./future.ts";
export { generateOrganism, introduce, originSuitability } from "./origin.ts";

/** Mutation, dispersal and speciation run once per step, so longer steps would visibly slow evolution. */
export const MAX_STEP = 4;

export function createWorld(planet: Planet, seed: number, config: Partial<Config> = {}): World {
  validatePlanet(planet);
  planet = structuredClone(planet);
  startPhysics(planet);
  return {
    planet,
    config: structuredClone({ ...DEFAULT_CONFIG, ...config }),
    time: 0,
    rngState: seed | 0,
    nextSpeciesNumber: 1,
    strains: [],
    species: {},
    events: [],
  };
}

/** Advance the world in place by one time step of `dt` cycles. */
export function step(world: World, dt = 1): void {
  if (!(dt > 0 && dt <= MAX_STEP)) throw new RangeError(`dt must be above 0 and at most ${MAX_STEP}`);
  const previousTime = world.time;
  world.time += dt;
  tryNaturalOrigin(world, dt);
  const births = updatePopulations(world, dt);
  settlingBodies(world, () => applyMutations(world, births));
  disperse(world, dt);
  world.strains = world.strains.filter((s) => s.count > 0);
  settlingBodies(world, () => mergeStrains(world));
  physicsStep(world, dt);
  chemistryStep(world, dt);
  detectSpeciation(world);
  recordHistory(world, previousTime);
}

/** Advance by a total duration, e.g. to catch up a planet nobody has visited. */
export function advance(world: World, duration: number, dt = 1): void {
  if (!(duration >= 0 && Number.isFinite(duration))) throw new RangeError("duration must be finite and not negative");
  const end = world.time + duration;
  while (end - world.time > 1e-9) step(world, Math.min(dt, end - world.time));
}

export interface PopulationSummary {
  speciesId: string;
  regionId: string;
  population: number;
  /** Distinct genetic strains. */
  strains: number;
  generation: number;
  birthRate: number;
  deathRate: number;
}

/** Read-only population table for UI or rendering. */
export function census(world: World): PopulationSummary[] {
  return [...Map.groupBy(world.strains, (s) => `${s.speciesId}|${s.regionId}`).values()].map((group) => {
    const population = group.reduce((n, s) => n + s.count, 0);
    const mean = (key: "generation" | "birthRate" | "deathRate") =>
      group.reduce((sum, s) => sum + s[key] * s.count, 0) / population;
    return {
      speciesId: group[0]!.speciesId,
      regionId: group[0]!.regionId,
      population,
      strains: group.length,
      generation: mean("generation"),
      birthRate: mean("birthRate"),
      deathRate: mean("deathRate"),
    };
  });
}
