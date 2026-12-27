import assert from "node:assert/strict";
import { test } from "node:test";
import { ferron7, ferronLife } from "../examples/speculative.ts";
import { ventothrix, volcanicPlanet } from "../examples/volcanic.ts";
import {
  advance, advanceSystem, createSystem, createWorld, CYCLES_PER_YEAR, energyReport, generateSystem, introduce, matter,
  meanStarlight, positionOf, sendLife, starlightBetween, starOf, stepSystem, transferTime, yearLength,
  type Orbit, type StarSystem, type World,
} from "../src/index.ts";

const sun = starOf(1);
const orbit = (axis: number, eccentricity = 0): Orbit => ({ axis, eccentricity, phase: 0, direction: 0 });
const near = (a: number, b: number, relative: number) => assert.ok(Math.abs(a / b - 1) < relative, `${a} is not ${b}`);
const population = (w: World) => w.strains.reduce((n, s) => n + s.count, 0);

/** Two copies of Ferron-7; only the first has life. */
function twins(options: { impactRate?: number; eccentricity?: number } = {}): StarSystem {
  const alive = createWorld(ferron7, 1);
  introduce(alive, "Geolith", ferronLife.Geolith, "veins", 5000);
  introduce(alive, "Prismcrust", ferronLife.Prismcrust, "flats", 5000);
  const empty = createWorld({ ...ferron7, name: "Twin" }, 2);
  return createSystem(sun, [
    { world: alive, orbit: orbit(1, options.eccentricity ?? 0) },
    { world: empty, orbit: orbit(1.5) },
  ], 5, { impactRate: options.impactRate ?? 0 });
}

// --- Orbits ---

test("orbits: known planets have the right year, distance and sunlight", () => {
  near(yearLength(sun, orbit(1)) / CYCLES_PER_YEAR, 1, 1e-9);
  near(yearLength(sun, orbit(1.5237)) / CYCLES_PER_YEAR, 1.881, 1e-3); // Mars
  near(yearLength(sun, orbit(5.203)) / CYCLES_PER_YEAR, 11.87, 2e-3); // Jupiter
  near(meanStarlight(sun, orbit(1)) / 100, 1361 / 4, 1e-3);
  near(transferTime(sun, orbit(1), orbit(1.5237)) / CYCLES_PER_YEAR, 258.9 / 365.25, 3e-3); // Earth to Mars
});

test("orbits: ellipses keep to their limits, sweep equal areas and close after a year", () => {
  for (const e of [0, 0.2, 0.6, 0.95]) {
    const o = { ...orbit(2, e), phase: 0.3, direction: 1 };
    const year = yearLength(sun, o);
    const at = (t: number) => positionOf(sun, o, t);
    const distances = Array.from({ length: 2000 }, (_, i) => at((i / 2000) * year).distance);
    near(Math.min(...distances), 2 * (1 - e), 0.01);
    near(Math.max(...distances), 2 * (1 + e), 0.01);
    assert.ok(Math.hypot(at(0).x - at(year).x, at(0).y - at(year).y) < 1e-9);
    const area = (t: number) => {
      const [a, b] = [at(t), at(t + year * 1e-5)];
      return Math.abs(a.x * b.y - a.y * b.x);
    };
    near(area(0.1 * year), area(0.7 * year), 1e-3);
  }
});

test("starlight: exact over any step, and follows the inverse square of distance", () => {
  const o = orbit(1, 0.5);
  const year = yearLength(sun, o);
  near(starlightBetween(sun, o, 0, year), meanStarlight(sun, o), 1e-9);
  near(starlightBetween(sun, o, 3, 3 + 10.5 * year), (10 * meanStarlight(sun, o) + 0.5 * starlightBetween(sun, o, 3, 3 + year / 2)) / 10.5, 1e-9);
  // Closest point 0.5 AU, farthest 1.5 AU: nine times the light.
  const instant = (t: number) => starlightBetween(sun, o, t - 0.001, t + 0.001);
  near(instant(year) / instant(year / 2), 9, 1e-3);
  near(instant(0.2 * year), 34025 / positionOf(sun, o, 0.2 * year).distance ** 2, 1e-3);
});

test("seasons: a long ellipse makes temperatures swing within the year, a circle does not", () => {
  const swing = (eccentricity: number) => {
    const s = twins({ eccentricity });
    advanceSystem(s, 200);
    const seen: number[] = [];
    for (let t = 0; t < 32; t++) {
      stepSystem(s, 1);
      seen.push(s.bodies[0]!.world.planet.regions[0]!.temperature);
    }
    return Math.max(...seen) - Math.min(...seen);
  };
  assert.ok(swing(0.4) > 10 && swing(0) < 1);
});

// --- Travel ---

