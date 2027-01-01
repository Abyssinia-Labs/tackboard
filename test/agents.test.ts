/** Connecting an agent: its own command is asked, and nothing else in its settings changes. The agents here are two small stand-ins with folders of their own. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { samePlace, withHooks } from "../src/agents";
import { browser, hasChrome } from "./browser";
import { Agent, Service } from "./helper";

const mine = { PostToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "say done" }] }], Stop: [] };
test("the hooks go in beside yours, once, and come out again without a trace", () => {
  const before = `${JSON.stringify({ model: "opus", hooks: mine }, null, "\t")}\n`, on = withHooks(before, true), all = JSON.parse(on);
  expect(all.model).toBe("opus"); expect(all.hooks.PostToolUse).toHaveLength(2); expect(all.hooks.PostToolUse[0]).toEqual(mine.PostToolUse[0]!); expect(all.hooks.PostToolUse[1].matcher).toBe("mcp__tackboard__.*"); expect(all.hooks.SessionEnd).toHaveLength(1); expect(on).toContain('\n\t"model"');
  expect(withHooks(on, true)).toBe(on); expect(withHooks(on, false)).toBe(before);
  // Ours in one entry with yours: only ours goes.
  all.hooks.SessionEnd[0].hooks.push({ type: "command", command: "say bye" }); expect(JSON.parse(withHooks(JSON.stringify(all), false)).hooks.SessionEnd).toEqual([{ hooks: [{ type: "command", command: "say bye" }] }]);
  expect(JSON.parse(withHooks(null, true)).hooks.PostToolUse).toHaveLength(1); expect(withHooks(withHooks(null, true), false)).toBe("{}\n");
});
test("settings with a mistake in them are left alone", () => { for (const x of ["{ nope", "[]", '{"hooks":[]}', '{"hooks":{"Stop":"x"}}']) expect(() => withHooks(x, true)).toThrow("nothing was changed"); });
test("this Mac has three plain names, and another port is another place", () => {
  expect(samePlace("http://localhost:4519/mcp", "http://127.0.0.1:4519/mcp")).toBe(true); expect(samePlace("http://localhost:4520/mcp", "http://127.0.0.1:4519/mcp")).toBe(false); expect(samePlace("http://example.com:4519/mcp", "http://127.0.0.1:4519/mcp")).toBe(false); expect(samePlace("nope", "http://127.0.0.1:4519")).toBe(false);
});

let s: Service, b: Awaited<ReturnType<typeof browser>>, dir = "";
const file = (p: string) => join(dir, p), json = (p: string) => JSON.parse(readFileSync(file(p), "utf8")), setup = () => fetch(`${s.at}/api/setup`).then(r => r.json()) as Promise<any>;
const post = async (p: string, x: object) => { const r = await fetch(`${s.at}/api/${p}`, { method: "POST", body: JSON.stringify(x) }); return { ok: r.ok, said: await r.json().catch(() => null) as any }; };
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "tackboard-agents-")); for (const d of ["claude", "codex"]) mkdirSync(file(d));
  const put = (name: string, body: string) => { writeFileSync(file(name), `#!${process.execPath}\nimport{existsSync,readFileSync,writeFileSync,appendFileSync}from"node:fs";const a=process.argv.slice(2);appendFileSync(${JSON.stringify(file("said.txt"))},${JSON.stringify(name)}+" "+a.join(" ")+"\\n");if(existsSync(${JSON.stringify(file("refuse"))})){console.error("not today");process.exit(1)}\n${body}`); chmodSync(file(name), 0o755); };
  put("claude.js", `const f=process.env.CLAUDE_CONFIG_DIR+"/.claude.json",j=existsSync(f)?JSON.parse(readFileSync(f)):{};j.mcpServers??={};a[1]==="add"?j.mcpServers[a.at(-2)]={type:"http",url:a.at(-1)}:delete j.mcpServers[a[2]];writeFileSync(f,JSON.stringify(j))`);
  put("codex.js", `const f=process.env.CODEX_HOME+"/config.toml",t=(existsSync(f)?readFileSync(f,"utf8"):"").replace(/\\[mcp_servers\\.tackboard\\]\\nurl = .*\\n/,"");writeFileSync(f,a[1]==="add"?t+'[mcp_servers.tackboard]\\nurl = "'+a.at(-1)+'"\\n':t)`);
  writeFileSync(file("claude/settings.json"), JSON.stringify({ model: "opus", hooks: mine }, null, 2)); chmodSync(file("claude/settings.json"), 0o600); writeFileSync(file("codex/config.toml"), 'model = "x"\n');
  [s, b] = await Promise.all([Service.start({ TACKBOARD_CLAUDE: file("claude.js"), TACKBOARD_CODEX: file("codex.js"), CLAUDE_CONFIG_DIR: file("claude"), CODEX_HOME: file("codex") }), hasChrome ? browser() : (null as any)]);
}, 30_000);
afterAll(async () => { await b?.end(); await s?.end(); rmSync(dir, { recursive: true, force: true }); });

test("both connect, a second time changes nothing, and both let go", async () => {
  const old = readFileSync(file("claude/settings.json"), "utf8"); expect((await setup()).agents).toEqual([{ id: "claude", name: "Claude Code", found: true, connected: false }, { id: "codex", name: "Codex", found: true, connected: false }]);
  expect((await post("connect", { agents: ["claude", "codex"] })).ok).toBe(true); expect((await setup()).agents.map((a: any) => a.connected)).toEqual([true, true]);
  expect(json("claude/.claude.json").mcpServers.tackboard.url).toBe(`${s.at}/mcp`); expect(json("claude/settings.json").hooks.PostToolUse[1].hooks[0].command).toContain(`TACKBOARD_URL=${s.at} sh '`); expect(statSync(file("claude/settings.json")).mode & 0o777).toBe(0o600); expect(readFileSync(file("codex/config.toml"), "utf8")).toStartWith('model = "x"\n');
  const now = readFileSync(file("claude/settings.json"), "utf8"), said = readFileSync(file("said.txt"), "utf8"); await post("connect", { agents: ["claude", "codex"] }); expect(readFileSync(file("claude/settings.json"), "utf8")).toBe(now); expect(readFileSync(file("said.txt"), "utf8")).toBe(said);
  for (const agent of ["claude", "codex"]) expect((await post("disconnect", { agent })).ok).toBe(true); expect((await setup()).agents.map((a: any) => a.connected)).toEqual([false, false]); expect(readFileSync(file("claude/settings.json"), "utf8")).toBe(old); expect(readFileSync(file("codex/config.toml"), "utf8")).toBe('model = "x"\n');
});
test("an agent that refuses is quoted, and only the two agents can be named", async () => {
  writeFileSync(file("refuse"), ""); const r = await post("connect", { agents: ["codex"] }); rmSync(file("refuse")); expect(r.ok).toBe(false); expect(JSON.stringify(r.said)).toContain("Codex didn’t accept that: not today");
  for (const x of [["cursor"], "codex", ["../codex"]]) expect((await post("connect", { agents: x })).ok).toBe(false); expect((await post("disconnect", { agent: "sh" })).ok).toBe(false); expect(existsSync(file("refuse"))).toBe(false);
});
test("another site's page can't connect anything", async () => {
  const r = await fetch(`${s.at}/api/connect`, { method: "POST", headers: { origin: "https://example.com" }, body: JSON.stringify({ agents: ["codex"] }) }); expect(r.ok).toBe(false); expect((await setup()).agents[1].connected).toBe(false);
});

/* The pages as the Mac app has them. The app itself is stood in for: it marks the page, and answers. */
const inApp = `document.addEventListener("DOMContentLoaded",()=>{});new MutationObserver((_,o)=>{if(document.documentElement){document.documentElement.classList.add("app");o.disconnect()}}).observe(document,{childList:true});window.asks=[];window.prefs={stay:true,others:false,blocked:false,notify:true,muted:false};window.webkit={messageHandlers:{tackboard:{postMessage:async m=>{window.asks.push(m);if(m.prefs){Object.assign(window.prefs,m.prefs);return{...window.prefs}}return null}}}}`;
const text = () => b.js(`document.body.innerText`), press = (t: string) => b.js(`[...document.querySelectorAll("button")].find(x=>x.innerText.trim().startsWith(${JSON.stringify(t)})).click()`), /** Without how tall the page is, which it tells whenever that changes, also between two of these. */ asks = () => b.js(`window.asks.filter(m=>!("tall" in m))`);
test.if(hasChrome)("the first time, the app asks which agents draw for you, then what to say, and then shows it", async () => {
  await b.cdp("Page.addScriptToEvaluateOnNewDocument", { source: inApp }); await b.size(1280, 800); await b.go(`${s.at}/`); await b.until(`document.body.innerText.includes("Which agents draw for you?")`);
  await b.until(`document.body.innerText.includes("Connect both")`); await b.js(`[...document.querySelectorAll("[role=checkbox]")].find(x=>x.innerText.includes("Codex")).click()`); await b.until(`document.body.innerText.includes("Connect Claude Code")`); await b.js(`[...document.querySelectorAll("[role=checkbox]")].find(x=>x.innerText.includes("Codex")).click()`); await b.until(`document.body.innerText.includes("Connect both")`);
  await b.key("Enter"); await b.until(`document.body.innerText.includes("Now ask for a design")`); expect((await setup()).agents.map((a: any) => a.connected)).toEqual([true, true]); expect(await asks()).toContainEqual({ connected: true });
  await press("Copy"); expect(await asks()).toContainEqual({ copy: "Design a settings page for my app on Tackboard" });
  // The first design takes its place by itself.
  mkdirSync(join(s.home, "bakery")); const a = await new Agent(s.at).join(); await a.call("open", { dir: join(s.home, "bakery"), design: "Order page" }); await a.call("write", { design: "bakery/order-page", board: "menu", name: "Menu", width: 800, height: 600, html: "<h1>Menu</h1>" });
  await b.until(`!document.body.innerText.includes("Now ask for a design")&&document.body.innerText.includes("Order page")`); expect(b.errs).toEqual([]);
}, 40_000);
test.if(hasChrome)("the sidebar leaves room for the window's own buttons, open and closed", async () => {
  const clear = () => b.js(`[...document.querySelectorAll("button,a,input,h1")].filter(x=>{const r=x.getBoundingClientRect();return r.width&&r.left<80&&r.top<36&&r.right>10}).map(x=>x.outerHTML.slice(0,80))`);
  expect(await clear()).toEqual([]); await b.go(`${s.at}/bakery/order-page`); await b.until(`document.body.innerText.includes("Menu")`); expect(await clear()).toEqual([]); await b.js(`document.querySelector('[aria-label="Close the sidebar"]').click()`); await b.until(`!!document.querySelector('[aria-label="Open the sidebar"]')`); await Bun.sleep(400); expect(await clear()).toEqual([]);
  await b.js(`document.querySelector('[aria-label="Open the sidebar"]').click()`); await b.until(`!!document.querySelector('[aria-label="Close the sidebar"]')`);
  // In full screen those buttons are gone, and so is their room.
  const left = () => b.js(`document.querySelector('[aria-label="Close the sidebar"]').getBoundingClientRect().left`); await Bun.sleep(400); expect(await left()).toBeGreaterThan(80); await b.js(`document.documentElement.classList.add("whole")`); await Bun.sleep(300); expect(await left()).toBeLessThan(40);
}, 30_000);
test.if(hasChrome)("Settings connects, lets go, and asks the app for the rest", async () => {
  await b.size(640, 938); await b.go(`${s.at}/-/settings`); await b.until(`document.body.innerText.includes("Stay ready for my agents")&&document.body.innerText.includes("Connect a phone")`); expect(await text()).toMatch(/Only on this Mac\. 1 design, (less than )?1 MB/); expect(await b.js(`document.documentElement.scrollHeight<=innerHeight`)).toBe(true);
  await press("Disconnect"); await b.until(`document.body.innerText.includes("Found, but not connected")`); expect((await setup()).agents.map((a: any) => a.connected)).toEqual([false, true]); await press("Connect"); await b.until(`!document.body.innerText.includes("not connected")`);
  await b.js(`document.querySelector('[role=switch][aria-label="Stay ready for my agents"]').click()`); await b.until(`document.querySelector('[role=switch][aria-label="Stay ready for my agents"]').getAttribute("aria-checked")==="false"`); expect(await asks()).toContainEqual({ prefs: { stay: false } }); await press("Show in Finder"); expect(await asks()).toContainEqual({ show: "folder" });
  await b.js(`Object.assign(window.prefs,{stay:true,blocked:true,muted:true});dispatchEvent(new Event("focus"))`); await b.until(`document.body.innerText.includes("Open Login Items")`); await press("Open Login Items"); await press("Open Notifications"); expect((await asks()).slice(-2)).toEqual([{ show: "login" }, { show: "notifications" }]);
  await b.js(`Object.assign(window.prefs,{others:true});dispatchEvent(new Event("focus"))`); await b.until(`document.body.innerText.includes("Something else on this Mac already runs Tackboard")`);
  // A copy made on this Mac has no new versions to look for. A released one does, and its window is taller.
  expect(await text()).toContain("This copy doesn’t look for new versions."); expect(await text()).not.toContain("Check now"); await b.size(640, 1002); await b.js(`Object.assign(window.prefs,{updates:true});dispatchEvent(new Event("focus"))`); await b.until(`document.body.innerText.includes("Check now")`); expect(await b.js(`document.documentElement.scrollHeight<=innerHeight`)).toBe(true);
  await press("Check now"); expect((await asks()).at(-1)).toEqual({ show: "update" }); await b.js(`document.querySelector('[role=switch][aria-label="Look for new versions"]').click()`); await b.until(`document.querySelector('[aria-label="Look for new versions"]').getAttribute("aria-checked")==="false"`); expect(await asks()).toContainEqual({ prefs: { updates: false } }); expect(b.errs).toEqual([]);
}, 40_000);
test("what the app tells you: how many need you, and each new thing once", async () => {
  const a = await new Agent(s.at).join(); await a.call("open", { dir: join(s.home, "bakery"), design: "Order page" }); const first = (await post("notice", { told: null })).said; expect(first).toMatchObject({ count: 0, notice: null });
  const id = ((await (await fetch(`${s.at}/api/design?ref=bakery/order-page`)).json()) as any).sessions.at(-1).id; await post("comment", { board: "bakery/order-page/menu", rect: { x: 0, y: 0, w: 50, h: 50 }, text: "Bigger", to: id, send: true }); await a.call("comments", {}); await a.call("answer", { comment: "bakery/order-page#c1", state: "question", text: "How big?" });
  const one = (await post("notice", { told: first.told })).said; expect(one).toMatchObject({ count: 1, notice: { ref: "bakery/order-page", board: "menu", title: "Claude Code asks about Menu", body: "How big?" } }); expect((await post("notice", { told: one.told })).said).toMatchObject({ count: 1, notice: null }); expect((await post("notice", { told: null })).said.notice).toBeNull();
  // It keeps what came since you looked, so the same notification can say it again with more or less in it. While you look there is none.
  expect(one).toMatchObject({ fresh: true, loud: true, news: [one.told.at(-1)] }); expect((await post("notice", { told: one.told, news: one.news })).said).toMatchObject({ notice: { title: "Claude Code asks about Menu" }, fresh: false, loud: false, news: one.news }); expect((await post("notice", { told: first.told, looking: true })).said).toMatchObject({ count: 1, notice: null, news: [], told: one.told });
});
test("a second one leaves by itself, without a fault, when it is asked to", async () => {
  const p = Bun.spawn([process.execPath, join(import.meta.dir, "..", "src", "cli.ts"), "serve", "--or-leave"], { env: s.vars, stdout: "ignore", stderr: "ignore" }); expect(await p.exited).toBe(0); expect((await s.health()).pid).toBe(s.proc.pid);
  const q = Bun.spawn([process.execPath, join(import.meta.dir, "..", "src", "cli.ts"), "serve"], { env: s.vars, stdout: "ignore", stderr: "ignore" }); expect(await q.exited).not.toBe(0);
});
