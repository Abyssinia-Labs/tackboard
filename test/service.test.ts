import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { pageOf } from "../src/config";
import { build, readBuild } from "../src/screens";
import { Agent, freePort, Service } from "./helper";

let s: Service, work: string; const FAKE = join(import.meta.dir, "fake-codex.sh");
beforeAll(async () => { chmodSync(FAKE, 0o755); s = await Service.start({ TACKBOARD_CODEX: FAKE }); work = join(s.home, "work", "loaf"); mkdirSync(work, { recursive: true }); });
afterAll(() => s.end());
const session = (a: { text: string }) => Number(/tackboard session s(\d+)/.exec(a.text)![1]);
const until = async (f: () => boolean | Promise<boolean>, ms = 5000) => { const end = Date.now() + ms; while (!(await f())) { if (Date.now() > end) throw new Error("It never happened."); await Bun.sleep(20); } };
/** The screens will do this; until then the test plays the person. */
const comment = async (design: string, board: string, el: string, text: string, to: number) => { const r = await fetch(`${s.at}/api/comment`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ board: `${design}/${board}`, el, text, to, send: true }) }); expect(r.status).toBe(200); return ((await r.json()) as any).n as number; };
const stateOf = (design: string, n: number) => { const db = new Database(join(s.home, "boards.db"), { readonly: true }); const r: any = db.query("select c.state, c.handed_at from comment c join design d on d.id=c.design_id where d.slug=? and c.n=?").get(design, n); db.close(); return r; };