test("spacecraft: life arrives on time, alive, and starts a new branch there", () => {
  const s = twins();
  const { arrives } = sendLife(s, { from: 0, fromRegion: "veins", speciesId: "sp1", count: 500, to: 1, toRegion: "veins" });
  near(arrives, transferTime(sun, orbit(1), orbit(1.5)), 1e-9);
  const there = s.bodies[1]!.world;
  advanceSystem(s, arrives - 2);
  assert.equal(population(there), 0);
  advanceSystem(s, 60);
  assert.ok(population(there) > 500);
  const [settler] = Object.values(there.species);
  assert.deepEqual([settler!.name, settler!.origin, settler!.cameFrom], ["Geolith", "arrived", { planet: "Ferron-7", speciesId: "sp1" }]);

  // A second ship of the same kind joins the first instead of founding another species.
  sendLife(s, { from: 0, fromRegion: "veins", speciesId: "sp1", count: 100, to: 1, toRegion: "veins" });
  advanceSystem(s, 40);
  assert.equal(Object.values(there.species).filter((x) => x.origin === "arrived").length, 1);
});

test("spacecraft: travellers that return home rejoin their own species", () => {
  const s = twins();
  sendLife(s, { from: 0, fromRegion: "veins", speciesId: "sp1", count: 500, to: 1, toRegion: "veins" });
  advanceSystem(s, 60);
  sendLife(s, { from: 1, fromRegion: "veins", speciesId: "sp1", count: 100, to: 0, toRegion: "veins" });
  advanceSystem(s, 40);
  const home = s.bodies[0]!.world;
  assert.ok(home.events.some((e) => e.type === "arrived" && e.speciesId === "sp1"));
  assert.ok(Object.values(home.species).every((x) => x.origin !== "arrived"));
});

test("spacecraft: impossible trips are refused and change nothing", () => {
  const s = twins();
  const before = structuredClone(s);
  const trip = { from: 0, fromRegion: "veins", speciesId: "sp1", count: 10, to: 1, toRegion: "veins" };
  for (const bad of [{ to: 0 }, { to: 9 }, { count: 1e9 }, { count: 1.5 }, { count: 0 }, { toRegion: "nowhere" }, { speciesId: "sp9" }])
    assert.throws(() => sendLife(s, { ...trip, ...bad }));
  assert.deepEqual(s, before);
});

test("meteors carry life to a lifeless neighbour; without them it stays lifeless", () => {
  const settled = (impactRate: number) => {
    const s = twins({ impactRate });
    advanceSystem(s, 2500, 4);
    const { world } = s.bodies[1]!;
    if (population(world) > 0) assert.ok(world.events.some((e) => e.type === "arrived" && e.message.includes("from Ferron-7 by meteor")));
    return population(world);
  };
  assert.equal(settled(0), 0);
  assert.ok(settled(0.01) > 1000);
});

test("conservation: across planets and passengers in flight, matter and energy add up", () => {
  const s = twins({ impactRate: 0.02 });
  const silicon = () =>
    s.bodies.reduce((sum, b) => sum + Object.values(matter(b.world).silicon).reduce((x, y) => x + y, 0), 0) +
    s.voyages.flatMap((v) => v.passengers).reduce((sum, p) => sum + p.count * p.genome.traits.bodySize, 0);
  const before = silicon();
  let inFlight = 0;
  for (let i = 0; i < 300; i++) {
    stepSystem(s, 2);
    inFlight = Math.max(inFlight, s.voyages.length);
    near(silicon(), before, 1e-9);
  }
  assert.ok(inFlight > 0, "the test needs traffic");
  for (const { world } of s.bodies) {
    const e = energyReport(world)!;
    assert.ok(Math.abs(e.imbalance) < 1e-9 * e.initial);
  }
});

// --- Systems ---

test("generated systems: same seed same system, orbits never cross, and planets get their distance's light", () => {
  assert.deepEqual(generateSystem(3), generateSystem(3));
  for (let seed = 0; seed < 10; seed++) {
    const { star, bodies } = generateSystem(seed);
    assert.ok(bodies.length >= 2 && bodies.every((b) => population(b.world) > 0));
    bodies.slice(1).forEach((b, i) => {
      const inner = bodies[i]!.orbit;
      assert.ok(b.orbit.axis * (1 - b.orbit.eccentricity) > inner.axis * (1 + inner.eccentricity));
    });
    for (const b of bodies) {
      const middle = b.world.planet.regions.find((r) => r.id === "middle")!;
      near(middle.physics!.starlight, 0.9 * meanStarlight(star, b.orbit), 1e-9);
    }
  }
});

test("save and resume give the same future, with life in flight", () => {
  const a = twins({ impactRate: 0.05 });
  while (a.voyages.length === 0) stepSystem(a, 2);
  const b: StarSystem = JSON.parse(JSON.stringify(a));
  advanceSystem(a, 100, 2);
  advanceSystem(b, 100, 2);
  assert.deepEqual(b, a);
});

test("validation: only new planets with physics on possible orbits", () => {
  const plain = createWorld(volcanicPlanet, 1);
  introduce(plain, "V", ventothrix, "caves", 10);
  assert.throws(() => createSystem(sun, [{ world: plain, orbit: orbit(1) }], 1), /physics/);
  assert.throws(() => createSystem(sun, [{ world: createWorld(ferron7, 1), orbit: orbit(1, 1) }], 1), /orbit/);
  const old = createWorld(ferron7, 1);
  advance(old, 1);
  assert.throws(() => createSystem(sun, [{ world: old, orbit: orbit(1) }], 1), /new/);
  assert.throws(() => starOf(0), /mass/);
});
