/** Shared data model. Everything here is plain JSON, so saving a world is JSON.stringify(world). */

export type EnergySource = "photosynthesis" | "chemical" | "consumption";
/** What a species is, judged by what it can eat. */
export type Role = "producer" | "decomposer" | "grazer" | "predator" | "omnivore";
/**
 * What a living thing is made of and runs on. "silicon" and "machine" life is speculative: nobody knows
 * whether either can exist.
 */
export type Domain = "organic" | "silicon" | "machine";
export type Material = "carbon" | "silicon" | "metal";
/** What a sea is made of. */
export type Liquid = "water" | "ammonia" | "methane" | "acid" | "sulphur" | "rock";
/** What the crust is made of. */
export type GroundKind = "rock" | "graphite" | "diamond" | "phosphorus" | "iron" | "silica" | "salt";
/** How a species treats others, if a god decided it. */
export type Nature = "protective" | "curious" | "peaceful" | "fierce";
export type BuildingKind = "road" | "house" | "tower" | "hall" | "vehicle" | "lamp" | "monument" | "city";
/** Something set in the landscape. Places are directions from the planet's centre. */
export interface Building {
  kind: BuildingKind;
  at: [number, number, number];
  /** End of a road. */
  to?: [number, number, number];
  /** Where its front looks. */
  face?: [number, number, number];
}
export type Gas = "oxygen" | "carbonDioxide" | "nitrogen" | "sulfurDioxide" | "methane" | "hydrogen";

export interface Planet {
  name: string;
  /** Surface gravity, Earth = 1. */
  gravity: number;
  atmosphere: {
    /** Surface pressure, Earth = 1. */
    pressure: number;
    /** Fractions by volume, summing to at most 1. */
    composition: Partial<Record<Gas, number>>;
  };
  regions: Region[];
  /** Of the globe, 0..1. Without it, water: as much as the wettest region holds. */
  sea?: { liquid: Liquid; share: number };
  /** Without it, ordinary rock. */
  ground?: GroundKind;
  /** Paint chosen by its maker, "#rrggbb". */
  colour?: string;
  /**
   * Switches on the physics engine (physics.ts). Then temperature, light and chemical energy follow
   * from physical causes, and every region needs `physics` too. Without it they are fixed numbers.
   */
  physics?: PlanetPhysics;
}

export interface PlanetPhysics {
  /** Surface temperature of the star, K. */
  starTemperature: number;
  /** Heat stored below the crust: K, and energy units per K. It is finite, so planets slowly die. */
  interior: {
    temperature: number;
    heatCapacity: number;
    /** Heat from radioactive decay: energy units per cycle now, halving every `halfLife` cycles. */
    radiogenic?: { power: number; halfLife: number };
  };
  /** Heat flow between neighbouring regions, energy units per cycle per K. */
  conduction: number;
  /**
   * What the rock holds, planet-wide: carbonate that volcanoes can release, iron that can still bind
   * oxygen, and minerals already oxidised. Also counts hydrogen lost to space, as the oxygen it could
   * have bound. Defaults to none.
   */
  crust?: { carbon: number; iron: number; rust: number; hydrogenLost: number };
  /** Running totals, filled in by createWorld. */
  ledger?: Ledger;
}

/** Energy totals since the world began. */
export interface Ledger {
  initial: number;
  absorbed: number;
  radiated: number;
  /** Set free by radioactive decay in the interior. */
  generated: number;
  /** Brought in from outside: released organisms, and changes made by the player. */
  imported: number;
  /** Taken up by life from light and fuel. */
  captured: number;
  /** Given off by life as waste heat. */
  wasteHeat: number;
  /** Entropy produced, energy units per K. The second law says this only grows. */
  entropy: number;
  /** Net gas released into the air by life; negative when life uses it up. */
  oxygenMade: number;
  methaneMade: number;
}

export interface RegionPhysics {
  /** Starlight arriving, energy units per cycle (100 = 1 W/m2), and the share reflected. */
  starlight: number;
  albedo: number;
  /** Heat conducted from the interior, energy units per cycle per K of difference. */
  geothermal: number;
  /** Energy units per K. 20,000 behaves like 50 m of water. */
  heatCapacity: number;
  /** Chemical energy in store. */
  fuel: number;
  /** Material that bodies can be built from, and material locked in dead remains. */
  free: Record<Material, number>;
  remains: Record<Material, number>;
}

export interface Region {
  id: string;
  name: string;
  /** °C */
  temperature: number;
  /** 0 = shielded, 1 = lethal to anything unprotected. */
  radiation: number;
  /** 0 = bone dry, 1 = saturated. */
  water: number;
  /** Energy arriving per cycle, in arbitrary energy units. */
  light: number;
  chemical: number;
  /** Stock of dead organic matter, in the same energy units. */
  detritus: number;
  /** Region ids organisms can disperse to. */
  neighbours: string[];
  physics?: RegionPhysics;
}

