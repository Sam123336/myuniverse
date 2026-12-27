/** The playable page: ties the simulation, the ship, the cameras and the renderer together. */
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, LineSegments, Matrix4, PMREMGenerator, Quaternion, Scene, ShaderMaterial, Vector3,
} from "three";
import { blackbody, blend, type Appearance } from "./appearance.ts";
import { add, AU, length, LIGHT_YEAR, offset, rebase, scale, STAR, sub, systemPositions, unit, type Place, type Vec } from "./coordinates.ts";
import { Flight, IDLE, type Controls, type Surroundings } from "./flight.ts";
import { Pipeline, type Layer } from "./pipeline.ts";
import { PlanetModel } from "./planet.ts";
import { QUALITY, type QualityName } from "./quality.ts";
import { ShipModel } from "./ship.ts";
import type { Order, PlanetView, SystemView } from "./simulation.ts";
import { Sky } from "./sky.ts";
import { StarModel } from "./star.ts";
import { terrainSeed } from "./terrain.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const YEAR = 31.5576;
const query = new URLSearchParams(location.search);
// Not every seed can start life; 3 has a desert, an ocean and an ice world.
const seed = Number(query.get("seed") ?? 3) || 3;

// ---------- Settings ----------

/** Phones and tablets get buttons on the screen, a tighter layout and lighter graphics to begin with. */
const touch = matchMedia("(pointer: coarse)").matches || query.has("touch");
document.body.classList.toggle("touch", touch);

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
  throw new Error(message);
};
if (!document.createElement("canvas").getContext("webgl2")) fail("This page needs WebGL 2, which this browser or graphics card does not offer.");
const pipeline = new Pipeline($<HTMLCanvasElement>("view"), touch ? 1.5 : 1);
const { renderer, camera } = pipeline;
pipeline.setQuality(QUALITY[settings.quality]);

// ---------- Simulation ----------

let view: SystemView | null = null;
/** Simulated time on screen, in cycles. The engine follows in larger steps. */
let clock = 0;
let rate = 0.0036;
let busy = true;
const worker = new Worker(new URL("./simulation.ts", import.meta.url), { type: "module" });
const order = (o: Order) => {
  busy = true;
  worker.postMessage(o);
};
worker.onerror = () => fail("The simulation could not start. Reload the page to try again.");
worker.onmessage = ({ data }: MessageEvent<{ view?: SystemView; error?: string }>) => {
  busy = false;
  if (data.error) {
    if (!view) fail(`Star system ${seed} could not be made: ${data.error}. Try another number in the address, such as ?seed=3.`);
    $("skipnote").textContent = data.error;
    return;
  }
  receive(data.view!);
};

const planets: { model: PlanetModel; from: Appearance; to: Appearance; since: number }[] = [];
let sky: Sky;
let starModel: StarModel;
const shipModel = new ShipModel();
const ship = new Flight({ body: STAR, at: [0, 0, AU] });
/** The free camera flies like a ship nobody can see. */
const drone = new Flight({ body: STAR, at: [0, 0, 0] });

function setSky(): void {
  sky?.dispose();
  const q = QUALITY[settings.quality];
  sky = new Sky(renderer, seed, q.stars, q.backdrop);
  const mirror = new PMREMGenerator(renderer);
  shipModel.scene.environment?.dispose();
  shipModel.scene.environment = mirror.fromCubemap(sky.backdrop.texture).texture;
  shipModel.scene.environmentIntensity = 4;
  mirror.dispose();
}

function receive(next: SystemView): void {
  const first = !view;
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
    const start = next.planets.reduce((best, p, i) => (p.look.sea * p.look.cloudCover > next.planets[best]!.look.sea * next.planets[best]!.look.cloudCover ? i : best), 0);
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
  } else {
    starModel.setStar(next.star);
    next.planets.forEach((p, i) => {
      const planet = planets[i]!;
      planet.from = planet.model.look;
      planet.to = p.look;
      planet.since = seconds;
    });
  }
  showFacts();
}

// ---------- Input ----------

