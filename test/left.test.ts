/** What a phone leaves for a Mac that isn't there: it is never lost, whatever the Mac finds when it is back. */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AGAIN, Phones } from "../src/phones/phones";
import { type Design, Store } from "../src/store";
import { random, toText } from "../src/wire/bytes";
import { Phone } from "./phone";
import { Relay, until } from "./relay";

/** The Mac is in this process, so that its disk can be full. */
let home: string, s: Store, d: Design, me: number, r: Relay, mac: Phones, phone: Phone; const shut: string[] = [], AT = "loaf/order-page", WAS = AGAIN.ms, loud = console.error;
const HTML = "<h1>Loaf</h1>", draw = (board: string, design = d) => s.tx(() => s.write(design, { board, name: board, w: 390, h: 600, html: HTML } as never, null));
const start = () => { mac = new Phones({ store: s, ask: async () => { throw new Error("Nobody asks here."); }, name: () => "Studio Mac", watch: () => () => {}, changed() {} }, r.at); mac.start(); };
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
test("one that can't be saved holds up no other, and a small one after it is taken at once", async () => {
  AGAIN.ms = 60_000; const real = s.tx.bind(s); let bad = 1; s.tx = (f => (bad-- > 0 ? Promise.reject(new Error("Nothing was saved: disk I/O error")) : real(f))) as typeof s.tx;
  await leave([on("basket", "First")]); await until(() => shut.length === 1); await leave([on("basket", "Second")]); await until(() => said().length === 1); expect(said()[0]![0]).toBe("Second"); await until(() => waits() === 1); r.cut(); await until(() => said().length === 2, 4000); await until(() => waits() === 0);
}, 10_000);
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