test("an agent opens, draws, looks and edits", async () => {
  const a = await new Agent(s.at).join(), tools = await a.rpc("tools/list", {}); expect(tools.tools).toHaveLength(11);
  expect((await a.call("open", { dir: work, design: "Onboarding", task: "Polish" })).text).toContain("loaf/onboarding, version 1");
  expect((await a.call("write", { design: "loaf/onboarding", board: "first-run", html: "<main><button>Import</button></main>", width: 400, height: 300 })).text).toContain("revision 1");
  expect((await a.call("read", { board: "loaf/onboarding/first-run" })).text).toContain('<button data-id="e2">Import');
  expect((await a.call("edit", { board: "loaf/onboarding/first-run", base: 1, edits: [{ el: "e2", text: "Bring in" }] })).text).toContain("revision 2");
  const pic = await a.call("look", { board: "loaf/onboarding/first-run" }); expect(Buffer.from(pic.image!, "base64").readUInt32BE(16)).toBe(400);
}, 20_000);
test("mistakes come back as sentences", async () => {
  const a = await new Agent(s.at).join();
  for (const [tool, args, says] of [["edit", { board: "loaf/onboarding/first-run", edits: [] }, "missing base"], ["read", { board: "loaf/onboarding/nope" }, 'no board "nope"'], ["open", { dir: "relative", design: "x" }, "full path"], ["read", { bored: "x" }, "missing board"], ["write", { design: "loaf/onboarding", board: "x", html: "<div>" }, "never closed"]] as const) { const r = await a.call(tool, args); expect(r.error).toBe(true); expect(r.text).toContain(says); }
});
test("websites can't reach it, and boards can't run scripts", async () => {
  const go = (h: Record<string, string>) => fetch(`${s.at}/health`, { headers: h }).then(r => r.status);
  expect(await go({ origin: "https://evil.example" })).toBe(403); expect(await go({ origin: "null" })).toBe(403); expect(await go({ host: "evil.example" })).toBe(403); expect(await go({ "sec-fetch-site": "cross-site" })).toBe(403); expect(await go({})).toBe(200);
  const a = await new Agent(s.at).join(); await a.call("write", { design: "loaf/onboarding", board: "sneaky", html: '<h1>Before</h1><script>document.querySelector("h1").textContent="RAN"</script><img src=x onerror="document.body.innerHTML=1">' });
  const hash = (new Database(join(s.home, "boards.db"), { readonly: true }).query("select hash from rev order by at desc limit 1").get() as any).hash, r = await fetch(`${s.at}/render/${hash}`);
  expect(r.headers.get("content-security-policy")).toContain("default-src 'none'"); expect(r.headers.get("content-security-policy")).not.toContain("script-src");
});
test("a comment reaches Codex through its queue, and its subagents answer as the same session", async () => {
  const a = await new Agent(s.at, "codex-mcp-client", "thread-1").join(), id = session(await a.call("open", { dir: work, design: "Onboarding" }));
  const n = await comment("loaf/onboarding", "first-run", "e2", "Make it blue", id);
  await until(() => existsSync(join(s.home, "queued")) && stateOf("onboarding", n).handed_at !== null);
  const sent = readFileSync(join(s.home, "queued"), "utf8"); expect(sent).toContain("--thread thread-1"); expect(sent).toContain("Make it blue"); expect(sent).toContain(`loaf/onboarding#c${n}`);
  const sub = await new Agent(s.at, "codex-mcp-client", "thread-1").join(); await sub.call("answer", { comment: `loaf/onboarding#c${n}`, state: "done", text: "Blue now." }); expect(stateOf("onboarding", n).state).toBe("done");
});
test("a comment wakes a waiting Claude session through the hook, even after a restart", async () => {
  const a = await new Agent(s.at).join(), out = await a.call("open", { dir: work, design: "Onboarding" }), id = session(out);
  const hook = (over = {}) => Bun.spawn(["sh", join(import.meta.dir, "..", "hooks", "claude.sh")], { env: s.vars, stdin: Buffer.from(JSON.stringify({ hook_event_name: "PostToolUse", session_id: "claude-1", tool_name: "mcp__tackboard__canvas_open", tool_response: [{ type: "text", text: out.text }], ...over })), stdout: "ignore", stderr: "pipe" });
  const waits = () => until(async () => ((await (await fetch(`${s.at}/api/design?ref=loaf/onboarding`)).json()) as any).sessions.find((x: any) => x.id === id)?.now), older = hook(); await waits(); const h = hook({ tool_name: "mcp__tackboard__canvas_edit", tool_response: "" }); expect(await older.exited).toBe(0); // The newer one takes over.
  await s.kill(15); await s.up(); await waits();
  await comment("loaf/onboarding", "first-run", "e2", "Rounder", id);
  expect(await h.exited).toBe(2); expect(await new Response(h.stderr).text()).toContain("Rounder");
  expect((await a.call("comments", {})).text).toContain("Rounder"); expect((await a.call("comments", {})).text).toContain("No comments"); // Its connection outlived the restart too.
}, 20_000);
test("an agent that can't be woken is told on its next call, or waits", async () => {
  const a = await new Agent(s.at, "Cursor").join(), id = session(await a.call("open", { dir: work, design: "Onboarding" }));
  await comment("loaf/onboarding", "first-run", "e2", "Bigger", id);
  expect((await a.call("read", { board: "loaf/onboarding/first-run" })).text).toContain("A comment is waiting for you"); await a.call("comments", {});
  const wait = a.call("comments", { wait_seconds: 10 }); await Bun.sleep(100); await comment("loaf/onboarding", "first-run", "e2", "Bolder", id); expect((await wait).text).toContain("Bolder");
}, 15_000);
test("no browser is left behind when it stops while it draws a picture", async () => {
  const left = (x: Service) => Bun.spawnSync(["pgrep", "-f", `user-data-dir=${x.home}`]).stdout.toString().trim();
  await Promise.all([0, 150, 500].map(async ms => {
    const home = mkdtempSync(join(tmpdir(), "tackboard-svc-")), x = new Service(home, await freePort(), { TMPDIR: home }); await x.up();
    try {
      const a = await new Agent(x.at, "Cursor").join(), dir = join(home, "work", "shop"); mkdirSync(dir, { recursive: true }); await a.call("open", { dir, design: "One" }); await a.call("write", { design: "shop/one", board: "main", html: `<img src="http://127.0.0.1:9/never.png"><p>Hi</p>`, width: 400, height: 300 });
      const looks = Array.from({ length: 3 }, (_, i) => a.call("look", { board: "shop/one/main", area: { x: 0, y: 0, w: 100 + i, h: 100 } }).catch(() => null)); await until(() => !!left(x)); await Bun.sleep(ms); await x.kill(15); await Promise.all(looks);
      await until(() => !left(x));
    } finally { const p = left(x); if (p) for (const id of p.split("\n")) try { process.kill(Number(id)); } catch {} await x.end(); }
  }));
}, 20_000);
test("the command line does the same things", async () => {
  expect(s.cli(["open", "--dir", work, "--design", "From a shell"]).stdout.toString()).toContain("loaf/from-a-shell");
  expect(s.cli(["write", "loaf/from-a-shell", "--board", "one", "--html", "-"], "<p>Hi</p>").stdout.toString()).toContain("revision 1");
  const dir = join(s.home, "out"); s.cli(["export", "loaf/from-a-shell", dir]); expect(readFileSync(join(dir, "one.html"), "utf8")).toContain("<p>Hi</p>"); expect(s.cli(["export", "loaf/from-a-shell", dir]).exitCode).toBe(0);
  await Bun.write(join(dir, "one.html"), "mine"); expect(s.cli(["export", "loaf/from-a-shell", dir]).stderr.toString()).toContain("wasn't made by Tackboard"); expect(readFileSync(join(dir, "one.html"), "utf8")).toBe("mine");
}, 15_000);
test("only one service per folder", () => { const r = s.cli(["serve"]); expect(r.exitCode).toBe(1); expect(r.stderr.toString()).toContain("already running"); });

