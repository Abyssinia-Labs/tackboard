/** What a phone leaves for a Mac that isn't there: it is never lost, whatever the Mac finds when it is back. */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hub } from "../src/hub";
import { AGAIN, Phones } from "../src/phones/phones";
import { type Design, Store } from "../src/store";
import { random, toText } from "../src/wire/bytes";
import { Phone, Studio } from "./phone";
import { Relay, until } from "./relay";
import { Shared } from "../src/macs/shared";
import { Numbers } from "../src/phones/numbers";

/** The Mac is in this process, so that its disk can be full. */
let home: string, s: Store, d: Design, me: number, r: Relay, mac: Phones, phone: Phone; const shut: string[] = [], AT = "loaf/order-page", WAS = AGAIN.ms, loud = console.error;
const HTML = "<h1>Loaf</h1>", draw = (board: string, design = d) => s.tx(() => s.write(design, { board, name: board, w: 390, h: 600, html: HTML } as never, null));
const start = () => { mac = new Phones({ store: s, numbers: new Numbers(s, new Shared(s, "Studio Mac")), ask: async () => { throw new Error("Nobody asks here."); }, name: () => "Studio Mac", watch: () => () => {}, changed() {} }, new Hub(r.at)); mac.start(); };
beforeEach(async () => {
  console.error = (e: unknown) => { shut.push(String(e)); }; home = mkdtempSync(join(tmpdir(), "tackboard-left-")); s = new Store(home); d = await s.tx(() => s.design(s.project("/k", "loaf").id, "Order page")); me = (await s.tx(() => s.session("claude", "one"))).id; await draw("basket"); await draw("menu");
  r = new Relay(); start(); await mac.invite(); let url: string | null = null; await until(() => (url = mac.view().code?.url ?? null)); phone = await Phone.with(r.at, url!); mac.cancel();
});
afterEach(async () => { console.error = loud; shut.length = 0; AGAIN.ms = WAS; phone.end(); mac.stop(); await r.stop(); s.close(); rmSync(home, { recursive: true, force: true }); });

/** Really full: the store may not grow, and says what it says then. */
const full = (on: boolean) => { const n = (s.db.query("pragma page_count").get() as { page_count: number }).page_count; s.db.exec(`pragma max_page_count=${on ? n : 1_000_000}`); };
/** Long enough that it needs room. */
const LONG = `Rounder. ${"Like the buns. ".repeat(1200)}`.trim();
const leave = (say: object[], more: object = {}, id?: string) => phone.guest.leave({ at: Date.now(), ref: AT, say, send: [], to: me, ...more }, id), on = (board: string, text: string, more: object = {}) => ({ board: `${AT}/${board}`, el: "e1", text, once: toText(random(16)), ...more });
/** How much the relay still keeps. */
const waits = () => [...r.groups.values()].reduce((n, g) => n + (g.db.query("select count(*) n from mail").get() as { n: number }).n, 0), said = (of = d) => s.view(of).comments.map(c => [c.msgs[0]!.text, c.state]);
const words = () => mac.view().unplaced.map(({ about, why, text, from }) => [about, why, text, from]);

test("when the Mac can't save a comment the relay keeps it, and it is taken once there is room, without a new line", async () => {
  AGAIN.ms = 40; full(true); const calls = r.calls; await leave([on("basket", LONG)]); await until(() => shut.length > 1); expect(shut[0]).toContain("Nothing was saved"); expect(waits()).toBe(1); expect(said()).toEqual([]);
  full(false); await until(() => said().length === 1); expect(said()).toEqual([[LONG, "sent"]]); await until(() => waits() === 0); await Bun.sleep(150); expect(said()).toHaveLength(1); expect(r.calls).toBe(calls);
});
test("it also comes again with the next line, and to a Mac that was started again", async () => {
  AGAIN.ms = 60_000; full(true); await leave([on("basket", LONG)]); await until(() => shut.length === 1); full(false); r.cut(); await until(() => said().length === 1, 4000); await until(() => waits() === 0);
  full(true); await leave([on("menu", `${LONG} Again.`)]); await until(() => shut.length === 2); mac.stop(); full(false); expect(waits()).toBe(1); start(); await until(() => said().length === 2, 4000); await until(() => waits() === 0);
}, 15_000);
/** Fails while `bad` says so of what is being saved, as a full disk does for one and not for another. */
const failing = (bad: () => boolean) => { const real = s.tx.bind(s); s.tx = (f => (bad() ? Promise.reject(new Error("Nothing was saved: disk I/O error")) : real(f))) as typeof s.tx; };
const texts = () => s.all<{ text: string }>("select text from msg order by id").map(m => m.text.split(" ").slice(0, 2).join(" ")), numbers = (n: number) => Array.from({ length: n }, (_, i) => `Number ${i}`);
/** The first is the longest to unlock, so it would be the last if they were opened at the same time. */
const long = (t: string, i: number) => (i % 4 ? t : `${t} ${"and more ".repeat(1500)}`);

