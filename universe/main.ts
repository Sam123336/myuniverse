/** The playable page: ties the simulation, the ship, the cameras and the renderer together. */
import { measure, screen, turnBack } from "./screen.ts";
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, FogExp2, LineSegments, Matrix4, PMREMGenerator, PointLight, Quaternion, Scene, ShaderMaterial, Vector3,
} from "three";
import { blackbody, blend, type Appearance } from "./appearance.ts";
import { add, AU, length, LIGHT_YEAR, offset, rebase, scale, STAR, sub, systemPositions, unit, type Place, type Vec } from "./coordinates.ts";
import { Astronaut } from "./astronaut.ts";
import { AHEAD, Cities, siteFor, styleOf } from "./city.ts";
import { clearOf, topUnder, type Solid } from "./solid.ts";
import { blobs, Creatures, regionAt } from "./creatures.ts";
import type { Mind } from "./minds.ts";
import { Flight, GEAR, IDLE, slopeAt, type Controls, type Surroundings } from "./flight.ts";
import { Contest, RULES } from "./challenge.ts";
import { Cockpit } from "./cockpit.ts";
import { Crew } from "./crew.ts";
import { aboutPlanet, setupFinder } from "./finder.ts";
import { bestTimes, fetchUniverse, meet, onPilot, pilot, postTime, setupPilot, setupSaving, type Whereabouts } from "./online.ts";
import { Pipeline, type Layer } from "./pipeline.ts";
import { BUILDS, Hand, number, setupBuilder } from "./hand.ts";
import { PlanetModel } from "./planet.ts";
import { QUALITY, type QualityName } from "./quality.ts";
import { ShipModel } from "./ship.ts";
import { YEARS_PER_DAY, type Order, type PlanetView, type SpeciesView, type SystemView } from "./simulation.ts";
import { Sky } from "./sky.ts";
import { StarModel } from "./star.ts";
import { Walker, type Ground } from "./walker.ts";
import { terrainSeed } from "./terrain.ts";
import { AGE_NAMES, checkDesign, GROUNDS, LIQUIDS, type Building, type BuildingKind, SHOWCASE, stateOf, type SystemDesign } from "../src/index.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const YEAR = 31.5576;
const query = new URLSearchParams(location.search);
// Not every seed can start life; 3 has a desert, an ocean and an ice world.
const chosenSeed = query.has("seed") ? Number(query.get("seed")) || 3 : null;

// ---------- Settings ----------

/** Phones and tablets get buttons on the screen, a tighter layout and lighter graphics to begin with. */
const touch = matchMedia("(pointer: coarse)").matches || query.has("touch");
document.body.classList.toggle("touch", touch);
measure(touch);
// Where the browser allows it, the first tap fills the screen and turns it for good. iPhones do neither.
if (touch) addEventListener("pointerup", () => {
  const { orientation } = window.screen as { orientation?: { lock?(to: string): Promise<void> } };
  document.documentElement.requestFullscreen?.().then(() => orientation?.lock?.("landscape")).catch(() => {});
}, { once: true });

const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem("universe") ?? "{}") as Record<string, unknown>;
  } catch {
    return {};
  }
})();
const settings = {
  quality: (Object.hasOwn(QUALITY, String(saved.quality)) ? saved.quality : touch ? "performance" : "balanced") as QualityName,
  exposure: Number(saved.exposure ?? 0) || 0,
  bloom: Number(saved.bloom ?? 1),
  adaptive: saved.adaptive !== false,
  controller: saved.controller === true,
};
const remember = () => {
  try {
    localStorage.setItem("universe", JSON.stringify(settings));
  } catch {
    // Private windows may refuse; settings then last until the page closes.
  }
};

const fail = (message: string): never => {
  $("loading").hidden = false;
  $("loading").textContent = message;
  $("startover").hidden = false;
  throw new Error(message);
};
/** A universe from the database, if the address names one. */
const visited = query.get("u");
/** A system built by a player, out of the address; without one, a system with every kind of life. */
const design: SystemDesign | undefined = (() => {
  if (chosenSeed !== null || visited !== null) return undefined;
  try {
    return query.has("design") ? checkDesign(JSON.parse(query.get("design")!)) : SHOWCASE;
  } catch (error) {
    return fail(`This star system cannot be built: ${error instanceof SyntaxError ? "the address is damaged" : (error as Error).message}.`);
  }
})();
const seed = chosenSeed ?? design?.seed ?? 3;
/** Each system is remembered on its own. */
let SAVE = `universe:${visited !== null ? `u:${visited}` : design ? JSON.stringify(design) : seed}`;
/** Whether this universe is somebody else's, so that changes are not kept. */
let guest = false;
/** The id under which this universe is known online, if it is. */
let known = visited;
/** The newest state, as text. */
let latest: string | null = null;
if (!document.createElement("canvas").getContext("webgl2")) fail("This page needs WebGL 2, which this browser or graphics card does not offer.");
const pipeline = new Pipeline($<HTMLCanvasElement>("view"), touch ? 1.5 : 1);
const { renderer, camera } = pipeline;
pipeline.setQuality(QUALITY[settings.quality]);

// ---------- Simulation ----------

let view: SystemView | null = null;
/** Simulated time on screen, in cycles. The engine follows in larger steps. */
let clock = 0;
let rate = 0.0036;
/** Orders the engine has not answered yet. */
let pending = 0;
/** Those among them that build or remove. Until they are done, what stands on screen is right. */
let building = 0;
let skipping = false;
const worker = new Worker(new URL("./simulation.ts", import.meta.url), { type: "module" });
const order = (o: Order) => {
  pending++;
  if (/build/.test(o.type)) building++;
  worker.postMessage(o);
};
worker.onerror = () => fail("The simulation could not start. Reload the page to try again.");
worker.onmessage = ({ data }: MessageEvent<{ type: Order["type"]; view?: SystemView; saved?: string; error?: string }>) => {
  pending--;
  if (/build/.test(data.type)) building--;
  if (data.type === "skip") {
    skipping = false;
    $("skipnote").textContent = data.error ?? "";
    if (catching && data.view) tellAway(data.view);
    catching = 0;
  }
  // All but the page's own orders come from the player.
  if (data.type !== "start" && data.type !== "advance" && data.type !== "skip") hand.say(data.error ?? (/build/.test(data.type) ? "" : "Done. Let time pass to see what comes of it."));
  if (data.error) {
    if (!view && restored) {
      // A damaged save must not lock anyone out of the system.
      localStorage.removeItem(SAVE);
      location.reload();
      return;
    }
    if (!view) fail(`This star system could not be made: ${data.error}.`);
    return;
  }
  receive(data.view!);
  latest = data.saved!;
  if (guest) return;
  try {
    localStorage.setItem(SAVE, latest);
  } catch {
    $("savenote").textContent = "The browser has no room left to save this system.";
  }
};

/** Years being caught up on, after an absence. */
let catching = 0;
/** Tell what happened while nobody was looking. */
function tellAway(next: SystemView): void {
  const days = catching / YEARS_PER_DAY;
  const since = next.time - catching * YEAR * 1.001;
  const news = next.planets.flatMap((p) => p.milestones.filter((m) => m.time > since).slice(0, 7).map((m) => `${p.name}: ${m.message}.`));
  if (!news.length) return;
  $("awaytitle").textContent = "While you were away";
  $("awaytext").textContent = `${days >= 1 ? `${number(days, 1)} days` : days * 24 >= 1 ? `${number(days * 24)} hours` : `${number(days * 1440)} minutes`} passed. Here that was ${number(Math.round(catching / 1000) * 1000)} years, and life went on without you:`;
  $("awaylist").replaceChildren(...news.map((textContent) => Object.assign(document.createElement("li"), { textContent })));
  $<HTMLDialogElement>("away-box").showModal();
}
$("closeaway").onclick = () => $<HTMLDialogElement>("away-box").close();

const hand = new Hand(order);
hand.standing = () => (walker && walker.place.body === selected ? regionAt(unit(walker.place.at)) : null);
const creatures = new Creatures();
const cities = new Cities();
const mist = new FogExp2(0x000000, 0.03);
const lamp = new PointLight(0xfff2dc, 0, 60, 1.4);
const myColour = () => pilot()?.colour ?? "#d8d4cc";
const astronaut = new Astronaut(pilot()?.colour);
const shadows = blobs(2);
/** Who is out of the ship, if anyone. */
let walker: Walker | null = null;
const planets: { model: PlanetModel; from: Appearance; to: Appearance; since: number }[] = [];
let sky: Sky;
let starModel: StarModel;
const shipModel = new ShipModel();
shipModel.repaint(myColour());
const cockpit = new Cockpit(pilot()?.colour ?? "#e0762f");
const crew = new Crew((colour) => shipModel.copy(colour));
shipModel.scene.add(lamp, creatures.group, cities.group, astronaut.group, shadows, crew.group);
onPilot(() => {
  shipModel.repaint(myColour());
  astronaut.repaint(pilot()?.colour ?? "#e0762f");
});
let contest: Contest | null = null;
const ship = new Flight({ body: STAR, at: [0, 0, AU] });
/** The free camera flies like a ship nobody can see. */
const drone = new Flight({ body: STAR, at: [0, 0, 0] });

function setSky(): void {
  sky?.dispose();
  const q = QUALITY[settings.quality];
  sky = new Sky(renderer, view?.seed ?? seed, q.stars, q.backdrop);
  const mirror = new PMREMGenerator(renderer);
  shipModel.scene.environment?.dispose();
  shipModel.scene.environment = mirror.fromCubemap(sky.backdrop.texture).texture;
  shipModel.scene.environmentIntensity = 4;
  mirror.dispose();
}

