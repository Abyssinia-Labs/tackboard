/** What isn't as it was drawn on a built page: comparing the pictures, the agent's own list, and how both are shown. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { type Page, differLine, faceLine } from "../src/ui/built";
import { type Line, besides } from "../src/ui/compare";
import { differ, empty, moved } from "../src/ui/differ";
import { pairOf } from "../src/ui/layout";
import type { View } from "../src/ui/lib";
import { browser, hasChrome } from "./browser";
import { Agent, Service, png } from "./helper";

type Rect = [x: number, y: number, w: number, h: number, grey: number];
/** A white picture with grey boxes on it. */
function draw(w: number, h: number, ...rs: Rect[]) { const data = new Uint8ClampedArray(w * h * 4).fill(255); for (const [x, y, rw, rh, g] of rs) for (let j = y; j < y + rh; j++) for (let i = x; i < x + rw; i++) data.fill(g, (j * w + i) * 4, (j * w + i) * 4 + 3); return { data, width: w, height: h }; }
/** Enough on the page that one thing on it is a detail. */
const page: Rect[] = [[20, 20, 120, 40, 60], [20, 100, 360, 80, 120], [20, 200, 360, 80, 90]];

describe("comparing two pictures", () => {
  const a = draw(400, 300, ...page);
  test("the same, or a pixel off with softer edges, is no difference", () => { expect(differ(a, a)).toEqual([]); expect(differ(a, draw(400, 300, ...page.map(([x, y, w, h, g]) => [x + 1, y, w, h, g + 20] as Rect)))).toEqual([]); });
  test("a thing that differs is one place", () => { const [at, ...more] = differ(a, draw(400, 300, ...page, [250, 30, 60, 20, 0]))!; expect(more).toEqual([]); expect(at!.x).toBeGreaterThanOrEqual(240); expect(at!.x + at!.w).toBeLessThanOrEqual(320); expect(at!.y).toBeGreaterThanOrEqual(24); expect(at!.y + at!.h).toBeLessThanOrEqual(56); });
  test("a page laid out differently has no list of places", () => expect(differ(a, draw(400, 300, [200, 10, 150, 60, 30], [40, 90, 100, 200, 200], [160, 120, 200, 60, 20]))).toBeNull());
  test("a picture that ends early is compared as far as it goes", () => expect(differ(a, draw(400, 190, ...page.slice(0, 2)))).toEqual([]));
  test("what only made room for something is the same thing, and what became smaller isn't", () => {
    const at = { x: 15, y: 15, w: 130, h: 50 }; expect(moved(a, draw(400, 300, [32, 20, 120, 40, 60]), at)).toBe(true); expect(moved(a, draw(400, 300, [20, 20, 90, 40, 60]), at)).toBe(false); expect(moved(a, draw(400, 300, [70, 20, 120, 40, 60]), at)).toBe(false);
  });
  test("an empty place", () => { expect(empty(a, { x: 200, y: 10, w: 100, h: 50 })).toBe(true); expect(empty(a, { x: 100, y: 10, w: 100, h: 50 })).toBe(false); });
});

