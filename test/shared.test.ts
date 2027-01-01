/** Two and three Macs with the same boards, as far as what they remember goes. */
import { afterEach, expect, test, setDefaultTimeout } from "bun:test";
import { cpSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Mac, carry, looks, loose, meet } from "./macs";

/** Some of these go through a lot, and this Mac may have more to do. */
setDefaultTimeout(30_000);

let macs: Mac[] = []; afterEach(() => { for (const m of macs) m.end(); macs = []; });
const mac = (name: string, dir?: string) => { const m = new Mac(name, dir); macs.push(m); return m; };
const BOARD = `<main style="padding:20px"><h1>Loaf</h1><ul><li>Sourdough</li><li>Rye</li></ul><button>Order</button></main>`;
const NONE = { waits: [], dirty: [], temporary: [], comments: [] };
const alike = (...ms: Mac[]) => { for (const m of ms) { expect(loose(m), m.name).toEqual(NONE); expect(looks(m), m.name).toEqual(looks(ms[0]!)); } };
/** Two Macs that share one design with one board. */
const pair = async () => { const a = mac("Studio"), b = mac("Air"), one = await a.agent(); await a.repo(); const d = await a.design("Order page"); await a.write(d, "Basket", BOARD, one.id); await b.repo(); await a.begin(); await b.begin(); await meet(a, b); return { a, b, d, e: b.at("loaf/order-page").design, one }; };
const el = (m: Mac, has: string, ref = "loaf/order-page/basket") => { const d = m.store.head(m.at(ref).board!.id).doc; return d.nodes.filter(n => n.id && d.html.slice(n.start, n.end).includes(has)).at(-1)!.id!; };

