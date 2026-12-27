/**
 * Planet Generator: a planet from a seed. Only physical causes are drawn at random (star, distance, air,
 * inner heat, water, minerals). Whether that gives an ice world, an ocean or molten rock is a result.
 */
import { getRegion } from "./environment.ts";
import { advance, createWorld } from "./index.ts";
import { bestOrigin, emerge, generateOrganism } from "./origin.ts";
import { kelvin, SECONDS_PER_CYCLE, settleClimate } from "./physics.ts";
import { random, type RandomState } from "./rng.ts";
import { layGround } from "./ground.ts";
import type { Config, GroundKind, Planet, Region, World } from "./types.ts";

export interface GeneratorOptions {
  /**
   * Make sure life exists somewhere (default). If no place on the planet is promising, its hot spring
   * gets as much inner heat as a habitat needs. Switch off to leave everything to chance.
   */
  guaranteeLife?: boolean;
  /** Set by the star system the planet belongs to; otherwise drawn from the seed. */
  starTemperature?: number;
  starlight?: number;
  /** Causes chosen by a designer instead of drawn from the seed. The climate still follows from them. */
  causes?: Partial<{ name: string; gravity: number; pressure: number; water: number; heat: number; ground: GroundKind }>;
}

/** Suitability (see originSuitability) below which a planet counts as hopeless. */
const PROMISING = 0.15;
/** °C aimed for when a refuge has to be made. */
const REFUGE_TEMPERATURE = 45;

const SYLLABLES = ["ka", "ve", "thor", "li", "mu", "nex", "ra", "sil", "o", "dra", "phe", "ty", "zan", "ul", "be", "cor", "i", "gan", "us", "ael"];

/** Water follows from temperature: ice is mostly out of reach, and above its boiling point it is steam. */
function placeWater(planet: Planet, inventory: number): void {
  const { pressure } = planet.atmosphere;
  for (const r of planet.regions) {
    const buried = r.physics!.starlight === 0;
    // Below ground, water is under pressure and rarely runs out completely.
    const amount = buried ? 0.3 + 0.7 * inventory : inventory;
    const boiling = 100 + 28 * Math.log(Math.max(pressure, 0.001) + (buried ? 20 : 0));
    r.water = r.temperature < -5 ? amount * 0.15 : r.temperature < boiling ? amount : 0;
  }
}

function nameRegions(planet: Planet, inventory: number): void {
  const surface = { equator: "Equatorial", middle: "Temperate", poles: "Polar" };
  for (const r of planet.regions) {
    const { temperature: t, water } = r;
    if (r.id in surface) {
      const ground = t < -5 ? "Ice" : t > 600 ? "Magma Sea" : water === 0 ? "Desert" : inventory > 0.6 ? "Ocean" : inventory > 0.25 ? "Coasts" : "Drylands";
      r.name = `${surface[r.id as keyof typeof surface]} ${ground}`;
    } else if (r.id === "deep") r.name = water > 0.3 ? "Buried Sea" : t < -5 ? "Permafrost" : "Deep Rock";
    else r.name = water > 0.3 ? "Hot Springs" : t > 200 ? "Magma Halls" : "Warm Caverns";
  }
}

