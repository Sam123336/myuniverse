import assert from "node:assert/strict";
import { test } from "node:test";
import { advance, createLivingWorld, createWorld, energyReport, generatePlanet, originSuitability } from "../src/index.ts";

const seeds = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);
const best = (seed: number, guaranteeLife: boolean) =>
  Math.max(...generatePlanet(seed, { guaranteeLife }).regions.map((r) => Math.max(originSuitability(r), originSuitability(r, "silicon"))));

test("the same seed gives the same planet and the same life; other seeds give others", () => {
  assert.deepEqual(createLivingWorld(7), createLivingWorld(7));
  assert.notDeepEqual(generatePlanet(7), generatePlanet(8));
  for (const seed of [0, -5, 2 ** 31, 123456789]) createWorld(generatePlanet(seed), 1);
});

test("every generated planet has life that takes hold, with the energy books balanced", () => {
  for (const seed of seeds(1000, 40)) {
    const w = createLivingWorld(seed);
    assert.ok(w.strains.length > 0);
    advance(w, 400, 4);
    assert.ok(w.strains.reduce((n, s) => n + s.count, 0) > 50, `seed ${seed} is lifeless`);
    const e = energyReport(w)!;
    assert.ok(Math.abs(e.imbalance) < 1e-9 * e.initial, `seed ${seed}`);
  }
});

test("the guarantee adds inner heat only where a planet would be hopeless, and can be switched off", () => {
  const hopeless = seeds(1000, 40).filter((s) => best(s, false) < 0.15);
  assert.ok(hopeless.length > 0 && hopeless.length < 20);
  for (const seed of seeds(1000, 40)) {
    if (hopeless.includes(seed)) assert.ok(best(seed, true) >= 0.15, `seed ${seed}`);
    else assert.deepEqual(generatePlanet(seed), generatePlanet(seed, { guaranteeLife: false }));
  }
  assert.equal(createLivingWorld(1000, { guaranteeLife: false }).strains.length, 0);
});

test("planets differ widely, and both organic and silicon life begin somewhere", () => {
  const worlds = seeds(1000, 40).map((s) => createLivingWorld(s));
  const temperatures = worlds.map((w) => w.planet.regions[1]!.temperature);
  assert.ok(Math.min(...temperatures) < -30 && Math.max(...temperatures) > 150);
  const domains = new Set(worlds.map((w) => Object.values(w.species)[0]!.reference.domain ?? "organic"));
  assert.deepEqual([...domains].sort(), ["organic", "silicon"]);
});

test("scavengers can arise on a planet that has only producers", () => {
  const w = createLivingWorld(7, {}, { originRate: 0.05 });
  assert.ok(Object.values(w.species).every((s) => s.role === "producer"));
  advance(w, 600, 4);
  assert.ok(Object.values(w.species).some((s) => s.origin === "emerged" && s.role === "decomposer"));
});
