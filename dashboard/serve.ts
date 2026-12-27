/**
 * node dashboard/serve.ts : translate the engine to plain JavaScript and serve the dashboard locally, and the
 * 3D star system at /universe/.
 * node dashboard/serve.ts --build : only translate, into dashboard/engine/.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { stripTypeScriptTypes } from "node:module";
import { basename, join } from "node:path";
import { globSync } from "node:fs";

const here = import.meta.dirname;
const engine = join(here, "engine");
mkdirSync(engine, { recursive: true });
for (const file of [...globSync(join(here, "../src/*.ts")), join(here, "../examples/volcanic.ts")]) {
  const code = stripTypeScriptTypes(readFileSync(file, "utf8")).replace(/(from\s+")[^"]*?([\w-]+)\.ts"/g, '$1./$2.js"');
  writeFileSync(join(engine, basename(file, ".ts") + ".js"), code);
}

if (!process.argv.includes("--build")) {
  const files = new Map([["/", join(here, "index.html")], ["/app.js", join(here, "app.js")]]);
  for (const f of globSync(join(engine, "*.js"))) files.set(`/engine/${basename(f)}`, f);
  const port = Number(process.env.PORT ?? 4173);
  createServer((req, res) => {
    const { pathname } = new URL(req.url ?? "/", "http://localhost");
    if (pathname === "/universe") return void res.writeHead(301, { location: "/universe/" }).end();
    // The 3D page needs no build: its TypeScript loses its types on the way out.
    const source = /^\/((universe|src|node_modules\/three\/(build|examples\/jsm))\/[\w./-]*)$/.exec(pathname)?.[1];
    if (source && !source.includes("..")) {
      const path = join(here, "..", source.endsWith("/") ? `${source}index.html` : source);
      if (!existsSync(path) || !statSync(path).isFile()) return void res.writeHead(404).end("Not found");
      const text = readFileSync(path, "utf8");
      res.writeHead(200, { "content-type": `${path.endsWith(".html") ? "text/html" : "text/javascript"}; charset=utf-8`, "cache-control": "no-store" });
      return void res.end(path.endsWith(".ts") ? stripTypeScriptTypes(text) : text);
    }
    const file = files.get(pathname);
    if (!file) return void res.writeHead(404).end("Not found");
    const type = file.endsWith(".js") ? "text/javascript" : "text/html";
    res.writeHead(200, { "content-type": `${type}; charset=utf-8`, "cache-control": "no-store" }).end(readFileSync(file));
  }).listen(port, process.env.HOST ?? "127.0.0.1", () => console.log(`Dashboard: http://localhost:${port}\n3D universe: http://localhost:${port}/universe/`));
}
