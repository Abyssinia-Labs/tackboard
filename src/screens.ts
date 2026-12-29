/** The pages people see. Built once into dist/, or freshly at each start with --dev. */
import { existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DEV, PACKED } from "./config";

const ROOT = join(import.meta.dir, ".."), DIST = join(ROOT, "dist");
type Ui = { id: string; page: string; files: Map<string, { body: Uint8Array<ArrayBuffer>; type: string }> };
/** Two pins that meet: yours, and your agent's. They are larger here than on the app's icon, so they are still two in a tab. */
const LOGO = `%3Crect width='32' height='32' rx='7.300' fill='%23131514'/%3E%3Cpath d='M22.400 3.200a6.200 6.200 0 0 1 0 12.400h-4.700a1.500 1.500 0 0 1-1.500-1.500V9.400a6.200 6.200 0 0 1 6.200-6.200z' fill='%23ff6235'/%3E%3Cpath d='M9.600 28.800a6.200 6.200 0 0 1 0-12.400h4.700a1.500 1.500 0 0 1 1.500 1.500v4.700a6.200 6.200 0 0 1-6.200 6.200z' fill='%23f1f4f2'/%3E`;
export const ICON = `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E${LOGO}%3C/svg%3E`;
const TYPES: Record<string, string> = { js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", woff2: "font/woff2" };

async function bundle(id: string) {
  const b = await Bun.build({ entrypoints: [join(ROOT, "src/ui/main.tsx")], target: "browser", minify: !DEV, naming: { entry: "[name]-[hash].[ext]", asset: "[name]-[hash].[ext]" }, publicPath: "/ui/", define: { __BUILD_ID__: JSON.stringify(id), "process.env.NODE_ENV": '"production"' }, loader: { ".woff2": "file" } });
  return b.outputs;
}
/**
 * The commit and the time, so an open page can tell that a newer one is out. It is made beside dist/ and put in its place
 * when it is whole, so another service that starts meanwhile never reads half of it. `over` is false when any build will do.
 */
export async function build(over = true, dist = DIST): Promise<string> {
  const g = Bun.spawnSync(["git", "-C", ROOT, "rev-parse", "--short", "HEAD"], { stderr: "ignore" }), sha = g.success ? g.stdout.toString().trim() : "local";
  const id = `${sha}-${Date.now().toString(36)}`, out = await bundle(id), made = mkdtempSync(`${dist}.`);
  try {
    for (const o of out) await Bun.write(join(made, o.path.replace(/^.*\//, "")), o);
    await Bun.write(join(made, "build.txt"), id);
    for (let i = 0; ; i++) {
      if (!over && existsSync(join(dist, "build.txt"))) return readFileSync(join(dist, "build.txt"), "utf8").trim();
      // A full folder can't be renamed over, so the old one steps aside first.
      if (existsSync(dist)) { const old = mkdtempSync(`${dist}.`); try { renameSync(dist, old); } catch {} rmSync(old, { recursive: true, force: true }); }
      try { renameSync(made, dist); return id; } catch (e) { if (i > 20) throw e; } // Another build was first.
    }
  } finally { rmSync(made, { recursive: true, force: true }); }
}
/** One whole build, also when another one takes its place while it is read. */
export async function readBuild(dist = DIST): Promise<{ id: string; files: Map<string, ArrayBuffer> }> {
  for (let i = 0; ; i++) {
    try {
      const at = join(dist, "build.txt"), id = readFileSync(at, "utf8").trim(), files = new Map<string, ArrayBuffer>();
      for (const f of readdirSync(dist)) if (f !== "build.txt") files.set(f, await Bun.file(join(dist, f)).arrayBuffer());
      if (readFileSync(at, "utf8").trim() === id) return { id, files };
    } catch (e) { if (i > 20) throw e; }
    await Bun.sleep(25);
  }
}
export async function screens(): Promise<Ui> {
  const files: Ui["files"] = new Map(); let id = "dev";
  const add = (name: string, body: ArrayBuffer) => files.set(name, { body: new Uint8Array(body), type: TYPES[name.split(".").pop()!] ?? "application/octet-stream" });
  if (DEV) for (const o of await bundle(id)) add(o.path.replace(/^.*\//, ""), await o.arrayBuffer());
  else if (PACKED) { id = (await Bun.file(PACKED.files["build.txt"]!).text()).trim(); for (const f in PACKED.files) if (f !== "build.txt") add(f, await Bun.file(PACKED.files[f]!).arrayBuffer()); }
  else {
    if (!existsSync(join(DIST, "build.txt"))) await build(false);
    const b = await readBuild(); id = b.id; for (const [f, body] of b.files) add(f, body);
  }
  const names = [...files.keys()], js = names.find(f => f.startsWith("main") && f.endsWith(".js"))!, css = names.find(f => f.endsWith(".css"));
  const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"><title>Tackboard</title><link rel="icon" href="${ICON}">${css ? `<link rel="stylesheet" href="/ui/${css}">` : ""}</head><body><div id="app"></div><script type="module" src="/ui/${js}"></script></body></html>`;
  return { id, page, files };
}
if (import.meta.main) console.log(await build());
