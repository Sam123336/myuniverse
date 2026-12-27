/**
 * node examples/diet.ts [--seed 42] : does a scavenger learn to graze?
 * The same organism evolves twice: once where nobody grazes, once where grazers already live.
 */
import { parseArgs } from "node:util";
import { advance, createWorld, introduce, meanTraits, type World } from "../src/index.ts";
import { cinderworm, mosscrawler, richPlanet, ventothrix } from "./volcanic.ts";

const { values } = parseArgs({ options: { seed: { type: "string", default: "42" } } });
const seed = Number(values.seed);
if (!Number.isInteger(seed)) throw new Error("--seed must be a whole number");

function isDescendant(world: World, speciesId: string, ancestorId: string): boolean {
  for (let id: string | null = speciesId; id; id = world.species[id]!.parentId) if (id === ancestorId) return true;
  return false;
}

function run(title: string, withGrazers: boolean): void {
  console.log(`\n=== ${title}`);
  const world = createWorld(richPlanet, seed);
  introduce(world, "Ventothrix", ventothrix, "caves", 2000);
  if (withGrazers) introduce(world, "Mosscrawler", mosscrawler, "caves", 300);
  const worm = introduce(world, "Cinderworm", cinderworm, "caves", 500);
  const rows = [];
  for (let i = 0; i <= 6; i++) {
    if (i > 0) advance(world, 700, 2);
    const family = world.strains.filter((s) => isDescendant(world, s.speciesId, worm.id));
    if (family.length === 0) break;
    const t = meanTraits(family);
    rows.push({
      cycle: world.time,
      population: family.reduce((n, s) => n + s.count, 0),
      "eats dead matter": +t.eatsDetritus.toFixed(2),
      "eats producers": +t.eatsProducers.toFixed(2),
      "eats consumers": +t.eatsConsumers.toFixed(2),
    });
  }
  console.log("Digestion skills of Cinderworm and its descendants");
  console.table(rows);
  for (const e of world.events)
    if ((e.type === "diet" || e.type === "speciation") && isDescendant(world, e.speciesId!, worm.id))
      console.log(`  [${e.time}] ${e.message}`);
}

run("Nobody grazes: the grazing niche is vacant", false);
run("Grazers already live here: the niche is taken", true);
