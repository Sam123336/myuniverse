/**
 * What the owner of a universe can do that nature cannot: give a species a mind, a temperament or knowledge,
 * make it many or few, and set buildings in the landscape. Bodies still need their material, so even a god
 * works with what the planet holds.
 */
import { giftsOf } from "./future.ts";
import { domainOf } from "./genome.ts";
import { settlingBodies } from "./physics.ts";
import { AGE_NAMES, ageOf, OLDEST } from "./ages.ts";
import type { Building, BuildingKind, LeapId, Nature, World } from "./types.ts";

export const NATURES: Record<Nature, string> = {
  protective: "They stand up for each other: whoever hunts one of them is driven off",
  curious: "They come to you and follow you",
  peaceful: "They hunt nobody and fear nobody",
  fierce: "They hunt twice as eagerly",
};
const MIND: LeapId[] = ["herds", "signals", "tools", "mind"];

function named(world: World, speciesId: string): string {
  const species = world.species[speciesId];
  if (!species || !world.strains.some((s) => s.speciesId === speciesId)) throw new RangeError("That species is no longer alive");
  return species.name;
}
const tell = (world: World, speciesId: string, message: string) => void world.events.push({ time: world.time, type: "leap", speciesId, message });

/** A mind of their own, with the company and language it needs. */
export function awaken(world: World, speciesId: string): void {
  const name = named(world, speciesId);
  if (world.strains.find((s) => s.speciesId === speciesId)!.genome.energySource !== "consumption") throw new RangeError(`${name} are rooted and need no mind. Choose animals`);
  if (giftsOf(world, speciesId).includes("mind")) throw new RangeError(`${name} are already conscious`);
  (world.granted ??= {})[speciesId] = [...new Set([...(world.granted[speciesId] ?? []), ...MIND])];
  tell(world, speciesId, `You gave ${name} a mind. They look up and ask who you are`);
}

export function temper(world: World, speciesId: string, nature: Nature): void {
  const name = named(world, speciesId);
  if (!Object.hasOwn(NATURES, nature)) throw new RangeError("Unknown temperament");
  (world.natures ??= {})[speciesId] = nature;
  tell(world, speciesId, `You made ${name} ${nature}`);
}

/** The next age of technology, for those with a mind. */
export function teach(world: World, speciesId: string): void {
  const name = named(world, speciesId);
  if (!giftsOf(world, speciesId).includes("mind")) throw new RangeError(`${name} have no mind to learn with. Give them one first`);
  const next = ageOf(world, speciesId) + 1;
  if (next > OLDEST) throw new RangeError(`${name} already know everything you could teach`);
  (world.ages ??= {})[speciesId] = next;
  tell(world, speciesId, `You taught ${name}: ${AGE_NAMES[domainOf(world.strains.find((s) => s.speciesId === speciesId)!.genome)][next]!.toLowerCase()}`);
}

/** Twice as many, or a tenth. */
export function multiply(world: World, speciesId: string, by: "bless" | "smite"): void {
  const name = named(world, speciesId);
  const next = structuredClone(world);
  settlingBodies(next, () => {
    for (const s of next.strains) if (s.speciesId === speciesId) s.count = by === "bless" ? s.count * 2 : Math.floor(s.count / 10);
    next.strains = next.strains.filter((s) => s.count > 0);
  });
  if (next.planet.regions.some((r) => r.physics && Object.values(r.physics.free).some((x) => x < 0))) throw new RangeError(`There is not enough material on the planet for twice as many ${name}`);
  Object.assign(world, next);
  tell(world, speciesId, by === "bless" ? `You blessed ${name}: there are twice as many` : `You struck ${name} down: one in ten is left`);
}

// ---------- Building ----------

export const BUILDINGS: BuildingKind[] = ["road", "house", "tower", "hall", "vehicle", "lamp", "monument", "city"];
const MOST = 400;
type Point = Building["at"];
const direction = (v: unknown): Point => {
  const p = v as Point;
  const l = Array.isArray(p) && p.length === 3 && p.every((x) => typeof x === "number") ? Math.hypot(...p) : NaN;
  if (!(l > 0 && l < 1e9)) throw new RangeError("That is not a place");
  return p.map((x) => x / l) as Point;
};
export function build(world: World, { kind, at, to, face }: Building): void {
  if (!BUILDINGS.includes(kind)) throw new RangeError("Nobody knows how to build that");
  const all = (world.buildings ??= []);
  if (all.length >= MOST) throw new RangeError(`A planet has room for ${MOST} things. Remove some first`);
  if (kind === "road" && !to) throw new RangeError("A road needs an end");
  all.push({ kind, at: direction(at), ...(to && { to: direction(to) }), ...(face && { face: direction(face) }) });
}
/** Remove whatever stands closest to a place. */
export function unbuild(world: World, at: Point, kind?: BuildingKind): void {
  const d = direction(at);
  const off = (b: Building) => {
    // Along a road, any point of it counts.
    const [a, t] = [b.at, b.to];
    const ab = a.map((x, i) => (t ? t[i]! - x : 0));
    const l2 = ab.reduce((n, x) => n + x * x, 0);
    const k = l2 ? Math.min(1, Math.max(0, ab.reduce((n, x, i) => n + x * (d[i]! - a[i]!), 0) / l2)) : 0;
    return Math.hypot(...a.map((x, i) => x + ab[i]! * k - d[i]!));
  };
  const some = (world.buildings ?? []).filter((b) => !kind || b.kind === kind);
  if (!some.length) throw new RangeError("There is nothing to remove");
  const nearest = some.reduce((x, y) => (off(y) < off(x) ? y : x));
  world.buildings = world.buildings!.filter((b) => b !== nearest);
}