describe("the list", () => {
  const line = (x: number, w = 40): Line => ({ what: `at ${x}`, why: null, design: { x, y: 0, w, h: 20 }, built: { x, y: 0, w, h: 20 } }), bare: Line = { what: "The font", why: null, design: null, built: null };
  test("what the agent said isn't held against it", () => { expect(besides([line(0)], [line(4), line(200)]).map(l => l.what)).toEqual(["at 200"]); expect(besides([], [line(4)])).toHaveLength(1); });
  test("nor is anything when it named something without a place", () => expect(besides([bare], [line(4)])).toEqual([]));
  test("says how many things differ, and whether it looked", () => {
    expect([differLine(2, 0), differLine(0, 1), differLine(12, 0), differLine(1, null)]).toEqual(["Two things differ from the design:", "One thing differs from the design:", "12 things differ from the design:", "One thing differs from the design:"]);
    expect([differLine(0, 0), differLine(0, null), differLine(0, undefined)]).toEqual(["It looks the same as the design.", "It says nothing differs from the design.", "It says nothing differs from the design."]);
  });
});
test("the words beside the switch say what you see, whose it is and from when", () => {
  const v = { sessions: [{ id: 7, harness: "claude", task: null, folder: null }] } as unknown as View, at = new Date(); at.setHours(0, 0, 1, 0); const p = { to_session: 7, built_at: at.getTime(), now: true, sample: false } as Page, all = (...x: Parameters<typeof faceLine>) => faceLine(...x).join("");
  expect(all(v, "design", { by: 7 }, p)).toBe("The design Claude Code drew, before it was built"); expect(all(v, "design", { by: 7 }, { ...p, now: false })).toBe("The design Claude Code drew, changed since it was built"); expect(all(v, "design", { by: null }, p)).toBe("The design, before it was built");
  expect(all(v, "built", { by: 7 }, p)).toMatch(/^The built page, a picture Claude Code took today at \d/); expect(all(v, "built", { by: 7 }, { ...p, sample: true })).toMatch(/^The built page with sample data\. A picture Claude Code took today/);
  expect(all(v, "built", { by: 7 }, p, true)).toBe("The built page, a picture from today"); expect(all(v, "built", { by: 7 }, { ...p, sample: true }, true)).toBe("The built page with sample data");
});
test("both stand side by side only where neither gets smaller than it is", () => {
  const b = { w: 1280, h: 800 }; expect(pairOf(b, 1120, 860)).toBe(0); expect(pairOf(b, 2583, 900)).toBe(0); expect(pairOf(b, 2584, 832)).toBe(1); expect(pairOf(b, 2584, 831)).toBe(0); expect(pairOf(b, 3104, 1346)).toBeCloseTo(1.2031, 3); expect(pairOf({ w: 390, h: 844 }, 3104, 1346)).toBe(1.2487179487179487);
});

const shop = (o: { basket?: string; note?: number } = {}) => `<main style="box-sizing:border-box;width:1000px;height:640px;padding:40px;background:#fbf7f0;color:#2b2320;font:18px/28px system-ui"><button style="float:right;border:0;padding:12px 24px;font:600 16px/24px system-ui;background:#2b2320;color:#fff;${o.basket ?? "border-radius:24px"}">Basket</button><h1 style="margin:0 0 8px">Loaf</h1><p style="margin:0 0 24px;height:28px;font-size:${o.note ?? 20}px">Order before ten, ready at noon</p>${["Country sourdough", "Rye with seeds", "Oat rolls"].map(n => `<section style="margin:0 0 16px;padding:20px;height:84px;background:#fff;border:1px solid #cbbfae"><strong>${n}</strong><p style="margin:0">Baked this morning</p></section>`).join("")}</main>`;
let s: Service, a: Agent, b: Awaited<ReturnType<typeof browser>>, work: string, made = 0;
beforeAll(async () => { [s, b] = await Promise.all([Service.start(), hasChrome ? browser() : undefined!]); a = await new Agent(s.at).join(); work = join(s.home, "work", "loaf"); mkdirSync(work, { recursive: true }); await Bun.write(join(work, "flat.png"), png(1000, 640)); if (hasChrome) { await b.cdp("Emulation.setFocusEmulationEnabled", { enabled: true }); await b.size(1000, 640); for (const [name, html] of [["page", shop({ basket: "border-radius:2px", note: 14 })], ["alike", shop()], ["other", `<body style="margin:0;background:#fff"><div style="margin:200px;height:300px;background:#246"></div></body>`]] as const) { await b.js(`document.documentElement.innerHTML=${JSON.stringify(`<body style="margin:0">${html}</body>`)}`); await b.shot(join(work, `${name}.png`)); } } });
afterAll(async () => { await Promise.all([s?.end(), b?.end()]); });
const call = async (name: string, args: object) => { const r = await a.call(name, args); if (r.error) throw new Error(r.text); return r.text; }, api = (ref: string) => fetch(`${s.at}/api/design?ref=${ref}`).then(r => r.json()) as Promise<any>;
const start = async () => { const ref = `loaf/shop-${++made}`; await call("open", { dir: work, design: `Shop ${made}` }); await call("write", { design: ref, board: "Menu", html: shop(), width: 1000, height: 640 }); return { ref, board: `${ref}/menu`, basket: /<button[^>]*data-id="(e\d+)"/.exec(await call("read", { board: `${ref}/menu` }))![1]! }; };
const built = (board: string, x: object = {}) => call("built", { board, state: "built", picture: join(work, "flat.png"), ...x });

