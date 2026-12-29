/** Agents that start before everything from the other Mac is here, and folders that may be the same project. */
import { expect, test } from "bun:test";
import { Agent } from "./helper";
import { BOARD, type Home, Homes } from "./pair";
import { until } from "./relay";

const two = (name: string, f: (h: Homes, a: Home, b: Home) => Promise<void>, env: Record<string, string> = {}) => test.concurrent(name, async () => { const h = await Homes.up("Studio Mac", "MacBook Air"); try { await f(h, h.all[0]!, h.all[1]!); } finally { h.r.tamper = null; await h.end(); } void env; }, 60_000);
const open = async (m: Home, design: string, more: object = {}, dir = m.dir) => { const x = await new Agent(m.s.at).join(); return (await x.call("open", { dir, design, ...more })).text; };
/** Designs with this many letters on their board, so that sending them takes a while. */
const draws = async (m: Home, n: number, size = 60_000) => { for (let i = 0; i < n; i++) { const b = new Uint8Array(size * 0.7); crypto.getRandomValues(b); await m.draw(`Design ${i}`, "one", BOARD.replace("Rye", Buffer.from(b).toString("base64"))); } };
/** Nothing large gets through until it is let go. */
const dam = (h: Homes) => { const held: Uint8Array[] = []; let shut = true; h.r.tamper = d => { if (shut && d.length > 20_000) { held.push(d); return []; } return [d]; }; return () => { shut = false; h.r.tamper = null; h.r.cut(); }; };

