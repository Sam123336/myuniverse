/** Environment Engine: planet validation, lookup, and environmental change. */
import { applyPlayerChange } from "./physics.ts";
import type { Gas, Planet, Region, World } from "./types.ts";

const inUnit = (x: number) => x >= 0 && x <= 1;

export function validatePlanet(planet: Planet): void {
  const fail = (why: string): never => {
    throw new RangeError(`Planet "${planet.name}": ${why}`);
  };
  const { pressure, composition } = planet.atmosphere;
  if (!(planet.gravity > 0)) fail("gravity must be positive");
  if (!(pressure >= 0)) fail("pressure must not be negative");
  const fractions = Object.values(composition);
  if (!fractions.every(inUnit) || fractions.reduce((a, b) => a + b, 0) > 1 + 1e-9)
    fail("atmosphere fractions must be 0..1 and sum to at most 1");
  if (planet.physics) {
    const { starTemperature, interior, conduction } = planet.physics;
    if (!(starTemperature > 0 && interior.temperature > 0 && interior.heatCapacity > 0 && conduction >= 0))
      fail("physics needs positive temperatures and heat capacity");
    const { radiogenic } = interior;
    if (radiogenic && !(radiogenic.power >= 0 && radiogenic.halfLife > 0)) fail("radiogenic needs power and a half-life");
  }
  const ids = new Set(planet.regions.map((r) => r.id));
  if (ids.size === 0) fail("needs at least one region");
  if (ids.size !== planet.regions.length) fail("region ids must be unique");
  for (const r of planet.regions) {
    if (!Number.isFinite(r.temperature) || r.temperature < -273.15) fail(`${r.id}: impossible temperature`);
    if (!inUnit(r.radiation) || !inUnit(r.water)) fail(`${r.id}: radiation and water must be 0..1`);
    if (![r.light, r.chemical, r.detritus].every((x) => x >= 0 && Number.isFinite(x)))
      fail(`${r.id}: energy must be finite and not negative`);
    if (!planet.physics) {
      if (r.physics) fail(`${r.id}: region physics needs planet.physics`);
    } else if (!r.physics) fail(`${r.id}: needs physics, like the planet`);
    else {
      const { albedo, heatCapacity, free, remains, ...rest } = r.physics;
      if (!(albedo >= 0 && albedo < 1)) fail(`${r.id}: albedo must be at least 0 and below 1`);
      if (!(heatCapacity > 0)) fail(`${r.id}: heatCapacity must be positive`);
      if (![...Object.values(rest), ...Object.values(free), ...Object.values(remains)].every(Number.isFinite))
        fail(`${r.id}: physics values must be finite`);
      if (!(rest.starlight >= 0 && rest.geothermal >= 0 && rest.fuel >= 0))
        fail(`${r.id}: starlight, geothermal and fuel must not be negative`);
      // Heat leaving one region must arrive in the other.
      for (const n of r.neighbours)
        if (!planet.regions.find((o) => o.id === n)?.neighbours.includes(r.id)) fail(`${r.id}: "${n}" must link back`);
    }
    for (const n of r.neighbours) if (!ids.has(n) || n === r.id) fail(`${r.id}: bad neighbour "${n}"`);
  }
}

export function getRegion(planet: Planet, id: string): Region {
  const region = planet.regions.find((r) => r.id === id);
  if (!region) throw new Error(`Unknown region "${id}"`);
  return region;
}

export function partialPressure(planet: Planet, gas: Gas): number {
  return planet.atmosphere.pressure * (planet.atmosphere.composition[gas] ?? 0);
}

/**
 * Change a region's conditions (eruption, terraforming, ...) and record it. With physics this moves
 * real energy: heat put in here will radiate away again, and light means more or less starlight.
 */
export function changeRegion(
  world: World,
  regionId: string,
  patch: Partial<Omit<Region, "id" | "name" | "neighbours" | "physics">>,
  message: string,
): void {
  const region = getRegion(world.planet, regionId);
  const before = { ...region };
  Object.assign(region, patch);
  try {
    validatePlanet(world.planet);
  } catch (e) {
    Object.assign(region, before);
    throw e;
  }
  applyPlayerChange(world, region, before);
  world.events.push({ time: world.time, type: "environment", regionId, message });
}
