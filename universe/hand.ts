/** The player's hand: panels to watch and guide life, reshape a planet, and build a star system. */
import { AGE_NAMES, GROUND_KINDS, GROUNDS, NATURES, OLDEST, type BuildingKind, type GroundKind, type Nature, boilingPoint, checkDesign, CHALLENGES, LIQUID_KINDS, LIQUIDS, stateOf, type Liquid, SHOWCASE, starOf, type Challenge, type Domain, type PlanetDesign, type Role, type SystemDesign, type Urge, type Work } from "../src/index.ts";
import type { Order, PlanetView, SystemView } from "./simulation.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  Object.assign(e, props);
  e.append(...children);
  return e;
};
export const number = (x: number, digits = 0) => x.toLocaleString("en", { maximumFractionDigits: digits });
const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1);
export const BUILDS: Record<BuildingKind, string> = { road: "a road", house: "a house", tower: "a tower", hall: "a hall", vehicle: "a vehicle", lamp: "a lamp", monument: "a monument", city: "a city" };
const GAMES = { run: "Beacon run", rings: "Ring flight", survey: "Meet the locals" };
const KIND: Record<Domain, string> = { organic: "carbon", silicon: "silicon", machine: "machine" };
const ROLE: Record<Role, string> = { producer: "lives on light or minerals", grazer: "eats producers", predator: "hunts", decomposer: "eats the dead", omnivore: "eats anything" };

export class Hand {
  private view: SystemView | null = null;
  private planet = -1;
  private species = "";
  private readonly order: (o: Order) => void;
  /** Nobody is a god in somebody else's universe. */
  mortal = false;
  /** The region the player walks in on the chosen planet, if they do. */
  standing: () => string | null = () => null;

  constructor(order: (o: Order) => void) {
    this.order = order;
    for (const b of document.querySelectorAll<HTMLButtonElement>("[data-urge]"))
      b.onclick = () => this.act({ type: "guide", planet: this.planet, species: this.species, urge: b.dataset.urge as Urge });
    for (const b of document.querySelectorAll<HTMLButtonElement>("[data-work]"))
      b.onclick = () => this.act({ type: "shape", planet: this.planet, region: this.region, work: b.dataset.work as Work });
    for (const b of document.querySelectorAll<HTMLButtonElement>("[data-power]"))
      b.onclick = () => this.god({ type: "power", planet: this.planet, species: this.species, power: b.dataset.power as "awaken" });
    for (const b of document.querySelectorAll<HTMLButtonElement>("[data-nature]"))
      b.onclick = () => this.god({ type: "temper", planet: this.planet, species: this.species, nature: b.dataset.nature as Nature });
    $("stock").onclick = () => {
      // Where you stand, or else where most is alive.
      const best = this.view?.planets[this.planet]?.regions.slice(0, 3).reduce((a, b) => (b.alive > a.alive ? b : a));
      if (best) this.god({ type: "stock", planet: this.planet, region: this.standing() ?? best.id });
    };
    $("chosen").onchange = () => {
      this.species = $<HTMLSelectElement>("chosen").value;
      this.show(this.view!, this.planet);
    };
    const ground = $<HTMLSelectElement>("ground");
    ground.replaceChildren(...GROUND_KINDS.map((k) => make("option", { value: k, textContent: capital(GROUNDS[k].name) })));
    ground.onchange = () => this.crust();
    $("transmute").onclick = () => this.god({ type: "transmute", planet: this.planet, ground: ground.value as GroundKind });
    const liquid = $<HTMLSelectElement>("liquid");
    liquid.replaceChildren(...LIQUID_KINDS.map((k) => make("option", { value: k, textContent: LIQUIDS[k].name })));
    liquid.onchange = () => this.recipe();
    $("react").onclick = () => this.act({ type: "react", planet: this.planet, liquid: liquid.value as Liquid });
    $("release").onclick = () => this.act({
      type: "release", planet: this.planet, region: this.region,
      domain: $<HTMLSelectElement>("domain").value as Domain, role: $<HTMLSelectElement>("role").value as Role,
    });
    $("send").onclick = () => {
      const [from, s] = [this.view?.planets[this.planet], this.chosen()];
      const to = Number($<HTMLSelectElement>("target").value);
      const there = this.view?.planets[to];
      if (!from || !s || !there) return;
      const region = Object.entries(s.where).sort((a, b) => b[1] - a[1])[0]![0];
      // Land where it is most like home.
      const home = from.regions.find((r) => r.id === region)!.temperature;
      const best = there.regions.reduce((a, b) => (Math.abs(b.temperature - home) < Math.abs(a.temperature - home) ? b : a));
      this.act({ type: "send", from: this.planet, region, species: s.id, to, toRegion: best.id });
    };
  }

