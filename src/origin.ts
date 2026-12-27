/** Life Origin Engine: natural emergence, environment-based generation, and deliberate introduction. */
import { getRegion } from "./environment.ts";
import { registerSpecies } from "./evolution.ts";
import { bodyEnergy, domainOf, DOMAINS, validateGenome } from "./genome.ts";
import { random, type RandomState } from "./rng.ts";
import type { Domain, Genome, Planet, Region, Species, World } from "./types.ts";

const FOUNDERS = 100;

/**
 * How promising a region is for life to begin, 0..1. Fictional: needs liquid-range temperature,
 * water and an energy source, and is hindered by radiation. Silicon life instead needs great heat and
 * silicon within reach. Machines never arise by themselves; someone has to build the first one.
 */
export function originSuitability(region: Region, domain: Domain = "organic"): number {
  const { temperature: t, water, radiation, light, chemical } = region;
  const energy = Math.max(light, chemical);
  if (domain === "silicon")
    return t > 200 && t < 600 && region.physics?.free.silicon ? (1 - radiation) * (energy / (energy + 1000)) : 0;
  if (domain === "machine" || t <= 0 || t >= 120) return 0;
  return water * (1 - radiation) * (energy / (energy + 1000));
}

/** Generate a primitive organism roughly suited to a region. Deliberately imperfect. */
export function generateOrganism(planet: Planet, region: Region, rng: RandomState, domain: Domain = "organic"): Genome {
  const between = (lo: number, hi: number) => lo + random(rng) * (hi - lo);
  const centre = region.temperature + between(-10, 10);
  const halfWidth = between(12, 25);
  // Real microbes hardly notice gravity. Planets without physics keep their original, narrower rule.
  const ease = planet.physics ? 3 : 1;
  return {
    traits: {
      bodySize: between(0.1, 1),
      temperatureMin: centre - halfWidth,
      temperatureMax: centre + halfWidth,
      gravityMin: Math.max(0, planet.gravity - between(0.1, 0.5) * ease),
      gravityMax: Math.min(10, planet.gravity + between(0.1, 0.5) * ease),
      radiationResistance: Math.min(1, region.radiation * between(0.6, 1.2)),
      waterNeed: DOMAINS[domain].needsWater ? Math.max(0.02, region.water * between(0.5, 1)) : 0.02,
      metabolism: between(0.8, 1.2),
      movementSpeed: between(0, 0.5),
      reproductionRate: between(0.8, 1.5),
      lifespan: between(10, 25),
      defence: 0,
      eatsDetritus: 0,
      eatsProducers: 0,
      eatsConsumers: 0,
    },
    energySource: region.light > region.chemical ? "photosynthesis" : "chemical",
    ...(domain !== "organic" && { domain }),
    mutationRate: 0.01,
  };
}

/** Take the founders' matter and energy from the region. False if it does not have enough. */
function drawFounders(planet: Planet, region: Region, genome: Genome, count: number): boolean {
  const { physics } = region;
  if (!physics) return true;
  const { material } = DOMAINS[domainOf(genome)];
  const [mass, energy] = [count * genome.traits.bodySize, count * bodyEnergy(genome)];
  if (physics.free[material] < mass || physics.fuel < energy) return false;
  physics.free[material] -= mass;
  if (material === "carbon") planet.physics!.crust!.rust += mass;
  physics.fuel -= energy;
  return true;
}

export function settle(
  world: World, species: Species, regionId: string, count: number, how = "", genome = species.reference, generation = 0,
): void {
  world.strains.push({
    speciesId: species.id,
    regionId,
    count,
    generation,
    genome: structuredClone(genome),
    birthRate: 0,
    deathRate: 0,
  });
  world.events.push({
    time: world.time,
    type: how ? "arrived" : species.origin,
    speciesId: species.id,
    regionId,
    message: `${count} ${species.name} ${how ? "arrived" : species.origin} in ${getRegion(world.planet, regionId).name}${how && ` ${how}`}`,
  });
}

/** Release a designed organism. It gets no protection: the ecosystem decides whether it lives. */
export function introduce(world: World, name: string, genome: Genome, regionId: string, count: number): Species {
  validateGenome(genome);
  getRegion(world.planet, regionId);
  if (!Number.isInteger(count) || count <= 0) throw new RangeError("count must be a positive whole number");
  const species = registerSpecies(world, name, structuredClone(genome), "introduced");
  settle(world, species, regionId, count);
  const { physics } = world.planet;
  if (physics) physics.ledger!.imported += count * bodyEnergy(genome);
  return species;
}

/** Which domain could arise here most easily, and how promising the region is for it. */
export function bestOrigin(region: Region): { domain: Domain; suitability: number } {
  const [organic, silicon] = [originSuitability(region), originSuitability(region, "silicon")];
  return silicon > organic ? { domain: "silicon", suitability: silicon } : { domain: "organic", suitability: organic };
}

/** Life begins in a region, built from the region's own matter and fuel. Undefined if it has too little. */
export function emerge(world: World, region: Region, genome: Genome): Species | undefined {
  if (!drawFounders(world.planet, region, genome, FOUNDERS)) return undefined;
  const species = registerSpecies(world, `Primordia ${world.nextSpeciesNumber}`, genome, "emerged");
  settle(world, species, region.id, FOUNDERS);
  return species;
}

/** Dead matter that must lie unused before something can arise that lives on it. */
const SCAVENGER_FOOD = 2000;

/**
 * Give each lifeless region its chance. Occupied regions are skipped: existing life eats the
 * ingredients. The exception is unused dead matter (on planets with physics): it can give rise to the
 * first scavenger, from which grazers and hunters may evolve.
 */
export function tryNaturalOrigin(world: World, dt: number): void {
  const { originRate } = world.config;
  if (originRate <= 0) return;
  const occupied = new Set(world.strains.map((s) => s.regionId));
  for (const region of world.planet.regions) {
    if (occupied.has(region.id)) {
      if (!region.physics || region.detritus < SCAVENGER_FOOD) continue;
      const locals = world.strains.filter((s) => s.regionId === region.id);
      if (locals.some((s) => s.genome.energySource === "consumption")) continue;
      if (random(world) >= -Math.expm1(-originRate * dt)) continue;
      const domain = domainOf(locals[0]!.genome);
      if (domain === "machine") continue;
      const plain = generateOrganism(world.planet, region, world, domain);
      emerge(world, region, { ...plain, energySource: "consumption", traits: { ...plain.traits, bodySize: 2, movementSpeed: 0.8, eatsDetritus: 1 } });
      continue;
    }
    const { domain, suitability } = bestOrigin(region);
    if (random(world) >= -Math.expm1(-originRate * suitability * dt)) continue;
    emerge(world, region, generateOrganism(world.planet, region, world, domain));
  }
}
