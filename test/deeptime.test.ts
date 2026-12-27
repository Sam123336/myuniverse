import assert from "node:assert/strict";
import { test } from "node:test";
import {
  advanceSystem, CYCLES_PER_YEAR, energyReport, generateSystem, matter, skipYears, starOf,
  type StarSystem, type World,
} from "../src/index.ts";
import { ageStar } from "../src/system.ts";

const near = (a: number, b: number, relative: number) => assert.ok(Math.abs(a / b - 1) < relative, `${a} is not ${b}`);
const alone = (seed: number, planet: number): StarSystem => {
  const s = generateSystem(seed);
  return { ...s, bodies: [s.bodies[planet]!], impactRate: 0 };
};
const gas = ({ planet: { atmosphere: a } }: World, name: "oxygen" | "carbonDioxide") => a.pressure * (a.composition[name] ?? 0);
const mean = (w: World) => w.planet.regions.reduce((n, r) => n + r.temperature, 0) / w.planet.regions.length;

test("the Sun: 30% dimmer when young, and it brightens by about 1% in 110 million years", () => {
  const young = starOf(1);
  ageStar(young, -young.age! * CYCLES_PER_YEAR);
  near(young.luminosity, 1 / 1.4, 1e-9);
  const sun = starOf(1);
  ageStar(sun, 1.1e8 * CYCLES_PER_YEAR);
  assert.ok(sun.luminosity > 1.005 && sun.luminosity < 1.015);
});

test("a million years: the clock is exact, and energy, carbon and redox still balance", () => {
  const s = generateSystem(3);
  const carbon = ({ planet, strains, species }: World) => Object.values(matter({ planet, strains, species } as World).carbon).reduce((a, b) => a + b, 0);
  const redox = (w: World) => {
    const crust = w.planet.physics!.crust!;
    const units = 1e6 * w.planet.regions.length;
    const { atmosphere } = w.planet;
    const methane = atmosphere.pressure * (atmosphere.composition.methane ?? 0) * units;
    const m = matter(w).carbon;
    return { oxidised: gas(w, "oxygen") * units + crust.rust - 2 * methane - crust.hydrogenLost, organic: m.living + m.remains };
  };
  const before = s.bodies.map(({ world }) => ({ carbon: carbon(world), ...redox(world) }));
  const moments = skipYears(s, 1e6);
  near(s.time / CYCLES_PER_YEAR, 1e6, 1e-9);
  assert.ok(moments.length >= 40 && moments.length < 200);
  near(moments.at(-1)!.years, 1e6, 1e-9);
  s.bodies.forEach(({ world }, i) => {
    near(world.time, s.time, 1e-9);
    const e = energyReport(world)!;
    assert.ok(Math.abs(e.imbalance) < 1e-8 * e.initial);
    assert.ok(world.planet.physics!.ledger!.entropy > 0);
    assert.ok(Number.isFinite(mean(world)) && Object.values(world.planet.atmosphere.composition).every((x) => x >= 0));
    // Meteors may carry a little carbon between planets.
    near(carbon(world), before[i]!.carbon, 1e-3);
    const after = redox(world);
    assert.ok(Math.abs(after.oxidised - after.organic - (before[i]!.oxidised - before[i]!.organic)) < 1e-3 * (1 + world.planet.physics!.crust!.hydrogenLost + before[i]!.carbon));
  });
});

test("skipping agrees with full simulation on climate and air", () => {
  const full = alone(5, 1);
  const quick = structuredClone(full);
  advanceSystem(full, 1000 * CYCLES_PER_YEAR, 4);
  skipYears(quick, 1000, { detail: 2 });
  const [a, b] = [full.bodies[0]!.world, quick.bodies[0]!.world];
  assert.ok(Math.abs(mean(a) - mean(b)) < 5, `${mean(a)} against ${mean(b)}`);
  near(gas(b, "carbonDioxide"), gas(a, "carbonDioxide"), 0.3);
  near(gas(b, "oxygen"), gas(a, "oxygen"), 0.4);
  assert.ok(gas(a, "oxygen") > 0.2, "needs a world where oxygen builds up");
});

test("over billions of years the interior cools and the star brightens", () => {
  const s = generateSystem(2);
  const before = s.bodies.map((b) => b.world.planet.physics!.interior.temperature);
  const light = s.star.luminosity;
  skipYears(s, 2e9);
  s.bodies.forEach((b, i) => assert.ok(b.world.planet.physics!.interior.temperature < before[i]! - 100));
  assert.ok(s.star.luminosity > light * 1.1);
});

test("short spans are simulated in full, and a skip is repeatable from a save", () => {
  const a = alone(1, 0);
  const b: StarSystem = JSON.parse(JSON.stringify(a));
  skipYears(a, 5);
  advanceSystem(b, 100, 4);
  advanceSystem(b, 5 * CYCLES_PER_YEAR - 100, 4);
  assert.deepEqual(a, b);
  const c: StarSystem = JSON.parse(JSON.stringify(a));
  assert.deepEqual(skipYears(a, 20000, { detail: 3 }), skipYears(c, 20000, { detail: 3 }));
  assert.deepEqual(a, c);
});

test("impossible skips are refused and change nothing", () => {
  const s = alone(1, 0);
  const before = structuredClone(s);
  assert.throws(() => skipYears(s, -1), /years/);
  assert.throws(() => skipYears(s, Infinity), /years/);
  assert.throws(() => skipYears(s, 10, { detail: 0 }), /detail/);
  assert.throws(() => skipYears(s, 1e12), /years left/);
  assert.deepEqual(s, before);
});
