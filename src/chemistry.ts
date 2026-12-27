/**
 * Chemistry Engine: reactions between air, water, rock and life. Active on planets with `physics`.
 *
 *   photosynthesis    CO2 + H2O + light -> organic carbon + O2
 *   chemosynthesis    CO2 + reduced minerals + fuel -> organic carbon + oxidised minerals
 *   respiration       organic carbon + O2 -> CO2
 *   fermentation      2 organic carbon -> CO2 + CH4                 (where oxygen is missing)
 *   methane burning   CH4 + 2 O2 -> CO2
 *   methane breakup   CH4 -> CO2 + hydrogen lost to space           (starlight, even without oxygen)
 *   rusting           iron + O2 -> rust
 *   weathering        CO2 + rock -> carbonate rock                  (wet and warm ground)
 *   volcanoes         carbonate rock -> CO2, and fresh iron          (where inner heat escapes)
 *
 * Two things never change, whatever happens: the amount of carbon, and the redox balance
 * O2 + rust - organic carbon - 2 CH4 - hydrogen lost to space. `free.carbon` of a region is CO2 dissolved in its water. Water, and
 * iron deep inside the planet, are treated as unlimited. Silicon and machine life do not touch the air.
 */
import { partialPressure } from "./environment.ts";
import { addHeat } from "./physics.ts";
import type { Gas, Planet, Region, World } from "./types.ts";

/** Carbon units per region in one atmosphere of gas. Small, so that life can change a planet's air within a game. */
const UNITS_PER_ATM = 1e6;
/** Energy that burning one unit of methane sets free. */
export const METHANE_ENERGY = 0.2;
/** Oxygen pressure at which half of all decay is by respiration. */
export const HALF_AEROBIC = 0.01;
// Rates per cycle, all invented and hugely sped up: in nature the rock cycle takes millions of years.
const DISSOLVING = 0.05;
const DISSOLVED_SHARE = 0.5;
const WEATHERING = 200;
const OUTGASSING = 1e-8;
export const RUSTING = 0.002;
const FRESH_IRON = 0.0005;
const METHANE_BURNING = 0.01;
const METHANE_BREAKUP = 0.01;

export const unitsPerAtm = (planet: Planet) => UNITS_PER_ATM * planet.regions.length;

/** Amount of a gas in the whole atmosphere, in the same units as bodies and minerals. */
export const gasAmount = (planet: Planet, gas: Gas) => partialPressure(planet, gas) * unitsPerAtm(planet);

/** Add (or remove) gas; pressure and all fractions follow. Never leaves less than none. */
export function changeAir(planet: Planet, change: Partial<Record<Gas, number>>): void {
  const { atmosphere } = planet;
  const before = atmosphere.pressure;
  const partial = { ...atmosphere.composition };
  for (const gas of Object.keys(partial) as Gas[]) partial[gas] = partial[gas]! * before;
  let after = before;
  for (const [gas, units] of Object.entries(change) as [Gas, number][]) {
    const old = partial[gas] ?? 0;
    partial[gas] = Math.max(0, old + units / unitsPerAtm(planet));
    after += partial[gas] - old;
  }
  atmosphere.pressure = Math.max(0, after);
  for (const gas of Object.keys(partial) as Gas[]) partial[gas] = after > 0 ? Math.min(1, partial[gas]! / after) : 0;
  atmosphere.composition = partial;
}

/**
 * Settle one region's life with the air. All three are amounts of carbon: newly built from light, newly
 * built from fuel, and set free from bodies and remains (already added to free.carbon as CO2).
 */
export function exchangeGases(world: World, region: Region, photo: number, chemo: number, freed: number): void {
  const { planet } = world;
  planet.physics!.crust!.rust += chemo;
  const pressure = partialPressure(planet, "oxygen");
  const breathed = Math.min((freed * pressure) / (pressure + HALF_AEROBIC), gasAmount(planet, "oxygen") + photo);
  const methane = (freed - breathed) / 2;
  region.physics!.free.carbon -= methane;
  addHeat(world, region, -methane * METHANE_ENERGY);
  const ledger = planet.physics!.ledger!;
  ledger.wasteHeat -= methane * METHANE_ENERGY;
  ledger.oxygenMade += photo - breathed;
  ledger.methaneMade += methane;
  changeAir(planet, { oxygen: photo - breathed, methane });
}

/** Iron that volcanoes bring up per cycle. It keeps oxygen in check, less and less as the planet cools. */
export const freshIron = ({ physics, regions }: Planet) =>
  FRESH_IRON * regions.reduce((sum, r) =>
    sum + Math.max(0, r.physics!.geothermal * (physics!.interior.temperature - r.temperature - 273.15)), 0);

/** Slow reactions of air, water and rock. */
export function chemistryStep(world: World, dt: number): void {
  const { planet } = world;
  const { physics, regions } = planet;
  if (!physics) return;
  const crust = physics.crust!;
  const during = (rate: number) => -Math.expm1(-rate * dt);

  for (const region of regions) {
    const { free, geothermal } = region.physics!;
    // Water takes up CO2 until it is in balance with the air, and gives it back when the air has less.
    const co2 = partialPressure(planet, "carbonDioxide");
    const dissolved = Math.min(
      (co2 * UNITS_PER_ATM * DISSOLVED_SHARE - free.carbon) * during(DISSOLVING * region.water),
      gasAmount(planet, "carbonDioxide"),
    );
    free.carbon += dissolved;
    // Warmth speeds weathering up, which removes the gas that keeps the planet warm: a natural thermostat.
    const t = region.temperature;
    const wet = t > 0 && t < 120 ? region.water : 0;
    const weathered = Math.min(
      WEATHERING * wet * Math.sqrt(co2) * Math.exp(Math.min(3, (t - 15) / 14)) * dt,
      (gasAmount(planet, "carbonDioxide") - dissolved) * during(0.01),
    );
    const heatFlow = Math.max(0, geothermal * (physics.interior.temperature - t - 273.15));
    const erupted = crust.carbon * during((OUTGASSING * heatFlow) / regions.length);
    crust.carbon += weathered - erupted;
    changeAir(planet, { carbonDioxide: erupted - dissolved - weathered });
  }

  const oxygen = gasAmount(planet, "oxygen");
  crust.iron += freshIron(planet) * dt;
  const rusted = Math.min(oxygen * during(RUSTING), crust.iron);
  crust.iron -= rusted;
  crust.rust += rusted;
  const pressure = partialPressure(planet, "oxygen");
  const burnt = Math.min(
    gasAmount(planet, "methane") * during((METHANE_BURNING * pressure) / (pressure + HALF_AEROBIC)),
    (oxygen - rusted) / 2,
  );
  // Hydrogen that escapes to space can never take its oxygen back, so the planet slowly becomes more oxidised.
  const lit = regions.some((r) => r.light > 0);
  const split = lit ? (gasAmount(planet, "methane") - burnt) * during(METHANE_BREAKUP) : 0;
  crust.hydrogenLost += 2 * split;
  for (const region of regions) addHeat(world, region, ((burnt + split) * METHANE_ENERGY) / regions.length);
  changeAir(planet, { oxygen: -rusted - 2 * burnt, methane: -burnt - split, carbonDioxide: burnt + split });
}
