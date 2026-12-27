/**
 * Universal Physics & Energy Engine: where a planet's energy comes from, where it goes, and the
 * matter that bodies are made of. Active only on planets that have `physics`.
 *
 * Units are chosen so that real formulas can be used directly. For one square metre of ground:
 *   1 cycle = 1,000,000 s (about 11.6 days), 1 energy unit = 10,000 J, so 1 W/m2 = 100 units per cycle.
 *
 * Every joule is in exactly one place: hot rock below, warm ground, chemical fuel, dead matter or
 * living bodies. Energy enters only as starlight and radioactive decay, and leaves only as radiation.
 */
import { gasAmount, METHANE_ENERGY } from "./chemistry.ts";
import { bodyEnergy, domainOf, DOMAINS } from "./genome.ts";
import type { Ledger, Material, Planet, Region, Strain, World } from "./types.ts";

export const SECONDS_PER_CYCLE = 1e6;
const KELVIN = 273.15;
/** Stefan-Boltzmann constant, 5.67e-8 W/m2/K4, in energy units per cycle. */
const SIGMA = 5.67e-6;
/** Share of absorbed starlight that life could capture. Invented; real photosynthesis stays below about 0.1. */
const LIGHT_USABLE = 0.3;
/** Share of the thermodynamic (Carnot) limit reached when heat from below makes chemical fuel. Invented. */
const FUEL_EFFICIENCY = 0.5;
/** Fraction of the fuel within reach of life per cycle, and lost per cycle by reacting without any help. */
const FUEL_ACCESS = 0.2;
const FUEL_DECAY = 0.05;
/** Radiation carries 4/3 E/T of entropy, heat only E/T. */
const RADIATION_ENTROPY = 4 / 3;

export const MATERIALS: readonly Material[] = ["carbon", "silicon", "metal"];
export const kelvin = (region: Region) => region.temperature + KELVIN;

/**
 * Share of ground radiation that escapes to space. Grey-atmosphere formula; how strongly each gas
 * absorbs is invented.
 */
export function emissivity({ atmosphere: { pressure, composition: gas } }: Planet): number {
  const depth =
    pressure * (1.5 * (gas.carbonDioxide ?? 0) + 6 * (gas.methane ?? 0) + (gas.sulfurDioxide ?? 0));
  return 1 / (1 + 0.75 * depth);
}

/** What life can draw on per cycle follows from the physical state; it is never set by hand. */
export function updateSupply(region: Region): void {
  const p = region.physics!;
  region.light = p.starlight * (1 - p.albedo) * LIGHT_USABLE;
  region.chemical = p.fuel * FUEL_ACCESS;
}

export function startPhysics(planet: Planet): void {
  if (!planet.physics) return;
  for (const region of planet.regions) updateSupply(region);
  planet.physics.crust ??= { carbon: 0, iron: 0, rust: 0, hydrogenLost: 0 };
  planet.physics.ledger = {
    initial: storedEnergy(planet, []).total, absorbed: 0, radiated: 0, generated: 0, imported: 0, captured: 0,
    wasteHeat: 0, entropy: 0, oxygenMade: 0, methaneMade: 0,
  };
}

/** The player set new conditions: change the physical causes to match, and book the energy. */
export function applyPlayerChange(world: World, region: Region, before: Region): void {
  const p = region.physics;
  if (!p) return;
  if (before.light !== region.light) p.starlight = region.light / LIGHT_USABLE / (1 - p.albedo);
  const fuel = region.chemical / FUEL_ACCESS;
  world.planet.physics!.ledger!.imported +=
    (region.temperature - before.temperature) * p.heatCapacity + region.detritus - before.detritus + fuel - p.fuel;
  p.fuel = fuel;
}

// ---------- Bodies: the energy and matter held by living things ----------

export interface Bodies {
  energy: number;
  matter: Record<Material, number>;
}