test("behind a proxy, links and the command line use the public address", async () => {
  const { mkdtempSync, readFileSync } = await import("node:fs"), { tmpdir } = await import("node:os"), { join } = await import("node:path");
  const home = mkdtempSync(join(tmpdir(), "tackboard-url-")), port = await freePort(), at = `http://canvas.localhost:${port}`, cli = join(import.meta.dir, "..", "src", "cli.ts");
  const env = Object.fromEntries(Object.entries({ ...process.env, TACKBOARD_HOME: home }).filter(([k]) => k !== "TACKBOARD_PORT" && k !== "TACKBOARD_URL")) as Record<string, string>;
  const run = async (...a: string[]) => { const p = Bun.spawn(["bun", cli, ...a], { env, cwd: home, stdout: "pipe", stderr: "pipe" }); const [o, e] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]); return `${o}${e}`; };
  const p = Bun.spawn(["bun", cli, "serve", "--port", String(port)], { env: { ...env, TACKBOARD_URL: at }, stdout: "ignore", stderr: "inherit" });
  try {
    for (let i = 0; i < 100 && !(await fetch(`http://127.0.0.1:${port}/health`).catch(() => null)); i++) await Bun.sleep(50);
    for (let i = 0; i < 40 && !(await Bun.file(join(home, "address")).exists()); i++) await Bun.sleep(25);
    expect(readFileSync(join(home, "address"), "utf8")).toBe(at);
    expect(await run("open", "--design", "Proxy")).toContain(`${at}/`);
    expect(await run("setup", "--claude-hooks")).toContain(`TACKBOARD_URL=${at} sh`);
  } finally { p.kill(); await p.exited; }
  expect(await run("list")).toContain(`isn't running at ${at}`);
});
test("people get the address by name, and agents keep the one they connect to", async () => {
  for (const [said, page] of [["http://localhost:4519", "http://tackboard.localhost:4519"], ["http://127.0.0.1:4519", "http://tackboard.localhost:4519"], ["http://[::1]:4519", "http://tackboard.localhost:4519"], ["http://localhost", "http://tackboard.localhost"], ["http://tackboard.localhost:4519", "http://tackboard.localhost:4519"], ["http://canvas.localhost:3000", "http://canvas.localhost:3000"], ["https://localhost.example.com", "https://localhost.example.com"]] as const) expect(pageOf(said)).toBe(page);
  const port = await freePort(), x = new Service(join(s.home, "by-name"), port, { TACKBOARD_URL: `http://localhost:${port}/` }); await x.up();
  try {
    const dir = join(s.home, "work", "loaf"); mkdirSync(dir, { recursive: true });
    const a = await new Agent(x.at).join(); expect((await a.call("open", { dir, design: "Links" })).text).toContain(` http://tackboard.localhost:${port}/loaf/links\n`);
    expect(x.cli(["setup"]).stdout.toString()).toContain(`tackboard http://localhost:${port}/mcp`); expect(x.cli(["status"]).stdout.toString()).toContain(`Running at http://tackboard.localhost:${port}`);
  } finally { await x.kill(15); }
}, 15_000);
test("boards go in the order an agent puts them, and new ones go last", async () => {
  const a = await new Agent(s.at).join(); await a.call("open", { dir: work, design: "In order" }); const d = "loaf/in-order";
  for (const b of ["one", "two", "three"]) await a.call("write", { design: d, board: b, html: `<p>${b}</p>` });
  expect((await a.call("order", { design: d, boards: ["three", `${d}/one`] })).text).toContain("three, one, two");
  await a.call("write", { design: d, board: "four", html: "<p>4</p>" }); expect((await a.call("open", { dir: work, design: "In order" })).text).toMatch(/three[\s\S]*one[\s\S]*two[\s\S]*four/);
  expect(await a.call("order", { design: d, boards: ["nope"] })).toMatchObject({ error: true, text: expect.stringContaining('no board "nope"') });
});
test("pictures from this Mac get onto a board, once each, and out again with an export", async () => {
  const a = await new Agent(s.at).join(), d = "loaf/pictures"; await a.call("open", { dir: work, design: "Pictures" });
  const png = join(work, "a b.png"); await Bun.write(png, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8Dwn4EIwDiqAAMAXqMD/1WUZ3kAAAAASUVORK5CYII=", "base64"));
  const svg = join(work, "logo.svg"); await Bun.write(svg, `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`);
  const html = `<div><img src="${png}"><i style="background:url('file://${encodeURI(png)}')"></i><img src="https://example.com/x.png"><p>src and url(/x) in words stay</p></div>`.replace("url(/x)", "/x");
  expect((await a.call("write", { design: d, board: "one", html })).text).toContain("revision 1");
  const read = (await a.call("read", { board: `${d}/one` })).text, at = [...read.matchAll(/\/image\/[0-9a-f]{40}\.png/g)].map(m => m[0]); expect(at).toHaveLength(2); expect(at[0]).toBe(at[1]!); expect(read).toContain("https://example.com/x.png");
  const r = await fetch(s.at + at[0]); expect(r.headers.get("content-type")).toBe("image/png"); expect((await r.arrayBuffer()).byteLength).toBe(Bun.file(png).size);
  const el = /<img data-id="(e\d+)"/.exec(read)![1]!; expect((await a.call("edit", { board: `${d}/one`, base: 1, edits: [{ el, attrs: { src: svg } }] })).text).toContain("revision 2");
  const drawing = /\/image\/[0-9a-f]{40}\.svg/.exec((await a.call("read", { board: `${d}/one` })).text)![0]; expect((await fetch(s.at + drawing)).headers.get("content-security-policy")).toContain("sandbox");
  // Reading a board and writing it back changes nothing about its pictures.
  const again = (await a.call("read", { board: `${d}/one` })).text.split("\n\n").slice(1).join("\n\n"); expect((await a.call("write", { design: d, board: "one", html: again, base: 2 })).text).toContain("revision 3");
  const secret = join(work, "notes.txt"); await Bun.write(secret, "private");
  for (const [src, says] of [[secret, "isn't a picture"], [join(work, "gone.png"), "no picture at"], ["/etc/hosts", "isn't a picture"]] as const) expect(await a.call("write", { design: d, board: "bad", html: `<img src="${src}">` })).toMatchObject({ error: true, text: expect.stringContaining(says) });
  expect((await fetch(`${s.at}/image/..%2Fboards.db`)).status).toBe(404); expect((await fetch(`${s.at}/image/${"0".repeat(40)}.png`)).status).toBe(404);
  const out = join(s.home, "out-pictures"); s.cli(["export", d, out]); expect(readFileSync(join(out, "one.html"), "utf8")).toMatch(/src="images\/[0-9a-f]{40}\.svg"/); expect(existsSync(join(out, at[0]!.replace("/image/", "images/")))).toBe(true);
});
test("a folder that becomes a git repository keeps its designs, also in its worktrees", async () => {
  const dir = join(s.home, "work", "bakery"); mkdirSync(dir, { recursive: true }); const a = await new Agent(s.at).join(), g = (...x: string[]) => expect(Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...x], { cwd: dir }).exitCode).toBe(0);
  await a.call("open", { dir, design: "Menu" }); await a.call("write", { design: "bakery/menu", board: "one", html: "<p>Bread</p>" });
  g("init", "-q"); g("commit", "-q", "--allow-empty", "-m", "start"); g("worktree", "add", "-q", "../bakery-phone", "-b", "phone");
  for (const from of [join(dir, "..", "bakery-phone"), dir]) { const r = (await a.call("open", { dir: from, design: "Menu" })).text; expect(r).toContain("bakery/menu, version 1"); expect(r).toContain("one"); }
  const o = await fetch(`${s.at}/api/overview`).then(r => r.json()) as any[]; expect(o.filter(p => p.slug.startsWith("bakery")).map(p => p.slug)).toEqual(["bakery"]);
  expect(((await fetch(`${s.at}/api/design?ref=bakery/menu`).then(r => r.json())) as any).project.root).toEndWith("/work/bakery");
});
test("a build is whole for whoever reads it, however many are made at once", async () => {
  const at = mkdtempSync(join(tmpdir(), "tackboard-build-")), dist = join(at, "dist");
  try {
    const first = await Promise.all([build(false, dist), build(false, dist), build(false, dist)]), one = await readBuild(dist); expect(new Set(first)).toEqual(new Set([one.id])); const names = [...one.files.keys()].map(f => f.split(".").pop()).sort(); expect(names).toContain("js"); expect(names).toContain("css");
    let on = true; const reads = (async () => { let n = 0; while (on) { const r = await readBuild(dist); expect([...r.files.keys()].map(f => f.split(".").pop()).sort()).toEqual(names); for (const [f, b] of r.files) if (f.endsWith(".js")) expect(Buffer.from(b).toString()).toContain(r.id); n++; } return n; })();
    await Promise.all([build(true, dist), build(true, dist)]); await build(true, dist); on = false; expect(await reads).toBeGreaterThan(0); expect(readdirSync(at)).toEqual(["dist"]);
  } finally { rmSync(at, { recursive: true, force: true }); }
}, 20_000);
