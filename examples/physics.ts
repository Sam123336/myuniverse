/** Two worlds of speculative life running on physical causes. `npm run demo:physics [-- --seed 7]` */
import { parseArgs } from "node:util";
import {
  advance, changeRegion, createWorld, energyReport, introduce, matter, roleOf,
  type Genome, type Material, type Planet, type World,
} from "../src/index.ts";
import { cindral, cindralLife, ferron7, ferronLife } from "./speculative.ts";
import { ventothrix } from "./volcanic.ts";

const seed = Number(parseArgs({ options: { seed: { type: "string", default: "1" } } }).values.seed);
const n = (x: number) => Math.round(x).toLocaleString("en");

function show(w: World, title: string, material: Material) {
  const e = energyReport(w)!;
  const m = matter(w)[material];
  const roles = Map.groupBy(w.strains, (s) => roleOf(s.genome));
  console.log(`\n${title} (cycle ${w.time}, ${e.years.toFixed(0)} years)`);
  console.log(`  climate  ${w.planet.regions.map((r) => `${r.name} ${n(r.temperature)}°C`).join(", ")}`);
  console.log(`  life     ${[...roles].map(([r, s]) => `${n(s.reduce((a, x) => a + x.count, 0))} ${r}s`).join(", ") || "none"}`);
  console.log(`  energy   ${n(e.captured)} captured by life, ${n(e.wasteHeat)} given back as heat, ${n(e.stored.living)} held in bodies`);
  console.log(`  ${material.padEnd(8)} ${n(m.free)} free, ${n(m.living)} in bodies, ${n(m.remains)} in remains`);
  if (w.time > 0) console.log(`  books    energy off by ${(Math.abs(e.imbalance) / e.absorbed).toExponential(0)} of all starlight; entropy produced ${n(e.entropy)}`);
}

function run(planet: Planet, waves: [string, Genome, string, number][][], material: Material): World {
  console.log(`\n=== ${planet.name} ===`);
  const w = createWorld(planet, seed);
  show(w, "Before life", material);
  for (const wave of waves) {
    for (const [name, genome, where, count] of wave) introduce(w, name, genome, where, count);
    advance(w, 300, 2);
  }
  show(w, "Full food web", material);
  return w;
}

const f = ferronLife;
const ferron = run(ferron7, [
  [["Geolith", f.Geolith, "veins", 2000], ["Prismcrust", f.Prismcrust, "flats", 2000], ["Slagworm", f.Slagworm, "veins", 300],
    ["Ventothrix (from Pyraxis)", ventothrix, "veins", 2000]],
  [["Shardback", f.Shardback, "veins", 300]],
  [["Quartzjaw", f.Quartzjaw, "veins", 100]],
], "silicon");
for (const e of ferron.events.filter((e) => e.message.startsWith("Ventothrix"))) console.log(`  cycle ${e.time}: ${e.message}`);

const c = cindralLife;
const machines = run(cindral, [
  [["Heliostat", c.Heliostat, "plateau", 2000], ["Breaker", c.Breaker, "plateau", 300]],
  [["Stripper", c.Stripper, "plateau", 300]],
], "metal");
for (const r of machines.planet.regions) changeRegion(machines, r.id, { light: r.light * 0.1 }, "The star dims by 90%");
advance(machines, 300, 2);
show(machines, "300 cycles after the star dims by 90%", "metal");
