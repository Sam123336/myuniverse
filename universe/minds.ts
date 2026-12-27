/** What animals near the traveller want, and how it goes: hunger, fear and tiredness set the odds, dice decide. */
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
export type Doing = "guard" | "follow" | "wander" | "rest" | "eat" | "hunt" | "flee" | "watch" | "dead";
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
const LIES = 22;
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
  private readonly dice: () => number;
  constructor(dice: () => number = Math.random) {
    this.dice = dice;
  }

  /**
   * @param animals everyone near; those left out are forgotten
   * @param visitor a traveller on foot, whom they notice
   * @param open whether an animal of land or sea can be at a point
   * @param clear where an animal must be so as not to be inside something
   */
  step(dt: number, animals: Animal[], visitor: Vec | null, open: (at: Vec, swims: boolean) => boolean, clear?: (a: Animal, m: Mind) => Vec): void {
    const here = new Map(animals.map((a) => [a.id, a]));
    for (const id of this.all.keys()) if (!here.has(id)) this.all.delete(id);
    for (const a of animals) if (!this.all.has(a.id)) this.all.set(a.id, this.wake(a.at, a.deep, 1));
    for (const a of animals) {
      const m = this.all.get(a.id)!;
      m.left -= dt;
      if (m.doing === "dead") {
        m.speed = 0;
        m.grown = clamp(m.left / 3);
        // ponytail: another of its kind grows up at home; true losses are counted by the engine, not here.
        if (m.left <= 0) this.all.set(a.id, this.wake(a.home, a.deep, 0.02));
        continue;
      }
      m.grown = Math.min(1, m.grown + dt / 12);
      m.hunger = clamp(m.hunger + (m.doing === "eat" ? (a.hunts ? -0.09 : -0.07) : 1 / (a.hunts ? 80 : 60)) * dt);
      const running = m.doing === "hunt" || m.doing === "flee" || m.doing === "guard";
      m.breath = clamp(m.breath + (running ? -0.075 : m.doing === "rest" ? 0.12 : 0.05) * dt);
      if (a.nature === "protective" && this.guard(a, m, animals, here, dt)) void 0;
      else if (m.doing !== "hunt" && a.nature !== "peaceful") this.beware(a, m, animals, visitor, dt);
      if (m.doing === "guard") void 0;
      else if (m.doing === "hunt") this.chase(a, m, here.get(m.prey ?? ""), dt);
      else if (m.left <= 0) this.decide(a, m, animals, visitor);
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
    };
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
      const danger = b.hunts && b.species !== a.species && (other.prey === a.id ? gap < (a.smart ? SIGHT : 22) : !a.hunts && other.doing !== "eat" && gap < NEAR && b.tall > 0.5 * a.tall);
      // Seen by a neighbour, though a lone animal may miss it for a moment.
      const alarm = a.herd && b.species === a.species && other.doing === "flee" && gap < 14;
      if ((danger || alarm) && gap < worst && (m.doing === "flee" || this.dice() < 3 * dt)) [worst, from] = [gap, danger ? other.at : sub(m.at, scale(other.heading, 0.01))];
    }
    const near = visitor ? metres(m.at, visitor) : Infinity;
    if (!a.hunts && !a.smart && !a.nature && near < Math.min(7, 3 + 9 / a.tall) && near < worst) from = visitor;
    if (!from) return;
    m.doing = "flee";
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
      Object.assign(target, { doing: "dead", left: LIES, prey: null });
      Object.assign(m, { doing: "eat", prey: null, left: 9 + 4 * this.dice() });
    } else {
      this.escaped++;
      // A narrow escape wakes every muscle.
      Object.assign(target, { doing: "flee", left: 5, breath: 1 });
      rest();
    }
  }

  /** Weigh what could be done now, then let chance choose. */
  private decide(a: Animal, m: Mind, animals: Animal[], visitor: Vec | null): void {
    let [best, prey, chance] = [0, null as string | null, 0];
    if (a.hunts && a.nature !== "peaceful")
      for (const b of animals) {
        const other = this.all.get(b.id)!;
        if ((b.hunts && b.tall > 0.8 * a.tall) || b.species === a.species || b.swims !== a.swims || other.doing === "dead" || other.grown < 0.5) continue;
        const gap = metres(m.at, other.at);
        const c = catchChance(a, b, m.breath, other.breath);
        const worth = gap < SIGHT ? c / (0.4 + gap / SIGHT) : 0;
        if (worth > best) [best, prey, chance] = [worth, b.id, c];
      }
    const seen = visitor && metres(m.at, visitor) < 18;
    const weights: [Doing, number][] = [
      ["hunt", prey ? 4 * m.hunger ** 1.5 * (a.smart ? 2 * chance ** 2 : chance) * m.breath * (a.nature === "fierce" ? 2 : 1) : 0],
      ["eat", a.hunts && a.nature !== "peaceful" ? 0 : 1.6 * m.hunger],
      ["rest", 0.15 + 1.2 * (1 - m.breath) + 0.4 * (1 - m.hunger)],
      ["wander", 0.35 + 0.3 * m.hunger],
      ["watch", seen ? (a.smart ? 1.4 : a.hunts ? 0.6 : 0.2) : 0],
      ["follow", visitor && a.nature === "curious" && metres(m.at, visitor) < 60 ? 4 : 0],
    ];
    const total = weights.reduce((n, [, w]) => n + w, 0);
    m.odds = weights.filter(([, w]) => w / total > 0.005).map(([d, w]): [Doing, number] => [d, w / total]).sort((x, y) => y[1] - x[1]);
    let roll = this.dice() * total;
    m.doing = (weights.find(([, w]) => (roll -= w) < 0) ?? weights[3]!)[0];
    m.prey = m.doing === "hunt" ? prey : null;
    m.chance = chance;
    m.left = 2 + 4 * this.dice();
    if (m.doing === "wander") {
      const up = unit(m.at);
      const [c, s] = [(this.dice() - 0.5) * 3, this.dice() - 0.5];
      // Not too far from home.
      const back = sub(a.home, m.at);
      m.heading = this.turn(m, length(back) > 0.022 ? back : add(add(m.heading, scale(cross(up, m.heading), c)), scale(m.heading, s)), 1);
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
    const wish = { wander: a.pace, hunt: a.pace * RUN * 1.15 * wind, guard: a.pace * RUN * 1.3 * wind, follow: visitor && metres(m.at, visitor) > 2.5 + 1.3 * a.tall ? a.pace * 1.8 : 0, flee: a.pace * RUN * wind, rest: a.swims ? 0.2 : 0, eat: a.swims && !a.hunts ? 0.4 * a.pace : 0, watch: 0, dead: 0 }[m.doing];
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
