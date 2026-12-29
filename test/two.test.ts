/** Two versions of one thing: how they are named by what differs, and that the choice fits a small window. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { seenAt, withIds } from "../src/html";
import { type Paint, type Seen, colour, tell, tidy } from "../src/two";
import { browser, hasChrome } from "./browser";
import { Agent, Service } from "./helper";

const DARK: Paint = [43, 35, 32, 255], WHITE: Paint = [255, 255, 255, 255], GREEN: Paint = [31, 122, 74, 255], RED: Paint = [192, 57, 43, 255], NONE: Paint = [0, 0, 0, 0];
const seen = (text: string, x: Partial<NonNullable<Seen["look"]>> = {}, kind = "button"): Seen => ({ kind, lines: tidy(text), look: { back: DARK, ink: WHITE, font: 16, box: { x: 20, y: 20, w: 200, h: 40 }, ...x } });
const box = (x: number, y: number, w = 200, h = 40) => ({ box: { x, y, w, h } }), titles = (a: Seen | null, b: Seen | null) => tell(a, b).titles, looks = (a: object, b: object) => titles(seen("Order now", a), seen("Order now", b));

describe("two versions are named by what differs", () => {
  test("words by the words, from the button to the list of what was decided", () => {
    const t = tell(seen("Your pass", {}, "heading"), seen("Show this at the gate", {}, "heading"));
    expect(t).toEqual({ intro: "Two agents changed this heading at the same time.", titles: ["“Your pass”", "“Show this at the gate”"], does: ["Keep “Your pass”", "Keep “Show this at the gate”"], did: ["Kept “Your pass”.", "Kept “Show this at the gate”."], said: ["You kept “Your pass”, not “Show this at the gate”.", "You kept “Show this at the gate”, not “Your pass”."], neither: "You wanted neither “Your pass” nor “Show this at the gate”." });
    expect(titles(seen("Rye\n3.80\nAdd"), seen("Rye\n4.20\nAdd"))).toEqual(["“3.80”", "“4.20”"]); expect(tell(seen("Pay."), seen("Order.")).did).toEqual(["Kept “Pay.”", "Kept “Order.”"]);
  });
  test("long words are shortened, but never so that both say the same", () => {
    expect(titles(seen("Fresh bread every morning, baked by hand in our oven"), seen("Closed"))).toEqual(["“Fresh bread every morning, baked…”", "“Closed”"]);
    expect(titles(seen("Fresh bread every morning, baked by hand in our old oven"), seen("Fresh bread every morning, baked by hand in our new oven"))).toEqual(["“…in our old oven”", "“…in our new oven”"]);
    expect(titles(seen("Fresh bread every morning, baked by hand"), seen("Fresh bread every morning, baked by hand today"))).toEqual(["“…by hand”", "“…by hand today”"]);
    const word = "x".repeat(60); expect(titles(seen(`${word}a`), seen(`${word}b`))).toEqual(["The first", "The second"]);
  });
  test("words that only one of them has, and words in another order", () => {
    expect(tell(seen("Rye"), seen("Rye\nNew today"))).toMatchObject({ titles: ["Without “New today”", "With “New today”"], does: ["Keep the one without “New today”", "Keep the one with “New today”"] });
    expect(titles(seen("Bread\nRye\nSpelt"), seen("Bread\nSpelt\nRye"))).toEqual(["“Rye” first", "“Spelt” first"]); expect(titles(seen("Add\nAdd"), seen("Add"))).toEqual(["The first", "The second"]);
  });
  test("a colour only by a word that everybody would use, or by which is lighter", () => {
    expect(tell(seen("Order now", { back: GREEN }), seen("Order now", { back: RED }))).toMatchObject({ intro: "Two agents changed the button “Order now” at the same time.", titles: ["Green", "Red"], does: ["Keep the green one", "Keep the red one"], said: ["Of two versions of the button “Order now”, you kept the green one, not the red one.", "Of two versions of the button “Order now”, you kept the red one, not the green one."] });
    expect(looks({ back: GREEN }, { back: [120, 200, 150, 255] })).toEqual(["Darker", "Lighter"]); expect(looks({ back: GREEN }, { back: [33, 124, 74, 255] })).toEqual(["The first", "The second"]); expect(looks({ back: null }, { back: RED })).toEqual(["The first", "The second"]); expect(looks({ back: [255, 0, 0, 128] }, { back: GREEN })).toEqual(["The first", "The second"]);
    expect(looks({ back: NONE }, { back: RED })).toEqual(["No background", "Red"]); expect(looks({ ink: WHITE }, { ink: [230, 126, 34, 255] })).toEqual(["White text", "Orange text"]); expect(titles(seen("", { ink: WHITE }), seen("", { ink: RED }))).toEqual(["The first", "The second"]);
    const of = (hex: number) => colour([hex >> 16, (hex >> 8) & 255, hex & 255, 255]); expect([0xffffff, 0xfbf7f0, 0x000000, 0x808080, 0xff0000, 0xf97316, 0xffd700, 0x008000, 0x2563eb, 0x7c3aed, 0xff69b4, 0x8b4513].map(of)).toEqual(["white", "white", "black", "grey", "red", "orange", "yellow", "green", "blue", "purple", "pink", "brown"]);
    expect([0x14b8a6, 0xe6a23c, 0x14213d, 0x06b6d4].map(of)).toEqual([null, null, null, null]); // Teal or green, amber or orange: people differ.
  });
  test("size and place, when they are clear", () => {
    expect(looks({ font: 22 }, { font: 14 })).toEqual(["Larger text", "Smaller text"]); expect(looks(box(20, 20), box(20, 20, 300, 60))).toEqual(["Smaller", "Larger"]); expect(looks(box(20, 20), box(20, 20, 300))).toEqual(["Narrower", "Wider"]); expect(looks(box(20, 20, 200, 80), box(20, 20))).toEqual(["Taller", "Shorter"]);
    expect(looks(box(20, 20, 200, 80), box(20, 20, 300, 40))).toEqual(["The first", "The second"]); expect(looks(box(20, 20), box(21, 21, 201))).toEqual(["The first", "The second"]);
    expect(tell(seen("Order now", box(120, 20)), seen("Order now", box(20, 20))).does).toEqual(["Keep the one further right", "Keep the one further left"]); expect(looks(box(20, 300), box(24, 20))).toEqual(["Lower down", "Higher up"]);
  });
  test("one that was removed", () => {
    const pass = seen("Your pass", {}, "heading"), t = tell(pass, null);
    expect(t).toMatchObject({ intro: "One agent changed the heading “Your pass”, and the other removed it.", titles: ["“Your pass”", "Left out"], does: ["Keep “Your pass”", "Leave out “Your pass”"], did: ["Kept “Your pass”.", "Left out “Your pass”."], said: ["You kept “Your pass”, which the other version left out.", "You left out “Your pass”."] });
    expect(tell(null, pass).does).toEqual(["Leave out “Your pass”", "Keep “Your pass”"]); expect(tell(null, seen("", {}, "image"))).toMatchObject({ intro: "One agent changed an image, and the other removed it.", does: ["Leave out the image", "Keep the image"] }); expect(tell(seen("", {}, "part"), null).does).toEqual(["Keep this part", "Leave out this part"]);
  });
  test("the sentence reads right whatever it is about", () => {
    const intro = (a: Seen | null, b: Seen | null, o = {}) => tell(a, b, o).intro, same = (text: string, kind: string) => intro(seen(text, {}, kind), seen(text, {}, kind));
    expect([same("", "image"), same("", "part"), same("Rye\n3.80", "part"), same("Rye\n3.80", "list"), same("Rye", "text")].map(t => t.slice("Two agents changed ".length, -" at the same time.".length))).toEqual(["this image", "this part of the board", "the part with “Rye”", "the list with “Rye”", "the text “Rye”"]);
    expect(intro(seen("A"), seen("B"), { same: true })).toBe("There are two versions of this button."); expect(intro(seen("A"), null, { same: true })).toBe("One version has the button “A”, the other doesn’t."); expect(intro(seen("A"), seen("B"), { whole: true })).toBe("Two agents changed this board at the same time.");
    expect(tell(null, null, { whole: true }).said[1]).toBe("Of two versions of the board, you kept the second."); expect(tell(null, null).intro).toBe("Two agents changed this part of the board at the same time.");
  });
  test("the HTML alone tells the words, and not the look", () => {
    const d = withIds('<style>p{color:red}</style><h1 data-id="h">Your <b>pass</b></h1><div data-id="r"><span data-id="x">Rye</span><b data-id="y">3.80</b></div><!-- <p>no</p> --><img data-id="i" alt="A loaf">', 1);
    expect(seenAt(d, "h")).toMatchObject({ kind: "heading", lines: ["Your pass"], look: null }); expect(seenAt(d, "x")).toMatchObject({ kind: "text", lines: ["Rye"] }); expect(seenAt(d, "r")!.kind).toBe("part"); expect(seenAt(d, "i")).toMatchObject({ kind: "image", lines: [] }); expect(seenAt(d, "gone")).toBeNull(); expect(seenAt(d, null)!.lines[0]).toBe("Your pass");
  });
});

let s: Service, b: Awaited<ReturnType<typeof browser>>, one: Agent, two: Agent;
beforeAll(async () => {
  if (!hasChrome) return; [s, b] = await Promise.all([Service.start(), browser()]); one = await new Agent(s.at).join(); two = await new Agent(s.at, "codex", "t-1").join();
  const dir = join(s.home, "work", "loaf"); mkdirSync(dir, { recursive: true }); for (const a of [one, two]) await a.call("open", { dir, design: "Pass" });
}, 30_000);
afterAll(async () => { await Promise.all([s?.end(), b?.end()]); });
const HTML = (h: number) => `<style>*{margin:0}body{font:16px system-ui;padding:24px}button{display:block;width:100%;padding:14px;border:0;background:#222;color:#fff}</style><h1 data-id="t">Pick up your loaf</h1><p data-id="p">Show this at the counter.</p><i data-id="dot" style="display:block;width:60px;height:60px;background:#e6a23c"></i><div style="height:${h}px"></div><button data-id="b">Order now</button>`;
async function clash(board: string, x: object, y: object, w = 390, h = 844, gap = 20) {
  const go = async (a: Agent, n: string, args: object) => { const r = await a.call(n, args); if (r.error) throw new Error(r.text); };
  await go(one, "write", { design: "loaf/pass", board, html: HTML(gap), width: w, height: h }); await go(one, "edit", { board: `loaf/pass/${board}`, base: 1, edits: [x] }); await go(two, "edit", { board: `loaf/pass/${board}`, base: 1, edits: [y] });
}
const words = (sel: string) => b.js(`[...document.querySelectorAll(${JSON.stringify(sel)})].map(e=>e.innerText.replace(/\\s+/g," ").trim())`) as Promise<string[]>;
const open = async (board: string) => { await b.go(`${s.at}/loaf/pass/${board}`); await b.until(`(e=>!!e&&getComputedStyle(e).visibility==="visible")(document.querySelector(".tile em"))`); await b.js(`document.activeElement.blur(),new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(ok,60))))`); };
/** What is above the bar at the bottom and below the one at the top, on the screen as it is. */
const inSight = (sel: string) => b.js(`(bar=>[...document.querySelectorAll(${JSON.stringify(sel)})].every(e=>{const r=e.getBoundingClientRect(),end=document.querySelector(".strip").getBoundingClientRect().top;return r.height>0&&r.top>=bar&&r.bottom<=end+.5&&r.right<=innerWidth}))(document.querySelector(".bar").getBoundingClientRect().bottom)`);