const keys = new Set<string>();
let mode: "follow" | "free" = "follow";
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
    thrust: axis(["KeyW"], ["KeyS"]), brake: keys.has("Space"),
  };
}
function setMode(next: typeof mode): void {
  if (next === "free" && mode !== "free") {
    drone.place = { ...eye };
    drone.heading.copy(camera.quaternion);
    drone.velocity = [0, 0, 0];
    drone.throttle = 0;
    drone.autopilot = null;
  }
  mode = next;
  look.yaw = look.pitch = 0;
  $("camera").textContent = mode === "free" ? "Free camera" : "Ship camera";
}
const flyTo = (body: number) => {
  active().autopilot = body;
};
function select(body: number): void {
  selected = body;
  showFacts();
}
addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code === "Space" && e.target instanceof HTMLButtonElement) return;
  keys.add(e.code);
  if (e.repeat) return;
  if (e.code === "KeyC") setMode(mode === "free" ? "follow" : "free");
  else if (e.code === "KeyF") flyTo(selected);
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
  look.held = true;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointermove", (e) => {
  const finger = fingers.get(e.pointerId);
  if (!finger) return;
  const before = spread();
  // Safari on phones leaves movementX empty, so measure it here.
  const [dx, dy] = [e.clientX - finger.x, e.clientY - finger.y];
  [finger.x, finger.y] = [e.clientX, e.clientY];
  if (before) return void setZoom((zoom * before) / Math.max(1, spread()));
  const speed = touch ? 0.006 : 0.0032;
  if (mode === "free") {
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
    set(((e.clientX - left) / width) * 2 - 1, ((e.clientY - top) / width) * 2 - 1);
  };
  pad.addEventListener("pointerdown", (e) => {
    pad.setPointerCapture(e.pointerId);
    move(e);
  });
  pad.addEventListener("pointermove", move);
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) pad.addEventListener(type, () => set(0, 0));
}
addEventListener("contextmenu", (e) => touch && e.preventDefault());
$("menu").onclick = () => $("menu").setAttribute("aria-expanded", String(document.body.classList.toggle("menu")));
$("more").onclick = () => $("more").setAttribute("aria-expanded", String(document.body.classList.toggle("facts")));

canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  setZoom(zoom * Math.exp(e.deltaY * 0.001));
}, { passive: false });
addEventListener("resize", () => pipeline.resize());

// ---------- Panels ----------

const number = (x: number, digits = 0) => x.toLocaleString("en", { maximumFractionDigits: digits });
const distanceText = (km: number) =>
  km < 10 ? `${number(km, 1)} km` : km < 1e6 ? `${number(km)} km` : km < 0.02 * AU ? `${number(km / 1e6, 1)} million km` : `${number(km / AU, 2)} AU`;
const speedText = (v: number): [string, string] =>
  v < 10 ? [number(v, 2), "km/s"] : v < 30000 ? [number(v), "km/s"] : v < 299792 * 100 ? [number(v / 299792, 1), "× light speed"] : [number(v / 299792), "× light speed"];
const GAS: Record<string, string> = { oxygen: "oxygen", carbonDioxide: "carbon dioxide", nitrogen: "nitrogen", sulfurDioxide: "sulphur dioxide", methane: "methane", hydrogen: "hydrogen" };

