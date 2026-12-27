import assert from "node:assert/strict";
import { test } from "node:test";
import {
  advance, createWorld, energyReport, gasAmount, introduce, matter, settleClimate, step,
  type Genome, type Planet, type World,
} from "../src/index.ts";

/** A temperate wet planet with CO2 air and one or two regions. */
function wetPlanet(patch: { co2?: number; iron?: number; carbonate?: number; geothermal?: number; starlight?: number } = {}): Planet {
  const { co2 = 0.5, iron = 0, carbonate = 0, geothermal = 5, starlight = 34000 } = patch;
  return settleClimate({
    name: "Wet", gravity: 1,
    atmosphere: { pressure: 0.8 + co2, composition: { nitrogen: 0.8 / (0.8 + co2), carbonDioxide: co2 / (0.8 + co2) } },
    physics: { starTemperature: 5772, interior: { temperature: 1500, heatCapacity: 1e9 }, conduction: 50, crust: { carbon: carbonate, iron, rust: 0, hydrogenLost: 0 } },
    regions: ["a", "b"].map((id) => ({
      id, name: id, temperature: 20, radiation: 0, water: 1, light: 0, chemical: 0, detritus: 0, neighbours: [id === "a" ? "b" : "a"],
      physics: { starlight, albedo: 0.3, geothermal, heatCapacity: 20000, fuel: 0,
        free: { carbon: 100000, silicon: 0, metal: 0 }, remains: { carbon: 0, silicon: 0, metal: 0 } },
    })),
  });
}
const organism = (energySource: Genome["energySource"], traits: Partial<Genome["traits"]> = {}): Genome => ({
  energySource, mutationRate: 0.01,
  traits: {
    bodySize: 1, temperatureMin: 5, temperatureMax: 70, gravityMin: 0.7, gravityMax: 1.3, radiationResistance: 0.1, waterNeed: 0.5,
    metabolism: 1, movementSpeed: 0.4, reproductionRate: 1, lifespan: 18, defence: 0, eatsDetritus: 0, eatsProducers: 0, eatsConsumers: 0, ...traits,
  },
});
const organic = (w: World) => matter(w).carbon.living + matter(w).carbon.remains;
const redox = (w: World) =>
  gasAmount(w.planet, "oxygen") + w.planet.physics!.crust!.rust - organic(w)
  - 2 * gasAmount(w.planet, "methane") - w.planet.physics!.crust!.hydrogenLost;
const carbon = (w: World) => Object.values(matter(w).carbon).reduce((a, b) => a + b, 0);
const pressure = (w: World, gas: "oxygen" | "methane" | "carbonDioxide") => w.planet.atmosphere.pressure * (w.planet.atmosphere.composition[gas] ?? 0);

for (const dt of [1, 4])
  test(`carbon, redox balance and energy are all conserved by a full food web (dt ${dt})`, () => {
    const w = createWorld(wetPlanet({ carbonate: 3e6, iron: 20000, geothermal: 8 }), 1);
    introduce(w, "Light", organism("photosynthesis"), "a", 3000);
    introduce(w, "Vent", organism("chemical"), "a", 3000);
    introduce(w, "Scavenger", organism("consumption", { bodySize: 2, eatsDetritus: 1 }), "a", 500);
    introduce(w, "Grazer", organism("consumption", { bodySize: 4, eatsProducers: 1 }), "a", 300);
    const [c, r] = [carbon(w), redox(w)];
    advance(w, 800, dt);
    assert.ok(w.strains.length > 10 && organic(w) > 5000 && gasAmount(w.planet, "oxygen") > 100, "the test needs a busy planet");
    assert.ok(Math.abs(carbon(w) / c - 1) < 1e-9, `carbon ${c} -> ${carbon(w)}`);
    assert.ok(Math.abs(redox(w) - r) < 1e-6 * organic(w), `redox ${r} -> ${redox(w)}`);
    const e = energyReport(w)!;
    assert.ok(Math.abs(e.imbalance) < 1e-9 * e.initial);
  });

test("life makes oxygen, but only once the iron has rusted does it build up", () => {
  const oxygenAfter = (iron: number) => {
    const w = createWorld(wetPlanet({ iron }), 1);
    introduce(w, "Light", organism("photosynthesis"), "a", 3000);
    advance(w, 1500, 2);
    return pressure(w, "oxygen");
  };
  const [none, plenty] = [oxygenAfter(0), oxygenAfter(1e7)];
  assert.ok(none > 1e-3 && none > 1.5 * plenty && plenty > 0, `${none} vs ${plenty}`);
  const lifeless = createWorld(wetPlanet(), 1);
  advance(lifeless, 1500, 4);
  assert.equal(pressure(lifeless, "oxygen"), 0);
});

test("without oxygen, decay makes methane", () => {
  const w = createWorld(wetPlanet({ geothermal: 30, iron: 1e6 }), 1);
  introduce(w, "Vent", organism("chemical"), "a", 3000);
  advance(w, 300, 2);
  assert.ok(pressure(w, "methane") > 1e-4 && pressure(w, "oxygen") === 0);
});

test("oxygen breathers can only live after light-eaters have changed the air", () => {
  const breather: Genome = { ...organism("chemical", { bodySize: 0.5 }), respiration: { gas: "oxygen", minPressure: 0.002 } };
  const settle = (withLight: boolean) => {
    const w = createWorld(wetPlanet({ geothermal: 8 }), 1);
    if (withLight) introduce(w, "Light", organism("photosynthesis"), "a", 3000);
    advance(w, 1500, 2);
    introduce(w, "Breather", breather, "a", 500);
    advance(w, 100, 2);
    return w.strains.filter((s) => s.genome.respiration).reduce((n, s) => n + s.count, 0);
  };
  assert.equal(settle(false), 0);
  assert.ok(settle(true) > 500);
});

test("the rock cycle works as a thermostat", () => {
  const settled = (starlight: number, cycle: boolean) => {
    const w = createWorld(wetPlanet({ starlight, geothermal: 10, carbonate: cycle ? 6e6 : 0, co2: 0.5 }), 1);
    if (!cycle) for (const r of w.planet.regions) r.water = 0;
    advance(w, 30000, 4);
    return w.planet.regions[0]!.temperature;
  };
  const withCycle = settled(42000, true) - settled(34000, true);
  const without = settled(42000, false) - settled(34000, false);
  assert.ok(withCycle < 0.8 * without, `${withCycle} vs ${without}`);
});

test("air never goes negative, even when life takes nearly all the CO2", () => {
  const w = createWorld(wetPlanet({ co2: 0.002 }), 1);
  introduce(w, "Light", organism("photosynthesis"), "a", 3000);
  for (let i = 0; i < 300; i++) {
    step(w, 4);
    const { pressure: p, composition } = w.planet.atmosphere;
    assert.ok(p >= 0 && Object.values(composition).every((x) => x >= 0 && x <= 1));
  }
});
