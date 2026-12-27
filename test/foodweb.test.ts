import assert from "node:assert/strict";
import { test } from "node:test";
import { cinderworm, mosscrawler, razorback, ventothrix, volcanicPlanet } from "../examples/volcanic.ts";
import { feed, inhabitants } from "../src/ecosystem.ts";
import { bodyEnergy } from "../src/genome.ts";
import {
  advance, createWorld, foodWeb, introduce, meanTraits, roleOf, step, validateGenome, vulnerability,
  type Config, type Genome, type Planet, type Region, type World,
} from "../src/index.ts";

const place = (patch: Partial<Region> = {}): Planet => ({
  ...volcanicPlanet,
  regions: [{
    id: "r", name: "Test Region", temperature: 50, radiation: 0, water: 1,
    light: 0, chemical: 60_000, detritus: 0, neighbours: [], ...patch,
  }],
});
const withTraits = (g: Genome, traits: Partial<Genome["traits"]>): Genome => ({ ...g, traits: { ...g.traits, ...traits } });
const inert = (g: Genome): Genome => ({ ...g, mutationRate: 0 });
const total = (w: World, speciesId: string) =>
  w.strains.filter((s) => s.speciesId === speciesId).reduce((n, s) => n + s.count, 0);

function chain(seed: number, levels: 1 | 2 | 3, config: Partial<Config> = {}, evolve = false) {
  const prepare = evolve ? (g: Genome) => g : inert;
  const w = createWorld(place(), seed, config);
  const plant = introduce(w, "Plant", prepare(ventothrix), "r", 50_000).id;
  const grazer = levels > 1 ? introduce(w, "Grazer", prepare(mosscrawler), "r", 2000).id : "";
  const predator = levels > 2 ? introduce(w, "Predator", prepare(razorback), "r", 100).id : "";
  return { w, plant, grazer, predator };
}

test("roles follow from energy source and diet", () => {
  assert.equal(roleOf(ventothrix), "producer");
  assert.equal(roleOf(cinderworm), "decomposer");
  assert.equal(roleOf(mosscrawler), "grazer");
  assert.equal(roleOf(razorback), "predator");
  assert.equal(roleOf(withTraits(razorback, { eatsDetritus: 0.8 })), "omnivore");
  assert.throws(() => validateGenome(withTraits(razorback, { eatsConsumers: 0 })), /diet/);
  assert.throws(() => validateGenome(withTraits(ventothrix, { eatsConsumers: 1 })), /diet/);
});

test("vulnerability: defence, size and speed all matter", () => {
  const v = (prey: Partial<Genome["traits"]>, hunter: Partial<Genome["traits"]> = {}) =>
    vulnerability(withTraits(mosscrawler, prey), withTraits(razorback, hunter));
  assert.ok(v({}) > 0);
  assert.ok(v({ defence: 1 }) < v({ defence: 0 }));
  assert.ok(v({ movementSpeed: 3 }) < v({}));
  assert.ok(v({}, { movementSpeed: 3 }) > v({}));
  assert.equal(v({ bodySize: 25 }), 0, "prey larger than the hunter is safe");
  assert.equal(v({ movementSpeed: 0 }, { movementSpeed: 0 }), 0, "an immobile hunter catches nothing");
});

test("feeding: no food loses more than its reachable part, no eater exceeds its appetite", () => {
  const { w } = chain(1, 3);
  introduce(w, "Omnivore", withTraits(razorback, { eatsProducers: 0.7, eatsDetritus: 0.4 }), "r", 100_000);
  w.planet.regions[0]!.detritus = 500;
  const region = w.planet.regions[0]!;
  const users = inhabitants(w, region);
  const meals = feed(region, users, w.config);
  for (const { strain, fitness } of users) {
    const g = strain.genome;
    const eaten = meals.filter((m) => m.food === strain).reduce((n, m) => n + m.eaten, 0);
    const gained = meals.filter((m) => m.eater === strain).reduce((n, m) => n + m.gained, 0);
    assert.ok(eaten <= strain.count * bodyEnergy(g) * w.config.preyAccess * (1 + 1e-9));
    assert.ok(gained <= strain.count * g.traits.bodySize ** 0.75 * g.traits.metabolism * fitness * (1 + 1e-9));
  }
  const detritus = meals.filter((m) => m.food === "detritus").reduce((n, m) => n + m.eaten, 0);
  assert.ok(detritus <= region.detritus * w.config.detritusAccess * (1 + 1e-9));
});