/** One organism contains as much of its domain's material as its body size. */
export function bodiesIn(strains: Strain[], regionId: string): Bodies {
  const sum: Bodies = { energy: 0, matter: { carbon: 0, silicon: 0, metal: 0 } };
  for (const s of strains) {
    if (s.regionId !== regionId) continue;
    sum.energy += s.count * bodyEnergy(s.genome);
    sum.matter[DOMAINS[domainOf(s.genome)].material] += s.count * s.genome.traits.bodySize;
  }
  return sum;
}

/**
 * Heat the ground by `energy` (negative cools it) and book the entropy. Life's waste heat arrives
 * here. Energy taken from sunlight shows up as cooling, because physicsStep warms the ground with all
 * the light, including the part that life caught first.
 */
export function addHeat(world: World, region: Region, energy: number): void {
  world.planet.physics!.ledger!.entropy += energy / kelvin(region);
  region.temperature += energy / region.physics!.heatCapacity;
}

/**
 * Run something that changes bodies in place (mutation, merging strains) and settle the difference
 * with the surroundings: matter comes from the free stock, energy from the ground. Tiny amounts, but
 * without this they would appear from nowhere.
 */
export function settlingBodies(world: World, change: () => void): void {
  if (!world.planet.physics) return change();
  const before = world.planet.regions.map((r) => bodiesIn(world.strains, r.id));
  change();
  world.planet.regions.forEach((region, i) => {
    const after = bodiesIn(world.strains, region.id);
    const released = before[i]!.energy - after.energy;
    addHeat(world, region, released);
    world.planet.physics!.ledger!.wasteHeat += released;
    world.planet.physics!.crust!.rust += after.matter.carbon - before[i]!.matter.carbon;
    for (const m of MATERIALS) region.physics!.free[m] += before[i]!.matter[m] - after.matter[m];
  });
}

// ---------- Heat ----------

/** Heat released by radioactive decay over dt, which also ages the source. */
export function decay({ interior, ledger }: NonNullable<Planet["physics"]>, dt: number): number {
  const { radiogenic } = interior;
  if (!radiogenic) return 0;
  const rate = Math.LN2 / radiogenic.halfLife;
  const heat = (radiogenic.power * -Math.expm1(-rate * dt)) / rate;
  radiogenic.power *= Math.exp(-rate * dt);
  ledger!.generated += heat;
  return heat;
}

/** Starlight in, radiation out, heat from below, fuel made and lost, heat between neighbours. */
export function physicsStep(world: World, dt: number): void {
  const { planet } = world;
  const { physics } = planet;
  if (!physics) return;
  const { interior, starTemperature } = physics;
  const ledger = physics.ledger!;
  const escape = emissivity(planet);
  // Short enough that no region can overshoot its balance, however hot.
  const pace = Math.max(
    ...planet.regions.map((r) => {
      const p = r.physics!;
      const loss = 4 * escape * SIGMA * kelvin(r) ** 3 + p.geothermal + physics.conduction * r.neighbours.length;
      return loss / p.heatCapacity;
    }),
  );
  const substeps = Math.max(1, Math.ceil((dt * pace) / 0.2));
  const h = dt / substeps;
  const decayed = decay(physics, dt);
  ledger.entropy += decayed / interior.temperature;
  interior.temperature += decayed / interior.heatCapacity;
  for (let i = 0; i < substeps; i++) {
    const T = new Map(planet.regions.map((r) => [r.id, kelvin(r)]));
    const deep = interior.temperature;
    let fromBelow = 0;
    for (const region of planet.regions) {
      const p = region.physics!;
      const t = T.get(region.id)!;
      const absorbed = p.starlight * (1 - p.albedo) * h;
      const radiated = escape * SIGMA * t ** 4 * h;
      const rising = p.geothermal * (deep - t) * h;
      // No heat engine can turn more than 1 - Tcold/Thot of the heat into work.
      const made = Math.max(0, rising * FUEL_EFFICIENCY * (1 - t / deep));
      const burnt = p.fuel * -Math.expm1(-FUEL_DECAY * h);
      p.fuel += made - burnt;
      fromBelow += rising;
      let heat = absorbed - radiated + rising - made + burnt;
      ledger.absorbed += absorbed;
      ledger.radiated += radiated;
      ledger.entropy +=
        absorbed / t - (RADIATION_ENTROPY * absorbed) / starTemperature +
        ((RADIATION_ENTROPY - 1) * radiated) / t +
        (rising - made + burnt) / t - rising / deep;
      for (const id of region.neighbours) {
        const inflow = physics.conduction * (T.get(id)! - t) * h;
        heat += inflow;
        ledger.entropy += inflow / t;
      }
      region.temperature += heat / p.heatCapacity;
    }
    interior.temperature -= fromBelow / interior.heatCapacity;
  }
  for (const region of planet.regions) updateSupply(region);
}

