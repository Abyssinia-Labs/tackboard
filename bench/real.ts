/** A real Codex and a real Claude Code session, at the same time, on one design in two worktrees. Uses your subscriptions, so run it by hand. */
import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { claudeHooks } from "../src/agents";
import { Service } from "../test/helper";

const s = await Service.start(), repo = join(s.home, "shop"), other = join(s.home, "shop-phone"); mkdirSync(repo);
const git = (...a: string[]) => Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: repo });
git("init", "-q"); git("commit", "-q", "--allow-empty", "-m", "start"); git("worktree", "add", "-q", other, "-b", "phone");
const db = () => new Database(join(s.home, "boards.db"), { readonly: true });
const q = (sql: string) => { const d = db(); try { return d.query(sql).all() as any[]; } finally { d.close(); } };
const until = async (what: string, f: () => boolean, ms: number) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) { console.log(`✗ ${what}: not within ${ms / 1000} s`); return false; } await Bun.sleep(200); } console.log(`✓ ${what} (${((Date.now() - t) / 1000).toFixed(1)} s)`); return true; };
const ask = (name: string, board: string) => `Use only the ${name} MCP tools. This folder is ${board === "login" ? repo : other}. Open the design "Sign in" with a task name, draw one small board called "${board}" (400 by 300, a card with a heading, an email field and a button), look at it once, then stop. Keep the HTML short. Don't edit files or run commands.`;

const codex = async () => {
  const p = Bun.spawn(["codex", "exec", "-C", repo, "-s", "read-only", "-c", `mcp_servers.tackboard.url="${s.at}/mcp"`, "-c", 'mcp_servers.tackboard.default_tools_approval_mode="approve"', "-c", 'model_reasoning_effort="low"', ask("canvas", "login")], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [o, e] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]); await Bun.write(join(s.home, "codex.log"), o + "\n----\n" + e); return p.exited;
};
const conf = join(s.home, "mcp.json"), set = join(s.home, "settings.json");
await Bun.write(conf, JSON.stringify({ mcpServers: { tackboard: { type: "http", url: `${s.at}/mcp` } } })); await Bun.write(set, JSON.stringify(claudeHooks()).replaceAll("TACKBOARD_PORT=4519", `TACKBOARD_PORT=${s.port}`));
const c = Bun.spawn(["claude", "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--model", "haiku", "--mcp-config", conf, "--strict-mcp-config", "--settings", set, "--allowedTools", "mcp__tackboard__*"], { cwd: other, stdin: "pipe", stdout: Bun.file(join(s.home, "claude.log")), stderr: "inherit" });
const tell = (t: string) => { c.stdin.write(JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text: t }] } }) + "\n"); void c.stdin.flush(); };
tell(ask("canvas", "phone")); const alone = process.argv[2] === "claude", running = alone ? Promise.resolve("not run") : codex();
await Promise.all([alone || until("Codex drew its board", () => q("select 1 from board where slug='login'").length > 0, 80_000), until("Claude Code drew its board", () => q("select 1 from board where slug='phone'").length > 0, 80_000)]);
console.log("projects:", q("select slug from project").map(x => x.slug).join(", "), "· sessions:", JSON.stringify(q("select harness, task, ext_id is not null as known from session")));
const log = () => Bun.file(join(s.home, "claude.log")).text(); let turns = 0; for (const t = Date.now(); Date.now() - t < 40_000 && !turns; ) { turns = ((await log()).match(/"type":"result"/g) ?? []).length; await Bun.sleep(200); }
console.log(turns ? "✓ Claude Code finished and is idle" : "✗ Claude Code didn't finish");
const me = q("select id from session where harness='claude'")[0]?.id, el = /<(?:button|input|a)[^>]*? data-id="([\w.:-]+)"(?![\s\S]*<button)/.exec(new TextDecoder().decode(Bun.gunzipSync(q("select body from blob where hash=(select hash from rev where board_id=(select id from board where slug='phone') order by rev desc limit 1)")[0].body)))?.[1];
const t0 = Date.now(); const r = await fetch(`${s.at}/api/comment`, { method: "POST", body: JSON.stringify({ board: "shop/sign-in/phone", el, text: "Make this button green.", to: me, send: true }) }); if (!r.ok) { console.log("✗ not sent:", await r.text()); c.kill(); await s.end(); process.exit(1); }
if (await until("the comment woke the idle Claude Code session", () => q("select 1 from comment where state in ('working','done')").length > 0 || q("select 1 from msg where who<>'you'").length > 0, 45_000)) await until("and it answered", () => q("select 1 from comment where state='done'").length > 0, 45_000);
console.log(`its answer, ${((Date.now() - t0) / 1000).toFixed(0)} s after sending:`, JSON.stringify(q("select who, text from msg order by id")));
c.stdin.end(); console.log("Codex exit", await Promise.race([running, Bun.sleep(30_000).then(() => "still going")]));
await Bun.sleep(300); await Bun.$`mkdir -p ${process.env.OUT} && cp ${s.home}/codex.log ${s.home}/claude.log ${process.env.OUT} && cp -r ${s.home}/pictures ${process.env.OUT}`.nothrow().quiet(); c.kill(); await s.end(); process.exit(0);
