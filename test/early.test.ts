/** Agents that start before everything from the other Mac is here, and folders that may be the same project. */
import { expect, test } from "bun:test";
import type { Line } from "../relay/group";
import { KIND } from "../src/wire/relay";
import { Agent } from "./helper";
import { BOARD, type Home, Homes } from "./pair";
import { until } from "./relay";

const two = (name: string, f: (h: Homes, a: Home, b: Home) => Promise<void>, env: Record<string, string> = {}) => test.concurrent(name, async () => { const h = await Homes.up("Studio Mac", "MacBook Air"); try { await f(h, h.all[0]!, h.all[1]!); } finally { h.r.gate = null; await h.end(); } void env; }, 60_000);
const open = async (m: Home, design: string, more: object = {}, dir = m.dir) => { const x = await new Agent(m.s.at).join(); return (await x.call("open", { dir, design, ...more })).text; };
/** Designs with this many letters on their board, so that sending them takes a while. */
const draws = async (m: Home, n: number, size = 60_000) => { for (let i = 0; i < n; i++) { const b = new Uint8Array(size * 0.7); crypto.getRandomValues(b); await m.draw(`Design ${i}`, "one", BOARD.replace("Rye", Buffer.from(b).toString("base64"))); } };
/** The line is slow: something large stands still, with all of its kind that comes after it, until it is let go. What is said to each other and what waited at the relay don't wait for one another. `lose`: the line breaks instead, and what stood still is lost. */
const dam = (h: Homes) => {
  const live = new Map<Line, (() => void)[]>(), box = new Map<Line, (() => void)[]>(); h.r.gate = (x, to, _, go) => { if (typeof x === "string" && !x.includes('"page"')) return false; const held = typeof x === "string" || x[1] === KIND.box ? box : live, q = held.get(to); if (q) q.push(go); else if (typeof x !== "string" && x.length > 20_000) held.set(to, [go]); else return false; return true; };
  const open = () => { const all = [...box.values(), ...live.values()].flat(); box.clear(); live.clear(); h.r.gate = null; return all; }; return Object.assign(() => { for (const go of open()) go(); }, { lose: () => { open(); h.r.cut(); } });
};

