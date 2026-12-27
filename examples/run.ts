/** node examples/run.ts [--seed 42] [--dt 1] */
import { parseArgs } from "node:util";
import { advance, census, changeRegion, createWorld, introduce, type World } from "../src/index.ts";
import { ashmat, cinderworm, frostling, pyrolith, ventothrix, volcanicPlanet } from "./volcanic.ts";

const { values } = parseArgs({
  options: { seed: { type: "string", default: "42" }, dt: { type: "string", default: "1" } },
});
const seed = Number(values.seed);
const dt = Number(values.dt);
if (!Number.isInteger(seed)) throw new Error("--seed must be a whole number");

let eventsShown = 0;
function report(world: World, title: string): void {
  console.log(`\n=== Cycle ${Math.round(world.time)}: ${title}`);
  for (const e of world.events.slice(eventsShown)) console.log(`  [${Math.round(e.time)}] ${e.message}`);
  eventsShown = world.events.length;
  const rows: Record<string, Record<string, number>> = {};
  for (const p of census(world)) {
    const { name } = world.species[p.speciesId]!;
    const region = world.planet.regions.find((r) => r.id === p.regionId)!;
    (rows[name] ??= {})[`${region.name} ${region.temperature}°C`] = p.population;
  }
  console.table(rows);
}

const world = createWorld(volcanicPlanet, seed);
introduce(world, "Ventothrix", ventothrix, "caves", 200);
introduce(world, "Pyrolith", pyrolith, "caves", 200);
introduce(world, "Cinderworm", cinderworm, "caves", 100);
report(world, `life begins on ${world.planet.name} (seed ${seed})`);

advance(world, 50, dt);
report(world, "reproduction");
advance(world, 450, dt);
report(world, "competition");
advance(world, 1500, dt);
report(world, "adaptation");

introduce(world, "Ashmat", ashmat, "highlands", 200);
introduce(world, "Frostling", frostling, "sea", 200);
advance(world, 500, dt);
report(world, "two player organisms, 500 cycles later");

changeRegion(world, "caves", { temperature: 135, water: 0.1 }, "Eruption: magma floods the Deep Caves");
advance(world, 200, dt);
report(world, "after the eruption");
advance(world, 1300, dt);
report(world, "aftermath");

console.log("\n=== Evolutionary history");
console.table(
  Object.fromEntries(
    Object.values(world.species).map((s) => {
      const last = s.history.at(-1)!.traits;
      return [
        s.name,
        {
          parent: s.parentId ? world.species[s.parentId]!.name : "-",
          lived: `${Math.round(s.bornAt)}-${s.endedAt === null ? "now" : Math.round(s.endedAt)}`,
          status: s.status,
          peak: s.peakPopulation,
          "°C at founding": `${s.reference.traits.temperatureMin.toFixed(0)}..${s.reference.traits.temperatureMax.toFixed(0)}`,
          "°C latest": `${last.temperatureMin.toFixed(0)}..${last.temperatureMax.toFixed(0)}`,
        },
      ];
    }),
  ),
);
