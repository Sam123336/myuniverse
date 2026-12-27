import { turnBack } from "./screen.ts";
import { random } from "../src/rng.ts";
import { plan } from "./city.ts";
import { clearOf, topUnder, type Solid } from "./solid.ts";
import { Contest } from "./challenge.ts";
import { Track } from "./crew.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { generateSystem, positionOf, SHOWCASE } from "../src/index.ts";
import { appearance, blackbody, planetRadius, starRadius } from "./appearance.ts";
import { add, AU, dominantBody, length, offset, rebase, scale, STAR, sub, systemPositions, unit, type Place, type Vec } from "./coordinates.ts";
import { Creatures } from "./creatures.ts";
import { Flight, IDLE, speedLimit, type Surroundings } from "./flight.ts";
import { catchChance, Minds, youngOf, type Animal } from "./minds.ts";
import { PlanetModel } from "./planet.ts";
import { QUALITY } from "./quality.ts";
import { starCatalogue } from "./sky.ts";
import { StarModel } from "./star.ts";
import { obey, save } from "./simulation.ts";
import { beyondHorizon, childrenOf, DEEPEST, landHeight, needsSplit, seaLevel, tileAt, tileKey, tilePoint, type Tile } from "./terrain.ts";
import { Walker, type Ground, type Steps } from "./walker.ts";
import { Vector3 } from "three";

const system = generateSystem(3);
const orbits = system.bodies.map((b) => b.orbit);
const at = (time: number) => systemPositions(system.star, orbits, time);
const looks = system.bodies.map((b) => appearance(b.world, system.star));
const near = (a: number, b: number, tolerance: number) => assert.ok(Math.abs(a - b) <= tolerance, `${a} is not ${b} ± ${tolerance}`);
const around = (time: number): Surroundings => ({ positions: at(time), starRadius: starRadius(system.star), radii: looks.map((l) => l.radius), ground: () => 0 });

test("the same seed always gives the same sky, and another seed another one", () => {
  const [a, b, c] = [starCatalogue(3, 500), starCatalogue(3, 500), starCatalogue(4, 500)];
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.position, c.position);
  assert.ok(a.position.every(Number.isFinite) && a.brightness.every((x) => x > 0));
});

test("planets are drawn where the simulation has them, at a size that follows from their gravity", () => {
  for (const time of [0, 12.5, 4000]) {
    at(time).forEach((p, i) => {
      const { x, y, distance } = positionOf(system.star, orbits[i]!, time);
      near(p[0], x * AU, 1);
      near(p[2], -y * AU, 1);
      near(length(p), distance * AU, 1);
    });
  }
  near(planetRadius(1), 6371, 1e-6);
  looks.forEach((l, i) => near(l.radius, planetRadius(system.bodies[i]!.world.planet.gravity), 1e-6));
});

test("the star's size and colour follow from its light and temperature", () => {
  near(starRadius({ mass: 1, luminosity: 1, temperature: 5772 }), 695_700, 1);
  near(starRadius({ mass: 1, luminosity: 4, temperature: 5772 }), 1_391_400, 1);
  const [red, white, blue] = [blackbody(3200), blackbody(6600), blackbody(15000)];
  assert.ok(red[0] > 2 * red[2] && Math.min(...white) > 0.9 && blue[2] > 1.5 * blue[0]);
});

test("moving the origin to another body moves nothing", () => {
  const positions = at(77);
  const ship: Place = { body: 1, at: [9000.125, -20.5, 3000.0625] };
  const planet: Place = { body: 1, at: [0, 0, 0] };
  const before = offset(ship, planet, positions);
  const there = rebase(ship, STAR, positions);
  // Tens of metres: that is all 64-bit numbers lose at this distance from the star, and only for far-off things.
  assert.ok(length(sub(offset(there, planet, positions), before)) < 1e-3);
  assert.ok(length(sub(rebase(there, 1, positions).at, ship.at)) < 1e-3);
  // Near a planet its own frame is exact to well below a millimetre.
  const step = offset({ body: 1, at: ship.at }, { body: 1, at: [ship.at[0] + 1e-7, ship.at[1], ship.at[2]] }, positions);
  near(step[0], 1e-7, 1e-11);
  assert.equal(dominantBody(ship, positions), 1);
});

test("throttle, brake and reverse move the ship forwards, to a stop and backwards, without jerks", () => {
  const world = around(0);
  const ship = new Flight({ body: 1, at: [0, 0, 40000] });
  ship.face([1, 0, 0]);
  let jerk = 0;
  const run = (seconds: number, controls: Partial<typeof IDLE>) => {
    for (let i = 0; i < seconds * 60; i++) {
      const v = ship.velocity;
      ship.step(1 / 60, { ...IDLE, ...controls }, world);
      jerk = Math.max(jerk, length(sub(ship.velocity, v)) / speedLimit(ship.altitude));
    }
  };
  run(2, { thrust: 1 });
  assert.ok(ship.velocity[0] > 5000 && ship.throttle === 1);
  run(6, { brake: true });
  assert.ok(ship.speed < 5, `${ship.speed}`);
  const x = ship.place.at[0];
  run(3, { thrust: -1 });
  assert.ok(ship.throttle < 0 && ship.place.at[0] < x);
  assert.ok(jerk < 0.06, `${jerk}`);
  const before = ship.heading.clone();
  run(1, { yaw: 1 });
  const turned = (before.angleTo(ship.heading) * 180) / Math.PI;
  assert.ok(turned > 25 && turned < 70, `${turned}`);
});

