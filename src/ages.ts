/** Ages of technology. A species with a mind climbs them by itself, by chance, or is taught. */
import type { Domain, World } from "./types.ts";

export const AGE_NAMES: Record<Domain, string[]> = {
  organic: ["Living wild", "Fire and huts", "Roads and houses", "Cars", "Electric cities", "Flying cars", "Spaceflight"],
  silicon: ["Living wild", "Crystal halls", "Light paths", "Gliding slabs", "Shining spires", "Shard flyers", "Star seeds"],
  machine: ["Living wild", "Workshops", "Steel tracks", "Haulers", "Data towers", "Cargo drones", "Launch towers"],
};
export const OLDEST = 6;
/** Chance per million years of the next age. */
export const AGE_RATE = 2.5;

/** The species itself, then those it descends from. */
export function lineage(world: World, speciesId: string): string[] {
  const line: string[] = [];
  for (let id: string | null | undefined = speciesId; id && !line.includes(id); id = world.species[id]?.parentId) line.push(id);
  return line;
}
/** What was once learned or given stays in the family. */
export const inherited = <T>(world: World, table: Record<string, T> | undefined, speciesId: string): T | undefined => {
  const from = table && lineage(world, speciesId).find((id) => Object.hasOwn(table, id));
  return from === undefined ? undefined : table![from];
};
export const ageOf = (world: World, speciesId: string): number => inherited(world, world.ages, speciesId) ?? 0;
