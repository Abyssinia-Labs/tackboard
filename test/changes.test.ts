/** What changed on a board since the person last saw it: comparing two boards, and the card that says it, in a real Chrome. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { type Fact, type Facts, type Since, changesOf, pairs, sinceOf } from "../src/ui/changes";
import { browser, hasChrome } from "./browser";
import { Agent, Service } from "./helper";

const look = (x: Record<string, string> = {}) => ({ color: "black", "background-color": "white", ...x });
/** A board as lines of [id, the one around it, tag, words, look]. */
const board = (...lines: [string, string, string, string?, Record<string, string>?][]): Facts => {
  const f: Facts = new Map([["", { up: "", tag: "body", text: "", all: "", name: () => "The whole board", look: look() } as Fact]]);
  for (const [id, up, tag, text = "", l = {}] of lines) f.set(id, { up, tag, text, all: text, name: () => (text ? `${text}${tag === "button" ? " button" : ""}` : tag), look: look(l) });
  for (const [id, up] of [...lines].reverse()) if (up) f.get(up)!.all = `${f.get(id)!.all} ${f.get(up)!.all}`.trim();
  return f;
};
const says = (a: Facts, b: Facts) => changesOf(a, b)?.map(c => `${c.what}: ${c.then}`) ?? null;
const MENU = [["m", "", "main"], ["h", "m", "h1", "Baked this morning"], ["p", "m", "p", "Order before 10"], ["b", "m", "button", "Basket"]] as [string, string, string, string][];

describe("what is different between two boards", () => {
  test("nothing, words, looks, and both at once", () => {
    expect(says(board(...MENU), board(...MENU))).toEqual([]);
    expect(says(board(...MENU), board(MENU[0]!, ["h", "m", "h1", "Warm until noon"], MENU[2]!, ["b", "m", "button", "Basket", { "background-color": "red" }]))).toEqual(["“Warm until noon”: Was “Baked this morning”", "Basket button: Looks different"]);
    expect(says(board(...MENU), board(MENU[0]!, ["h", "m", "h1", "Warm", { color: "red" }], MENU[2]!, MENU[3]!))).toEqual(["“Warm”: Was “Baked this morning”, and looks different"]);
  });
  test("new, removed, moved, and in another order", () => {
    const more = changesOf(board(...MENU), board(...MENU, ["s", "m", "section", "Bread"], ["t", "s", "p", "Rye"]))!; expect(more).toEqual([{ what: "Bread", then: "New", now: ["s"], was: [] }]);
    const less = changesOf(board(...MENU), board(MENU[0]!, MENU[1]!, MENU[2]!))!; expect(less).toEqual([{ what: "“Basket”", then: "Removed", now: ["m"], was: ["b"], gone: true }]);
    expect(says(board(...MENU), board(MENU[0]!, MENU[2]!, MENU[1]!, MENU[3]!))).toEqual(["main: In another order"]);
    expect(says(board(...MENU, ["f", "", "footer"]), board(MENU[0]!, MENU[1]!, MENU[2]!, ["f", "", "footer"], ["b", "f", "button", "Basket"]))).toEqual(["Basket button: In another place"]);
  });
  test("a look that is passed on, or is all around, is said once, and the same change to several is one", () => {
    const red = { color: "red" }; expect(says(board(...MENU), board(["m", "", "main", "", red], ["h", "m", "h1", "Baked this morning", red], ["p", "m", "p", "Order before 10", red], ["b", "m", "button", "Basket", red]))).toEqual(["main: Looks different"]);
    const cards = (bg: string) => board(["m", "", "main"], ...["Rye", "Oat", "Fig"].map(n => [n, "m", "div", n, { "background-color": bg }] as [string, string, string, string, Record<string, string>])), c = changesOf(cards("white"), cards("tan"))!;
    expect(c).toHaveLength(1); expect(c[0]).toMatchObject({ what: "Rye and 2 more", now: ["Rye", "Oat", "Fig"], was: ["Rye", "Oat", "Fig"] });
  });
  test("a board that was written again without its IDs is still compared, thing by thing", () => {
    const again = board(["e9", "", "main"], ["e10", "e9", "h1", "Warm until noon"], ["e11", "e9", "p", "Order before 10"], ["e12", "e9", "button", "Basket"], ["e13", "e9", "button", "Pay"]);
    expect([...pairs(board(...MENU), again)]).toEqual([["", ""], ["m", "e9"], ["h", "e10"], ["p", "e11"], ["b", "e12"]]); expect(says(board(...MENU), again)).toEqual(["“Warm until noon”: Was “Baked this morning”", "Pay button: New"]);
  });
  test("something else altogether isn't a list of changes", () => { expect(says(board(...MENU), board(["x", "", "table"], ["y", "x", "tr"], ["z", "y", "td", "Flour"]))).toBeNull(); });
});