  private get region() {
    return $<HTMLSelectElement>("region").value;
  }
  /** What the chosen reaction does, and what would become of the sea here. */
  private recipe(): void {
    const p = this.view?.planets[this.planet];
    if (!p) return;
    const k = $<HTMLSelectElement>("liquid").value as Liquid;
    const states = [...new Set(p.regions.slice(0, 3).map((r) => stateOf(k, r.temperature, p.pressure)))];
    const same = p.liquid === k && p.look.sea >= 0.05;
    const lacking = p.lacking[k];
    $("recipe").textContent = `${LIQUIDS[k].reaction.equation}. Liquid from ${Math.round(LIQUIDS[k].freezes)} to ${Math.round(boilingPoint(k, p.pressure))} °C under this air; here it would be ${states.join(" to ")}.${same ? " The sea is already made of it." : lacking ? " The air holds too little of the gas it needs." : k !== "water" && p.liquid === "water" ? " Carbon life loses its water." : ""}`;
    $<HTMLButtonElement>("react").disabled = same || !!lacking;
  }
  private chosen() {
    return this.view?.planets[this.planet]?.species.find((s) => s.id === this.species);
  }
  /** Orders only the owner may give. */
  god(o: Order): void {
    if (this.mortal) return this.say("Only the owner of this universe can do that");
    this.act(o);
  }
  private crust(): void {
    const k = $<HTMLSelectElement>("ground").value as GroundKind;
    const same = this.view?.planets[this.planet]?.ground === k;
    $("crust").textContent = `${GROUNDS[k].formula}. ${GROUNDS[k].reaction}. ${same ? "The ground is already made of it." : GROUNDS[k].note}`;
    $<HTMLButtonElement>("transmute").disabled = same;
  }
  /** What the chosen species is, and what can still be done to it. */
  private soul(p: PlanetView): void {
    const s = this.chosen();
    $("chosen").replaceChildren(...p.species.map((x) => make("option", { value: x.id, textContent: `${x.name}, ${number(x.count)}` })));
    $<HTMLSelectElement>("chosen").value = this.species;
    const mind = !!s?.gifts.includes("mind");
    $("soul").textContent = !s ? "Nothing lives here yet." : `${mind ? `Conscious. Age: ${AGE_NAMES[s.domain][s.age]!.toLowerCase()}.` : s.role === "producer" ? "Rooted, without a mind." : "No mind of its own."}${s.nature ? ` ${capital(s.nature)}: ${NATURES[s.nature].toLowerCase()}.` : ""}${mind && s.age < OLDEST ? ` Next: ${AGE_NAMES[s.domain][s.age + 1]!.toLowerCase()}.` : ""}`;
    for (const b of document.querySelectorAll<HTMLButtonElement>("[data-power],[data-nature]")) {
      const { power, nature } = b.dataset;
      b.disabled = !s || (power === "awaken" && (mind || s.role === "producer")) || (power === "teach" && (!mind || s.age >= OLDEST)) || (!!nature && s.role === "producer");
      if (nature) b.setAttribute("aria-pressed", String(s?.nature === nature));
    }
    $("mortal").hidden = !this.mortal;
    $("powers").hidden = this.mortal;
    this.crust();
  }
  private act(o: Order): void {
    this.say("Working…");
    this.order(o);
  }
  say(message: string): void {
    $("handnote").textContent = message;
  }