/** Heritable numbers. Flat (no [min, max] tuples) so mutation, averaging and distance are one loop. */
export interface Traits {
  /** mm */
  bodySize: number;
  /** °C */
  temperatureMin: number;
  temperatureMax: number;
  /** Earth = 1 */
  gravityMin: number;
  gravityMax: number;
  /** 0..1, compared directly with Region.radiation. */
  radiationResistance: number;
  /** 0..1, compared directly with Region.water. */
  waterNeed: number;
  /** Uptake rate; higher gathers more energy but costs more to run. */
  metabolism: number;
  /** Scales dispersal between regions, and decides chases between hunters and mobile prey. */
  movementSpeed: number;
  reproductionRate: number;
  /** cycles */
  lifespan: number;
  /** 0..1: shell, toxins, spines. Makes the organism harder to eat. */
  defence: number;
  /**
   * Digestion skills, 0..1: how well a consumer gathers and digests dead matter, living producers
   * (grazing) and living consumers (hunting). These evolve; organisms that do not eat keep them at 0.
   */
  eatsDetritus: number;
  eatsProducers: number;
  eatsConsumers: number;
}

export interface Genome {
  traits: Traits;
  energySource: EnergySource;
  /** Omit for organic. Fixed for a whole lineage. */
  domain?: Domain;
  /** Gas the organism must breathe, with the partial pressure it needs. Omit for none. */
  respiration?: { gas: Gas; minPressure: number };
  /** Fraction of births carrying a mutation, before radiation damage. */
  mutationRate: number;
}

/** A group of near-identical organisms in one region: the unit of simulation and of selection. */
export interface Strain {
  speciesId: string;
  regionId: string;
  count: number;
  /** Average generations since the founding ancestor. */
  generation: number;
  genome: Genome;
  /** Per-capita rates per cycle from the last step, for display. */
  birthRate: number;
  deathRate: number;
}

export interface Snapshot {
  time: number;
  population: number;
  traits: Traits;
}

export interface Species {
  id: string;
  name: string;
  parentId: string | null;
  /** Genome at founding; divergence is measured from here. */
  reference: Genome;
  /** Current role, from the average digestion skills of its members. */
  role: Role;
  origin: "emerged" | "introduced" | "speciation" | "arrived";
  /** For species that arrived from another planet: where from, and their species id there. */
  cameFrom?: { planet: string; speciesId: string };
  bornAt: number;
  /** "transformed": every member evolved into daughter species, so the lineage lives on. */
  status: "extant" | "extinct" | "transformed";
  endedAt: number | null;
  peakPopulation: number;
  history: Snapshot[];
}

/** Great steps that evolution may take, see future.ts. */
export type LeapId = "forest" | "giants" | "flight" | "herds" | "signals" | "tools" | "mind" | "towns";

export interface WorldEvent {
  time: number;
  type: "emerged" | "introduced" | "arrived" | "speciation" | "transformed" | "extinct" | "environment" | "diet" | "leap";
  speciesId?: string;
  regionId?: string;
  message: string;
}

export interface World {
  planet: Planet;
  config: Config;
  /** cycles */
  time: number;
  /** Complete state of the random generator. */
  rngState: number;
  nextSpeciesNumber: number;
  strains: Strain[];
  species: Record<string, Species>;
  events: WorldEvent[];
  /** Great steps taken so far, by whom. */
  leaps?: { id: LeapId; speciesId: string; time: number }[];
  /** How often a player has doubled the odds of a step. */
  nudges?: Partial<Record<LeapId, number>>;
  /** Steps, temperaments and ages of technology given to a species; its descendants keep them. */
  granted?: Record<string, LeapId[]>;
  natures?: Record<string, Nature>;
  ages?: Record<string, number>;
  buildings?: Building[];
}

export interface Config {
  /** Expected origins of life per cycle in a perfectly suitable, lifeless region. 0 disables. */
  originRate: number;
  /** Exponents of the survival score; larger means that factor matters more. */
  weights: { temperature: number; gravity: number; radiation: number; water: number; atmosphere: number };
  /** Extra death rate at zero compatibility. */
  harshness: number;
  /** Extra death rate per unit of energy deficit. */
  starvation: number;
  /** Fraction of a population moving out per cycle at movementSpeed 1. */
  dispersal: number;
  /** Fraction of a prey population's biomass within reach of its eaters per cycle; the rest is hidden. */
  preyAccess: number;
  /** Fraction of eaten prey turned into usable energy; the rest is waste. */
  assimilation: number;
  /** Fraction of dead biomass and feeding waste that becomes detritus. */
  recycling: number;
  /** Fraction of detritus reachable by consumers per cycle, and lost to decay per cycle. */
  detritusAccess: number;
  detritusDecay: number;
  /** Strains kept per species per region; the most similar are merged beyond this. */
  maxStrains: number;
  /** Genome distance from the reference at which a population becomes a new species. */
  speciationDistance: number;
  speciationMinPopulation: number;
  /** Cycles between history snapshots. */
  snapshotInterval: number;
}

export const DEFAULT_CONFIG: Config = {
  originRate: 0,
  weights: { temperature: 1, gravity: 1, radiation: 1, water: 1, atmosphere: 1 },
  harshness: 0.5,
  starvation: 1,
  dispersal: 0.001,
  preyAccess: 0.3,
  assimilation: 0.5,
  recycling: 0.5,
  detritusAccess: 0.2,
  detritusDecay: 0.05,
  maxStrains: 12,
  speciationDistance: 2.5,
  speciationMinPopulation: 200,
  snapshotInterval: 25,
};
