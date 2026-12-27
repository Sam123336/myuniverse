/** The history of a whole star system. `npm run demo:deeptime [-- --seed 2 --years 1000000]` */
import { parseArgs } from "node:util";
import { generateSystem, skipYears } from "../src/index.ts";

const { values } = parseArgs({ options: { seed: { type: "string", default: "2" }, years: { type: "string", default: "1000000" } } });
const n = (x: number) => Math.round(x).toLocaleString("en");
const system = generateSystem(Number(values.seed));
const began = performance.now();
const moments = skipYears(system, Number(values.years));
const seconds = (performance.now() - began) / 1000;

console.log(`${n(Number(values.years))} years around a star of ${system.star.mass.toFixed(2)} suns, in ${seconds.toFixed(1)} s`);
system.bodies.forEach(({ world }, i) => {
  console.log(`\n${world.planet.name}: ${world.planet.regions.map((r) => r.name).join(", ")}`);
  console.log("         year  temperatures °C              CO2    oxygen (atm)   alive  species");
  const rows = Math.min(8, moments.length);
  for (let k = 0; k < rows; k++) {
    const { years, planets } = moments[Math.round((k * (moments.length - 1)) / Math.max(1, rows - 1))]!;
    const p = planets[i]!;
    console.log(
      `${n(years).padStart(13)}  ${p.temperatures.map((t) => n(t).padStart(4)).join(" ").padEnd(26)} ` +
      `${(p.pressure.carbonDioxide ?? 0).toFixed(3).padStart(6)}  ${(p.pressure.oxygen ?? 0).toFixed(3).padStart(8)}  ${n(p.alive).padStart(12)}  ${String(p.species).padStart(4)}`,
    );
  }
});
