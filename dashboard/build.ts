/** node dashboard/build.ts : write both pages into dist/ as plain files that any static host can serve. */
import { cpSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, join } from "node:path";

const root = join(import.meta.dirname, "..");
const dist = join(root, "dist");
const write = (path: string, text: string) => {
  mkdirSync(dirname(join(dist, path)), { recursive: true });
  writeFileSync(join(dist, path), text);
};

rmSync(dist, { recursive: true, force: true });

// The 2D dashboard. Importing the server with --build translates the engine for it and does nothing else.
process.argv.push("--build");
await import("./serve.ts");
for (const file of ["index.html", "app.js", "engine"]) cpSync(join(root, "dashboard", file), join(dist, "dashboard", file), { recursive: true });
write("index.html", `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>myuniverse</title><meta http-equiv="refresh" content="0;url=universe/"><a href="universe/">Enter the universe</a></html>`);

// The 3D page. Hosts take .ts for video, so the files and everything that names them become .js.
for (const path of globSync(["src/*.ts", "universe/*.ts"], { cwd: root })) {
  if (path.endsWith(".test.ts")) continue;
  write(path.replace(/\.ts$/, ".js"), stripTypeScriptTypes(readFileSync(join(root, path), "utf8")).replace(/(["'][./][\w./-]*)\.ts(["'])/g, "$1.js$2"));
}
write("universe/index.html", readFileSync(join(root, "universe/index.html"), "utf8")
  .replace("./main.ts", "./main.js").replace("/node_modules/three/build/", "/three/").replace("/node_modules/three/examples/jsm/", "/three/addons/"));
const three = join(root, "node_modules/three");
for (const file of ["three.module.js", "three.core.js"]) cpSync(join(three, "build", file), join(dist, "three", file));
cpSync(join(three, "examples/jsm/geometries/RoundedBoxGeometry.js"), join(dist, "three/addons/geometries/RoundedBoxGeometry.js"));
for (const folder of ["postprocessing", "shaders", "utils"]) cpSync(join(three, "examples/jsm", folder), join(dist, "three/addons", folder), { recursive: true });
cpSync(join(three, "LICENSE"), join(dist, "three/LICENSE"));
