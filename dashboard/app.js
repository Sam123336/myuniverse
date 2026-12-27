/** Dashboard UI. All biology lives in ./engine; this file only calls it and draws the result. */
import {
  changeRegion, compatibility, createWorld, foodWeb, introduce, meanTraits, roleOf, step, validateGenome,
} from "./engine/index.js";
import * as life from "./engine/volcanic.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (n) => Math.round(n).toLocaleString("en");
const short = (n) => (n >= 1e6 ? (n / 1e6).toFixed(2) + "M" : n >= 1e4 ? Math.round(n / 1e3) + "k" : fmt(n));
const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

const ROLES = ["producer", "decomposer", "grazer", "omnivore", "predator"];
const PLURAL = { producer: "Producers", decomposer: "Decomposers", grazer: "Grazers", omnivore: "Omnivores", predator: "Predators" };
/** Shape as well as colour tells roles apart. Drawn around 0,0 with radius r. */
const SHAPE = {
  producer: (r) => `<circle r="${r * 0.8}"/>`,
  decomposer: (r) => `<rect x="${-r * 0.85}" y="${-r * 0.85}" width="${r * 1.7}" height="${r * 1.7}"/>`,
  grazer: (r) => `<ellipse rx="${r * 1.35}" ry="${r * 0.8}"/>`,
  omnivore: (r) => `<path d="M0 ${-r * 1.2}L${r * 1.2} 0L0 ${r * 1.2}L${-r * 1.2} 0Z"/>`,
  predator: (r) => `<path d="M0 ${-r * 1.2}L${r * 1.15} ${r * 0.9}H${-r * 1.15}Z"/>`,
};
const SIZE = { producer: 3.2, decomposer: 4, grazer: 5, omnivore: 5, predator: 7.5 };
const key = (role) => `<svg class="key" viewBox="-8 -8 16 16" fill="var(--${role})" aria-hidden="true">${SHAPE[role](5.8)}</svg>`;

/** Left to right in the landscape, coolest to hottest. */
const ORDER = ["highlands", "caves", "sea", "vents", "plains", "lava"];
const ENV = [
  ["temperature", "Temperature", -60, 220, 1, (v) => `${Math.round(v)}°C`],
  ["water", "Water", 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`],
  ["radiation", "Radiation", 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`],
  ["light", "Light energy", 0, 120000, 1000, fmt],
  ["chemical", "Chemical energy", 0, 120000, 1000, fmt],
];
const pct = (v) => `${Math.round(v * 100)}%`;
const TRAITS = [
  ["temperatureMin", "Coldest comfort", -60, 200, 1, (v) => `${Math.round(v)}°C`],
  ["temperatureMax", "Hottest comfort", -60, 200, 1, (v) => `${Math.round(v)}°C`],
  ["bodySize", "Body size", 0.1, 60, 0.1, (v) => `${v.toFixed(v < 10 ? 2 : 1)} mm`],
  ["movementSpeed", "Speed", 0, 5, 0.05, (v) => v.toFixed(2)],
  ["defence", "Defence", 0, 1, 0.01, pct],
  ["radiationResistance", "Radiation resistance", 0, 1, 0.01, pct],
  ["waterNeed", "Water need", 0.02, 1, 0.01, pct],
  ["metabolism", "Metabolism", 0.1, 5, 0.05, (v) => v.toFixed(2)],
  ["reproductionRate", "Breeding rate", 0.05, 5, 0.05, (v) => v.toFixed(2)],
  ["lifespan", "Lifespan", 1, 100, 1, (v) => `${Math.round(v)} cycles`],
  ["eatsDetritus", "Eats dead matter", 0, 1, 0.01, pct],
  ["eatsProducers", "Eats producers", 0, 1, 0.01, pct],
  ["eatsConsumers", "Eats consumers", 0, 1, 0.01, pct],
];
const isDiet = (name) => name.startsWith("eats");
const PRESETS = {
  Ventothrix: life.ventothrix, Pyrolith: life.pyrolith, Ashmat: life.ashmat, Cinderworm: life.cinderworm,
  Mosscrawler: life.mosscrawler, Razorback: life.razorback, Frostling: life.frostling,
};

// ---------- State ----------

const STORE = "life-engine-dashboard-1";
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
let world;
/** Population per role over time: [{ t, n: [producers, decomposers, ...] }]. */
let samples = [];
let playing = !reduced;
let place = "sea";
let chosen = null;
let undo = [];
let hoverT = null;

