/** The planets a player can choose from: habitats, native life, and who arrives when. Data only. */
import type { Genome, Planet, Region } from "../src/index.ts";
import {
  ashmat, cinderworm, frostling, mosscrawler, pyrolith, razorback, richPlanet, ventothrix,
} from "./volcanic.ts";

export interface PlayableWorld {
  planet: Planet;
  /** Organisms on offer. Those not among the founders are there for the player to try. */
  organisms: Record<string, Genome>;
  /** Releases that build a full food web, in time order. `at` is the cycle; eaters come after their food. */
  founders: { at: number; name: string; regionId: string; count: number }[];
}

const region = (
  id: string, name: string,
  temperature: number, radiation: number, water: number, light: number, chemical: number,
  neighbours: string[],
): Region => ({ id, name, temperature, radiation, water, light, chemical, detritus: 0, neighbours });

const base = {
  radiationResistance: 0.1, waterNeed: 0.5, metabolism: 1, movementSpeed: 0.4, reproductionRate: 1, lifespan: 18,
  defence: 0, eatsDetritus: 0, eatsProducers: 0, eatsConsumers: 0,
};
const eater = (traits: Omit<Genome["traits"], keyof typeof base> & Partial<typeof base>): Genome => ({
  traits: { ...base, ...traits }, energySource: "consumption", mutationRate: 0.01,
});

// ---------- Nivara: ice ----------

const cold = { gravityMin: 0.6, gravityMax: 1.2 };

/** Life in two halves: light-eaters on the ice, and vent life in the sea beneath it. */
const nivara: PlayableWorld = {
  planet: {
    name: "Nivara",
    gravity: 0.9,
    atmosphere: { pressure: 1, composition: { carbonDioxide: 0.6, nitrogen: 0.35, methane: 0.03 } },
    regions: [
      region("ridges", "Ice Ridges", -52, 0.6, 0.15, 30000, 0, ["snow"]),
      region("snow", "Snow Plains", -26, 0.35, 0.35, 45000, 500, ["ridges", "crevasses", "lakes"]),
      region("crevasses", "Blue Crevasses", -12, 0.1, 0.5, 20000, 4000, ["snow", "undersea"]),
      region("lakes", "Meltwater Lakes", 5, 0.2, 0.9, 45000, 8000, ["snow", "undersea"]),
      region("undersea", "Under-Ice Sea", -1, 0, 1, 5000, 30000, ["crevasses", "lakes", "warmvents"]),
      region("warmvents", "Warm Vents", 24, 0, 1, 0, 70000, ["undersea"]),
    ],
  },
  organisms: {
    Glimmerfrost: {
      traits: { ...base, ...cold, bodySize: 0.5, temperatureMin: -30, temperatureMax: 6, radiationResistance: 0.3, waterNeed: 0.4 },
      energySource: "photosynthesis", respiration: { gas: "carbonDioxide", minPressure: 0.3 }, mutationRate: 0.01,
    },
    Brinewort: {
      traits: { ...base, ...cold, bodySize: 0.4, temperatureMin: 2, temperatureMax: 32, metabolism: 1.1 },
      energySource: "chemical", mutationRate: 0.01,
    },
    Siltgnaw: eater({ ...cold, bodySize: 2, temperatureMin: -8, temperatureMax: 28, movementSpeed: 0.8, eatsDetritus: 1 }),
    Rimegrazer: eater({ ...cold, bodySize: 4, temperatureMin: -12, temperatureMax: 28, movementSpeed: 0.6, metabolism: 1.1, eatsProducers: 1 }),
    Palefang: eater({ ...cold, bodySize: 20, temperatureMin: -12, temperatureMax: 28, movementSpeed: 1.2, metabolism: 1.2, lifespan: 25, eatsConsumers: 1 }),
    Frostling: frostling,
  },
  founders: [
    { at: 0, name: "Glimmerfrost", regionId: "snow", count: 2000 },
    { at: 0, name: "Brinewort", regionId: "warmvents", count: 2000 },
    { at: 0, name: "Siltgnaw", regionId: "warmvents", count: 500 },
    { at: 200, name: "Rimegrazer", regionId: "warmvents", count: 300 },
    { at: 450, name: "Palefang", regionId: "warmvents", count: 100 },
  ],
};