test("the ship never enters the ground, even at full throttle", () => {
  const world = around(0);
  const ship = new Flight({ body: 0, at: [looks[0]!.radius + 5000, 0, 0] });
  ship.face([-1, 0, 0]);
  let lowest = Infinity;
  for (let i = 0; i < 60 * 40; i++) {
    ship.step(1 / 60, { ...IDLE, thrust: 1 }, world);
    lowest = Math.min(lowest, length(ship.place.at) - looks[0]!.radius);
  }
  assert.ok(lowest > 0.002 && ship.altitude < 1, `${lowest} ${ship.altitude}`);
});

for (const dt of [1 / 60, 1 / 20])
  test(`flies from world to world while they orbit, in one smooth path (${Math.round(1 / dt)} frames a second)`, () => {
    let time = system.time;
    const ship = new Flight({ body: 1, at: [looks[1]!.radius * 1.5, 0, 0] });
    for (const target of [0, 2, STAR, 1]) {
      ship.autopilot = target;
      let [seconds, turn, clearance] = [0, 0, Infinity];
      while (ship.autopilot !== null && seconds < 240) {
        const before = ship.heading.clone();
        const left = ship.place.body;
        const altitude = ship.altitude;
        ship.step(dt, IDLE, around(time));
        // No leaps: in one frame the nearest surface comes or goes by no more than the ship's own speed allows.
        if (seconds > 0 && left === ship.place.body) assert.ok(Math.abs(ship.altitude - altitude) <= speedLimit(altitude) * 1.4 * dt + 250_000 * dt * Number(ship.nearest !== ship.place.body) + 1);
        turn = Math.max(turn, before.angleTo(ship.heading) / dt);
        clearance = Math.min(clearance, ship.altitude);
        time += 0.0036 * dt;
        seconds += dt;
      }
      assert.ok(seconds < 120, `took ${seconds} s to reach ${target}`);
      assert.ok(clearance > 100, `${clearance} km from a surface on the way to ${target}`);
      assert.ok(turn < 6, `turned ${turn} rad/s`);
      const radius = target === STAR ? starRadius(system.star) : looks[target]!.radius;
      near(length(rebase(ship.place, target, at(time)).at) / radius, target === STAR ? 5 : 2.9, 0.4);
    }
  });

const cover = (eye: Vec, detail: number): Tile[] => {
  const out: Tile[] = [];
  const visit = (t: Tile): unknown => (beyondHorizon(t, eye, 0.003) ? 0 : needsSplit(t, eye, detail) ? childrenOf(t).forEach(visit) : out.push(t));
  for (let face = 0; face < 6; face++) visit({ face, level: 0, x: 0, y: 0 });
  return out;
};
test("land gets finer on approach, without end or overload", () => {
  let last = 0;
  for (const height of [10, 3, 1, 0.3, 0.1, 0.01, 0.001, 0.0002]) {
    const tiles = cover([1 + height, 0.0001, 0.0002], 2.6);
    const deepest = Math.max(...tiles.map((t) => t.level));
    assert.ok(deepest >= last && deepest <= DEEPEST, `level ${deepest} at height ${height}`);
    // On the finest setting and before leaving out what is behind the camera.
    assert.ok(tiles.length < 900, `${tiles.length} tiles at height ${height}`);
    assert.equal(new Set(tiles.map(tileKey)).size, tiles.length);
    last = deepest;
  }
  assert.ok(last >= 11);
});

test("neighbouring tiles meet exactly, and point outwards", () => {
  for (let face = 0; face < 6; face++) {
    const [a, b] = [{ face, level: 3, x: 2, y: 5 }, { face, level: 3, x: 3, y: 5 }];
    for (const v of [0, 0.25, 1]) assert.ok(length(sub(tilePoint(a, 1, v), tilePoint(b, 0, v))) < 1e-12);
    near(length(tilePoint(a, 0.3, 0.7)), 1, 1e-12);
  }
});

test("the sea covers the share of the globe that the simulation asks for", () => {
  assert.equal(seaLevel(0, 5, 0), -9);
  const level = seaLevel(0.6, 5, 0);
  let wet = 0;
  for (let i = 0; i < 4000; i++) {
    const y = 1 - (2 * i + 1) / 4000;
    const r = Math.sqrt(1 - y * y);
    wet += Number(landHeight([r * Math.cos(i * 2.4), y, r * Math.sin(i * 2.4)], 5, 0) < level);
  }
  near(wet / 4000, 0.6 * 0.94, 0.03);
});