test.if(hasChrome)("what the page names, says and lists is the same, for words, a colour, a place and something removed", async () => {
  await b.size(1440, 900);
  for (const [name, x, y, title, does, said] of [
    ["words", { el: "t", text: "Your pass" }, { el: "t", text: "Show this at the gate" }, ["“Your pass” Claude Code", "“Show this at the gate” Codex"], "Keep “Show this at the gate”", "You kept “Show this at the gate”, not “Your pass”. By Codex"],
    ["colour", { el: "b", style: { background: "hsl(150 60% 30%)" } }, { el: "b", style: { background: "#c0392b" } }, ["Green Claude Code", "Red Codex"], "Keep the red one", "Of two versions of the button “Order now”, you kept the red one, not the green one. By Codex"],
    ["place", { el: "dot", style: { "margin-left": "20px" } }, { el: "dot", style: { "margin-left": "200px" } }, ["Further left Claude Code", "Further right Codex"], "Keep the one further right", "Of two versions of a part of the board, you kept the one further right, not the one further left. By Codex"],
    ["gone", { el: "t", text: "Your pass" }, { el: "t", remove: true }, ["“Your pass” Claude Code", "Left out Codex"], "Leave out “Your pass”", "You left out “Your pass”. By Codex"],
  ] as const) {
    await clash(name, x, y); await open(name); expect(await words(".tile em")).toEqual([...title]); await b.key("2"); await b.until(`document.querySelector("[data-enter]").innerText.startsWith(${JSON.stringify(does)})`);
    await b.key("Enter"); await b.until(`!!document.querySelector(".slip.note")`); expect((await words(".slip.note p"))[0]).toBe(`${does.replace(/^Keep/, "Kept").replace(/^Leave/, "Left")}.`);
    await b.until(`!!document.querySelector(".decided .fold")`); await b.js(`document.querySelector(".decided .fold").click()`); await b.until(`!!document.querySelector(".decided article")`); expect((await words(".decided article"))[0]).toStartWith(said);
  }
  expect(b.errs).toEqual([]);
}, 40_000);

