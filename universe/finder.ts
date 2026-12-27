/** The search box: planets here, and universes of others by name, planet or maker. */
import { number } from "./hand.ts";
import { search, type Found } from "./online.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
export interface Entry {
  title: string;
  /** What sets it apart. */
  about: string;
  go: () => void;
}
const LIFE: Record<string, string> = { organic: "carbon life", silicon: "silicon life", machine: "machine life", none: "no life" };
export const aboutPlanet = (p: { distance: number; temperature: number; life: string }) => `${number(p.distance, 2)} AU from its star, ${number(p.temperature)} °C, ${LIFE[p.life]}`;

/** @param here what this system holds, matching everything when the box is empty */
export function setupFinder(here: () => Entry[]): void {
  const [box, list] = [$<HTMLInputElement>("search"), $("found")];
  let entries: Entry[] = [];
  let chosen = 0;
  let timer = 0;
  let asked = 0;

  const close = () => {
    list.hidden = true;
    box.setAttribute("aria-expanded", "false");
    box.removeAttribute("aria-activedescendant");
  };
  const pick = (e: Entry | undefined) => {
    if (!e) return;
    box.value = "";
    box.blur();
    close();
    e.go();
  };
  const mark = () => {
    [...list.querySelectorAll("[role=option]")].forEach((o, i) => {
      o.setAttribute("aria-selected", String(i === chosen));
      if (i === chosen) o.scrollIntoView({ block: "nearest" });
    });
    box.setAttribute("aria-activedescendant", entries.length ? `found${chosen}` : "");
  };
  const draw = (groups: [string, Entry[]][], note = "") => {
    entries = groups.flatMap(([, e]) => e);
    chosen = Math.min(chosen, Math.max(0, entries.length - 1));
    let i = 0;
    list.replaceChildren(...groups.flatMap(([title, group]) => (group.length ? [
      Object.assign(document.createElement("div"), { className: "soft group", textContent: title }),
      ...group.map((e) => {
        const o = Object.assign(document.createElement("div"), { id: `found${i++}` });
        o.setAttribute("role", "option");
        o.append(Object.assign(document.createElement("b"), { textContent: e.title }), Object.assign(document.createElement("span"), { textContent: e.about }));
        // Before the box loses focus, which would close the list.
        o.onpointerdown = (event) => event.preventDefault();
        o.onclick = () => pick(e);
        return o;
      }),
    ] : [])));
    if (note || !entries.length) list.append(Object.assign(document.createElement("div"), { className: "soft group", textContent: note || "Nothing by that name." }));
    list.hidden = false;
    box.setAttribute("aria-expanded", "true");
    mark();
  };
  const toEntry = (q: string) => (u: Found): Entry => {
    // Go straight to the planet that was searched for.
    const planet = q ? u.planets.find((p) => p.name.toLowerCase().includes(q)) : undefined;
    return {
      title: planet ? `${planet.name}, in ${u.name}` : u.name,
      about: `${planet ? aboutPlanet(planet) : u.planets.map((p) => p.name).join(", ")}. By ${u.owner}${u.here ? `, ${u.here} there now` : ""}`,
      go: () => location.assign(`?u=${u.id}${planet ? `&planet=${encodeURIComponent(planet.name)}` : ""}`),
    };
  };
  const update = () => {
    const q = box.value.trim().toLowerCase();
    const local = here().filter((e) => e.title.toLowerCase().includes(q));
    const mine = ++asked;
    draw([["In this star system", local]], "Searching other universes…");
    clearTimeout(timer);
    timer = window.setTimeout(async () => {
      let [others, note] = [[] as Entry[], ""];
      try {
        others = (await search(q)).map(toEntry(q));
        if (local.length && !others.length) note = q ? "No other universe matches." : "Nobody has saved a universe yet. Yours can be the first.";
      } catch (error) {
        note = `${(error as Error).message}.`;
      }
      if (mine === asked && !list.hidden) draw([["In this star system", local], ["Other universes", others]], note);
    }, q ? 220 : 0);
  };
  box.addEventListener("focus", () => {
    chosen = 0;
    update();
  });
  box.addEventListener("input", () => {
    chosen = 0;
    update();
  });
  box.addEventListener("blur", close);
  box.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      chosen = (chosen + (e.key === "ArrowDown" ? 1 : -1) + entries.length) % Math.max(1, entries.length);
      mark();
    } else if (e.key === "Enter") pick(entries[chosen]);
    else if (e.key === "Escape") box.blur();
  });
}
