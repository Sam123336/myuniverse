import assert from "node:assert/strict";
import { test } from "node:test";
import { cindral, cindralLife, ferron7, ferronLife } from "../examples/speculative.ts";
import { ventothrix } from "../examples/volcanic.ts";
import {
  advance, changeRegion, createWorld, energyReport, foodWeb, introduce, matter, settleClimate, step,
  type Planet, type Region, type RegionPhysics, type World,
} from "../src/index.ts";

const none = { carbon: 0, silicon: 0, metal: 0 };
const place = (id: string, p: Partial<RegionPhysics> = {}, r: Partial<Region> = {}): Region => ({
  id, name: id, temperature: 0, radiation: 0, water: 1, light: 0, chemical: 0, detritus: 0, neighbours: [],
  physics: { starlight: 34000, albedo: 0.3, geothermal: 0, heatCapacity: 20000, fuel: 0, free: { ...none }, remains: { ...none }, ...p }, ...r,
});
const planetOf = (regions: Region[], patch: Partial<Planet> = {}): Planet => ({
  name: "Test", gravity: 1.2, atmosphere: { pressure: 0, composition: {} }, regions,
  physics: { starTemperature: 5772, interior: { temperature: 1500, heatCapacity: 1e9 }, conduction: 0 }, ...patch,
});
const count = (w: World, name: string) =>
  w.strains.filter((s) => w.species[s.speciesId]!.name.startsWith(name)).reduce((n, s) => n + s.count, 0);
const isBalanced = (w: World) => {
  const e = energyReport(w)!;
  assert.ok(Math.abs(e.imbalance) < 1e-9 * e.initial, `energy out of balance by ${e.imbalance}`);
};
function ferronEcosystem(seed: number, dt: number): World {
  const w = createWorld(ferron7, seed);
  introduce(w, "Geolith", ferronLife.Geolith, "veins", 2000);
  introduce(w, "Slagworm", ferronLife.Slagworm, "veins", 300);
  advance(w, 200, dt);
  introduce(w, "Shardback", ferronLife.Shardback, "veins", 300);
  advance(w, 200, dt);
  introduce(w, "Quartzjaw", ferronLife.Quartzjaw, "veins", 100);
  advance(w, 200, dt);
  return w;
}

// --- Heat ---

test("heat: an airless Earth settles at the textbook 255 K, whatever its starting temperature", () => {
  for (const temperature of [-200, 400]) {
    const p = settleClimate(planetOf([place("a", {}, { temperature })]), 4000);
    assert.ok(Math.abs(p.regions[0]!.temperature + 273.15 - 254.5) < 1, `${p.regions[0]!.temperature}`);
  }
});

test("heat: greenhouse gas warms a planet, and neighbours share heat", () => {
  const air = (carbonDioxide: number) =>
    settleClimate(planetOf([place("a")], { atmosphere: { pressure: 1, composition: { carbonDioxide } } })).regions[0]!.temperature;
  assert.ok(air(0.9) > air(0) + 20);

  const pair = (conduction: number) => {
    const p = planetOf([place("day", {}, { neighbours: ["night"] }), place("night", { starlight: 3000 }, { neighbours: ["day"] })]);
    const [day, night] = settleClimate({ ...p, physics: { ...p.physics!, conduction } }).regions;
    return day!.temperature - night!.temperature;
  };
  assert.ok(pair(0) > 2 * pair(200) && pair(200) > 0);
});

test("heat: an eruption cools down again by itself", () => {
  const w = createWorld(ferron7, 1);
  const before = w.planet.regions[0]!.temperature;
  changeRegion(w, "flats", { temperature: before + 150 }, "Eruption");
  advance(w, 5);
  assert.ok(w.planet.regions[0]!.temperature > before + 50);
  advance(w, 500);
  assert.ok(Math.abs(w.planet.regions[0]!.temperature - before) < 3);
  isBalanced(w);
});

test("fuel: needs a temperature difference, and runs down as the interior cools", () => {
  const p = (interior: { temperature: number; heatCapacity: number }) => {
    const planet = planetOf([place("a", { starlight: 0, geothermal: 100 }, { temperature: 26.85 })]);
    return createWorld({ ...planet, physics: { ...planet.physics!, interior } }, 1);
  };
  const flat = p({ temperature: 300, heatCapacity: 1e9 });
  step(flat, 1);
  assert.ok(flat.planet.regions[0]!.physics!.fuel < 1e-6, "no difference, no work");

  const hot = p({ temperature: 1500, heatCapacity: 1e9 });
  step(hot, 1);
  const carnot = 100 * (1500 - 300) * (1 - 300 / 1500);
  const { fuel } = hot.planet.regions[0]!.physics!;
  assert.ok(fuel > 0 && fuel < carnot, `made ${fuel} from heat that allows at most ${carnot}`);

  const dying = p({ temperature: 1500, heatCapacity: 1e5 });
  advance(dying, 100, 4);
  const young = dying.planet.regions[0]!.chemical;
  advance(dying, 3000, 4);
  assert.ok(dying.planet.regions[0]!.chemical < young / 10);
  isBalanced(dying);
});

// --- Conservation, with a full food web evolving, breeding and dying ---

