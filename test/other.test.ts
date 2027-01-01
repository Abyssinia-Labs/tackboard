/** What a person notices with the same boards on two Macs, from one end to the other: two real services, a relay, agents, and a real browser. */
import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { browser, hasChrome } from "./browser";
import { Agent, png } from "./helper";
import { KINDS, THINGS } from "../src/macs/things";
import { Mac, carry } from "./macs";
import { type Home, Homes } from "./pair";
import { until } from "./relay";

const DAY = 86_400_000, two = (name: string, f: (h: Homes, a: Home, b: Home) => Promise<void>, connect = true) => test.concurrent(name, async () => { const h = await Homes.up("Studio Mac", "MacBook Air"); try { await h.all[0]!.draw(); if (connect) await h.connect(); await f(h, h.all[0]!, h.all[1]!); } finally { h.r.tamper = null; await h.end(); } }, 60_000);
const one = async (m: Home, text: string): Promise<any> => { let c: any; await until(async () => (c = (await m.design()).comments.find((c: any) => c.msgs[0].text === text)), 5000); return c; };

two("without the code on a Mac one can look and comment there, and an agent draws once it has the folder", async (h, a, b) => {
  expect((await b.get("overview")).map((p: any) => [p.slug, p.name])).toEqual([["loaf", "Loaf"]]); expect(await b.html()).toContain("Sourdough"); const task = (await b.design()).sessions[0];
  const c = await b.post("comment", { board: "loaf/order-page/basket", el: "e2", text: "Bigger", to: task.id }); expect(c).toBeTruthy(); await b.post("send", { ids: [(await one(b, "Bigger")).id] }); await until(async () => (await one(a, "Bigger")).state !== "note", 5000); expect((await a.a.call("comments", { wait_seconds: 5 })).text).toContain("The person, on MacBook Air: Bigger");
  // The folder arrives later, under another name. It is the same project, and nothing is there twice.
  const dir = b.repo("bread", "https://example.com/bakery/loaf.git"), x = await new Agent(b.s.at).join(); expect((await x.call("open", { dir, design: "Order page" })).text).toContain("loaf/order-page"); expect((await x.call("write", { design: "loaf/order-page", board: "thanks", name: "Thanks", width: 390, height: 600, html: "<h1>Thank you</h1>" })).error).toBeFalsy(); await h.level(); expect(await a.html("loaf/order-page/thanks")).toContain("Thank you"); expect(await a.get("overview")).toHaveLength(1);
});
two("links are the same on both, and what was looked at on one isn't new on the other", async (h, a, b) => {
  const boards = async (m: Home) => (await m.design()).boards.map((x: any) => [x.slug, x.rev, x.seen]); const before = await boards(b); expect(before).toHaveLength(1); if (!hasChrome) return; const p = await browser(); try { await p.size(1280, 800); await p.go(`${a.s.at}/loaf/order-page/basket`); await until(async () => (await b.get("overview")).flatMap((x: any) => x.designs)[0].fresh !== 1 && JSON.stringify(await boards(b)) !== JSON.stringify(before), 8000); await h.level(); expect(await boards(b)).toEqual(await boards(a)); await p.go(`${b.s.at}/loaf/order-page/basket`); await p.until(`document.title.includes("Basket")||document.body.innerText.includes("Basket")`); expect(await p.js("location.pathname")).toBe("/loaf/order-page/basket"); await p.go(`${b.s.at}/`); await p.until(`document.querySelectorAll(".pic").length>0`); expect(await p.js(`[...document.querySelectorAll(".pic, .list")].some(e=>/\\bNew\\b/.test(e.innerText))`)).toBe(false); } finally { await p.end(); }
});
two("a built page shows its picture on both, and says on which Mac it runs", async (h, a, b) => {
  const file = join(a.dir, "basket.png"); await Bun.write(file, png(780, 1200)); const said = await a.a.call("built", { board: "loaf/order-page/basket", state: "built", text: "Follows the design.", picture: file, address: "http://localhost:3000/basket" }); expect(said.error).toBeFalsy(); await h.level(); let page: any; await until(async () => (page = (await b.design()).pages[0])?.image, 5000);
  if (!hasChrome) return; const p = await browser();
  try {
    for (const [m, link, runs] of [[a, true, false], [b, false, true]] as const) { await p.size(1280, 800); await p.go(`${m.s.at}/loaf/order-page/basket`); await p.until(`/built page/i.test(document.querySelector(".strip")?.innerText??"")`); await p.until(link ? `!!document.querySelector('.strip a[aria-label="Open the page"]')` : `document.querySelector(".strip .runs")?.innerText==="Runs on Studio Mac"`); expect(await p.js(`[!!document.querySelector('.strip a[aria-label="Open the page"]'),!!document.querySelector(".strip .runs")]`)).toEqual([link, runs]); await p.until(`[...document.images].some(i=>i.src.includes(${JSON.stringify(page.image)})&&i.naturalWidth>0)`); if (process.env.TACKBOARD_SHOTS) await p.shot(join(process.env.TACKBOARD_SHOTS, `built-${link ? "here" : "there"}.png`)); }
    expect(p.errs).toEqual([]);
  } finally { await p.end(); }
});
two("away for longer than the server keeps anything, a Mac catches up when both are awake", async (h, a, b) => {
  await b.s.kill(15); await until(async () => !(await a.macs()).macs[0].here); await a.draw("Pick-up times", "collect"); await until(() => [...h.r.held.values()].some(n => n > 500), 8000); await Bun.sleep(500); await a.s.kill(15); await h.r.later(31 * DAY); expect([...h.r.groups.values()].flatMap(g => (g.db.query("select 1 from sqlite_master where name='box'").get() ? g.db.query("select n from box").all() : []))).toEqual([]);
  // The other one sleeps, so it isn't there yet. Then both are awake.
  await b.s.up(); await Bun.sleep(400); expect((await b.get("overview")).flatMap((p: any) => p.designs)).toHaveLength(1); await a.s.up(); await h.level(); expect(await b.html("loaf/pick-up-times/collect")).toContain("Sourdough");
});
two("whoever runs the server learns no names, no designs and no words", async (h, a, b) => {
  await b.post("comment", { board: "loaf/order-page/basket", el: "e2", text: "Zimtschnecke", to: (await b.design()).sessions[0].id }); await b.post("send", { ids: [(await one(b, "Zimtschnecke")).id] }); await until(async () => (await one(a, "Zimtschnecke")).state !== "note", 5000); await b.s.kill(15); await until(async () => !(await a.macs()).macs[0].here); await a.draw("Pick-up times", "collect"); await until(() => [...h.r.held.values()].some(n => n > 500), 8000);
  const all = h.r.found(); for (const x of ["Zimtschnecke", "order-page", "Order page", "Studio Mac", "MacBook Air", "Sourdough", "Pick-up", "collect", "example.com", a.dir]) expect(all).not.toContain(x); expect(all.length).toBeGreaterThan(5000);
});
test("a newer Tackboard may share something this one doesn't know: it is kept, passed on, and shown after an update", async () => {
  const a = new Mac("Studio"), b = new Mac("Air"), c = new Mac("Mini"), all = [a, b, c], things = THINGS as Record<string, unknown>, later = ["comment", "msg"], kept = later.map(k => things[k]), names = KINDS as unknown as string[], every = [...names], update = () => { later.forEach((k, i) => { things[k] = kept[i]; }); names.splice(0, names.length, ...every); }, kinds = (m: Mac) => m.store.get<{ value: string }>("select value from shared where key='kinds'");
  try {
    for (const m of all) { await m.repo(); await m.begin(); } const d = await a.design("Order page"); await a.write(d, "Basket", "<main><h1>Loaf</h1></main>"); await a.tx(s => s.comment(d, a.at("loaf/order-page/basket").board!, { el: /<h1 data-id="([^"]+)"/.exec(a.html("loaf/order-page/basket"))![1]!, text: "Rounder", to: null, state: "note" }));
    // The two others are from before there were comments.
    const sent = a.shared.since(a.shared.me.id, 0)!; expect(sent.parts.some(p => p.kind === "comment")).toBe(true); for (const k of later) { delete things[k]; names.splice(names.indexOf(k), 1); }
    await carry(a, b); await carry(b, c); for (const m of [b, c]) { expect(m.shared.newer).toBe(true); expect(m.html("loaf/order-page/basket")).toContain("Loaf"); expect(m.store.comments(m.at("loaf/order-page").design.id)).toEqual([]); expect(kinds(m)).toBeTruthy(); }
    update(); await c.tx(s => { s.run("update shared set value=? where key='kinds'", JSON.stringify(every.filter(k => !later.includes(k)))); c.shared.learn(); }); expect(c.store.comments(c.at("loaf/order-page").design.id)).toHaveLength(1); expect(c.store.all<any>("select text from msg").map(m => m.text)).toEqual(["Rounder"]);
  } finally { update(); for (const m of all) m.end(); }
});
test.concurrent("two copies of a repository on one Mac become one project, and agents in either folder, and old links, still find it", async () => {
  const h = await Homes.up("Studio Mac", "MacBook Air"), [a, b] = h.all as [Home, Home], ask = async (dir: string, design: string) => (await (await new Agent(a.s.at).join()).call("open", { dir, design })).text, slugs = async (m: Home) => (await m.get("overview")).map((p: any) => `${p.slug} ${p.designs.length}`);
  try {
    // The same project twice, each with a design of its own. The first is kept.
    await a.draw(); const first = a.dir, second = a.repo("copy", "https://example.com/bakery/loaf.git"); await a.a.call("open", { dir: second, design: "Pick-up times" }); await a.a.call("write", { design: "copy/pick-up-times", board: "collect", name: "Collect", width: 390, height: 600, html: "<h1>Collect</h1>" }); expect((await slugs(a)).sort()).toEqual(["copy 1", "loaf 1"]);
    await h.connect(); await until(async () => (await slugs(a)).join() === "loaf 2" && (await slugs(b)).join() === "loaf 2", 15_000);
    // Nobody has a newer Tackboard.
    for (const m of [a, b]) expect((await m.macs()).old).toBe(false);
    const found = async () => { for (const dir of [second, first, second]) { expect(await ask(dir, "Pick-up times")).toContain("loaf/pick-up-times/collect  Collect"); expect(await ask(dir, "Order page")).toContain("loaf/order-page/basket"); expect(await slugs(a)).toEqual(["loaf 2"]); expect((await a.design()).project.root).toEndWith(dir.slice(dir.lastIndexOf("/"))); } };
    await found(); for (const m of [a, b]) expect((await m.design("copy/pick-up-times")).design.name).toBe("Pick-up times"); expect((await a.a.call("read", { board: "copy/pick-up-times/collect" })).text).toContain("Collect");
    // Where they became one before the folders were kept, opening the second folder is enough.
    await a.s.kill(15); const db = new Database(join(a.s.home, "boards.db")); db.exec("delete from also_in; delete from once_called"); db.run("update project set key=?", [realpathSync(join(first, ".git"))]); db.close(); await a.s.up(); await h.level(); await found(); expect((await a.design("copy/pick-up-times")).design.name).toBe("Pick-up times");
    // The same after a restart, and nothing of it is new for the other Mac.
    await a.s.kill(15); await a.s.up(); await h.level(); await found(); expect(await slugs(b)).toEqual(["loaf 2"]);
  } finally { await h.end(); }
}, 60_000);