const region = (id = place) => world.planet.regions.find((r) => r.id === id);

function sample(force) {
  const last = samples.at(-1);
  if (!force && last && world.time - last.t < 5) return;
  if (last?.t === world.time) samples.pop();
  const n = ROLES.map(() => 0);
  for (const s of world.strains) n[ROLES.indexOf(roleOf(s.genome))] += s.count;
  samples.push({ t: world.time, n });
  if (samples.length > 2400) samples = samples.filter((_, i) => i % 2 === 0 || i > 2000);
}
function run(cycles, dt = 1) {
  for (let done = 0; done < cycles; done += dt) {
    step(world, dt);
    sample();
  }
}
const pack = () => JSON.stringify({ world, samples });
function unpack(text) {
  const data = JSON.parse(text);
  if (!data.world?.planet?.regions?.length || !Array.isArray(data.samples)) throw new Error("Unreadable save");
  ({ world, samples } = data);
}

/** Make a change that can be undone. If it throws, nothing has happened. */
function act(label, change) {
  const before = pack();
  try {
    change();
  } catch (e) {
    unpack(before);
    throw e;
  }
  undo.push({ label, before });
  if (undo.length > 12) undo.shift();
  sample(true);
  refresh();
}

function start(scenario, seed) {
  world = createWorld(life.richPlanet, seed, { originRate: scenario === "empty" ? 0.02 : 0 });
  samples = [];
  const add = (name, n) => introduce(world, name, PRESETS[name], "caves", n);
  if (scenario !== "empty") add("Ventothrix", 2000);
  if (scenario === "full" || scenario === "vacant") add("Cinderworm", 500);
  sample(true);
  if (scenario === "full") {
    run(200, 2);
    add("Mosscrawler", 300);
    run(250, 2);
    add("Razorback", 100);
    run(250, 2);
  }
  chosen = null;
}

let saved = 0;
function save() {
  try {
    localStorage.setItem(STORE, pack());
  } catch {
    // Storage full or blocked: the page still works, it just will not remember.
  }
  saved = performance.now();
}

// ---------- Landscape ----------

const STOPS = [[-60, 126, 148, 168], [20, 98, 96, 106], [60, 104, 68, 60], [100, 122, 54, 38], [160, 142, 42, 22], [220, 176, 46, 14]];
function groundColour(t, shade = 1) {
  let i = STOPS.findIndex((s) => s[0] >= t);
  if (i < 0) i = STOPS.length - 1;
  const [a, b] = [STOPS[Math.max(0, i - 1)], STOPS[i]];
  const f = b === a ? 0 : clamp((t - a[0]) / (b[0] - a[0]), 0, 1);
  return `rgb(${[1, 2, 3].map((k) => Math.round((a[k] + (b[k] - a[k]) * f) * shade)).join()})`;
}
/** Repeatable pseudo-random number, 0..1. */
const noise = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

let scene = { w: 0, h: 0 };
/** Terrain height at the seven borders between habitats, as a fraction of the picture height. */
const EDGE = [0.42, 0.47, 0.5, 0.5, 0.48, 0.44, 0.4];

