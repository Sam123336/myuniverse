/** What seas can be made of, and the reactions that turn one into another. */
import { changeAir, gasAmount } from "./chemistry.ts";
import { changeRegion } from "./environment.ts";
import type { Gas, Liquid, World } from "./types.ts";

interface Matter {
  name: string;
  /** °C, at 1 atm. Pressure moves only boiling noticeably. */
  freezes: number;
  boils: number;
  /** How a planet's sea becomes this, and the gas that it takes from the air. */
  reaction: { equation: string; tell: string; needs?: Gas; share?: number };
}
export const LIQUIDS: Record<Liquid, Matter> = {
  // Salt keeps seas liquid to about -2 °C.
  water: { name: "water", freezes: -2, boils: 100, reaction: { equation: "2 H₂ + O₂ → 2 H₂O", tell: "Hydrogen burned to water" } },
  // A third ammonia: the mixture thought to keep the oceans of icy moons liquid.
  ammonia: { name: "ammonia water", freezes: -90, boils: 25, reaction: { equation: "2 N₂ + 6 H₂O → 4 NH₃ + 3 O₂", tell: "Nitrogen from the air became ammonia", needs: "nitrogen", share: 0.2 } },
  // As on Titan. Ethane keeps it from boiling at -161.
  methane: { name: "liquid methane and ethane", freezes: -183, boils: -95, reaction: { equation: "CO₂ + 4 H₂ → CH₄ + 2 H₂O", tell: "Carbon dioxide and hydrogen became methane", needs: "carbonDioxide", share: 0.3 } },
  acid: { name: "sulphuric acid", freezes: 10, boils: 337, reaction: { equation: "2 SO₂ + O₂ + 2 H₂O → 2 H₂SO₄", tell: "Sulphur dioxide rained out as sulphuric acid", needs: "sulfurDioxide", share: 0.5 } },
  sulphur: { name: "molten sulphur", freezes: 115, boils: 445, reaction: { equation: "SO₂ + 2 H₂S → 3 S + 2 H₂O", tell: "Volcanic gases left sulphur behind", needs: "sulfurDioxide", share: 0.5 } },
  // Rock rich in soda, silica and water, as in rhyolite lava, which still flows at about 700 °C.
  rock: { name: "molten rock", freezes: 700, boils: 2900, reaction: { equation: "NaAlSi₃O₈ (solid) → NaAlSi₃O₈ (melt)", tell: "The crust melted" } },
};
export const LIQUID_KINDS = Object.keys(LIQUIDS) as Liquid[];

/** °C at a pressure in atm. Vapour pressure rises alike for all of them (Trouton), here fitted to water. */
export const boilingPoint = (liquid: Liquid, pressure: number) => {
  const { boils } = LIQUIDS[liquid];
  return boils + (boils + 273.15) * 0.075 * Math.log(Math.max(pressure, 0.001));
};
export const stateOf = (liquid: Liquid, temperature: number, pressure: number): "frozen" | "liquid" | "boiled away" =>
  temperature <= LIQUIDS[liquid].freezes ? "frozen" : temperature < boilingPoint(liquid, pressure) ? "liquid" : "boiled away";

/** Carbon life needs liquid water. Other seas hold only this share of it. */
export const WATER_IN_OTHERS = 0.1;

/** At least this much of the gas, atm, or there is nothing to work with. */
const LEAST = 0.0003;
export function missingFor(world: World, to: Liquid): Gas | undefined {
  const { needs } = LIQUIDS[to].reaction;
  const { pressure, composition } = world.planet.atmosphere;
  return needs && pressure * (composition[needs] ?? 0) < LEAST ? needs : undefined;
}

/** Turn a planet's sea into another liquid. A dry planet gets a small sea. */
export function react(world: World, to: Liquid): void {
  const { planet } = world;
  const { reaction } = LIQUIDS[to];
  const from = planet.sea ?? { liquid: "water" as const, share: Math.max(...planet.regions.slice(0, 3).map((r) => r.water)) };
  if (from.liquid === to && from.share >= 0.05) throw new RangeError(`The sea is already ${LIQUIDS[to].name}`);
  const missing = missingFor(world, to);
  if (missing) throw new RangeError(`There is too little ${missing === "sulfurDioxide" ? "sulphur dioxide" : missing === "carbonDioxide" ? "carbon dioxide" : missing} in the air for ${LIQUIDS[to].name}`);
  if (reaction.needs) changeAir(planet, { [reaction.needs]: -reaction.share! * gasAmount(planet, reaction.needs) });
  planet.sea = { liquid: to, share: from.share < 0.05 ? 0.35 : from.share };
  for (const r of planet.regions.slice(0, 3)) {
    const water = to === "water" ? planet.sea.share * (r.temperature < -5 ? 0.15 : 1) : from.liquid === "water" ? r.water * WATER_IN_OTHERS : r.water;
    changeRegion(world, r.id, { water: Math.min(1, water) }, `${reaction.tell}. ${r.name}: ${LIQUIDS[to].name}, ${stateOf(to, r.temperature, planet.atmosphere.pressure)}`);
  }
}