test("an agent lists what differs, each with its place, and says when the data is made up", async () => {
  const { ref, board, basket } = await start(), differs = [{ what: "Basket button is squarer.", why: " Your app’s own button ", el: basket }, { what: "A search field", area: { x: 10, y: 10, w: 200, h: 40 } }];
  expect(await built(board, { differs, sample: true })).not.toContain("Next time"); const p = (await api(ref)).pages[0]; expect(p).toMatchObject({ sample: true, differs: [{ what: "Basket button is squarer", why: "Your app’s own button", el: basket }, { what: "A search field", area: { x: 10, y: 10, w: 200, h: 40 } }], talk: [{ built: true, text: "" }] });
  for (const [x, says] of [[{ differs: [{ what: "Gone", el: "e999" }] }, "has no element e999"], [{ differs: [{ what: " " }] }, "says what is different"], [{ differs: [{ what: "Off", area: { x: 900, y: 0, w: 300, h: 10 } }] }, "isn't on the page"], [{}, "or send [] if nothing differs"]] as const) await expect(built(board, x)).rejects.toThrow(says);
  await expect(call("built", { board, state: "question", text: "Who?", differs: [] })).rejects.toThrow("go with state built"); expect((await api(ref)).pages[0].differs).toHaveLength(2);
  // One that only tells it in words is understood as before, and hears of the list.
  expect(await built(board, { text: "The rest follows the design." })).toContain("Next time list what differs"); expect((await api(ref)).pages[0]).toMatchObject({ differs: null, sample: false });
});
test("a new picture for a comment can bring a new list, and keeps the old one otherwise", async () => {
  const { ref, board, basket } = await start(); await built(board, { differs: [{ what: "Basket button is squarer", el: basket }] }); const say = async (n: number) => { await fetch(`${s.at}/api/comment`, { method: "POST", body: JSON.stringify({ board, rect: { x: 0, y: 0, w: 1000, h: 640 }, text: "Round, please", to: (await api(ref)).sessions[0].id, send: true, built: { name: "The whole page" } }) }); await call("comments", {}); return `${ref}#c${n}`; };
  await expect(call("answer", { comment: await say(1), state: "done", text: "Round now.", differs: [] })).rejects.toThrow("new picture"); await call("answer", { comment: `${ref}#c1`, state: "done", text: "Round now.", picture: join(work, "flat.png") }); expect((await api(ref)).pages[0].differs).toHaveLength(1);
  await call("answer", { comment: await say(2), state: "done", text: "Round now.", picture: join(work, "flat.png"), differs: [] }); expect((await api(ref)).pages[0].differs).toEqual([]);
});