function drawGround() {
  const box = $("scene").getBoundingClientRect();
  const [w, h] = [box.width, box.height];
  scene = { w, h };
  const cw = w / 6;
  let out = "";
  ORDER.forEach((id, i) => {
    const r = region(id);
    const [x, y0, y1] = [i * cw, EDGE[i] * h, EDGE[i + 1] * h];
    const X = (f) => (x + f * cw).toFixed(1);
    const Y = (f) => (f * h).toFixed(1);
    const base = groundColour(r.temperature);
    const dark = groundColour(r.temperature, 0.62);
    const lite = groundColour(r.temperature, 1.28);
    let ridge = `L${X(1)} ${y1}`;
    let behind = "";
    let front = "";
    if (id === "highlands") {
      const peaks = [[0.24, 0.16], [0.42, 0.33], [0.66, 0.1], [0.84, 0.36]];
      ridge = peaks.map(([px, py]) => `L${X(px)} ${Y(py)}`).join("") + `L${X(1)} ${y1}`;
      front = `<path fill="${dark}" d="M${X(0.66)} ${Y(0.1)}L${X(0.84)} ${Y(0.36)}L${X(1)} ${y1}L${X(0.74)} ${Y(0.5)}Z"/>`;
      if (r.temperature < 45)
        front += `<path fill="#fff" d="M${X(0.24)} ${Y(0.16)}L${X(0.33)} ${Y(0.245)}L${X(0.25)} ${Y(0.225)}L${X(0.17)} ${Y(0.255)}Z"/><path fill="#fff" d="M${X(0.66)} ${Y(0.1)}L${X(0.755)} ${Y(0.235)}L${X(0.68)} ${Y(0.2)}L${X(0.585)} ${Y(0.24)}Z"/>`;
    } else if (id === "caves") {
      front = `<path fill="${groundColour(r.temperature, 0.42)}" d="M${X(0.08)} ${Y(0.74)}C${X(0.05)} ${Y(0.58)} ${X(0.3)} ${Y(0.55)} ${X(0.45)} ${Y(0.57)}S${X(0.95)} ${Y(0.56)} ${X(0.93)} ${Y(0.7)}S${X(0.6)} ${Y(0.8)} ${X(0.4)} ${Y(0.79)}S${X(0.1)} ${Y(0.82)} ${X(0.08)} ${Y(0.74)}Z"/>` +
        [0.25, 0.4, 0.62, 0.78].map((f, k) => `<path fill="${base}" d="M${X(f - 0.035)} ${Y(0.565)}L${X(f)} ${Y(0.63 + noise(k) * 0.05)}L${X(f + 0.035)} ${Y(0.565)}Z"/>`).join("");
    } else if (id === "sea") {
      const level = 0.52 + (1 - r.water) * 0.24;
      front = `<path fill="${dark}" d="M${X(0)} ${y0}C${X(0.1)} ${Y(0.74)} ${X(0.25)} ${Y(0.8)} ${X(0.5)} ${Y(0.8)}S${X(0.9)} ${Y(0.74)} ${X(1)} ${y1}Z"/>`;
      const frozen = r.temperature < 0;
      const inset = (1 - r.water) * 0.28;
      if (r.water > 0.03)
        front += `<path fill="${frozen ? "#b9d3df" : "#2f7f86"}" d="M${X(inset)} ${Y(level)}C${X(0.1 + inset)} ${Y(0.74)} ${X(0.25)} ${Y(0.79)} ${X(0.5)} ${Y(0.79)}S${X(0.9 - inset)} ${Y(0.74)} ${X(1 - inset)} ${Y(level)}Z"/><path stroke="${frozen ? "#fff" : "#a6d5cf"}" stroke-width="4" d="M${X(inset)} ${Y(level)}H${X(1 - inset)}"/>`;
    } else if (id === "vents") {
      const cones = [[0.24, 0.38, 0.13], [0.55, 0.33, 0.16], [0.82, 0.4, 0.11]];
      ridge = cones.map(([c, top, s]) => `L${X(c - s)} ${Y(0.49)}L${X(c - 0.035)} ${Y(top)}H${X(c + 0.035)}L${X(c + s)} ${Y(0.49)}`).join("") + `L${X(1)} ${y1}`;
      behind = cones.map(([c, top]) => [0, 1, 2, 3].map((k) => `<ellipse cx="${X(c + 0.03 * k)}" cy="${Y(top - 0.035 - k * 0.075)}" rx="${cw * (0.05 + k * 0.03)}" ry="${h * (0.035 + k * 0.012)}" fill="#fff" opacity="${(0.62 - k * 0.12) * clamp(r.water * 1.4, 0, 1)}"/>`).join("")).join("");
      front = cones.map(([c, top, s]) => `<path fill="${dark}" d="M${X(c + 0.035)} ${Y(top)}L${X(c + s)} ${Y(0.49)}H${X(c + 0.01)}Z"/>`).join("");
    } else if (id === "plains") {
      ridge = Array.from({ length: 10 }, (_, k) => `L${X(k / 10)} ${Y(0.3 + noise(k + 3) * 0.17)}H${X((k + 1) / 10)}`).join("") + `L${X(1)} ${y1}`;
      front = Array.from({ length: 10 }, (_, k) => `<path fill="${k % 2 ? dark : lite}" opacity=".55" d="M${X(k / 10 + 0.062)} ${Y(0.3 + noise(k + 3) * 0.17)}H${X((k + 1) / 10)}V${Y(0.62)}H${X(k / 10 + 0.062)}Z"/>`).join("");
    } else {
      ridge = `L${X(0.14)} ${Y(0.4)}L${X(0.42)} ${Y(0.09)}L${X(0.5)} ${Y(0.125)}L${X(0.58)} ${Y(0.08)}L${X(0.9)} ${Y(0.41)}L${X(1)} ${y1}`;
      front = `<path fill="${dark}" d="M${X(0.58)} ${Y(0.08)}L${X(0.9)} ${Y(0.41)}L${X(1)} ${y1}L${X(0.6)} ${Y(0.5)}L${X(0.53)} ${Y(0.12)}Z"/>`;
    }
    if (r.temperature >= 120)
      front += `<path fill="none" stroke="#ff9a3c" stroke-width="${clamp((r.temperature - 90) / 9, 4, 11)}" stroke-linecap="round" stroke-linejoin="round" d="M${X(0.5)} ${Y(id === "lava" ? 0.13 : 0.5)}L${X(0.45)} ${Y(0.3 + (id === "lava" ? 0 : 0.24))}L${X(0.53)} ${Y(0.57)}L${X(0.4)} ${Y(0.7)}M${X(0.53)} ${Y(0.57)}L${X(0.72)} ${Y(0.71)}"/>`;
    if (r.temperature < 0)
      front += `<path stroke="#fff" stroke-width="7" opacity=".9" d="M${X(0)} ${y0}L${X(1)} ${y1}"/>`;
    out += `${behind}<path fill="${base}" d="M${X(0)} ${h}V${y0}${ridge}V${h}Z"/>${front}<path fill="${groundColour(r.temperature, 0.5)}" d="M${X(0)} ${Y(0.835)}H${(x + cw + 0.5).toFixed(1)}V${h}H${X(0)}Z"/>`;
  });
  $("ground").innerHTML = out;
}