function receive(next: SystemView): void {
  const first = !view;
  if (view && building) next.planets.forEach((p, i) => (p.buildings = view!.planets[i]!.buildings));
  const jumped = first || next.time > clock + 5;
  view = next;
  if (jumped) clock = next.time;
  if (first) {
    setSky();
    starModel = new StarModel(next.star);
    for (const p of next.planets) {
      planets.push({ model: new PlanetModel(terrainSeed(p.name), p.look, QUALITY[settings.quality]), from: p.look, to: p.look, since: -9 });
    }
    // Begin near the world with the most open water, on its sunny side.
    const asked = next.planets.findIndex((p) => p.name === query.get("planet"));
    const start = asked >= 0 ? asked : next.planets.reduce((best, p, i) => (p.look.sea * p.look.cloudCover > next.planets[best]!.look.sea * next.planets[best]!.look.cloudCover ? i : best), 0);
    const home = systemPositions(next.star, next.planets.map((p) => p.orbit), clock)[start]!;
    const sunward = unit(scale(home, -1));
    const r = next.planets[start]!.look.radius;
    ship.place = { body: start, at: scale(unit(add(add(scale(sunward, 0.55), [-sunward[2] * 0.85, 0, sunward[0] * 0.85]), [0, 0.22, 0])), r * 3.4) };
    const aside = unit([ship.place.at[2], 0, -ship.place.at[0]]);
    ship.face(add(scale(unit(ship.place.at), -1), scale(aside, 0.34 * Math.min(1, camera.aspect))));
    rig.copy(ship.heading);
    selected = start;
    buildList();
    $("loading").hidden = true;
    // Ten minutes away, or more: let what should have happened happen.
    if (next.away > YEARS_PER_DAY / 144) {
      catching = next.away;
      skipping = true;
      $("skipnote").textContent = "Catching up with the time you were away.";
      order({ type: "skip", years: next.away });
    }
  } else {
    starModel.setStar(next.star);
    next.planets.forEach((p, i) => {
      const planet = planets[i]!;
      planet.from = planet.model.look;
      planet.to = p.look;
      planet.since = seconds;
      if (Math.abs(planet.from.sea - p.look.sea) > 1e-6) planet.model.flood(p.look.sea);
    });
  }
  hand.mortal = guest;
  // Whoever has learned to build looks for a place, once.
  next.planets.forEach((p, i) => {
    const people = p.species.find((s) => s.id === p.people);
    if (!people || settledOn.has(i) || p.buildings.some((b) => b.kind === "city")) return;
    settledOn.add(i);
    const at = siteFor(planets[i]!.model, p, people.id);
    if (at) order({ type: "build", planet: i, building: { kind: "city", at }, by: people.name });
  });
  showFacts();
}
const settledOn = new Set<number>();

// ---------- Input ----------

const keys = new Set<string>();
let mode: "follow" | "inside" | "free" | "foot" = "follow";
/** At the controls of the ship, whether seen from behind or from the seat. */
const flying = () => mode === "follow" || mode === "inside";
let zoom = 1;
const look = { yaw: 0, pitch: 0, held: false };
/** The on-screen stick, -1..1. Right and down are positive. */
const stick = { x: 0, y: 0 };
let selected: number = STAR;
/** Orientation of the camera behind the ship, which trails the ship's own a little. */
const rig = new Quaternion();
const active = () => (mode === "free" ? drone : ship);

function controls(): Controls {
  const axis = (plus: string[], minus: string[]) => Number(plus.some((k) => keys.has(k))) - Number(minus.some((k) => keys.has(k)));
  return {
    pitch: axis(["ArrowDown"], ["ArrowUp"]) + stick.y, yaw: axis(["ArrowLeft", "KeyA"], ["ArrowRight", "KeyD"]) - stick.x, roll: axis(["KeyQ"], ["KeyE"]),
    thrust: axis(["KeyW"], ["KeyS"]), brake: keys.has("Space"), lift: axis(["KeyR"], ["KeyV"]),
  };
}
function isLiquid(body: number, d: Vec): boolean {
  const { model } = planets[body]!;
  const t = view!.planets[body]!.regions.find((r) => r.id === regionAt(d))!.temperature;
  return t > model.look.freezing && t < model.look.boiling && model.isSea(d);
}
/** What the walker needs to know about the ground of a planet. */
function groundOf(body: number): Ground {
  const { model } = planets[body]!;
  const p = view!.planets[body]!;
  return {
    radius: model.look.radius, gravity: p.gravity, height: (d) => model.ground(d),
    water: (d) => isLiquid(body, d), clear: (at) => clearOf(at, walker?.riding ? 1.3 : 0.35, 1.8, solidsOn(body)), stand: (at) => topUnder(at, [...cities.solids, ...shipSolids(body)]), bed: (d) => Math.min(model.bed(d), model.ground(d)),
  };
}
/** Metres from the traveller to the ship. */
const toShip = () => (walker ? length(sub(ship.place.at, walker.place.at)) * 1000 : 0);
/** The hull, the engines and the legs of the ship, where it stands. */
function shipSolids(body: number): Solid[] {
  if (ship.place.body !== body || !(ship.landed || ship.altitude < 0.03)) return [];
  const spot = (x: number, z: number) => add(ship.place.at, scale(new Vector3(x, -GEAR * 1000, z).applyQuaternion(ship.heading).toArray(), 1e-3));
  return ([[0, -12, 0, 8, 1.8, 1.3, 4.4], ...[-4.6, 4.6].map((x) => [x, -3, x, 7.6, 1, 1.4, 3.5]), ...[[0, -7.6], [-4.6, 3], [4.6, 3]].map(([x, z]) => [x, z, x, z, 0.35, -1, 2])] as [number, number, number, number, number, number, number][])
    .map(([x, z, u, v, r, low, high]) => ({ id: "ship", a: spot(x, z), b: spot(u, v), r, low, high }));
}
const solidsOn = (body: number): Solid[] => [...creatures.solids.filter((s) => s.id !== creatures.steedId), ...cities.solids, ...shipSolids(body)];

// ---------- Building and driving ----------