test("a later one from the same phone waits for one that couldn't be saved, and another phone's doesn't", async () => {
  AGAIN.ms = 150; let bad = 1; failing(() => bad-- > 0); await leave([on("basket", "First")]); await until(() => shut.length === 1);
  await mac.invite(); let url: string | null = null; await until(() => (url = mac.view().code?.url ?? null)); const other = await Phone.with(r.at, url!, { name: "iPad" }); bad = 0; AGAIN.ms = 60_000;
  try {
    await until(() => said().length === 1); bad = 1; await leave([on("basket", "Second")]); await until(() => shut.length === 2); await leave([on("basket", "Third")]); await leave([on("basket", "Fourth")]);
    await other.guest.leave({ at: Date.now(), ref: AT, say: [on("menu", "From the iPad")], send: [], to: me }); await until(() => texts().length === 2); expect(texts()).toEqual(["First", "From the"]); await until(() => waits() === 3); expect(shut).toHaveLength(2);
    r.cut(); await until(() => texts().length === 5, 5000); expect(texts().slice(2)).toEqual(["Second", "Third", "Fourth"]); await until(() => waits() === 0);
  } finally { other.end(); }
}, 15_000);
test("the ones that waited are tried again in the order they were written, and one that never can be saved doesn't stop them for good", async () => {
  AGAIN.ms = 10; let bad = true; failing(() => bad); for (const t of ["One", "Two", "Three"]) await leave([on("basket", t)]); await until(() => shut.length > 1); bad = false; await until(() => texts().length === 3); expect(texts()).toEqual(["One", "Two", "Three"]); await until(() => waits() === 0);
  // Only the first of these can't be saved, however often it is tried.
  const one = s.comment.bind(s); s.comment = ((d: never, b: never, c: { text: string }) => { if (c.text === "Never") throw new TypeError("It can't be saved."); return one(d, b, c as never); }) as never; const n = shut.length;
  await leave([on("basket", "Never")]); await leave([on("basket", "Later")]); await until(() => texts().length === 4, 4000); expect(texts().at(-1)).toBe("Later"); expect(shut.length - n).toBeGreaterThanOrEqual(5); await until(() => waits() === 1); s.comment = one; await until(() => texts().at(-1) === "Never", 6000); await until(() => waits() === 0);
}, 20_000);
test("what a phone leaves while the Mac is there is taken in the order it was written", async () => {
  // Every other one takes longer to open than it takes the next to arrive.
  const book = (mac as unknown as { book: { key(): Promise<unknown> } }).book, key = book.key.bind(book); let n = 0; book.key = async () => { if (n++ % 2 === 0) await Bun.sleep(15); return key(); };
  const all = numbers(40); for (const [i, t] of all.entries()) await leave([on("basket", long(t, i))]); await until(() => texts().length === 40, 5000); expect(texts()).toEqual(all); await until(() => waits() === 0);
}, 15_000);
test("so is what waited for a Mac that wakes up to it", async () => {
  mac.stop(); const all = numbers(40); for (const [i, t] of all.entries()) await leave([on("basket", long(t, i))]); await until(() => waits() === 40); start(); await until(() => texts().length === 40, 5000); expect(texts()).toEqual(all); expect(s.view(d).comments.map(c => c.n).sort((a, b) => a - b)).toEqual(all.map((_, i) => i + 1)); await until(() => waits() === 0);
}, 15_000);
test("the relay may forget what was here before, what is too old, and what doesn't open", async () => {
  const id = toText(random(16)), one = [on("basket", "Once")]; await leave(one, {}, id); await until(() => said().length === 1 && waits() === 0); await leave(one, {}, id); await leave(one); await leave([on("basket", "Too old")], { at: Date.now() - 40 * 864e5 }); await until(() => waits() === 0); expect(said()).toHaveLength(1);
  let bent = 0; r.tamper = b => { if (b[1] !== 2) return [b]; const x = b.slice(); x[x.length - 3]! ^= 1; bent++; return [x]; }; await leave([on("basket", "Altered")]); await until(() => bent > 0 && waits() === 0); expect(said()).toHaveLength(1); expect(shut).toEqual([]); expect(words()).toEqual([]);
});
test("a comment goes along with a board that is in another design by now, and is sent there", async () => {
  await s.tx(() => s.move(`${AT}/basket`, { name: "Checkout" })); const { design } = s.resolve("loaf/checkout"); await leave([on("basket", "On the basket"), on("menu", "On the menu")]); await until(() => waits() === 0);
  expect(said(design)).toEqual([["On the basket", "sent"]]); expect(s.view(design).comments[0]!.board_id).toBe(s.boards(design.id)[0]!.id); expect(said()).toEqual([["On the menu", "sent"]]); expect(words()).toEqual([]);
});
test("about an archived board it goes to the whole design, where it is seen", async () => {
  await s.tx(() => s.putAway(`${AT}/basket`, true)); await leave([on("basket", "Rounder")]); await until(() => waits() === 0); expect(said()).toEqual([["Rounder", "sent"]]); expect(s.view(d).comments[0]!.boards).toHaveLength(1); expect(words()).toEqual([]);
});
test("without any place its words are kept for the person, and the others are taken", async () => {
  const other = await s.tx(() => s.design(d.project_id, "Basket page")); await draw("start", other); await s.tx(() => s.putAway(AT, true));
  await leave([on("basket", "Rounder"), { ...on("start", "Darker"), board: "loaf/basket-page/start" }, { board: "loaf/order-page/basket", text: "  " }]); await until(() => waits() === 0); expect(said(other)).toEqual([["Darker", "sent"]]); expect(words()).toEqual([["Order page", "archived", "Rounder", "iPhone"]]);
  await leave([on("start", "Nowhere", { board: "cafe/menu/start" })], { ref: "cafe/menu" }); await until(() => waits() === 0); expect(words().at(-1)).toEqual(["cafe/menu", "gone", "Nowhere", "iPhone"]); await s.tx(() => s.putAway("loaf/basket-page/start", true)); await leave([on("start", "Empty", { board: "loaf/basket-page/start" })], { ref: "loaf/basket-page" }); await until(() => waits() === 0); expect(words().at(-1)).toEqual(["Basket page", "empty", "Empty", "iPhone"]);
  mac.stop(); start(); expect(words()).toHaveLength(3); for (const u of mac.view().unplaced) mac.seenUnplaced(u.id); expect(words()).toEqual([]);
});
/** What a phone does while the Mac is there, and the Mac's answer never reaches it. */
const taken = async (text: string) => { const x = await Studio.up(); const p = await x.connect(), once = toText(random(16)), say = { board: `${x.at}/basket`, el: "e1", text, once }; await p.ask("comment", { ...say, to: null, send: false }); const v = await x.get(`design?ref=${x.at}`), id = v.comments[0].id; return { x, p, say, id, to: v.sessions[0].id as number, now: async () => (await x.get(`design?ref=${x.at}`)).comments.map((c: { id: number; state: string; msgs: { text: string }[] }) => [c.id, c.state, c.msgs[0]!.text]) }; };
test("one the Mac took just before it fell asleep is still sent, once, and other words are shown to the person", async () => {
  const t = await taken("Rounder"), leave = (text: string, to: number | null) => t.p.guest.leave({ at: Date.now(), ref: t.x.at, to: null, say: [{ ...t.say, text, to }], send: [] });
  try {
    await leave("Rounder", null); expect(await t.now()).toEqual([[t.id, "waiting", "Rounder"]]);
    await leave("Rounder", t.to); await until(async () => (await t.now())[0][1] === "sent"); /* A page from before this lets it be changed meanwhile. */ await leave("Too late", t.to); await until(async () => (await t.x.get("phones")).unplaced.length === 1); expect(await t.now()).toEqual([[t.id, "sent", "Rounder"]]); expect((await t.x.get("phones")).unplaced).toMatchObject([{ why: "late", text: "Too late" }]);
  } finally { await t.x.end(); }
}, 20_000);
test("words that were changed on the Mac meanwhile stay", async () => {
  const t = await taken("Rounder"); try { await t.x.post("draft", { id: t.id, text: "Much rounder" }); await t.p.guest.leave({ at: Date.now(), ref: t.x.at, to: null, say: [{ ...t.say, text: "Rounder", to: t.to }], send: [] }); await until(async () => (await t.now())[0][1] === "sent"); expect(await t.now()).toEqual([[t.id, "sent", "Much rounder"]]); } finally { await t.x.end(); }
}, 20_000);
test("one that came with an earlier parcel is sent by a later one", async () => {
  const c = on("basket", "Rounder"); await leave([{ ...c, to: null }], { to: null }); await until(() => said().length === 1); expect(said()).toEqual([["Rounder", "waiting"]]); await leave([c]); await until(() => said()[0]![1] === "sent"); expect(said()).toHaveLength(1);
});