function drawDots() {
  const { w, h } = scene;
  const cw = w / 6;
  let out = "";
  for (const role of ROLES) {
    const shape = SHAPE[role](SIZE[role]);
    let marks = "";
    ORDER.forEach((id, i) => {
      const n = sum(world.strains.filter((s) => s.regionId === id && roleOf(s.genome) === role), (s) => s.count);
      if (n < 10) return; // strays
      const count = Math.round(5 * Math.log10(n)) - 3;
      for (let k = 0; k < count; k++) {
        const s = i * 997 + ROLES.indexOf(role) * 131 + k * 7.3;
        const x = (i + 0.08 + 0.84 * noise(s)) * cw;
        const y = (0.565 + 0.235 * noise(s + 0.5)) * h;
        marks += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">${shape}</g>`;
      }
    });
    out += `<g fill="var(--${role})" stroke="#fff" stroke-width="1.4">${marks}</g>`;
  }
  $("dots").innerHTML = out;
}

function drawPlaces() {
  for (const b of $("places").children) {
    const r = region(b.dataset.id);
    const n = sum(world.strains.filter((s) => s.regionId === r.id), (s) => s.count);
    b.lastElementChild.textContent = `${Math.round(r.temperature)}°C, ${n ? short(n) + " alive" : "lifeless"}`;
    b.setAttribute("aria-pressed", r.id === place);
  }
}

// ---------- Population charts ----------

const HEIGHT = 110;
function view() {
  const span = Number($("span").value);
  const to = world.time;
  const from = span ? Math.max(samples[0].t, to - span) : samples[0].t;
  return { from, to: Math.max(to, from + 1), rows: samples.filter((s) => s.t >= from) };
}
function drawCharts() {
  const { from, to, rows } = view();
  const step = Math.max(1, Math.floor(rows.length / 260));
  const thin = rows.filter((_, i) => i % step === 0 || i === rows.length - 1);
  const now = samples.at(-1).n;
  const marks = [...new Set(world.events.filter((e) => (e.type === "introduced" || e.type === "environment") && e.time >= from && e.time > 0).map((e) => e.time))];
  ROLES.forEach((role, i) => {
    const card = $("charts").children[i];
    const svg = card.querySelector("svg.plot");
    const w = svg.clientWidth;
    const x = (t) => ((t - from) / (to - from)) * w;
    const top = Math.max(10, ...rows.map((r) => r.n[i]));
    const y = (n) => HEIGHT - 20 - (n / top) * (HEIGHT - 40);
    const line = thin.map((r) => `${x(r.t).toFixed(1)} ${y(r.n[i]).toFixed(1)}`).join("L");
    let hover = "";
    if (hoverT !== null) {
      const at = nearest(rows);
      hover = `<path stroke="var(--ink)" d="M${x(at.t)} 18V${HEIGHT - 20}"/><circle cx="${x(at.t)}" cy="${y(at.n[i])}" r="4.5" fill="var(--${role})" stroke="var(--bg)" stroke-width="2"/>`;
    }
    svg.innerHTML =
      marks.map((t) => `<path stroke="var(--soft)" stroke-dasharray="2 3" d="M${x(t)} 18V${HEIGHT - 20}"/>`).join("") +
      `<path fill="var(--${role})" opacity=".18" d="M${x(thin[0].t)} ${HEIGHT - 20}L${line}V${HEIGHT - 20}Z"/><path fill="none" stroke="var(--${role})" stroke-width="2" stroke-linejoin="round" d="M${line}"/>` +
      `<path stroke="var(--line)" d="M0 ${HEIGHT - 19.5}H${w}"/>${hover}` +
      `<g fill="var(--soft)" font-size="13"><text y="12">${short(top)} max</text><text y="${HEIGHT - 4}">${fmt(from)}</text><text x="${w}" y="${HEIGHT - 4}" text-anchor="end">${fmt(to)}</text></g>`;
    card.querySelector(".num").textContent = fmt(now[i]);
  });
  if ($("numbers").closest("details").open) drawNumbers(rows);
}
const nearest = (rows) => rows.reduce((a, b) => (Math.abs(b.t - hoverT) < Math.abs(a.t - hoverT) ? b : a));