test("energy: a food chain with no energy input only ever runs down", () => {
  for (const dt of [0.5, 1, 4]) {
    const w = createWorld(place({ chemical: 0, detritus: 1_000_000 }), 3, { recycling: 1, detritusDecay: 0 });
    introduce(w, "Worm", inert(withTraits(cinderworm, { reproductionRate: 4 })), "r", 2000);
    introduce(w, "Hunter", inert(withTraits(razorback, { reproductionRate: 4 })), "r", 100);
    const energy = () =>
      w.planet.regions[0]!.detritus + w.strains.reduce((sum, s) => sum + s.count * bodyEnergy(s.genome), 0);
    const start = energy();
    for (let t = 0; t < 200; t += dt) {
      step(w, dt);
      assert.ok(energy() < start * 1.02, `dt ${dt}: ${energy()} exceeds ${start}`);
    }
    assert.ok(energy() < start * 0.5);
  }
});

test("predators starve without prey", () => {
  const w = createWorld(place(), 1);
  introduce(w, "Plant", ventothrix, "r", 1000);
  const hunter = introduce(w, "Hunter", razorback, "r", 500);
  advance(w, 300);
  assert.equal(hunter.status, "extinct");
});

test("trophic cascade: grazers suppress producers, predators bring them back", () => {
  const [one, two, three] = ([1, 2, 3] as const).map((levels) => {
    const c = chain(4, levels);
    advance(c.w, 600);
    return c;
  });
  const plants = [one!, two!, three!].map((c) => total(c.w, c.plant));
  assert.ok(plants[1]! < plants[0]! * 0.9, `grazing: ${plants}`);
  assert.ok(plants[2]! > plants[1]! * 1.05, `cascade: ${plants}`);
  assert.ok(total(three!.w, three!.grazer) < total(two!.w, two!.grazer) * 0.9);
});

test("three levels coexist, thin out towards the top, and agree across time steps", () => {
  const sizes = [0.5, 1, 4].map((dt) => {
    const c = chain(5, 3);
    advance(c.w, 800, dt);
    return [c.plant, c.grazer, c.predator].map((id) => total(c.w, id));
  });
  for (const [plants, grazers, predators] of sizes as [number, number, number][])
    assert.ok(plants > grazers * 5 && grazers > predators * 5 && predators > 20, `${sizes.join(" | ")}`);
  for (const level of [0, 1, 2])
    for (const s of sizes) assert.ok(Math.abs(s[level]! / sizes[0]![level]! - 1) < 0.35, `${sizes.join(" | ")}`);
});

test("arms race: grazed producers evolve more defence than ungrazed ones", () => {
  const defence = (levels: 1 | 2, seed: number) => {
    const c = chain(seed, levels, { speciationDistance: Infinity }, true);
    advance(c.w, 1000);
    return meanTraits(c.w.strains.filter((s) => s.speciesId === c.plant)).defence;
  };
  const seeds = [1, 2, 3, 4];
  const mean = (levels: 1 | 2) => seeds.reduce((sum, seed) => sum + defence(levels, seed), 0) / seeds.length;
  const [free, grazed] = [mean(1), mean(2)];
  assert.ok(grazed > free + 0.05, `ungrazed ${free}, grazed ${grazed}`);
});

test("foodWeb reports the real links and changes nothing", () => {
  const c = chain(6, 3);
  advance(c.w, 50);
  const before = JSON.stringify(c.w);
  const links = foodWeb(c.w, "r").map((l) => `${l.eater}<${l.food}`).sort();
  assert.deepEqual(links, [`${c.plant}<chemical`, `${c.grazer}<${c.plant}`, `${c.predator}<${c.grazer}`].sort());
  assert.equal(JSON.stringify(c.w), before);
});
