/**
 * Evolution Engine: mutation, strain bookkeeping, speciation, extinction and history.
 *
 * There is no explicit "select the fittest" step. Mutant strains compete with their parents for
 * the same food in population.ts; better ones grow, worse ones shrink. That is natural selection.
 */
import { getRegion } from "./environment.ts";
import { distance, meanTraits, mutate, roleOf } from "./genome.ts";
import { poisson } from "./rng.ts";
import type { Genome, Species, Strain, World } from "./types.ts";

const MAX_SNAPSHOTS = 400;

/** Split this step's mutants off into new strains. One mutant strain per parent strain per step. */
export function applyMutations(world: World, birthsByStrain: Map<Strain, number>): void {
  const mutants: Strain[] = [];
  for (const [strain, births] of birthsByStrain) {
    const { genome } = strain;
    const { radiation } = getRegion(world.planet, strain.regionId);
    const damage = Math.max(0, radiation - genome.traits.radiationResistance);
    const count = Math.min(births, poisson(world, births * genome.mutationRate * (1 + 5 * damage)));
    if (count === 0) continue;
    strain.count -= count;
    mutants.push({ ...strain, count, genome: mutate(genome, world) });
  }
  world.strains = [...world.strains, ...mutants].filter((s) => s.count > 0);
}

/** Strains grouped by species and region, i.e. local populations. */
export function localPopulations(world: World): Strain[][] {
  return [...Map.groupBy(world.strains, (s) => `${s.speciesId}|${s.regionId}`).values()];
}

/** Bound the work per step by blending the most similar strains; keeps numbers and trait averages. */
export function mergeStrains(world: World): void {
  world.strains = localPopulations(world).flatMap((group) => {
    // ponytail: O(n^3) pair scan, fine for ~12-25 strains; cache distances if maxStrains grows.
    while (group.length > world.config.maxStrains) {
      let best = Infinity;
      let a = 0;
      let b = 1;
      for (let i = 0; i < group.length; i++)
        for (let j = i + 1; j < group.length; j++) {
          const d = distance(group[i]!.genome.traits, group[j]!.genome.traits);
          if (d < best) [best, a, b] = [d, i, j];
        }
      const [x, y] = [group[a]!, group[b]!];
      const count = x.count + y.count;
      x.genome = { ...x.genome, traits: meanTraits([x, y]) };
      x.generation = (x.generation * x.count + y.generation * y.count) / count;
      x.count = count;
      group.splice(b, 1);
    }
    return group;
  });
}

export function registerSpecies(
  world: World,
  name: string,
  reference: Genome,
  origin: Species["origin"],
  parentId: string | null = null,
): Species {
  const id = `sp${world.nextSpeciesNumber++}`;
  return (world.species[id] = {
    id,
    name,
    parentId,
    reference,
    role: roleOf(reference),
    origin,
    bornAt: world.time,
    status: "extant",
    endedAt: null,
    peakPopulation: 0,
    history: [],
  });
}

/**
 * Turn groups that have drifted far from their species' founding genome into new species. A group is
 * one feeding role in one region, so a species can split where it lives when some members change diet.
 */
export function detectSpeciation(world: World): void {
  const { speciationDistance, speciationMinPopulation } = world.config;
  const groups = Map.groupBy(world.strains, (s) => `${s.speciesId}|${s.regionId}|${roleOf(s.genome)}`);
  for (const group of groups.values()) {
    const { speciesId, regionId, genome } = group[0]!;
    if (group.reduce((n, s) => n + s.count, 0) < speciationMinPopulation) continue;
    const parent = world.species[speciesId]!;
    const traits = meanTraits(group);
    if (distance(traits, parent.reference.traits) < speciationDistance) continue;
    // Neighbouring regions that evolved the same way join one daughter species, not several.
    let child = Object.values(world.species).find(
      (s) =>
        s.parentId === parent.id &&
        s.status === "extant" &&
        distance(s.reference.traits, traits) < speciationDistance / 2,
    );
    if (!child) {
      const name = `${parent.name.replace(/ #\d+$/, "")} #${world.nextSpeciesNumber}`;
      child = registerSpecies(world, name, { ...genome, traits }, "speciation", parent.id);
      const where = getRegion(world.planet, regionId).name;
      world.events.push({
        time: world.time,
        type: "speciation",
        speciesId: child.id,
        regionId,
        message: `${child.name} (${child.role}) diverged from ${parent.name} (${parent.role}) in ${where}`,
      });
    }
    for (const s of group) s.speciesId = child.id;
  }
}

/** Record population peaks, periodic snapshots, and species that have ended. */
export function recordHistory(world: World, previousTime: number): void {
  const { snapshotInterval } = world.config;
  const due = Math.floor(world.time / snapshotInterval) > Math.floor(previousTime / snapshotInterval);
  const groups = Map.groupBy(world.strains, (s) => s.speciesId);
  for (const species of Object.values(world.species)) {
    if (species.status !== "extant") continue;
    const group = groups.get(species.id);
    if (!group) {
      const evolved = Object.values(world.species).some((s) => s.parentId === species.id && s.status === "extant");
      species.status = evolved ? "transformed" : "extinct";
      species.endedAt = world.time;
      world.events.push({
        time: world.time,
        type: species.status,
        speciesId: species.id,
        message: evolved
          ? `${species.name} lives on only as its daughter species`
          : `${species.name} went extinct`,
      });
      continue;
    }
    const population = group.reduce((n, s) => n + s.count, 0);
    species.peakPopulation = Math.max(species.peakPopulation, population);
    if (due || species.history.length === 0) {
      const traits = meanTraits(group);
      species.history.push({ time: world.time, population, traits });
      // Report a new role only once it is clear-cut, so species near a boundary do not flicker.
      const genome = { ...species.reference, traits };
      const role = roleOf(genome, 0.4);
      if (role !== species.role && role === roleOf(genome, 0.6)) {
        world.events.push({
          time: world.time,
          type: "diet",
          speciesId: species.id,
          message: `${species.name} changed from ${species.role} to ${role}`,
        });
        species.role = role;
      }
      // Thin old detail rather than growing without limit on ancient planets.
      if (species.history.length > MAX_SNAPSHOTS) species.history = species.history.filter((_, i) => i % 2 === 0);
    }
  }
}
