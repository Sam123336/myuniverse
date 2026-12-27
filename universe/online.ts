/** Logging in, saving and finding universes, and telling others where you are. Without a database the page does without. */
import type { Place } from "./coordinates.ts";

const API = "/api/universes/";
const ME = "universe-pilot";
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export interface Pilot {
  name: string;
  colour: string;
}
export interface Found {
  id: string;
  name: string;
  owner: string;
  planets: { name: string; distance: number; temperature: number; life: string }[];
  /** Pilots there right now. */
  here: number;
}
/** What others see of a pilot. */
export interface Whereabouts {
  ship: Place;
  turn: number[];
  thrust: number;
  /** state: 0 on the ground, 1 in the air, 2 flying, 3 swimming. */
  foot?: Place & { face: number[]; speed: number; state: number };
}
export interface Sighting extends Pilot {
  at: Whereabouts;
  /** ms since it was true. */
  age: number;
}

let me: (Pilot & { token: string }) | null = (() => {
  try {
    return JSON.parse(localStorage.getItem(ME) ?? "null");
  } catch {
    return null;
  }
})();
export const pilot = (): Pilot | null => me;

async function call(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(API + path, init).catch(() => {
    throw new Error("No connection. Check your network and try again");
  });
  if (response.ok) return response;
  if (response.status === 401 && me && init) setPilot(null);
  const body = await response.json().catch(() => null) as { error?: string } | null;
  throw new Error(body?.error ?? "Playing online is not available here");
}
const send = async <T>(body: object): Promise<T> =>
  (await call("", { method: "POST", headers: { "content-type": "application/json", ...(me && { authorization: `Bearer ${me.token}` }) }, body: JSON.stringify(body) })).json();

const listeners: (() => void)[] = [];
export const onPilot = (f: () => void) => void listeners.push(f);
function setPilot(next: typeof me): void {
  me = next;
  try {
    if (me) localStorage.setItem(ME, JSON.stringify(me));
    else localStorage.removeItem(ME);
  } catch {
    // Private windows: logged in until the page closes.
  }
  for (const f of listeners) f();
}

export const search = async (q: string): Promise<Found[]> => (await call(`?q=${encodeURIComponent(q)}`)).json();
export const bestTimes = async (universe: string, planet: string): Promise<(Pilot & { seconds: number })[]> =>
  (await call(`?scores=${universe}&planet=${encodeURIComponent(planet)}`)).json();
export const postTime = (universe: string, planet: string, seconds: number) => send({ do: "score", universe, planet, seconds });
export const meet = (room: string, at: Whereabouts) => send<Sighting[]>({ do: "here", room, at });

export async function fetchUniverse(id: string): Promise<{ state: string; owner: string; name: string }> {
  const { body, headers } = await call(`?id=${encodeURIComponent(id)}`);
  const text = (key: string) => decodeURIComponent(headers.get(key) ?? "");
  return { state: await new Response(body!.pipeThrough(new DecompressionStream("gzip"))).text(), owner: text("x-owner"), name: text("x-name") };
}
async function pack(state: string): Promise<string> {
  const bytes = new Uint8Array(await new Response(new Blob([state]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/** The dialog to join or log in, and the button that opens it. */
export function setupPilot(): void {
  const dialog = $<HTMLDialogElement>("login");
  const [name, password, colour] = ["pilotname", "password", "colour"].map((id) => $<HTMLInputElement>(id)) as [HTMLInputElement, HTMLInputElement, HTMLInputElement];
  const show = () => {
    $("me").textContent = me ? me.name : "Log in to play with friends";
    $("me").style.setProperty("--mine", me?.colour ?? "transparent");
    $("me").classList.toggle("known", !!me);
    $("loginforms").hidden = !!me;
    $("account").hidden = !me;
    $("logintitle").textContent = me ? me.name : "Your pilot";
    colour.value = me?.colour ?? "#e0762f";
  };
  onPilot(show);
  show();
  $("me").onclick = () => {
    $("loginnote").textContent = "";
    dialog.showModal();
  };
  $("closelogin").onclick = () => dialog.close();
  const attempt = async (work: () => Promise<void>) => {
    $("loginnote").textContent = "One moment…";
    try {
      await work();
      $("loginnote").textContent = "";
      password.value = "";
      dialog.close();
    } catch (error) {
      $("loginnote").textContent = `${(error as Error).message}.`;
    }
  };
  const enter = (what: "join" | "login") => attempt(async () => setPilot(await send({ do: what, name: name.value, password: password.value, colour: colour.value })));
  $<HTMLFormElement>("loginform").onsubmit = (e) => {
    e.preventDefault();
    void enter((e.submitter as HTMLButtonElement | null)?.value === "join" ? "join" : "login");
  };
  $("paint").onclick = () => attempt(async () => setPilot({ ...me!, ...(await send<Pilot>({ do: "paint", colour: colour.value })) }));
  $("logout").onclick = () => attempt(async () => {
    await send({ do: "logout" }).catch(() => {});
    setPilot(null);
  });
  // The colour may have been changed on another device, or the login may have ended.
  if (me) send<Pilot>({ do: "me" }).then((now) => me && (now.colour !== me.colour) && setPilot({ ...me, ...now }), () => {});
}

/**
 * Saving under a name.
 * @param own id of the universe on screen, if it is yours  @param state the newest state, once there is one
 * @param saved called with the id under which a new universe now lives
 */
export function setupSaving(state: () => string | null, saved: (id: string) => void): { claim: (id: string, name: string) => void } {
  let id: string | null = null;
  let sent: string | null = null;
  let sending = false;
  const say = (text: string) => ($("onlinenote").textContent = text);
  const name = $<HTMLInputElement>("universename");
  async function save(): Promise<void> {
    const now = state();
    if (sending || now === null) return;
    sending = true;
    try {
      const made = await send<{ id: string }>({ do: "save", name: name.value, state: await pack(now), ...(id && { id }) });
      if (made.id !== id) saved((id = made.id));
      sent = now;
      say(`Saved at ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}. Others can find it by name. Send friends the address of this page to meet here.`);
    } catch (error) {
      say(`${(error as Error).message}.`);
    } finally {
      sending = false;
    }
  }
  $("saveonline").onclick = () => {
    if (!me) return void $("me").click();
    say("Saving…");
    void save();
  };
  // Once online, stay up to date.
  setInterval(() => {
    if (id && me && state() !== sent) void save();
  }, 60_000);
  return { claim: (own, title) => {
    [id, name.value] = [own, title];
  } };
}
