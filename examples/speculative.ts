/**
 * Two worlds of speculative life, defined by physical causes only. Temperatures below are starting
 * guesses: settleClimate replaces them with what starlight, air and inner heat really produce.
 */
import { settleClimate, type Domain, type Genome, type Planet, type Region, type RegionPhysics } from "../src/index.ts";

const region = (
  id: string, name: string, neighbours: string[],
  r: Pick<Region, "temperature" | "radiation" | "water">,
  p: Pick<RegionPhysics, "starlight" | "albedo" | "geothermal" | "free">,
): Region => ({
  id, name, neighbours, ...r, light: 0, chemical: 0, detritus: 0,
  physics: { ...p, heatCapacity: 20000, fuel: 0, remains: { carbon: 0, silicon: 0, metal: 0 } },
});

const life = (domain: Domain, common: Partial<Genome["traits"]>) =>
  (energySource: Genome["energySource"], traits: Partial<Genome["traits"]>): Genome => ({
    domain, energySource, mutationRate: 0.01,
    traits: {
      bodySize: 1, temperatureMin: 0, temperatureMax: 0, gravityMin: 0.8, gravityMax: 1.8, radiationResistance: 0.2,
      waterNeed: 0.02, metabolism: 1, movementSpeed: 0.4, reproductionRate: 1, lifespan: 18, defence: 0,
      eatsDetritus: 0, eatsProducers: 0, eatsConsumers: 0, ...common, ...traits,
    },
  });

// ---------- Ferron-7: silicon life on hot rock ----------

const rock = (silicon: number) => ({ carbon: 2000, silicon, metal: 40000 });

export const ferron7: Planet = settleClimate({
  name: "Ferron-7",
  gravity: 1.3,
  atmosphere: { pressure: 4, composition: { carbonDioxide: 0.5, sulfurDioxide: 0.3, nitrogen: 0.15 } },
  physics: { starTemperature: 5200, interior: { temperature: 1900, heatCapacity: 1e9 }, conduction: 40 },
  regions: [
    region("flats", "Glass Flats", ["veins"], { temperature: 250, radiation: 0.3, water: 0 },
      { starlight: 160000, albedo: 0.25, geothermal: 15, free: rock(150000) }),
    region("veins", "Mineral Veins", ["flats", "galleries"], { temperature: 300, radiation: 0, water: 0 },
      { starlight: 0, albedo: 0, geothermal: 110, free: rock(200000) }),
    region("galleries", "Magma Galleries", ["veins"], { temperature: 400, radiation: 0.05, water: 0 },
      { starlight: 0, albedo: 0, geothermal: 170, free: rock(120000) }),
  ],
});

const silicon = life("silicon", { temperatureMin: 270, temperatureMax: 380 });
export const ferronLife = {
  /** Energy collector: grows crystal from fuel made by the heat below. */
  Geolith: silicon("chemical", { bodySize: 0.5, metabolism: 1.1 }),
  /** Mineral builder on the surface, living on light. */
  Prismcrust: silicon("photosynthesis", { bodySize: 0.8, temperatureMin: 220, temperatureMax: 330, radiationResistance: 0.3 }),
  /** Recycler: breaks remains down and so sets silicon free again. */
  Slagworm: silicon("consumption", { bodySize: 2, movementSpeed: 0.8, eatsDetritus: 1 }),
  Shardback: silicon("consumption", { bodySize: 4, movementSpeed: 0.6, metabolism: 1.1, eatsProducers: 1 }),
  Quartzjaw: silicon("consumption", { bodySize: 20, movementSpeed: 1.2, metabolism: 1.2, lifespan: 25, eatsConsumers: 1 }),
};

// ---------- Cindral: self-copying machines on a cold metal world ----------

const ore = (metal: number) => ({ carbon: 500, silicon: 60000, metal });

export const cindral: Planet = settleClimate({
  name: "Cindral",
  gravity: 1,
  atmosphere: { pressure: 0.02, composition: { nitrogen: 0.9 } },
  physics: { starTemperature: 6500, interior: { temperature: 900, heatCapacity: 1e9 }, conduction: 60 },
  regions: [
    region("plateau", "Bright Plateau", ["scrapfields"], { temperature: 120, radiation: 0.4, water: 0.02 },
      { starlight: 200000, albedo: 0.2, geothermal: 1, free: ore(120000) }),
    region("scrapfields", "Scrapfields", ["plateau", "shadow"], { temperature: 0, radiation: 0.3, water: 0.02 },
      { starlight: 200000, albedo: 0.2, geothermal: 1, free: ore(250000) }),
    region("shadow", "Shadow Basin", ["scrapfields"], { temperature: -100, radiation: 0.05, water: 0.02 },
      { starlight: 15000, albedo: 0.2, geothermal: 10, free: ore(80000) }),
  ],
});

const machine = life("machine", { gravityMin: 0.6, gravityMax: 1.4, temperatureMin: 50, temperatureMax: 140, radiationResistance: 0.4, lifespan: 20 });
export const cindralLife = {
  Heliostat: machine("photosynthesis", { bodySize: 0.8, movementSpeed: 0.3, metabolism: 1.1 }),
  /** Takes wrecks apart; without it metal stays locked up for longer. */
  Breaker: machine("consumption", { bodySize: 2, movementSpeed: 0.8, eatsDetritus: 1 }),
  Stripper: machine("consumption", { bodySize: 4, movementSpeed: 0.7, metabolism: 1.1, eatsProducers: 1 }),
  Reaver: machine("consumption", { bodySize: 20, movementSpeed: 1.3, metabolism: 1.2, eatsConsumers: 1 }),
};