test.if(hasChrome)("in a small window both versions and the buttons are in sight at once, with what differs on the board above them", async () => {
  await clash("phone", { el: "t", text: "Your pass" }, { el: "t", text: "Show this at the gate" }); await clash("wide", { el: "b", text: "Pay" }, { el: "b", text: "Order and pay" }, 1440, 900); await clash("long", { el: "b", text: "Pay" }, { el: "b", text: "Order and pay" }, 1440, 2600, 2200);
  for (const [w, h] of [[760, 900], [390, 844]] as const) for (const name of ["phone", "wide", "long"]) {
    await b.size(w, h); await open(name); for (const side of ["1", "2"]) {
      await b.key(side); await b.until(`document.querySelectorAll(".tile")[${Number(side) - 1}].getAttribute("aria-pressed")==="true"&&!!document.querySelector(".stage > .mark")`); await Bun.sleep(60);
      expect([w, name, side, await inSight(".tile, .choice .btn"), await inSight(".stage > .mark")]).toEqual([w, name, side, true, true]);
      expect(await b.js(`document.querySelector(".stage > .mark").getBoundingClientRect().bottom <= document.querySelector(".choice").getBoundingClientRect().top + 1`)).toBe(true);
    }
  }
  expect(b.errs).toEqual([]);
}, 40_000);
