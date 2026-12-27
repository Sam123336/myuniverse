/**
 * Visual data adapter: what the simulation knows about a world, turned into what light needs to know.
 * This is the only file that reads simulated worlds for the renderer. Nothing here is random.
 */
import { boilingPoint, LIQUIDS, type Gas, type GroundKind, type Liquid, type Star, type World } from "../src/index.ts";

export type Colour = [number, number, number];
type Zones = [number, number, number];

/** Plain numbers and lists of numbers, so that two appearances can be blended. */
export interface Appearance {
  /** km. The engine stores gravity only; rocky planets of Earth's make have R ~ g^0.59. */
  radius: number;
  /** Highest mountains in km: weak gravity can hold up taller ones. */
  relief: number;
  /** Equator, middle latitudes, poles. */
  temperature: Zones;
  /** 0..1, how much of the surface light-harvesting life covers. */
  life: Zones;
  lifeColour: Colour;
  /** 0..1, share of the globe below sea level, liquid or frozen. */
  sea: number;
  /** °C at which the sea freezes, and boils away. */
  freezing: number;
  boiling: number;
  /** Colour of the sea where it is shallow and deep, its own glow, and how much of red, green, blue it swallows per metre. */
  shallow: Colour;
  abyss: Colour;
  seaGlow: Colour;
  murk: Colour;
  /** Colour of the sea once frozen. */
  ice: Colour;
  craters: number;
  lowland: Colour;
  highland: Colour;
  /** 0..1, how much the bare ground glitters, and light of its own. */
  glitter: number;
  aura: Colour;
  /** 0..1 glowing fissures. */
  lava: number;
  cloudCover: number;
  /** km */
  cloudHeight: number;
  /** Scattering per km at the ground: by gas, by haze; and absorption. */
  rayleigh: Colour;
  haze: number;
  hazeColour: Colour;
  absorption: Colour;
  /** km in which the air thins by a factor e. */
  scaleHeight: number;
}

const SURFACE = ["equator", "middle", "poles"];
const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const mix = (a: Colour, b: Colour, t: number): Colour => [0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * t) as Colour;

/** Colour of a glowing body, brightest channel 1. Fit by Tanner Helland, converted to linear light. */
export function blackbody(kelvin: number): Colour {
  const t = clamp(kelvin, 1000, 40000) / 100;
  const rgb = [
    t <= 66 ? 255 : 329.7 * (t - 60) ** -0.1332,
    t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * (t - 60) ** -0.0755,
    t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04,
  ].map((c) => (clamp(c, 0, 255) / 255) ** 2.2);
  const top = Math.max(...rgb);
  return rgb.map((c) => c / top) as Colour;
}

/** km, from the star's own light and temperature (Stefan-Boltzmann). */
export const starRadius = ({ luminosity, temperature }: Star) => (695_700 * Math.sqrt(luminosity)) / (temperature / 5772) ** 2;

export const planetRadius = (gravity: number) => 6371 * gravity ** 0.59;

/** How strongly each gas scatters light compared with air, and its molar mass in g. */
const GASES: Record<Gas, [scattering: number, mass: number]> = {
  nitrogen: [1, 28], oxygen: [0.95, 32], carbonDioxide: [2.5, 44], sulfurDioxide: [4, 64], methane: [2, 16], hydrogen: [0.21, 2],
};