test("a planet streams tiles in, hands over from coarse to fine, and gives everything back", () => {
  const q = QUALITY.performance;
  const planet = new PlanetModel(9, looks[0]!, q);
  let [made, freed] = [0, 0];
  const count = () => {
    for (const p of planet.pieces.values()) {
      const g = p.mesh.geometry as typeof p.mesh.geometry & { seen?: true };
      if (g.seen) continue;
      g.seen = true;
      made++;
      g.addEventListener("dispose", () => freed++);
    }
  };
  const look = (height: number, seconds: number) => {
    planet.update([looks[0]!.radius * (1 + height), 1, 2], [1, 0, 0], new Vector3(1, 1, 1), seconds, 0.001, q, 20);
    count();
  };
  look(1, 0);
  assert.ok(planet.drawn >= 1, "something is drawn in the very first frame");
  for (let i = 1; i < 40; i++) {
    look(0.02, i * 0.016);
    assert.ok(planet.drawn >= 1);
  }
  const fine = planet.deepest;
  assert.ok(fine >= 4, `level ${fine}`);
  for (let i = 0; i < 5; i++) look(3, 20 + i);
  assert.ok(planet.deepest < fine && planet.pieces.size < made, "fine tiles are dropped after leaving");
  planet.dispose();
  assert.equal(freed, made);
  assert.equal(planet.pieces.size, 0);
  new StarModel(system.star).dispose();
});

test("the page sees the engine's own system, and skipping time moves that same system", () => {
  const first = obey({ type: "start", seed: 3 });
  assert.equal(first.planets.length, system.bodies.length);
  // It has aged a few years by the time life has settled.
  near(first.star.luminosity, system.star.luminosity, 1e-6);
  first.planets.forEach((p, i) => assert.equal(p.gravity, system.bodies[i]!.world.planet.gravity));
  const later = obey({ type: "advance", cycles: 5 });
  near(later.time - first.time, 5, 1e-9);
  const old = obey({ type: "skip", years: 1000 });
  near((old.time - later.time) / 31.5576, 1000, 2);
});

test("a tile is found again from any point inside it", () => {
  for (let face = 0; face < 6; face++)
    for (const [u, v] of [[0.1, 0.9], [0.5, 0.5], [0.93, 0.07]] as const) {
      const tile = { face, level: 16, x: 12345, y: 54321 };
      assert.deepEqual(tileAt(tilePoint(tile, u, v), 16), tile);
    }
});

test("lands upright, just above a chosen place", () => {
  const ship = new Flight({ body: 1, at: [0, 0, looks[1]!.radius * 2.9] });
  const world = around(system.time);
  const sun = unit(scale(world.positions[1]!, -1));
  const site = unit([sun[0] + 0.3, 0.5, sun[2]]);
  ship.autopilot = 1;
  ship.site = site;
  let seconds = 0;
  for (; ship.autopilot !== null && seconds < 180; seconds += 1 / 30) ship.step(1 / 30, IDLE, world);
  assert.ok(seconds < 90, `${seconds}`);
  assert.ok(ship.landed && ship.altitude < 0.004 && ship.altitude >= 0.002, `${ship.altitude}`);
  assert.ok(length(sub(unit(ship.place.at), site)) < 0.01);
  const up = new Vector3(0, 1, 0).applyQuaternion(ship.heading);
  assert.ok(up.dot(new Vector3(...site)) > 0.9, `${up.dot(new Vector3(...site))}`);
});

test("creatures stand around a landed ship, more where more is alive, and leave with it", () => {
  const view = obey({ type: "start", seed: 2, design: SHOWCASE });
  assert.deepEqual({ ...obey({ type: "start", seed: 2, saved: save() }), away: 0 }, view, "a saved system carries on");
  const p = view.planets[0]!;
  const model = new PlanetModel(9, p.look, QUALITY.performance);
  const creatures = new Creatures();
  const at: Vec = [p.look.radius + model.ground([1, 0, 0]) + 0.1, 0, 0];
  const show = (alive: number, altitude = 0.1) => {
    const world = { ...p, regions: p.regions.map((r) => ({ ...r, alive })) };
    for (let i = 0; i < 30; i++) creatures.update(at, at, altitude, model, world, [1, 0, 0], new Vector3(1, 1, 1), i);
    return creatures.shown;
  };
  const [few, many] = [show(10), show(1e5)];
  assert.ok(few > 10 && many > 2 * few, `${few} ${many}`);
  assert.equal(show(0), 0);
  assert.equal(show(1e5, 50), 0);
});