  /** @param planet index of the chosen planet, or -1 for the star */
  show(view: SystemView, planet: number): void {
    const moved = planet !== this.planet;
    [this.view, this.planet] = [view, planet];
    const p = view.planets[planet];
    $("lifebox").hidden = $("shapebox").hidden = $("godbox").hidden = !p;
    if (!p) return;
    if (moved) this.say("");
    $("lifetitle").textContent = `Life on ${p.name}`;
    $("shapetitle").textContent = `Reshape ${p.name}`;
    if (!this.chosen()) this.species = p.species[0]?.id ?? "";
    this.list(p);

    const region = $<HTMLSelectElement>("region");
    const before = region.value;
    region.replaceChildren(...p.regions.map((r) => make("option", { value: r.id, textContent: `${r.name}, ${number(r.temperature)} °C` })));
    if (p.regions.some((r) => r.id === before)) region.value = before;
    const target = $<HTMLSelectElement>("target");
    const aim = target.value;
    target.replaceChildren(...view.planets.flatMap((q, i) => (i === planet ? [] : [make("option", { value: String(i), textContent: q.name })])));
    if ([...target.options].some((o) => o.value === aim)) target.value = aim;
    $("sendrow").hidden = view.planets.length < 2;
    const coming = view.voyages.filter((v) => v.to === planet);
    $("coming").textContent = coming.length ? `On the way here: ${coming.map((v) => `life from ${view.planets[v.from]!.name}, in ${number(Math.max(0, v.arrives - view.time) * 11.57)} days`).join("; ")}` : "";
    this.future(p);
    this.recipe();
    this.soul(p);
    $("events").replaceChildren(...p.events.slice(0, 6).map((e) => make("li", { textContent: e.message })));
  }

  /** What chance may bring, with its odds, and what the chosen species is inclined to do. */
  private future(p: PlanetView): void {
    $("reached").textContent = p.reached.length ? `So far: ${p.reached.map((r) => `${r.name.toLowerCase()} (${r.by})`).join(", ")}.` : "";
    $("prospects").replaceChildren(...p.prospects.map(({ id, name, chance, why }) => {
      const b = make("button", { type: "button", textContent: "Favour", title: "Make this twice as likely" });
      b.setAttribute("aria-label", `Favour ${name}`);
      b.onclick = () => this.act({ type: "favour", planet: this.planet, leap: id });
      const bar = make("i");
      bar.style.width = `${chance * 100}%`;
      return make("div", { className: "prospect" }, make("b", { textContent: name }), make("span", { textContent: `${number(chance * 100)}%` }), b, make("div", { className: "bar" }, bar), make("small", { textContent: why }));
    }));
    if (!p.prospects.length) $("prospects").textContent = p.species.length ? "No great step is in reach right now." : "Nothing can evolve here before something lives here.";
    const s = this.chosen();
    $("leanings").replaceChildren(...(s ? [make("div", { className: "soft", textContent: s.gifts.includes("mind") ? `${s.name} have a mind and decide for themselves. They are thinking of:` : `${s.name} are inclined to:` }),
      ...s.leanings.map((l) => make("div", { textContent: `${number(l.chance * 100)}% ${l.urge}: ${l.why}` }))] : []));
  }

  private list(p: PlanetView): void {
    const focused = (document.activeElement as HTMLElement | null)?.dataset.species;
    $("species").replaceChildren(...p.species.slice(0, 8).map((s) => {
      const surface = ["equator", "middle", "poles"].reduce((n, id) => n + (s.where[id] ?? 0), 0);
      const b = make("button", { type: "button" }, make("b", { textContent: s.name }), make("span", {
        textContent: `${number(s.count)} ${KIND[s.domain]}, ${ROLE[s.role]}${surface ? "" : ", underground"}`,
      }));
      b.dataset.species = s.id;
      b.setAttribute("aria-pressed", String(s.id === this.species));
      b.onclick = () => {
        this.species = s.id;
        this.list(p);
        this.future(p);
        this.soul(p);
      };
      return b;
    }));
    if (focused) $("species").querySelector<HTMLElement>(`[data-species="${CSS.escape(focused)}"]`)?.focus();
    if (!p.species.length) $("species").textContent = "Nothing lives here. Release something under Reshape.";
    $("guide").hidden = !p.species.length;
    const eats = this.chosen()?.role !== "producer";
    for (const urge of ["hunt", "graze", "scavenge"]) document.querySelector<HTMLButtonElement>(`[data-urge=${urge}]`)!.hidden = !eats;
  }
}