const labels: { body: number; element: HTMLButtonElement; range: HTMLElement }[] = [];
function buildList(): void {
  const list = $("list");
  list.replaceChildren();
  $("labels").replaceChildren();
  [STAR, ...view!.planets.keys()].forEach((body) => {
    const name = body === STAR ? "Star" : view!.planets[body]!.name;
    const item = Object.assign(document.createElement("button"), { type: "button", textContent: name });
    item.dataset.body = String(body);
    item.onclick = () => select(body);
    list.append(item);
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
function showFacts(): void {
  if (!view) return;
  for (const b of $("list").children as HTMLCollectionOf<HTMLElement>) b.setAttribute("aria-pressed", String(b.dataset.body === String(selected)));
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
    rows.push(["Equator", `${kind(p)}, ${number(p.regions[0]!.temperature)} °C`], ["Poles", `${number(p.regions[2]!.temperature)} °C`],
      ["Radius", `${number(p.look.radius)} km`], ["Gravity", `${number(p.gravity, 2)} g`],
      ["Air", `${number(p.pressure, 2)} atm, mostly ${GAS[p.gases[0]![0]] ?? p.gases[0]![0]}`],
      ["Life on the surface", number(count(surface))], ["Life underground", number(count(below))], ["Species", number(p.species)]);
  }
  $("facts").replaceChildren(...rows.flatMap(([k, v]) => [
    Object.assign(document.createElement("dt"), { textContent: k }), Object.assign(document.createElement("dd"), { textContent: v }),
  ]));
}
$("fly").onclick = () => flyTo(selected);
$("camera").onclick = () => setMode(mode === "free" ? "follow" : "free");
$("rate").onchange = () => (rate = Number($<HTMLSelectElement>("rate").value));
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-skip]"))
  b.onclick = () => {
    if (busy) return void ($("skipnote").textContent = "Still working on the last request.");
    $("skipnote").textContent = "Simulating. You can keep flying.";
    skipping = true;
    order({ type: "skip", years: Number(b.dataset.skip) });
  };
let skipping = false;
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
order({ type: "start", seed });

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
  if (!(skipping && busy)) clock += rate * dt;
  if (skipping && !busy) {
    skipping = false;
    $("skipnote").textContent = "";
  }
  if (!busy && clock - view!.time >= 4) order({ type: "advance", cycles: Math.floor(clock - view!.time) });

  for (const p of planets) p.model.look = seconds - p.since < 3 ? blend(p.from, p.to, Math.max(0, (seconds - p.since) / 3)) : p.to;
  const positions = systemPositions(star, view!.planets.map((p) => p.orbit), clock);
  const world: Surroundings = {
    positions, starRadius: starModel.radius, radii: planets.map((p) => p.model.look.radius), ground: (body, d) => planets[body]!.model.ground(d),
  };
  const input = controls();
  ship.step(dt, mode === "follow" ? input : IDLE, world);
  if (mode === "free") drone.step(dt, input, world);

  // Camera.
  const flight = active();
  const effort = Math.min(1, Math.max(0, flight.throttle)) * Math.min(1, flight.altitude / 2000);
  // Upright screens are narrow: open the view and step back until the whole ship fits.
  const upright = Math.max(0, 1 - camera.aspect);
  camera.fov += (50 + 22 * upright + 7 * effort - camera.fov) * (1 - Math.exp(-dt * 1.5));
  const shipAway = new Vector3();
  if (mode === "follow") {
    rig.slerp(ship.heading, 1 - Math.exp(-dt * 4.5));
    if (!look.held && (input.yaw || input.pitch || ship.autopilot !== null)) {
      look.yaw *= Math.exp(-dt * 2);
      look.pitch *= Math.exp(-dt * 2);
    }
    camera.quaternion.copy(rig)
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), look.yaw))
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), look.pitch));
    const back = new Vector3(0, 0, 34 * zoom * (1 + 0.7 * upright)).applyQuaternion(camera.quaternion).add(new Vector3(0, 7.2 * zoom, 0).applyQuaternion(rig));
    eye = { body: ship.place.body, at: add(ship.place.at, scale(back.toArray(), 1e-3)) };
    shipAway.copy(back).negate();
  } else {
    camera.quaternion.copy(drone.heading);
    eye = drone.place;
    shipAway.fromArray(scale(offset(eye, ship.place, positions), 1000));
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
  const pixel = (camera.fov * Math.PI) / 180 / (innerHeight * pipeline.pixelRatio);

  // Depth is measured straight ahead, so in the corners of the view things are closer in depth than in distance.
  const lens = Math.tan((camera.fov * Math.PI) / 360);
  const corner = 1 / Math.hypot(1, lens, lens * camera.aspect);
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
    model.update(at, toStar, tint.clone().multiplyScalar(fluxAt(length(positions[i]!)) * exposure), seconds, pixel, QUALITY[settings.quality], 5);
    stats.tiles += model.drawn;
    stats.level = Math.max(stats.level, model.deepest);
    const air = model.look.scaleHeight * 10 + model.look.cloudHeight + model.look.relief;
    layers.push({ scene: model.scene, near: Math.max(0.02, (d - r - air) * 0.9 * corner, d * 1e-5), far: d + r * 1.2 + air, distance: d });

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

  const shipVisible = shipAway.length() < 4e4;
  if (shipVisible) {
    shipModel.body.position.copy(shipAway);
    shipModel.body.quaternion.copy(ship.heading);
    // Bank into turns. Only for show: it does not change where the ship goes.
    shipModel.body.quaternion.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), ship.spin.y * 0.55));
    shipModel.update(new Vector3(...unit(scale(rebase(ship.place, STAR, positions).at, -1))),
      tint.clone().multiplyScalar(fluxAt(length(eyeFromStar)) * exposure * shade), ship.throttle, seconds);
  }

  layers.sort((a, b) => b.distance - a.distance);
  const all: Layer[] = [{ scene: sky.scene, near: 0.1, far: 10 }, ...layers, { scene: dust.scene, near: 0.5, far: 200 }];
  if (shipVisible) all.push({ scene: shipModel.scene, near: 1, far: Math.max(200, shipAway.length() + 60) });

  const sun = new Vector3(...sunward).applyQuaternion(camera.quaternion.clone().invert());
  const flare = { x: sun.x / -sun.z / lens / camera.aspect, y: sun.y / -sun.z / lens, power: 0 };
  if (sun.z < 0 && !sunHidden) flare.power = 0.012 * settings.bloom * Math.max(0, 1.2 - Math.hypot(flare.x, flare.y)) * Math.max(0, 1 - (starModel.radius / starDistance) * 6);
  pipeline.render(all, settings, flare, seconds);

  stats.calls = renderer.info.render.calls;
  stats.triangles = renderer.info.render.triangles;
  drawLabels(positions, lens);
  if (seconds - hud > 0.1) {
    hud = seconds;
    drawInstruments(flight, positions);
  }
  stats.cpu = performance.now() - began;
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
    element.style.transform = `translate(${((x + 1) / 2) * innerWidth}px, ${((1 - y) / 2 + size / 2) * innerHeight}px)`;
    element.classList.toggle("chosen", body === selected);
    range.textContent = distanceText(d - radius);
  }
}

