/** node examples/foodweb.ts [--seed 42] : a food web assembles, evolves, then loses its energy. */
import { parseArgs } from "node:util";
import {
  advance, census, changeRegion, createWorld, foodWeb, introduce, meanTraits, roleOf, type World,
} from "../src/index.ts";
import { cinderworm, mosscrawler, razorback, richPlanet, ventothrix } from "./volcanic.ts";

const { values } = parseArgs({ options: { seed: { type: "string", default: "42" } } });
const seed = Number(values.seed);
if (!Number.isInteger(seed)) throw new Error("--seed must be a whole number");

function report(world: World, title: string): void {
  console.log(`\n=== Cycle ${Math.round(world.time)}: ${title}`);
  const byRole = Map.groupBy(world.strains, (s) => roleOf(s.genome));
  const rows: Record<string, unknown> = {};
  for (const role of ["producer", "decomposer", "grazer", "predator"] as const) {
    const group = byRole.get(role) ?? [];
    if (group.length === 0) {
      rows[role] = { population: 0 };
      continue;
    }
    const t = meanTraits(group);
    rows[role] = {
      population: group.reduce((n, s) => n + s.count, 0),
      species: new Set(group.map((s) => s.speciesId)).size,
      "size mm": +t.bodySize.toFixed(2),
      speed: +t.movementSpeed.toFixed(2),
      defence: +t.defence.toFixed(2),
    };
  }
  console.table(rows);
}

const world = createWorld(richPlanet, seed);
introduce(world, "Ventothrix", ventothrix, "caves", 2000);
introduce(world, "Cinderworm", cinderworm, "caves", 500);
advance(world, 300);
report(world, "producers and decomposers only");

introduce(world, "Mosscrawler", mosscrawler, "caves", 300);
advance(world, 300);
report(world, "300 cycles after grazers arrive");

introduce(world, "Razorback", razorback, "caves", 100);
advance(world, 300);
report(world, "300 cycles after predators arrive");

console.log("\nWho eats whom in the Acid Sea (energy per cycle, ten largest flows)");
console.table(
  foodWeb(world, "sea").slice(0, 10).map(({ eater, food, energy }) => ({
    eater: world.species[eater]!.name,
    eats: world.species[food]?.name ?? food,
    energy: Math.round(energy),
  })),
);

advance(world, 2100);
report(world, "2,400 cycles of arms race");

for (const r of world.planet.regions)
  changeRegion(world, r.id, { light: r.light * 0.02, chemical: r.chemical * 0.02 }, `${r.name}: energy falls by 98%`);
advance(world, 600);
report(world, "600 cycles after the planet cools and its energy falls by 98%");
console.log(`\n${Object.keys(world.species).length} species have existed; ${new Set(census(world).map((c) => c.speciesId)).size} are alive.`);
