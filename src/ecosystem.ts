/** Ecosystem Engine: who eats what, competition for limited energy, recycling, and dispersal. */
import { getRegion } from "./environment.ts";
import { bodyEnergy, compatibility, domainOf, DOMAINS } from "./genome.ts";
import { poisson } from "./rng.ts";
import type { Config, Domain, Genome, Region, Strain, World } from "./types.ts";

/** Energy one organism would gather per cycle with no competition. Kleiber-style size scaling. */
export function demand(g: Genome, fitness: number): number {
  return g.traits.bodySize ** 0.75 * g.traits.metabolism * fitness * DOMAINS[domainOf(g)].pace;
}

/** A hunter needs to be this many times larger than its prey to overpower it reliably. */
const FULL_SIZE_ADVANTAGE = 4;

/** Digestion skill of a consumer for living prey of this kind. */
function skillFor(prey: Genome, eater: Genome): number {
  return prey.energySource === "consumption" ? eater.traits.eatsConsumers : eater.traits.eatsProducers;
}

/**
 * Chance, 0..1, that an attack by `eater` on living `prey` succeeds, whatever its digestion skill.
 * Producers do not run, so only their defence matters. Mobile prey can also escape by being fast or
 * by being too big to overpower.
 */
export function vulnerability(prey: Genome, eater: Genome): number {
  const exposed = 1 - 0.9 * prey.traits.defence;
  if (prey.energySource !== "consumption") return exposed;
  const ratio = eater.traits.bodySize / prey.traits.bodySize;
  const size = Math.min(1, Math.max(0, Math.log(ratio) / Math.log(FULL_SIZE_ADVANTAGE)));
  const speed = eater.traits.movementSpeed;
  return speed > 0 ? (exposed * size * speed) / (speed + prey.traits.movementSpeed) : 0;
}

export interface Inhabitant {
  strain: Strain;
  fitness: number;
}

export function inhabitants(world: World, region: Region): Inhabitant[] {
  return world.strains
    .filter((s) => s.regionId === region.id && s.count > 0)
    .map((strain) => ({ strain, fitness: compatibility(strain.genome, region, world.planet, world.config.weights) }));
}

/** Share of the dead matter in a region that this kind of life can digest. */
function digestible(region: Region, domain: Domain): number {
  if (!region.physics) return 1;
  // ponytail: energy per unit of remains is taken as equal for all domains; keep separate detritus
  // stocks if mixed-domain planets need exact shares.
  const { carbon, silicon, metal } = region.physics.remains;
  const all = carbon + silicon + metal;
  return all > 0 ? region.physics.remains[DOMAINS[domain].material] / all : 0;
}

export type Resource = "light" | "chemical" | "detritus";

/** One flow of energy per cycle. `eaten` is what the source loses, `gained` what the eater can use. */
export interface Meal {
  eater: Strain;
  food: Resource | Strain;
  eaten: number;
  gained: number;
}

/**
 * Decide every meal in a region for one cycle.
 *
 * Effort is appetite times skill, so a small new skill brings a small extra income instead of
 * diverting the eater from its main food: that is what lets diets evolve step by step. Light,
 * chemicals and dead matter are divided in proportion to effort. Living prey must be found, and gets
 * harder to find as eaters crowd in (Beddington-DeAngelis style). Nobody gains more than its
 * appetite, and no food loses more than its reachable part. Life of one domain cannot digest another.
 */