let plannedKind: BuildingKind | null = null;
/** Where the road being laid begins. */
let roadFrom: Vec | null = null;
function planBuilding(kind: BuildingKind | null): void {
  roadFrom = null;
  if (kind && guest) return hand.say("Only the owner of this universe can build here");
  if (kind && (!walker || walker.riding)) return hand.say("Land and step out first, then choose what to build");
  plannedKind = kind;
  if (kind) hand.say("");
  $("site").hidden = !kind;
}
/** The spot in front of the traveller, as a direction from the planet's centre. */
const spotAhead = (kind: BuildingKind): Vec => unit(add(walker!.place.at, scale(unit(sub(walker!.gaze, scale(walker!.up, walker!.gaze[0] * walker!.up[0] + walker!.gaze[1] * walker!.up[1] + walker!.gaze[2] * walker!.up[2]))), AHEAD[kind] / 1000)));
/** Set down at once; the engine writes it into the world a moment later. */
function put(body: number, building: Building): void {
  view!.planets[body]!.buildings = [...view!.planets[body]!.buildings, building];
  order({ type: "build", planet: body, building });
}
function placeBuilding(): void {
  if (!plannedKind || !walker || !view) return;
  const { body } = walker.place;
  const at = spotAhead(plannedKind);
  if (planets[body]!.model.isSea(at)) return void ($("sitenote").textContent = "Not on the sea.");
  if (plannedKind === "road") {
    if (roadFrom) {
      const long = length(sub(at, roadFrom)) * planets[body]!.model.look.radius * 1000;
      if (long < 4 || long > 600) return void ($("sitenote").textContent = "A road is 4 to 600 m long.");
      put(body, { kind: "road", at: roadFrom, to: at });
    }
    roadFrom = at;
    return;
  }
  put(body, { kind: plannedKind, at, face: plannedKind === "vehicle" ? walker.gaze : scale(walker.gaze, -1) });
  if (plannedKind === "city") planBuilding(null);
}
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-build]")) b.onclick = () => {
  planBuilding(b.dataset.build as BuildingKind);
  if (plannedKind) closePanels();
  b.blur();
};
$("place").onclick = placeBuilding;
$("stopbuilding").onclick = () => planBuilding(null);
$("unbuild").onclick = () => {
  if (!walker) return hand.say("Land and step out first");
  hand.god({ type: "unbuild", planet: walker.place.body, at: unit(walker.place.at) });
};
/** A vehicle someone parked, within reach. */
const parked = (): Building | undefined => {
  if (!walker) return undefined;
  const { body, at } = walker.place;
  return view!.planets[body]!.buildings.find((b) => b.kind === "vehicle" && length(sub(scale(b.at, length(at)), at)) < 0.0045);
};
/** An animal close enough to climb on. */
const mountable = () => {
  const a = creatures.rideable;
  return walker && !walker.riding && !walker.swimming && a && a.distance < 2.2 + 0.6 * a.tall ? a : null;
};
function getOff(): void {
  if (!walker) return;
  creatures.dismount();
  const wide = 0.9 + 0.2 * (walker.mount?.seat ?? 0);
  Object.assign(walker, { riding: false, mount: null, speed: 0 });
  walker.place = { body: walker.place.body, at: add(walker.place.at, scale(new Vector3(...walker.facing).cross(new Vector3(...walker.up)).toArray(), -wide / 1000)) };
}
/** Get into a vehicle or onto an animal, or off again. True if that is what happened. */
function drive(): boolean {
  if (!walker || walker.swimming) return false;
  const { body, at } = walker.place;
  if (walker.mount) {
    getOff();
    return true;
  }
  if (walker.riding) {
    walker.riding = false;
    walker.speed = 0;
    put(body, { kind: "vehicle", at: unit(at), face: walker.facing });
    // Out through the door on the left.
    walker.place = { body, at: add(at, scale(new Vector3(...walker.facing).cross(new Vector3(...walker.up)).toArray(), -0.0021)) };
    return true;
  }
  const own = parked();
  const animal = own ? null : mountable();
  if (animal) {
    const m = creatures.minds.all.get(animal.id)!;
    creatures.mount();
    walker.place = { body, at: scale(unit(m.at), length(at)) };
    walker.facing = m.heading;
    walker.mount = { walk: Math.max(4, animal.pace * 1.6), run: Math.max(13, animal.pace * 3.7), seat: animal.seat };
    planBuilding(null);
    walker.riding = true;
    return true;
  }
  if (own) {
    const p = view!.planets[body]!;
    p.buildings = p.buildings.filter((b) => b !== own);
    walker.place = { body, at: scale(own.at, length(at)) };
    if (own.face) walker.facing = walker.gaze = unit(own.face);
    order({ type: "unbuild", planet: body, at: own.at, kind: "vehicle" });
  } else if (!cities.take(at)) return false;
  planBuilding(null);
  walker.riding = true;
  return true;
}
function stepOut(): void {
  if (drive()) return;
  if (walker) {
    if (toShip() > 22) return;
    walker = null;
    planBuilding(null);
    setMode("follow");
    rig.copy(ship.heading);
  } else if (ship.landed && view && mode !== "free") {
    ship.place = rebase(ship.place, ship.nearest, systemPositions(view.star, view.planets.map((p) => p.orbit), clock));
    const [ahead, side] = [ship.forward, new Vector3(1, 0, 0).applyQuaternion(ship.heading).toArray() as Vec];
    // Beside the nose, clear of the wings.
    walker = new Walker({ body: ship.nearest, at: add(ship.place.at, add(scale(ahead, 0.009), scale(side, 0.0045))) }, ahead);
    setMode("foot");
    look.pitch = -0.12;
  }
}
function setMode(next: typeof mode): void {
  if (next === "foot" ? !walker : walker) return;
  document.body.classList.toggle("foot", next === "foot");
  document.body.classList.toggle("inside", next === "inside");
  if (next === "free" && mode !== "free") {
    drone.place = { ...eye };
    drone.heading.copy(camera.quaternion);
    drone.velocity = [0, 0, 0];
    drone.throttle = 0;
    drone.autopilot = null;
  }
  mode = next;
  look.yaw = look.pitch = 0;
  $("camera").textContent = ({ follow: "Outside view", inside: "Cockpit view", free: "Free camera", foot: "On foot" })[mode];
}
const nextView = () => setMode(mode === "follow" ? "inside" : mode === "inside" ? "free" : "follow");
const flyTo = (body: number) => {
  if (walker) return;
  active().autopilot = body;
  active().site = null;
};
/** Land on dry, sunlit ground where most life is in view. */
function land(body: number): void {
  if (body === STAR || !view || walker) return;
  // Already there, or on the way: asking twice must not start all over.
  const craft = active();
  if ((craft.landed && craft.nearest === body) || (craft.site && craft.autopilot === body)) return;
  const { model } = planets[body]!;
  const p = view.planets[body]!;
  const sun = unit(scale(systemPositions(view.star, view.planets.map((x) => x.orbit), clock)[body]!, -1));
  let [best, score] = [sun, -Infinity];
  const town = p.buildings.find((b) => b.kind === "city");
  // Next to the city, if there is one, on whichever side is flattest.
  if (town) {
    const side = new Vector3(...town.at).cross(new Vector3(0, 1, 0)).normalize();
    const middle = model.ground(town.at);
    for (let i = 0; i < 16; i++) {
      const way = side.clone().applyAxisAngle(new Vector3(...town.at), (i * Math.PI) / 8);
      const d = unit(add(town.at, scale(way.toArray(), 0.205 / model.look.radius)));
      const s = -Math.abs(model.ground(d) - middle) - (model.isSea(d) ? 9 : 0);
      if (s > score) [best, score] = [d, s];
    }
  } else for (let i = 0; i < 400; i++) {
    const y = 1 - (2 * i + 1) / 400;
    const r = Math.sqrt(1 - y * y);
    const d: Vec = [r * Math.cos(i * 2.4), y, r * Math.sin(i * 2.4)];
    const height = d[0] * sun[0] + d[1] * sun[1] + d[2] * sun[2];
    if (height < 0.3 || height > 0.9) continue;
    const region = regionAt(d);
    const alive = p.regions.find((x) => x.id === region)?.alive ?? 0;
    const animals = p.species.reduce((n, x) => n + (x.role === "producer" ? 0 : (x.where[region] ?? 0)), 0);
    const s = Math.log10(1 + alive) + 2 * Math.log10(1 + animals) - (model.isSea(d) ? 3 : 0) - Math.abs(height - 0.6);
    if (s > score) [best, score] = [d, s];
  }
  active().autopilot = body;
  active().site = best;
  active().sight = town?.at ?? null;
}
function select(body: number): void {
  selected = body;
  showFacts();
}
addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code === "Space" && e.target instanceof HTMLButtonElement) return;
  keys.add(e.code);
  if (e.repeat) return;
  if (e.code === "KeyC") nextView();
  else if (e.code === "KeyF") flyTo(selected);
  else if (e.code === "KeyL") land(selected);
  else if (e.code === "KeyG") stepOut();
  else if (e.code === "KeyB") placeBuilding();
  else if (e.code === "KeyX") planBuilding(null);
  else if (e.code === "KeyH") document.body.classList.toggle("bare");
  else if (/^Digit\d$/.test(e.code)) {
    const body = Number(e.code[5]) - 1;
    if (view && body < view.planets.length) select(body);
  }
  if (e.code.startsWith("Arrow") || e.code === "Space") e.preventDefault();
});
addEventListener("keyup", (e) => keys.delete(e.code));
addEventListener("blur", () => keys.clear());
const canvas = renderer.domElement;
/** Fingers (or the mouse) on the view. One looks around, two pinch. */
const fingers = new Map<number, { x: number; y: number }>();
const spread = () => {
  const [a, b] = [...fingers.values()];
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
};
const setZoom = (z: number) => (zoom = Math.min(8, Math.max(0.6, z)));
canvas.addEventListener("pointerdown", (e) => {
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (touch) closePanels();
  look.held = true;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointermove", (e) => {
  const finger = fingers.get(e.pointerId);
  if (!finger) return;
  const before = spread();
  // Safari on phones leaves movementX empty, so measure it here.
  const [dx, dy] = turnBack(e.clientX - finger.x, e.clientY - finger.y);
  [finger.x, finger.y] = [e.clientX, e.clientY];
  if (before) return void setZoom((zoom * before) / Math.max(1, spread()));
  const speed = touch ? 0.006 : 0.0032;
  if (walker) {
    walker.turn(-dx * speed);
    look.pitch = Math.min(1.1, Math.max(-1.2, look.pitch - dy * speed));
  } else if (mode === "free") {
    const turn = new Quaternion(dy * speed * 0.5, dx * speed * 0.5, 0, 1).normalize();
    drone.heading.multiply(turn).normalize();
    drone.autopilot = null;
  } else {
    look.yaw -= dx * speed;
    look.pitch = Math.min(1.4, Math.max(-1.4, look.pitch - dy * speed));
  }
});
for (const type of ["pointerup", "pointercancel"] as const)
  canvas.addEventListener(type, (e) => {
    fingers.delete(e.pointerId);
    look.held = fingers.size > 0;
  });

// Touch controls. The buttons press the same keys as a keyboard would.
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-key]")) {
  b.addEventListener("pointerdown", (e) => {
    b.setPointerCapture(e.pointerId);
    keys.add(b.dataset.key!);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(type, () => keys.delete(b.dataset.key!));
}
{
  const pad = $("stick");
  const set = (x: number, y: number) => {
    // A small dead middle, then gentle at first.
    const l = Math.hypot(x, y);
    const k = l < 0.08 ? 0 : Math.min(1, l) ** 1.5 / l;
    [stick.x, stick.y] = [x * k, y * k];
    const show = l > 1 ? 1 / l : 1;
    $("knob").style.transform = `translate(${x * show * 60}%, ${y * show * 60}%)`;
  };
  const move = (e: PointerEvent) => {
    if (!pad.hasPointerCapture(e.pointerId)) return;
    const { left, top, width } = pad.getBoundingClientRect();
    if (!width) return set(0, 0); // Hidden while held.
    set(...turnBack(((e.clientX - left) / width) * 2 - 1, ((e.clientY - top) / width) * 2 - 1));
  };
  pad.addEventListener("pointerdown", (e) => {
    pad.setPointerCapture(e.pointerId);
    move(e);
  });
  pad.addEventListener("pointermove", move);
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) pad.addEventListener(type, () => set(0, 0));
}
addEventListener("contextmenu", (e) => touch && e.preventDefault());
/** On a phone only one panel is open at a time, and touching the world closes it. */
function closePanels(but?: "menu" | "facts"): void {
  for (const [id, name] of [["menu", "menu"], ["more", "facts"]] as const) $(id).setAttribute("aria-expanded", String(document.body.classList.toggle(name, name === but && !document.body.classList.contains(name))));
}
$("menu").onclick = () => closePanels("menu");
$("more").onclick = () => closePanels("facts");
$("look").onclick = nextView;

canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  setZoom(zoom * Math.exp(e.deltaY * 0.001));
}, { passive: false });
addEventListener("resize", () => {
  measure(touch);
  pipeline.resize();
});

// ---------- Panels ----------

const distanceText = (km: number) =>
  km < 1 ? `${number(km * 1000, km < 0.01 ? 1 : 0)} m` : km < 10 ? `${number(km, 1)} km` : km < 1e6 ? `${number(km)} km` : km < 0.02 * AU ? `${number(km / 1e6, 1)} million km` : `${number(km / AU, 2)} AU`;
