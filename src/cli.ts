#!/usr/bin/env bun
import { mkdirSync, openSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { claudeHooks, putHook } from "./agents";
import { ADDRESS, APP, HOME, LOCAL, ORIGIN, PACKED, PAGE, PORT, UserError } from "./config";
import { lock, serve } from "./server";
import { TOOLS } from "./tools";

const HELP = `${APP}: a design canvas on this Mac for any coding agent

  ${APP} start            Start it in the background
  ${APP} stop | status    Stop it, or see how it is
  ${APP} serve            Run it here, in this terminal
  ${APP} setup            Show how to connect Claude Code, Codex and others
  ${APP} export <project/design[/v3]> <folder>   Save boards as HTML files

What agents do, by hand:
${TOOLS.map(t => `  ${APP} ${t.name.slice(7).padEnd(9)} ${t.title}`).join("\n")}

  Give arguments as --name value, or all of them as one JSON object.
  --html @file.html reads a file, and --html - reads what you pipe in.`;

async function health(): Promise<any> { try { const r = await fetch(`${ORIGIN}/health`, { signal: AbortSignal.timeout(1500) }); const h = await r.json() as any; return h?.app === APP ? h : { other: true }; } catch (e) { return e instanceof SyntaxError ? { other: true } : null; } }

async function start(): Promise<any> {
  const h = await health();
  if (h?.other) throw new UserError(`Another program is using port ${PORT}. Set TACKBOARD_PORT to a free one.`);
  if (h) return h;
  if (ORIGIN !== LOCAL) throw new UserError(`Tackboard isn't running at ${ORIGIN}. Start it the way it was started before${ORIGIN.includes(".localhost") ? `: portmates start ${new URL(ORIGIN).hostname.split(".")[0]}` : ""}.`);
  mkdirSync(HOME, { recursive: true, mode: 0o700 });
  const log = openSync(join(HOME, "service.log"), "a", 0o600);
  const p = Bun.spawn([process.execPath, ...(PACKED ? [] : [import.meta.path]), "serve"], { stdin: "ignore", stdout: log, stderr: log, cwd: HOME, env: process.env, detached: true });
  p.unref();
  for (let i = 0; i < 100; i++) { await Bun.sleep(50); const h = await health(); if (h && !h.other) return h; if (p.exitCode !== null) break; }
  throw new UserError(`It didn't start. The reason is at the end of ${join(HOME, "service.log")}.`);
}

async function post(path: string, body: object): Promise<any> {
  if (!(await health())) await start();
  const r = await fetch(`${ORIGIN}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), j = await r.json() as any;
  if (!r.ok) throw new UserError(j.error ?? `It answered ${r.status}.`); return j;
}

async function flags(argv: string[], schema: any): Promise<Record<string, unknown>> {
  if (argv.length === 1 && argv[0]!.startsWith("{")) return JSON.parse(argv[0]!);
  const out: Record<string, unknown> = {}, first = (schema.required ?? []).find((k: string) => k !== "dir");
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!; let k: string, v: string;
    if (a.startsWith("--")) { k = a.slice(2).replace(/-/g, "_"); const x = argv[++i]; if (x === undefined) throw new UserError(`${a} needs a value.`); v = x; }
    else if (first && out[first] === undefined) { k = first; v = a; }
    else throw new UserError(`I don't know what "${a}" is for.`);
    if (v === "-") v = await Bun.stdin.text(); else if (v.startsWith("@")) { const f = Bun.file(v.slice(1)); if (!(await f.exists())) throw new UserError(`There is no file ${v.slice(1)}.`); v = await f.text(); }
    const t = schema.properties?.[k]?.type;
    out[k] = t === "integer" || t === "number" ? Number(v) : t === "array" && !/^\s*\[/.test(v) ? v.split(",").map(x => x.trim()).filter(Boolean) : t === "array" || t === "object" ? JSON.parse(v) : v;
  }
  if (schema.properties?.dir) out.dir = resolve(String(out.dir ?? "."));
  return out;
}

export async function main([cmd, ...rest]: string[]) {
  switch (cmd) {
    case undefined: case "help": case "--help": case "-h": console.log(HELP); return;
    case "serve": {
      // macOS starts it again when it fails. That another one runs already is no failure then: that one is as good.
      if (rest.includes("--or-leave")) { const h = await health(); if (h && !h.other) { console.log("Another one runs already."); return; } }
      mkdirSync(HOME, { recursive: true, mode: 0o700 }); try { lock(HOME); } catch (e) { if (!rest.includes("--or-leave")) throw e; console.log((e as Error).message); return; }
      putHook(); await serve(); writeFileSync(ADDRESS, ORIGIN, { mode: 0o600 }); console.log(`Tackboard is running at ${PAGE}`); return;
    }
    case "start": { const h = await start(); console.log(`Tackboard is running at ${PAGE} (process ${h.pid}).`); return; }
    case "stop": { const h = await health(); if (!h || h.other) { console.log("It isn't running."); return; } await post("/api/stop", {}); for (let i = 0; i < 60 && (await health()); i++) await Bun.sleep(50); console.log("Stopped."); return; }
    case "status": { const h = await health(); console.log(!h ? "It isn't running." : h.other ? `Another program is using port ${PORT}.` : `Running at ${PAGE}, process ${h.pid}, ${h.memory} MB, ${h.writes} changes saved since it started.`); return; }
    case "setup":
      if (rest[0] === "--claude-hooks") { console.log(JSON.stringify(claudeHooks(), null, 2)); return; }
      console.log(`Nothing is changed by this command. To connect an agent, run its line yourself.\n\nClaude Code\n  claude mcp add --scope user --transport http ${APP} ${ORIGIN}/mcp\n  So your comments can wake a waiting session, add these hooks to ~/.claude/settings.json:\n  ${APP} setup --claude-hooks\n\nCodex\n  codex mcp add ${APP} --url ${ORIGIN}/mcp\n\nAny other agent\n  Add ${ORIGIN}/mcp as an MCP server over HTTP, or let it run the ${APP} command.`); return;
    case "export": { if (rest.length !== 2) throw new UserError(`Use it like this: ${APP} export loaf/order-page ./design`); const r = await post("/api/export", { design: rest[0], dir: resolve(rest[1]!) }); console.log(r.files.join("\n")); return; }
  }
  const t = TOOLS.find(t => t.name === `canvas_${cmd}`); if (!t) throw new UserError(`There is no command "${cmd}". Run ${APP} help.`);
  const at = rest.indexOf("--as-session"), session = at >= 0 ? rest.splice(at, 2)[1] : process.env.TACKBOARD_SESSION;
  const r = await post("/api/call", { tool: t.name, args: await flags(rest, t.schema), session, harness: process.env.TACKBOARD_AGENT });
  console.log(r.text); if (r.image) console.log(r.image);
}
export const run = () => main(process.argv.slice(2)).catch(e => { console.error(e instanceof UserError || e instanceof SyntaxError ? e.message : e); process.exit(1); });
if (import.meta.main && !PACKED) void run();
