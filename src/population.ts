/** Population Simulation: births and deaths of whole strains, never of individuals. */
import { demand, feed, inhabitants, updateDetritus } from "./ecosystem.ts";
import { exchangeGases } from "./chemistry.ts";
import { bodyEnergy, domainOf, DOMAINS, maintenance } from "./genome.ts";
import { addHeat, bodiesIn, MATERIALS } from "./physics.ts";
import { poisson } from "./rng.ts";
import type { Config, Genome, Material, Strain, World } from "./types.ts";

export interface VitalRates {
  /** Per capita, per cycle. */
  birth: number;
  death: number;
}

/**
 * Birth and death rates given survival compatibility and the share of food obtained (both 0..1).
 * Larger bodies live at a slower tempo (size^-0.25), which changes speed but not who wins.
 */
export function vitalRates(g: Genome, fitness: number, foodShare: number, config: Config): VitalRates {
  const t = g.traits;
  const { pace, upkeep } = DOMAINS[domainOf(g)];
  const tempo = t.bodySize ** -0.25 * pace;
  const surplus = t.metabolism * fitness * foodShare - maintenance(t) - upkeep;
  return {
    birth: tempo * t.reproductionRate * Math.max(0, surplus),
    death: tempo * (1 / t.lifespan + config.starvation * Math.max(0, -surplus)) + config.harshness * (1 - fitness),
  };
}

/**
 * Expected births and deaths over dt at constant rates. This is the exact integral, so
 * count + births - deaths = count * exp((birth - death) * dt) and can never go negative.
 */
export function expectedChange(count: number, { birth, death }: VitalRates, dt: number) {
  const net = birth - death;
  const exposure = Math.abs(net * dt) < 1e-9 ? count * dt : (count * Math.expm1(net * dt)) / net;
  return { births: birth * exposure, deaths: death * exposure };
}

/** Longest step over which food shares may be treated as constant. */
const MAX_FOOD_STEP = 1;

/**
 * Advance all populations by dt, in substeps so that competition for food stays accurate when the
 * rest of the engine takes large steps. Returns births per surviving strain, which mutation needs.
 */
export function updatePopulations(world: World, dt: number): Map<Strain, number> {
  const births = new Map<Strain, number>();
  const substeps = Math.ceil(dt / MAX_FOOD_STEP);
  for (let i = 0; i < substeps; i++) populationSubstep(world, dt / substeps, births);
  world.strains = world.strains.filter((s) => s.count > 0);
  return births;
}