const SEAS: Record<Liquid, Pick<Appearance, "shallow" | "abyss" | "seaGlow" | "murk" | "ice">> = {
  water: { shallow: [0.03, 0.105, 0.105], abyss: [0.003, 0.014, 0.034], seaGlow: [0, 0, 0], murk: [0.045, 0.013, 0.01], ice: [0.8, 0.86, 0.92] },
  ammonia: { shallow: [0.05, 0.13, 0.15], abyss: [0.012, 0.03, 0.07], seaGlow: [0, 0, 0], murk: [0.03, 0.016, 0.011], ice: [0.86, 0.84, 0.94] },
  methane: { shallow: [0.13, 0.075, 0.03], abyss: [0.03, 0.014, 0.005], seaGlow: [0, 0, 0], murk: [0.016, 0.026, 0.055], ice: [0.72, 0.6, 0.46] },
  acid: { shallow: [0.17, 0.17, 0.03], abyss: [0.05, 0.055, 0.008], seaGlow: [0, 0, 0], murk: [0.02, 0.018, 0.07], ice: [0.86, 0.85, 0.62] },
  sulphur: { shallow: [0.36, 0.1, 0.012], abyss: [0.16, 0.03, 0.004], seaGlow: [0.004, 0.0008, 0], murk: [0.014, 0.034, 0.1], ice: [0.82, 0.7, 0.12] },
  rock: { shallow: [0.1, 0.04, 0.03], abyss: [0.06, 0.025, 0.02], seaGlow: [1.1, 0.2, 0.02], murk: [0.04, 0.08, 0.14], ice: [0.06, 0.055, 0.055] },
};

const CRUSTS: Partial<Record<GroundKind, { colour: Colour; glitter: number; aura?: Colour }>> = {
  graphite: { colour: [0.15, 0.155, 0.175], glitter: 0.25 },
  diamond: { colour: [0.5, 0.68, 0.8], glitter: 1 },
  phosphorus: { colour: [0.66, 0.62, 0.24], glitter: 0.1, aura: [0.12, 0.55, 0.2] },
  iron: { colour: [0.36, 0.31, 0.29], glitter: 0.35 },
  silica: { colour: [0.8, 0.66, 0.42], glitter: 0.7 },
  salt: { colour: [0.86, 0.76, 0.78], glitter: 0.45 },
};

