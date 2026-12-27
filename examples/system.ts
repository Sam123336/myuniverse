/** A generated star system, then life crossing between two planets. `npm run demo:system [-- --seed 1]` */
import { parseArgs } from "node:util";
import {
  advanceSystem, createSystem, createWorld, CYCLES_PER_YEAR, generateSystem, introduce, positionOf, sendLife, starOf,
  yearLength, type StarSystem, type World,
} from "../src/index.ts";
import { ferron7, ferronLife } from "./speculative.ts";

const seed = Number(parseArgs({ options: { seed: { type: "string", default: "1" } } }).values.seed);
const n = (x: number) => Math.round(x).toLocaleString("en");
const alive = (w: World) => w.strains.reduce((sum, s) => sum + s.count, 0);
const year = (cycles: number) => (cycles / CYCLES_PER_YEAR).toFixed(1);

function show({ star, bodies, time, voyages }: StarSystem) {
  console.log(`\nYear ${year(time)}: star of ${star.mass.toFixed(2)} suns, ${voyages.length} voyages under way`);
  for (const { world, orbit } of bodies) {
    const temperatures = world.planet.regions.filter((r) => r.physics!.starlight > 0).map((r) => r.temperature);
    const kinds = new Set(world.strains.map((s) => s.speciesId)).size;
    console.log(
      `  ${world.planet.name.padEnd(12)} ${positionOf(star, orbit, time).distance.toFixed(2).padStart(6)} AU, year ${year(yearLength(star, orbit)).padStart(5)}, ` +
      `surface ${n(Math.min(...temperatures))} to ${n(Math.max(...temperatures))}°C, ${n(alive(world))} alive in ${kinds} species`,
    );
  }
}
function travellers(system: StarSystem) {
  for (const { world } of system.bodies)
    for (const e of world.events.filter((e) => e.type === "arrived").slice(0, 4)) {
      const { status } = world.species[e.speciesId!]!;
      console.log(`  year ${year(e.time)}: ${e.message} on ${world.planet.name} (${status === "extant" ? "still there" : status})`);
    }
}

console.log(`=== A generated system (seed ${seed}) ===`);
const generated = generateSystem(seed);
show(generated);
advanceSystem(generated, 1500, 4);
show(generated);
travellers(generated);

console.log("\n=== Ferron-7 and its lifeless twin ===");
const home = createWorld(ferron7, seed);
introduce(home, "Geolith", ferronLife.Geolith, "veins", 5000);
introduce(home, "Prismcrust", ferronLife.Prismcrust, "flats", 5000);
const pair = createSystem(starOf(1), [
  { world: home, orbit: { axis: 0.4, eccentricity: 0.05, phase: 0, direction: 0 } },
  { world: createWorld({ ...ferron7, name: "Ferron-8" }, seed), orbit: { axis: 0.6, eccentricity: 0, phase: 0.4, direction: 0 } },
], seed, { impactRate: 0.01 });
advanceSystem(pair, 200, 2);
introduce(pair.bodies[0]!.world, "Slagworm", ferronLife.Slagworm, "veins", 2000);
const slagworm = Object.values(pair.bodies[0]!.world.species).find((s) => s.name === "Slagworm")!;
const ship = sendLife(pair, { from: 0, fromRegion: "veins", speciesId: slagworm.id, count: 500, to: 1, toRegion: "veins" });
console.log(`\nA spacecraft leaves with 500 Slagworms and will arrive in year ${year(ship.arrives)}`);
advanceSystem(pair, 1500, 2);
show(pair);
travellers(pair);