test("what the person last saw stays known while the board is open, unless what needs them said it already", () => {
  const at = (rev: number, was: string | null, by = [1], id = 5) => ({ id, rev, hash: `h${rev}`, since: was === null ? null : { hash: was, by } }), saw = (x: Since | null) => x && [x.hash, x.by, x.told];
  let s = sinceOf(null, at(3, "h1"), false); expect(saw(s)).toEqual(["h1", [1], false]);
  s = sinceOf(s, at(3, null), false); expect(saw(s)).toEqual(["h1", [1], false]); // It counts as seen by now.
  s = sinceOf(s, at(4, "h3", [2]), false); expect(saw(s)).toEqual(["h1", [2, 1], false]); expect(sinceOf(s, at(4, null, [], 6), false)).toBeNull(); expect(sinceOf(s, null, false)).toBeNull();
  // A finished comment explains it. Keeping that doesn't bring the list up, but the next change does.
  s = sinceOf(s, at(4, null), true); expect(s!.told).toBe(true); s = sinceOf(s, at(4, null), false); expect(s!.told).toBe(true); expect(saw(sinceOf(s, at(5, "h4"), false))).toEqual(["h4", [1], false]); expect(sinceOf(null, at(1, null), true)).toBeNull();
});

const HTML = (o: { title?: string; basket?: string; more?: string } = {}) => `<style>body{margin:0;font:16px system-ui}main{padding:40px}button{padding:10px 16px;border:0;background:${o.basket ?? "#ddd"}}</style><main><h1>${o.title ?? "Baked this morning"}</h1><p>Order before 10.</p><button type="button">Basket</button>${o.more ?? ""}</main>`;
let s: Service, b: Awaited<ReturnType<typeof browser>>, claude: Agent, work = "", n = 0;
beforeAll(async () => { if (!hasChrome) return; [s, b] = await Promise.all([Service.start(), browser()]); work = join(s.home, "bakery"); mkdirSync(work); claude = await new Agent(s.at).join(); await b.size(1440, 900); }, 30_000);
afterAll(async () => { await b?.end(); await s?.end(); });
const post = async (p: string, x: object) => { const r = await fetch(`${s.at}/api/${p}`, { method: "POST", body: JSON.stringify(x) }); if (!r.ok) throw new Error(await r.text()); return r.json().catch(() => null); };
const view = async (ref: string) => (await fetch(`${s.at}/api/design?ref=${ref}`)).json() as any;
const call = async (name: string, x: object) => { const r = await claude.call(name, x); if (r.error) throw new Error(r.text); return r.text; };
/** As if everything had been drawn a while ago, so nobody is drawing. */
const later = () => { const db = new Database(join(s.home, "boards.db")); db.exec("pragma busy_timeout=2000; update rev set at=at-60000"); db.close(); };
/** A board the person has seen, which an agent then writes again. */
const start = async (next: string | null) => {
  const ref = `bakery/order-${++n}`; await call("open", { dir: work, design: `Order ${n}` }); await call("write", { design: ref, board: "menu", name: "Menu", width: 1000, height: 600, html: HTML() }); const id = (await view(ref)).boards[0].id;
  await post("seen", { board: id, rev: 1 }); if (next) await call("write", { design: ref, board: "menu", html: next, base: 1 }); later(); return { ref, id };
};
const card = () => b.js(`document.querySelector("[aria-label^='Changed since']")?.innerText ?? ""`);