for (const dt of [1, 4])
  test(`conservation: energy and matter are never created or destroyed (dt ${dt})`, () => {
    const w = ferronEcosystem(3, dt);
    assert.ok(w.strains.length > 10 && count(w, "Shardback") > 100, "the test needs a busy ecosystem");
    isBalanced(w);
    const { silicon } = matter(w);
    const start = ferron7.regions.reduce((sum, r) => sum + r.physics!.free.silicon, 0);
    const imported = 2000 * 0.5 + 300 * 2 + 300 * 4 + 100 * 20;
    assert.ok(Math.abs(silicon.free + silicon.remains + silicon.living - start - imported) < 1e-4);
    for (const r of w.planet.regions) assert.ok(r.physics!.free.silicon > -0.001 * start, `${r.id} owes matter`);
  });

test("second law: entropy grows in every single step, even while life builds order", () => {
  const w = createWorld(ferron7, 5);
  introduce(w, "Prismcrust", ferronLife.Prismcrust, "flats", 2000);
  let last = energyReport(w)!.entropy;
  for (let i = 0; i < 300; i++) {
    step(w, 1);
    const { entropy } = energyReport(w)!;
    assert.ok(entropy > last, `step ${i}`);
    last = entropy;
  }
  assert.ok(count(w, "Prismcrust") > 5000);
});

test("life runs on what it captures, and gives nearly all of it back as heat", () => {
  const { captured, wasteHeat, stored } = energyReport(ferronEcosystem(1, 2))!;
  assert.ok(wasteHeat > 0.9 * captured && stored.living > 0);
});

test("when the star goes out, light-eaters starve and the ground freezes", () => {
  const w = createWorld(ferron7, 1);
  introduce(w, "Prismcrust", { ...ferronLife.Prismcrust, mutationRate: 0 }, "flats", 5000);
  advance(w, 100);
  assert.ok(count(w, "Prismcrust") > 5000);
  const before = w.planet.regions[0]!.temperature;
  changeRegion(w, "flats", { light: 0 }, "The star goes dark");
  advance(w, 300);
  assert.ok(w.planet.regions[0]!.temperature < before - 30);
  assert.equal(w.strains.filter((s) => s.regionId === "flats").length, 0);
});

// --- Matter and domains ---

test("matter limits life: more silicon, more silicon life; without any, none", () => {
  const settled = (silicon: number) => {
    const p = structuredClone(ferron7);
    for (const r of p.regions) r.physics!.free.silicon = silicon;
    const w = createWorld(p, 1);
    introduce(w, "Geolith", { ...ferronLife.Geolith, mutationRate: 0 }, "galleries", 500);
    advance(w, 400, 2);
    return count(w, "Geolith");
  };
  const [zero, some, more] = [settled(0), settled(10000), settled(30000)];
  assert.ok(zero < 500 && some > 5000 && more > 2 * some, `${zero} ${some} ${more}`);
});

test("domains: Earth-like life dies on Ferron-7, and cannot be eaten by machines", () => {
  const w = createWorld(ferron7, 1);
  introduce(w, "Ventothrix", ventothrix, "veins", 5000);
  advance(w, 50);
  assert.equal(count(w, "Ventothrix"), 0);

  // Same comfortable place, food everywhere: only the chemistry differs.
  const links = (food: typeof ventothrix) => {
    const m = createWorld(planetOf([place("a", {}, { temperature: 60 })]), 1);
    introduce(m, "Food", food, "a", 5000);
    introduce(m, "Stripper", cindralLife.Stripper, "a", 100);
    return foodWeb(m, "a").filter((l) => l.food === "sp1").length;
  };
  assert.equal(links(ventothrix), 0);
  assert.equal(links({ ...ventothrix, domain: "machine", traits: { ...ventothrix.traits, waterNeed: 0.02 } }), 1);
});

test("origin: silicon life can arise on Ferron-7; machines never arise by themselves", () => {
  const w = createWorld(ferron7, 2, { originRate: 0.02 });
  advance(w, 300, 2);
  assert.ok(Object.values(w.species).length > 0);
  assert.ok(Object.values(w.species).every((s) => s.reference.domain === "silicon"));
  isBalanced(w);

  const m = createWorld(cindral, 2, { originRate: 0.02 });
  advance(m, 300, 2);
  assert.ok(Object.values(m.species).every((s) => s.reference.domain !== "machine"));
});

// --- Housekeeping ---

test("save and resume give the same future", () => {
  const a = ferronEcosystem(4, 4);
  const b: World = JSON.parse(JSON.stringify(a));
  advance(a, 60, 2);
  advance(b, 60, 2);
  assert.deepEqual(b, a);
});

test("validation: physics must be complete, and links between regions mutual", () => {
  const { physics: _, ...bare } = place("a");
  assert.throws(() => createWorld(planetOf([bare]), 1), /needs physics/);
  assert.throws(() => createWorld(planetOf([place("a", {}, { neighbours: ["b"] }), place("b")]), 1), /link back/);
  assert.throws(() => createWorld(planetOf([place("a", { albedo: 1 })]), 1), /albedo/);
  assert.throws(() => introduce(createWorld(ferron7, 1), "X", { ...ventothrix, domain: "silicon" }, "veins", 1), /temperatureM/);
});