const text = async (sel: string) => (await b.js(`document.querySelector(${JSON.stringify(sel)})?.innerText??""`) as string).replace(/\s+/g, " ").trim(), says = (sel: string, t: string) => b.until(`(document.querySelector(${JSON.stringify(sel)})?.innerText??"").replace(/\\s+/g," ").includes(${JSON.stringify(t)})`);
const pressed = () => b.js(`document.querySelector(".look [aria-pressed=true]")?.innerText.trim()`), marks = (sel: string) => b.js(`document.querySelectorAll(${JSON.stringify(`${sel} > .mark`)}).length`);
test.if(hasChrome)("the card has what the agent said and what it didn't, and shows each place", async () => {
  const { ref, board, basket } = await start(); await built(board, { differs: [{ what: "Basket button is squarer", why: "Your app’s own button", el: basket }], picture: join(work, "page.png"), address: "http://localhost:3000/menu" }); await b.size(1440, 900); await b.go(`${s.at}/${board}`);
  await says(".card", "Two things differ from the design:"); const card = await text(".card"); expect(card).toContain("Basket button is squarer Your app’s own button"); expect(card).toContain("“Order before ten, ready at noon” looks different Claude Code didn’t mention this"); expect(await b.js(`document.querySelectorAll(".diffs li").length`)).toBe(2);
  expect(await pressed()).toBe("Built page"); expect(await text(".strip p")).toMatch(/^The built page, a picture Claude Code took today at .* Click it to comment$/); expect(await text(".strip a")).toBe("Open the page");
  await b.js(`document.querySelectorAll(".diffs button")[1].focus()`); await b.until(`document.querySelectorAll(".stage > .mark.hot").length===1`);
  // Around all of the words and no wider, though their line goes on to the edge of the page.
  const m = await b.js(`(([m,s])=>({x:(m.x-s.x)/s.width*1000,w:m.width/s.width*1000}))([".stage > .mark",".stage"].map(x=>document.querySelector(x).getBoundingClientRect()))`); expect(m.x).toBeGreaterThan(30); expect(m.x).toBeLessThanOrEqual(40); expect(m.w).toBeLessThan(420); await b.js(`document.activeElement.blur()`); await b.until(`!document.querySelector(".stage > .mark")`);
  await b.key("b"); await says(".strip p", "The design Claude Code drew, before it was built"); await b.js(`document.querySelectorAll(".diffs button")[0].focus()`); await b.until(`document.querySelectorAll(".stage > .mark.hot").length===1`); expect(b.errs).toEqual([]);
  await b.js(`document.activeElement.blur()`); await b.key("Enter"); await b.until(`!document.querySelector(".card .does")`); expect(await b.js(`document.querySelectorAll(".look button").length`)).toBe(2); expect((await api(ref)).pages[0].state).toBe("kept");
}, 40_000);
test.if(hasChrome)("a page that is the same says so, one laid out differently too, and neither gets a made-up list", async () => {
  const one = await start(), two = await start(); await built(one.board, { differs: [], picture: join(work, "alike.png") }); await built(two.board, { differs: [], sample: true, picture: join(work, "other.png") }); await b.size(1440, 900);
  await b.go(`${s.at}/${one.board}`); await says(".card", "It looks the same as the design."); expect(await b.js(`!document.querySelector(".diffs")`)).toBe(true);
  await b.go(`${s.at}/${two.board}`); await says(".card", "laid out too differently from the design"); const card = await text(".card"); expect(card).toContain("built this page. It says nothing differs"); expect(card).toContain("The picture shows sample data, not your signed-in app."); expect(await text(".strip p")).toStartWith("The built page with sample data. A picture"); expect(b.errs).toEqual([]);
}, 40_000);
test.if(hasChrome)("on a wide screen both stand side by side, and B shows one at a time", async () => {
  const { board, basket } = await start(); await built(board, { differs: [{ what: "Basket button is squarer", el: basket }], picture: join(work, "page.png") }); await b.size(3440, 1440); await b.go(`${s.at}/${board}`); await b.until(`!!document.querySelector(".twin iframe")`); await says(".card", "Two things"); expect(await pressed()).toBe("Both");
  const at = await b.js(`(([t,s])=>({gap:s.x-t.right,same:t.width===s.width&&t.y===s.y,k:s.width/1000,left:t.x,right:innerWidth-s.right}))([".twin",".stage"].map(x=>document.querySelector(x).getBoundingClientRect()))`); expect(at).toMatchObject({ gap: 24, same: true }); expect(at.k).toBeGreaterThanOrEqual(1); expect(at.left).toBeGreaterThan(288); expect(at.right).toBeGreaterThanOrEqual(0);
  expect(await text(".twin .cap")).toBe("The design Claude Code drew"); expect(await text(".stage > .cap")).toStartWith("The built page, a picture"); await b.js(`document.querySelector(".diffs button").focus()`); await b.until(`!!document.querySelector(".twin > .mark")`); expect([await marks(".twin"), await marks(".stage")]).toEqual([1, 1]); await b.js(`document.activeElement.blur()`);
  await b.key("b"); await b.until(`!document.querySelector(".twin")`); expect(await pressed()).toContain("Design"); await b.key("b"); await b.until(`!!document.querySelector(".real.on")`); expect(await pressed()).toBe("Built page"); await b.js(`document.querySelector(".look button").click()`); await b.until(`!!document.querySelector(".twin")`);
  // A click on the design shows it alone, one on the page starts a comment there.
  const r = await b.js(`(r=>({x:r.x,y:r.y,k:r.width/1000}))(document.querySelector(".stage").getBoundingClientRect())`); await b.mouse(r.x + 900 * r.k, r.y + 64 * r.k); await b.until(`!!document.querySelector(".pop")`); expect(await text(".pop .top")).toContain("Basket"); expect(await pressed()).toBe("Both"); await b.key("Escape"); await b.until(`!document.querySelector(".pop")`);
  await b.js(`document.querySelector(".twin > button").click()`); await b.until(`!document.querySelector(".twin")`); expect(await pressed()).toContain("Design"); await b.size(1440, 900); await b.until(`document.querySelectorAll(".look button").length===2`); expect(b.errs).toEqual([]);
}, 40_000);