const speedText = (v: number): [string, string] =>
  v < 1 ? [number(v * 1000), "m/s"] : v < 10 ? [number(v, 2), "km/s"] : v < 30000 ? [number(v), "km/s"] : v < 299792 * 100 ? [number(v / 299792, 1), "× light speed"] : [number(v / 299792), "× light speed"];
const GAS: Record<string, string> = { oxygen: "oxygen", carbonDioxide: "carbon dioxide", nitrogen: "nitrogen", sulfurDioxide: "sulphur dioxide", methane: "methane", hydrogen: "hydrogen" };

const labels: { body: number; element: HTMLButtonElement; range: HTMLElement }[] = [];
function buildList(): void {
  $("labels").replaceChildren();
  [STAR, ...view!.planets.keys()].forEach((body) => {
    const name = body === STAR ? "Star" : view!.planets[body]!.name;
    const element = Object.assign(document.createElement("button"), { type: "button", className: "label", tabIndex: -1 });
    element.setAttribute("aria-hidden", "true");
    const range = document.createElement("span");
    element.append(Object.assign(document.createElement("b"), { textContent: name }), range);
    element.onclick = () => select(body);
    $("labels").append(element);
    labels.push({ body, element, range });
  });
}
const kind = (p: PlanetView) => p.regions[0]!.name.replace(/^\w+ /, "").toLowerCase();
const lifeOf = (p: PlanetView) => p.species[0]?.domain ?? "none";
function showFacts(): void {
  if (!view) return;
  const rows: [string, string][] = [];
  if (selected === STAR) {
    const { star } = view;
    $("name").textContent = "The star";
    rows.push(["Surface", `${number(star.temperature)} K`], ["Brightness", `${number(star.luminosity, 2)} suns`], ["Mass", `${number(star.mass, 2)} suns`],
      ["Size", `${number(starModel.radius / 695700, 2)} suns`], ["Age", `${number((star.age ?? 0) / 1e9, 2)} billion years`]);
  } else {
    const p = view.planets[selected]!;
    const [surface, below] = [p.regions.slice(0, 3), p.regions.slice(3)];
    const count = (rs: typeof surface) => rs.reduce((n, r) => n + r.alive, 0);
    $("name").textContent = p.name;
    rows.push(["From its star", `${number(p.orbit.axis, 2)} AU`], ["Life", lifeOf(p) === "none" ? "none yet" : { organic: "carbon", silicon: "silicon", machine: "machine" }[lifeOf(p) as "organic"]], ["Equator", `${kind(p)}, ${number(p.regions[0]!.temperature)} °C`], ["Poles", `${number(p.regions[2]!.temperature)} °C`],
      ["Ground", `${GROUNDS[p.ground].name}, ${GROUNDS[p.ground].formula}`], ...(p.people ? [["Civilisation", `${p.species.find((s) => s.id === p.people)!.name}: ${AGE_NAMES[lifeOf(p) === "none" ? "organic" : p.species.find((s) => s.id === p.people)!.domain][p.age]!.toLowerCase()}`] as [string, string]] : []), ["Radius", `${number(p.look.radius)} km`], ["Gravity", `${number(p.gravity, 2)} g`],
      ["Air", `${number(p.pressure, 2)} atm, mostly ${GAS[p.gases[0]![0]] ?? p.gases[0]![0]}`],
      ["Sea", p.look.sea < 0.03 ? "none" : `${LIQUIDS[p.liquid].name}, ${[...new Set(surface.map((r) => stateOf(p.liquid, r.temperature, p.pressure)))].join(" to ")}`],
      ["Life on the surface", number(count(surface))], ["Life underground", number(count(below))], ["Species", number(p.species.length)],
      ["Entropy made", `${new Intl.NumberFormat("en", { notation: "compact", compactDisplay: "long", maximumFractionDigits: 1 }).format(p.entropy * 1e4)} J/K per m²`],
      ["Heat given off by life", p.captured > 0 ? `${number((100 * p.wasteHeat) / p.captured)}% of its food` : "none"]);
  }
  hand.show(view, selected);
  $("land").hidden = $("play").hidden = selected === STAR;
  $("futurebox").hidden = selected === STAR;
  if (selected !== STAR) $("play").textContent = `Challenge: ${RULES[view.planets[selected]!.challenge].title.toLowerCase()}`;
  $("facts").replaceChildren(...rows.flatMap(([k, v]) => [
    Object.assign(document.createElement("dt"), { textContent: k }), Object.assign(document.createElement("dd"), { textContent: v }),
  ]));
}
$("fly").onclick = () => (closePanels(), flyTo(selected));
$("land").onclick = () => (closePanels(), land(selected));
$("step").onclick = stepOut;
$("again").onclick = () => {
  if (!confirm("Start this star system over? Everything that has happened in it is lost.")) return;
  localStorage.removeItem(SAVE);
  location.reload();
};
setupBuilder(design);
$("camera").onclick = nextView;
$("rate").onchange = () => (rate = Number($<HTMLSelectElement>("rate").value));
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-skip]"))
  b.onclick = () => {
    if (pending) return void ($("skipnote").textContent = "Still working on the last request.");
    $("skipnote").textContent = "Simulating. You can keep flying.";
    skipping = true;
    order({ type: "skip", years: Number(b.dataset.skip) });
  };
const quality = $<HTMLSelectElement>("quality");
quality.value = settings.quality;
quality.onchange = () => {
  settings.quality = quality.value as QualityName;
  pipeline.resolution = 1;
  pipeline.setQuality(QUALITY[settings.quality]);
  for (const p of planets) p.model.setQuality(QUALITY[settings.quality]);
  if (view) setSky();
  remember();
};
for (const key of ["exposure", "bloom"] as const) {
  const input = $<HTMLInputElement>(key);
  input.value = String(settings[key]);
  input.oninput = () => {
    settings[key] = Number(input.value);
    remember();
  };
}
const adaptive = $<HTMLInputElement>("adaptive");
adaptive.checked = settings.adaptive;
adaptive.onchange = () => {
  settings.adaptive = adaptive.checked;
  if (!settings.adaptive) {
    pipeline.resolution = 1;
    pipeline.resize();
  }
  remember();
};
const restored = (() => {
  try {
    return localStorage.getItem(SAVE);
  } catch {
    return null;
  }
})();
setupPilot();
setupFinder(() => (view ? [
  ...view.planets.map((p, i) => ({ title: p.name, about: aboutPlanet({ distance: p.orbit.axis, temperature: p.regions[0]!.temperature, life: lifeOf(p) }), go: () => select(i) })),
  { title: "The star", about: `${number(view.star.temperature)} K, ${number(view.star.luminosity, 2)} suns bright`, go: () => select(STAR) },
] : []));
const saving = setupSaving(() => latest, (id) => {
  SAVE = `universe:u:${id}`;
  known = id;
  guest = false;
  history.replaceState(null, "", `?u=${id}`);
});
const savedAt = (text: string): number => (JSON.parse(text) as { at?: number }).at ?? 0;
if (visited !== null)
  fetchUniverse(visited).then(({ state, owner, name }) => {
    guest = owner !== pilot()?.name;
    if (!guest) saving.claim(visited, name);
    else $("onlinenote").textContent = `You are visiting ${name} by ${owner}. What you change here lasts until you leave. Save it under a name to keep your own copy.`;
    // Your own may be newer in this browser than what was last sent.
    order({ type: "start", seed, saved: !guest && restored && savedAt(restored) > savedAt(state) ? restored : state });
  }).catch((error: Error) => {
    if (restored) return order({ type: "start", seed, saved: restored });
    $("loading").textContent = `This universe could not be opened: ${error.message}.`;
    $("startover").hidden = false;
  });
else order({ type: "start", seed, ...(design && { design }), ...(restored && { saved: restored }) });

// ---------- Others ----------

/** Everyone looking at the same system meets, saved online or not. */
const room = () => known ?? `s${(terrainSeed(SAVE) >>> 0).toString(36)}`;
function whereabouts(): Whereabouts {
  return {
    ship: ship.place, turn: ship.heading.toArray(), thrust: ship.throttle,
    ...(walker && { foot: { ...walker.place, face: walker.facing, speed: walker.speed, state: walker.swimming ? 3 : walker.flying ? 2 : walker.grounded ? 0 : 1 } }),
  };
}
async function keepInTouch(): Promise<void> {
  if (view && pilot() && !document.hidden) {
    try {
      crew.hear(performance.now(), await meet(room(), whereabouts()));
      $("friends").textContent = crew.size ? `${crew.size} other${crew.size > 1 ? "s" : ""} here` : "Nobody else here";
    } catch (error) {
      $("friends").textContent = `${(error as Error).message}.`;
    }
  } else if (!pilot()) {
    crew.hear(Infinity, []);
    $("friends").textContent = "";
  }
  // ponytail: asks a database once a second, fine for friends; a WebSocket server when rooms get busy.
  setTimeout(keepInTouch, crew.size ? 800 : 3000);
}
void keepInTouch();

// ---------- Challenges ----------

