/** What planets can be made of. The material decides what bodies can be built from, how light it is, and its looks. */
import type { GroundKind, Material, Planet, World } from "./types.ts";

interface Stuff {
  name: string;
  formula: string;
  /** How such ground comes about. */
  reaction: string;
  note: string;
  /** Times as much of each building material within reach of life. */
  holds: Partial<Record<Material, number>>;
  /** Share of starlight it reflects; ordinary rock draws its own. */
  albedo?: number;
}
export const GROUNDS: Record<GroundKind, Stuff> = {
  rock: { name: "ordinary rock", formula: "MgSiO₃", reaction: "MgO + SiO₂ → MgSiO₃", note: "A bit of everything.", holds: {} },
  graphite: { name: "graphite", formula: "C", reaction: "CO₂ + 2 H₂ → C + 2 H₂O", note: "A carbon planet: black, soft and rich in what carbon life is built from.", holds: { carbon: 6, silicon: 0.5 }, albedo: 0.09 },
  diamond: { name: "diamond", formula: "C", reaction: "C (graphite) → C (diamond), above 5 GPa and 1,500 °C", note: "Pure carbon: plenty for carbon life, little for silicon life.", holds: { carbon: 6, silicon: 0.4, metal: 0.5 }, albedo: 0.32 },
  phosphorus: { name: "phosphorus", formula: "P₄", reaction: "2 Ca₃(PO₄)₂ + 6 SiO₂ + 10 C → 6 CaSiO₃ + 10 CO + P₄", note: "The nutrient that life on Earth runs short of first. It glows as oxygen reaches it.", holds: { carbon: 3 }, albedo: 0.22 },
  iron: { name: "iron", formula: "Fe", reaction: "Fe₂O₃ + 3 CO → 2 Fe + 3 CO₂", note: "The bare core of a planet: a feast for machines.", holds: { metal: 6, carbon: 0.6, silicon: 0.5 }, albedo: 0.16 },
  silica: { name: "quartz glass", formula: "SiO₂", reaction: "Si + O₂ → SiO₂", note: "Plenty for silicon life.", holds: { silicon: 5, carbon: 0.7 }, albedo: 0.36 },
  salt: { name: "salt", formula: "NaCl", reaction: "2 Na + Cl₂ → 2 NaCl", note: "Bright as snow, so it stays cooler.", holds: {}, albedo: 0.5 },
};
export const GROUND_KINDS = Object.keys(GROUNDS) as GroundKind[];

/** Make a planet of this, whatever it was made of before. */
export function layGround(planet: Planet, kind: GroundKind): void {
  const [{ holds, albedo }, before] = [GROUNDS[kind], GROUNDS[planet.ground ?? "rock"].holds];
  planet.ground = kind;
  for (const { physics: p } of planet.regions) {
    if (!p) continue;
    for (const m of ["carbon", "silicon", "metal"] as Material[]) p.free[m] *= (holds[m] ?? 1) / (before[m] ?? 1);
    if (albedo !== undefined && p.starlight > 0) p.albedo = albedo;
  }
}

/** A god turns the crust of a living world into something else. Climate follows from how light it is. */
export function transmute(world: World, kind: GroundKind): void {
  if (!Object.hasOwn(GROUNDS, kind)) throw new RangeError("Unknown material");
  if ((world.planet.ground ?? "rock") === kind) throw new RangeError(`The ground is already ${GROUNDS[kind].name}`);
  layGround(world.planet, kind);
  world.events.push({ time: world.time, type: "environment", message: `You turned the ground into ${GROUNDS[kind].name}` });
}