function drawNumbers(rows) {
  const every = Math.max(1, Math.ceil(rows.length / 12));
  const picked = rows.filter((_, i) => (rows.length - 1 - i) % every === 0).reverse();
  $("numbers").innerHTML = `<thead><tr><th>Cycle</th>${ROLES.map((r) => `<th class="r">${PLURAL[r]}</th>`).join("")}</tr></thead><tbody>${picked.map((r) => `<tr><td>${fmt(r.t)}</td>${r.n.map((n) => `<td class="r">${fmt(n)}</td>`).join("")}</tr>`).join("")}</tbody>`;
}

function showTip(clientX, clientY) {
  const { rows } = view();
  const at = nearest(rows);
  const tip = $("tip");
  tip.innerHTML = `Cycle ${fmt(at.t)}${ROLES.map((r, i) => `<div><b>${fmt(at.n[i])}</b>${PLURAL[r]}</div>`).join("")}`;
  tip.style.display = "block";
  const box = tip.getBoundingClientRect();
  tip.style.left = `${clamp(clientX + 16, 8, innerWidth - box.width - 8)}px`;
  tip.style.top = `${clamp(clientY - box.height - 14, 8, innerHeight - box.height - 8)}px`;
  drawCharts();
}
function hideTip() {
  hoverT = null;
  $("tip").style.display = "none";
  drawCharts();
}

// ---------- Steering ----------

const slider = (prefix, [name, label, min, max, stepSize]) =>
  `<label for="${prefix}-${name}">${label}<output id="${prefix}-${name}-o"></output><input type="range" id="${prefix}-${name}" data-name="${name}" min="${min}" max="${max}" step="${stepSize}"></label>`;

/** Put the chosen habitat's real values into its sliders. Not called while time merely passes. */
function syncPlace() {
  const r = region();
  $("where").textContent = r.name;
  for (const [name, , , , , show] of ENV) {
    $(`env-${name}`).value = r[name];
    $(`env-${name}-o`).textContent = show(r[name]);
  }
  $("release").textContent = `Release in ${r.name}`;
  syncMaker();
}

const ACTIONS = [
  ["Erupt here", () => change([region()], (r) => ({ temperature: Math.min(220, r.temperature + 90), water: r.water * 0.2 }), `Eruption in ${region().name}`)],
  ["Freeze here", () => change([region()], (r) => ({ temperature: Math.max(-60, r.temperature - 60) }), `${region().name} freezes`)],
  ["Restore this habitat", () => {
    const o = life.richPlanet.regions.find((r) => r.id === place);
    change([region()], () => ({ temperature: o.temperature, water: o.water, radiation: o.radiation, light: o.light, chemical: o.chemical }), `${o.name} restored to its first state`);
  }],
  ["Cut energy planet-wide by 90%", () => change(world.planet.regions, (r) => ({ light: r.light * 0.1, chemical: r.chemical * 0.1 }), "Energy falls by 90% across the planet")],
];
function change(regions, patch, message) {
  act(message, () => regions.forEach((r) => changeRegion(world, r.id, patch(r), message)));
}

