/**
 * Deep Time Engine: skip thousands or millions of years across a star system.
 *
 * Life settles within centuries, while planets and stars change over ages. So time passes in two ways, in turn:
 *
 *   burst   everything is simulated in full: births, evolution, food webs, weather, meteors
 *   jump    only slow things move (inner heat, the star, rock and air) while life goes on as it did at the
 *           end of the burst: same numbers, and gases released as the changing oxygen allows
 *
 * If a jump changes the climate faster than life could follow, it is undone and shortened. Jumps keep
 * the energy, carbon and redox accounts exactly balanced, like ordinary steps.
 */
import {
  changeAir, chemistryStep, freshIron, gasAmount, HALF_AEROBIC, METHANE_ENERGY, RUSTING, unitsPerAtm,
} from "./chemistry.ts";
import { partialPressure } from "./environment.ts";
import { tryNaturalOrigin } from "./origin.ts";
import { addHeat, decay, kelvin, physicsStep, updateSupply } from "./physics.ts";
import { advanceSystem, ageStar, CYCLES_PER_YEAR, meanStarlight, type StarSystem } from "./system.ts";
import type { Gas, World } from "./types.ts";

/** Fully simulated cycles between jumps, and the last part of them used to measure what life does. */
const BURST = 300;
const MEASURED = 200;
/** Cycles at the start and end of each jump in which ground and air settle to the new conditions. */
const SETTLING = 1600;
const DT = 4;
/** Largest climate change per jump, °C. Tolerances reach 25 °C beyond comfort, so life can follow this. */
const MAX_WARMING = 4;

export interface SkipOptions {
  /** Least number of moments simulated in full. More is slower and more faithful. */
  detail?: number;
}

/** What each planet was like at the end of a burst. */
export interface Moment {
  /** Since the system began. */
  years: number;
  planets: { alive: number; species: number; temperatures: number[]; pressure: Partial<Record<Gas, number>> }[];
}

function look(system: StarSystem): Moment {
  return {
    years: system.time / CYCLES_PER_YEAR,
    planets: system.bodies.map(({ world: { strains, planet } }) => ({
      alive: strains.reduce((n, s) => n + s.count, 0),
      species: new Set(strains.map((s) => s.speciesId)).size,
      temperatures: planet.regions.map((r) => r.temperature),
      pressure: Object.fromEntries(
        (Object.keys(planet.atmosphere.composition) as Gas[]).map((g) => [g, partialPressure(planet, g)]),
      ),
    })),
  };
}

/** Totals whose growth during a burst shows what goes on all the time. */
const totals = ({ planet }: World) => {
  const { ledger, crust } = planet.physics!;
  return { oxygen: ledger!.oxygenMade, methane: ledger!.methaneMade, hydrogen: crust!.hydrogenLost };
};
/** Growth per cycle, and the oxygen pressure at which it was measured. */
type Rates = ReturnType<typeof totals> & { pressure: number };

/** Where oxygen is plentiful, remains are burnt instead of turning into methane. */
const scarcity = (pressure: number, rates: Rates) => (rates.pressure + HALF_AEROBIC) / (pressure + HALF_AEROBIC);

/** Rust per cycle made by life that feeds on minerals. Its remains use up oxygen that nothing replaces. */
const mineralRust = (rates: Rates) => Math.max(0, 2 * rates.methane - rates.oxygen);

/**
 * Oxygen over a long time. Methane carries hydrogen away to space, which leaves oxygen behind; iron takes
 * it up. Each step solves for its own end state (backward Euler), so steps of any length are stable.
 */
