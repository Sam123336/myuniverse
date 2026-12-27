/** Runs the engine in its own thread, so that skipping a million years never holds up a frame. */
import { advanceSystem, generateSystem, skipYears, type Orbit, type Star, type StarSystem, type World } from "../src/index.ts";
import { appearance, type Appearance } from "./appearance.ts";

export type Order = { type: "start"; seed: number } | { type: "advance"; cycles: number } | { type: "skip"; years: number };
export interface PlanetView {
  name: string;
  orbit: Orbit;
  gravity: number;
  pressure: number;
  gases: [string, number][];
  regions: { name: string; temperature: number; alive: number }[];
  species: number;
  look: Appearance;
}
export interface SystemView {
  time: number;
  star: Star;
  planets: PlanetView[];
}

let system: StarSystem;
/** Share of the globe under water is fixed when a planet forms; remember it before climates change. */
let seas: number[] = [];

function planetView(world: World, orbit: Orbit, i: number): PlanetView {
  const { planet, strains } = world;
  const look = appearance(world, system.star, seas[i]);
  seas[i] = look.sea;
  return {
    name: planet.name, orbit, gravity: planet.gravity, pressure: planet.atmosphere.pressure,
    gases: Object.entries(planet.atmosphere.composition).sort((a, b) => b[1] - a[1]),
    regions: planet.regions.map((r) => ({
      name: r.name, temperature: r.temperature,
      alive: strains.reduce((n, s) => n + (s.regionId === r.id ? s.count : 0), 0),
    })),
    species: new Set(strains.map((s) => s.speciesId)).size,
    look,
  };
}

export function obey(order: Order): SystemView {
  if (order.type === "start") {
    system = generateSystem(order.seed);
    seas = [];
    // A short while, so that the founders have spread.
    advanceSystem(system, 200, 4);
  } else if (order.type === "advance") advanceSystem(system, order.cycles, 4);
  else skipYears(system, order.years);
  return { time: system.time, star: system.star, planets: system.bodies.map((b, i) => planetView(b.world, b.orbit, i)) };
}

// Only in a worker: tests and the page import this file for its types and `obey`.
if (typeof self !== "undefined" && typeof document === "undefined" && "postMessage" in self)
  self.onmessage = ({ data }: MessageEvent<Order>) => {
    try {
      self.postMessage({ view: obey(data) });
    } catch (error) {
      self.postMessage({ error: String(error instanceof Error ? error.message : error) });
    }
  };