test("the ship lands by hand, stays put, and takes off again", () => {
  const world = around(0);
  const r = looks[1]!.radius;
  const ship = new Flight({ body: 1, at: [r + 1, 0, 0] });
  ship.face([0, -0.3, 1]);
  const run = (seconds: number, controls: Partial<typeof IDLE>) => {
    for (let i = 0; i < seconds * 60; i++) ship.step(1 / 60, { ...IDLE, ...controls }, world);
  };
  run(30, { lift: -1 });
  assert.ok(ship.landed && ship.speed === 0);
  near(ship.altitude, 0.0026, 1e-4);
  run(3, {});
  const [at, up] = [ship.place.at, new Vector3(0, 1, 0).applyQuaternion(ship.heading)];
  assert.ok(up.x > 0.99, "stands level");
  run(5, {});
  assert.deepEqual(ship.place.at, at);
  run(4, { lift: 1 });
  assert.ok(!ship.landed && ship.altitude > 0.03, `${ship.altitude}`);
  run(30, { lift: -1 });
  run(4, { thrust: 1 });
  assert.ok(!ship.landed && ship.altitude > 0.007 && ship.throttle > 0.5, "the throttle takes off too");
});

test("walks on the ground, jumps higher where gravity is weak, and swims", () => {
  const flat: Ground = { radius: 5000, height: () => 0.5, water: () => false, bed: () => 0.5, gravity: 1 };
  const still: Steps = { ahead: 0, right: 0, run: false, jump: false, dive: 0, tilt: 0 };
  const start = () => new Walker({ body: 0, at: [5000.5, 0, 0] }, [0, 0, 1]);
  const go = (w: Walker, seconds: number, steps: Partial<Steps>, ground = flat) => {
    let top = 0;
    for (let i = 0; i < seconds * 60; i++) {
      w.step(1 / 60, { ...still, ...steps }, ground);
      top = Math.max(top, w.height(ground));
    }
    return top;
  };
  const w = start();
  go(w, 10, { ahead: 1 });
  near(w.place.at[2] * 1000, 32, 3);
  near(length(w.place.at), 5000.5, 1e-6);
  w.turn(Math.PI / 2);
  go(w, 5, { ahead: 1, run: true });
  assert.ok(Math.abs(w.place.at[1]) * 1000 > 40 && w.grounded);
  const jump = (gravity: number) => {
    const [who, ground] = [start(), { ...flat, gravity }];
    who.step(1 / 60, { ...still, jump: true }, ground);
    const top = go(who, 6, {}, ground);
    assert.ok(who.grounded);
    return top;
  };
  assert.ok(jump(0.3) > 2 * jump(1));
  assert.ok(go(start(), 3, { jump: true }) > 8, "the jetpack climbs");
  const swimmer = start();
  go(swimmer, 1, {}, { ...flat, water: () => true, bed: () => 0.4 });
  assert.ok(swimmer.swimming && length(swimmer.place.at) < 5000.4995);
  // Turning right around never loses the direction.
  const back = start();
  go(back, 1, { ahead: 1 });
  go(back, 2, { ahead: -1 });
  assert.ok(back.facing[2] < -0.9);
});

test("other pilots move smoothly between reports", () => {
  const track = new Track();
  const at = (x: number, body = 0) => ({ ship: { body, at: [x, 0, 0] as Vec }, turn: [0, 0, 0, 1], thrust: 0 });
  track.add(1000, at(0));
  track.add(2000, at(10));
  track.add(2010, at(99)); // The same report again, timed slightly differently.
  near(track.at(1500)!.ship.at[0], 5, 1e-9);
  assert.equal(track.at(500)!.ship.at[0], 0);
  assert.equal(track.at(9000)!.ship.at[0], 10);
  track.add(3000, at(1e6, 1));
  assert.deepEqual(track.at(2900)!.ship, { body: 1, at: [1e6, 0, 0] }, "a new reference point is a jump, not a flight through space");
});

test("challenges can be finished by going where they point", () => {
  for (const kind of ["run", "rings"] as const) {
    const c = new Contest(kind, 0, [5000, 0, 0], [0, 0, 1], () => 5000, 5);
    assert.equal(c.points.length, 8);
    let from: Vec = [5000, 0, 0];
    for (const p of [...c.points]) {
      const gap = length(sub(p, from)) * 1000;
      assert.ok(kind === "run" ? gap > 15 && gap < 60 : gap > 300 && gap < 800, `${gap}`);
      assert.ok(!c.done);
      c.step(1, from, null);
      c.step(1, p, null);
      from = p;
    }
    assert.ok(c.done && c.seconds > 8);
  }
  const s = new Contest("survey", 0, [5000, 0, 0], [0, 0, 1], () => 5000, 2);
  for (const id of ["a", "a", "b"]) s.step(1, [5000, 0, 0], { id, distance: 3 });
  assert.ok(s.done && s.seconds === 3);
});

test("time passes while nobody looks", () => {
  const first = obey({ type: "start", seed: 3 });
  assert.equal(first.away, 0);
  const state = JSON.parse(save());
  state.at = Date.now() - 86_400_000 / 4;
  const back = obey({ type: "start", seed: 3, saved: JSON.stringify(state) });
  near(back.away, 250_000, 500);
  // Not yet lived through: saving now must not lose the absence.
  near((Date.now() - JSON.parse(save()).at) / 86_400_000, 0.25, 0.001);
  const later = obey({ type: "skip", years: back.away });
  assert.ok(later.away === 0 && later.time > first.time + 7e6);
  assert.ok(Date.now() - JSON.parse(save()).at < 60_000);
});

