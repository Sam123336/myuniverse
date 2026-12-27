import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";
import pg from "pg";
import { GET, POST } from "../api/universes.ts";

const url = "http://localhost/api/universes/";
interface Answer { status: number; error?: string; token?: string; id?: string; rows?: { name: string; at: unknown; colour: string }[] }
const post = async (body: unknown, token?: string): Promise<Answer> => {
  const r = await POST(new Request(url, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: token ? { authorization: `Bearer ${token}` } : {} }));
  const data = await r.json() as Answer | NonNullable<Answer["rows"]>;
  return { ...(Array.isArray(data) ? { rows: data } : data), status: r.status };
};
const get = async (ask: string) => (await GET(new Request(url + ask))).json();
const saved = (time: number) => ({ system: { time, bodies: [{ orbit: { axis: 1.2345 }, world: { planet: { name: "Testia%", regions: [{ temperature: 21.4 }] }, strains: [{ genome: { domain: "silicon" } }] } }] }, seas: [0.5] });
const pack = (x: unknown) => gzipSync(JSON.stringify(x)).toString("base64");

// Run with a database: DATABASE_URL=... npm test. Without one, only the refusal can be tested.
const database = process.env.DATABASE_URL;
test("without a database the page is told so", async () => {
  delete process.env.DATABASE_URL;
  assert.equal((await GET(new Request(url))).status, 503);
  if (database) process.env.DATABASE_URL = database;
});

const tag = randomUUID().slice(0, 6);
const [ann, ben] = [`ann ${tag}`, `ben ${tag}`];
const password = randomUUID();
const joined = async (name: string, colour: string) => (await post({ do: "join", name, password, colour })).token!;

test("pilots join and log in; wrong passwords are counted", { skip: !database }, async () => {
  const token = await joined(ann, "#FF8800");
  assert.deepEqual(await post({ do: "me" }, token), { status: 200, name: ann, colour: "#ff8800" });
  assert.equal((await post({ do: "join", name: ann.toUpperCase(), password, colour: "#ff8800" })).status, 409);
  for (const bad of [{ name: "x" }, { name: "<b>hi" }, { password: "short" }, { colour: "red" }]) assert.equal((await post({ do: "join", name: `new ${tag}`, password, colour: "#112233", ...bad })).status, 400);
  assert.equal((await post({ do: "login", name: ann, password })).status, 200);
  assert.equal((await post({ do: "login", name: `nobody ${tag}`, password })).status, 401);
  assert.equal((await post({ do: "me" })).status, 401);
  assert.equal((await post({ do: "me" }, "a".repeat(43))).status, 401);
  await post({ do: "logout" }, token);
  assert.equal((await post({ do: "me" }, token)).status, 401);
  for (let i = 0; i < 10; i++) assert.equal((await post({ do: "login", name: ann, password: "wrong wrong" })).status, 401);
  assert.equal((await post({ do: "login", name: ann, password })).status, 429);
});

test("universes are saved, found, visited, scored, and changed only by their maker", { skip: !database }, async () => {
  const [a, b] = [await joined(`${ann}a`, "#ff8800"), await joined(ben, "#0088ff")];
  const { id, status } = await post({ do: "save", name: `  First ${tag} `, state: pack(saved(1)) }, a);
  assert.equal(status, 201);
  const read = async () => JSON.parse(gunzipSync(Buffer.from(await (await GET(new Request(`${url}?id=${id}`))).arrayBuffer())).toString());
  assert.deepEqual(await read(), saved(1));
  const found = async (q: string) => ((await get(`?q=${encodeURIComponent(q)}`)) as { id: string }[]).filter((u) => u.id === id);
  const [listed] = await found(`first ${tag}`) as unknown as [{ owner: string; planets: unknown; here: number }];
  assert.deepEqual([listed.owner, listed.planets, listed.here], [`${ann}a`, [{ name: "Testia%", distance: 1.23, temperature: 21, life: "silicon" }], 0]);
  assert.equal((await found("testia%")).length, 1);
  assert.equal((await found("t_stia")).length, 0, "a search has no wildcards");
  assert.equal((await post({ do: "save", name: "Stolen", state: pack(saved(2)), id }, b)).status, 403);
  assert.equal((await post({ do: "save", name: "Stolen", state: pack(saved(2)), id })).status, 401);
  assert.deepEqual(await read(), saved(1));
  assert.equal((await post({ do: "save", name: "First", state: pack(saved(2)), id }, a)).status, 200);
  assert.deepEqual(await read(), saved(2));

  for (const [who, seconds] of [[a, 40], [b, 30], [b, 50]] as const) assert.equal((await post({ do: "score", universe: id, planet: "Testia%", seconds }, who)).status, 200);
  assert.deepEqual(await get(`?scores=${id}&planet=${encodeURIComponent("Testia%")}`), [{ name: ben, colour: "#0088ff", seconds: 30 }, { name: `${ann}a`, colour: "#ff8800", seconds: 40 }]);
  assert.equal((await post({ do: "score", universe: id, planet: "Elsewhere", seconds: 9 }, a)).status, 404);

  // Players see each other in the same room, and nothing but known fields gets through.
  const at = { ship: { body: 0, at: [1, 2, 3] }, turn: [0, 0, 0, 1], thrust: 0.5 };
  assert.deepEqual((await post({ do: "here", room: id, at }, a)).rows, []);
  const [seen] = (await post({ do: "here", room: id, at: { ...at, evil: "<script>" } }, b)).rows!;
  assert.deepEqual([seen!.name, seen!.at, seen!.colour], [`${ann}a`, at, "#ff8800"]);
  assert.deepEqual((await post({ do: "here", room: id, at }, a)).rows![0]!.at, at);
  assert.deepEqual((await post({ do: "here", room: "other", at }, a)).rows, []);
  for (const bad of [{}, { ...at, turn: [1] }, { ...at, ship: { body: 0, at: [1, 2, "3"] } }, { ...at, thrust: 1e9 }]) assert.equal((await post({ do: "here", room: id, at: bad }, a)).status, 400);
});

test("nonsense is refused", { skip: !database }, async () => {
  const c = await joined(`cy ${tag}`, "#ffffff");
  const save = { do: "save", name: "x" };
  for (const body of ["{", "null", { do: "fly" }, save, { ...save, name: "", state: pack(saved(1)) }, { ...save, state: "AAAA" }, { ...save, state: pack({}) }, { ...save, state: pack({ ...saved(1), seas: 3 }) }])
    assert.ok([400, 401].includes((await post(body, c)).status));
  // Small when packed, enormous when unpacked.
  assert.equal((await post({ ...save, state: gzipSync(Buffer.alloc(60_000_000)).toString("base64") }, c)).status, 400);
  assert.equal((await post({ ...save, state: "A".repeat(4_100_000) }, c)).status, 413);
  for (const id of ["1", "'; drop table universes", "00000000-0000-0000-0000-000000000000"]) assert.equal((await GET(new Request(`${url}?id=${encodeURIComponent(id)}`))).status, 404);
});

after(async () => {
  if (!database) return;
  const client = new pg.Client({ connectionString: database });
  await client.connect();
  await client.query("delete from pilots where name like $1", [`%${tag}%`]);
  await client.end();
});