function driftOxygen(world: World, cycles: number, rates: Rates): void {
  const { planet } = world;
  const crust = planet.physics!.crust!;
  const fresh = freshIron(planet);
  const steps = 50;
  const h = cycles / steps;
  const start = gasAmount(planet, "oxygen");
  let oxygen = start;
  for (let i = 0; i < steps; i++) {
    crust.iron += fresh * h;
    const escaped = (x: number) => Math.max(0, rates.hydrogen) * scarcity(x / unitsPerAtm(planet), rates) * h;
    const rusted = (x: number) => Math.min(RUSTING * x * h, crust.iron);
    const excess = (x: number) => x - oxygen - escaped(x) + mineralRust(rates) * h + rusted(x);
    // The excess grows with x, so halving the interval finds the one balance. None above 0: all oxygen goes.
    let [low, high] = [0, oxygen + escaped(0)];
    for (let k = 0; k < 60; k++) {
      const middle = (low + high) / 2;
      if (excess(middle) > 0) high = middle;
      else low = middle;
    }
    const [lost, iron] = [escaped(low), rusted(low)];
    crust.iron -= iron;
    crust.rust += oxygen + lost - low;
    crust.hydrogenLost += lost;
    oxygen = low;
  }
  changeAir(planet, { oxygen: oxygen - start });
}

/** Long stretch in which only inner heat, iron and oxygen change. Heat is solved exactly. */
function coast(world: World, cycles: number, rates: Rates): void {
  const { regions, physics } = world.planet;
  const { interior, starTemperature } = physics!;
  const ledger = physics!.ledger!;
  driftOxygen(world, cycles, rates);

  // Interior: heated by decay (which fades), cooled in proportion to its difference with the ground.
  const { heatCapacity: C, temperature: start, radiogenic } = interior;
  const leak = regions.reduce((sum, r) => sum + r.physics!.geothermal, 0);
  const ground = leak > 0 ? regions.reduce((sum, r) => sum + r.physics!.geothermal * kelvin(r), 0) / leak : 0;
  const power = radiogenic?.power ?? 0;
  const fading = radiogenic ? Math.LN2 / radiogenic.halfLife : 0;
  const heat = decay(physics!, cycles);
  if (leak > 0) {
    const cooling = leak / C;
    const gap = Math.abs(cooling - fading) > 1e-9 * cooling ? cooling - fading : 1e-9 * cooling;
    const driven = power / C / gap;
    interior.temperature =
      ground + driven * Math.exp(-fading * cycles) + (start - ground - driven) * Math.exp(-cooling * cycles);
  } else interior.temperature += heat / C;

  // What the interior gave off has long since been radiated away, together with all starlight.
  const risen = heat - C * (interior.temperature - start);
  const absorbed = regions.reduce((sum, r) => sum + r.physics!.starlight * (1 - r.physics!.albedo), 0) * cycles;
  const surface = regions.reduce((sum, r) => sum + kelvin(r), 0) / regions.length;
  ledger.absorbed += absorbed;
  ledger.radiated += absorbed + risen;
  ledger.entropy +=
    ((4 / 3) * (absorbed + risen)) / surface - ((4 / 3) * absorbed) / starTemperature +
    (C * Math.log(interior.temperature / start));

  for (const s of world.strains) s.generation += s.birthRate * cycles;
}

/** Let ground, air and rock find their new balance while life keeps releasing the same gases. */
function settle(world: World, cycles: number, rates: Rates): void {
  const { planet } = world;
  const { regions, physics } = planet;
  const fuel = regions.map((r) => r.physics!.fuel);
  const steps = Math.ceil(cycles / DT);
  const h = cycles / steps;
  for (let i = 0; i < steps; i++) {
    physicsStep(world, h);
    // Life burns the fuel it always burnt; otherwise fuel would pile up during every jump.
    regions.forEach((r, k) => {
      const spare = Math.max(0, r.physics!.fuel - fuel[k]!);
      r.physics!.fuel -= spare;
      addHeat(world, r, spare);
    });
    // With living matter constant, oxygen builds up as methane forms, less what life on minerals takes.
    const share = scarcity(partialPressure(planet, "oxygen"), rates);
    const methane = Math.min(Math.max(0, rates.methane) * share * h, gasAmount(planet, "carbonDioxide") / 10);
    const oxygen = Math.max(2 * methane - mineralRust(rates) * h, -gasAmount(planet, "oxygen") / 10);
    changeAir(planet, { carbonDioxide: -methane, methane, oxygen });
    physics!.crust!.rust += 2 * methane - oxygen;
    for (const r of regions) addHeat(world, r, (-methane * METHANE_ENERGY) / regions.length);
    chemistryStep(world, h);
  }
  for (const r of regions) updateSupply(r);
}