function genome() {
  const base = PRESETS[$("preset").value];
  const energySource = $("energy").value;
  const traits = { ...base.traits };
  for (const [name] of TRAITS) traits[name] = isDiet(name) && energySource !== "consumption" ? 0 : Number($(`gene-${name}`).value);
  return { ...base, energySource, traits };
}
function syncMaker() {
  const eats = $("energy").value === "consumption";
  for (const [name, , , , , show] of TRAITS) {
    const input = $(`gene-${name}`);
    $(`gene-${name}-o`).textContent = show(Number(input.value));
    if (isDiet(name)) input.closest("label").hidden = !eats;
  }
  const g = genome();
  const r = region();
  $("error").textContent = "";
  let text = `Habitat match in ${r.name}: ${pct(compatibility(g, r, world.planet, world.config.weights))}. `;
  if (eats) text += `It would be a ${roleOf(g)}.`.replace("a omni", "an omni");
  else {
    const e = $("energy").value === "photosynthesis" ? "light" : "chemical";
    text += r[e] ? `${fmt(r[e])} units of ${e === "light" ? "light" : "chemical"} energy to compete for.` : "There is none of its energy here, so it will starve.";
  }
  $("match").textContent = text;
}
function loadPreset() {
  const id = $("preset").value;
  const g = PRESETS[id];
  $("name").value = id;
  $("energy").value = g.energySource;
  for (const [name] of TRAITS) $(`gene-${name}`).value = g.traits[name];
  syncMaker();
}

function drawWeb() {
  const links = foodWeb(world, place).filter((l) => l.energy >= 1).slice(0, 9);
  const label = { light: "light", chemical: "chemical energy", detritus: "dead matter" };
  const top = Math.max(1, ...links.map((l) => l.energy));
  $("web").innerHTML = links.length
    ? `<p class="soft">Energy per cycle, largest flows first</p>` + links.map((l) => {
        const s = world.species[l.eater];
        return `<div class="meal"><span>${esc(s.name)} ${label[l.food] === "light" || l.food === "chemical" ? "uses" : "eats"} ${esc(label[l.food] ?? world.species[l.food].name)}</span><span>${fmt(l.energy)}</span><i style="width:${(l.energy / top) * 100}%;background:var(--${s.role})"></i></div>`;
      }).join("")
    : `<p>Nothing is feeding here.</p>`;
}

// ---------- Species ----------

let listed = null;
function drawSpecies() {
  const groups = Map.groupBy(world.strains, (s) => s.speciesId);
  const all = Object.values(world.species)
    .filter((s) => groups.has(s.id) || $("gone").checked)
    .sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || a.bornAt - b.bornAt);
  if (!world.species[chosen]) chosen = all.find((s) => s.role !== "producer")?.id ?? all[0]?.id ?? null;
  // Rebuild rows only when the list changes, so focus and clicks survive the constant updates.
  const signature = all.map((s) => s.id + s.role + s.status).join();
  if (signature !== listed) {
    listed = signature;
    const focus = document.activeElement?.dataset?.species;
    $("species").innerHTML = all.length
      ? all.map((s) => `<tr data-row="${s.id}"><td><button data-species="${s.id}">${esc(s.name)}<span>${key(s.role)}${s.role}${s.status === "extant" ? "" : `, ${s.status === "extinct" ? "extinct" : "evolved into others"}`}</span></button></td><td class="r"></td><td class="r"></td><td style="padding-left:16px"></td></tr>`).join("")
      : `<tr><td colspan="4">Nothing is alive. Release an organism, or wait: on a lifeless planet, life may emerge.</td></tr>`;
    if (focus) $("species").querySelector(`[data-species="${focus}"]`)?.focus();
  }
  for (const s of all) {
    const row = $("species").querySelector(`[data-row="${s.id}"]`);
    const group = groups.get(s.id) ?? [];
    const n = sum(group, (g) => g.count);
    const homes = ORDER.filter((id) => sum(group.filter((g) => g.regionId === id), (g) => g.count) > Math.max(9, n * 0.01));
    row.classList.toggle("on", s.id === chosen);
    row.cells[1].textContent = fmt(n);
    row.cells[2].textContent = short(Math.max(s.peakPopulation, n));
    row.cells[3].textContent = homes.map((id) => region(id).name).join(", ") || "–";
  }
  drawDetail(groups.get(chosen));
}

