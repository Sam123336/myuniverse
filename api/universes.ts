/**
 * Pilots, saved universes, who is flying where, and best times, in PostgreSQL. One Vercel function;
 * dashboard/serve.ts runs the same code locally.
 *
 *   GET  /api/universes/?q=...    saved universes whose name, planets or maker match, newest first
 *   GET  /api/universes/?id=...   one of them, gzipped JSON
 *   GET  /api/universes/?scores=<universe>&planet=<name>    best times there
 *   POST /api/universes/  { do: "join" | "login", name, password, colour? }   -> { token, name, colour }
 *   and, with "authorization: Bearer <token>":
 *     { do: "me" }  { do: "paint", colour }  { do: "logout" }
 *     { do: "save", name, state, id? }        a new universe, or over your own
 *     { do: "here", room, at }                where I am; answers where the others in that room are
 *     { do: "score", universe, planet, seconds }
 */
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { promisify } from "node:util";
import pg from "pg";

/** Vercel accepts bodies up to 4.5 MB. */
const LARGEST = 4_000_000;
const UNPACKED = 40_000_000;

const SCHEMA = `
  create table if not exists pilots (
    id uuid primary key, name text not null, colour text not null, password bytea not null,
    failures int not null default 0, locked_until timestamptz, created_at timestamptz not null default now());
  create unique index if not exists pilots_name on pilots (lower(name));
  create table if not exists sessions (
    token bytea primary key, pilot uuid not null references pilots on delete cascade, created_at timestamptz not null default now());
  create table if not exists universes (
    id uuid primary key, owner uuid not null references pilots on delete cascade, name text not null, planets jsonb not null, state bytea not null,
    created_at timestamptz not null default now(), updated_at timestamptz not null default now());
  create table if not exists players (
    pilot uuid primary key references pilots on delete cascade, room text not null, at jsonb not null, seen timestamptz not null default now());
  create index if not exists players_room on players (room, seen);
  create table if not exists scores (
    universe uuid not null references universes on delete cascade, planet text not null, pilot uuid not null references pilots on delete cascade,
    seconds real not null, primary key (universe, planet, pilot));`;

let pool: pg.Pool | undefined;
let ready: Promise<unknown> | undefined;
async function query(text: string, values: unknown[] = []): Promise<pg.QueryResult> {
  pool ??= new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3, connectionTimeoutMillis: 8000 });
  // An idle connection that breaks must not take the server down with it.
  if (!pool.listenerCount("error")) pool.on("error", (e) => console.error("Database connection lost:", e.message));
  // Two servers starting at once would trip over each other's "create table", so they take turns.
  ready ??= pool.query(`begin; select pg_advisory_xact_lock(7205); ${SCHEMA} commit;`);
  try {
    await ready;
  } catch (error) {
    ready = undefined;
    throw error;
  }
  return pool.query(text, values);
}

/** Something the person asking can do something about. */
class Refusal extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const hash = (token: string) => createHash("sha256").update(token).digest();
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const isId = (x: unknown): x is string => typeof x === "string" && UUID.test(x);

async function answer(work: () => Promise<Response>): Promise<Response> {
  if (!process.env.DATABASE_URL) return json({ error: "Playing online is not set up here" }, 503);
  try {
    return await work();
  } catch (error) {
    if (error instanceof Refusal) return json({ error: error.message }, error.status);
    console.error(error);
    return json({ error: "The database could not be reached. Try again in a moment" }, 500);
  }
}

export const GET = (request: Request) => answer(async () => {
  const ask = new URL(request.url).searchParams;
  if (ask.has("scores")) {
    if (!isId(ask.get("scores"))) throw new Refusal(404, "No such universe");
    const { rows } = await query(
      "select p.name, p.colour, s.seconds from scores s join pilots p on p.id = s.pilot where s.universe = $1 and s.planet = $2 order by s.seconds limit 5",
      [ask.get("scores"), ask.get("planet") ?? ""]);
    return json(rows);
  }
  if (ask.has("id")) {
    if (!isId(ask.get("id"))) throw new Refusal(404, "No such universe");
    const { rows } = await query("select u.state, u.name, p.name as owner from universes u join pilots p on p.id = u.owner where u.id = $1", [ask.get("id")]);
    if (!rows[0]) throw new Refusal(404, "No such universe");
    return new Response(new Uint8Array(rows[0].state), { headers: {
      "content-type": "application/gzip", "cache-control": "no-store", "x-owner": encodeURIComponent(rows[0].owner), "x-name": encodeURIComponent(rows[0].name),
    } });
  }
  // ponytail: scans every universe; add a trigram index when there are many thousands.
  const like = `%${(ask.get("q") ?? "").slice(0, 40).replace(/[\\%_]/g, "\\$&")}%`;
  const { rows } = await query(
    `select u.id, u.name, p.name as owner, u.planets, u.updated_at as updated,
       (select count(*)::int from players x where x.room = u.id::text and x.seen > now() - interval '15 seconds') as here
     from universes u join pilots p on p.id = u.owner
     where u.name ilike $1 or p.name ilike $1 or exists (select 1 from jsonb_array_elements(u.planets) x where x->>'name' ilike $1)
     order by here desc, u.updated_at desc limit 20`, [like]);
  return json(rows);
});