export function generatePlanet(seed: number, options: GeneratorOptions = {}): Planet {
  const { guaranteeLife = true } = options;
  const rng: RandomState = { rngState: seed | 0 };
  const between = (lo: number, hi: number) => lo + random(rng) * (hi - lo);
  /** Evenly spread over orders of magnitude. */
  const spread = (lo: number, hi: number) => lo * (hi / lo) ** random(rng);

  const { causes = {} } = options;
  const drawnName = Array.from({ length: 2 + Math.floor(random(rng) * 2) }, () => SYLLABLES[Math.floor(random(rng) * SYLLABLES.length)]).join("");
  const name = causes.name ?? drawnName;
  const drawnGravity = spread(0.3, 2.5);
  const gravity = causes.gravity ?? drawnGravity;
  // Always draw both, so that a seed gives the same rock around any star.
  const [ownTemperature, ownLight] = [between(3000, 9000), spread(8000, 500000)];
  const { starTemperature = ownTemperature, starlight = ownLight } = options;
  const albedo = between(0.1, 0.5);
  // Heavy planets hold on to more air.
  const drawnPressure = spread(0.01, 6) * gravity;
  const pressure = causes.pressure ?? drawnPressure;
  const carbonDioxide = between(0, 0.95);
  const rest = 1 - carbonDioxide;
  const methane = rest * between(0, 0.05);
  const sulfurDioxide = rest * between(0, 0.2);
  const drawnWater = random(rng);
  const inventory = causes.water ?? drawnWater;
  const drawnHeat = spread(0.3, 6);
  const heat = causes.heat ?? drawnHeat;
  const minerals = { carbon: spread(5000, 200000), silicon: spread(20000, 400000), metal: spread(5000, 200000) };
  // Thin air lets radiation through, and hot stars send more of it.
  const exposure = Math.min(0.9, (Math.min(1, starTemperature / 9000) ** 2 * 0.9) / (1 + 4 * pressure));

  const region = (id: string, neighbours: string[], light: number, geothermal: number): Region => ({
    id, name: id, neighbours, temperature: 0, radiation: light > 0 ? exposure * Math.min(1, light) : 0,
    water: 0, light: 0, chemical: 0, detritus: 0,
    physics: {
      starlight: starlight * light, albedo: light > 0 ? albedo : 0, geothermal, heatCapacity: 20000, fuel: 0,
      free: { ...minerals }, remains: { carbon: 0, silicon: 0, metal: 0 },
    },
  });
  const draft: Planet = {
    name: name[0]!.toUpperCase() + name.slice(1),
    gravity,
    atmosphere: { pressure, composition: { carbonDioxide, methane, sulfurDioxide, nitrogen: rest - methane - sulfurDioxide } },
    physics: {
      starTemperature,
      interior: { temperature: between(700, 2200), heatCapacity: 1e9 },
      conduction: 20,
      crust: { carbon: spread(1e5, 1e7), iron: spread(1e4, 3e6), rust: 0, hydrogenLost: 0 },
    },
    regions: [
      region("equator", ["middle"], 1.25, heat),
      region("middle", ["equator", "poles", "deep"], 0.9, heat),
      region("poles", ["middle"], 0.35, heat),
      region("deep", ["middle", "springs"], 0, heat * between(3, 15)),
      region("springs", ["deep"], 0, heat * between(15, 100)),
    ],
  };

  if (causes.ground) layGround(draft, causes.ground);

  const finish = () => {
    const planet = settleClimate(draft, 800);
    placeWater(planet, inventory);
    nameRegions(planet, inventory);
    return planet;
  };
  // Radioactive heat keeps the interior hot for billions of years; it starts out in balance with the losses.
  const halfLife = (spread(5e8, 5e9) * 31_557_600) / SECONDS_PER_CYCLE;
  const fuelled = (planet: Planet) => {
    const { interior } = planet.physics!;
    const power = planet.regions.reduce((sum, r) => sum + r.physics!.geothermal * (interior.temperature - kelvin(r)), 0);
    interior.radiogenic = { power: Math.max(0, power), halfLife };
    return planet;
  };
  let planet = finish();
  const hopeless = () => planet.regions.every((r) => bestOrigin(r).suitability < PROMISING);
  if (!guaranteeLife || !hopeless()) return fuelled(planet);

  // A physical cause, not an exception: search for the inner heat that makes the springs habitable.
  const springs = draft.regions.find((r) => r.id === "springs")!.physics!;
  let [low, high] = [0, 500];
  for (let i = 0; i < 16; i++) {
    springs.geothermal = (low + high) / 2;
    planet = finish();
    if (getRegion(planet, "springs").temperature < REFUGE_TEMPERATURE) low = springs.geothermal;
    else high = springs.geothermal;
  }
  return fuelled(planet);
}

/** Cycles that founders must survive in a trial before they count as life. */
const TRIAL = 200;
const ATTEMPTS = 40;

/**
 * Generate a planet and start its life. Founders are tried out in a copy of the world first, and only
 * founders that take hold are kept, so "every planet has life" is checked rather than assumed. More life
 * can arise later, and all of it can still die out.
 */
export function createLivingWorld(seed: number, options: GeneratorOptions = {}, config: Partial<Config> = {}): World {
  const world = createWorld(generatePlanet(seed, options), seed, { originRate: 0.002, ...config });
  if (options.guaranteeLife === false) return world;
  const places = world.planet.regions
    .map((region) => ({ id: region.id, ...bestOrigin(region) }))
    .filter((p) => p.suitability > 0);
  const total = places.reduce((sum, p) => sum + p.suitability, 0);
  for (let i = 0; i < ATTEMPTS && places.length > 0; i++) {
    // Better places are likelier, but not certain, to be where life began.
    let pick = random(world) * total;
    const { id, domain } = places.find((p) => (pick -= p.suitability) < 0) ?? places[0]!;
    const start = structuredClone(world);
    const region = getRegion(start.planet, id);
    // Draw from the original world too, so that each attempt differs.
    const genome = generateOrganism(world.planet, region, world, domain);
    start.rngState = world.rngState;
    const species = emerge(start, region, genome);
    if (!species) continue;
    const trial = structuredClone(start);
    trial.config.originRate = 0;
    advance(trial, TRIAL, 4);
    if (trial.strains.reduce((n, s) => n + s.count, 0) >= 100) return start;
  }
  throw new Error(`Seed ${seed}: no founders survived on ${world.planet.name}`);
}