two("while designs are on their way, an agent hears which, and waits for the one it opens", async (h, a, b) => {
  await draws(a, 12); const go = dam(h); await b.post("mac-type", { code: await a.code() }); await until(async () => (await b.macs()).coming.length > 0, 8000).catch(async e => { throw new Error(`Nothing is coming: ${JSON.stringify([await a.macs(), await b.macs()])}`, { cause: e }); }); const { coming } = await b.macs(), last = coming.at(-1); expect(last).toMatchObject({ project: "Loaf", boards: 1, from: "Studio Mac" });
  // It waits, and nothing new is made. Once everything is here, the design opens as it is.
  expect((await b.a.call("list", {})).text).toContain(`Still on the way here from Studio Mac, so don't start them again: ${last.ref} “${last.name}”`.slice(0, 60)); const said = open(b, last.name); await Bun.sleep(1500); expect((await b.get("overview")).flatMap((p: any) => p.designs).some((d: any) => d.name === last.name && !d.boards)).toBe(false); go(); expect(await said).toContain("one  One, 390×600"); await h.level(); expect(await b.get("overview")).toHaveLength(1); expect((await b.macs()).coming).toEqual([]);
});
two("if the other Mac went to sleep in the middle, the agent is told what is missing, and the person can go on without it", async (h, a, b) => {
  await draws(a, 12); dam(h); await b.post("mac-type", { code: await a.code() }); await until(async () => (await b.macs()).coming.length > 0, 8000).catch(async e => { throw new Error(`Nothing is coming: ${JSON.stringify([await a.macs(), await b.macs()])}`, { cause: e }); }); await a.s.kill(9); await until(async () => !(await b.macs()).macs[0].here); expect((await b.macs()).macs[0].behind).toBe(true);
  const name = (await b.macs()).coming[0].name, said = await open(b, name); expect(said).toContain("Studio Mac went to sleep before it had sent everything"); expect(said).toContain(name); expect(said).toContain("without: true"); expect((await b.get("overview")).flatMap((p: any) => p.designs).some((d: any) => d.name === name)).toBe(false);
  // A new design isn't started either while something may be there already.
  expect(await open(b, "Something else")).toContain("Don't start them again"); expect(await open(b, name, { without: true })).toContain("version 1"); h.r.tamper = null; await a.s.up(); await h.level(); const ds = (await b.get("overview")).flatMap((p: any) => p.designs); expect(ds.filter((d: any) => d.name === name || d.name.startsWith(`${name} ·`)).length).toBeGreaterThan(0); expect(ds.filter((d: any) => d.boards)).toHaveLength(12);
});
two("a design whose changes wait at the relay is there when its agent opens it", async (h, a, b) => {
  await a.draw(); await h.connect(); await b.s.kill(15); await until(async () => !(await a.macs()).macs[0].here); await a.draw("Pick-up times", "collect"); await until(() => [...h.r.held.values()].some(n => n > 500)); await Bun.sleep(600); await a.s.kill(15); await b.s.up(); const said = await open(b, "Pick-up times"); expect(said).toContain("collect  Collect"); expect(said).toContain("drawn on Studio Mac");
});
two("the same repository in another folder is the same project, and another one isn't", async (h, a, b) => {
  await a.draw(); await h.connect(); const dir = b.repo("shop", "https://robin@example.com/bakery/loaf"); expect(await open(b, "Order page", {}, dir)).toContain("loaf/order-page, version 1"); expect(await open(b, "Order page", {}, b.repo("other", "git@example.com:else/loaf.git"))).toContain("other/order-page, version 1"); expect((await b.get("overview")).map((p: any) => p.name).sort()).toEqual(["Loaf", "Other"]);
});
two("without a repository the person says whether it is the same Kitchen, on the screen", async (h, a, b) => {
  a.dir = a.repo("kitchen", null); await a.a.call("open", { dir: a.dir, design: "What to bake" }); await a.a.call("write", { design: "kitchen/what-to-bake", board: "list", name: "List", width: 390, height: 600, html: BOARD }); await h.connect(); const said = open(b, "What to bake", {}, b.repo("kitchen", null));
  await until(async () => (await b.macs()).asks.length); const [ask] = (await b.macs()).asks; expect(ask).toMatchObject({ name: "Kitchen", mac: "Studio Mac", who: "claude", one: false }); expect(await b.get("overview")).toHaveLength(1); await b.post("mac-same", { id: ask.id, same: true }); expect(await said).toContain("list  List, 390×600"); expect(await b.get("overview")).toHaveLength(1); expect((await b.macs()).asks).toEqual([]);
});
two("or the agent asks in its chat, and says what the person said", async (h, a, b) => {
  a.dir = a.repo("kitchen", null); await a.a.call("open", { dir: a.dir, design: "What to bake" }); await a.a.call("write", { design: "kitchen/what-to-bake", board: "list", name: "List", width: 390, height: 600, html: BOARD }); await h.connect(); const dir = b.repo("kitchen", null); expect(await open(b, "What to bake", { same: false }, dir)).toContain("It has no boards yet"); expect((await b.get("overview")).map((p: any) => p.name)).toEqual(["Kitchen", "Kitchen"]); expect((await b.macs()).asks).toEqual([]); expect(await open(b, "What to bake", {}, dir)).toContain("It has no boards yet");
});
two("only on this Mac: nothing of the project goes over, and later all of it does", async (h, a, b) => {
  await a.draw(); await h.connect(); await a.post("only-here", { ref: "loaf", on: true }); await until(async () => (await b.get("overview"))[0].only); await a.a.call("edit", { board: "loaf/order-page/basket", base: 1, edits: [{ el: "e6", text: "Buy" }] }); await a.draw("Secret", "one"); await a.a.call("open", { dir: a.repo("other"), design: "Shared" }); await a.a.call("write", { design: "other/shared", board: "x", name: "X", width: 390, height: 600, html: BOARD });
  await until(async () => (await b.html("other/shared/x")) !== null); await h.level(); expect(await b.html()).not.toContain("Buy"); expect(await b.html("loaf/secret/one")).toBeNull(); await b.a.call("open", { dir: b.dir, design: "Order page" }); await b.a.call("edit", { board: "loaf/order-page/basket", base: 1, edits: [{ el: "e4", text: "Spelt" }] }); await h.level(); expect(await a.html()).not.toContain("Spelt");
  await a.post("only-here", { ref: "loaf", on: false }); await until(async () => (await b.html())?.includes("Buy") && (await a.html())?.includes("Spelt") && (await a.html())?.includes("Buy"), 5000); expect(await b.html("loaf/secret/one")).toContain("Rye");
});
