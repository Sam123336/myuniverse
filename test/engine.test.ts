import assert from "node:assert/strict";
import { test } from "node:test";
import { ashmat, cinderworm, frostling, pyrolith, ventothrix, volcanicPlanet } from "../examples/volcanic.ts";
import { bodyEnergy, distance, maintenance, mutate, TRAIT_NAMES, TRAITS } from "../src/genome.ts";
import {
  advance, census, changeRegion, compatibility, createWorld, DEFAULT_CONFIG, generateOrganism, introduce,
  meanTraits, originSuitability, step, validateGenome, type Genome, type Planet, type Region, type World,
} from "../src/index.ts";
import { expectedChange, vitalRates } from "../src/population.ts";
import { poisson } from "../src/rng.ts";

const { weights } = DEFAULT_CONFIG;
const near = (a: number, b: number, tolerance: number) =>
  assert.ok(Math.abs(a - b) <= tolerance, `${a} is not within ${tolerance} of ${b}`);

function onePlace(patch: Partial<Region> = {}): Planet {
  return {
    ...volcanicPlanet,
    regions: [{
      id: "r", name: "Test Region", temperature: 50, radiation: 0, water: 1,
      light: 0, chemical: 3000, detritus: 0, neighbours: [], ...patch,
    }],
  };
}
const withTraits = (g: Genome, traits: Partial<Genome["traits"]>): Genome => ({ ...g, traits: { ...g.traits, ...traits } });
const inert = (g: Genome): Genome => ({ ...g, mutationRate: 0 });
const total = (w: World, speciesId?: string) =>
  w.strains.filter((s) => !speciesId || s.speciesId === speciesId).reduce((n, s) => n + s.count, 0);

// --- Survival ---

test("survival: comfortable habitat scores 1, any lethal factor scores 0", () => {
  const fit = (p: Planet, g = ventothrix) => compatibility(g, p.regions[0]!, p, weights);
  assert.equal(fit(onePlace()), 1);
  assert.equal(fit(onePlace({ temperature: 160 })), 0, "perfect gravity must not offset lethal heat");
  assert.equal(fit(onePlace({ water: 0 })), 0);
  assert.equal(fit(onePlace({ radiation: 1 })), 0);
  assert.equal(fit({ ...onePlace(), gravity: 5 }), 0);
});

test("survival: falls off gradually outside the tolerated range", () => {
  const at = (temperature: number) => {
    const p = onePlace({ temperature });
    return compatibility(ventothrix, p.regions[0]!, p, weights);
  };
  assert.ok(at(65) > at(70) && at(70) > at(80) && at(80) > 0);
});

test("survival: respiration depends on the partial pressure of the gas", () => {
  const g: Genome = { ...ventothrix, respiration: { gas: "oxygen", minPressure: 0.2 } };
  const air = (oxygen: number): Planet => ({ ...onePlace(), atmosphere: { pressure: 1, composition: { oxygen } } });
  const fit = (p: Planet) => compatibility(g, p.regions[0]!, p, weights);
  assert.equal(fit(air(0)), 0);
  near(fit(air(0.1)), 0.5, 1e-9);
  assert.equal(fit(air(0.3)), 1);
});

// --- Population arithmetic ---

test("population: N + births - deaths matches exponential growth and never goes negative", () => {
  for (const rates of [{ birth: 0.3, death: 0.1 }, { birth: 0.1, death: 0.9 }, { birth: 0.2, death: 0.2 }, { birth: 0, death: 50 }])
    for (const dt of [0.1, 1, 4]) {
      const { births, deaths } = expectedChange(1000, rates, dt);
      near(1000 + births - deaths, 1000 * Math.exp((rates.birth - rates.death) * dt), 1e-6);
      assert.ok(births >= 0 && deaths >= 0);
    }
});

test("population: grows when food is plentiful, then levels off at what the energy supports", () => {
  const w = createWorld(onePlace(), 1);
  introduce(w, "V", inert(ventothrix), "r", 100);
  advance(w, 10);
  assert.ok(total(w) > 300);
  advance(w, 290);
  const settled = total(w);
  advance(w, 200);
  near(total(w), settled, settled * 0.1);

  const rich = createWorld(onePlace({ chemical: 6000 }), 1);
  introduce(rich, "V", inert(ventothrix), "r", 100);
  advance(rich, 500);
  near(total(rich) / total(w), 2, 0.2);
});

test("population: starves without energy", () => {
  const w = createWorld(onePlace({ chemical: 0 }), 1);
  const s = introduce(w, "V", ventothrix, "r", 1000);
  advance(w, 200);
  assert.equal(s.status, "extinct");
});

test("population: settled size does not depend on the time step", () => {
  const run = (dt: number) => {
    const w = createWorld(onePlace(), 7);
    introduce(w, "V", inert(ventothrix), "r", 100);
    introduce(w, "C", inert(cinderworm), "r", 100);
    advance(w, 400, dt);
    return total(w);
  };
  const reference = run(0.25);
  for (const dt of [1, 4]) near(run(dt), reference, reference * 0.1);
});