const still = (id: string, more: Partial<Animal> = {}): Animal => ({ id, species: more.hunts ? "h" : "g", home: [6000, 0, 0], at: [6000, 0, 0], deep: 0, hunts: false, swims: false, tall: 2, pace: 1.5, herd: false, smart: false, ...more });
const seeded = (n: number) => () => ((n = (n * 16807) % 2147483647) / 2147483647);

test("bigger, faster hunters catch more, and herds protect", () => {
  const [hunter, prey] = [still("h", { hunts: true }), still("g")];
  assert.ok(catchChance({ ...hunter, tall: 6 }, prey) > catchChance(hunter, prey));
  assert.ok(catchChance(hunter, { ...prey, pace: 4 }) < catchChance(hunter, prey));
  assert.ok(catchChance(hunter, { ...prey, herd: true }) < catchChance(hunter, prey));
});

test("hunters hunt, prey flees, and some of each succeed", () => {
  const minds = new Minds(seeded(7));
  const animals = Array.from({ length: 12 }, (_, i) => still(`${i}`, { hunts: i < 3, at: [6000, (i % 4) * 0.008, Math.floor(i / 4) * 0.008], home: [6000, (i % 4) * 0.008, Math.floor(i / 4) * 0.008] }));
  const seen = new Set<string>();
  for (let t = 0; t < 600; t += 0.05) {
    minds.step(0.05, animals, null, () => true);
    for (const m of minds.all.values()) {
      seen.add(m.doing);
      assert.ok(m.at.every(Number.isFinite) && Math.abs(length(m.at) - 6000) < 1e-3);
    }
  }
  assert.ok(minds.caught > 0 && minds.escaped > 0, `${minds.caught} caught, ${minds.escaped} escaped`);
  for (const doing of ["hunt", "flee", "eat", "rest", "wander", "dead"]) assert.ok(seen.has(doing), doing);
});

test("land animals stay out of the sea and swimmers in it", () => {
  const minds = new Minds(seeded(3));
  const sea = (p: Vec) => p[1] > 0;
  const animals = [...Array(8).keys()].map((i) => still(`${i}`, { swims: i > 3, at: [6000, i > 3 ? 0.006 : -0.006, i * 0.004], home: [6000, i > 3 ? 0.006 : -0.006, i * 0.004] }));
  for (let t = 0; t < 300; t += 0.05) {
    minds.step(0.05, animals, null, (p, swims) => sea(p) === swims);
    for (const a of animals) assert.equal(sea(minds.all.get(a.id)!.at), a.swims);
  }
});

test("landing works from anywhere, even low over the far side", () => {
  for (const start of [15, 500]) for (const angle of [0.5, 2.5, 3.1]) {
    const ship = new Flight({ body: 0, at: [6000 + start, 0, 0] });
    ship.autopilot = 0;
    ship.site = unit([Math.cos(angle), Math.sin(angle), 0.1]);
    const world = { positions: [[1.5e8, 0, 0] as Vec], radii: [6000], starRadius: 7e5, ground: () => 0 };
    let t = 0;
    for (; !ship.landed && t < 150; t += 1 / 30) ship.step(1 / 30, IDLE, world);
    assert.ok(ship.landed, `from ${start} km, ${angle} rad away: still up after ${t} s`);
  }
});

test("a diver sinks to the bottom, comes up again and floats", () => {
  const sea: Ground = { radius: 5000, height: () => 0, bed: () => -0.2, water: () => true, gravity: 1 };
  const still: Steps = { ahead: 0, right: 0, run: false, jump: false, dive: 0, tilt: 0 };
  const w = new Walker({ body: 0, at: [5000, 0, 0] }, [0, 0, 1]);
  const go = (seconds: number, steps: Partial<Steps>) => { for (let t = 0; t < seconds; t += 1 / 30) w.step(1 / 30, { ...still, ...steps }, sea); };
  go(1, {});
  assert.ok(w.swimming && Math.abs(length(w.place.at) - 5000 + 0.00115) < 1e-4, "floats");
  go(30, { dive: 1 });
  assert.ok(w.depth > 199 && w.depth < 200.1 && w.clear < 0.5, `${w.depth} m deep`);
  const x = w.walked;
  go(3, {});
  assert.ok(w.depth > 198, "stays down");
  go(4, { ahead: 1, tilt: 0.5 });
  assert.ok(w.walked > x + 3 && w.depth < 199, "swims where it looks");
  go(40, { jump: true });
  assert.ok(w.depth < 2 || w.flying, "comes up");
});