// ---------- What is sent in ----------

type Body = Record<string, unknown>;
const finite = (x: unknown, most: number): number => {
  if (typeof x !== "number" || !(Math.abs(x) <= most)) throw new Refusal(400, "That position makes no sense");
  return x;
};
const numbers = (x: unknown, count: number, most: number): number[] => {
  if (!Array.isArray(x) || x.length !== count) throw new Refusal(400, "That position makes no sense");
  return x.map((n) => finite(n, most));
};
/** Only known fields, with sensible values, reach other players. */
function whereabouts(x: unknown) {
  const at = (x ?? {}) as Body;
  const place = (p: unknown) => ({ body: finite((p as Body | null)?.body, 20), at: numbers((p as Body | null)?.at, 3, 1e13) });
  return {
    ship: place(at.ship), turn: numbers(at.turn, 4, 1.01), thrust: finite(at.thrust, 2),
    ...(at.foot != null && { foot: { ...place(at.foot), face: numbers((at.foot as Body).face, 3, 1.01), speed: finite((at.foot as Body).speed, 100), state: finite((at.foot as Body).state, 3) } }),
  };
}

/** Name, distance and life of each planet, if this really is a saved star system. */
function planetsIn(state: Buffer) {
  try {
    const { system, seas } = JSON.parse(gunzipSync(state, { maxOutputLength: UNPACKED }).toString());
    if (!Array.isArray(seas) || typeof system.time !== "number" || !(system.bodies.length >= 1 && system.bodies.length <= 8)) return undefined;
    return system.bodies.map(({ orbit, world }: { orbit: { axis: number }; world: { planet: { name: string; regions: { temperature: number }[] }; strains: { genome: { domain?: string } }[]; leaps?: unknown[] } }) => {
      const { name, regions } = world.planet;
      const planet = {
        name, distance: Number(orbit.axis.toPrecision(3)), temperature: Math.round(regions[0]!.temperature),
        life: world.strains[0] ? world.strains[0].genome.domain ?? "organic" : "none",
      };
      if (typeof name !== "string" || name.length > 40 || !Number.isFinite(planet.distance) || !Number.isFinite(planet.temperature) || !["organic", "silicon", "machine", "none"].includes(planet.life)) throw new Error();
      return planet;
    });
  } catch {
    return undefined;
  }
}

// ---------- Pilots ----------

const stretch = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;
/** Checked when a name is unknown, so that the answer takes as long as for a wrong password. */
const NOBODY = randomBytes(48);
const matches = async (password: string, stored: Buffer) => timingSafeEqual(await stretch(password, stored.subarray(0, 16), 32), stored.subarray(16));