test("everything there is comes to the other Mac, and it all points at the right things", async () => {
  const a = mac("Studio"), b = mac("Air"), one = await a.agent("a"), two = await a.agent("b", "codex"); await a.repo(); const d = await a.design("Order page"); await a.write(d, "Basket", BOARD, one.id); await a.write(d, "Pay", BOARD, two.id); const basket = a.at("loaf/order-page/basket").board!, pay = a.at("loaf/order-page/pay").board!;
  const c = await a.tx(s => s.comment(d, basket, { el: "e5", text: "Darker", to: one.id, state: "waiting" })); await a.tx(s => s.commentAll(d, ["basket", "pay"], { text: "More room", to: two.id, state: "waiting" })); await a.tx(s => s.sendReview(d, [[c.id, one.id]]));
  await a.tx(s => s.handed(s.waitingFor(one.id))); await a.edit("loaf/order-page/basket", [{ el: "e5", text: "Rye bread" }], one.id); await a.tx(s => s.answer(s.get("select * from comment where id=?", c.id)!, one.id, { state: "done", text: "It is darker" })); await a.tx(s => s.keepResult(s.get("select * from comment where id=?", c.id)!));
  await a.tx(s => s.edit(d, basket, { base: 1, edits: [{ el: "e5", text: "Dark rye" }] }, two.id)); await a.tx(s => s.lookFirst(d, [{ board: "pay", why: "Is it clear?" }])); await a.tx(s => s.closeVersion(d, "First round")); await a.tx(s => s.handOver(d, { boards: ["pay"], to: one.id, note: "With care" })); await a.tx(s => s.rename("loaf/order-page/pay", "Checkout")); await a.tx(s => s.markSeen(pay.id, 1)); await a.write(await a.design("Other"), "Left", BOARD); await a.tx(s => s.putAway("loaf/other/left", true)); await a.tx(s => s.visit(d.id, one.id));
  await a.begin(); await b.begin(); await meet(a, b); alike(a, b); expect(looks(b)[0]!.designs).toHaveLength(2); expect(b.store.decided(b.at("loaf/order-page/basket").board!).items.map(({ text, said }: any) => [text, said])).toEqual(a.store.decided(basket).items.map(({ text, said }: any) => [text, said]));
  // Nothing is said twice, and what came isn't sent back as if it were new.
  const had = b.shared.had; await meet(a, b); expect(b.shared.had).toEqual(had);
  // It can be undone on either.
  const keep = b.store.get<any>("select id from decision where kind='keep'"); await b.tx(s => s.undo({ id: keep.id })); await meet(a, b); alike(a, b); expect(a.store.get<any>("select state from comment where id=?", c.id).state).toBe("done");
});
test("different changes to one board are put together, and both Macs have the same", async () => {
  const { a, b } = await pair(); const x = await a.agent("x"), y = await b.agent("y"); await a.edit("loaf/order-page/basket", [{ el: el(a, "Rye"), text: "Dark rye" }], x.id); await a.edit("loaf/order-page/basket", [{ el: el(a, "Sourdough"), after: "<li>Spelt</li>" }], x.id); await b.edit("loaf/order-page/basket", [{ el: el(b, "Order"), text: "Buy" }, { el: el(b, "Loaf"), after: "<p>Every day</p>" }], y.id);
  await meet(a, b); alike(a, b); for (const w of ["Dark rye", "Spelt", "Buy", "Every day"]) expect(b.html("loaf/order-page/basket")).toContain(w); expect(looks(a)[0]!.designs[0]!.choices).toEqual([]);
  // An agent that read it before still can't write over what it hasn't seen.
  const r = await a.tx(s => { const { design, board } = s.resolve("loaf/order-page/basket"); return s.edit(design, board!, { base: 3, edits: [{ el: el(a, "Buy"), text: "Pay" }] }, x.id); }); expect(r.applied).toBe(0); await meet(a, b); alike(a, b);
});
test("the same element is one choice, and what is chosen on one is chosen on both", async () => {
  const { a, b } = await pair(), x = await a.agent("x"), y = await b.agent("y"); await a.edit("loaf/order-page/basket", [{ el: el(a, "Order"), text: "Order bread" }], x.id); await Bun.sleep(3); await b.edit("loaf/order-page/basket", [{ el: el(b, "Order"), text: "Buy" }], y.id); await meet(a, b); alike(a, b);
  expect(b.html("loaf/order-page/basket")).toContain("Buy"); const [v] = b.store.openVariants(b.at("loaf/order-page").design.id); expect(v!.el).toBe(el(b, "Buy")); expect(looks(a)[0]!.designs[0]!.choices).toMatchObject([{ by: "Task x" }]);
  await a.tx(s => s.choose(s.openVariants(1)[0]!.id, true)); await meet(a, b); alike(a, b); expect(b.html("loaf/order-page/basket")).toContain("Order bread"); expect(looks(b)[0]!.designs[0]!.choices).toEqual([]);
  // Undone on the other one, where it wasn't decided: under Decided, and not with a stray key.
  const d = b.store.get<any>("select id from decision where kind='choose'"); await b.tx(s => s.undo({ id: d.id })); await meet(a, b); alike(a, b); expect(a.html("loaf/order-page/basket")).toContain("Buy"); expect(looks(a)[0]!.designs[0]!.choices).toHaveLength(1);
});
test("when each chose something else, it is open again", async () => {
  const { a, b, d } = await pair(); await a.edit("loaf/order-page/basket", [{ el: el(a, "Order"), text: "One" }]); await a.tx(s => s.edit(d, s.boards(d.id)[0]!, { base: 1, edits: [{ el: el(a, "One"), text: "Two" }] }, null)); await meet(a, b); alike(a, b);
  await a.tx(s => s.choose(s.openVariants(1)[0]!.id, true)); await b.tx(s => s.choose(s.openVariants(b.at("loaf/order-page").design.id)[0]!.id, false)); await meet(a, b); alike(a, b); expect(a.html("loaf/order-page/basket")).toContain("Two"); expect(looks(b)[0]!.designs[0]!.choices).toHaveLength(1); expect(looks(b)[0]!.designs[0]!.choices[0]!.html).toContain("One");
});
test("what was seen on one is seen on both, also what was put together from two that were seen", async () => {
  const { a, b, d, e } = await pair(), see = (m: Mac, id: number) => m.tx(s => { const x = s.boards(id)[0]!; s.markSeen(x.id, x.rev); }), seen = (m: Mac) => looks(m)[0]!.designs[0]!.boards[0]!.seen;
  await see(a, d.id); await meet(a, b); expect(seen(b)).toBe(true); await a.edit("loaf/order-page/basket", [{ el: el(a, "Rye"), text: "A" }]); await b.edit("loaf/order-page/basket", [{ el: el(b, "Order"), text: "B" }]); await see(a, d.id); await meet(a, b); expect([seen(a), seen(b)]).toEqual([false, false]);
  await see(b, e.id); await a.edit("loaf/order-page/basket", [{ el: el(a, "A"), text: "A2" }]); await meet(a, b); await see(a, d.id); await b.edit("loaf/order-page/basket", [{ el: el(b, "B"), text: "B2" }]); await a.edit("loaf/order-page/basket", [{ el: el(a, "A2"), text: "A3" }]); await see(a, d.id); await see(b, e.id); await meet(a, b); alike(a, b); expect(seen(a)).toBe(true);
});
test("comments with the same number both stay, and the later one gets the next", async () => {
  const { a, b, d, e } = await pair(), say = (m: Mac, x: typeof d, text: string) => m.tx(s => s.comment(x, s.boards(x.id)[0]!, { el: "e2", text, state: "note" })); await say(a, d, "First"); await Bun.sleep(3); await say(b, e, "Second"); await say(b, e, "Third"); await meet(a, b); alike(a, b);
  expect(looks(a)[0]!.designs[0]!.comments.map(c => [c.n, c.said[0]])).toEqual([[1, "you: First"], [2, "you: Third"], [3, "you: Second"]]); await say(a, d, "Fourth"); await say(b, e, "Fifth"); await meet(a, b); alike(a, b); expect(looks(a)[0]!.designs[0]!.comments).toHaveLength(5);
});
test("two designs with one name stay two, whole, and the older keeps the address", async () => {
  const a = mac("Studio"), b = mac("Air"); await a.repo(); await b.repo(); await a.write(await a.design("Order page"), "Basket", BOARD); await Bun.sleep(3); await b.write(await b.design("Order page"), "Basket", BOARD.replace("Rye", "Spelt")); await a.begin(); await b.begin(); await meet(a, b); alike(a, b);
  expect(looks(b)[0]!.designs.map(d => [d.slug, d.name, d.boards.length, d.choices.length])).toEqual([["order-page", "Order page", 1, 0], ["order-page-air", "Order page · Air", 1, 0]]); expect(b.html("loaf/order-page-air/basket")).toContain("Spelt"); expect(b.html("loaf/order-page/basket")).toContain("Rye");
});
test("two designs that are the same to the letter are one", async () => {
  const a = mac("Studio"), b = mac("Air"); await a.repo(); await b.repo(); for (const m of [a, b]) { const d = await m.design("Order page"); await m.write(d, "Basket", BOARD); await m.tx(s => s.comment(d, s.boards(d.id)[0]!, { el: "e2", text: `From ${m.name}`, state: "note" })); await Bun.sleep(3); } await a.begin(); await b.begin(); await meet(a, b); alike(a, b);
  const [d, more] = looks(a)[0]!.designs; expect(more).toBeUndefined(); expect(d!.boards).toHaveLength(1); expect(d!.choices).toEqual([]); expect(d!.comments.map(c => c.said[0]).sort()).toEqual(["you: From Air", "you: From Studio"]);
});
test("a board that both drew anew under one name is one choice, with both to choose from", async () => {
  const { a, b, d, e } = await pair(); await a.write(d, "Pay", "<main><h1>Card</h1></main>"); await a.tx(s => s.comment(d, s.boards(d.id)[1]!, { el: el(a, "Card", "loaf/order-page/pay"), text: "On the card", state: "note" })); await Bun.sleep(3); await b.write(e, "Pay", "<main><h1>Cash</h1></main>"); await b.tx(s => s.comment(e, s.boards(e.id)[1]!, { el: el(b, "Cash", "loaf/order-page/pay"), text: "On the cash", state: "note" })); await meet(a, b); alike(a, b);
  const [x] = looks(a)[0]!.designs; expect(x!.boards.map(b => b.slug)).toEqual(["basket", "pay"]); expect(x!.choices).toHaveLength(1); expect([x!.boards[1]!.html, x!.choices[0]!.html].join()).toMatch(/Cash.*Card/); expect(x!.comments.map(c => c.board)).toEqual(["pay", "pay"]);
});
test("both closed a version at the same time, and there are two", async () => {
  const { a, b, d, e } = await pair(); await a.edit("loaf/order-page/basket", [{ el: el(a, "Rye"), text: "A" }]); await a.tx(s => s.closeVersion(d, "For Sam")); await Bun.sleep(3); await b.edit("loaf/order-page/basket", [{ el: el(b, "Rye"), text: "B" }]); await b.tx(s => s.closeVersion(e, "For Kim")); await meet(a, b); alike(a, b);
  expect(looks(a)[0]!.designs[0]!.versions.map(v => [v.n, v.name])).toEqual([[3, null], [2, "For Kim"], [1, "For Sam"]]); const at = (n: number) => a.store.blob(a.store.boards(d.id, n)[0]!.hash); expect(at(1)).toContain(">A<"); expect(at(2)).toContain(">B<");
});
test("a board that was moved is where it was moved to, and moved back it is as before", async () => {
  const { a, b, d } = await pair(); await a.tx(s => s.closeVersion(d, "One")); await a.write(d, "Pay", BOARD); await a.tx(s => s.move("loaf/order-page/basket", { name: "Checkout" })); await meet(a, b); alike(a, b); expect(b.at("loaf/order-page/basket").design.slug).toBe("checkout");
  await b.tx(s => s.move("loaf/checkout/basket", { design: "loaf/order-page" })); await meet(a, b); alike(a, b); expect(looks(a)[0]!.designs.find(d => d.slug === "order-page")!.boards.map(b => b.slug).sort()).toEqual(["basket", "pay"]);
});
test("a Mac that was set up as a copy of the other has the same things, and its changes are put together", async () => {
  const a = mac("Studio"), one = await a.agent(), d = await a.design("Order page"); await a.write(d, "Basket", BOARD, one.id); await a.tx(s => s.comment(d, s.boards(d.id)[0]!, { el: "e2", text: "Before", state: "note" })); a.store.db.exec("pragma wal_checkpoint(truncate)");
  const dir = mkdtempSync(join(tmpdir(), "tackboard-mac-")); cpSync(a.dir, dir, { recursive: true }); const b = mac("Air", dir); await a.edit("loaf/order-page/basket", [{ el: "e4", text: "Spelt" }]); await b.edit("loaf/order-page/basket", [{ el: "e6", text: "Buy" }]); await a.begin(); await b.begin(); await meet(a, b); alike(a, b);
  const [p, more] = looks(a); expect(more).toBeUndefined(); expect(p!.designs).toHaveLength(1); expect(p!.designs[0]!.boards[0]!.html).toMatch(/Spelt.*Buy/s); expect(p!.designs[0]!.comments).toHaveLength(1);
});
test("the clock of one is a day off, and nothing that came later is lost to it", async () => {
  const { a, b } = await pair(); for (const off of [864e5, -864e5]) { a.shared.off = off; await a.tx(s => s.rename("loaf/order-page", `Ahead ${off}`)); await meet(a, b); expect(b.at("loaf/order-page").design.name).toBe(`Ahead ${off}`); await b.tx(s => s.rename("loaf/order-page", `After ${off}`)); await meet(a, b); alike(a, b); expect(a.at("loaf/order-page").design.name).toBe(`After ${off}`); }
});
test("a batch that comes twice, late or not at all does no harm", async () => {
  const { a, b } = await pair(); await a.tx(s => s.rename("loaf/order-page", "One")); const first = a.shared.since(a.shared.me.id, b.shared.had[a.shared.me.id]!)!; await a.tx(s => s.rename("loaf/order-page/basket", "Two")); const second = a.shared.since(a.shared.me.id, first.to)!;
  expect(await b.tx(() => b.shared.take(second))).toBe(false); expect(b.at("loaf/order-page/basket").board!.name).toBe("Basket"); for (const x of [first, first, second, first, second]) expect(await b.tx(() => b.shared.take(x))).toBe(true); alike(a, b);
  // What isn't there yet is waited for, and nothing is shown by halves.
  await a.edit("loaf/order-page/basket", [{ el: el(a, "Rye"), text: "Spelt" }]); const third = a.shared.since(a.shared.me.id, second.to)!; await b.tx(() => b.shared.take(third)); expect(b.html("loaf/order-page/basket")).toContain("Rye"); expect(b.shared.wanted).toHaveLength(1); await b.tx(s => { s.putBlob(a.html("loaf/order-page/basket")); b.shared.retry(); }); alike(a, b);
});
test("a change that fails leaves the numbers as they were, and what comes after it still gets there", async () => {
  const { a, b } = await pair(), had = a.shared.had; await a.tx(s => { s.rename("loaf/order-page", "No"); throw new Error("on purpose"); }).catch(() => {}); expect(a.shared.had).toEqual(had);
  const x = b.shared.had; await b.tx(() => { b.shared.take({ mac: a.shared.me.id, from: 0, to: 999, parts: [] }); throw new Error("on purpose"); }).catch(() => {}); expect(b.shared.had).toEqual(x); await a.tx(s => s.rename("loaf/order-page", "Yes")); await meet(a, b); alike(a, b);
});
test("three Macs come to the same, whoever meets whom", async () => {
  const { a, b, d } = await pair(), c = mac("Mini"); await c.repo(); await c.begin(); await meet(b, c); alike(a, b, c); await a.edit("loaf/order-page/basket", [{ el: el(a, "Rye"), text: "A" }]); await b.edit("loaf/order-page/basket", [{ el: el(b, "Order"), text: "B" }]); await c.edit("loaf/order-page/basket", [{ el: el(c, "Loaf"), text: "C" }, { el: el(c, "Rye"), text: "D" }]); await a.tx(s => s.comment(d, s.boards(d.id)[0]!, { el: "e2", text: "Hi", state: "note" }));
  await carry(a, b); await carry(b, c); await carry(c, a); await meet(a, b, c); alike(a, b, c); expect(looks(a)[0]!.designs[0]!.boards[0]!.html).toMatch(/C.*B/s);
});
test("what an older version wrote to the same file, which knows nothing of this, gets there as well", async () => {
  const { a, b, d } = await pair(); a.store.db.exec(`update design set name='Named by 0.4.0', slug='named' where id=${d.id}; insert into comment(design_id,n,board_id,rev,version,el,label,state,at,updated) values(${d.id},1,1,1,1,'e2','Loaf','note',5,5); insert into msg(comment_id,who,text,at) values(last_insert_rowid(),'you','From 0.4.0',5); insert into seen values(1,1) on conflict do update set rev=1`);
  await a.tx(() => {}); await meet(a, b); alike(a, b); expect(looks(b)[0]!.designs[0]).toMatchObject({ name: "Named by 0.4.0", comments: [{ said: ["you: From 0.4.0"] }], boards: [{ seen: true }] });
});
test("when it isn't shared any more, everything stays, and nothing is noted", async () => {
  const { a, b } = await pair(), was = looks(b); await b.tx(() => b.shared.end()); expect(looks(b)).toEqual(was); await b.edit("loaf/order-page/basket", [{ el: el(b, "Rye"), text: "Mine" }]); expect(b.store.all("select * from dirty")).toEqual([]); expect(b.store.all("select name from sqlite_master where type='trigger' and name like 'shared%'")).toEqual([]);
  // Connected again, it is as if both had been apart.
  await a.tx(() => a.shared.end()); await a.begin(); await b.begin(); await meet(a, b); alike(a, b); expect(looks(a)).toHaveLength(1); expect(looks(a)[0]!.designs[0]!.boards[0]!.html).toContain("Mine");
});
test("two are only said to be the same when both are there", async () => {
  const { a } = await pair(), id = a.at("loaf/order-page").design.project_id, said = () => [a.store.all("select * from part where kind='same'"), a.store.all("select * from same"), a.shared.had], had = said(); await a.tx(() => { a.shared.isSame(id, 999); a.shared.isSame(998, 999); a.shared.isSame(id, id); });
  expect(said()).toEqual(had); expect(looks(a)[0]!.name).toBe("Loaf");
});
test("a project that stays on its Mac still does after it became one with another, whichever is older and whoever says it", async () => {
  for (const older of [true, false]) for (const by of ["the person", "the repository", "the person elsewhere"]) {
    const a = mac(`A${macs.length}`), b = mac(`B${macs.length}`), make = async (m: Mac, name: string) => { await m.repo("Kitchen", null); await m.write(await m.design(name, "Kitchen"), "List", BOARD); await Bun.sleep(3); }; if (older) { await make(a, "Secret"); await make(b, "Buns"); } else { await make(b, "Buns"); await make(a, "Secret"); }
    await a.begin(); await b.begin(); await meet(a, b); const of = (m: Mac, name: string) => m.store.get<{ p: number }>("select project_id p from design where name=?", name)!.p, ids = (m: Mac) => [of(m, "Secret"), of(m, "Buns")] as const; expect(new Set(ids(b)).size).toBe(2);
    // The other Mac may say that they are one before it hears that this one is private.
    if (by === "the person elsewhere") { await b.tx(() => b.shared.isSame(...ids(b))); await a.tx(() => a.shared.apart(of(a, "Secret"), true)); }
    else { await a.tx(() => a.shared.apart(of(a, "Secret"), true)); if (by === "the person") await a.tx(() => a.shared.isSame(...ids(a))); else { for (const n of ["Secret", "Buns"]) await a.tx(s => s.run("insert into repo values(?1,'loaf',null) on conflict do update set origin='loaf'", of(a, n))); /* It is looked for when something comes. */ await b.write(await b.design("Rolls", "Else"), "List", BOARD); } }
    await meet(a, b); const why = `${by}, ${older ? "older" : "newer"}`; for (const m of [a, b]) { expect(ids(m)[0], why).toBe(ids(m)[1]); expect(m.store.all<any>("select project_id p from only_on").map(x => x.p), why).toEqual([of(m, "Secret")]); }
    const d = a.store.get<any>("select * from design where name='Secret'"); await a.write(d, "Hidden", "<main><h1>Private</h1></main>"); await a.write(await a.design("Open", "Other"), "List", BOARD); await meet(a, b); expect(b.store.all("select 1 from board where slug='hidden'"), why).toEqual([]); expect(b.store.all("select 1 from design where name='Open'"), why).toHaveLength(1);
    // Shared again, all of it is on both.
    await a.tx(() => a.shared.apart(of(a, "Secret"), false)); await meet(a, b); expect(b.store.all("select 1 from board where slug='hidden'"), why).toHaveLength(1); expect(b.store.all("select 1 from only_on"), why).toEqual([]); alike(a, b);
  }
}, 30_000);