test("the ship dives from the surface, reaches the bottom and returns", () => {
  const world: Surroundings = { positions: [[1.5e8, 0, 0]], radii: [6000], starRadius: 7e5, ground: () => 0, bed: () => -0.3 };
  const ship = new Flight({ body: 0, at: [6000.01, 0, 0] });
  const go = (seconds: number, lift: number, until: () => boolean) => { for (let t = 0; t < seconds && !until(); t += 1 / 30) ship.step(1 / 30, { ...IDLE, lift }, world); };
  go(20, -1, () => ship.landed);
  assert.ok(ship.landed && !ship.diving, "lands on the sea first");
  go(60, -1, () => ship.landed && ship.diving);
  go(60, -1, () => ship.landed);
  assert.ok(ship.diving && Math.abs(length(ship.place.at) - 5999.7) < 0.01, `at ${length(ship.place.at) - 6000} km`);
  go(60, 1, () => !ship.diving);
  assert.ok(!ship.diving && length(ship.place.at) > 6000, "comes up");
});

test("nobody stands inside anything solid", () => {
  const post: Solid = { id: "post", a: [1000, 0, 0], b: [1000, 0, 0], r: 1, low: -1, high: 3 };
  const out = clearOf([1000, 0.0005, 0], 0.4, 1.8, [post]);
  near(length(sub(out, post.a)) * 1000, 1.4, 1e-6);
  assert.equal(clearOf([1000, 0.002, 0], 0.4, 1.8, [post])[1], 0.002);
  // Above it, and under a wing.
  assert.equal(clearOf([1000.004, 0.0005, 0], 0.4, 1.8, [post])[1], 0.0005);
  assert.equal(clearOf([1000, 0.0005, 0], 0.4, 1.8, [{ ...post, low: 2.5 }])[1], 0.0005);
  const house: Solid = { id: "house", a: [1000, -0.004, 0], b: [1000, 0.004, 0], r: 5, low: -1, high: 5, boxed: true };
  for (let i = 0; i < 200; i++) {
    const [x, z] = [Math.sin(i * 1.7) * 0.007, Math.cos(i * 2.3) * 0.007];
    const p = clearOf([1000, x, z], 0.4, 1.8, [house]);
    assert.ok(Math.abs(p[1]) >= 0.0044 - 1e-9 || Math.abs(p[2]) >= 0.0054 - 1e-9, `${p}`);
  }
});

test("a walker is stopped by a wall, slides along it, and a vehicle stays out of the sea", () => {
  const wall: Solid = { id: "wall", a: [1000, 0.01, -0.05], b: [1000, 0.01, 0.05], r: 1, low: -5, high: 9, boxed: true };
  const land: Ground = { radius: 1000, gravity: 1, height: () => 0, water: (d) => d[2] > 0.0001, bed: () => -0.1, clear: (at) => clearOf(at, 0.35, 1.8, [wall]) };
  const steps: Steps = { ahead: 1, right: 0, run: true, jump: false, dive: 0, tilt: 0 };
  const walker = new Walker({ body: 0, at: [1000, 0, 0] }, [0, 1, 0]);
  for (let i = 0; i < 300; i++) walker.step(1 / 60, steps, land);
  assert.ok(walker.place.at[1] < 0.0087 && walker.place.at[1] > 0.008 && walker.speed < 1, `${walker.place.at} at ${walker.speed}`);
  const driver = new Walker({ body: 0, at: [1000, 0, 0] }, [0, 0, 1]);
  driver.riding = true;
  let fastest = 0;
  for (let i = 0; i < 1500; i++) {
    driver.step(1 / 60, steps, land);
    fastest = Math.max(fastest, driver.speed);
  }
  assert.ok(fastest > 20 && driver.place.at[2] < 0.1005 && driver.place.at[2] > 0.09, `${fastest} m/s, ${driver.place.at}`);
});

const dice = (seed: number) => {
  const state = { rngState: seed };
  return () => random(state);
};
test("temperaments change what animals do", () => {
  const at = (x: number, z: number): Vec => [1000, x / 1000, z / 1000];
  const animal = (id: string, species: string, x: number, more: Partial<Animal> = {}): Animal => ({ id, species, home: at(x, 0), at: at(x, 0), deep: 0, hunts: false, swims: false, tall: 1.5, pace: 1.5, herd: false, smart: false, ...more });
  const run = (nature: Animal["nature"]) => {
    const minds = new Minds(dice(5));
    const animals = [animal("w", "wolf", 0, { hunts: true, tall: 2 }), ...[1, 2, 3, 4].map((i) => animal(`d${i}`, "deer", 12 + i * 3, { nature }))];
    let guarded = 0;
    for (let i = 0; i < 12000; i++) {
      minds.step(1 / 20, animals, null, () => true);
      if (animals.some((a) => minds.all.get(a.id)?.doing === "guard")) guarded++;
    }
    return { guarded, caught: minds.caught };
  };
  const [plain, brave] = [run(undefined), run("protective")];
  assert.equal(plain.guarded, 0);
  assert.ok(brave.guarded > 0 && brave.caught < plain.caught, `${brave.caught} of the brave caught, ${plain.caught} of the plain`);
  const minds = new Minds(dice(3));
  const calm = [animal("p", "pet", 25, { nature: "curious" }), animal("x", "lamb", 28, { hunts: true, nature: "peaceful" })];
  let [closest, hunted] = [Infinity, false];
  for (let i = 0; i < 4000; i++) {
    minds.step(1 / 20, calm, at(0, 0), () => true);
    closest = Math.min(closest, length(sub(minds.all.get("p")!.at, at(0, 0))) * 1000);
    hunted ||= minds.all.get("x")!.doing === "hunt";
  }
  assert.ok(closest < 8 && !hunted, `came within ${closest} m`);
});