// ---------- Building a star system ----------

const KINDS: Record<string, Omit<PlanetDesign, "name">> = {
  "Living carbon world": { life: "organic", sunlight: 1, gravity: 0.9, pressure: 0.8, water: 0.55, heat: 1 },
  "Ocean world": { life: "organic", sunlight: 0.9, gravity: 0.7, pressure: 1.2, water: 0.95, heat: 2 },
  "Hot silicon world": { life: "silicon", sunlight: 6, gravity: 0.9, pressure: 3, water: 0.4, heat: 3, liquid: "sulphur" },
  "Cold machine world": { life: "machine", sunlight: 0.45, gravity: 0.6, pressure: 0.15, water: 0.4, heat: 1, liquid: "ammonia" },
  "Carbon planet": { life: "organic", sunlight: 0.9, gravity: 0.9, pressure: 0.9, water: 0.4, heat: 1, ground: "graphite" },
  "Diamond world": { life: "silicon", sunlight: 5, gravity: 1.1, pressure: 2, water: 0.25, heat: 3, liquid: "sulphur", ground: "diamond" },
  "Phosphorus world": { life: "organic", sunlight: 0.8, gravity: 0.8, pressure: 0.8, water: 0.4, heat: 1.5, ground: "phosphorus" },
  "Iron world": { life: "machine", sunlight: 0.5, gravity: 1.3, pressure: 0.2, water: 0.15, heat: 1, liquid: "ammonia", ground: "iron" },
  "Glass desert": { life: "silicon", sunlight: 5, gravity: 0.8, pressure: 1.5, water: 0.1, heat: 3, liquid: "sulphur", ground: "silica" },
  "Salt world": { life: "organic", sunlight: 1.3, gravity: 0.8, pressure: 0.9, water: 0.3, heat: 1, ground: "salt" },
  "Methane sea world": { life: "machine", sunlight: 0.03, gravity: 0.4, pressure: 1.5, water: 0.5, heat: 0.5, liquid: "methane" },
  "Acid sea world": { life: "silicon", sunlight: 4, gravity: 0.9, pressure: 3, water: 0.5, heat: 2, liquid: "acid" },
  "Lava ocean world": { life: "none", sunlight: 30, gravity: 1, pressure: 20, water: 0.5, heat: 30, liquid: "rock" },
  "Empty rock": { life: "none", sunlight: 0.2, gravity: 0.4, pressure: 0.02, water: 0.1, heat: 0.5 },
};
/** Label, key, range, and whether the slider moves in ratios. */
const SLIDERS: [string, "sunlight" | "gravity" | "pressure" | "water" | "heat", number, number, boolean][] = [
  ["Sunlight, Earth = 1", "sunlight", 0.02, 30, true], ["Gravity, Earth = 1", "gravity", 0.2, 3, true], ["Air pressure, Earth = 1", "pressure", 0.01, 20, true],
  ["Sea, share of the globe", "water", 0, 1, false], ["Heat from below", "heat", 0.3, 30, true],
];