/** The kinds of life on the surface of a planet. */
const sorts = (body: number) => view!.planets[body]!.species.filter((s) => ["equator", "middle", "poles"].some((r) => s.where[r]));
function play(): void {
  const p = view!.planets[selected]!;
  const rules = RULES[p.challenge];
  const show = (text: string) => {
    $("contest").hidden = false;
    $("clock").textContent = rules.title;
    $("giveup").textContent = "Close";
    $("task").textContent = text;
  };
  stopPlaying();
  void showBest(p.name);
  if (ship.nearest !== selected || (rules.foot ? !walker : walker || ship.altitude > 2)) return show(`${rules.how} ${rules.foot ? `Land on ${p.name} and step out first.` : `Fly to within 2 km of the ground of ${p.name} first.`}`);
  if (p.challenge === "survey" && !sorts(selected).length) return show("Nothing lives on the surface. Release some life first.");
  const { model } = planets[selected]!;
  const from = walker ? walker.place.at : ship.place.at;
  contest = new Contest(p.challenge, selected, from, walker ? walker.gaze : ship.forward, (d) => model.look.radius + model.ground(d), sorts(selected).length);
  shipModel.scene.add(contest.group);
  document.body.classList.add("playing");
  $("giveup").textContent = "Stop";
  $("contest").hidden = false;
}
function stopPlaying(): void {
  contest?.dispose();
  contest = null;
  document.body.classList.remove("playing");
  $("contest").hidden = true;
  $("best").replaceChildren();
}
async function showBest(planet: string): Promise<void> {
  if (!known) return;
  const best = await bestTimes(known, planet).catch(() => []);
  $("best").replaceChildren(...best.map((b) => {
    const li = document.createElement("li");
    const name = Object.assign(document.createElement("span"), { textContent: b.name });
    name.style.color = b.colour;
    li.append(name, `${b.seconds.toFixed(1)} s`);
    return li;
  }));
}
function contend(dt: number): void {
  if (!contest || contest.done) return;
  const at = walker ? walker.place : ship.place;
  const c = contest;
  if (at.body === c.body && RULES[c.kind].foot === !!walker) c.step(dt, at.at, creatures.nearest && { id: creatures.nearest.species.id, distance: creatures.nearest.distance });
  $("clock").textContent = `${c.seconds.toFixed(1)} s`;
  $("task").textContent = c.kind === "survey" ? `Met ${c.passed} of ${c.goal} kinds of life` : `${c.kind === "run" ? "Beacon" : "Ring"} ${Math.min(c.goal, c.passed + 1)} of ${c.goal}`;
  if (!c.done) return;
  $("giveup").textContent = "Close";
  const planet = view!.planets[c.body]!.name;
  $("task").textContent = `Done! ${pilot() ? (known ? "Your best time is on the board." : "Save this universe online to compare times with friends.") : "Log in to keep your best time."}`;
  if (pilot() && known) postTime(known, planet, c.seconds).then(() => showBest(planet), (error: Error) => ($("task").textContent = `Done, but the time was not saved: ${error.message}.`));
}
$("play").onclick = () => {
  if (touch) closePanels();
  play();
};
$("giveup").onclick = stopPlaying;

// ---------- Gamepad, and the controller on screen ----------

const showPad = $<HTMLInputElement>("controller");
showPad.checked = saved.controller === true;
const padShown = () => document.body.classList.toggle("controller", showPad.checked);
padShown();
showPad.onchange = () => {
  settings.controller = showPad.checked;
  padShown();
  remember();
};
/** Buttons in the standard layout press the same keys as a keyboard would. */
const BUTTONS: Record<number, string> = { 0: "Space", 1: "KeyV", 2: "KeyC", 3: "KeyG", 4: "KeyQ", 5: "KeyE", 6: "KeyS", 7: "KeyW", 10: "ShiftLeft", 12: "KeyR", 13: "KeyV" };
const pressed = new Set<number>();
let padHeld = false;
function readGamepad(dt: number): void {
  const pad = navigator.getGamepads?.().find((p) => p?.mapping === "standard");
  if (!pad) return;
  for (const [i, code] of Object.entries(BUTTONS)) {
    const down = (pad.buttons[Number(i)]?.value ?? 0) > 0.3;
    if (down === pressed.has(Number(i))) continue;
    if (down) pressed.add(Number(i));
    else pressed.delete(Number(i));
    dispatchEvent(new KeyboardEvent(down ? "keydown" : "keyup", { code }));
  }
  const [x, y, u, v] = [0, 1, 2, 3].map((i) => (Math.abs(pad.axes[i] ?? 0) > 0.14 ? pad.axes[i]! : 0)) as [number, number, number, number];
  // Let go once when the stick returns, then leave the on-screen stick alone.
  if (x || y || padHeld) [stick.x, stick.y] = [x, y];
  padHeld = !!(x || y);
  if (walker) {
    walker.turn(-u * dt * 2.4);
    look.pitch = Math.min(1.1, Math.max(-1.2, look.pitch - v * dt * 1.6));
  } else {
    look.yaw -= u * dt * 2;
    look.pitch = Math.min(1.4, Math.max(-1.4, look.pitch - v * dt * 1.6));
  }
}

// ---------- Motes of dust: the only thing near enough to show speed in empty space ----------

const MOTES = 260;
const dust = (() => {
  const place = new Float32Array(MOTES * 6);
  const end = new Float32Array(MOTES * 2);
  for (let i = 0; i < MOTES; i++) {
    const p = [0, 1, 2].map(() => Math.random() * 120);
    place.set([...p, ...p], i * 6);
    end[i * 2 + 1] = 1;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(place, 3));
  geometry.setAttribute("end", new BufferAttribute(end, 1));
  const lines = new LineSegments(geometry, new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { uMoved: { value: new Vector3() }, uStreak: { value: new Vector3() }, uLight: { value: new Vector3() } },
    vertexShader: /* glsl */ `
      attribute float end; uniform vec3 uMoved, uStreak; varying float vFade;
      void main() {
        vec3 p = mod(position - uMoved, 120.0) - 60.0;
        float r = length(p);
        vFade = smoothstep(60.0, 25.0, r) * smoothstep(3.0, 12.0, r) * (1.0 - 0.8 * end);
        gl_Position = projectionMatrix * viewMatrix * vec4(p + uStreak * end, 1.0);
      }`,
    fragmentShader: `uniform vec3 uLight; varying float vFade; void main() { gl_FragColor = vec4(uLight * vFade, 1.0); }`,
  }));
  lines.frustumCulled = false;
  const scene = new Scene();
  scene.add(lines);
  return { scene, uniforms: lines.material.uniforms, moved: new Vector3() };
})();

// ---------- Frame ----------

let eye: Place = { body: STAR, at: [0, 0, AU] };
let seconds = 0;
let previous = performance.now();
let exposure = 1;
let frameTime = 16;
let settled = 0;
let hud = 0;
const stats = { frames: [] as number[], cpu: 0, calls: 0, triangles: 0, tiles: 0, level: 0 };

