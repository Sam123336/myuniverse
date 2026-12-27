import assert from "node:assert/strict";
import { test } from "node:test";
import { cinderworm, mosscrawler, razorback, ventothrix, volcanicPlanet } from "../examples/volcanic.ts";
import { feed, inhabitants } from "../src/ecosystem.ts";
import { detectSpeciation } from "../src/evolution.ts";
import { maintenance, mutate } from "../src/genome.ts";
import { advance, createWorld, introduce, meanTraits, roleOf, type Genome, type Planet, type World } from "../src/index.ts";

const planet: Planet = {
  ...volcanicPlanet,
  regions: [{
    id: "r", name: "Test Region", temperature: 50, radiation: 0, water: 1,
    light: 0, chemical: 60_000, detritus: 0, neighbours: [],
  }],
};
const withTraits = (g: Genome, traits: Partial<Genome["traits"]>): Genome => ({ ...g, traits: { ...g.traits, ...traits } });

/** Usable energy per cycle that one extra organism with this genome would get in this world. */
function income(w: World, genome: Genome): number {
  const lone = { ...w.strains[0]!, speciesId: "visitor", count: 1, genome };
  const visited = { ...w, strains: [...w.strains, lone] };
  const region = w.planet.regions[0]!;
  return feed(region, inhabitants(visited, region), w.config)
    .filter((m) => m.eater === lone)
    .reduce((sum, m) => sum + m.gained, 0);
}

test("diet is inherited with small changes, and only by organisms that eat", () => {
  const rng = { rngState: 1 };
  let changed = 0;
  for (let i = 0; i < 500; i++) {
    const plant = mutate(ventothrix, rng).traits;
    assert.deepEqual([plant.eatsDetritus, plant.eatsProducers, plant.eatsConsumers], [0, 0, 0]);
    const worm = mutate(cinderworm, rng).traits;
    assert.ok(worm.eatsProducers < 0.3 && worm.eatsConsumers < 0.3);
    if (worm.eatsProducers > 0) changed++;
  }
  assert.ok(changed > 20 && changed < 250);
});

test("every small step towards an unused food pays off", () => {
  // Regression: skill used to be counted twice, so beginners at a new food lost out to non-users.
  const w = createWorld(planet, 1);
  introduce(w, "Plant", ventothrix, "r", 20_000);
  introduce(w, "Worm", { ...cinderworm, mutationRate: 0 }, "r", 2000);
  advance(w, 300);
  const net = (eatsProducers: number) => {
    const g = withTraits(cinderworm, { eatsProducers });
    const { bodySize } = g.traits;
    return income(w, g) - maintenance(g.traits) * bodySize ** 0.75;
  };
  const steps = [0, 0.02, 0.05, 0.1, 0.2, 0.4].map(net);
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i]! > steps[i - 1]!, `${steps}`);
});

test("combining plants with flesh costs more than combining meat with carrion", () => {
  const cost = (d: number, p: number, c: number) =>
    maintenance({ ...razorback.traits, eatsDetritus: d, eatsProducers: p, eatsConsumers: c });
  const specialist = cost(0, 0, 1);
  assert.ok(cost(1, 0, 1) > specialist);
  assert.ok(cost(0, 1, 1) > cost(1, 0, 1));
});

const grazingSkill = (seed: number, withGrazers: boolean) => {
  const w = createWorld(planet, seed);
  introduce(w, "Plant", ventothrix, "r", 20_000);
  if (withGrazers) introduce(w, "Grazer", mosscrawler, "r", 1000);
  const worm = introduce(w, "Worm", cinderworm, "r", 1000);
  advance(w, 2500, 2);
  const family = w.strains.filter((s) => {
    for (let id: string | null = s.speciesId; id; id = w.species[id]!.parentId) if (id === worm.id) return true;
    return false;
  });
  return meanTraits(family).eatsProducers;
};

test("a vacant niche is filled by evolution; an occupied one stays closed", () => {
  for (const seed of [1, 2, 3]) {
    const vacant = grazingSkill(seed, false);
    const occupied = grazingSkill(seed, true);
    assert.ok(vacant > 0.4, `vacant, seed ${seed}: ${vacant}`);
    assert.ok(occupied < 0.25, `occupied, seed ${seed}: ${occupied}`);
  }
});

test("a species splits in place when some members change diet", () => {
  const w = createWorld(planet, 1);
  const worm = introduce(w, "Worm", cinderworm, "r", 1000);
  const original = w.strains[0]!;
  w.strains.push({ ...original, count: 500, genome: withTraits(cinderworm, { eatsDetritus: 0.2, eatsProducers: 0.9 }) });
  detectSpeciation(w);
  assert.equal(original.speciesId, worm.id);
  const child = w.species[w.strains[1]!.speciesId]!;
  assert.equal(child.parentId, worm.id);
  assert.equal(child.role, "grazer");
  assert.match(w.events.at(-1)!.message, /\(grazer\) diverged from Worm \(decomposer\)/);
});

test("a change of role within a species is recorded once", () => {
  const w = createWorld(planet, 1, { speciationDistance: Infinity, snapshotInterval: 1 });
  introduce(w, "Plant", { ...ventothrix, mutationRate: 0 }, "r", 50_000);
  const worm = introduce(w, "Worm", { ...cinderworm, mutationRate: 0 }, "r", 1000);
  advance(w, 5);
  for (const s of w.strains) if (s.speciesId === worm.id) s.genome = withTraits(cinderworm, { eatsProducers: 0.9 });
  advance(w, 20);
  assert.equal(worm.role, "omnivore");
  assert.equal(roleOf(worm.reference), "decomposer");
  assert.equal(w.events.filter((e) => e.type === "diet").length, 1);
});
