/** A hot volcanic planet, three primitive organisms, and one for the player to introduce. */
import type { Genome, Planet, Region } from "../src/index.ts";

const region = (id: string, name: string, r: Omit<Region, "id" | "name" | "detritus">): Region => ({
  id,
  name,
  detritus: 0,
  ...r,
});

export const volcanicPlanet: Planet = {
  name: "Pyraxis",
  gravity: 1.2,
  atmosphere: {
    pressure: 2.5,
    composition: { carbonDioxide: 0.75, nitrogen: 0.15, sulfurDioxide: 0.08, oxygen: 0.005 },
  },
  regions: [
    region("caves", "Deep Caves", {
      temperature: 48, radiation: 0, water: 0.7, light: 0, chemical: 3000,
      neighbours: ["sea"],
    }),
    region("sea", "Acid Sea", {
      temperature: 66, radiation: 0.1, water: 1, light: 1500, chemical: 6000,
      neighbours: ["caves", "vents", "highlands"],
    }),
    region("vents", "Steam Vents", {
      temperature: 80, radiation: 0.2, water: 0.6, light: 1000, chemical: 7000,
      neighbours: ["sea", "plains"],
    }),
    region("plains", "Basalt Plains", {
      temperature: 95, radiation: 0.4, water: 0.3, light: 4000, chemical: 5000,
      neighbours: ["vents", "lava"],
    }),
    region("lava", "Lava Fields", {
      temperature: 160, radiation: 0.6, water: 0.05, light: 5000, chemical: 9000,
      neighbours: ["plains"],
    }),
    region("highlands", "Polar Highlands", {
      temperature: 30, radiation: 0.5, water: 0.4, light: 4000, chemical: 500,
      neighbours: ["sea"],
    }),
  ],
};

/**
 * Same planet with ten times the energy. Each step up a food chain passes on only part of it, so
 * predators need a productive world.
 */
export const richPlanet: Planet = {
  ...volcanicPlanet,
  name: "Pyraxis (energy-rich era)",
  regions: volcanicPlanet.regions.map((r) => ({ ...r, light: r.light * 10, chemical: r.chemical * 10 })),
};

const base = { gravityMin: 0.8, gravityMax: 1.6, waterNeed: 0.5, lifespan: 18, defence: 0, eatsDetritus: 0, eatsProducers: 0, eatsConsumers: 0 };

/** Efficient cave chemotroph. */
export const ventothrix: Genome = {
  traits: {
    ...base, bodySize: 0.4, temperatureMin: 35, temperatureMax: 65, radiationResistance: 0.1,
    metabolism: 1.1, movementSpeed: 0.4, reproductionRate: 1.2,
  },
  energySource: "chemical", mutationRate: 0.01,
};

/** Broadly tolerant chemotroph that pays for it: a rival of Ventothrix for the same energy. */
export const pyrolith: Genome = {
  traits: {
    ...base, bodySize: 0.8, temperatureMin: 40, temperatureMax: 85, radiationResistance: 0.3,
    metabolism: 1, movementSpeed: 0.3, reproductionRate: 1,
  },
  energySource: "chemical", mutationRate: 0.01,
};

/** Decomposer living on what the other two leave behind. */
export const cinderworm: Genome = {
  traits: {
    ...base, bodySize: 2, temperatureMin: 40, temperatureMax: 75, radiationResistance: 0.1,
    metabolism: 1, movementSpeed: 0.8, reproductionRate: 1,
    eatsDetritus: 1,
  },
  energySource: "consumption", mutationRate: 0.01,
};

/** Grazer: scrapes living microbial mats. */
export const mosscrawler: Genome = {
  traits: {
    ...base, bodySize: 4, temperatureMin: 40, temperatureMax: 78, radiationResistance: 0.1,
    metabolism: 1.1, movementSpeed: 0.6, reproductionRate: 1,
    eatsProducers: 1,
  },
  energySource: "consumption", mutationRate: 0.01,
};

/** Predator: hunts anything mobile that is smaller than itself. */
export const razorback: Genome = {
  traits: {
    ...base, bodySize: 20, temperatureMin: 40, temperatureMax: 78, radiationResistance: 0.1,
    metabolism: 1.2, movementSpeed: 1.2, reproductionRate: 1, lifespan: 25,
    eatsConsumers: 1,
  },
  energySource: "consumption", mutationRate: 0.01,
};

/** Player-designed: uses light, which nothing on Pyraxis exploits yet. */
export const ashmat: Genome = {
  traits: {
    ...base, bodySize: 0.5, temperatureMin: 15, temperatureMax: 50, radiationResistance: 0.45, waterNeed: 0.35,
    metabolism: 1, movementSpeed: 0.3, reproductionRate: 1,
  },
  energySource: "photosynthesis", respiration: { gas: "carbonDioxide", minPressure: 0.5 }, mutationRate: 0.01,
};

/** Player-designed for an ice world. Released here to show that introductions can simply fail. */
export const frostling: Genome = {
  ...ashmat,
  traits: { ...ashmat.traits, temperatureMin: -30, temperatureMax: 5 },
};