two("while designs are on their way, an agent hears which, and waits for the one it opens", async (h, a, b) => {
  await draws(a, 12); const go = dam(h); await b.post("mac-type", { code: await a.code() }); await until(async () => (await b.macs()).coming.length > 0, 15_000).catch(async e => { throw new Error(`Nothing is coming: ${JSON.stringify([await a.macs(), await b.macs()])}`, { cause: e }); }); const { coming } = await b.macs(), last = coming.at(-1); expect(last).toMatchObject({ project: "Loaf", boards: 1, from: "Studio Mac" });
  // It waits, and nothing new is made. Once everything is here, the design opens as it is.
  expect((await b.a.call("list", {})).text).toContain(`Still on the way here from Studio Mac, so don't start them again: ${last.ref} “${last.name}”`.slice(0, 60)); const said = open(b, last.name); await Bun.sleep(1500); expect((await b.get("overview")).flatMap((p: any) => p.designs).some((d: any) => d.name === last.name && !d.boards)).toBe(false); go(); expect(await said).toContain("one  One, 390×600"); await h.level(); expect(await b.get("overview")).toHaveLength(1); expect((await b.macs()).coming).toEqual([]);
});
two("an agent that asks just while the line is opened again waits on, and gets the design", async (h, a, b) => {
  await draws(a, 3); const go = dam(h); await b.post("mac-type", { code: await a.code() }); await until(async () => (await b.macs()).coming.length > 0, 15_000); const name = (await b.macs()).coming.at(-1).name, here = async () => (await b.macs()).macs[0].here;
  // The line breaks, so neither sees the other when the agent asks. Then they are back, and what it waits for takes longer than a Mac that is away is waited for.
  for (let round = 1; ; round++) {
    h.r.cut(); await until(async () => !(await here())); let there = false; const from = Date.now(), said = open(b, name).then(x => { there = true; return x; }); await until(here, 30_000); const away = Date.now() - from; await Bun.sleep(Math.max(500, 7000 - away));
    // This Mac was so busy that the line took too long. Then it is right not to wait, and this says nothing.
    if (away > 5000 && there && round < 5) { expect(await said).toContain("Not open yet"); continue; }
    expect(there).toBe(false); go(); expect(await said).toContain("one  One, 390×600"); return;
  }
});
two("if the other Mac went to sleep in the middle, the agent is told what is missing, and the person can go on without it", async (h, a, b) => {
  h.r.meters.all.full = () => true; /* The relay keeps nothing, so what didn't come over the line is nowhere else. */ await draws(a, 12); const { lose } = dam(h); await b.post("mac-type", { code: await a.code() }); await until(async () => (await b.macs()).coming.length > 0, 15_000).catch(async e => { throw new Error(`Nothing is coming: ${JSON.stringify([await a.macs(), await b.macs()])}`, { cause: e }); }); await a.s.kill(9); lose(); await until(async () => !(await b.macs()).macs[0].here, 15_000); expect((await b.macs()).macs[0].behind).toBe(true);
  const name = (await b.macs()).coming[0].name, said = await open(b, name); expect(said).toContain("Studio Mac went to sleep before it had sent everything"); expect(said).toContain(name); expect(said).toContain("without: true"); expect((await b.get("overview")).flatMap((p: any) => p.designs).some((d: any) => d.name === name)).toBe(false);
  // A new design isn't started either while something may be there already.
  expect(await open(b, "Something else")).toContain("Don't start them again"); expect(await open(b, name, { without: true })).toContain("version 1"); await a.s.up(); await h.level(); const ds = (await b.get("overview")).flatMap((p: any) => p.designs); expect(ds.filter((d: any) => d.name === name || d.name.startsWith(`${name} ·`)).length).toBeGreaterThan(0); expect(ds.filter((d: any) => d.boards)).toHaveLength(12);
});
two("a design whose changes wait at the relay is there when its agent opens it", async (h, a, b) => {
  await a.draw(); await h.connect(); await b.s.kill(15); await until(async () => !(await a.macs()).macs[0].here, 15_000); await a.draw("Pick-up times", "collect"); await a.left(); await a.s.kill(15); await b.s.up(); const said = await open(b, "Pick-up times"); expect(said).toContain("collect  Collect"); expect(said).toContain("drawn on Studio Mac");
});
two("the same repository in another folder is the same project, and another one isn't", async (h, a, b) => {
  await a.draw(); await h.connect(); const dir = b.repo("shop", "https://robin@example.com/bakery/loaf"); expect(await open(b, "Order page", {}, dir)).toContain("loaf/order-page, version 1"); expect(await open(b, "Order page", {}, b.repo("other", "git@example.com:else/loaf.git"))).toContain("other/order-page, version 1"); expect((await b.get("overview")).map((p: any) => p.name).sort()).toEqual(["Loaf", "Other"]);
});
two("without a repository the person says whether it is the same Kitchen, on the screen", async (h, a, b) => {
  a.dir = a.repo("kitchen", null); await a.a.call("open", { dir: a.dir, design: "What to bake" }); await a.a.call("write", { design: "kitchen/what-to-bake", board: "list", name: "List", width: 390, height: 600, html: BOARD }); await h.connect(); const said = open(b, "What to bake", {}, b.repo("kitchen", null));
  await until(async () => (await b.macs()).asks.length, 15_000); const [ask] = (await b.macs()).asks; expect(ask).toMatchObject({ name: "Kitchen", mac: "Studio Mac", who: "claude", one: false }); expect(await b.get("overview")).toHaveLength(1); await b.post("mac-same", { id: ask.id, same: true }); expect(await said).toContain("list  List, 390×600"); expect(await b.get("overview")).toHaveLength(1); expect((await b.macs()).asks).toEqual([]);
});
two("or the agent asks in its chat, and says what the person said", async (h, a, b) => {
  a.dir = a.repo("kitchen", null); await a.a.call("open", { dir: a.dir, design: "What to bake" }); await a.a.call("write", { design: "kitchen/what-to-bake", board: "list", name: "List", width: 390, height: 600, html: BOARD }); await h.connect(); const dir = b.repo("kitchen", null); expect(await open(b, "What to bake", { same: false }, dir)).toContain("It has no boards yet"); expect((await b.get("overview")).map((p: any) => p.name)).toEqual(["Kitchen", "Kitchen"]); expect((await b.macs()).asks).toEqual([]); expect(await open(b, "What to bake", {}, dir)).toContain("It has no boards yet");
});
two("only on this Mac: nothing of the project goes over, and later all of it does", async (h, a, b) => {
  await a.draw(); await h.connect(); await a.post("only-here", { ref: "loaf", on: true }); await until(async () => (await b.get("overview"))[0].only, 15_000); await a.a.call("edit", { board: "loaf/order-page/basket", base: 1, edits: [{ el: "e6", text: "Buy" }] }); await a.draw("Secret", "one"); await a.a.call("open", { dir: a.repo("other"), design: "Shared" }); await a.a.call("write", { design: "other/shared", board: "x", name: "X", width: 390, height: 600, html: BOARD });
  await until(async () => (await b.html("other/shared/x")) !== null, 15_000); await h.level(); expect(await b.html()).not.toContain("Buy"); expect(await b.html("loaf/secret/one")).toBeNull(); await b.a.call("open", { dir: b.dir, design: "Order page" }); await b.a.call("edit", { board: "loaf/order-page/basket", base: 1, edits: [{ el: "e4", text: "Spelt" }] }); await h.level(); expect(await a.html()).not.toContain("Spelt");
  await a.post("only-here", { ref: "loaf", on: false }); await until(async () => (await b.html())?.includes("Buy") && (await a.html())?.includes("Spelt") && (await a.html())?.includes("Buy"), 15_000); expect(await b.html("loaf/secret/one")).toContain("Rye");
});

