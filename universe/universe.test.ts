import assert from "node:assert/strict";
import { test } from "node:test";
import { generateSystem, positionOf } from "../src/index.ts";
import { appearance, blackbody, planetRadius, starRadius } from "./appearance.ts";
import { AU, dominantBody, length, offset, rebase, STAR, sub, systemPositions, type Place, type Vec } from "./coordinates.ts";
import { Flight, IDLE, speedLimit, type Surroundings } from "./flight.ts";
import { PlanetModel } from "./planet.ts";
import { QUALITY } from "./quality.ts";
import { starCatalogue } from "./sky.ts";
import { StarModel } from "./star.ts";
import { obey } from "./simulation.ts";
import { beyondHorizon, childrenOf, DEEPEST, landHeight, needsSplit, seaLevel, tileKey, tilePoint, type Tile } from "./terrain.ts";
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
  assert.ok(lowest > 0.2 && ship.altitude < 1, `${lowest} ${ship.altitude}`);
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