test.if(hasChrome)("opening a board says what an agent changed on it, shows where, and stays while the board is open", async () => {
  const { ref, id } = await start(HTML({ title: "Warm until noon", basket: "#fc0", more: "<p>Closed on Monday.</p>" })); expect((await view(ref)).boards[0].since).toMatchObject({ by: [expect.any(Number)] });
  await b.go(`${s.at}/${ref}/menu`); await b.until(`document.querySelectorAll(".diffs li").length===3`); const t = await card(); expect(t).toContain("Claude Code"); expect(t).toContain("changed 3 things here since you last looked, 1 min ago."); expect(t).toContain("“Warm until noon”\nWas “Baked this morning”"); expect(t).toContain("Basket button\nLooks different"); expect(t).toContain("Closed on Monday.\nNew");
  expect(await b.js(`!document.querySelector(".card .btn.main")`)).toBe(true);
  await b.until(`fetch("/api/design?ref=${ref}").then(r=>r.json()).then(d=>d.boards[0].seen===2)`); expect(await card()).toBe(t);
  const at = (i: number) => b.js(`(r=>({x:r.x+20,y:r.y+r.height/2}))(document.querySelectorAll(".diffs button")[${i}].getBoundingClientRect())`), spot = await at(1); await b.move(spot.x, spot.y); await b.until(`!!document.querySelector(".mark.none.hot")`);
  // The outline is around the button, wherever the board stands and however large it is shown.
  expect(await b.js(`(()=>{const m=document.querySelector(".mark.none.hot").getBoundingClientRect(),f=[...document.querySelectorAll(".stage>iframe")].pop(),k=f.getBoundingClientRect().width/1000,o=f.getBoundingClientRect(),e=f.contentDocument.querySelector("button").getBoundingClientRect();return Math.abs(m.x+5-(o.x+e.x*k))<1.5&&Math.abs(m.width-10-e.width*k)<1.5&&Math.abs(m.y+5-(o.y+e.y*k))<1.5})()`)).toBe(true);
  await b.move(1200, 880); await b.until(`!document.querySelector(".mark.none.hot")`);
  await b.key("b"); await b.until(`document.querySelector(".before iframe")?.contentDocument?.body.innerText.includes("Baked this morning")`); expect(await b.js(`document.querySelector("[aria-label^='Changed since'] .seg [aria-pressed=true]").innerText`)).toContain("Before"); await b.key("b"); await b.until(`!document.querySelector(".before")`);
  // Coming back to it later, there is nothing new to say.
  await b.key("Escape"); await b.until(`!document.querySelector("[aria-label^='Changed since']")`); await b.go(`${s.at}/${ref}/menu`); await b.until(`!!document.querySelector(".stage iframe")`); await Bun.sleep(300); expect(await card()).toBe("");
  // What was taken away is shown as it was, and what no list can say is still said.
  await call("write", { design: ref, board: "menu", html: HTML({ title: "Warm until noon", basket: "#fc0" }), base: 2 }); later(); await post("seen", { board: id, rev: 2 }); await b.go(`${s.at}/${ref}/menu`); await b.until(`document.querySelectorAll(".diffs li").length===1`); expect(await card()).toContain("“Closed on Monday.”\nRemoved");
  await b.js(`document.querySelector(".diffs button").click()`); await b.until(`!!document.querySelector(".before iframe")`); await b.until(`!!document.querySelector(".mark.none.hot")`); expect(b.errs).toEqual([]);
}, 40_000);

test.if(hasChrome)("a change you asked for is told by its comment alone, a board you never saw is only new, and a page behind others sees nothing", async () => {
  const { ref } = await start(null), id = (await view(ref)).sessions[0].id, el = /data-id="(\w+)"[^>]*>Baked/.exec(await call("read", { board: `${ref}/menu` }))![1];
  await post("comment", { board: `${ref}/menu`, el, text: "Say how long it is warm", to: id, send: true }); await call("comments", {}); await call("write", { design: ref, board: "menu", html: HTML({ title: "Warm until noon" }), base: 1 }); await call("answer", { comment: `${ref}#c1`, state: "done", text: "It says so now." }); later();
  await b.go(`${s.at}/${ref}/menu`); await b.until(`document.querySelector(".card")?.innerText.includes("It says so now.")`); expect(await card()).toBe(""); await Bun.sleep(400); await b.key("Enter"); await b.until(`!document.querySelector(".card .btn.main")`); await Bun.sleep(300); expect(await card()).toBe("");
  await call("write", { design: ref, board: "pay", html: "<p>Pay</p>" }); later(); await b.go(`${s.at}/${ref}/pay`); await b.until(`!!document.querySelector(".stage iframe")`); await Bun.sleep(300); expect(await card()).toBe("");
  const hide = await b.cdp("Page.addScriptToEvaluateOnNewDocument", { source: `Object.defineProperty(document,"visibilityState",{get:()=>window.__hidden===false?"visible":"hidden"})` });
  await call("write", { design: ref, board: "menu", html: HTML({ title: "Warm until one" }), base: 2 }); later(); await b.go(`${s.at}/${ref}/menu`); await b.until(`document.querySelectorAll(".diffs li").length===1`); await Bun.sleep(1400); expect((await view(ref)).boards[0].seen).toBe(2);
  await b.js(`window.__hidden=false;document.dispatchEvent(new Event("visibilitychange"))`); await b.until(`fetch("/api/design?ref=${ref}").then(r=>r.json()).then(d=>d.boards[0].seen===3)`); await b.cdp("Page.removeScriptToEvaluateOnNewDocument", hide); expect(b.errs).toEqual([]);
}, 40_000);
