import assert from "node:assert/strict";
import { test } from "node:test";
import { advanceSystem, boilingPoint, createDesignedSystem, LIQUID_KINDS, LIQUIDS, missingFor, react, stateOf } from "../src/index.ts";

const planet = { name: "Test", life: "none" as const, sunlight: 1, gravity: 1, pressure: 1, water: 0.5, heat: 1 };
const worldOf = (more: object = {}) => createDesignedSystem({ star: 1, seed: 5, planets: [{ ...planet, ...more }] }).bodies[0]!.world;

test("liquids freeze and boil where they should", () => {
  for (const k of LIQUID_KINDS) {
    assert.ok(Math.abs(boilingPoint(k, 1) - LIQUIDS[k].boils) < 1e-9 && boilingPoint(k, 0.1) < boilingPoint(k, 10));
    assert.ok(LIQUIDS[k].freezes < LIQUIDS[k].boils);
  }
  // Measured: water boils at 81 °C at half an atmosphere, and at 121 °C at two.
  assert.ok(Math.abs(boilingPoint("water", 0.5) - 81) < 2 && Math.abs(boilingPoint("water", 2) - 121) < 3);
  assert.deepEqual([stateOf("water", -20, 1), stateOf("ammonia", -20, 1), stateOf("methane", -20, 1)], ["frozen", "liquid", "boiled away"]);
});

test("a reaction takes its gas from the air and changes the sea", () => {
  const w = worldOf();
  const gas = () => w.planet.atmosphere.pressure * (w.planet.atmosphere.composition.nitrogen ?? 0);
  const [before, water] = [gas(), w.planet.regions[0]!.water];
  react(w, "ammonia");
  assert.equal(w.planet.sea!.liquid, "ammonia");
  assert.ok(gas() < before && w.planet.regions[0]!.water < water, "nitrogen and free water are used up");
  assert.throws(() => react(w, "ammonia"), /already/);
  for (let i = 0; i < 12; i++) try { react(w, i % 2 ? "acid" : "sulphur"); } catch {}
  assert.equal(missingFor(w, "acid"), "sulfurDioxide");
  react(w, "water");
  assert.ok(w.planet.regions[0]!.water > 0.3);
});

test("hot enough worlds have seas of molten rock", () => {
  const w = worldOf({ sunlight: 30, pressure: 20, heat: 30, liquid: "rock" });
  assert.equal(stateOf("rock", w.planet.regions[0]!.temperature, w.planet.atmosphere.pressure), "liquid");
});

test("silicon life settles by sulphur and machines by ammonia", () => {
  const system = createDesignedSystem({ star: 1, seed: 2, planets: [
    { name: "S", life: "silicon", sunlight: 6, gravity: 0.9, pressure: 3, water: 0.4, heat: 3, liquid: "sulphur" },
    { name: "A", life: "machine", sunlight: 0.45, gravity: 0.6, pressure: 0.15, water: 0.4, heat: 1, liquid: "ammonia" }] });
  advanceSystem(system, 100, 4);
  for (const { world } of system.bodies) {
    assert.ok(world.strains.length > 2);
    const { liquid } = world.planet.sea!;
    assert.ok(world.planet.regions.slice(0, 3).some((r) => stateOf(liquid, r.temperature, world.planet.atmosphere.pressure) === "liquid"), `${liquid} at ${world.planet.regions.map((r) => r.temperature)}`);
  }
});