function drawDetail(group) {
  const s = world.species[chosen];
  if (!s) return void ($("detail").innerHTML = "");
  const now = group ? meanTraits(group) : s.history.at(-1)?.traits ?? s.reference.traits;
  const parent = s.parentId && world.species[s.parentId];
  const children = Object.values(world.species).filter((c) => c.parentId === s.id);
  const origin = parent ? `Split from ${esc(parent.name)} at cycle ${fmt(s.bornAt)}` : s.origin === "emerged" ? `Emerged at cycle ${fmt(s.bornAt)}` : `Released at cycle ${fmt(s.bornAt)}`;
  const fate = s.endedAt === null ? "" : s.status === "extinct" ? `, extinct at cycle ${fmt(s.endedAt)}` : `, gone by cycle ${fmt(s.endedAt)}`;
  const rows = TRAITS.filter(([name]) => !isDiet(name) || s.reference.energySource === "consumption").map(([name, label, , , , show]) => {
    const values = [...s.history.map((h) => h.traits[name]), now[name]];
    const [lo, hi] = [Math.min(...values), Math.max(...values)];
    // Tiny drifts should look tiny: never zoom in beyond a tenth of the trait's typical size.
    const range = Math.max(hi - lo, Math.abs(hi) * 0.2, 0.1);
    const mid = (hi + lo) / 2;
    const d = values.map((v, i) => `${((i / Math.max(1, values.length - 1)) * 100).toFixed(1)} ${(14 - ((v - mid) / range) * 22).toFixed(1)}`).join("L");
    return `<tr><td>${label}</td><td class="r">${show(s.reference.traits[name])}</td><td class="r"><b>${show(now[name])}</b></td><td style="width:28%;padding-left:14px"><svg viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true"><path fill="none" stroke="var(--${s.role})" stroke-width="2" vector-effect="non-scaling-stroke" d="M${d}"/></svg></td></tr>`;
  }).join("");
  $("detail").innerHTML = `<div class="head"><div><h2>How ${esc(s.name)} has evolved</h2><p class="soft">${origin}${fate}.${children.length ? ` Gave rise to ${children.map((c) => esc(c.name)).join(", ")}.` : ""}</p></div></div><table><thead><tr><th>Trait</th><th class="r">At first</th><th class="r">${group ? "Now" : "At the end"}</th><th style="padding-left:14px">Over time</th></tr></thead><tbody>${rows}</tbody></table>`;
}

let logged = null;
function drawLog() {
  const mark = `${world.events.length}|${world.events.at(-1)?.time}|${world.rngState && world.events[0]?.time}`;
  if (mark === logged) return;
  logged = mark;
  const seen = world.events.filter((e, i, all) => all[i - 1]?.message !== e.message).slice(-80).reverse();
  $("log").innerHTML = seen.map((e) => `<li${e.type === "introduced" || e.type === "environment" ? ' class="you"' : ""}><span>${fmt(e.time)}</span>${esc(e.message)}</li>`).join("") || "<li><span>0</span>A lifeless planet</li>";
}

// ---------- Drawing and time ----------

function draw() {
  $("time").textContent = `Cycle ${fmt(world.time)}. ${new Set(world.strains.map((s) => s.speciesId)).size} species alive, ${Object.keys(world.species).length} so far.`;
  drawDots();
  drawPlaces();
  drawCharts();
  drawWeb();
  drawSpecies();
  drawLog();
}
/** Full redraw after the world changed other than by time passing. */
function refresh() {
  $("undo").disabled = !undo.length;
  $("undo").title = undo.length ? `Rewind to just before: ${undo.at(-1).label}` : "";
  $("play").textContent = playing ? "Pause" : "Play";
  listed = logged = null;
  drawGround();
  syncPlace();
  draw();
}

let last = 0;
let owed = 0;
let drawn = 0;
function frame(now) {
  const seconds = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (playing) {
    const speed = Number($("speed").value);
    owed += seconds * speed;
    const stop = performance.now() + 14; // keep the page responsive
    while (owed >= 1 && performance.now() < stop) {
      run(1);
      owed--;
    }
    if (owed > 1) owed = 0; // cannot keep up: run slower instead of freezing
    if (now - drawn > 250) {
      drawn = now;
      draw();
    }
    if (now - saved > 8000) save();
  }
  requestAnimationFrame(frame);
}

// ---------- Wiring ----------