// ---------- Pelora: ocean ----------

const heavy = { gravityMin: 1, gravityMax: 1.8 };

/** Bright shallows and hot smokers, with a cold, nearly foodless deep between them. */
const pelora: PlayableWorld = {
  planet: {
    name: "Pelora",
    gravity: 1.4,
    atmosphere: { pressure: 3, composition: { nitrogen: 0.7, carbonDioxide: 0.2, oxygen: 0.05 } },
    regions: [
      region("isles", "Storm Isles", 34, 0.5, 0.45, 50000, 1000, ["shallows"]),
      region("shallows", "Sunlit Shallows", 27, 0.2, 1, 80000, 2000, ["isles", "open"]),
      region("open", "Open Ocean", 18, 0.25, 1, 50000, 0, ["shallows", "twilight"]),
      region("twilight", "Twilight Slope", 9, 0, 1, 7000, 3000, ["open", "abyss"]),
      region("abyss", "Abyssal Plain", 3, 0, 1, 0, 6000, ["twilight", "smokers"]),
      region("smokers", "Black Smokers", 72, 0.05, 1, 0, 80000, ["abyss"]),
    ],
  },
  organisms: {
    Sunveil: {
      traits: { ...base, ...heavy, bodySize: 0.4, temperatureMin: 14, temperatureMax: 34, radiationResistance: 0.2, waterNeed: 0.8 },
      energySource: "photosynthesis", respiration: { gas: "carbonDioxide", minPressure: 0.3 }, mutationRate: 0.01,
    },
    Smokebloom: {
      traits: { ...base, ...heavy, bodySize: 0.5, temperatureMin: 50, temperatureMax: 85, waterNeed: 0.8, metabolism: 1.1 },
      energySource: "chemical", mutationRate: 0.01,
    },
    Siftworm: eater({ ...heavy, bodySize: 2, temperatureMin: 6, temperatureMax: 34, waterNeed: 0.8, movementSpeed: 0.8, eatsDetritus: 1 }),
    Veilgrazer: eater({ ...heavy, bodySize: 4, temperatureMin: 8, temperatureMax: 34, waterNeed: 0.8, movementSpeed: 0.8, metabolism: 1.1, eatsProducers: 1 }),
    Gloomjaw: eater({ ...heavy, bodySize: 20, temperatureMin: 6, temperatureMax: 34, waterNeed: 0.8, movementSpeed: 1.4, metabolism: 1.2, lifespan: 25, eatsConsumers: 1 }),
    Stormcrust: {
      traits: { ...base, ...heavy, bodySize: 0.7, temperatureMin: 20, temperatureMax: 48, radiationResistance: 0.5, waterNeed: 0.4, defence: 0.3 },
      energySource: "photosynthesis", respiration: { gas: "carbonDioxide", minPressure: 0.3 }, mutationRate: 0.01,
    },
  },
  founders: [
    { at: 0, name: "Sunveil", regionId: "shallows", count: 2000 },
    { at: 0, name: "Smokebloom", regionId: "smokers", count: 2000 },
    { at: 0, name: "Siftworm", regionId: "shallows", count: 500 },
    { at: 200, name: "Veilgrazer", regionId: "shallows", count: 300 },
    { at: 450, name: "Gloomjaw", regionId: "shallows", count: 100 },
  ],
};

// ---------- Pyraxis: volcanic ----------

const pyraxis: PlayableWorld = {
  planet: { ...richPlanet, name: "Pyraxis" },
  organisms: {
    Ventothrix: ventothrix, Pyrolith: pyrolith, Ashmat: ashmat, Cinderworm: cinderworm,
    Mosscrawler: mosscrawler, Razorback: razorback,
  },
  founders: [
    { at: 0, name: "Ventothrix", regionId: "caves", count: 2000 },
    { at: 0, name: "Cinderworm", regionId: "caves", count: 500 },
    { at: 200, name: "Mosscrawler", regionId: "caves", count: 300 },
    { at: 450, name: "Razorback", regionId: "caves", count: 100 },
  ],
};

export const worlds = { volcanic: pyraxis, ice: nivara, ocean: pelora };