/**
 * Let a lifeless planet reach its natural temperatures. A designer chooses causes (starlight, air,
 * heat from below) and the climate follows.
 */
export function settleClimate(planet: Planet, cycles = 2000): Planet {
  const settled = structuredClone(planet);
  if (!settled.physics) return settled;
  startPhysics(settled);
  const { temperature } = settled.physics.interior;
  for (let t = 0; t < cycles; t += 4) {
    physicsStep({ planet: settled } as World, 4);
    settled.physics.interior.temperature = temperature; // the planet has not aged yet
  }
  return settled;
}

// ---------- Reading the books ----------

export interface StoredEnergy {
  interior: number;
  ground: number;
  fuel: number;
  dead: number;
  living: number;
  /** Methane that can still burn. */
  air: number;
  total: number;
}

export function storedEnergy(planet: Planet, strains: Strain[]): StoredEnergy {
  const { interior } = planet.physics!;
  const e = { interior: interior.temperature * interior.heatCapacity, ground: 0, fuel: 0, dead: 0, living: 0, air: gasAmount(planet, "methane") * METHANE_ENERGY };
  for (const r of planet.regions) {
    e.ground += kelvin(r) * r.physics!.heatCapacity;
    e.fuel += r.physics!.fuel;
    e.dead += r.detritus;
  }
  for (const s of strains) e.living += s.count * bodyEnergy(s.genome);
  return { ...e, total: e.interior + e.ground + e.fuel + e.dead + e.living + e.air };
}

export interface EnergyReport extends Ledger {
  stored: StoredEnergy;
  /** Energy that appeared from or vanished into nowhere. Rounding error only, or the engine is broken. */
  imbalance: number;
  years: number;
}

/** The planet's complete energy account since the world began. Undefined on planets without physics. */
export function energyReport(world: World): EnergyReport | undefined {
  const ledger = world.planet.physics?.ledger;
  if (!ledger) return undefined;
  const stored = storedEnergy(world.planet, world.strains);
  return {
    ...ledger,
    stored,
    imbalance: stored.total - (ledger.initial + ledger.absorbed + ledger.generated + ledger.imported - ledger.radiated),
    years: (world.time * SECONDS_PER_CYCLE) / 31_557_600,
  };
}

export interface MatterReport {
  free: number;
  remains: number;
  living: number;
  /** Carbon only. */
  air: number;
  rock: number;
}

/** Where each material is on the whole planet. */
export function matter(world: World): Record<Material, MatterReport> {
  const of = (m: Material) => {
    const sum = { free: 0, remains: 0, living: 0, air: 0, rock: 0 };
    for (const r of world.planet.regions) {
      sum.free += r.physics?.free[m] ?? 0;
      sum.remains += r.physics?.remains[m] ?? 0;
      sum.living += bodiesIn(world.strains, r.id).matter[m];
    }
    return sum;
  };
  const carbon = of("carbon");
  if (world.planet.physics) {
    carbon.air = gasAmount(world.planet, "carbonDioxide") + gasAmount(world.planet, "methane");
    carbon.rock = world.planet.physics.crust!.carbon;
  }
  return { carbon, silicon: of("silicon"), metal: of("metal") };
}