$("places").innerHTML = ORDER.map((id) => `<button type="button" data-id="${id}">${esc(life.richPlanet.regions.find((r) => r.id === id).name)}<span></span></button>`).join("");
$("charts").innerHTML = ROLES.map((r) => `<div><h3>${key(r)}${PLURAL[r]}</h3><div class="num"></div><svg class="plot" tabindex="0" role="img" aria-label="${PLURAL[r]} over time. Use the arrow keys to read values."></svg></div>`).join("");
$("env").innerHTML = ENV.map((e) => slider("env", e)).join("");
$("genes").innerHTML = TRAITS.map((t) => slider("gene", t)).join("");
$("acts").innerHTML = ACTIONS.map(([label], i) => `<button type="button" data-i="${i}">${label}</button>`).join("");
$("preset").innerHTML = Object.keys(PRESETS).map((n) => `<option>${n}</option>`).join("");

$("places").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  place = b.dataset.id;
  syncPlace();
  draw();
};
$("play").onclick = () => {
  playing = !playing;
  $("play").textContent = playing ? "Pause" : "Play";
  draw();
  save();
};
$("skip").onclick = () => {
  run(200, 2);
  draw();
};
$("undo").onclick = () => {
  unpack(undo.pop().before);
  refresh();
  save();
};
$("env").oninput = (e) => {
  const [name, , , , , show] = ENV.find((x) => x[0] === e.target.dataset.name);
  $(`env-${name}-o`).textContent = show(Number(e.target.value));
};
$("env").onchange = (e) => {
  const [name, label, , , , show] = ENV.find((x) => x[0] === e.target.dataset.name);
  const value = Number(e.target.value);
  const r = region();
  change([r], () => ({ [name]: value }), `${r.name}: ${label.toLowerCase()} changed from ${show(r[name])} to ${show(value)}`);
};
$("acts").onclick = (e) => ACTIONS[e.target.dataset.i]?.[1]();
$("preset").onchange = loadPreset;
$("maker").oninput = (e) => {
  if (e.target.id !== "preset") syncMaker();
};
$("maker").onsubmit = (e) => {
  e.preventDefault();
  try {
    const g = genome();
    validateGenome(g);
    const name = $("name").value.trim() || "Unnamed";
    act(`Release of ${name}`, () => {
      chosen = introduce(world, name, g, place, Number($("count").value)).id;
    });
  } catch (err) {
    $("error").textContent = explain(err.message);
  }
};
function explain(message) {
  if (message.includes("minimum")) return "Coldest comfort must be below hottest comfort.";
  if (message.includes("diet")) return "Give it something to eat: raise one of the three eating skills.";
  if (message.includes("count")) return "Release a whole number of organisms, at least 1.";
  return message;
}
$("restart").onsubmit = (e) => {
  e.preventDefault();
  act("Starting over", () => start($("scenario").value, Number($("seed").value)));
  scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  save();
};
$("species").onclick = (e) => {
  const b = e.target.closest("[data-species]");
  if (!b) return;
  chosen = b.dataset.species;
  drawSpecies();
};
$("gone").onchange = drawSpecies;
$("span").onchange = drawCharts;
$("numbers").closest("details").ontoggle = drawCharts;

const plot = (e) => e.target.closest?.("svg.plot");
$("charts").addEventListener("pointermove", (e) => {
  const svg = plot(e);
  if (!svg) return hoverT === null ? undefined : hideTip();
  const { from, to } = view();
  const box = svg.getBoundingClientRect();
  hoverT = from + clamp((e.clientX - box.left) / box.width, 0, 1) * (to - from);
  showTip(e.clientX, box.top + 20);
});
$("charts").addEventListener("pointerleave", hideTip);
$("charts").addEventListener("focusout", hideTip);
$("charts").addEventListener("keydown", (e) => {
  const svg = plot(e);
  const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!svg || !move) return;
  e.preventDefault();
  const { from, to } = view();
  hoverT = clamp((hoverT ?? to) + (move * (to - from)) / 40, from, to);
  const box = svg.getBoundingClientRect();
  showTip(box.left + ((hoverT - from) / (to - from)) * box.width, box.top + 20);
});
addEventListener("pagehide", save);
document.addEventListener("visibilitychange", () => document.hidden && save());

try {
  unpack(localStorage.getItem(STORE));
} catch {
  start("full", 42);
}
sample(true);
$("preset").value = "Ashmat";
loadPreset();
refresh();
$("land").scrollLeft = ((ORDER.indexOf(place) + 0.5) / 6) * scene.w - $("land").clientWidth / 2;
new ResizeObserver(() => {
  drawGround();
  drawDots();
  drawCharts();
}).observe($("scene"));
requestAnimationFrame((t) => {
  last = t;
  frame(t);
});
