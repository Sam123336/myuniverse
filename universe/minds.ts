/** What animals near the traveller want, and how it goes: hunger, fear, tiredness and age set the odds, dice decide.
 * They sleep, pair up, have young and die. */
import type { Nature } from "../src/index.ts";
import { add, dot, length, scale, sub, unit, type Vec } from "./coordinates.ts";

export interface Animal {
  id: string;
  species: string;
  /** km from the planet's centre. */
  home: Vec;
  /** Where it would be without a mind, to begin from. */
  at: Vec;
  /** Metres under the surface where it began. */
  deep: number;
  /** Eats other animals. */
  hunts: boolean;
  /** Eats the dead, as hunters also do. */
  scavenges?: boolean;
  /** Hunts, but lives on plants too. */
  grazes?: boolean;
  swims: boolean;
  /** m */
  tall: number;
  /** Walking, m/s. */
  pace: number;
  herd: boolean;
  /** Conscious: weighs its chances better, and is curious. */
  smart: boolean;
  /** Given by a god. */
  nature?: Nature | undefined;
}
export type Death = "killed" | "starved" | "old";
export type Doing = "carry" | "guard" | "follow" | "wander" | "rest" | "sleep" | "court" | "scavenge" | "eat" | "hunt" | "flee" | "watch" | "dead";
export interface Mind {
  doing: Doing;
  at: Vec;
  heading: Vec;
  /** Metres under the surface. */
  deep: number;
  /** m/s now, and m covered so far. */
  speed: number;
  walked: number;
  /** 0..1 */
  hunger: number;
  breath: number;
  /** 0..1: how badly it needs sleep, how frightened it is, its wish for young, and its strength; without strength it dies. */
  tired: number;
  fear: number;
  urge: number;
  health: number;
  /** Seconds lived, and given to it. */
  age: number;
  span: number;
  /** Once dead. */
  cause: Death | null;
  /** Whom it goes for: prey, a dead animal, or a mate. */
  prey: string | null;
  /** Its chance to catch that prey. */
  chance: number;
  /** Seconds until it thinks again. */
  left: number;
  /** What it considered last, with the odds. */
  odds: [Doing, number][];
  /** 0..1: young animals grow, dead ones vanish. */
  grown: number;
  looked: number;
}

/** Longest look ahead for prey, and how close a hunter may come before anyone notices, m. */
const [SIGHT, NEAR] = [38, 9];
const RUN = 3.2;
export const LIES = 22;
/** Size at birth, and seconds until full grown. */
const [NEWBORN, CHILDHOOD] = [0.3, 60];
/** Every place in the wild has room for one animal and one of its young. */
export const youngOf = (id: string) => (id.endsWith("+") ? id : `${id}+`);
/** Lies down, eats or stands about: no eye on the surroundings. */
const awake = (m: Mind) => m.doing !== "sleep" && m.doing !== "dead";
const clamp = (x: number, low = 0, high = 1) => Math.min(high, Math.max(low, x));
const metres = (a: Vec, b: Vec) => length(sub(a, b)) * 1000;
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** How likely one attack succeeds: size, speed, stamina, and whether either side has friends. */
export function catchChance(hunter: Animal, prey: Animal, breath = 1, preyBreath = 1): number {
  return clamp(0.42 + 0.16 * Math.log2(hunter.tall / prey.tall) + 0.2 * Math.log2(hunter.pace / prey.pace) + 0.25 * (breath - preyBreath) + (hunter.herd ? 0.15 : 0) - (prey.herd ? 0.15 : 0), 0.03, 0.92);
}

export class Minds {
  readonly all = new Map<string, Mind>();
  caught = 0;
  escaped = 0;
  born = 0;
  starved = 0;
  aged = 0;
  /** The visitor walks slowly: animals let them come close. */
  calm = false;
  private readonly dice: () => number;
  constructor(dice: () => number = Math.random) {
    this.dice = dice;
  }