function colourIn(x: unknown): string {
  if (typeof x !== "string" || !/^#[0-9a-f]{6}$/i.test(x)) throw new Refusal(400, "Choose a colour for your ship");
  return x.toLowerCase();
}
async function enter(id: string, name: string, colour: string, status: number): Promise<Response> {
  const token = randomBytes(32).toString("base64url");
  await query("insert into sessions (token, pilot) values ($1, $2)", [hash(token), id]);
  return json({ token, name, colour }, status);
}
async function join(body: Body): Promise<Response> {
  const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
  if (!/^[\p{L}\p{N} _.-]{2,20}$/u.test(name)) throw new Refusal(400, "A pilot name has 2 to 20 letters or digits");
  const { password } = body;
  if (typeof password !== "string" || password.length < 8 || password.length > 200) throw new Refusal(400, "The password needs at least 8 characters");
  const colour = colourIn(body.colour);
  const [id, salt] = [randomUUID(), randomBytes(16)];
  const { rowCount } = await query("insert into pilots (id, name, colour, password) values ($1, $2, $3, $4) on conflict do nothing",
    [id, name, colour, Buffer.concat([salt, await stretch(password, salt, 32)])]);
  if (!rowCount) throw new Refusal(409, "That name is taken");
  return enter(id, name, colour, 201);
}
async function login(body: Body): Promise<Response> {
  if (typeof body.name !== "string" || typeof body.password !== "string" || body.password.length > 200) throw new Refusal(400, "Give your name and password");
  const { rows: [pilot] } = await query("select id, name, colour, password, locked_until > now() as locked from pilots where lower(name) = lower($1)", [body.name.trim()]);
  if (pilot?.locked) throw new Refusal(429, "Too many wrong passwords. Try again in 15 minutes");
  if (!(await matches(body.password, pilot?.password ?? NOBODY)) || !pilot) {
    if (pilot) await query(
      `update pilots set failures = case when failures >= 9 then 0 else failures + 1 end,
         locked_until = case when failures >= 9 then now() + interval '15 minutes' else locked_until end where id = $1`, [pilot.id]);
    throw new Refusal(401, "That name and password do not belong together");
  }
  await query("update pilots set failures = 0, locked_until = null where id = $1", [pilot.id]);
  await query("delete from sessions where pilot = $1 and created_at < now() - interval '90 days'", [pilot.id]);
  return enter(pilot.id, pilot.name, pilot.colour, 200);
}

export const POST = (request: Request) => answer(async () => {
  const tooLarge = () => new Refusal(413, "This universe is too large to save online");
  if (Number(request.headers.get("content-length") ?? 0) > LARGEST) throw tooLarge();
  const text = await request.text();
  if (text.length > LARGEST) throw tooLarge();
  let body: Body;
  try {
    body = JSON.parse(text) ?? {};
  } catch {
    throw new Refusal(400, "That request is damaged");
  }
  if (body.do === "join") return join(body);
  if (body.do === "login") return login(body);

  const token = /^Bearer ([\w-]{20,100})$/.exec(request.headers.get("authorization") ?? "")?.[1];
  const { rows: [me] } = token
    ? await query("select p.id, p.name, p.colour from sessions s join pilots p on p.id = s.pilot where s.token = $1 and s.created_at > now() - interval '90 days'", [hash(token)])
    : { rows: [] };
  if (!me) throw new Refusal(401, "Log in first");

  if (body.do === "me") return json({ name: me.name, colour: me.colour });
  if (body.do === "logout") {
    await query("delete from sessions where token = $1", [hash(token!)]);
    await query("delete from players where pilot = $1", [me.id]);
    return json({});
  }
  if (body.do === "paint") {
    const colour = colourIn(body.colour);
    await query("update pilots set colour = $2 where id = $1", [me.id, colour]);
    return json({ name: me.name, colour });
  }
  if (body.do === "here") {
    if (typeof body.room !== "string" || !/^[\w-]{1,40}$/.test(body.room)) throw new Refusal(400, "No such place");
    await query(`insert into players (pilot, room, at) values ($1, $2, $3)
      on conflict (pilot) do update set room = excluded.room, at = excluded.at, seen = now()`, [me.id, body.room, JSON.stringify(whereabouts(body.at))]);
    const { rows } = await query(
      `select p.name, p.colour, x.at, (extract(epoch from now() - x.seen) * 1000)::int as age from players x join pilots p on p.id = x.pilot
       where x.room = $1 and x.pilot <> $2 and x.seen > now() - interval '15 seconds' order by x.seen desc limit 24`, [body.room, me.id]);
    return json(rows);
  }
  if (body.do === "score") {
    const { seconds } = body;
    if (!isId(body.universe) || typeof body.planet !== "string" || body.planet.length > 40 || typeof seconds !== "number" || !(seconds >= 3 && seconds < 36000)) throw new Refusal(400, "That is not a score");
    // Times are measured by the player's own computer: good among friends, no proof for strangers.
    const { rowCount } = await query(
      `insert into scores (universe, planet, pilot, seconds) select u.id, $2, $3, $4 from universes u where u.id = $1 and exists (select 1 from jsonb_array_elements(u.planets) x where x->>'name' = $2)
       on conflict (universe, planet, pilot) do update set seconds = least(scores.seconds, excluded.seconds)`, [body.universe, body.planet, me.id, seconds]);
    if (!rowCount) throw new Refusal(404, "No such planet");
    return json({});
  }
  if (body.do !== "save") throw new Refusal(400, "Unknown request");
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 40) : "";
  if (!name) throw new Refusal(400, "Give your universe a name");
  const state = Buffer.from(typeof body.state === "string" ? body.state : "", "base64");
  const planets = planetsIn(state);
  if (!planets) throw new Refusal(400, "That is not a saved universe");
  if (body.id !== undefined) {
    const { rowCount } = isId(body.id)
      ? await query("update universes set name = $3, planets = $4, state = $5, updated_at = now() where id = $1 and owner = $2", [body.id, me.id, name, JSON.stringify(planets), state])
      : { rowCount: 0 };
    if (!rowCount) throw new Refusal(403, "This universe is not yours to change");
    return json({ id: body.id });
  }
  const id = randomUUID();
  await query("insert into universes (id, owner, name, planets, state) values ($1, $2, $3, $4, $5)", [id, me.id, name, JSON.stringify(planets), state]);
  return json({ id }, 201);
});