/** Copy in which every planet coasts and then settles in the light of its star at that time. */
function jump(system: StarSystem, coasting: number, rates: Rates[]): StarSystem {
  const next = structuredClone(system);
  ageStar(next.star, coasting + SETTLING);
  next.time += coasting + SETTLING;
  next.bodies.forEach((body, i) => {
    const { world } = body;
    const flux = meanStarlight(next.star, body.orbit);
    for (const r of world.planet.regions) r.physics!.starlight *= flux / body.flux;
    body.flux = flux;
    if (coasting > 0) coast(world, coasting, rates[i]!);
    settle(world, SETTLING, rates[i]!);
    world.time += coasting + SETTLING;
  });
  return next;
}

function warming(before: StarSystem, after: StarSystem): number {
  return Math.max(...before.bodies.flatMap(({ world }, i) =>
    world.planet.regions.map((r, k) => Math.abs(after.bodies[i]!.world.planet.regions[k]!.temperature - r.temperature))));
}

/**
 * Let `years` pass in place. Returns what the planets were like along the way. Short spans are simply
 * simulated in full.
 */
export function skipYears(system: StarSystem, years: number, { detail = 40 }: SkipOptions = {}): Moment[] {
  if (!(years >= 0 && Number.isFinite(years))) throw new RangeError("years must be finite and not negative");
  if (!(Number.isInteger(detail) && detail >= 1)) throw new RangeError("detail must be a whole number, at least 1");
  const { age, lifetime } = system.star;
  if (age !== undefined && lifetime !== undefined && age + years > lifetime)
    throw new RangeError(`This star has only ${Math.floor(lifetime - age).toLocaleString("en")} years left`);

  const end = system.time + years * CYCLES_PER_YEAR;
  const longest = (end - system.time) / detail;
  let length = longest;
  const moments: Moment[] = [];
  while (end - system.time > 1e-6) {
    advanceSystem(system, Math.min(BURST - MEASURED, end - system.time), DT);
    const before = system.bodies.map((b) => totals(b.world));
    const measured = Math.min(MEASURED, end - system.time);
    advanceSystem(system, measured, DT);
    moments.push(look(system));
    // Always leave room for a last burst, so that the result is a living state and not a jump.
    const room = end - system.time - BURST;
    if (Math.min(length, room) < 3 * SETTLING) continue;
    const rates = system.bodies.map((b, i) => {
      const now = totals(b.world);
      const per = (key: keyof ReturnType<typeof totals>) => (now[key] - before[i]![key]) / measured;
      return {
        oxygen: per("oxygen"), methane: per("methane"), hydrogen: per("hydrogen"),
        pressure: partialPressure(b.world.planet, "oxygen"),
      };
    });
    // First let the weather, the season and fresh craters fade, so that only lasting change counts as warming.
    const calm = jump(system, 0, rates);
    let cycles = Math.min(length, room);
    let next = jump(calm, cycles - 2 * SETTLING, rates);
    let change = warming(calm, next);
    while (change > MAX_WARMING && cycles > 3 * SETTLING) {
      cycles = Math.max(3 * SETTLING, cycles / 2);
      next = jump(calm, cycles - 2 * SETTLING, rates);
      change = warming(calm, next);
    }
    length = Math.min(longest, change < MAX_WARMING / 2 ? cycles * 2 : cycles);
    Object.assign(system, next);
    // In all that time, new beginnings that were likely did happen. One stands for many.
    for (const { world } of system.bodies) tryNaturalOrigin(world, cycles);
  }
  return moments;
}