export function feed(region: Region, users: Inhabitant[], config: Config): Meal[] {
  const isConsumer = (s: Strain) => s.genome.energySource === "consumption";
  const reachable = (s: Strain) => s.count * bodyEnergy(s.genome) * config.preyAccess;

  // Total effort spent on each kind of food. Living and dead food is separate for each domain.
  const effort = { light: 0, chemical: 0 };
  const perDomain = () => ({ detritus: 0, producers: 0, consumers: 0 });
  const eating = { organic: perDomain(), silicon: perDomain(), machine: perDomain() };
  const appetites = users.map(({ strain, fitness }) => {
    const { energySource, traits } = strain.genome;
    const appetite = strain.count * demand(strain.genome, fitness);
    if (energySource === "photosynthesis") effort.light += appetite;
    else if (energySource === "chemical") effort.chemical += appetite;
    else {
      const effort = eating[domainOf(strain.genome)];
      effort.detritus += appetite * traits.eatsDetritus;
      effort.producers += (appetite * traits.eatsProducers) / config.assimilation;
      effort.consumers += (appetite * traits.eatsConsumers) / config.assimilation;
    }
    return appetite;
  });

  // Prey energy in reach of each eater, leaving out its own species.
  const living = { organic: perDomain(), silicon: perDomain(), machine: perDomain() };
  const ownKind = new Map<string, number>();
  for (const { strain } of users) {
    const energy = reachable(strain);
    living[domainOf(strain.genome)][isConsumer(strain) ? "consumers" : "producers"] += energy;
    if (isConsumer(strain)) ownKind.set(strain.speciesId, (ownKind.get(strain.speciesId) ?? 0) + energy);
  }

  const share = (available: number, wanted: number) => (wanted > 0 ? Math.min(1, available / wanted) : 0);
  const meals: Meal[] = [];
  users.forEach(({ strain: eater }, i) => {
    const appetite = appetites[i]!;
    if (appetite <= 0) return;
    const { energySource, traits } = eater.genome;
    if (energySource !== "consumption") {
      const food = energySource === "photosynthesis" ? "light" : "chemical";
      const eaten = appetite * share(region[food], effort[food]);
      if (eaten > 0) meals.push({ eater, food, eaten, gained: eaten });
      return;
    }
    const plate: Meal[] = [];
    const domain = domainOf(eater.genome);
    const [rivals, prey] = [eating[domain], living[domain]];
    const remains = region.detritus * digestible(region, domain) * config.detritusAccess;
    const carrion = appetite * traits.eatsDetritus * share(remains, rivals.detritus);
    if (carrion > 0) plate.push({ eater, food: "detritus", eaten: carrion, gained: carrion });
    for (const { strain: target } of users) {
      const skill = skillFor(target.genome, eater.genome);
      if (skill <= 0 || target.speciesId === eater.speciesId || domainOf(target.genome) !== domain) continue;
      const hunting = isConsumer(target);
      const field = hunting
        ? prey.consumers - ownKind.get(eater.speciesId)! + rivals.consumers
        : prey.producers + rivals.producers;
      const attacks = ((appetite * skill) / config.assimilation) * (reachable(target) / field);
      const eaten = attacks * vulnerability(target.genome, eater.genome);
      if (eaten > 0) plate.push({ eater, food: target, eaten, gained: eaten * config.assimilation });
    }
    const fullness = plate.reduce((sum, m) => sum + m.gained, 0) / appetite;
    if (fullness > 1)
      for (const m of plate) {
        m.eaten /= fullness;
        m.gained /= fullness;
      }
    meals.push(...plate);
  });
  return meals;
}

export interface FoodWebLink {
  /** Species id. */
  eater: string;
  /** Species id, or a non-living resource. */
  food: string;
  /** Energy leaving the food per cycle. */
  energy: number;
}

/** Who currently eats whom in a region, summed by species. For UI; changes nothing. */
export function foodWeb(world: World, regionId: string): FoodWebLink[] {
  const region = getRegion(world.planet, regionId);
  const links = new Map<string, FoodWebLink>();
  for (const { eater, food, eaten } of feed(region, inhabitants(world, region), world.config)) {
    const foodId = typeof food === "string" ? food : food.speciesId;
    const key = `${eater.speciesId}|${foodId}`;
    const link = links.get(key) ?? { eater: eater.speciesId, food: foodId, energy: 0 };
    link.energy += eaten;
    links.set(key, link);
  }
  return [...links.values()].sort((a, b) => b.energy - a.energy);
}

/** Remove what was eaten or decayed, add a share of newly dead biomass and feeding waste. */
export function updateDetritus(region: Region, dead: number, eaten: number, dt: number, config: Config): void {
  const left = Math.max(0, region.detritus - eaten);
  region.detritus = left * Math.exp(-config.detritusDecay * dt) + dead * config.recycling;
}

/** Move a few organisms to neighbouring regions. Arrival is blind: most may land somewhere lethal. */
export function disperse(world: World, dt: number): void {
  const arrivals: Strain[] = [];
  for (const s of world.strains) {
    const { neighbours } = getRegion(world.planet, s.regionId);
    const perNeighbour = s.count * world.config.dispersal * s.genome.traits.movementSpeed * dt;
    for (const regionId of neighbours) {
      const moving = Math.min(s.count, poisson(world, perNeighbour / neighbours.length));
      if (moving === 0) continue;
      s.count -= moving;
      arrivals.push({ ...s, regionId, count: moving });
    }
  }
  world.strains.push(...arrivals);
}