  /**
   * @param animals everyone near; those left out are forgotten
   * @param visitor a traveller on foot, whom they notice
   * @param open whether an animal of land or sea can be at a point
   * @param clear where an animal must be so as not to be inside something
   * @param dark at night most of them sleep
   */
  step(dt: number, animals: Animal[], visitor: Vec | null, open: (at: Vec, swims: boolean) => boolean, clear?: (a: Animal, m: Mind) => Vec, dark = false): void {
    const here = new Map(animals.map((a) => [a.id, a]));
    for (const id of this.all.keys()) if (!here.has(id)) this.all.delete(id);
    for (const a of animals) if (!this.all.has(a.id)) this.all.set(a.id, this.wake(a.at, a.deep, 1));
    for (const a of animals) {
      const m = this.all.get(a.id);
      if (m?.doing !== "dead" || m.left > 0) continue;
      // Its young takes its place, or another of its kind grows up at home.
      // ponytail: births and deaths here do not change the engine's numbers, which count them for the whole planet.
      const heir = this.all.get(youngOf(a.id));
      if (heir !== m) this.all.set(a.id, heir ?? this.wake(a.home, a.deep, 0.02));
      this.all.delete(youngOf(a.id));
    }
    animals = animals.filter((a) => this.all.has(a.id));
    for (const a of animals) {
      const m = this.all.get(a.id)!;
      m.left -= dt;
      if (m.doing === "dead") {
        m.speed = 0;
        m.grown = clamp(m.left / 3);
        continue;
      }
      if (m.doing === "carry") continue; // Goes where its rider wants.
      m.grown = Math.min(1, m.grown + dt / (m.grown < NEWBORN ? 12 : CHILDHOOD));
      m.age += dt;
      m.fear = m.doing === "flee" ? Math.min(1, m.fear + 3 * dt) : Math.max(0, m.fear - dt / 9);
      m.tired = clamp(m.tired + (m.doing === "sleep" ? -1 / 28 : 1 / (dark ? 90 : 200)) * dt);
      if (m.grown === 1) m.urge = Math.min(1, m.urge + dt / 80);
      m.health = clamp(m.health + (m.hunger >= 1 ? -1 / (a.hunts ? 180 : 70) : 1 / 40) * dt);
      if (m.health <= 0 || m.age > m.span) {
        const old = m.health > 0;
        this[old ? "aged" : "starved"]++;
        this.die(m, old ? "old" : "starved");
        continue;
      }
      m.hunger = clamp(m.hunger + (m.doing === "eat" ? (a.hunts ? -0.09 : -0.07) : (m.doing === "sleep" ? 0.4 : 1) / (a.hunts ? 80 : 60)) * dt);
      const running = m.doing === "hunt" || m.doing === "flee" || m.doing === "guard";
      m.breath = clamp(m.breath + (running ? -0.075 : m.doing === "rest" || m.doing === "sleep" ? 0.12 : 0.05) * dt);
      if (a.nature === "protective" && this.guard(a, m, animals, here, dt)) void 0;
      else if (m.doing !== "hunt" && a.nature !== "peaceful") this.beware(a, m, animals, visitor, dt);
      if (m.doing === "guard") void 0;
      else if (m.doing === "hunt") this.chase(a, m, here.get(m.prey ?? ""), dt);
      else if (m.doing === "court") this.court(a, m, here.get(m.prey ?? ""), dt);
      else if (m.doing === "scavenge") this.scavenge(m, dt);
      else if (m.doing === "sleep" ? m.tired <= 0 || (m.hunger >= 1 && m.tired < 0.7) : m.left <= 0) this.decide(a, m, animals, visitor, dark);
      this.move(a, m, visitor, open, dt);
      const free = clear?.(a, m);
      if (free && free !== m.at) {
        // Slide along what is in the way, and walk around it.
        m.heading = this.turn(m, add(m.heading, scale(unit(sub(free, m.at)), 0.8)), 6 * dt);
        m.at = scale(unit(free), length(m.at));
      }
    }
  }