function drawInstruments(flight: Flight, positions: Vec[]): void {
  const [speed, unitName] = speedText(flight.speed);
  $("speed").textContent = speed;
  $("unit").textContent = unitName;
  $("throttle").style.transform = `scaleX(${Math.abs(flight.throttle)})`;
  $("throttle").parentElement!.setAttribute("aria-valuenow", String(Math.round(flight.throttle * 100)));
  const near = flight.nearest === STAR ? "the star" : view!.planets[flight.nearest]!.name;
  $("altitude").textContent = `${distanceText(flight.altitude)} above ${near}`;
  $("status").textContent = flight.autopilot === null ? (flight.throttle < 0 ? "Reversing" : "") : `Flying to ${flight.autopilot === STAR ? "the star" : view!.planets[flight.autopilot]!.name}`;
  const away = length(sub(offset(flight.place, { body: selected, at: [0, 0, 0] }, positions), [0, 0, 0]));
  $("away").textContent = distanceText(away - (selected === STAR ? starModel.radius : planets[selected]!.model.look.radius));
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
Object.assign(window, { universe: { stats, shipModel, starModel: () => starModel, ship, drone, pipeline, planets, frame, select, flyTo, setMode, settings, look, view: () => view, eye: () => eye, setRate: (r: number) => (rate = r),
  toStar: (body: number) => unit(scale(systemPositions(view!.star, view!.planets.map((p) => p.orbit), clock)[body]!, -1)),
  aim: (f: Flight, to: Vec, up: Vec) => f.heading.setFromRotationMatrix(new Matrix4().lookAt(new Vector3(), new Vector3(...to), new Vector3(...up))),
  snap: () => rig.copy(ship.heading),
} });