test("cities grow with their age, differ by kind of life, and leave their streets free", () => {
  for (const style of ["organic", "silicon", "machine"] as const) {
    let before = 0;
    for (let age = 1; age <= 6; age++) {
      const p = plan(style, age, 11);
      assert.ok(p.lots.length > before, `${style} ${age}: ${p.lots.length} lots`);
      before = p.lots.length;
      assert.equal(p.streets.length > 0, age >= 2);
      assert.equal(p.lots.some((l) => l.piece === "tower"), age >= 4);
      for (const l of p.lots)
        if (["house", "tower", "hall"].includes(l.piece)) for (const s of p.streets) for (const [x, z] of s.points) assert.ok(Math.hypot(x - l.x, z - l.z) > 3.5 + 3.3 * l.size, `${l.piece} on a street`);
    }
    assert.deepEqual(plan(style, 5, 11), plan(style, 5, 11));
  }
  assert.notDeepEqual(plan("organic", 4, 11).streets, plan("machine", 4, 11).streets);
});

test("what a god does reaches the page and is saved", () => {
  let view = obey({ type: "start", seed: 1, design: SHOWCASE });
  const planet = view.planets.findIndex((p) => p.species.some((s) => s.role === "grazer"));
  const id = view.planets[planet]!.species.find((s) => s.role === "grazer")!.id;
  obey({ type: "power", planet, species: id, power: "awaken" });
  obey({ type: "power", planet, species: id, power: "teach" });
  obey({ type: "temper", planet, species: id, nature: "curious" });
  obey({ type: "transmute", planet, ground: "diamond" });
  obey({ type: "build", planet, building: { kind: "city", at: [1, 0, 0] }, by: "They" });
  view = obey({ type: "start", seed: 1, saved: save() });
  const p = view.planets[planet]!;
  assert.deepEqual([p.people, p.age, p.ground, p.buildings.length, p.species.find((s) => s.id === id)!.nature], [id, 1, "diamond", 1, "curious"]);
  assert.ok(p.look.glitter > 0.9 && p.milestones.some((m) => /founded/.test(m.message)));
});

test("on a phone held upright, touches count from the turned page", () => {
  // The page's right is the glass's bottom, and its bottom the glass's left.
  assert.deepEqual(turnBack(0, 5, true).map((x) => x + 0), [5, 0]);
  assert.deepEqual(turnBack(-5, 0, true), [0, 5]);
  assert.deepEqual(turnBack(3, 4, false), [3, 4]);
});

test("the ground underfoot is finished first, so that boots do not sink into a rough one", () => {
  const planet = new PlanetModel(9, looks[0]!, QUALITY.cinematic);
  // High up on land: near is what is near the ground there, not near the sea.
  const up = Array.from({ length: 200 }, (_, i) => unit([1, Math.sin(i), Math.cos(i * 1.7)])).sort((a, b) => planet.ground(b) - planet.ground(a))[0]!;
  const eye = scale(up, looks[0]!.radius + planet.ground(up) + 0.002);
  const frames = (budget: number) => planet.update(eye, up, new Vector3(1, 1, 1), 1, 0.001, QUALITY.cinematic, budget);
  for (let i = 0; i < 3000 && planet.deepest < 17; i++) frames(0.01);
  assert.equal(planet.deepest, 17);
  assert.ok(planet.scene.children.length < 350, `${planet.scene.children.length} tiles before the last one`);
  planet.dispose();
});

/** Lets animals live for a while; the young are added as the game does. */
function live(minds: Minds, animals: Animal[], seconds: number, dark: boolean, each: () => void = () => {}): void {
  for (let t = 0; t < seconds; t += 0.05) {
    const all = animals.flatMap((a) => (minds.all.has(youngOf(a.id)) ? [a, { ...a, id: youngOf(a.id) }] : [a]));
    minds.step(0.05, all, null, () => true, undefined, dark);
    each();
  }
}
const spot = (i: number): Vec => [6000, (i % 4) * 0.01, Math.floor(i / 4) * 0.01];

