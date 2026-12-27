/** Generated planets and what became of them. `npm run demo:planets [-- --seed 1 --count 8]` */
import { parseArgs } from "node:util";
import { advance, createLivingWorld, energyReport, roleOf, type Gas, type World } from "../src/index.ts";

const { values } = parseArgs({ options: { seed: { type: "string", default: "1" }, count: { type: "string", default: "8" } } });
const first = Number(values.seed);
const pressure = (w: World, gas: Gas) => w.planet.atmosphere.pressure * (w.planet.atmosphere.composition[gas] ?? 0);
const air = (w: World) =>
  `CO2 ${pressure(w, "carbonDioxide").toFixed(3)}, O2 ${pressure(w, "oxygen").toFixed(3)}, CH4 ${pressure(w, "methane").toFixed(3)} atm`;

for (let seed = first; seed < first + Number(values.count); seed++) {
  const w = createLivingWorld(seed);
  const { planet } = w;
  const origin = w.species.sp1!;
  const airBefore = air(w);
  const before = planet.regions.map((r) => r.temperature);
  advance(w, 3000, 4);
  const places = planet.regions.filter((r) => w.strains.some((s) => s.regionId === r.id));
  const hidden = places.length > 0 && places.every((r) => r.physics!.starlight === 0);
  const roles = [...Map.groupBy(w.strains, (s) => roleOf(s.genome))]
    .map(([role, s]) => `${s.reduce((n, x) => n + x.count, 0).toLocaleString("en")} ${role}s`);
  console.log(`\n${planet.name} (seed ${seed}), gravity ${planet.gravity.toFixed(1)}, ${origin.reference.domain ?? "organic"} life began in ${w.events.find((e) => e.type === "emerged")!.message.split(" in ")[1]}`);
  console.log(`  climate  ${planet.regions.map((r, i) => `${r.name} ${before[i]!.toFixed(0)}→${r.temperature.toFixed(0)}°C`).join(", ")}`);
  console.log(`  air      ${airBefore}`);
  console.log(`           ${air(w)} after ${energyReport(w)!.years.toFixed(0)} years`);
  console.log(`  life     ${roles.join(", ") || "none left"}${hidden ? " (all hidden underground)" : ""}`);
}
