import assert from "node:assert/strict";
import { test } from "node:test";
import {
  advance, advanceSystem, checkDesign, createDesignedSystem, domainOf, energyReport, guide, introduce, matter, organismFor, SHOWCASE, terraform, URGES,
  type SystemDesign, type World,
} from "../src/index.ts";

const system = createDesignedSystem(SHOWCASE);
const world = (i: number): World => structuredClone(system.bodies[i]!.world);
const count = (w: World) => w.strains.reduce((n, s) => n + s.count, 0);
const balanced = (w: World) => {
  const { imbalance, stored } = energyReport(w)!;
  assert.ok(Math.abs(imbalance) / stored.total < 1e-9, `imbalance ${imbalance}`);
};

test("the showcase has silicon, carbon and machine life, on the surface, and it lasts", () => {
  const later = structuredClone(system);
  advanceSystem(later, 32 * 20, 4);
  (["silicon", "organic", "machine"] as const).forEach((domain, i) => {
    for (const s of [system, later]) {
      const { strains } = s.bodies[i]!.world;
      assert.ok(strains.length > 0 && strains.every((x) => domainOf(x.genome) === domain));
      assert.ok(strains.some((x) => ["equator", "middle", "poles"].includes(x.regionId)));
    }
    balanced(later.bodies[i]!.world);
  });
});

test("the same design gives the same system", () => assert.deepEqual(createDesignedSystem(SHOWCASE), system));

test("designs from outside are checked", () => {
  const change = (patch: object, planet: object = {}): unknown => ({ ...SHOWCASE, ...patch, planets: SHOWCASE.planets.map((p, i) => (i ? p : { ...p, ...planet })) });
  assert.deepEqual(checkDesign(structuredClone(SHOWCASE)), SHOWCASE);
  for (const bad of [null, 5, {}, { ...SHOWCASE, planets: [] }, { ...SHOWCASE, planets: [null] }, change({ star: "1" }), change({ star: NaN }), change({ seed: 0.5 }),
    change({}, { gravity: -1 }), change({}, { water: "wet" }), change({}, { life: "constructor" }), change({}, { name: " " }), change({}, { sunlight: 1.01 }), change({}, { name: "Verdania" })])
    assert.throws(() => checkDesign(bad), RangeError);
});

test("life that cannot exist somewhere is refused with a reason", () => {
  const frozen: SystemDesign = { star: 1, seed: 1, planets: [{ ...SHOWCASE.planets[0]!, sunlight: 0.05, pressure: 0.05, heat: 0.3 }] };
  assert.throws(() => createDesignedSystem(frozen), /No silicon life survives on Silica/);
  assert.throws(() => organismFor(world(2), "equator", "silicon", "producer"), /works between 100 and 700/);
});

test("every urge changes a species without making energy or matter", () => {
  for (const urge of URGES) {
    const w = world(1);
    const eater = w.strains.find((s) => s.genome.energySource === "consumption")!;
    const [before, traits, had] = [matter(w).carbon, structuredClone(eater.genome.traits), count(w)];
    guide(w, eater.speciesId, urge);
    assert.equal(count(w), had);
    if (urge !== "graze" && urge !== "spread") assert.notDeepEqual(w.strains.find((s) => s.speciesId === eater.speciesId)!.genome.traits, traits, urge);
    const after = matter(w).carbon;
    const sum = (m: typeof before) => m.free + m.living + m.remains + m.air + m.rock;
    assert.ok(Math.abs(sum(after) - sum(before)) < 1e-6 * sum(before), urge);
    balanced(w);
    advance(w, 40, 4);
    balanced(w);
  }
});

test("a refused urge changes nothing", () => {
  const w = world(1);
  const plant = w.strains.find((s) => s.genome.energySource !== "consumption")!;
  const before = structuredClone(w);
  assert.throws(() => guide(w, plant.speciesId, "hunt"), /no mouths/);
  assert.throws(() => guide(w, "sp999", "grow"), /no longer alive/);
  assert.deepEqual(w, before);
});

test("terraforming moves the climate the way physics says, and keeps the books", () => {
  const warmth = (work?: Parameters<typeof terraform>[1]) => {
    const w = world(1);
    if (work) terraform(w, work, "equator");
    advance(w, 400, 4);
    balanced(w);
    return w.planet.regions[0]!.temperature;
  };
  const usual = warmth();
  assert.ok(warmth("brighten") > usual + 3 && warmth("dim") < usual - 3);
  assert.ok(warmth("thicken") > usual + 1 && warmth("thin") < usual);
  assert.ok(Math.abs(warmth("meteor") - usual) < 3, "the heat of a meteor fades");
  const w = world(1);
  terraform(w, "rain", "equator");
  terraform(w, "dry", "middle");
  assert.ok(w.planet.regions[0]!.water > 0.7 && w.planet.regions[1]!.water < 0.4);
});

test("a released hunter is what was asked for", () => {
  const w = world(0);
  const hunter = introduce(w, "Test", organismFor(w, "equator", "silicon", "predator"), "equator", 10);
  assert.equal(hunter.role, "predator");
  assert.equal(domainOf(hunter.reference), "silicon");
});