export function setupBuilder(current: SystemDesign | undefined): void {
  const dialog = $<HTMLDialogElement>("builder");
  const draft: SystemDesign = structuredClone(current ?? SHOWCASE);
  const star = $<HTMLInputElement>("starmass");
  const orbit = (sunlight: number) => Math.sqrt(starOf(draft.star).luminosity / sunlight);
  const draw = () => {
    star.value = String(draft.star);
    $("starsize").textContent = `${draft.star.toFixed(2)} suns`;
    $("planets").replaceChildren(...draft.planets.map((p, i) => {
      const title = make("input", { type: "text", value: p.name, maxLength: 20, ariaLabel: "Name of the planet" });
      title.oninput = () => (p.name = title.value);
      const life = make("select", { ariaLabel: "Life" }, ...(["organic", "silicon", "machine", "none"] as const).map((k) =>
        make("option", { value: k, textContent: k === "none" ? "No life at first" : `${KIND[k][0]!.toUpperCase()}${KIND[k].slice(1)} life` })));
      life.value = p.life;
      life.onchange = () => (p.life = life.value as PlanetDesign["life"]);
      const remove = make("button", { type: "button", textContent: "Remove" });
      remove.onclick = () => {
        draft.planets.splice(i, 1);
        draw();
      };
      const liquid = make("select", { ariaLabel: "Liquid of the sea" }, ...LIQUID_KINDS.map((k) => make("option", { value: k, textContent: `Sea of ${LIQUIDS[k].name}, ${LIQUIDS[k].freezes} to ${LIQUIDS[k].boils} °C` })));
      liquid.value = p.liquid ?? "water";
      liquid.onchange = () => (p.liquid = liquid.value as Liquid);
      const ground = make("select", { ariaLabel: "What the ground is made of" }, ...GROUND_KINDS.map((k) => make("option", { value: k, textContent: `Ground of ${GROUNDS[k].name}, ${GROUNDS[k].formula}` })));
      ground.value = p.ground ?? "rock";
      ground.onchange = () => (p.ground = ground.value as GroundKind);
      const paint = make("input", { type: "color", value: p.colour ?? "#8a7a6a", ariaLabel: "Colour of the ground" });
      paint.oninput = () => {
        p.colour = paint.value;
        own.checked = true;
      };
      const own = make("input", { type: "checkbox", checked: p.colour !== undefined });
      own.onchange = () => {
        if (own.checked) p.colour = paint.value;
        else delete p.colour;
      };
      const game = make("select", { ariaLabel: "Challenge" }, make("option", { value: "", textContent: "Challenge that suits it" }), ...CHALLENGES.map((c) => make("option", { value: c, textContent: `Challenge: ${GAMES[c].toLowerCase()}` })));
      game.value = p.challenge ?? "";
      game.onchange = () => {
        if (game.value) p.challenge = game.value as Challenge;
        else delete p.challenge;
      };
      return make("fieldset", {}, make("div", { className: "row" }, title, life, ground, liquid, game, make("label", { className: "check" }, own, "Own colour"), paint, remove), ...SLIDERS.map(([label, key, lo, hi, ratio]) => {
        const input = make("input", { type: "range", min: "0", max: "1", step: "0.005" });
        input.value = String(ratio ? Math.log(p[key] / lo) / Math.log(hi / lo) : p[key]);
        const out = make("output");
        const tell = () => (out.textContent = `${Number(p[key].toPrecision(2))}${key === "sunlight" ? `, ${orbit(p[key]).toFixed(2)} AU out` : ""}`);
        input.oninput = () => {
          const t = Number(input.value);
          p[key] = Math.min(hi, Math.max(lo, Number((ratio ? lo * (hi / lo) ** t : t).toPrecision(3))));
          tell();
        };
        tell();
        return make("label", {}, make("span", { className: "row between" }, label, out), input);
      }));
    }));
    $<HTMLButtonElement>("addplanet").disabled = draft.planets.length >= 6;
  };
  $<HTMLSelectElement>("kind").replaceChildren(...Object.keys(KINDS).map((k) => make("option", { textContent: k })));
  star.oninput = () => {
    draft.star = Number(star.value);
    draw();
  };
  $("addplanet").onclick = () => {
    let n = draft.planets.length + 1;
    while (draft.planets.some((p) => p.name === `World ${n}`)) n++;
    const p = { name: `World ${n}`, ...KINDS[$<HTMLSelectElement>("kind").value]! };
    // Take the nearest free orbit further out.
    while (p.sunlight > 0.03 && draft.planets.some((q) => Math.abs(Math.log(q.sunlight / p.sunlight)) < 0.3)) p.sunlight = Number((p.sunlight * 0.9).toPrecision(3));
    draft.planets.push(p);
    draw();
    $("planets").lastElementChild?.scrollIntoView({ block: "nearest" });
  };
  $("build").onclick = () => {
    try {
      const design = checkDesign({ ...draft, seed: Math.floor(Math.random() * 1e6) });
      location.search = `?design=${encodeURIComponent(JSON.stringify(design))}`;
    } catch (error) {
      $("buildnote").textContent = (error as Error).message;
    }
  };
  $("create").onclick = () => {
    draw();
    dialog.showModal();
  };
  $("closebuilder").onclick = () => dialog.close();
}
