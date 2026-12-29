/**
 * Makes the files that the relay serves at go.tackboard.sh: the phone's page, and the two empty frames that boards are shown
 * and used in. They are the same for everybody and hold nothing of anybody's. The rules that a board has on the Mac come
 * with the frames here, as headers, so they are in force before the page puts anything in.
 */
import { mkdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { boardCsp, usableCsp } from "./frames";
import { ICON } from "./screens";

const ROOT = join(import.meta.dir, ".."), OUT = join(ROOT, "out", "go");
const HEAD = '<!doctype html><html lang="en"><head><meta charset="utf-8">', FOREVER = "public, max-age=31536000, immutable";
/** Puts in the script it is handed, once, and is gone itself by then. */
const waits = () => { const me = document.currentScript!, f = (e: MessageEvent) => { if (e.source !== parent || typeof e.data?.run !== "string") return; removeEventListener("message", f); const s = document.createElement("script"); s.dataset.from = String(e.data.from); s.textContent = e.data.run; document.body.append(s); }; addEventListener("message", f); me.remove(); };

export async function go(out = OUT): Promise<string> {
  const g = Bun.spawnSync(["git", "-C", ROOT, "rev-parse", "--short", "HEAD"], { stderr: "ignore" }), id = `${g.success ? g.stdout.toString().trim() : "local"}-${Date.now().toString(36)}`, made = `${out}.${process.pid}`;
  const b = await Bun.build({ entrypoints: [join(ROOT, "src/ui/phone.tsx")], target: "browser", minify: true, naming: { entry: "[name]-[hash].[ext]", asset: "[name]-[hash].[ext]" }, publicPath: "/ui/", define: { __BUILD_ID__: JSON.stringify(id), "process.env.NODE_ENV": '"production"' }, loader: { ".woff2": "file" } });
  const names = b.outputs.map(o => o.path.replace(/^.*\//, "")), js = names.find(n => n.startsWith("phone") && n.endsWith(".js"))!, css = names.find(n => n.endsWith(".css"))!;
  rmSync(made, { recursive: true, force: true }); mkdirSync(made, { recursive: true }); const put = (name: string, body: string | Blob) => Bun.write(join(made, name), body);
  await Promise.all(b.outputs.map((o, i) => put(`ui/${names[i]}`, o)));
  await put("index.html", `${HEAD}<meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"><meta name="robots" content="noindex"><title>Tackboard</title><link rel="icon" href="${ICON}"><link rel="stylesheet" href="/ui/${css}"></head><body><div id="app"></div><script type="module" src="/ui/${js}"></script></body></html>`);
  await put("board/index.html", `${HEAD}</head><body></body></html>`); await put("use/index.html", `${HEAD}<style>html,body{margin:0}</style></head><body><script>(${waits})()</script></body></html>`);
  await put("api/version", JSON.stringify({ build: id }));
  // A path has only the rules named for it: two policies for one page would both count.
  await put("_headers", [
    ["/*", "X-Content-Type-Options: nosniff", "Referrer-Policy: no-referrer", "Strict-Transport-Security: max-age=31536000", "X-DNS-Prefetch-Control: off", "Permissions-Policy: camera=(), microphone=(), geolocation=()"],
    ["/", "Cache-Control: no-store", "Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; connect-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"],
    ["/board/", "Cache-Control: no-cache", `Content-Security-Policy: ${boardCsp("blob:")}`], ["/use/", "Cache-Control: no-cache", `Content-Security-Policy: ${usableCsp}`],
    ["/api/version", "Cache-Control: no-store", "Content-Type: application/json"], ["/ui/*", `Cache-Control: ${FOREVER}`],
  ].map(([path, ...rules]) => `${path}\n${rules.map(r => `  ${r}\n`).join("")}`).join(""));
  // The relay may be serving the old ones right now, so its folder stays and only what is in it changes.
  mkdirSync(out, { recursive: true }); for (const f of ["ui", "board", "use", "api", "_headers", "index.html"]) { rmSync(join(out, f), { recursive: true, force: true }); renameSync(join(made, f), join(out, f)); } rmSync(made, { recursive: true, force: true }); return id;
}
if (import.meta.main) console.log(await go());
