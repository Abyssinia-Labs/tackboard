/** Builds the website into out/site: `bun run site:build`. It is one page with its files, so any host for plain files can serve it. */
import { readdirSync, rmSync } from "node:fs"; import { join } from "node:path"; import * as loaf from "./loaf"; import { type Files, html } from "./page";

const HERE = import.meta.dir, ROOT = join(HERE, ".."), FONTS = join(ROOT, "node_modules/@fontsource-variable");
const TYPES: Record<string, string> = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", webp: "image/webp", png: "image/png", jpg: "image/jpeg", woff2: "font/woff2" };
export type Out = Map<string, { body: Uint8Array<ArrayBuffer> | string; type: string }>;

/** The app's colours, its basics and its pin, straight from its own styles, so the site can't drift away from it. */
async function fromApp() {
  const css = await Bun.file(join(ROOT, "src/ui/styles.css")).text(), pick = (re: RegExp) => { const found = css.match(re); if (!found) throw new Error(`The app's styles no longer have what the website takes from them: ${re}`); return found.join("\n"); };
  return [pick(/^:root \{.*$/m), pick(/^@media \(prefers-color-scheme: dark\) \{\n  :root \{.*\n\}$/m), pick(/^(\*|html|body|button|button, input, textarea|a|h1, h2, p|:focus-visible|\.icon|\.pin|\.pin\.quiet) \{.*$/gm)].join("\n");
}
async function script(file: string) {
  const r = await Bun.build({ entrypoints: [join(HERE, file)], target: "browser", minify: true, format: file === "head.ts" ? "iife" : "esm" }); if (!r.success) throw new AggregateError(r.logs, `${file} doesn't build.`); return (await r.outputs[0]!.text()).trim();
}
/** Every file has its contents in its name, so a browser can keep it for good. */
export async function build(): Promise<Out> {
  const out: Out = new Map(), put = (name: string, ext: string, body: Uint8Array<ArrayBuffer> | string) => { const path = `a/${name}-${Bun.hash(body).toString(36).slice(0, 8)}.${ext}`; out.set(path, { body, type: TYPES[ext]! }); return path; };
  const file = async (from: string, name: string, ext: string) => put(name, ext, new Uint8Array(await Bun.file(from).arrayBuffer()));
  const [host, bakery, base, own, moves, js, head] = await Promise.all([file(join(FONTS, "host-grotesk/files/host-grotesk-latin-wght-normal.woff2"), "host-grotesk", "woff2"), file(join(FONTS, "bricolage-grotesque/files/bricolage-grotesque-latin-opsz-normal.woff2"), "bricolage-grotesque", "woff2"), fromApp(), Bun.file(join(HERE, "site.css")).text(), Bun.file(join(HERE, "scene.css")).text(), script("demo.ts"), script("head.ts")]);
  const pics = new Map<string, string>(); for (const f of readdirSync(join(HERE, "pics")).filter(f => f.endsWith(".webp")).sort()) pics.set(f.slice(0, -5), await file(join(HERE, "pics", f), f.slice(0, -5), "webp"));
  // The fonts are free to use as long as their licences come along.
  out.set("fonts.txt", { body: (await Promise.all(["host-grotesk", "bricolage-grotesque"].map(f => Bun.file(join(FONTS, f, "LICENSE")).text()))).join("\n\n"), type: "text/plain; charset=utf-8" });
  // Cloudflare reads this file and doesn't serve it. A browser that has been here once goes straight to https from then on.
  out.set("_headers", { body: "/a/*\n  Cache-Control: public, max-age=31536000, immutable\n/*\n  Strict-Transport-Security: max-age=31536000\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n", type: "text/plain; charset=utf-8" });
  const css = `/* The fonts' licences: fonts.txt */@font-face{font-family:"Host Grotesk";font-weight:300 800;font-display:swap;src:url(${host}) format("woff2")}@font-face{font-family:"Bricolage Grotesque";font-weight:200 800;font-display:swap;src:url(${bakery}) format("woff2")}\n${base}\n${own}\n${moves}\n${loaf.css({ dark: true }, ".dusk", ".dusk ")}\n${loaf.css({}, ".loaf", ".loaf ")}\n@container (max-width: 640px){${loaf.css({ phone: true }, ".loaf", ".loaf ")}}`;
  const files: Files = { css, js: put("page", "js", js), font: host, card: await file(join(HERE, "card.jpg"), "card", "jpg"), touch: await file(join(HERE, "touch.png"), "touch", "png"), pic: n => { const p = pics.get(n); if (!p) throw new Error(`There is no picture ${n}. Take them with bun run site:pics.`); return p; } };
  out.set("index.html", { body: html(files, head), type: TYPES.html! }); return out;
}
if (import.meta.main) {
  const to = join(ROOT, "out/site"), out = await build(); rmSync(to, { recursive: true, force: true }); let size = 0;
  for (const [path, f] of out) size += await Bun.write(join(to, path), f.body);
  console.log(`${out.size} files, ${Math.round(size / 1024)} KB, in ${to}`);
}