function populationSubstep(world: World, dt: number, birthsByStrain: Map<Strain, number>): void {
  const { planet, config } = world;
  for (const region of planet.regions) {
    const { physics } = region;
    const users = inhabitants(world, region);
    const before = physics && bodiesIn(world.strains, region.id).energy + region.detritus;
    const gained = new Map<Strain, number>();
    const lost = new Map<Strain, number>();
    let detritusEaten = 0;
    let captured = 0;
    let burnt = 0;
    let dead = 0;
    /** Remains eaten by each domain, and matter in the newly dead, by material. */
    const cleared = { carbon: 0, silicon: 0, metal: 0 };
    const fallen = { carbon: 0, silicon: 0, metal: 0 };
    /** Matter each eater digests out of its food. */
    const digested = new Map<Strain, number>();
    const edible = { carbon: 0, silicon: 0, metal: 0 };
    if (physics) {
      const total = physics.remains.carbon + physics.remains.silicon + physics.remains.metal;
      for (const m of MATERIALS) edible[m] = total > 0 ? (region.detritus * physics.remains[m]) / total : 0;
    }
    for (const meal of feed(region, users, config)) {
      gained.set(meal.eater, (gained.get(meal.eater) ?? 0) + meal.gained);
      if (meal.food === "detritus") {
        detritusEaten += meal.eaten * dt;
        const { material } = DOMAINS[domainOf(meal.eater.genome)];
        cleared[material] += meal.eaten * dt;
        if (physics) {
          const mass = (meal.eaten * dt * physics.remains[material]) / edible[material];
          digested.set(meal.eater, (digested.get(meal.eater) ?? 0) + mass);
        }
      } else if (typeof meal.food === "string") {
        captured += meal.eaten * dt;
        if (meal.food === "chemical") burnt += meal.eaten * dt;
      }
      if (typeof meal.food === "string") continue;
      lost.set(meal.food, (lost.get(meal.food) ?? 0) + meal.eaten);
      dead += (meal.eaten - meal.gained) * dt;
      const { traits } = meal.food.genome;
      const mass = (meal.gained * dt * traits.bodySize) / bodyEnergy(meal.food.genome);
      digested.set(meal.eater, (digested.get(meal.eater) ?? 0) + mass);
    }
    const plans = users.map(({ strain, fitness }) => {
      const { genome } = strain;
      const energy = bodyEnergy(genome);
      const intake = gained.get(strain) ?? 0;
      const appetite = strain.count * demand(genome, fitness);
      const rates = vitalRates(genome, fitness, appetite > 0 ? intake / appetite : 0, config);
      return { strain, energy, intake, rates, material: DOMAINS[domainOf(genome)].material };
    });
    // Growth needs matter as well as energy. Eaters use the matter in their food first; the rest comes
    // from the free stock, and when that is short everyone gets the same share of what they lack.
    const needs = new Map<Strain, { all: number; fromFood: number }>();
    const wanted = { carbon: 0, silicon: 0, metal: 0 };
    if (physics)
      for (const { strain, energy, intake, rates, material } of plans) {
        const all = Math.min(strain.count * rates.birth, intake / energy) * dt * strain.genome.traits.bodySize;
        const fromFood = Math.min(all, digested.get(strain) ?? 0);
        needs.set(strain, { all, fromFood });
        wanted[material] += all - fromFood;
      }
    const stock = physics && { ...physics.free };
    const supplied = (strain: Strain, material: Material): number => {
      const need = needs.get(strain);
      if (!stock || !need || need.all <= 0) return 1;
      const share = wanted[material] > 0 ? Math.min(1, Math.max(0, stock[material]) / wanted[material]) : 1;
      return (need.fromFood + (need.all - need.fromFood) * share) / need.all;
    };
    /** Carbon built into new bodies, by energy source, and carbon set free by digestion and decay. */
    const built = { photosynthesis: 0, chemical: 0, consumption: 0 };
    let freed = 0;
    for (const { strain, energy, intake, rates, material } of plans) {
      const size = strain.genome.traits.bodySize;
      const killRate = (lost.get(strain) ?? 0) / energy / strain.count;
      // Predation first, then births and deaths among the survivors. Random whole numbers:
      // negligible for big populations, decisive for tiny ones.
      const killed = Math.min(strain.count, poisson(world, killRate * strain.count * dt));
      strain.count -= killed;
      const expected = expectedChange(strain.count, rates, dt);
      // Growth compounds within a step, so cap it: offspring cannot cost more than was eaten.
      const births = poisson(world, Math.min(expected.births, (intake * dt) / energy) * supplied(strain, material));
      const deaths = Math.min(strain.count + births, poisson(world, expected.deaths));
      strain.count += births - deaths;
      strain.generation += rates.birth * dt;
      strain.birthRate = rates.birth;
      strain.deathRate = rates.death + killRate;
      birthsByStrain.set(strain, Math.min((birthsByStrain.get(strain) ?? 0) + births, strain.count));
      dead += deaths * energy;
      // The digested part of prey is free for its eaters' growth; chance can leave a tiny debt, repaid next step.
      if (physics) physics.free[material] += (killed * config.assimilation - births) * size;
      if (material === "carbon") {
        built[strain.genome.energySource] += births * size;
        freed += killed * config.assimilation * size;
      }
      fallen[material] += (killed * (1 - config.assimilation) + deaths) * size;
    }
    if (physics) {
      // Eating and decay set material free again; this is why ecosystems need recyclers.
      for (const m of MATERIALS) {
        const kept = (edible[m] > 0 ? Math.max(0, 1 - cleared[m] / edible[m]) : 1) * Math.exp(-config.detritusDecay * dt);
        physics.free[m] += physics.remains[m] * (1 - kept);
        if (m === "carbon") freed += physics.remains[m] * (1 - kept);
        physics.remains[m] = physics.remains[m] * kept + fallen[m];
      }
    }
    updateDetritus(region, dead, detritusEaten, dt, config);
    if (physics) {
      // Energy life no longer holds has become heat. Captured light is added when physicsStep warms the ground.
      const stored = bodiesIn(world.strains, region.id).energy + region.detritus - before!;
      const ledger = planet.physics!.ledger!;
      ledger.captured += captured;
      ledger.wasteHeat += captured - stored;
      physics.fuel -= burnt;
      addHeat(world, region, burnt - stored);
      // Eaters grow from digested carbon; only what is left over is breathed out.
      const breathed = freed - built.consumption;
      if (built.photosynthesis + built.chemical > 0 || breathed !== 0)
        exchangeGases(world, region, built.photosynthesis, built.chemical + Math.max(0, -breathed), Math.max(0, breathed));
    }
  }
}