test("energy: recycling dead matter never creates energy, even for extreme breeders", () => {
  // Closed system: one-off detritus, no light or chemical input. Regression test for runaway growth.
  const breeder = inert(withTraits(cinderworm, { reproductionRate: 5, metabolism: 2 }));
  for (const dt of [0.5, 1, 4]) {
    const w = createWorld(onePlace({ chemical: 0, detritus: 100_000 }), 3, { recycling: 1, detritusDecay: 0 });
    introduce(w, "Breeder", breeder, "r", 100);
    const energy = () => w.planet.regions[0]!.detritus + total(w) * bodyEnergy(breeder);
    const start = energy();
    for (let t = 0; t < 200; t += dt) {
      step(w, dt);
      assert.ok(energy() < start * 1.02, `dt ${dt}: ${energy()} exceeds ${start}`);
    }
    assert.ok(energy() < start * 0.5);
  }
});

// --- Inheritance and mutation ---

test("inheritance: without mutation, descendants are identical to their ancestor", () => {
  const w = createWorld(onePlace(), 5);
  introduce(w, "V", inert(ventothrix), "r", 100);
  advance(w, 300);
  assert.equal(w.strains.length, 1);
  assert.deepEqual(w.strains[0]!.genome, inert(ventothrix));
  assert.ok(w.strains[0]!.generation > 5);
});

test("mutation: small, valid, and leaves the parent untouched", () => {
  const rng = { rngState: 1 };
  const before = structuredClone(ventothrix);
  let g = ventothrix;
  for (let i = 0; i < 5000; i++) {
    const child = mutate(g, rng);
    validateGenome(child);
    assert.ok(distance(child.traits, g.traits) > 0 || TRAIT_NAMES.some((n) => [TRAITS[n].min, TRAITS[n].max].includes(g.traits[n])));
    assert.ok(distance(child.traits, ventothrix.traits) < 2 || i > 0);
    g = child;
  }
  assert.deepEqual(ventothrix, before);
});

test("mutation: in an adapted population most changes are not beneficial, but some are", () => {
  const w = createWorld(onePlace(), 11);
  introduce(w, "V", ventothrix, "r", 200);
  advance(w, 3000);
  const parent: Genome = { ...ventothrix, traits: meanTraits(w.strains) };
  const fitness = (g: Genome) => compatibility(g, w.planet.regions[0]!, w.planet, weights);
  // Food share at which the parent exactly replaces itself.
  const t = parent.traits;
  const share = (maintenance(t) + 1 / (t.lifespan * t.reproductionRate)) / (t.metabolism * fitness(parent));
  const net = (g: Genome) => {
    const r = vitalRates(g, fitness(g), share, DEFAULT_CONFIG);
    return r.birth - r.death;
  };
  near(net(parent), 0, 1e-9);
  const n = 4000;
  let better = 0;
  for (let i = 0; i < n; i++) if (net(mutate(parent, w)) > 1e-6) better++;
  assert.ok(better / n > 0.02 && better / n < 0.5, `beneficial fraction ${better / n}`);
});

// --- Evolution and ecosystem ---

test("adaptation: heat tolerance rises under heat stress and only if mutation is allowed", () => {
  const run = (genome: Genome, seed: number) => {
    const w = createWorld(onePlace({ temperature: 73 }), seed, { speciationDistance: Infinity });
    introduce(w, "V", genome, "r", 2000);
    advance(w, 800);
    return meanTraits(w.strains).temperatureMax;
  };
  for (const seed of [1, 2, 3]) {
    assert.ok(run(ventothrix, seed) > ventothrix.traits.temperatureMax + 4);
    near(run(inert(ventothrix), seed), ventothrix.traits.temperatureMax, 1e-6);
  }
});

test("competition: the more efficient of two rivals drives the other extinct", () => {
  const w = createWorld(onePlace(), 2);
  const costly = introduce(w, "Costly", inert(withTraits(ventothrix, { radiationResistance: 0.9 })), "r", 5000);
  const lean = introduce(w, "Lean", inert(ventothrix), "r", 100);
  advance(w, 1000);
  assert.equal(costly.status, "extinct");
  assert.equal(lean.status, "extant");
  assert.ok(w.events.some((e) => e.type === "extinct" && e.speciesId === costly.id));
});

test("competition: organisms using different resources coexist", () => {
  const w = createWorld(onePlace({ temperature: 48, light: 3000 }), 2);
  introduce(w, "Chemo", ventothrix, "r", 100);
  introduce(w, "Photo", ashmat, "r", 100);
  advance(w, 1000);
  assert.equal(new Set(w.strains.map((s) => s.genome.energySource)).size, 2);
});