test("animals pair up, have young that grow, sleep at night, and die of old age", () => {
  const herd = Array.from({ length: 8 }, (_, i) => still(`${i}`, { at: spot(i), home: spot(i) }));
  const share = (dark: boolean) => {
    const minds = new Minds(seeded(11));
    let [asleep, all, smallest] = [0, 0, 1];
    live(minds, herd, 500, dark, () => {
      for (const [id, m] of minds.all) {
        all++;
        asleep += Number(m.doing === "sleep");
        if (id === youngOf(id)) smallest = Math.min(smallest, m.grown);
      }
    });
    assert.ok(minds.born > 0 && minds.aged > 0 && smallest < 0.35, `${minds.born} born, ${minds.aged} aged, ${smallest}`);
    assert.equal(minds.caught, 0);
    return asleep / all;
  };
  const [day, night] = [share(false), share(true)];
  assert.ok(day > 0.02 && night > day * 1.3, `${day} by day, ${night} by night`);
});

test("hunters without prey starve, unless they eat plants or the weak of their own kind", () => {
  const pack = (grazes: boolean, tall: (i: number) => number) => {
    const minds = new Minds(seeded(4));
    live(minds, Array.from({ length: 6 }, (_, i) => still(`${i}`, { hunts: true, grazes, tall: tall(i), at: spot(i), home: spot(i) })), 400, false);
    return minds;
  };
  const [alike, mixed] = [pack(false, () => 2), pack(true, (i) => 1.5 + i * 0.3)];
  assert.ok(alike.starved > 0 && alike.caught === 0, `${alike.starved} starved, ${alike.caught} caught`);
  assert.ok(mixed.starved < alike.starved && mixed.caught > 0, `${mixed.starved} starved, ${mixed.caught} caught`);
});

test("grazers and hunters can be brought in where something grows, and nowhere else", () => {
  obey({ type: "start", seed: 2, design: SHOWCASE });
  const planet = obey({ type: "stock", planet: 0, region: "equator" }).planets[0]!;
  const there = (role: string) => planet.species.filter((s) => s.role === role && s.where["equator"]).length;
  assert.ok(there("grazer") > 0 && there("predator") > 0);
  const barren = planet.regions.find((r) => r.alive === 0);
  if (barren) assert.throws(() => obey({ type: "stock", planet: 0, region: barren.id }), /Nothing grows/);
});

test("one can stand on top of things, and falls off their edge", () => {
  const car = { id: "car", a: [5000, 0, -0.002] as Vec, b: [5000, 0, 0.002] as Vec, r: 1, low: 0, high: 1.5, boxed: true };
  const land: Ground = { radius: 5000, height: () => 0, water: () => false, bed: () => 0, gravity: 1, clear: (at) => clearOf(at, 0.35, 1.8, [car]), stand: (at) => topUnder(at, [car]) };
  const still: Steps = { ahead: 0, right: 0, run: false, jump: false, dive: 0, tilt: 0 };
  const w = new Walker({ body: 0, at: [5000.004, 0, 0] }, [0, 1, 0]);
  const up = () => (length(w.place.at) - 5000) * 1000;
  for (let i = 0; i < 180; i++) w.step(1 / 60, still, land);
  assert.ok(w.grounded && Math.abs(up() - 1.5) < 0.05, `${up()} m up`);
  for (let i = 0; i < 120; i++) w.step(1 / 60, { ...still, ahead: 1 }, land);
  assert.ok(w.grounded && Math.abs(up()) < 0.05, `${up()} m up`);
});

test("an animal carries its rider far from home, and stays where it is left", () => {
  const view = obey({ type: "start", seed: 2, design: SHOWCASE });
  const p = { ...view.planets[0]!, regions: view.planets[0]!.regions.map((r) => ({ ...r, alive: 1e5 })) };
  const model = new PlanetModel(9, p.look, QUALITY.performance);
  const creatures = new Creatures();
  let clock = 0;
  const frame = (d: Vec) => {
    const at = scale(d, p.look.radius + model.ground(d));
    creatures.update(at, at, 0, model, p, [1, 0, 0], new Vector3(1, 1, 1), (clock += 0.05), null, true);
    return at;
  };
  // Somewhere dry, with company.
  let start: Vec = [1, 0, 0];
  for (let k = 0; k < 40 && !creatures.rideable; k++) {
    start = unit([Math.cos(k), 0.3 * Math.sin(3 * k), Math.sin(k)]);
    for (let i = 0; i < 3; i++) if (!model.isSea(start)) frame(start);
  }
  const animal = creatures.rideable!;
  assert.ok(animal.seat > 0.3 * animal.tall && animal.seat < animal.tall, `${animal.seat} of ${animal.tall} m`);
  creatures.mount();
  let at = start;
  for (let i = 0; i < 100; i++) {
    at = frame(unit(add(start, [0, 0, (i * 0.01) / p.look.radius])));
    assert.ok(creatures.carry(at, [0, 1, 0], 10, i), `lost after ${i * 10} m`);
  }
  creatures.dismount();
  for (let i = 0; i < 5; i++) frame(unit(at));
  assert.ok(creatures.rideable!.distance < 5 && creatures.rideable!.species === animal.species);
});