  private wake(at: Vec, deep: number, grown: number): Mind {
    const up = unit(at);
    const side = unit(cross(up, Math.abs(up[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    const turn = this.dice() * 6.283;
    return {
      doing: "wander", at, deep, heading: add(scale(side, Math.cos(turn)), scale(cross(up, side), Math.sin(turn))), speed: 0, walked: this.dice() * 9,
      hunger: this.dice() * 0.8, breath: 1, prey: null, chance: 0, left: this.dice() * 3, odds: [], grown, looked: this.dice() * 0.3,
      tired: this.dice() * 0.8, fear: 0, urge: grown < 1 ? 0 : this.dice(), health: 1, cause: null,
      // Those already here when you come have lived for a while.
      age: grown < 1 ? 0 : 60 + this.dice() * 240, span: 400 + this.dice() * 300,
    };
  }

  private die(m: Mind, cause: Death): void {
    Object.assign(m, { doing: "dead", cause, left: LIES, prey: null, hunger: Math.min(m.hunger, 1) });
  }

  /** Two walk up to each other, stay together for a while, and there is a young one. */
  private court(a: Animal, m: Mind, mate: Animal | undefined, dt: number): void {
    const other = mate && this.all.get(mate.id);
    if (!other || other.doing !== "court" || other.prey !== a.id || m.left <= 0) return void Object.assign(m, { doing: "wander", prey: null, left: 2 });
    m.heading = this.turn(m, sub(other.at, m.at), 4 * dt);
    const under = other.deep - m.deep;
    m.deep += Math.sign(under) * Math.min(Math.abs(under), a.pace * dt);
    if (metres(m.at, other.at) > 1 + 0.6 * (a.tall + mate!.tall)) return;
    m.chance += dt / 6; // How far along they are.
    if (m.chance < 1) return;
    const cradle = [a.id, mate!.id].map(youngOf).find((id) => !this.all.has(id));
    for (const parent of [m, other]) Object.assign(parent, { doing: "watch", prey: null, left: 4, urge: 0 });
    if (!cradle) return;
    this.born++;
    this.all.set(cradle, { ...this.wake(scale(unit(add(m.at, other.at)), length(m.at)), m.deep, NEWBORN), hunger: 0.3, tired: 0.2 });
  }

  /** The dead feed others. */
  private scavenge(m: Mind, dt: number): void {
    const body = this.all.get(m.prey ?? "");
    if (!body || body.doing !== "dead" || m.left <= 0) return void Object.assign(m, { doing: "wander", prey: null, left: 1 });
    m.heading = this.turn(m, sub(body.at, m.at), 5 * dt);
    if (metres(m.at, body.at) < 2.5) Object.assign(m, { doing: "eat", prey: null, left: 8 + 4 * this.dice() });
  }

  /** Someone hunts one of us: all who see it run at the hunter. */
  private guard(a: Animal, m: Mind, animals: Animal[], here: Map<string, Animal>, dt: number): boolean {
    const foe = animals.find((b) => {
      const other = this.all.get(b.id)!;
      return b.species !== a.species && other.doing === "hunt" && here.get(other.prey ?? "")?.species === a.species && metres(m.at, other.at) < SIGHT;
    });
    if (!foe) {
      if (m.doing === "guard") Object.assign(m, { doing: "watch", left: 1.5 });
      return false;
    }
    const other = this.all.get(foe.id)!;
    Object.assign(m, { doing: "guard", prey: null, left: 1 });
    m.heading = this.turn(m, sub(other.at, m.at), 6 * dt);
    if (metres(m.at, other.at) < 2 + 0.6 * (a.tall + foe.tall)) {
      this.escaped++;
      Object.assign(other, { doing: "flee", prey: null, left: 6, heading: this.turn(other, sub(other.at, m.at), 1) });
    }
    return true;
  }

  /** Danger comes before every other thought. Herds are warned by the first who sees it. */
  private beware(a: Animal, m: Mind, animals: Animal[], visitor: Vec | null, dt: number): void {
    let [worst, from] = [Infinity, null as Vec | null];
    for (const b of animals) {
      const other = this.all.get(b.id)!;
      if (b.id === a.id || b.swims !== a.swims || other.doing === "dead") continue;
      const gap = metres(m.at, other.at);
      const danger = b.hunts && (b.species !== a.species || other.prey === a.id) && (other.prey === a.id && other.doing === "hunt" ? gap < (!awake(m) ? 5 : a.smart ? SIGHT : 22) : !a.hunts && other.doing !== "eat" && awake(other) && gap < (awake(m) ? NEAR : 3) && b.tall > 0.5 * a.tall);
      // Seen by a neighbour, though a lone animal may miss it for a moment.
      const alarm = a.herd && awake(m) && b.species === a.species && other.doing === "flee" && gap < 14;
      if ((danger || alarm) && gap < worst && (m.doing === "flee" || this.dice() < 3 * dt)) [worst, from] = [gap, danger ? other.at : sub(m.at, scale(other.heading, 0.01))];
    }
    const near = visitor ? metres(m.at, visitor) : Infinity;
    if (!a.hunts && !a.smart && !a.nature && near < Math.min(7, 3 + 9 / a.tall) * (this.calm ? 0.3 : awake(m) ? 1 : 0.6) && near < worst) from = visitor;
    if (!from) return;
    m.doing = "flee";
    m.prey = null;
    m.left = 1.5 + this.dice() * 2;
    m.heading = this.turn(m, sub(m.at, from), 6 * dt);
  }

  private chase(a: Animal, m: Mind, prey: Animal | undefined, dt: number): void {
    const target = prey && this.all.get(prey.id);
    const rest = () => Object.assign(m, { doing: "rest", prey: null, left: 4 + 4 * this.dice() });
    if (!target || target.doing === "dead" || m.breath < 0.04 || metres(m.at, target.at) > SIGHT * 1.6) {
      if (target && target.doing !== "dead") this.escaped++;
      return void rest();
    }
    m.heading = this.turn(m, sub(target.at, m.at), 5 * dt);
    m.chance = catchChance(a, prey, m.breath, target.breath);
    const under = target.deep - m.deep;
    m.deep += Math.sign(under) * Math.min(Math.abs(under), a.pace * 2 * dt);
    if (Math.hypot(metres(m.at, target.at), under) > 0.5 + 0.4 * (a.tall + prey.tall)) return;
    if (this.dice() < m.chance) {
      this.caught++;
      this.die(target, "killed");
      Object.assign(m, { doing: "eat", prey: null, left: 9 + 4 * this.dice() });
    } else {
      this.escaped++;
      // A narrow escape wakes every muscle.
      Object.assign(target, { doing: "flee", left: 5, breath: 1 });
      rest();
    }
  }

  /** Weigh what could be done now, then let chance choose. */
  private decide(a: Animal, m: Mind, animals: Animal[], visitor: Vec | null, dark: boolean): void {
    let [best, prey, chance] = [0, null as string | null, 0];
    let [mate, body] = [null as Animal | null, null as string | null];
    let [nearest, closest] = [40, SIGHT * 1.5];
    const willing = (x: Mind) => x.grown === 1 && x.urge > 0.5 && x.hunger < 0.75 && x.fear < 0.1;
    for (const b of animals) {
      const other = this.all.get(b.id)!;
      if (b.id === a.id || b.swims !== a.swims) continue;
      const gap = metres(m.at, other.at);
      if (other.doing === "dead" && other.left > 5 && gap < closest && b.species !== a.species) [body, closest] = [b.id, gap];
      if (b.species === a.species && gap < nearest && willing(m) && willing(other) && ["wander", "rest", "eat", "watch"].includes(other.doing) && !(this.all.has(youngOf(a.id)) && this.all.has(youngOf(b.id)))) [mate, nearest] = [b, gap];
    }
    // Where nothing else can be hunted, the hungry strong turn on the weak of their own kind.
    const own = m.hunger > 0.6 && !animals.some((b) => b.species !== a.species && b.swims === a.swims);
    if (a.hunts && a.nature !== "peaceful")
      for (const b of animals) {
        const other = this.all.get(b.id)!;
        if (b.id === a.id || youngOf(b.id) === youngOf(a.id) || (b.hunts && b.tall > (own ? 0.95 : 0.8) * a.tall) || (b.species === a.species && !own) || b.swims !== a.swims || other.doing === "dead" || other.grown < 0.5) continue;
        const gap = metres(m.at, other.at);
        const c = catchChance(a, b, m.breath, other.breath);
        const worth = gap < SIGHT ? c / (0.4 + gap / SIGHT) : 0;
        if (worth > best) [best, prey, chance] = [worth, b.id, c];
      }
    const seen = visitor && metres(m.at, visitor) < 18;
    const weights: [Doing, number][] = [
      ["hunt", prey ? 4 * m.hunger ** 1.5 * (a.smart ? 2 * chance ** 2 : chance) * m.breath * (a.nature === "fierce" ? 2 : 1) : 0],
      ["eat", a.hunts && !a.grazes && a.nature !== "peaceful" ? 0 : 1.6 * m.hunger],
      ["scavenge", body && (a.hunts || a.scavenges) && a.nature !== "peaceful" ? 3 * m.hunger : 0],
      ["court", mate ? 2.5 * m.urge : 0],
      ["sleep", m.fear > 0.1 ? 0 : 3 * m.tired ** 3 * (dark ? 3 : 1)],
      ["rest", 0.15 + 1.2 * (1 - m.breath) + 0.4 * (1 - m.hunger)],
      ["wander", 0.35 + 0.3 * m.hunger],
      ["watch", seen ? (a.smart ? 1.4 : a.hunts ? 0.6 : 0.2) : 0],
      ["follow", visitor && a.nature === "curious" && metres(m.at, visitor) < 60 ? 4 : 0],
    ];
    const total = weights.reduce((n, [, w]) => n + w, 0);
    m.odds = weights.filter(([, w]) => w / total > 0.005).map(([d, w]): [Doing, number] => [d, w / total]).sort((x, y) => y[1] - x[1]);
    let roll = this.dice() * total;
    m.doing = (weights.find(([, w]) => (roll -= w) < 0) ?? ["wander"])[0] as Doing;
    m.prey = m.doing === "hunt" ? prey : m.doing === "scavenge" ? body : null;
    m.chance = chance;
    m.left = m.doing === "scavenge" ? 15 : 2 + 4 * this.dice();
    if (m.doing === "court") {
      Object.assign(m, { prey: mate!.id, chance: 0, left: 30 });
      Object.assign(this.all.get(mate!.id)!, { doing: "court", prey: a.id, chance: 0, left: 30 });
    }
    if (m.doing === "wander") {
      const up = unit(m.at);
      const [c, s] = [(this.dice() - 0.5) * 3, this.dice() - 0.5];
      // Not too far from home, or from its mother; a starving hunter goes farther.
      const mother = m.grown < 1 && a.id === youngOf(a.id) ? this.all.get(a.id.slice(0, -1)) : undefined;
      const back = sub(mother?.at ?? a.home, m.at);
      m.heading = this.turn(m, length(back) > (mother ? 0.006 : a.hunts && m.hunger > 0.7 ? 0.06 : 0.022) ? back : add(add(m.heading, scale(cross(up, m.heading), c)), scale(m.heading, s)), 1);
    }
  }

  private turn(m: Mind, towards: Vec, share: number): Vec {
    const up = unit(m.at);
    const flat = (v: Vec) => sub(v, scale(up, dot(v, up)));
    const wish = flat(towards);
    if (length(wish) < 1e-9) return m.heading;
    let mixed = add(m.heading, scale(sub(unit(wish), m.heading), clamp(share)));
    // Straight behind: begin with a side step.
    if (length(flat(mixed)) < 0.05) mixed = cross(up, m.heading);
    return unit(flat(mixed));
  }

  private move(a: Animal, m: Mind, visitor: Vec | null, open: (at: Vec, swims: boolean) => boolean, dt: number): void {
    const wind = 0.45 + 0.55 * Math.min(1, m.breath * 3);
    // The old and the starving are slow.
    const able = (m.age > 0.88 * m.span ? 0.65 : 1) * (0.5 + 0.5 * m.health);
    const wish = able * { carry: 0, wander: a.pace, sleep: 0, scavenge: a.pace * 1.6, court: metres(m.at, this.all.get(m.prey ?? "")?.at ?? m.at) > 1 + 1.1 * a.tall ? a.pace * 1.3 : 0, hunt: a.pace * RUN * 1.15 * wind, guard: a.pace * RUN * 1.3 * wind, follow: visitor && metres(m.at, visitor) > 2.5 + 1.3 * a.tall ? a.pace * 1.8 : 0, flee: a.pace * RUN * wind, rest: a.swims ? 0.2 : 0, eat: a.swims && !a.hunts ? 0.4 * a.pace : 0, watch: 0, dead: 0 }[m.doing];
    m.speed += (wish - m.speed) * (1 - Math.exp(-dt * 3));
    if ((m.doing === "watch" || m.doing === "follow") && visitor) m.heading = this.turn(m, sub(visitor, m.at), 3 * dt);
    m.looked -= dt;
    if (m.looked <= 0 && m.speed > 0.05) {
      m.looked = 0.2;
      // The shore: turn round, a little to one side.
      if (!open(add(m.at, scale(m.heading, (1 + m.speed * 0.4) / 1000)), a.swims)) {
        m.heading = this.turn(m, add(scale(m.heading, -1), scale(cross(unit(m.at), m.heading), this.dice() - 0.5)), 1);
        m.speed = 0;
        if (m.doing === "hunt") [m.doing, m.left, m.prey] = ["rest", 3, null];
      }
    }
    const size = length(m.at);
    m.at = scale(unit(add(m.at, scale(m.heading, (m.speed * dt) / 1000))), size);
    m.heading = this.turn(m, m.heading, 0);
    m.walked += m.speed * dt;
  }
}