test("extinction: an eruption wipes out a region and is recorded", () => {
  const w = createWorld(onePlace(), 4);
  const s = introduce(w, "V", ventothrix, "r", 1000);
  advance(w, 100);
  changeRegion(w, "r", { temperature: 400 }, "Eruption");
  advance(w, 100);
  assert.equal(s.status, "extinct");
  assert.equal(s.endedAt, w.events.at(-1)!.time);
  assert.ok(s.peakPopulation > 1000 && s.history.length > 1);
  assert.throws(() => changeRegion(w, "r", { water: 9 }, "bad"));
  assert.equal(w.planet.regions[0]!.water, 1, "a rejected change must not stick");
});

test("speciation: a diverged population becomes a daughter species with recorded ancestry", () => {
  const w = createWorld(onePlace({ temperature: 73 }), 1, { speciationDistance: 0.8 });
  const parent = introduce(w, "V", ventothrix, "r", 2000);
  advance(w, 1500);
  const child = Object.values(w.species).find((s) => s.parentId === parent.id);
  assert.ok(child);
  assert.ok(distance(child.reference.traits, parent.reference.traits) >= 0.8);
  assert.equal(parent.status, "transformed");
});

test("strains stay capped per species and region", () => {
  const w = createWorld(volcanicPlanet, 1);
  introduce(w, "V", ventothrix, "caves", 1000);
  advance(w, 200);
  assert.ok(w.strains.length > 1);
  for (const c of census(w)) assert.ok(c.strains <= w.config.maxStrains);
});

// --- Origin of life ---

test("origin: never on a hopeless planet, and never guaranteed on a promising one", () => {
  const hopeless = createWorld(onePlace({ temperature: 400 }), 1, { originRate: 1 });
  advance(hopeless, 500);
  assert.equal(Object.keys(hopeless.species).length, 0);

  let alive = 0;
  const p = onePlace();
  const rate = Math.LN2 / 100 / originSuitability(p.regions[0]!); // 50% over 100 cycles
  for (let seed = 0; seed < 60; seed++) {
    const w = createWorld(p, seed * 7919, { originRate: rate });
    advance(w, 100, 4);
    if (Object.keys(w.species).length > 0) alive++;
  }
  assert.ok(alive > 15 && alive < 45, `${alive} of 60 planets developed life`);
});

test("origin: generated organisms are valid and viable where they appear", () => {
  for (const region of volcanicPlanet.regions)
    for (let i = 0; i < 200; i++) {
      const g = generateOrganism(volcanicPlanet, region, { rngState: i * 101 });
      validateGenome(g);
      assert.ok(compatibility(g, region, volcanicPlanet, weights) > 0.4);
    }
});

// --- Determinism, saving and validation ---

function busyWorld(seed: number): World {
  const w = createWorld(volcanicPlanet, seed, { originRate: 0.01 });
  introduce(w, "V", ventothrix, "caves", 200);
  introduce(w, "P", pyrolith, "caves", 200);
  introduce(w, "C", cinderworm, "caves", 100);
  return w;
}

test("determinism: same seed gives the same world, and save/resume changes nothing", () => {
  const straight = busyWorld(9);
  advance(straight, 400);
  const first = busyWorld(9);
  advance(first, 170);
  const resumed = JSON.parse(JSON.stringify(first)) as World;
  advance(resumed, 230);
  assert.deepEqual(resumed, JSON.parse(JSON.stringify(straight)));
  const other = busyWorld(10);
  advance(other, 400);
  assert.notDeepEqual(other.strains, straight.strains);
});

test("rng: poisson has the right mean on both sides of its approximation switch", () => {
  const rng = { rngState: 3 };
  for (const mean of [0.5, 20, 500]) {
    let sum = 0;
    for (let i = 0; i < 5000; i++) sum += poisson(rng, mean);
    near(sum / 5000, mean, 5 * Math.sqrt(mean / 5000));
  }
});

test("validation: bad planets, genomes and steps are rejected", () => {
  assert.throws(() => createWorld(onePlace({ water: 2 }), 1), /water/);
  assert.throws(() => createWorld(onePlace({ neighbours: ["nowhere"] }), 1), /neighbour/);
  const w = createWorld(onePlace(), 1);
  assert.throws(() => introduce(w, "X", withTraits(ventothrix, { metabolism: NaN }), "r", 10), /metabolism/);
  assert.throws(() => introduce(w, "X", ventothrix, "nowhere", 10), /Unknown region/);
  assert.throws(() => introduce(w, "X", ventothrix, "r", 0), /count/);
  assert.throws(() => step(w, 0));
  assert.throws(() => step(w, 100));
  assert.equal(w.strains.length, 0);
});

test("demo planet: outcomes the demo promises hold across seeds", () => {
  for (const seed of [1, 2, 3, 42]) {
    const w = busyWorld(seed);
    w.config.originRate = 0;
    const settler = introduce(w, "Ashmat", ashmat, "highlands", 200);
    const doomed = introduce(w, "Frostling", frostling, "sea", 200);
    advance(w, 500, 2);
    assert.ok(total(w, settler.id) > 1000);
    assert.equal(doomed.status, "extinct");
  }
});