/** Moves everything by dt and draws it. */
function frame(dt: number): void {
  const began = performance.now();
  seconds += dt;
  const { star } = view!;
  if (!skipping) clock += rate * dt;
  if (!pending && clock - view!.time >= 4) order({ type: "advance", cycles: Math.floor(clock - view!.time) });

  for (const p of planets) p.model.look = seconds - p.since < 3 ? blend(p.from, p.to, Math.max(0, (seconds - p.since) / 3)) : p.to;
  const positions = systemPositions(star, view!.planets.map((p) => p.orbit), clock);
  const world: Surroundings = {
    positions, starRadius: starModel.radius, radii: planets.map((p) => p.model.look.radius), ground: (body, d) => planets[body]!.model.ground(d),
    bed: (body, d) => (isLiquid(body, d) ? planets[body]!.model.bed(d) : undefined),
  };
  readGamepad(dt);
  const input = controls();
  ship.step(dt, flying() ? input : IDLE, world);
  // Tall things stop a ship too.
  if (ship.nearest !== STAR && ship.altitude < 0.08) {
    const free = clearOf(ship.place.at, 5, 2, [...cities.solids, ...(ship.landed ? [] : creatures.solids)].filter((s) => s.massive));
    if (free !== ship.place.at && ship.place.body === ship.nearest) {
      ship.place = { body: ship.place.body, at: free };
      ship.velocity = scale(ship.velocity, 0.6);
      ship.throttle *= 0.9;
    }
  }
  if (mode === "free") drone.step(dt, input, world);
  if (walker) {
    const across = Number(keys.has("KeyD")) - Number(keys.has("KeyA")) + stick.x;
    walker.turn((Number(keys.has("ArrowLeft")) - Number(keys.has("ArrowRight"))) * dt * 2.2 - (touch && !walker.riding ? 0 : stick.x * dt * 0.9) - (walker.riding ? across * dt * 1.3 : 0));
    walker.step(dt, {
      ahead: Number(keys.has("KeyW") || keys.has("ArrowUp")) - Number(keys.has("KeyS") || keys.has("ArrowDown")) - stick.y, right: walker.riding ? 0 : across,
      run: keys.has("ShiftLeft") || keys.has("ShiftRight") || Math.hypot(stick.x, stick.y) > 0.85, jump: keys.has("Space"), dive: Number(keys.has("KeyV")), tilt: Math.sin(look.pitch),
    }, groundOf(walker.place.body));
    // Killed under its rider, it carries nobody.
    if (walker.mount && !creatures.carry(walker.place.at, walker.facing, walker.speed, walker.walked)) getOff();
    creatures.minds.calm = walker.speed < 4;
    astronaut.pose(walker, seconds);
  }
  contend(dt);

  // Camera.
  const flight = active();
  const effort = Math.min(1, Math.max(0, flight.throttle)) * Math.min(1, flight.altitude / 2000);
  // Upright screens are narrow: open the view and step back until the whole ship fits.
  const upright = Math.max(0, 1 - camera.aspect);
  camera.fov += (50 + (mode === "inside" ? 14 : 0) + 22 * upright + 7 * effort - camera.fov) * (1 - Math.exp(-dt * 1.5));
  const shipAway = new Vector3();
  const under = walker ? walker.depth > 2.4 : flying() && ship.diving && ship.depth > 0.004;
  /** Never look from under the ground, nor half through a surface. */
  const keepClear = (body: number, at: Vec, room: number): Vec => {
    const { model } = planets[body]!;
    const d = unit(at);
    const [low, high] = under ? [model.bed(d) + room, model.ground(d) - 0.00035] : [model.ground(d) + room, Infinity];
    const l = length(at);
    const best = Math.max(Math.min(l, model.look.radius + high), model.look.radius + low);
    return best === l ? at : scale(d, best);
  };
  if (walker) {
    const { up, gaze } = walker;
    const sight = add(scale(gaze, Math.cos(look.pitch)), scale(up, Math.sin(look.pitch)));
    camera.quaternion.setFromRotationMatrix(new Matrix4().lookAt(new Vector3(), new Vector3(...sight), new Vector3(...up)));
    const seat = walker.mount?.seat ?? 0;
    const back = (walker.mount ? 5 + 2 * seat : walker.riding ? 9 : 4.6) * zoom;
    const at = keepClear(walker.place.body, add(walker.place.at, scale(add(scale(up, 1.75 + 0.25 * zoom + 0.8 * seat), scale(sight, -back)), 1e-3)), 0.0004);
    eye = { body: walker.place.body, at };
    shipAway.fromArray(scale(offset(eye, ship.place, positions), 1000));
  } else if (flying()) {
    rig.slerp(ship.heading, mode === "inside" ? 1 : 1 - Math.exp(-dt * 4.5));
    if (!look.held && (input.yaw || input.pitch || ship.autopilot !== null)) {
      look.yaw *= Math.exp(-dt * 2);
      look.pitch *= Math.exp(-dt * 2);
    }
    camera.quaternion.copy(rig)
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), look.yaw))
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), look.pitch));
    const back = mode === "inside" ? new Vector3(0, 1.3, -7).applyQuaternion(rig)
      : new Vector3(0, 0, (under ? 24 : 34) * zoom * (1 + 0.7 * upright)).applyQuaternion(camera.quaternion).add(new Vector3(0, 7.2 * zoom, 0).applyQuaternion(rig));
    eye = { body: ship.place.body, at: add(ship.place.at, scale(back.toArray(), 1e-3)) };
    shipAway.copy(back).negate();
  } else {
    camera.quaternion.copy(drone.heading);
    eye = drone.place;
    shipAway.fromArray(scale(offset(eye, ship.place, positions), 1000));
  }
  // Coming down or standing on gear, the camera must not sink into a slope either.
  if (!walker && ship.nearest !== STAR && eye.body === ship.nearest && (under || flight.altitude < 1)) {
    const at = keepClear(eye.body, eye.at, 0.0015);
    if (at !== eye.at) {
      const lifted: Place = { body: eye.body, at };
      shipAway.fromArray(scale(offset(lifted, ship.place, positions), 1000));
      eye = lifted;
    }
  }
  camera.position.set(0, 0, 0);
  camera.updateMatrixWorld();

  // Light. Eyes adapt to how bright it is around here.
  const eyeFromStar = rebase(eye, STAR, positions).at;
  const fluxAt = (km: number) => star.luminosity / Math.max(0.02, km / AU) ** 2;
  const adapted = fluxAt(length(eyeFromStar)) ** -0.93;
  exposure += (adapted - exposure) * (seconds < 0.5 ? 1 : 1 - Math.exp(-dt * 1.2));
  const tint = new Vector3(...blackbody(star.temperature)).lerp(new Vector3(1, 1, 1), 0.45);
  tint.divideScalar(tint.x * 0.3 + tint.y * 0.55 + tint.z * 0.15);
  const pixel = (camera.fov * Math.PI) / 180 / (screen.height * pipeline.pixelRatio);

  // Depth is measured straight ahead, so in the corners of the view things are closer in depth than in distance.
  const lens = Math.tan((camera.fov * Math.PI) / 360);
  const corner = 1 / Math.hypot(1, lens, lens * camera.aspect);
  /** Near the ground, ship, traveller and creatures stand in the same depth as the land. */
  const low = flight.nearest !== STAR && flight.altitude < 20;
  let landLayer: Layer | null = null;
  const layers: (Layer & { distance: number })[] = [];
  starModel.update(eyeFromStar, seconds, settings.bloom);
  const starDistance = length(eyeFromStar);
  layers.push({ scene: starModel.scene, near: Math.max(starDistance * 0.01, (starDistance - starModel.radius * 1.1) * corner), far: starDistance + starModel.radius * 6, distance: starDistance });
  let dim = 1 - 0.55 * Math.min(1, (starModel.radius / starDistance) * 8);
  let shade = 1;
  let sunHidden = false;
  const sunward = unit(scale(eyeFromStar, -1));
  stats.tiles = stats.level = 0;
  shipModel.bounce.intensity = 0;
  planets.forEach(({ model }, i) => {
    const at = rebase(eye, i, positions).at;
    const d = length(at);
    const r = model.look.radius;
    const toStar = unit(scale(positions[i]!, -1));
    model.under = under && i === eye.body;
    if (model.under) sunHidden = true;
    model.update(at, toStar, tint.clone().multiplyScalar(fluxAt(length(positions[i]!)) * exposure), seconds, pixel, QUALITY[settings.quality], Math.min(20, Math.max(5, dt * 200))); // Slow frames may build more, or the ground stays coarse for a minute.
    if (i === flight.nearest) {
      cities.group.visible = flight.altitude < 6 && !model.under;
      const shown = view!.planets[i]!;
      if (cities.group.visible) cities.update(at, walker ? walker.place.at : flying() && ship.place.body === i ? ship.place.at : at, model, shown, toStar, dt, seconds, walker !== null && !walker.riding);
      else cities.solids.length = 0;
      creatures.city = { covers: (spot) => (cities.group.visible ? cities.covers(spot) : undefined), people: shown.people, solids: [...cities.solids, ...shipSolids(i)], walker: walker ? { id: "you", a: walker.place.at, b: walker.place.at, r: walker.riding ? 1.5 : 0.35, low: 0, high: 1.8 } : undefined };
      drawPlans(at, i);
    }
    if (i === flight.nearest) creatures.update(at, walker ? walker.place.at : at, under ? 0 : flight.altitude, model, view!.planets[i]!, toStar, tint.clone().multiplyScalar(fluxAt(length(positions[i]!)) * exposure).multiply(model.gloom), seconds,
      ship.nearest === i ? rebase(ship.place, i, positions).at : null, walker !== null);
    if (contest?.body === i) contest.draw(at, seconds);
    stats.tiles += model.drawn;
    stats.level = Math.max(stats.level, model.deepest);
    const air = model.look.scaleHeight * 10 + model.look.cloudHeight + model.look.relief;
    const layer = { scene: model.scene, near: Math.max(0.02, (d - r - air) * 0.9 * corner, d * 1e-5), far: d + r * 1.2 + air, distance: d };
    if (low && i === flight.nearest) {
      layer.near = walker ? 3e-4 : 0.004;
      landLayer = layer;
    }
    layers.push(layer);

    // Does this planet stand between us and the star?
    const along = -(at[0] * sunward[0] + at[1] * sunward[1] + at[2] * sunward[2]);
    if (along > 0) {
      const miss = length(add(at, scale(sunward, along))) - r;
      shade *= Math.min(1, Math.max(0, miss / (r * 0.012)));
      if (miss < 0) sunHidden = true;
    }
    const size = r / d;
    const day = Math.max(0, (at[0] * toStar[0] + at[1] * toStar[1] + at[2] * toStar[2]) / d);
    dim -= 0.6 * Math.min(1, size * 1.6) * day;
    if (size > 0.05) {
      shipModel.bounce.position.fromArray(unit(at));
      shipModel.bounce.groundColor.setRGB(...model.look.highland).multiply(shipModel.sun.color);
      shipModel.bounce.intensity = size ** 2 * day * 3.2;
    }
  });
  sky.update(scale(eyeFromStar, 1 / LIGHT_YEAR), Math.max(0.03, dim), pipeline.pixelRatio);

  // Dust passes at a fraction of the true speed, which would leave nothing to see.
  const drift = new Vector3(...unit(flight.velocity)).multiplyScalar(Math.min(150, 26 * Math.log10(1 + flight.speed * 4)));
  dust.moved.addScaledVector(drift, dt);
  dust.uniforms.uMoved!.value.set(dust.moved.x % 120, dust.moved.y % 120, dust.moved.z % 120);
  dust.uniforms.uStreak!.value.copy(drift).multiplyScalar(-0.035);
  dust.uniforms.uLight!.value.copy(tint).multiplyScalar(0.16 * shade * Math.min(1, flight.speed));

  // Under the surface colours drown in the distance, and your own lamp takes over from the star.
  const sea = under ? planets[eye.body]!.model : null;
  shipModel.scene.fog = sea ? mist : null;
  if (sea) {
    mist.color.copy(sea.fog);
    mist.density = (sea.look.murk[0] + sea.look.murk[1] + sea.look.murk[2]) * 0.4;
    // Ship and suit stay in sight, however thick the liquid.
    mist.density = Math.min(mist.density, walker ? 0.06 : 0.032);
    dust.uniforms.uLight!.value.multiplyScalar(0);
  }
  lamp.intensity = sea ? 14 * (1 - Math.min(1, sea.gloom.y * 1.5)) : 0;
  const gloom = sea ? sea.gloom : new Vector3(1, 1, 1);

  const shipVisible = shipAway.length() < 4e4;
  // From the seat, the ship around you is the cockpit.
  shipModel.body.visible = shipVisible && mode !== "inside";
  crew.update(performance.now(), dt, seconds, eye, positions, (away, tag, range) => {
    const p = new Vector3(...away).applyQuaternion(camera.quaternion.clone().invert());
    const [x, y] = [p.x / -p.z / lens / camera.aspect, p.y / -p.z / lens];
    const seen = p.z < 0 && Math.abs(x) < 1 && Math.abs(y) < 1;
    tag.style.visibility = seen ? "visible" : "hidden";
    if (!seen) return;
    tag.style.transform = `translate(${((x + 1) / 2) * screen.width}px, ${((1 - y) / 2) * screen.height - 30}px)`;
    range.textContent = distanceText(length(away) / 1000);
  });
  shadows.count = 0;
  if (shipVisible) {
    shipModel.body.position.copy(shipAway);
    shipModel.body.quaternion.copy(ship.heading);
    // Bank into turns. Only for show: it does not change where the ship goes.
    shipModel.body.quaternion.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), ship.spin.y * 0.55));
    shipModel.update(new Vector3(...unit(scale(rebase(ship.place, STAR, positions).at, -1))),
      tint.clone().multiplyScalar(fluxAt(length(eyeFromStar)) * exposure * shade).multiply(gloom), ship.throttle, seconds, walker ? new Vector3(...scale(sub(walker.place.at, eye.at), 1000)) : shipModel.body.position, walker ? 26 : 16);
    shipModel.gear.visible = ship.altitude < 0.4 && ship.nearest !== STAR;
    shipModel.gear.scale.y = Math.min(1, Math.max(0.05, (0.4 - ship.altitude) / 0.25));
    if (ship.altitude < 0.06 && !ship.diving && ship.nearest !== STAR) castShade(ship.place, 9, 13, ship.altitude * 1000 - GEAR * 1000, ship.heading);
  }
  astronaut.group.visible = walker !== null && (!walker.riding || !!walker.mount);
  if (walker) {
    const stand = new Vector3(...walker.up);
    const face = new Vector3(...walker.facing).negate();
    astronaut.group.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(new Vector3().crossVectors(stand, face), stand, face));
    astronaut.group.position.set(...(scale(sub(walker.place.at, eye.at), 1000)));
    // Hips on its back.
    if (walker.mount) astronaut.group.position.addScaledVector(stand, walker.mount.seat - 0.84);
    else if (!walker.swimming) castShade(walker.place, 0.5, 0.5, walker.height(groundOf(walker.place.body)), astronaut.group.quaternion);
  }

  layers.sort((a, b) => b.distance - a.distance);
  const all: Layer[] = [{ scene: sky.scene, near: 0.1, far: 10 }, ...layers];
  const shared = landLayer as Layer | null;
  if (shared) all.push({ scene: shipModel.scene, near: shared.near * 1000, far: shared.far * 1000, sharesDepth: true });
  else all.push({ scene: dust.scene, near: 0.5, far: 200 });
  if (!shared && (shipModel.body.visible || crew.reach)) all.push({ scene: shipModel.scene, near: 1, far: Math.max(200, shipAway.length() + 60, crew.reach + 60) });
  if (mode === "inside") {
    cockpit.update(ship.heading, new Vector3(...sunward), tint.clone().multiplyScalar(fluxAt(starDistance) * exposure * shade).multiply(gloom), shipModel.scene.environment, input, readings(positions), seconds, dt);
    all.push({ scene: cockpit.scene, near: 0.05, far: 12 });
  }

  const sun = new Vector3(...sunward).applyQuaternion(camera.quaternion.clone().invert());
  const flare = { x: sun.x / -sun.z / lens / camera.aspect, y: sun.y / -sun.z / lens, power: 0 };
  if (sun.z < 0 && !sunHidden) flare.power = 0.012 * settings.bloom * Math.max(0, 1.2 - Math.hypot(flare.x, flare.y)) * Math.max(0, 1 - (starModel.radius / starDistance) * 6);
  pipeline.render(all, settings, flare, seconds);

  stats.calls = renderer.info.render.calls;
  stats.triangles = renderer.info.render.triangles;
  drawLabels(positions, lens);
  drawGuide(positions, lens);
  if (seconds - hud > 0.1) {
    hud = seconds;
    drawInstruments(flight, positions);
  }
  stats.cpu = performance.now() - began;
}

