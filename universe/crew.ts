/** The other pilots: where they were a moment ago, smoothly, and their ships and suits. */
import { Group, Matrix4, Quaternion, Vector3 } from "three";
import { Astronaut } from "./astronaut.ts";
import { add, length, offset, scale, sub, unit, type Place, type Vec } from "./coordinates.ts";
import type { Sighting, Whereabouts } from "./online.ts";
import type { ShipCopy } from "./ship.ts";

/** Others are drawn this long ago, ms, so that there is a next position to move towards. */
const BEHIND = 1600;
/** Metres within which a ship is drawn; beyond, only a name. */
const FAR = 4e4;

const between = (a: Place, b: Place, t: number): Place => (a.body === b.body ? { body: a.body, at: add(a.at, scale(sub(b.at, a.at), t)) } : t < 0.5 ? a : b);

/** Positions of one pilot over the last seconds. */
export class Track {
  private readonly seen: { time: number; at: Whereabouts }[] = [];
  add(time: number, at: Whereabouts): void {
    const last = this.seen.at(-1);
    // The same report, heard again.
    if (last && time < last.time + 50) return;
    this.seen.push({ time, at });
    if (this.seen.length > 8) this.seen.shift();
  }
  get last() {
    return this.seen.at(-1)?.time ?? -Infinity;
  }
  at(time: number): Whereabouts | undefined {
    const next = this.seen.findIndex((s) => s.time >= time);
    if (next <= 0) return (next === 0 ? this.seen[0] : this.seen.at(-1))?.at;
    const [a, b] = [this.seen[next - 1]!, this.seen[next]!];
    const t = (time - a.time) / (b.time - a.time);
    const turn = new Quaternion().fromArray(a.at.turn).slerp(new Quaternion().fromArray(b.at.turn), t).toArray();
    const [f, g] = [a.at.foot, b.at.foot];
    return {
      ship: between(a.at.ship, b.at.ship, t), turn, thrust: a.at.thrust + (b.at.thrust - a.at.thrust) * t,
      ...(g && { foot: f ? { ...between(f, g, t), face: add(scale(f.face as Vec, 1 - t), scale(g.face as Vec, t)), speed: f.speed + (g.speed - f.speed) * t, state: g.state } : g }),
    };
  }
}

interface Mate {
  colour: string;
  track: Track;
  ship: ShipCopy;
  suit: Astronaut;
  walked: number;
  tag: HTMLElement;
  range: HTMLElement;
}

export class Crew {
  readonly group = new Group();
  private readonly mates = new Map<string, Mate>();
  private readonly makeShip: (colour: string) => ShipCopy;
  /** Metres to the farthest ship drawn. */
  reach = 0;

  constructor(makeShip: (colour: string) => ShipCopy) {
    this.makeShip = makeShip;
  }
  get size() {
    return this.mates.size;
  }

  hear(now: number, sightings: Sighting[]): void {
    for (const s of sightings) {
      let mate = this.mates.get(s.name);
      if (mate && mate.colour !== s.colour) {
        this.leave(s.name);
        mate = undefined;
      }
      if (!mate) {
        const tag = Object.assign(document.createElement("div"), { className: "label mate" });
        const range = document.createElement("span");
        tag.append(Object.assign(document.createElement("b"), { textContent: s.name }), range);
        tag.style.setProperty("--mine", s.colour);
        document.getElementById("mates")!.append(tag);
        this.mates.set(s.name, (mate = { colour: s.colour, track: new Track(), ship: this.makeShip(s.colour), suit: new Astronaut(s.colour), walked: 0, tag, range }));
        this.group.add(mate.ship.body, mate.suit.group);
      }
      mate.track.add(now - s.age, s.at);
    }
    for (const [name, { track }] of this.mates) if (now - track.last > 16_000) this.leave(name);
  }
  private leave(name: string): void {
    const mate = this.mates.get(name)!;
    this.group.remove(mate.ship.body, mate.suit.group);
    mate.ship.dispose();
    mate.suit.dispose();
    mate.tag.remove();
    this.mates.delete(name);
  }

  /** @param show places a name on screen: metres from the eye, and the element */
  update(now: number, dt: number, seconds: number, eye: Place, positions: Vec[], show: (at: Vec, tag: HTMLElement, range: HTMLElement) => void): void {
    this.reach = 0;
    for (const { track, ship, suit, tag, range } of this.mates.values()) {
      const at = track.at(now - BEHIND);
      ship.body.visible = suit.group.visible = false;
      if (!at || [at.ship, at.foot].some((p) => p && p.body >= positions.length)) continue;
      const away = scale(offset(eye, at.ship, positions), 1000);
      if (length(away) < FAR) {
        ship.body.visible = true;
        ship.body.position.fromArray(away);
        ship.body.quaternion.fromArray(at.turn);
        ship.update(at.thrust, seconds);
        this.reach = Math.max(this.reach, length(away));
      }
      let mark = add(away, [0, 0, 0]);
      if (at.foot) {
        const stand = new Vector3(...unit(at.foot.at));
        const face = new Vector3(...(at.foot.face as Vec)).negate();
        face.addScaledVector(stand, -face.dot(stand)).normalize();
        mark = scale(offset(eye, at.foot, positions), 1000);
        suit.group.visible = length(mark) < 2000;
        suit.group.position.fromArray(mark);
        suit.group.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(new Vector3().crossVectors(stand, face), stand, face));
        const mate = [...this.mates.values()].find((m) => m.suit === suit)!;
        mate.walked += at.foot.speed * dt;
        suit.pose({ speed: at.foot.speed, walked: mate.walked, grounded: at.foot.state === 0, flying: at.foot.state === 2, swimming: at.foot.state === 3 }, seconds);
        mark = add(mark, stand.multiplyScalar(2.1).toArray() as Vec);
      }
      show(mark, tag, range);
    }
  }
}
