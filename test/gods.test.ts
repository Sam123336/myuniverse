import assert from "node:assert/strict";
import { test } from "node:test";
import {
  advance, ageOf, AGE_NAMES, awaken, build, chance, checkDesign, createDesignedSystem, energyReport, giftsOf, GROUND_KINDS, inherited, multiply, OLDEST, SHOWCASE, teach, temper, transmute, unbuild,
  type SystemDesign, type World,
} from "../src/index.ts";

const system = createDesignedSystem({ star: 1, seed: 5, planets: [{ ...SHOWCASE.planets[1]!, name: "Coal", ground: "graphite", colour: "#334455" }] });
const world = (): World => structuredClone(system.bodies[0]!.world);
const animal = (w: World) => w.strains.find((s) => s.genome.energySource === "consumption")!.speciesId;
const plant = (w: World) => w.strains.find((s) => s.genome.energySource !== "consumption")!.speciesId;
const count = (w: World, id: string) => w.strains.reduce((n, s) => n + (s.speciesId === id ? s.count : 0), 0);
const balanced = (w: World) => {
  const { imbalance, stored } = energyReport(w)!;
  assert.ok(Math.abs(imbalance) / stored.total < 1e-9, `imbalance ${imbalance}`);
};

test("grounds and colours of designs are kept, and checked", () => {
  assert.equal(world().planet.ground, "graphite");
  assert.equal(world().planet.colour, "#334455");
  const bad = (planet: object) => ({ ...SHOWCASE, planets: [{ ...SHOWCASE.planets[0], ...planet }] }) as SystemDesign;
  for (const p of [{ ground: "cheese" }, { ground: "constructor" }, { colour: "red" }, { colour: "#12345" }]) assert.throws(() => checkDesign(bad(p)), RangeError);
});

test("changing the ground back and forth does not pile up material", () => {
  const w = world();
  const before = w.planet.regions.map((r) => ({ ...r.physics!.free }));
  for (const k of [...GROUND_KINDS.filter((k) => k !== "graphite"), "graphite"] as const) transmute(w, k);
  w.planet.regions.forEach((r, i) => {
    for (const m of ["carbon", "silicon", "metal"] as const) assert.ok(Math.abs(r.physics!.free[m] / before[i]![m] - 1) < 1e-9);
  });
  assert.throws(() => transmute(w, "graphite"), /already/);
  advance(w, 40, 4);
  balanced(w);
});

test("a god gives minds, temperaments and ages, which descendants keep", () => {
  const w = world();
  const id = animal(w);
  assert.throws(() => teach(w, id), /no mind/);
  assert.throws(() => awaken(w, plant(w)), /rooted/);
  awaken(w, id);
  assert.ok(giftsOf(w, id).includes("mind"));
  assert.throws(() => awaken(w, id), /already/);
  temper(w, id, "protective");
  for (let i = 0; i < OLDEST; i++) teach(w, id);
  assert.throws(() => teach(w, id), /already know/);
  w.species.child = { ...structuredClone(w.species[id]!), id: "child", parentId: id };
  assert.equal(inherited(w, w.natures, "child"), "protective");
  assert.equal(ageOf(w, "child"), OLDEST);
  assert.ok(giftsOf(w, "child").includes("mind"));
  assert.throws(() => temper(w, "nobody", "fierce"), /no longer alive/);
});

test("the conscious climb the ages by themselves, more slowly over shorter times", () => {
  const w = world();
  awaken(w, animal(w));
  const short = structuredClone(w);
  chance(short, 10);
  assert.equal(ageOf(short, animal(w)), 0);
  chance(w, 3e7);
  const best = Math.max(...Object.values(w.ages ?? { none: 0 }));
  assert.ok(best >= 3 && best <= OLDEST, `reached ${best}`);
  for (const names of Object.values(AGE_NAMES)) assert.equal(names.length, OLDEST + 1);
});

test("blessing and smiting keep the books balanced", () => {
  for (const by of ["bless", "smite"] as const) {
    const w = world();
    const id = animal(w);
    const n = count(w, id);
    multiply(w, id, by);
    assert.ok(by === "bless" ? count(w, id) === 2 * n : count(w, id) < n / 5);
    assert.ok(w.planet.regions.every((r) => Object.values(r.physics!.free).every((x) => x >= 0)));
    balanced(w);
  }
});

test("things are built and removed, and nonsense is refused", () => {
  const w = world();
  build(w, { kind: "house", at: [2, 0, 0] });
  build(w, { kind: "road", at: [0, 1, 0], to: [0, 1, 0.1] });
  assert.deepEqual(w.buildings![0], { kind: "house", at: [1, 0, 0] });
  for (const b of [{ kind: "road", at: [1, 0, 0] }, { kind: "castle", at: [1, 0, 0] }, { kind: "house", at: [0, 0, 0] }, { kind: "house", at: [NaN, 0, 1] }, { kind: "house", at: "here" }])
    assert.throws(() => build(w, b as never), RangeError);
  unbuild(w, [0, 1, 0.05]);
  assert.deepEqual(w.buildings!.map((b) => b.kind), ["house"]);
  assert.throws(() => unbuild(w, [1, 0, 0], "road"), /nothing/);
});