/** What is about to be built, and the vehicle being driven. */
function drawPlans(at: Vec, body: number): void {
  const p = view!.planets[body]!;
  const { model } = planets[body]!;
  const [style, here] = [styleOf(p), walker?.place.body === body ? walker : null];
  if (here?.riding && !here.mount) cities.show("mine", "vehicle", style, scale(sub(here.place.at, at), 1000), here.facing, slopeAt({ radii: planets.map((x) => x.model.look.radius), ground: (_, d) => model.ground(d) }, body, here.up, 0.002));
  else cities.show("mine", null, style);
  if (!plannedKind || !here) return cities.show("ghost", null, style);
  const d = spotAhead(plannedKind);
  const spot = scale(sub(scale(d, model.look.radius + model.ground(d)), at), 1000);
  cities.show("ghost", plannedKind, style, spot, plannedKind === "vehicle" ? here.gaze : scale(here.gaze, -1), here.up);
}

/** A soft shadow on the ground below something `high` metres up. */
function castShade(place: Place, wide: number, long: number, high: number, turn: Quaternion): void {
  const { model } = planets[ship.nearest]!;
  const d = unit(place.at);
  const at = scale(sub(scale(d, model.look.radius + model.ground(d) + 2e-5), eye.at), 1000);
  const fade = Math.max(0.01, 1 - high / 60);
  shadows.setMatrixAt(shadows.count++, new Matrix4().compose(new Vector3(...at), turn, new Vector3(wide * fade, 1, long * fade)));
  shadows.instanceMatrix.needsUpdate = true;
}

function drawLabels(positions: Vec[], lens: number): void {
  const back = camera.quaternion.clone().invert();
  for (const { body, element, range } of labels) {
    const away = offset(eye, { body, at: [0, 0, 0] }, positions);
    const p = new Vector3(...away).applyQuaternion(back);
    const radius = body === STAR ? starModel.radius : planets[body]!.model.look.radius;
    const d = length(away);
    const x = p.x / -p.z / lens / camera.aspect;
    const y = p.y / -p.z / lens;
    const size = radius / d / lens;
    // Close by, the world speaks for itself.
    const show = p.z < 0 && Math.abs(x) < 1.02 && Math.abs(y) < 1.02 && size < 0.35;
    element.style.visibility = show ? "visible" : "hidden";
    if (!show) continue;
    element.style.transform = `translate(${((x + 1) / 2) * screen.width}px, ${((1 - y) / 2 + size / 2) * screen.height}px)`;
    element.classList.toggle("chosen", body === selected);
    range.textContent = distanceText(d - radius);
  }
}

/** Where to go now: the next beacon, the ship when on foot, or the chosen world. */
function goal(positions: Vec[]): { name: string; to: Vec; range: number } | null {
  const next = contest?.done ? undefined : contest?.next;
  const self = walker ? walker.place : active().place;
  const towards = (name: string, place: Place, less = 0) => {
    const to = offset(self, place, positions);
    return { name, to, range: Math.max(0, length(to) - less) };
  };
  if (contest && next) return towards(contest.kind === "run" ? "Beacon" : "Ring", { body: contest.body, at: next });
  if (walker) return toShip() > 25 ? towards("Your ship", ship.place) : null;
  if (selected === active().nearest && active().altitude < 100) return null;
  return towards(selected === STAR ? "The star" : view!.planets[selected]!.name, { body: selected, at: [0, 0, 0] }, selected === STAR ? starModel.radius : planets[selected]!.model.look.radius);
}
/** An arrow at the edge of the screen towards what is out of view, and a mark where the nose points. */
function drawGuide(positions: Vec[], lens: number): void {
  const back = camera.quaternion.clone().invert();
  const nose = $("nose");
  const ahead = new Vector3(...ship.forward).applyQuaternion(back);
  const aiming = flying() && !ship.landed && ahead.z < -0.2;
  nose.style.visibility = aiming ? "visible" : "hidden";
  if (aiming) nose.style.transform = `translate(${((ahead.x / -ahead.z / lens / camera.aspect + 1) / 2) * screen.width}px, ${((1 - ahead.y / -ahead.z / lens) / 2) * screen.height}px)`;

  const arrow = $("guide-arrow");
  const target = goal(positions);
  arrow.style.visibility = target ? "visible" : "hidden";
  if (!target) return;
  const p = new Vector3(...unit(target.to)).applyQuaternion(back);
  let [x, y] = [p.x / Math.max(1e-3, Math.abs(p.z)) / lens / camera.aspect, p.y / Math.max(1e-3, Math.abs(p.z)) / lens];
  const inView = p.z < 0 && Math.abs(x) < 0.9 && Math.abs(y) < 0.85;
  let turn = 180;
  if (!inView) {
    const k = 1 / Math.max(1e-6, Math.hypot(x, y));
    // On an oval well inside the panels, pointing outwards.
    turn = (Math.atan2(x * k * screen.width, y * k * screen.height) * 180) / Math.PI;
    [x, y] = [x * k * 0.42, y * k * 0.55];
  } else if (!contest && !walker) return void (arrow.style.visibility = "hidden"); // Its label is already there.
  arrow.style.transform = `translate(${((x + 1) / 2) * screen.width}px, ${((1 - y) / 2) * screen.height}px)`;
  (arrow.firstElementChild as SVGElement).style.transform = `rotate(${turn}deg)`;
  arrow.querySelector("b")!.textContent = target.name;
  const angle = Math.round((new Vector3(...unit(target.to)).angleTo(new Vector3(...(walker ? walker.gaze : active().forward))) * 180) / Math.PI);
  arrow.querySelector("span")!.textContent = `${distanceText(target.range)}${inView || touch ? "" : `, turn ${angle}°`}`;
}

