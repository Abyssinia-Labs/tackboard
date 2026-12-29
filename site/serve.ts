/** Shows the website while you work on it: `bun site/serve.ts`, on port 4520. It is built again for each visit. */
import { build } from "./build";
const at = process.argv.indexOf("--port"), port = Number(at < 0 ? process.env.PORT ?? 4520 : process.argv[at + 1]); let out = await build();
Bun.serve({ port, hostname: "127.0.0.1", async fetch(r) {
  const path = decodeURIComponent(new URL(r.url).pathname).slice(1) || "index.html"; if (path === "index.html") { try { out = await build(); } catch (e) { return new Response(String(e), { status: 500 }); } }
  const f = out.get(path); return f ? new Response(f.body, { headers: { "content-type": f.type, "cache-control": "no-store" } }) : new Response("Not found", { status: 404 });
} });
console.log(`The website is at http://localhost:${port}`);
