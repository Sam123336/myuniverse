import assert from "node:assert/strict";
import { test } from "node:test";
import { bearer, chance, createDesignedSystem, energyReport, favour, LEAPS, leanings, matter, prospects, SHOWCASE, type World } from "../src/index.ts";

const system = createDesignedSystem({ ...SHOWCASE, planets: [SHOWCASE.planets[1]!] });
const fresh = (): World => structuredClone(system.bodies[0]!.world);

test("great steps come by chance, more often when favoured, and make neither energy nor matter", () => {
  const first = prospects(fresh());
  assert.ok(first.some((p) => p.id === "giants") && first.every((p) => p.chance > 0 && p.chance < 1));
  assert.ok(!first.some((p) => p.id === "mind"), "a mind needs tools first");
  const odds = (w: World) => prospects(w).find((p) => p.id === "giants")!.chance;
  const eager = fresh();
  favour(eager, "giants");
  assert.ok(odds(eager) > odds(fresh()));
  assert.throws(() => favour(eager, "mind"), RangeError);

  // How often it happens matches the odds shown.
  let came = 0;
  for (let i = 0; i < 120; i++) {
    const w = fresh();
    w.rngState = i * 7919;
    for (let k = 0; k < 4; k++) chance(w, 25_000);
    if (w.leaps?.some((l) => l.id === "giants")) came++;
  }
  const expected = 1 - (1 - odds(fresh())) ** 0.1;
  assert.ok(Math.abs(came / 120 - expected) < 0.1, `${came / 120} instead of ${expected}`);

  const w = fresh();
  const total = (x: World) => Object.values(matter(x).carbon).reduce((a, b) => a + b, 0);
  const before = total(w);
  for (let i = 0; i < 40; i++) chance(w, 1e6);
  assert.ok(bearer(w, "giants") && bearer(w, "mind"), LEAPS.filter((l) => bearer(w, l)).join());
  assert.ok(Math.abs(total(w) - before) < 1e-6 * before);
  const { imbalance, stored } = energyReport(w)!;
  assert.ok(Math.abs(imbalance) / stored.total < 1e-9);
  assert.ok(w.events.some((e) => /decided to/.test(e.message)), "minds decide");

  // A step is lost when nobody is left to carry it on.
  const mind = bearer(w, "mind");
  w.strains = w.strains.filter((s) => s.speciesId !== mind);
  for (const s of w.strains) w.species[s.speciesId]!.parentId = null;
  assert.equal(bearer(w, "mind"), undefined);
});

test("every living species has leanings that add up", () => {
  const w = fresh();
  for (const id of new Set(w.strains.map((s) => s.speciesId))) assert.ok(Math.abs(leanings(w, id).reduce((n, l) => n + l.chance, 0) - 1) < 1e-9);
});