/** What the screens in the cockpit show. */
function readings(positions: Vec[]): Parameters<Cockpit["update"]>[5] {
  const own = ship.heading.clone().invert();
  const target = goal(positions);
  const farthest = Math.max(...view!.planets.map((p) => p.orbit.axis)) * AU;
  const flat = (v: Vec) => ({ r: Math.min(1.08, Math.hypot(v[0], v[2]) / farthest), angle: Math.atan2(v[2], v[0]) });
  const near = ship.nearest === STAR ? "the star" : view!.planets[ship.nearest]!.name;
  return {
    speed: speedText(ship.speed).join(" "), height: distanceText(ship.altitude), place: ship.landed ? `landed on ${near}` : `above ${near}`, throttle: ship.throttle,
    up: new Vector3(...unit(rebase(ship.place, ship.nearest, positions).at)).applyQuaternion(own),
    target: target && { to: new Vector3(...unit(target.to)).applyQuaternion(own), name: target.name, range: distanceText(target.range) },
    map: positions.map((p, i) => ({ ...flat(p), chosen: i === selected })), here: flat(rebase(ship.place, STAR, positions).at),
  };
}

/** What an animal does and what else it considered, with the odds. */
function thought(mind: Mind, swims: boolean, domain: SpeciesView["domain"]): string {
  const doing = { carry: "Carrying you", wander: swims ? "Swimming about" : "Wandering", rest: "Resting", sleep: domain === "machine" ? "Charging" : "Sleeping", court: domain === "machine" ? "Building a small one together" : "Pairing up", scavenge: "Going to eat the dead", eat: "Eating", hunt: `Hunting, ${Math.round(mind.chance * 100)}% likely to succeed`, flee: "Fleeing", watch: "Watching you", guard: "Defending its own", follow: "Following you", dead: { killed: "Killed by a hunter", starved: "Died of hunger", old: "Died of old age" }[mind.cause ?? "killed"] }[mind.doing];
  const verbs = { carry: "carry you", wander: "wander", rest: "rest", sleep: "sleep", court: "pair up", scavenge: "eat the dead", eat: "eat", hunt: "hunt", flee: "flee", watch: "watch", guard: "defend", follow: "follow you", dead: "die" };
  const odds = ["carry", "flee", "guard", "dead", "sleep", "court"].includes(mind.doing) ? "" : mind.odds.slice(0, 3).map(([d, p]) => `${verbs[d]} ${Math.round(p * 100)}%`).join(", ");
  if (mind.doing === "dead") return doing;
  const life = mind.grown < 1 ? "young" : mind.age > 0.88 * mind.span ? "old" : "grown up";
  const percent = (x: number) => `${Math.round(x * 100)}%`;
  return `${doing}, ${life}. Hunger ${percent(mind.hunger)}, fear ${percent(mind.fear)}, tiredness ${percent(Math.max(mind.tired, 1 - mind.breath))}${mind.health < 1 && mind.hunger >= 1 ? `, starving, strength ${percent(mind.health)}` : ""}${odds ? `. Its choice was: ${odds}` : ""}`;
}

function drawInstruments(flight: Flight, positions: Vec[]): void {
  const near = creatures.nearest;
  const [speed, unitName] = speedText(walker ? walker.speed / 1000 : flight.speed);
  $("company").textContent = near && near.distance < (walker ? 14 : 0) ? `${near.species.name}: ${{ organic: "carbon", silicon: "silicon", machine: "machine" }[near.species.domain]} life${{ producer: "", grazer: ", eats plants", predator: ", hunts other animals", omnivore: ", hunts and eats plants", decomposer: ", eats the dead" }[near.species.role]}, ${number(near.species.count)} alive, ${number(near.species.size, 1)} mm long in truth${near.species.age ? `. ${AGE_NAMES[near.species.domain][near.species.age]}` : ""}${near.species.nature ? `. Made ${near.species.nature}` : ""}${near.mind ? `. ${thought(near.mind, near.swims, near.species.domain)}` : ""}` : "";
  if (plannedKind) $("sitenote").textContent = plannedKind === "road" ? (roadFrom ? "Walk to where the road goes next" : "Walk to where the road begins") : `Place ${BUILDS[plannedKind]}`;
  const step = $("step");
  const animal = mountable();
  const wheels = !!walker && !walker.riding && !walker.swimming && (!!parked() || cities.within(walker.place.at, 4.5));
  step.hidden = walker ? !walker.riding && !wheels && !animal && toShip() > 22 : !ship.landed || mode === "free";
  step.textContent = `${walker?.mount ? "Get off" : walker?.riding ? "Get out" : parked() ? "Drive" : animal ? "Climb on" : wheels ? "Drive" : walker ? "Get in" : "Step out"}${touch ? "" : " (G)"}`;
  // Buttons show only where they do something.
  document.body.classList.toggle("riding", !!walker?.riding && !walker.mount);
  document.body.classList.toggle("wet", !!walker?.swimming);
  document.body.classList.toggle("low", !walker && flight.nearest !== STAR && flight.altitude < 20);
  $("speed").textContent = speed;
  $("unit").textContent = unitName;
  $("throttle").style.transform = `scaleX(${Math.abs(flight.throttle)})`;
  $("throttle").parentElement!.setAttribute("aria-valuenow", String(Math.round(flight.throttle * 100)));
  const nearName = flight.nearest === STAR ? "the star" : view!.planets[flight.nearest]!.name;
  $("altitude").textContent = walker ? `On foot on ${nearName}, ${number(toShip())} m from the ship`
    : ship.landed && flying() ? `Landed on ${nearName}` : `${distanceText(flight.altitude)} above ${flight.diving ? "the sea floor of " : ""}${nearName}`;
  $("status").textContent = walker ? (walker.mount ? "Riding. Shift to gallop, Space to jump" : walker.riding ? "Driving. Shift for full speed" : walker.flying ? "Jetpack" : walker.depth > 2.4 ? `Diving in ${LIQUIDS[view!.planets[walker.place.body]!.liquid].name}, ${number(walker.depth)} m deep, ${number(walker.clear)} m to the bottom. Space up, V down` : walker.swimming ? `Swimming in ${LIQUIDS[view!.planets[walker.place.body]!.liquid].name}. V to dive` : "")
    : ship.landed && flying() ? (ship.diving ? "On the sea floor. R to rise" : isLiquid(ship.nearest, unit(rebase(ship.place, ship.nearest, positions).at)) ? "R or W to take off, V to dive" : "R or W to take off")
    : ship.diving && flying() ? `Diving in ${LIQUIDS[view!.planets[ship.nearest]!.liquid].name}, ${distanceText(ship.depth)} deep. V down, R up`
    : flight.autopilot === null ? (flight.throttle < 0 ? "Reversing" : flying() && flight.nearest !== STAR && flight.altitude < 5 ? "V to go down and land, R to rise" : "") : `${flight.site ? "Landing on" : "Flying to"} ${flight.autopilot === STAR ? "the star" : view!.planets[flight.autopilot]!.name}`;
  if (touch) {
    // A phone has room for the few words that matter now.
    if (near?.mind && $("company").textContent) $("company").textContent = `${near.species.name}: ${thought(near.mind, near.swims, near.species.domain).split(/[.,]/)[0]!.toLowerCase()}`;
    $("altitude").textContent = walker ? (walker.depth > 2.4 ? `${number(walker.depth)} m deep` : "") : ship.landed && flying() ? "" : distanceText(flight.altitude);
    if (walker || flight.autopilot === null) $("status").textContent = "";
  }
  const away = length(sub(offset(flight.place, { body: selected, at: [0, 0, 0] }, positions), [0, 0, 0]));
  $("away").textContent = distanceText(selected === flight.nearest ? flight.altitude : away - (selected === STAR ? starModel.radius : planets[selected]!.model.look.radius));
  const years = clock / YEAR;
  $("date").textContent = years < 100 ? `Year ${number(Math.floor(years))}, day ${number(Math.floor((years % 1) * 365.25))}` : `Year ${number(Math.floor(years))}`;
  $("fps").textContent = `${number(1000 / frameTime)} frames a second, ${stats.calls} draw calls`;
}

function loop(now: number): void {
  requestAnimationFrame(loop);
  const passed = now - previous;
  previous = now;
  if (!view) return;
  if (passed < 250) adapt(passed);
  frame(Math.min(0.1, Math.max(0.001, passed / 1000)));
}
/** Before drawing, never after: a canvas that changes size goes blank. */
function adapt(passed: number): void {
  frameTime += (passed - frameTime) * 0.05;
  stats.frames.push(passed);
  if (stats.frames.length > 600) stats.frames.shift();
  settled += passed;
  if (!settings.adaptive || settled < 2000) return;
  settled = 0;
  const { resolution } = pipeline;
  if (frameTime > 22) pipeline.resolution = Math.max(0.5, resolution - 0.1);
  else if (frameTime < 13 && resolution < 1) pipeline.resolution = Math.min(1, resolution + 0.1);
  if (pipeline.resolution !== resolution) pipeline.resize();
}
requestAnimationFrame(loop);

// For measuring and for tests in the browser console.
Object.assign(window, { universe: { stats, creatures, cities, order, planBuilding, placeBuilding, hand, crew, contest: () => contest, play, cockpit, walker: () => walker, stepOut, keys, land, rig, shipModel, starModel: () => starModel, ship, drone, pipeline, planets, frame, select, flyTo, setMode, settings, look, view: () => view, eye: () => eye, setRate: (r: number) => (rate = r),
  toStar: (body: number) => unit(scale(systemPositions(view!.star, view!.planets.map((p) => p.orbit), clock)[body]!, -1)),
  aim: (f: Flight, to: Vec, up: Vec) => f.heading.setFromRotationMatrix(new Matrix4().lookAt(new Vector3(), new Vector3(...to), new Vector3(...up))),
  snap: () => rig.copy(ship.heading),
} });