/** Each Mac has a folder "kitchen" without a repository, and one design of its own in it. */
const kitchens = async (a: Home, b: Home, html = BOARD) => { for (const [m, design] of [[a, "What to bake"], [b, "Shopping"]] as const) { m.dir = m.repo("kitchen", null); await m.a.call("open", { dir: m.dir, design }); await m.a.call("write", { design: `kitchen/${design.toLowerCase().replaceAll(" ", "-")}`, board: "list", name: "List", width: 390, height: 600, html }); await Bun.sleep(5); } };
const asked = async (m: Home) => { let ask: any; await until(async () => (ask = (await m.macs()).asks[0]), 15_000); return ask; }, seen = async (m: Home) => (await m.get("overview")).map((p: any) => [p.name, p.designs.map((d: any) => d.name).sort()]);
/** One Kitchen on both, with all of it. Each folder leads to it, and what one does with it shows on the other. */
const one = async (h: Homes, a: Home, b: Home) => {
  const want = [["Kitchen", ["Shopping", "What to bake"]]]; await until(async () => JSON.stringify([await seen(a), await seen(b)]) === JSON.stringify([want, want]), 15_000).catch(async e => { throw new Error(`Not one: ${JSON.stringify([await seen(a), await seen(b)])}`, { cause: e }); }); await h.level();
  for (const m of [a, b]) { for (const [design, slug] of [["What to bake", "what-to-bake"], ["Shopping", "shopping"]] as const) { const r = await open(m, design); expect(r).toContain(`kitchen/${slug}, version 1`); expect(r).toContain("list  List, 390×600"); } expect((await m.macs()).asks).toEqual([]); }
  await a.post("rename", { ref: "kitchen", name: "Bakery" }); await until(async () => (await seen(b))[0][0] === "Bakery", 15_000); await b.post("rename", { ref: "kitchen", name: "Kitchen" }); await until(async () => (await seen(a))[0][0] === "Kitchen", 15_000); await h.level(); expect([await seen(a), await seen(b)]).toEqual([want, want]);
};
two("both had a Kitchen: once the person says it is the same, there is one with everything, on both", async (h, a, b) => {
  await kitchens(a, b); await h.connect(); expect(await open(b, "Shopping")).toContain("list  List"); const ask = await asked(b); expect(ask).toMatchObject({ name: "Kitchen", mac: "Studio Mac" }); expect(await seen(b)).toHaveLength(2); await b.post("mac-same", { id: ask.id, same: true }); await one(h, a, b);
});
two("the same when the agent passes it on, on the Mac that made its Kitchen first", async (h, a, b) => {
  await kitchens(a, b); await h.connect(); expect(await open(a, "What to bake", { same: true })).toContain("list  List"); await one(h, a, b);
});
two("said on both at the same moment, it comes to the same", async (h, a, b) => {
  await kitchens(a, b); await h.connect(); await Promise.all([open(a, "What to bake"), open(b, "Shopping")]); const [x, y] = await Promise.all([asked(a), asked(b)]); await Promise.all([a.post("mac-same", { id: x.id, same: true }), b.post("mac-same", { id: y.id, same: true })]); await one(h, a, b);
});
/** Enough on a board that the other Mac hears of it before it comes. */
const LARGE = () => BOARD.replace("Rye", Buffer.from(crypto.getRandomValues(new Uint8Array(90_000))).toString("base64")), coming = (b: Home) => until(async () => (await b.macs()).coming.length > 0, 15_000);
two("said before the other Kitchen is here, it is put together when it comes", async (h, a, b) => {
  await kitchens(a, b, LARGE()); const go = dam(h); await b.post("mac-type", { code: await a.code() }); await coming(b); expect(await open(b, "Shopping")).toContain("list  List"); const ask = await asked(b); await b.post("mac-same", { id: ask.id, same: true }); expect(await seen(b)).toEqual([["Kitchen", ["Shopping"]]]);
  // The agent hears that the rest is on its way, although it isn't one project yet.
  expect(await open(b, "Shopping")).toContain("so don't start it again: kitchen/what-to-bake"); go(); await one(h, a, b);
});
two("the same when the agent doesn't wait and draws there first", async (h, a, b) => {
  await kitchens(a, a, LARGE()); a.dir = `${a.s.home}/kitchen`; const go = dam(h); await b.post("mac-type", { code: await a.code() }); await coming(b); b.dir = b.repo("kitchen", null); expect(await open(b, "Buns", { same: true, without: true })).toContain("kitchen/buns, version 1"); expect(await seen(b)).toHaveLength(1); go();
  const want = JSON.stringify([["Kitchen", ["Buns", "Shopping", "What to bake"]]]); await until(async () => JSON.stringify(await seen(a)) === want && JSON.stringify(await seen(b)) === want, 15_000).catch(async e => { throw new Error(`Not one: ${JSON.stringify([await seen(a), await seen(b)])}`, { cause: e }); });
});
two("a Kitchen that stays on its Mac still does after it was put together with the other one", async (h, a, b) => {
  await kitchens(b, a); await h.connect(); const mine = (await a.get("overview")).find((p: any) => p.designs[0].name === "Shopping").slug; await a.post("only-here", { ref: mine, on: true }); await until(async () => (await b.get("overview")).some((p: any) => p.only), 15_000);
  expect(await open(b, "What to bake", { same: true })).toContain("list  List"); await until(async () => (await seen(a)).length === 1 && (await seen(b)).length === 1, 15_000); for (const m of [a, b]) expect((await m.get("overview"))[0].only).toBe(true);
  expect((await a.a.call("write", { design: "kitchen/shopping", board: "secret", name: "Secret", width: 390, height: 600, html: BOARD })).error).toBeFalsy(); await a.a.call("open", { dir: a.repo("other"), design: "Shared" }); await a.a.call("write", { design: "other/shared", board: "x", name: "X", width: 390, height: 600, html: BOARD });
  // What was drawn after it is there, so this would be, too.
  await until(async () => (await b.html("other/shared/x")) !== null, 15_000); expect(await b.html("kitchen/shopping/secret")).toBeNull(); expect(await a.html("kitchen/shopping/secret")).toContain("Sourdough");
});