export function appearance(world: World, star: Star, sea?: number): Appearance {
  const { planet, strains } = world;
  const { gravity, atmosphere: { pressure, composition } } = planet;
  const zones = SURFACE.map((id) => planet.regions.find((r) => r.id === id)!);
  const temperature = zones.map((r) => r.temperature) as Zones;
  const mean = (temperature[0] + temperature[1] + temperature[2]) / 3 + 273.15;

  // The generator keeps 15% of the water in reach where it is frozen; undo that to get the whole stock.
  const water = sea ?? Math.max(...zones.map((r) => (r.temperature < -5 ? r.water / 0.15 : r.water)));
  const liquid = planet.sea?.liquid ?? "water";

  const life = zones.map((r) => {
    const bodies = strains
      .filter((s) => s.regionId === r.id && s.genome.energySource === "photosynthesis")
      .reduce((sum, s) => sum + s.count * s.genome.traits.bodySize, 0);
    return clamp(Math.log10(1 + bodies) / 6);
  }) as Zones;
  // Pigments that suit the star: green by a white star, towards purple-black by a red one.
  const lifeColour = mix([0.1, 0.035, 0.06], [0.05, 0.12, 0.025], clamp((star.temperature - 3500) / 2500));

  // Rock: made of what the ground holds, reddened by rust, yellowed by sulphur, as bright as its albedo.
  const ground = zones[1]!.physics!;
  const has = (m: "carbon" | "silicon" | "metal") => ground.free[m] + ground.remains[m];
  const total = has("carbon") + has("silicon") + has("metal") || 1;
  let rock: Colour = [0, 1, 2].map((i) =>
    ([0.16, 0.15, 0.15][i]! * has("carbon") + [0.62, 0.53, 0.42][i]! * has("silicon") + [0.38, 0.23, 0.15][i]! * has("metal")) / total) as Colour;
  const crust = planet.physics!.crust!;
  rock = mix(rock, [0.52, 0.19, 0.07], 0.75 * clamp(crust.rust / (crust.rust + crust.iron + 1)));
  rock = mix(rock, [0.72, 0.6, 0.2], clamp((composition.sulfurDioxide ?? 0) * 1.5, 0, 0.4));
  const made = CRUSTS[planet.ground ?? "rock"];
  if (made) rock = mix(rock, made.colour, 0.88);
  const brightness = (ground.albedo * 1.15) / ((rock[0] + rock[1] + rock[2]) / 3);
  rock = rock.map((c) => clamp(c * brightness, 0.02, 0.9)) as Colour;

  if (/^#[0-9a-f]{6}$/i.test(planet.colour ?? "")) {
    const n = parseInt(planet.colour!.slice(1), 16);
    rock = mix(rock, [n >> 16, (n >> 8) & 255, n & 255].map((c) => (c / 255) ** 2.2) as Colour, 0.85);
  }

  const gases = Object.entries(composition) as [Gas, number][];
  const share = gases.reduce((sum, [, x]) => sum + x, 0) || 1;
  const scattering = gases.reduce((sum, [g, x]) => sum + x * GASES[g][0], 0) / share;
  const mass = gases.reduce((sum, [g, x]) => sum + x * GASES[g][1], 0) / share;
  const density = (pressure * 288) / mean;
  // Warm wet air carries vapour, which makes clouds and haze. Dry windy worlds carry dust.
  const humidity = zones.reduce((sum, r) => sum + r.water * clamp((r.temperature + 30) / 60), 0) / 3;
  const methane = (composition.methane ?? 0) * pressure;
  const dust = (1 - clamp(humidity * 2)) * clamp(pressure * 4);
  // Watts per m2 leaving the ground: far more than on Earth in the engine's scaled-up geology.
  const heatFlow = (ground.geothermal * (planet.physics!.interior.temperature - zones[1]!.temperature - 273)) / 100;

  return {
    radius: planetRadius(gravity),
    relief: clamp(10 / gravity, 3, 24),
    temperature, life, lifeColour,
    sea: water, freezing: LIQUIDS[liquid].freezes, boiling: boilingPoint(liquid, pressure), ...SEAS[liquid],
    craters: clamp(1 - pressure / 0.25) * (1 - 0.7 * clamp(water)),
    lowland: rock.map((c) => c * 0.7) as Colour,
    highland: mix(rock, [0.5, 0.48, 0.46], 0.25).map((c) => clamp(c * 1.15)) as Colour,
    glitter: made?.glitter ?? 0, aura: made?.aura ?? [0, 0, 0],
    lava: clamp((heatFlow - 25) / 100) + clamp((temperature[0] - 550) / 100),
    cloudCover: clamp(0.72 * Math.sqrt(humidity) * clamp(Math.sqrt(pressure) * 1.6), 0, 0.8),
    cloudHeight: clamp((8.5 * mean) / 288 / gravity * 0.55, 2.5, 14),
    rayleigh: [0.0058, 0.0135, 0.0331].map((b) => b * density * scattering) as Colour,
    haze: 0.004 * density * clamp(humidity) + 0.012 * dust * Math.min(1, density) + methane * 0.12,
    hazeColour: mix(mix([1, 1, 1], [1, 0.72, 0.46], dust), [1, 0.62, 0.25], clamp(methane * 12)),
    absorption: [0, methane * 0.05, methane * 0.2 + (composition.sulfurDioxide ?? 0) * pressure * 0.05],
    scaleHeight: clamp(((8.5 * mean) / 288 / gravity) * (29 / mass), 2, 40),
  };
}

/** From one look to another, for climates that change while someone is watching. */
export function blend(a: Appearance, b: Appearance, t: number): Appearance {
  const out: Record<string, number | number[]> = {};
  for (const key of Object.keys(b) as (keyof Appearance)[]) {
    const [from, to] = [a[key], b[key]];
    out[key] = typeof to === "number" ? (from as number) + (to - (from as number)) * t
      : to.map((x, i) => (from as number[])[i]! + (x - (from as number[])[i]!) * t);
  }
  return out as unknown as Appearance;
}
