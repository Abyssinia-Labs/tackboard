/** The rules two Macs go by, each tried in the way a person would run into it. What happens in any order is in together.test.ts. */
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Claims } from "../src/macs/claims";
import { Link } from "../src/macs/link";
import { Talk } from "../src/macs/talk";
import { type Comment, type Told, TwoOf } from "../src/store";
import { Deliver } from "../src/deliver";
import { allowed, take } from "../src/phones/allowed";
import { Book } from "../src/phones/book";
import { takeLeft, takeWaiting } from "../src/phones/mail";
import { letter } from "../src/deliver";
import { Numbers } from "../src/phones/numbers";
import { type Ctx, TOOLS } from "../src/tools";
import { Mac, carry, claims, looks, loose, meet, uses } from "./macs";

setDefaultTimeout(30_000);
let macs: Mac[] = []; afterEach(() => { for (const m of macs) m.end(); macs = []; });
const mac = (name: string, dir?: string) => { const m = new Mac(name, dir); macs.push(m); return m; };
const BOARD = `<main style="padding:20px"><h1>Loaf</h1><ul><li>Sourdough</li><li>Rye</li></ul><button>Order</button></main>`;
const NONE = { waits: [], dirty: [], temporary: [], comments: [] };
const alike = (...ms: Mac[]) => { for (const m of ms) { expect(loose(m), m.name).toEqual(NONE); expect(looks(m), m.name).toEqual(looks(ms[0]!)); } };
const pair = async () => { const a = mac("Studio"), b = mac("Air"), one = await a.agent(); await a.repo(); const d = await a.design("Order page"); await a.write(d, "Basket", BOARD, one.id); await b.repo(); await a.begin(); await b.begin(); await meet(a, b); return { a, b, d, e: b.at("loaf/order-page").design, one }; };
const el = (m: Mac, has: string, ref = "loaf/order-page/basket") => { const d = m.store.head(m.at(ref).board!.id).doc; return d.nodes.filter(n => n.id && d.html.slice(n.start, n.end).includes(has)).at(-1)!.id!; };
const say = (m: Mac, text: string, to: number | null = null, ref = "loaf/order-page/basket") => m.tx(s => { const { design, board } = s.resolve(ref), c = s.comment(design, board!, { el: el(m, "<h1", ref), text, state: to === null ? "note" : "waiting", to }); if (to !== null) s.sendReview(design, [[c.id, to]]); return c; });
const remove = (m: Mac, text: string) => m.tx(s => s.editDraft(row(m, text), { delete: true }));
const texts = (m: Mac) => m.store.all<{ n: number; t: string }>("select c.n, group_concat(m.text, ' / ') t from comment c join msg m on m.comment_id=c.id group by c.id order by c.n").map(x => `${x.n} ${x.t}`);
const row = (m: Mac, text: string) => m.store.get<Comment>("select c.* from comment c join msg m on m.comment_id=c.id where m.text=?", text)!;

const given = async (m: Mac, c: Claims, session: number): Promise<string[]> => { const [cs] = await c.may(m.store.waitingFor(session).filter(x => x.handed_at === null) as Told[], []); await m.tx(s => s.handed(cs)); return cs.map(x => m.store.messages(x.id)[0]!.text); };
const give = async (m: Mac, c: Claims, text: string, to: number) => { const free = await c.take(row(m, text)); await m.tx(s => s.giveTo(row(m, text), to, !free)); };

const end = async (...ms: Mac[]) => { for (const m of ms) await m.tx(() => m.shared.end()); }; let round = 0;
const begin = async (...ms: Mac[]) => { round++; for (const m of ms) await m.tx(() => m.shared.begin(`id-${m.name}-${round}`, `-${round}${m.name[0]!.toLowerCase()}`)); };
const change = (m: Mac, was: string, text: string) => m.tx(s => s.editDraft(row(m, was), { text }));
const undoDelete = (m: Mac) => m.tx(s => s.undo({ id: s.get<{ id: number }>("select max(id) id from decision where kind='delete' and undone is null")!.id }));
const session = (m: Mac, task: string) => m.store.get<{ id: number }>("select id from session where task=?", task)!.id;
const all = (m: Mac) => JSON.stringify(looks(m));

/* ---- an address says one thing to one agent ---- */

test("an agent never gets to another repository that has the same name", async () => {
  const a = mac("Studio"), b = mac("Air"), x = await a.agent("x"), y = await b.agent("y"); for (const [m, by] of [[a, x], [b, y]] as const) { await m.repo("Loaf", `of ${m.name}`); const d = await m.design("Order"); await m.write(d, "Pay", `<h1>By ${m.name}</h1>`, by.id); await m.tx(s => s.visit(d.id, by.id)); await Bun.sleep(3); } await a.begin(); await b.begin(); await meet(a, b); alike(a, b);
  const at = (m: Mac, ref: string, by: number) => m.store.head(m.store.resolve(ref, by).board!.id).doc.html; expect(at(a, "loaf/order/pay", x.id)).toContain("By Studio"); let e: unknown = null; try { at(b, "loaf/order/pay", y.id); } catch (x) { e = x; } expect(e).toBeInstanceOf(TwoOf); expect((e as Error).message).toContain("loaf-");
  // It hears it once, and from then on the address is what it says.
  await b.tx(s => s.heard(e as TwoOf)); const mine = /loaf-[a-z0-9-]+\/order\/pay/.exec((e as Error).message)![0]; expect(at(b, mine, y.id)).toContain("By Air"); expect(at(b, (await b.agent("z")).id ? "loaf/order/pay" : "", (await b.agent("z")).id)).toContain("By Studio");
});
test("two copies of a repository: an agent that worked in both finds each by its own address, whichever Mac was first", async () => {
  for (const order of [["Loaf", "Copy"], ["Copy", "Loaf"]]) {
    const a = mac("Studio"), x = await a.agent("x"); for (const p of order) { await a.repo(p, "bakery"); const d = await a.design("Order", p); await a.write(d, "Pay", `<h1>In ${p}</h1>`, x.id); await a.tx(s => s.visit(d.id, x.id)); await Bun.sleep(3); } const b = mac("Air"); await a.begin(); await b.begin(); await meet(a, b); alike(a, b);
    for (const p of order) { let html = `In ${p}`; try { html = a.store.head(a.store.resolve(`${p.toLowerCase()}/order/pay`, x.id).board!.id).doc.html; } catch (e) { if (!(e instanceof TwoOf)) throw e; } expect(html).toContain(`In ${p}`); }
  }
});
test("being told about one number that changed says nothing about another one", async () => {
  const { a, b, one } = await pair(), far = session(b, one.task!); for (const t of ["Air one", "Air two"]) await say(b, t, far); await Bun.sleep(3); for (const t of ["Studio one", "Studio two"]) await say(a, t, one.id); await a.tx(s => s.handed(s.waitingFor(one.id))); await meet(a, b); alike(a, b); await a.tx(s => s.handed(s.waitingFor(one.id)));
  const of = async (n: number) => { try { return a.store.messages(a.store.resolve(`loaf/order-page#c${n}`, one.id).comment!.id)[0]!.text; } catch (e) { if (!(e instanceof TwoOf)) throw e; await a.tx(s => s.heard(e)); return "told"; } }; expect(await of(1)).toBe("told"); expect(await of(2)).toBe("told"); expect([await of(1), await of(2), await of(3), await of(4)]).toEqual(["Air one", "Air two", "Studio one", "Studio two"]);
});

/* ---- what was apart and comes together again ---- */

test("words that were changed while the Macs weren't connected stay changed", async () => {
  for (const [i, by] of [0, 1].entries()) { const { a, b } = await pair(); await say(a, "Rounder"); await meet(a, b); await end(a, b); const m = by ? b : a; await change(m, "Rounder", `Sharper ${i}`); await begin(...(i ? [a, b] : [b, a])); await meet(a, b); alike(a, b); expect(texts(a)).toEqual([`1 Sharper ${i}`]); }
});
test("when both changed the same words, both are kept, once", async () => {
  const { a, b } = await pair(); await say(a, "Rounder"); await meet(a, b); await change(a, "Rounder", "Sharper"); await Bun.sleep(3); await change(b, "Rounder", "Softer"); await meet(a, b); alike(a, b); expect(texts(a)).toHaveLength(1); for (const w of ["Sharper", "Softer"]) expect(texts(a)[0]!.split(w)).toHaveLength(2);
});
test("a comment that was deleted before the Macs met, or while they weren't connected, comes back once", async () => {
  const a = mac("Studio"), d = (await a.repo(), await a.design("Order page")); await a.write(d, "Basket", BOARD); await say(a, "Rounder"); await remove(a, "Rounder"); const b = mac("Air"); await a.begin(); await b.begin(); await meet(a, b); for (const m of [a, b]) await undoDelete(m); await meet(a, b); alike(a, b); expect(texts(a)).toEqual(["1 Rounder"]);
  await end(a, b); await remove(a, "Rounder"); await begin(a, b); await meet(a, b); alike(a, b); expect(texts(b)).toEqual([]); for (const m of [a, b]) await undoDelete(m); await meet(a, b); alike(a, b); expect(texts(a)).toEqual(["1 Rounder"]);
});
test("two agents without a lasting ID stay two", async () => {
  const a = mac("Studio"), b = mac("Air"); for (const m of [a, b]) { await m.repo(); await m.tx(s => s.session("claude", null, "/work", `On ${m.name}`)); await m.write(await m.design(`By ${m.name}`), "Basket", BOARD, 1); } await a.begin(); await b.begin(); await meet(a, b); alike(a, b); for (const m of [a, b]) expect(m.store.all("select task from session order by task")).toEqual([{ task: "On Air" }, { task: "On Studio" }]);
  expect(a.shared.afar(session(a, "On Air"))).toBe(b.shared.me.id); expect(a.shared.afar(session(a, "On Studio"))).toBeNull();
});

/* ---- closed versions ---- */

test("versions that were closed on several Macs at once are all there, each with what was in it", async () => {
  for (const names of [["Studio", "Air"], ["Studio", "Air", "Mini", "Pro"]]) {
    const ms = names.map(n => mac(n)), [a] = ms as [Mac]; await a.repo(); await a.write(await a.design("Order page"), "Basket", BOARD); for (const m of ms) await m.begin(); await meet(...ms); alike(...ms);
    for (const m of ms) { await m.edit("loaf/order-page/basket", [{ el: el(m, "Loaf"), text: `Of ${m.name}` }]); await m.tx(s => s.closeVersion(s.resolve("loaf/order-page").design, m.name)); await Bun.sleep(3); }
    for (let i = 0; i < ms.length; i++) await carry(ms[i]!, ms[(i + 1) % ms.length]!); await meet(...ms); alike(...ms);
    for (const m of ms) { const d = m.at("loaf/order-page").design.id, vs = m.store.versions(d); expect(vs.map(v => v.name)).toEqual([null, ...[...names].reverse()]); for (const v of vs.filter(v => v.closed_at)) expect(m.store.blob(m.store.boards(d, v.n)[0]!.hash), `${m.name} ${v.name}`).toContain(`Of ${v.name}`); }
  }
});
test("two projects that turn out to be one keep every closed version", async () => {
  const a = mac("Studio"), b = mac("Air"); for (const m of [a, b]) { await m.write(await m.design("Order page", m === a ? "Loaf" : "Bread"), "Basket", BOARD); await Bun.sleep(3); } await a.begin(); await b.begin();
  for (const m of [a, b]) { const ref = m === a ? "loaf/order-page" : "bread/order-page"; await m.edit(`${ref}/basket`, [{ el: el(m, "Rye", `${ref}/basket`), text: m.name }]); await m.tx(s => s.closeVersion(s.resolve(ref).design, `From ${m.name}`)); await m.edit(`${ref}/basket`, [{ el: el(m, m.name, `${ref}/basket`), text: "Rye" }]); } await meet(a, b);
  await a.tx(() => a.shared.isSame(a.at("loaf/order-page").project.id, a.at("bread/order-page").project.id)); await meet(a, b); alike(a, b); for (const m of [a, b]) expect(looks(m).flatMap(p => p.designs).flatMap(d => d.versions.filter(v => v.closed).map(v => v.name)).sort()).toEqual(["From Air", "From Studio"]);
});

/* ---- a number is given once ---- */

test("a board that was moved away and back isn't taken for the next new one", async () => {
  for (const back of [0, 1]) { const { a, b, d } = await pair(); await a.write(await a.design("Ship"), "Map", "<h1>Map</h1>"); await a.tx(s => s.closeVersion(d, "First")); await meet(a, b); await a.tx(s => s.move("loaf/order-page/basket", { design: "loaf/ship" })); await meet(a, b); alike(a, b); const m = back ? b : a, o = back ? a : b;
    await m.tx(s => s.move("loaf/ship/basket", { design: "loaf/order-page" })); await meet(a, b); alike(a, b); await m.write(m.at("loaf/order-page").design, "Delivery", "<h1>Delivery</h1>"); await meet(a, b); alike(a, b); expect(o.html("loaf/order-page/delivery")).toContain("Delivery"); expect(o.html("loaf/order-page/basket")).toContain("Sourdough"); for (const x of [a, b]) expect(x.store.boards(x.at("loaf/order-page").design.id, 1).map(b => b.slug), x.name).toEqual(["basket"]); }
});
test("what an agent said stays its own when its session gets its lasting ID", async () => {
  const { a, b } = await pair(), known = await a.tx(s => s.session("claude", "lasting", "/work", "Known")), first = await a.tx(s => s.session("claude", null, "/work", "First")); await say(a, "Which one?", first.id); await a.tx(s => s.handed(s.waitingFor(first.id))); await a.tx(s => s.answer(row(a, "Which one?"), first.id, { state: "question", text: "Which colour?" })); await meet(a, b);
  await a.tx(s => s.bindSession(first.id, "lasting")); await a.tx(s => s.session("claude", null, "/work", "Next")); await meet(a, b); alike(a, b); for (const m of [a, b]) { expect(all(m)).toContain("agent First: Which colour?"); expect(all(m)).not.toContain("Next"); } expect(a.store.get<{ who: string }>("select who from msg where text='Which colour?'")!.who).toBe(`s${known.id}`);
});

/* ---- a comment goes to one agent, with everything that was said ---- */

test("given to another agent of the other Mac, a comment gets there", async () => {
  const { a, b, one } = await pair(), two = await a.agent("two"); await meet(a, b); const net = claims([a, b]), ca = net.of(a), cb = net.of(b); await say(b, "Rounder", session(b, one.task!)); await meet(a, b); await give(b, cb, "Rounder", session(b, two.task!)); await meet(a, b); expect(await given(a, ca, one.id)).toEqual([]); expect(await given(a, ca, two.id)).toEqual(["Rounder"]);
});
test("a Mac that slept doesn't give a comment away again that went to the other Mac meanwhile", async () => {
  const { a, b, one } = await pair(), two = await a.agent("two"), here = await b.agent("here"); await meet(a, b); const net = claims([a, b]), ca = net.of(a), cb = net.of(b); await say(a, "Rounder", one.id); await meet(a, b); net.off.add(a); await give(b, cb, "Rounder", here.id); expect(await given(b, cb, here.id)).toEqual(["Rounder"]);
  await give(a, net.of(a), "Rounder", two.id); expect(await given(a, net.of(a), two.id)).toEqual([]); net.off.clear(); const got = await given(a, ca, two.id); await meet(a, b); expect(got.length ? b.store.passedFrom(here.id).map(x => x.why) : ["given"]).toEqual(["given"]);
});
test("an agent isn't given a comment before what was said on it is here, also when a third Mac passes it on", async () => {
  const { a, b, one } = await pair(), two = await a.agent("two"), c = mac("Mini"); await c.repo(); await c.begin(); await meet(a, b, c); const net = claims([a, b, c]), ca = net.of(a), cc = net.of(c); await say(a, "Which one?", one.id); expect(await given(a, ca, one.id)).toHaveLength(1); await a.tx(s => s.answer(row(a, "Which one?"), one.id, { state: "question", text: "Which colour?" })); await meet(a, b, c);
  await b.tx(s => s.reply(row(b, "Which one?"), "Blue")); await carry(b, c); await give(c, cc, "Which one?", session(c, two.task!)); const mine = c.shared.since(c.shared.me.id, a.shared.had[c.shared.me.id] ?? 0)!; await a.tx(() => a.shared.take(JSON.parse(JSON.stringify(mine)))); expect(await given(a, ca, two.id)).toEqual([]); await meet(a, b, c); alike(a, b, c); expect(await given(a, ca, two.id)).toEqual(["Which one?"]); expect(a.store.messages(row(a, "Which one?").id).map(m => m.text)).toContain("Blue");
});

/* ---- only on this Mac, and builds of different ages ---- */

test("nothing of a project that stays on its Mac is in what goes out when it becomes one with another", async () => {
  const { a, b, d } = await pair(); await a.repo("Copy", "copy"); await a.write(await a.design("First", "Copy"), "Pay", BOARD); await meet(a, b); const copy = a.at("copy/first").project.id; await a.tx(() => a.shared.apart(copy, true)); await a.write(await a.design("Acquisition Talks", "Copy"), "Secret plan", BOARD); await a.tx(() => a.shared.isSame(d.project_id, copy)); await meet(a, b);
  expect(JSON.stringify(b.store.all("select part, val from part"))).not.toMatch(/acquisition|secret/i);
});
test("a Mac that never heard of runs takes the next change as it comes", async () => {
  const { a, b } = await pair(); await a.tx(() => a.shared.awake()); await a.edit("loaf/order-page/basket", [{ el: el(a, "Rye"), text: "Spelt" }]); await meet(a, b); await b.tx(s => s.run("delete from era where mac=?", a.shared.me.id)); await a.tx(() => a.shared.awake()); await a.edit("loaf/order-page/basket", [{ el: el(a, "Order"), text: "Buy" }]); await meet(a, b); alike(a, b); expect(b.shared.wasSplit).toBe(false); expect(b.html("loaf/order-page/basket")).toContain("Buy");
});

/* ---- found by trying many orders, see together.test.ts ---- */

test("a version that was closed keeps a board that the other Mac moved away meanwhile", async () => {
  const { a, b, d } = await pair(); await b.design("Menu"); await meet(a, b); const was = a.store.boards(d.id)[0]!.hash; await a.tx(s => s.closeVersion(d, "First")); await b.tx(s => s.move("loaf/order-page/basket", { design: "loaf/menu" })); await meet(a, b); alike(a, b);
  for (const m of [a, b]) expect(m.store.boards(m.at("loaf/order-page").design.id, 1).map(x => x.hash)).toEqual([was]);
});
test("a version closes with what is on its boards, also with a change from a Mac that had closed more of them", async () => {
  const { a, b, d, one } = await pair(); await b.design("Menu"); await meet(a, b); for (const n of ["First", "Second"]) await a.tx(s => s.closeVersion(d, n)); await a.edit("loaf/order-page/basket", [{ el: el(a, "<h1"), text: "New" }], one.id); await b.tx(s => s.move("loaf/order-page/basket", { design: "loaf/menu" })); await meet(a, b); alike(a, b); expect(a.html("loaf/menu/basket")).toContain("New");
  for (const m of [a, b]) { const x = m.at("loaf/menu").design; if (m === a) { await m.tx(s => s.closeVersion(x, "Menu one")); await meet(a, b); alike(a, b); } expect(m.store.blob(m.store.boards(x.id, 1)[0]!.hash)).toContain("New"); }
});
test("a comment that one Mac threw away and the other went on with is still there", async () => {
  for (const first of [0, 1]) { const { a, b } = await pair(); await say(a, "Rounder"); await meet(a, b); const [x, y] = first ? [a, b] : [b, a]; await remove(x!, "Rounder"); await change(y!, "Rounder", "Much rounder"); await meet(a, b); alike(a, b); expect(texts(a)).toEqual(["1 Much rounder"]); await remove(a, "Much rounder"); await meet(a, b); alike(a, b); expect(texts(b)).toEqual([]); }
});
test("an agent that turns out to be one from before is that one on the other Mac too, for whatever was said of it there meanwhile", async () => {
  const { a, b, one } = await pair(), early = await a.tx(s => s.session("claude", null, "/work", "Early")); await a.tx(s => s.visit(a.at("loaf/order-page").design.id, early.id)); await meet(a, b); await say(b, "For it", session(b, "Early")); await a.tx(s => s.bindSession(early.id, one.ext_id!)); await meet(a, b); alike(a, b); expect(row(a, "For it").to_session).toBe(one.id);
});
test("and also when that turns out while the Macs aren't connected", async () => {
  const { a, b } = await pair(), known = await a.tx(s => s.session("claude", "lasting", "/work", "Known")), first = await a.tx(s => s.session("claude", null, "/work", "First")); await meet(a, b);
  await end(a, b); await a.tx(s => s.bindSession(first.id, "lasting")); await say(b, "Which one?", session(b, "First")); await begin(a, b); await meet(a, b); alike(a, b); expect(row(a, "Which one?").to_session).toBe(known.id);
});
test("a finished design that is handed over goes on, on both Macs, and then waits for nobody on either", async () => {
  const { a, b, d, e, one } = await pair(); await a.tx(s => s.finish(d, true)); await meet(a, b); expect(b.store.yours()).toEqual([]);
  await b.tx(s => s.handOver(e, { boards: ["basket"], to: s.get<{ id: number }>("select id from session order by id desc")!.id })); await meet(a, b); alike(a, b); expect(looks(a)[0]!.designs[0]!.done).toBe(false);
  const built = a.store.toBuild(one.id); expect(built).toHaveLength(1); await a.tx(s => s.gotPages(built, true)); await a.tx(s => s.built(d, s.boards(d.id)[0]!, one.id, { state: "built", text: "Here.", picture: { image: `${"a".repeat(40)}.png`, w: 400, h: 300 } })); await meet(a, b); alike(a, b); expect(b.store.yours()).toHaveLength(1);
  await b.tx(s => s.finish(e, true)); await meet(a, b); alike(a, b); for (const m of [a, b]) expect(m.store.yours()).toEqual([]);
});
test("a comment isn't kept from its agent for changes that no Mac has any more", async () => {
  const { a, b } = await pair(), c = claims([a, b]), on = await b.agent("on"); await meet(a, b); await say(a, "Rounder", session(a, "Task on")); await meet(a, b); b.store.db.run(`update part set seen=json_set(seen, '$."a Mac before it was set back"', 99) where kind='comment'`); expect(await given(b, c.of(b), on.id)).toEqual(["Rounder"]);
});
test("a person says that two projects are one: an agent that worked in either still gets to its own board", async () => {
  const a = mac("Studio"), x = await a.agent("x"); for (const p of ["Loaf", "Cafe"]) { await a.repo(p); const d = await a.design("Order", p); await a.write(d, "Pay", `<h1>In ${p}</h1>`, x.id); await a.tx(s => s.visit(d.id, x.id)); await Bun.sleep(3); } const b = mac("Air"); await a.begin(); await b.begin(); await meet(a, b); const [p, q] = a.store.projects(); await a.tx(() => a.shared.isSame(p!.id, q!.id)); await meet(a, b); alike(a, b);
  for (const p of ["Loaf", "Cafe"]) { let html = `In ${p}`; try { html = a.store.head(a.store.resolve(`${p.toLowerCase()}/order/pay`, x.id).board!.id).doc.html; } catch (e) { if (!(e instanceof TwoOf)) throw e; } expect(html).toContain(`In ${p}`); }
});

/* ---- found by the third review ---- */

/** Both ways, whichever Mac speaks first. */
const eachWay = async (f: (meets: (a: Mac, b: Mac) => Promise<void>) => Promise<void>) => { await f(async (a, b) => { await carry(a, b); await meet(a, b); }); await f(async (a, b) => { await carry(b, a); await meet(a, b); }); };

test("an agent that only read a board hears that its address is another one now", async () => {
  const a = mac("Studio"), b = mac("Air"); await a.agent("x"); for (const m of [a, b]) { await m.repo("Loaf", `of ${m.name}`); await m.write(await m.design("Order"), "Pay", `<h1>By ${m.name}</h1>`); await Bun.sleep(3); }
  const y = await b.agent("y"); expect(b.store.resolve("loaf/order/pay", y.id).board).toBeTruthy(); await a.begin(); await b.begin(); await meet(a, b); alike(a, b); expect(() => b.store.resolve("loaf/order/pay", y.id)).toThrow(TwoOf);
});
test("a comment that was written while its board was moved goes along, and its agent answers that one", () => eachWay(async meets => {
  const { a, b, one } = await pair(), menu = await a.design("Menu"); await a.write(menu, "List", BOARD, one.id); await say(a, "Older", null, "loaf/menu/list"); await meet(a, b);
  await a.tx(s => s.move("loaf/order-page/basket", { design: "loaf/menu" })); await say(b, "Rounder", session(b, one.task!)); await meets(a, b); alike(a, b);
  const c = row(a, "Rounder"); expect(c.design_id).toBe(menu.id); expect(c.n).not.toBe(row(a, "Older").n); expect(a.store.resolve(`loaf/menu#c${c.n}`, one.id).comment!.id).toBe(c.id); expect(b.store.resolve("loaf/order-page#c1").comment!.id).toBe(row(b, "Rounder").id);
}));
test("what was said about several boards stays with the others when one of them was moved meanwhile", () => eachWay(async meets => {
  const { a, b, d, e, one } = await pair(); await a.design("Menu"); await a.write(d, "Pay", BOARD, one.id); await meet(a, b); await a.tx(s => s.move("loaf/order-page/basket", { design: "loaf/menu" })); await b.tx(s => s.commentAll(e, ["basket", "pay"], { text: "Calmer", state: "note" })); await meets(a, b); alike(a, b);
  for (const m of [a, b]) { const c = row(m, "Calmer"); expect(c.design_id).toBe(m.at("loaf/order-page").design.id); expect(m.store.aboutNow(c).boards.map(x => x.slug)).toEqual(["pay"]); expect(JSON.parse(c.boards!)).toHaveLength(2); }
}));
test("going back to a version doesn't touch a board that is in another design by now", () => eachWay(async meets => {
  const { a, b, d, one } = await pair(); await a.write(d, "Pay", BOARD, one.id); await a.write(await a.design("Menu"), "List", BOARD, one.id); await meet(a, b); const was = a.html("loaf/order-page/basket");
  await a.tx(s => s.closeVersion(d, "First")); await b.tx(s => s.move("loaf/order-page/basket", { design: "loaf/menu" })); await meets(a, b); await b.edit("loaf/menu/basket", [{ el: el(b, "<h1", "loaf/menu/basket"), text: "Newer" }]); await meet(a, b);
  const y = await a.agent("y"); a.store.resolve("loaf/order-page/basket", y.id); await a.tx(s => s.goOnFrom(d, 1)); await meet(a, b); alike(a, b);
  for (const m of [a, b]) { expect(m.html("loaf/menu/basket")).toContain("Newer"); expect(m.store.boards(m.at("loaf/order-page").design.id).map(x => x.slug).sort()).toEqual(["basket", "pay"]); expect(m.html("loaf/order-page/basket").replace(/ data-id="[^"]*"/g, "")).toBe(was.replace(/ data-id="[^"]*"/g, "")); } expect(() => a.store.resolve("loaf/order-page/basket", y.id)).toThrow(TwoOf);
}));
test("a board that is moved back leaves alone what a version had brought back in its place", async () => {
  const { a, b, d } = await pair(); await a.design("Menu"); await a.tx(s => s.closeVersion(d, "First")); await a.tx(s => s.move("loaf/order-page/basket", { design: "loaf/menu" })); await a.tx(s => s.goOnFrom(d, 1)); await a.edit("loaf/order-page/basket", [{ el: el(a, "<h1"), text: "Its own" }]); await a.tx(s => s.closeVersion(d, "Second")); const was = a.store.boards(d.id, 3).map(x => x.hash);
  await a.tx(s => s.putAway("loaf/order-page/basket", true)); await a.tx(s => s.move("loaf/menu/basket", { design: "loaf/order-page" })); await meet(a, b); alike(a, b); expect(was).toHaveLength(1); for (const m of [a, b]) expect(m.store.boards(m.at("loaf/order-page").design.id, 3).map(x => x.hash)).toEqual(was);
});
test("words that were changed after the agent had them go to it as well", () => eachWay(async meets => {
  for (const answered of [true, false]) {
    const { a, b, one } = await pair(), ca = claims([a, b]).of(a); await say(b, "Make it red", session(b, one.task!)); await meet(a, b); await change(b, "Make it red", "Make it blue"); expect(await given(a, ca, one.id)).toEqual(["Make it red"]); if (answered) await a.tx(s => s.answer(row(a, "Make it red"), one.id, { state: "done", text: "Made it red" }));
    await meets(a, b); alike(a, b); for (const m of [a, b]) expect(m.store.messages(row(m, "Make it red").id).map(x => x.text)).toEqual(["Make it red", ...(answered ? ["Made it red"] : []), "Make it blue"]); expect(row(b, "Make it red").state).toBe("sent"); expect(await given(a, ca, one.id)).toEqual(["Make it red"]); await meet(a, b); alike(a, b); expect(await given(a, ca, one.id)).toEqual([]);
  }
}));
test("words that were changed before the agent had them just change", () => eachWay(async meets => {
  const { a, b, one } = await pair(), ca = claims([a, b]).of(a); await say(b, "Make it red", session(b, one.task!)); await meet(a, b); await change(b, "Make it red", "Make it blue"); await meets(a, b); alike(a, b); expect(await given(a, ca, one.id)).toEqual(["Make it blue"]); await meet(a, b); expect(a.store.messages(row(a, "Make it blue").id)).toHaveLength(1);
}));
test("after a Mac was set back, a new agent isn't taken for the one that the copy didn't have", async () => {
  const { a, b, d } = await pair(); for (const m of [a, b]) await m.tx(() => m.shared.awake()); await meet(a, b); const copy = mkdtempSync(join(tmpdir(), "tackboard-mac-")); a.store.db.query("vacuum into ?").run(join(copy, "boards.db"));
  const start = (m: Mac, task: string) => m.tx(s => { const x = s.session("claude", null, "/work", task); s.visit(d.id, x.id); return x; }); await start(a, "First"); await meet(a, b); await say(b, "For the first", session(b, "First"));
  const c = mac("Studio", copy); await c.tx(() => c.shared.awake()); const second = await start(c, "Second"), me = c.shared.me.id, fork = c.shared.fork(b.shared.had[me]!, b.shared.eras(me)); await c.tx(() => c.shared.renew("id-again", fork!)); await meet(b, c); alike(b, c);
  expect(c.store.waitingFor(second.id)).toEqual([]); expect(b.store.get("select task from session where id=?", row(b, "For the first").to_session)).toEqual({ task: "First" });
});
test("a version keeps two boards that look the same, also after both were moved", () => eachWay(async meets => {
  const a = mac("Studio"), b = mac("Air"); for (const m of [a, b]) await m.repo(); const d = await a.design("Order page"); for (const n of ["Basket", "Another"]) await a.write(d, n, BOARD); await a.design("Menu"); await a.begin(); await b.begin(); await meet(a, b); const [x, y] = a.store.boards(d.id); expect(x!.hash).toBe(y!.hash); await a.tx(s => s.closeVersion(d, "First")); await meets(a, b);
  for (const n of ["basket", "another"]) { await a.tx(s => s.move(`loaf/order-page/${n}`, { design: "loaf/menu" })); await meets(a, b); } alike(a, b); for (const m of [a, b]) expect(m.store.boards(m.at("loaf/order-page").design.id, 1).map(x => x.slug).sort()).toEqual(["another", "basket"]);
}));
test("two drawings are put together once it is known who drew them", async () => {
  const { a, b, one } = await pair(), two = await b.agent("two"); await meet(a, b); await b.edit("loaf/order-page/basket", [{ el: el(b, "<h1"), text: "By b" }], two.id); await Bun.sleep(3); await a.edit("loaf/order-page/basket", [{ el: el(a, "<h1"), text: "By a" }], one.id);
  await carry(a, b, 1); await meet(a, b); alike(a, b); for (const m of [a, b]) expect(looks(m)[0]!.designs[0]!.boards[0]!.by).toBe(one.task!);
});
test("when both changed the words, and one was given to the agent, the other goes to it as well", () => eachWay(async meets => {
  for (const later of ["a", "b"]) {
    const { a, b, one } = await pair(), ca = claims([a, b]).of(a); await say(b, "Red", session(b, one.task!)); await meet(a, b); for (const m of later === "a" ? [b, a] : [a, b]) { await change(m, "Red", m === a ? "Green" : "Blue"); await Bun.sleep(3); } expect(await given(a, ca, one.id)).toEqual(["Green"]); await a.tx(s => s.answer(row(a, "Green"), one.id, { state: "done", text: "Made it green" }));
    await meets(a, b); alike(a, b); for (const m of [a, b]) expect(m.store.messages(row(m, "Green").id).map(x => x.text).sort()).toEqual(["Blue", "Green", "Made it green"]); expect(row(a, "Green").state).toBe("sent"); expect(await given(a, ca, one.id)).toHaveLength(1); await meet(a, b); alike(a, b); expect(await given(a, ca, one.id)).toEqual([]);
  }
}));
test("a comment that is brought back is on its board, also when that was moved while it was gone", async () => {
  const { a, b, d } = await pair(); await a.design("Menu"); await say(a, "Rounder"); await remove(a, "Rounder"); await a.tx(s => s.move("loaf/order-page/basket", { design: "loaf/menu" })); await undoDelete(a); expect(row(a, "Rounder").design_id).not.toBe(d.id); await meet(a, b); alike(a, b); expect(b.store.resolve("loaf/order-page#c1").comment!.id).toBe(row(b, "Rounder").id);
});

/* ---- found by the fourth review ---- */

const polls = (m: Mac, c: Claims, by: number) => uses(m, by, "comments", {}, (cs, ps) => c.may(cs, ps));
const reads = (m: Mac, ref: string) => m.store.boards(m.at(ref).design.id).map(x => x.slug).sort();
/** The service stops, and starts again with what it had saved. */
const restart = async (m: Mac) => { m.store.close(); const n = mac(m.name, m.dir); macs.splice(macs.indexOf(m), 1); await n.tx(() => { n.shared.awake(); n.shared.learn(); }); return n; };

test("an agent that asks for its comments gets words that were changed meanwhile as well", () => eachWay(async meets => {
  const { a, b, one } = await pair(), c = claims([a, b]).of(a); await say(b, "Red", session(b, one.task!)); await meet(a, b); await change(b, "Red", "Blue"); expect(await polls(a, c, one.id)).toContain("Red"); await uses(a, one.id, "answer", { comment: "loaf/order-page#c1", state: "done", text: "Painted red" });
  await meets(a, b); alike(a, b); expect(row(b, "Red").state).toBe("sent"); expect(await polls(a, c, one.id)).toContain("Blue"); await uses(a, one.id, "answer", { comment: "loaf/order-page#c1", state: "done", text: "Painted blue" }); await meet(a, b); alike(a, b);
  for (const m of [a, b]) expect(m.store.messages(row(m, "Red").id).map(x => x.text)).toEqual(["Red", "Painted red", "Blue", "Painted blue"]); expect(await polls(a, c, one.id)).toBe("No comments are waiting for you.");
}));
test("words that an agent only hears when it answers don't go out to it again", async () => {
  const { a, b, one } = await pair(), c = claims([a, b]).of(a); await a.design("Menu"); await say(b, "Red", session(b, one.task!)); await meet(a, b); await given(a, c, one.id); await meet(a, b); await b.tx(s => s.reply(row(b, "Red"), "Blue")); await meet(a, b);
  const answer = (text: string) => uses(a, one.id, "answer", { comment: "loaf/order-page#c1", state: "done", text }); expect(await answer("Painted red")).toContain("Blue"); await answer("Painted blue"); await b.tx(s => s.move("loaf/order-page/basket", { design: "loaf/menu" })); await meet(a, b); alike(a, b); expect(row(a, "Red").state).toBe("done"); expect(await polls(a, c, one.id)).toBe("No comments are waiting for you.");
});
test("an agent doesn't draw over another board that has the address of the one it read", () => eachWay(async meets => {
  const { a, b, one } = await pair(); await a.write(await a.design("Menu"), "List", BOARD, one.id); await a.write(await a.design("Ship"), "Basket", "<h1>Of ships</h1>", one.id); await meet(a, b); const y = await a.agent("y"); await uses(a, y.id, "read", { board: "loaf/order-page/basket" });
  await b.tx(s => s.move("loaf/order-page/basket", { design: "loaf/menu" })); await b.tx(s => s.move("loaf/ship/basket", { design: "loaf/order-page" })); await meets(a, b); alike(a, b);
  const draws = (design: string) => uses(a, y.id, "write", { design, board: "basket", html: "<h1>Redrawn</h1>", base: 1 });
  await expect(draws("loaf/order-page")).rejects.toThrow("loaf/menu/basket"); await a.tx(s => s.remember("loaf/order-page/basket", "board", a.at("loaf/menu/basket").board!.id)); await expect(uses(a, y.id, "order", { design: "loaf/order-page", boards: ["basket"] })).rejects.toThrow(TwoOf); await meet(a, b); for (const m of [a, b]) expect(m.html("loaf/order-page/basket")).toContain("Of ships"); await draws("loaf/menu"); await meet(a, b); alike(a, b); expect(b.html("loaf/menu/basket")).toContain("Redrawn");
}));
test("a version keeps a board and what stayed of it, when both are there", () => eachWay(async meets => {
  const { a, b, d } = await pair(); await a.design("Menu"); await a.tx(s => s.closeVersion(d, "First")); await meets(a, b); await a.tx(s => s.move("loaf/order-page/basket", { design: "loaf/menu" })); await meets(a, b); await a.tx(s => s.goOnFrom(d, 1)); await meets(a, b); await a.tx(s => s.move("loaf/menu/basket", { design: "loaf/order-page" })); await meets(a, b);
  expect(reads(a, "loaf/order-page")).toEqual(["basket", "basket-2"]); await a.tx(s => s.closeVersion(d, "Both")); await meets(a, b); await say(b, "Anything"); await meet(a, b); alike(a, b); for (const m of [a, b]) expect(m.store.boards(m.at("loaf/order-page").design.id, 3).map(x => x.slug).sort()).toEqual(["basket", "basket-2"]);
}));
test("going back to a version keeps what was there just before", () => eachWay(async meets => {
  const { a, b, d, one } = await pair(), menu = await a.design("Menu"); await a.write(menu, "List", BOARD, one.id); await a.tx(s => s.closeVersion(menu, "First")); await meet(a, b); for (const n of ["One", "Two", "Three"]) await a.tx(s => s.closeVersion(d, n)); await a.edit("loaf/order-page/basket", [{ el: el(a, "<h1"), text: "Newest" }]); await b.tx(s => s.move("loaf/order-page/basket", { design: "loaf/menu" })); await meets(a, b); alike(a, b);
  for (const m of [a, b]) expect(m.html("loaf/menu/basket")).toContain("Newest"); const was = a.store.boards(menu.id).map(x => x.hash).sort(); await a.tx(s => s.goOnFrom(menu, 1)); await meet(a, b); alike(a, b); for (const m of [a, b]) expect(m.store.boards(m.at("loaf/menu").design.id, 2).map(x => x.hash).sort()).toEqual(was);
}));
test("a comment has its own address, also before it has followed its board", async () => {
  const { a, b, one } = await pair(), menu = await a.design("Menu"); await a.write(menu, "List", BOARD, one.id); await say(a, "Older", null, "loaf/menu/list"); await meet(a, b); await a.tx(s => s.move("loaf/order-page/basket", { design: "loaf/menu" })); await say(b, "Rounder", session(b, one.task!)); a.shared.others = () => []; const c = claims([a, b]).of(a), all = b.shared.since(b.shared.me.id, a.shared.had[b.shared.me.id] ?? 0)!; await a.tx(() => a.shared.take(JSON.parse(JSON.stringify({ ...all, more: true }))));
  const said = await polls(a, c, one.id), at = /(\S+#c\d+)/.exec(said)![1]!; expect(said).toContain("Rounder"); expect(a.store.resolve(at, one.id).comment!.id).toBe(row(a, "Rounder").id); await meet(a, b); await uses(a, one.id, "answer", { comment: at, state: "working" }); await uses(a, one.id, "answer", { comment: at, state: "done", text: "Done second" }); await meet(a, b); alike(a, b);
  for (const m of [a, b]) { expect(m.store.messages(row(m, "Rounder").id).map(x => x.text)).toEqual(["Rounder", "Done second"]); expect(m.store.messages(row(m, "Older").id)).toHaveLength(1); }
});
test("a restart in the middle of what another Mac says loses no correction", async () => {
  const { a, b, one } = await pair(), ca = claims([a, b]).of(a); await say(b, "Red", session(b, one.task!)); await meet(a, b); await change(b, "Red", "Blue"); await polls(a, ca, one.id); await uses(a, one.id, "answer", { comment: "loaf/order-page#c1", state: "done", text: "Painted red" }); await b.write(b.at("loaf/order-page").design, "Later", "<h1>Later</h1>");
  let from = a.shared.had[b.shared.me.id] ?? 0, n = a; for (let x; (x = b.shared.since(b.shared.me.id, from, 1)); from = x.to) { const wire = JSON.parse(JSON.stringify(x)); await n.tx(s => { for (const p of wire.parts) if (p.kind === "rev" && p.part === "made") s.putBlob(b.store.blob(JSON.parse(p.val).hash)); n.shared.take(wire); }); if (x.more) n = await restart(n); }
  expect(row(n, "Red").state).toBe("sent"); expect(await polls(n, claims([n, b]).of(n), one.id)).toContain("Blue"); await meet(n, b); alike(n, b);
});
test("the first agent after an empty Mac was set back isn't taken for the one that the copy didn't have", async () => {
  const a = mac("Studio"), b = mac("Air"); await a.agent(); await a.repo(); const d = await a.design("Order page"); await a.write(d, "Basket", BOARD); await a.begin(); await b.begin(); await meet(a, b); const copy = mkdtempSync(join(tmpdir(), "tackboard-mac-")); b.store.db.query("vacuum into ?").run(join(copy, "boards.db"));
  const start = (m: Mac, task: string) => m.tx(s => { const x = s.session("claude", null, "/work", task); s.visit(m.at("loaf/order-page").design.id, x.id); return x; }); await start(b, "First"); await meet(a, b); await say(a, "For the first", session(a, "First"));
  const c = mac("Air", copy); await c.tx(() => c.shared.awake()); const second = await start(c, "Second"), fork = c.shared.fork(a.shared.had[c.shared.me.id]!, a.shared.eras(c.shared.me.id)); await c.tx(() => c.shared.renew("id-again", fork!)); await meet(a, c); alike(a, c); expect(c.store.waitingFor(second.id)).toEqual([]);
});
test("a phone that says it in other words to the other Mac sends it there, and its words are shown to the person", async () => {
  const lost: string[] = [], { a, b, one } = await pair(), book = (m: Mac) => new Book(m.store), leave = (m: Mac, text: string, to: number) => m.tx(s => take(s, { ref: "loaf/order-page", to, say: [{ board: "loaf/order-page/basket", el: el(m, "<h1"), text, once: "a".repeat(22), to } as any], send: [] }, book(m), u => { lost.push(u.text); }));
  await a.tx(s => { const { design, board } = s.resolve("loaf/order-page/basket"), c = s.comment(design, board!, { el: el(a, "<h1"), text: "Red", state: "waiting", to: null }); book(a).firstTime("a".repeat(22)); book(a).became("a".repeat(22), c.id, "Red"); }); await meet(a, b); await leave(b, "Blue", session(b, one.task!)); expect(b.store.all<any>("select text from msg").map(x => x.text)).toEqual(["Red"]); expect(lost).toEqual(["Blue"]); await meet(a, b); alike(a, b); expect(await polls(a, claims([a, b]).of(a), one.id)).toContain("Red");
});
test("an agent that worked on something private is known by name once that is shared, or once it works on something shared", async () => {
  const { a, b } = await pair(); for (const again of [true, false]) { const p = await a.tx(s => s.project(`/private-${again}`, `Private ${again}`)); await a.tx(() => a.shared.apart(p.id, true)); const x = await a.tx(s => s.session("claude", `x-${again}`, "/work/x", `Secret ${again}`)); await a.tx(s => s.visit(s.design(p.id, "Plan").id, x.id)); await meet(a, b);
    expect(b.store.get("select 1 from session where task=?", `Secret ${again}`)).toBeNull(); if (again) await a.tx(() => a.shared.apart(p.id, false)); else await a.tx(s => s.visit(a.at("loaf/order-page").design.id, x.id)); await meet(a, b); expect(b.store.get("select 1 from session where task=?", `Secret ${again}`)).not.toBeNull(); }
});

/* ---- found by any order of events ---- */

const answers = (m: Mac, by: number, state: "done" | "question", text: string) => uses(m, by, "answer", { comment: "loaf/order-page#c1", state, text });
const passes = (m: Mac, by: number) => m.store.passedFrom(by).map(x => `${x.ref} ${x.why}`);
test("an agent that read a comment hears that it went to another one, however the other Mac sent it on", () => eachWay(async meets => {
  const { a, b, one } = await pair(), c = claims([a, b]).of(a), y = await b.agent("y"); await say(b, "Red", session(b, one.task!)); await meet(a, b); await polls(a, c, one.id); await answers(a, one.id, "question", "Which red?"); await meet(a, b);
  await b.tx(s => s.giveTo(row(b, "Red"), session(b, one.task!))); await meet(a, b); await b.tx(s => s.giveTo(row(b, "Red"), y.id)); await meets(a, b); alike(a, b); expect(passes(a, one.id)).toEqual(["loaf/order-page#c1 given"]);
}));
test("an agent hears that it has a comment no more, when both Macs gave it to somebody else", () => eachWay(async meets => {
  const { a, b, one } = await pair(), c = claims([a, b]).of(a), y = await b.agent("y"), z = await a.agent("z"); await say(a, "Red", one.id); await polls(a, c, one.id); await answers(a, one.id, "question", "Which red?"); await meet(a, b); await b.tx(s => s.giveTo(row(b, "Red"), y.id)); await meet(a, b);
  await b.tx(s => s.giveTo(row(b, "Red"), session(b, one.task!))); await Bun.sleep(3); await a.tx(s => s.giveTo(row(a, "Red"), z.id)); await meets(a, b); alike(a, b); expect(row(a, "Red").to_session).toBe(z.id); expect(passes(a, one.id)).toEqual(["loaf/order-page#c1 given"]);
}));
test("a comment that was taken back and is open again goes out with the words it got meanwhile", () => eachWay(async meets => {
  const { a, b, one } = await pair(), c = claims([a, b]).of(a); await say(b, "Red", session(b, one.task!)); await meet(a, b); await change(b, "Red", "Blue"); await polls(a, c, one.id); await answers(a, one.id, "question", "Which red?"); const { decision } = await a.tx(s => s.takeBack(row(a, "Red"))); await meets(a, b); alike(a, b);
  await a.tx(s => s.undo({ id: decision! })); await meet(a, b); alike(a, b); expect(await polls(a, c, one.id)).toContain("Blue");
}));
test("taking back one of two things that an agent hasn't read leaves it the other", () => eachWay(async meets => {
  const { a, b, one } = await pair(), c = claims([a, b]).of(a); await say(b, "Red", session(b, one.task!)); await meet(a, b); await change(b, "Red", "Blue"); await b.tx(s => s.reply(row(b, "Blue"), "Rounder")); await polls(a, c, one.id); await answers(a, one.id, "question", "Which red?"); await meets(a, b); alike(a, b);
  const unread = () => ["Blue", "Rounder"].filter(t => row(a, t)); expect(unread()).toHaveLength(2); await a.tx(s => s.takeBack(a.store.get<Comment>("select * from comment")!)); await meet(a, b); alike(a, b); const [left] = unread(); expect(unread()).toHaveLength(1); expect(await polls(a, c, one.id)).toContain(left!);
}));
test("a comment keeps its agent, also when it changes here before anything else is known of that agent", async () => {
  const { a, b, one } = await pair(); await a.write(await a.design("Menu"), "List", BOARD, one.id); await meet(a, b); const x = await a.agent("x"); await say(a, "Red", x.id); const [of] = a.shared.val(a.store.get<{ gid: string }>("select gid from gid where kind='session' and id=?", String(x.id))!.gid, "is") ? [a.store.get<{ gid: string }>("select gid from gid where kind='session' and id=?", String(x.id))!.gid] : [];
  // The first half of what Studio says. What it says of that agent is in the other half.
  const all = JSON.parse(JSON.stringify(a.shared.since(a.shared.me.id, b.shared.had[a.shared.me.id] ?? 0)!)); await b.tx(() => b.shared.take({ ...all, more: true, parts: all.parts.filter((p: { gid: string }) => p.gid !== of) })); expect(row(b, "Red").to_session).toBeNull(); await b.tx(s => s.move("loaf/order-page/basket", { design: "loaf/menu" }));
  const wire = JSON.parse(JSON.stringify(b.shared.since(b.shared.me.id, a.shared.had[b.shared.me.id] ?? 0)!)); await a.tx(() => a.shared.take(wire)); expect(row(a, "Red").to_session).toBe(x.id); expect(row(a, "Red").design_id).toBe(a.at("loaf/menu").design.id);
});
test("two Macs that speak at the same time still come to the same", async () => {
  const { a, b, one } = await pair(), c = claims([a, b]).of(a); await say(a, "Red", one.id); await polls(a, c, one.id); await answers(a, one.id, "question", "Which red?"); await meet(a, b);
  const says = (m: Mac, to: Mac) => JSON.parse(JSON.stringify(m.shared.since(m.shared.me.id, to.shared.had[m.shared.me.id] ?? 0)!)); await b.tx(s => s.takeBack(row(b, "Red"))); await Bun.sleep(3); await a.tx(s => s.reply(row(a, "Red"), "Dark red"));
  // Each has said something and hasn't heard the other. Meanwhile the agent answers.
  const fromA = says(a, b), fromB = says(b, a); await polls(a, c, one.id); await answers(a, one.id, "question", "This one?"); await b.tx(() => b.shared.take(fromA)); await a.tx(() => a.shared.take(fromB)); await meet(a, b); alike(a, b);
});
test("words that were set aside while a transfer was cut in half don't show twice", async () => {
  const { a, b, one } = await pair(), c = claims([a, b]).of(a); await say(b, "Red", session(b, one.task!)); await meet(a, b); await change(a, "Red", "Blue"); await Bun.sleep(3); await change(b, "Red", "Green"); await polls(a, c, one.id); await answers(a, one.id, "question", "Which blue?");
  await carry(a, b); let from = a.shared.had[b.shared.me.id] ?? 0; for (let x; (x = b.shared.since(b.shared.me.id, from, 1)); from = x.to) { const wire = JSON.parse(JSON.stringify(x)); delete wire.more; await a.tx(() => a.shared.take(wire)); } await meet(a, b); alike(a, b);
  expect(a.store.messages(row(a, "Blue").id).map(x => x.text).sort()).toEqual(["Blue", "Green", "Which blue?"]);
});
test("an agent hears that it has a comment no more, also after another one here read it", async () => {
  const { a, b, one } = await pair(), c = claims([a, b]).of(a), z = await a.agent("z"); await say(a, "Red", one.id); await polls(a, c, one.id); await uses(a, one.id, "answer", { comment: "loaf/order-page#c1", state: "working" }); await meet(a, b); await a.tx(s => s.giveTo(row(a, "Red"), z.id)); await polls(a, c, z.id);
  const { decision } = await b.tx(s => s.takeBack(row(b, "Red"))); await b.tx(s => s.undo({ id: decision! })); await Bun.sleep(3); await answers(a, z.id, "question", "Which red?"); await meet(a, b); await meet(a, b); alike(a, b); expect(row(a, "Red").to_session).toBe(z.id); expect(passes(a, one.id)).toEqual(["loaf/order-page#c1 given"]);
});
test("a note that both brought back while they were apart has its words once", async () => {
  const { a, b } = await pair(); await say(a, "Red"); await meet(a, b); await remove(a, "Red"); await meet(a, b); await end(a, b); for (const m of [a, b]) { await undoDelete(m); await Bun.sleep(3); } await begin(a, b); await meet(a, b); alike(a, b); expect(texts(a)).toEqual(["1 Red"]);
});
test("nothing waits for a comment that is gone", async () => {
  const { a, b, one } = await pair(), c = claims([a, b]).of(a); const d = await say(a, "Red", one.id), sent = a.store.get<{ id: number }>("select max(id) id from decision where kind='send'")!.id; await polls(a, c, one.id); await a.tx(s => s.undo({ id: sent })); expect(row(a, "Red").id).toBe(d.id); await meet(a, b); await remove(a, "Red"); await a.tx(s => s.toldPassed(one.id, a.store.all<{ c: number }>("select comment_id c from passed").map(x => x.c))); await meet(a, b); alike(a, b);
});
test("what is said on a board while only half of its move is here stays with the board", async () => {
  for (const back of [false, true]) {
    const { a, b, d } = await pair(); await a.design("Menu"); await a.tx(s => s.closeVersion(d, "First")); await meet(a, b); await a.tx(s => s.move("loaf/order-page/basket", { design: "loaf/menu" })); let from = b.shared.had[a.shared.me.id] ?? 0, said = false;
    for (let x; (x = a.shared.since(a.shared.me.id, from, 1)); from = x.to) { const wire = JSON.parse(JSON.stringify(x)); await b.tx(() => b.shared.take(wire)); const left = b.store.get<{ id: number }>("select cast(g.id as integer) id from gid g join part p on p.gid=g.gid where g.kind='board' and p.part='made' and p.val like '%\"of\"%'"); if (!said && x.more && left && b.store.head(left.id).hash !== null) { const { d: design, slug } = b.store.get<{ d: number; slug: string }>("select design_id d, slug from board where id=?", left.id)!; await b.tx(s => { const on = s.boards(design).find(x => x.slug === slug)!; s.comment(s.get<any>("select * from design where id=?", design)!, on, { el: b.store.head(left.id).doc.nodes.find(n => n.id)!.id!, text: "Rounder", state: "note" }); }); said = true; } }
    expect(said).toBe(true); if (back) await a.tx(s => s.move("loaf/menu/basket", { design: "loaf/order-page" })); await meet(a, b); alike(a, b); for (const m of [a, b]) { const at = m.at(back ? "loaf/order-page/basket" : "loaf/menu/basket"); expect(row(m, "Rounder").board_id).toBe(at.board!.id); expect(row(m, "Rounder").design_id).toBe(at.design.id); }
  }
});

/* ---- found by the fifth review ---- */

const phone = (m: Mac, own = true) => { const numbers = new Numbers(m.store, m.shared), book = new Book(m.store); return { numbers, ask: allowed({ store: m.store, numbers, before: book, acts: { comment: (b: any) => m.tx(s => { const { design, board } = s.resolve(b.board), c = s.comment(design, board!, { ...b, state: "waiting" }); b.made(c.id); return c; }), give: (b: any) => m.tx(s => s.giveTo(s.get<Comment>("select * from comment where id=?", b.id)!, Number(b.to))) } } as any), leave: (say: object[]) => m.tx(s => take(s, numbers.left({ ref: "loaf/order-page", to: null, say: say as any, send: [] }, own), book, () => {})) }; };
const ONCE = "b".repeat(22);

test("an agent that read a comment and then got more words for it is asked which one it means", () => eachWay(async meets => {
  const { a, b, one } = await pair(), c = claims([a, b]), x = await a.agent("x"), y = await b.agent("y"); await meet(a, b); await say(b, "Green", y.id); await Bun.sleep(3); await say(a, "Red", x.id); await polls(a, c.of(a), x.id); await a.tx(s => s.reply(row(a, "Red"), "Dark red")); await meets(a, b); alike(a, b);
  expect(row(a, "Green").n).toBe(1); await expect(answers(a, x.id, "done", "Made red")).rejects.toThrow(TwoOf); await meet(a, b); for (const m of [a, b]) { expect(row(m, "Green").state).toBe("sent"); expect(row(m, "Red").state).toBe("sent"); } expect(await polls(b, c.of(b), y.id)).toContain("Green"); void one;
}));
test("an agent that waits gets everything that is counted as given to it", async () => {
  const m = mac("Studio"), one = await m.agent(); await m.repo(); const d = await m.design("Order page"); await m.write(d, "Basket", BOARD, one.id); const v = new Deliver(m.store, "true"), asked: (() => void)[] = []; let gate = false;
  v.may = async (cs, ps) => { if (gate && cs.length) await new Promise<void>(ok => asked.push(ok)); return [cs, ps]; }; const wait = () => TOOLS.find(t => t.name === "canvas_comments")!.run({ wait_seconds: 5 }, { store: m.store, session: one, deliver: v } as unknown as Ctx);
  // The second one is said while it is asked whether the first may go out, and again while it is asked for the second time.
  const heard = wait(); gate = true; await say(m, "First", one.id); while (!asked.length) await Bun.sleep(5); await say(m, "Second", one.id); asked.shift()!(); while (!asked.length) await Bun.sleep(5); await say(m, "Third", one.id); gate = false; asked.shift()!(); let text = (await heard).text!;
  expect(m.store.all("select 1 from comment where state='working'").length).toBeGreaterThan(0); for (const t of ["First", "Second", "Third"]) { if (row(m, t).state === "working") expect(text).toContain(t); expect(text.split(t).length).toBeLessThanOrEqual(2); } if (row(m, "Third").state === "sent") text += (await wait()).text; for (const t of ["First", "Second", "Third"]) { expect(text).toContain(t); expect(row(m, t).state).toBe("working"); } v.stop();
});
test("what a phone sent through one Mac stays sent, when the other one only had it as a draft", async () => {
  for (const words of ["Red", "Blue"]) await eachWay(async meets => {
    const { a, b, one } = await pair(), e = el(a, "<h1"); await phone(a).ask("comment", { board: "loaf/order-page/basket", el: e, text: "Red", once: ONCE, to: null }); await phone(b).leave([{ board: "loaf/order-page/basket", el: e, text: words, once: ONCE, to: phone(b).numbers.out("session", session(b, one.task!)) }]);
    expect(b.store.get<Comment>("select * from comment")!.state).toBe("sent"); await meets(a, b); alike(a, b); for (const m of [a, b]) { const [c, ...more] = m.store.all<Comment>("select * from comment"); expect(more).toEqual([]); expect(c).toMatchObject({ state: "sent", to_session: session(m, one.task!) }); } expect(await polls(a, claims([a, b]).of(a), one.id)).toContain(words);
  });
});
test("a phone can't give a comment to an agent that the Mac hasn't heard of", async () => {
  const { a, b, one } = await pair(); await say(a, "Red", one.id); await meet(a, b); const late = await a.agent("late"), to = phone(a).numbers.out("session", late.id), id = phone(b).numbers.out("comment", row(b, "Red").id);
  await expect(phone(b).ask("give", { id, to })).rejects.toThrow("isn’t known"); await expect(phone(b).ask("send", { design: "loaf/order-page", to: [[id, to]] })).rejects.toThrow("isn’t known"); expect(row(b, "Red").to_session).toBe(session(b, one.task!)); await meet(a, b); await phone(b).ask("give", { id, to }); expect(row(b, "Red").to_session).toBe(session(b, late.task!));
});
/** The board that an address means goes to another design, and another one gets the address. */
const swapped = async (m: Mac) => { for (const x of ["Menu", "Shelf"]) await m.design(x); await m.write(m.at("loaf/shelf").design, "Basket", BOARD.replace("Loaf", "Other")); await m.tx(s => s.move("loaf/order-page/basket", { design: "loaf/menu" })); await m.tx(s => s.move("loaf/shelf/basket", { design: "loaf/order-page" })); };
test("an agent that only put boards in order doesn't get to another one by the same address", () => eachWay(async meets => {
  const { a, b } = await pair(), x = await a.agent("x"); await uses(a, x.id, "order", { design: "loaf/order-page", first: [{ board: "basket", why: "The list" }] }); await swapped(b); await meets(a, b); alike(a, b);
  await expect(uses(a, x.id, "order", { design: "loaf/order-page", first: [{ board: "basket", why: "Again" }] })).rejects.toThrow(TwoOf);
}));
test("what a phone left is about the board it showed, also when its address is another one's by now", async () => {
  const { a, b, one } = await pair(), p = phone(a), on = p.numbers.out("board", a.at("loaf/order-page/basket").board!.id), to = p.numbers.out("session", one.id), c = { board: "loaf/order-page/basket", on, el: el(a, "<h1"), to }; await swapped(a); await p.leave([{ ...c, text: "Red", once: ONCE }]); await p.ask("comment", { ...c, text: "Blue", once: "c".repeat(22) });
  const was = a.at("loaf/menu/basket").board!.id; expect(row(a, "Red")).toMatchObject({ board_id: was, state: "sent" }); expect(row(a, "Blue").board_id).toBe(was);
  // The other Mac hasn't heard of the move, and has it where it was.
  await phone(b).leave([{ ...c, text: "Green", once: "d".repeat(22) }]); await meet(a, b); alike(a, b); for (const m of [a, b]) expect(row(m, "Green").board_id).toBe(m.at("loaf/menu/basket").board!.id);
  // Gone: it is said about the design, never about the other board.
  await a.tx(s => s.removeBoard(a.at("loaf/menu").design, a.at("loaf/menu/basket").board!, null)); await p.leave([{ ...c, text: "Grey", once: "e".repeat(22) }]); if (a.store.get("select 1 from msg where text='Grey'")) expect(row(a, "Grey").board_id).toBe(0); await expect(p.ask("comment", { ...c, text: "Black", once: "f".repeat(22) })).rejects.toThrow("isn’t there any more");
});
test("words that came while an answer was kept go out when that is undone", () => eachWay(async meets => {
  const { a, b, one } = await pair(), c = claims([a, b]).of(a); await say(a, "Red", one.id); await meet(a, b); await b.tx(s => s.editDraft(row(b, "Red"), { text: "Blue" })); await polls(a, c, one.id); await answers(a, one.id, "done", "Made red"); await a.tx(s => s.keepResult(row(a, "Made red"))); await meets(a, b); alike(a, b);
  await a.tx(s => s.undo({ design: a.at("loaf/order-page").design.id })); await meet(a, b); alike(a, b); expect(await polls(a, c, one.id)).toContain("Blue");
}));
test("an agent hears that what it read isn't sent any more, also when more was said since", async () => {
  const { a, b, one } = await pair(); await say(a, "Red", one.id); const sent = a.store.get<{ id: number }>("select max(id) id from decision where kind='send'")!.id; await polls(a, claims([a, b]).of(a), one.id); await a.tx(s => s.reply(row(a, "Red"), "Dark red")); expect(await a.tx(s => s.undo({ id: sent }))).toMatchObject({ told: true }); expect(passes(a, one.id)).toEqual(["loaf/order-page#c1 whole"]);
});
test("a picture stays here when the person says so while it is being read", async () => {
  let cut = false, told = 0; const said: any[] = [], link = new Link({ shared: { staying: true, isCut: () => cut }, cargo: { html: () => null }, spoke: () => {}, pictures: { staysHere: () => cut, has: () => told++, give: async (name: string) => { await Bun.sleep(1); cut = true; return { head: { pic: name, from: 0, size: 3 }, body: new Uint8Array(3) }; } } } as any, "air");
  Object.defineProperty(link, "there", { value: true }); (link as any).talk = { say: (h: unknown, body?: Uint8Array) => said.push([h, body?.length ?? 0]) }; await link.take({ img: "bread.png", from: 0 } as any, new Uint8Array()); expect(said).toEqual([[{ nopic: "bread.png" }, 0]]); expect(told).toBe(0);
});

/* ---- found by random orders with a phone ---- */

test("a comment that two Macs got from one phone keeps its words when they are connected later", async () => {
  const a = mac("Studio"), b = mac("Air"); for (const m of [a, b]) { await m.repo(); const d = await m.design("Order page"), one = await m.agent(m.name); await m.write(d, "Basket", BOARD, one.id); await phone(m).leave([{ board: "loaf/order-page/basket", el: el(m, "<h1"), text: "Red", once: ONCE, to: null }]); await Bun.sleep(3); }
  await begin(a, b); await meet(a, b); alike(a, b); for (const m of [a, b]) expect(texts(m)).toEqual(["1 Red"]);
  await end(a, b); await begin(a, b); await meet(a, b); alike(a, b); for (const m of [a, b]) expect(texts(m)).toEqual(["1 Red"]);
});
test("a phone that sends its first words again doesn't change what was said after them", async () => {
  const { a, one } = await pair(), c = { board: "loaf/order-page/basket", el: el(a, "<h1"), once: ONCE, to: null }; await phone(a).leave([{ ...c, text: "Red" }]); const id = row(a, "Red").id; await a.tx(s => s.giveTo(row(a, "Red"), one.id)); await a.tx(s => s.handed(s.waitingFor(one.id))); await a.tx(s => s.reply(row(a, "Red"), "Dark red"));
  a.store.run("update comment set state='waiting' where id=?", id); await phone(a).leave([{ ...c, text: "Blue" }]); expect(a.store.messages(id).map(m => m.text)).toEqual(["Red", "Dark red"]);
});
test("what the person says goes out even when another Mac took the last round", () => eachWay(async meets => {
  const { a, b, one } = await pair(), c = claims([a, b]); await say(a, "Red", one.id); await meet(a, b); await polls(a, c.of(a), one.id); const was = row(a, "Red").asked_at!; await a.tx(s => s.reply(row(a, "Red"), "Dark red")); expect(row(a, "Red").asked_at).not.toBe(was); await meets(a, b); alike(a, b); expect(await polls(a, c.of(a), one.id)).toContain("Dark red");
  // Taken back, which its agent hears, and given back: that is one more time as well.
  const r = row(a, "Red").asked_at!, { decision } = await a.tx(s => s.takeBack(row(a, "Red"))); await a.tx(s => s.toldPassed(one.id, [row(a, "Red").id])); await a.tx(s => s.undo({ id: decision! })); expect([row(a, "Red").state, row(a, "Red").withdrawn, a.store.hadBefore(row(a, "Red").id)]).toEqual(["sent", null, []]); expect(row(a, "Red").asked_at).not.toBe(r); expect(await polls(a, c.of(a), one.id)).toContain("Red");
}));
test("a comment goes along with its agent, wherever what the other Mac says is cut off", async () => {
  const { a, b } = await pair(), known = await a.tx(s => s.session("claude", "lasting", "/work", "Known")), first = await a.tx(s => s.session("claude", null, "/work", "First")); await say(a, "Which one?", first.id); await meet(a, b);
  await end(a, b); await a.tx(s => s.bindSession(first.id, "lasting")); await begin(a, b); let n = 0;
  await carry(a, b, 1, () => { n++; expect(b.store.get("select 1 from session where id=?", row(b, "Which one?").to_session)).not.toBeNull(); });
  await meet(a, b); alike(a, b); expect(n).toBeGreaterThan(3); expect(row(a, "Which one?").to_session).toBe(known.id); expect(b.shared.g("session", row(b, "Which one?").to_session)).toBe(a.shared.g("session", known.id)); expect(await polls(a, claims([a, b]).of(a), known.id)).toContain("Which one?");
});
test("two Macs that send out the same comment again don't make the same round of it", async () => {
  const { a, b, one } = await pair(), c = claims([a, b]); await say(a, "Red", one.id); await polls(a, c.of(a), one.id); await meet(a, b); await a.tx(s => s.reply(row(a, "Red"), "Dark red")); await Bun.sleep(3); await b.tx(s => s.reply(row(b, "Red"), "Light red")); expect(row(a, "Red").asked_at).not.toBe(row(b, "Red").asked_at);
  await meet(a, b); alike(a, b); const told = await polls(a, c.of(a), one.id); expect(told).toContain("Dark red"); expect(told).toContain("Light red");
});
test("rounds that are made in the same moment are still two", async () => {
  const { a, b, one } = await pair(), c = claims([a, b]), now = Date.now; await say(a, "Red", one.id); await polls(a, c.of(a), one.id); await meet(a, b); const at = now() + 5;
  try { Date.now = () => at; await a.tx(s => s.reply(row(a, "Red"), "Dark red")); await b.tx(s => s.reply(row(b, "Red"), "Light red")); const first = row(a, "Red").asked_at; expect(first).not.toBe(row(b, "Red").asked_at); await a.tx(s => s.takeBack(row(a, "Red"))); await a.tx(s => s.reply(row(a, "Red"), "Deep red")); expect(row(a, "Red").asked_at).not.toBe(first); } finally { Date.now = now; }
});
test("a comment goes out also when a reply to it is taken back after the other Mac had its round", async () => {
  const { a, b, one } = await pair(), c = claims([a, b]), two = await b.agent("two"); await meet(a, b); await say(a, "Red", one.id); await meet(a, b); await a.tx(s => s.reply(row(a, "Red"), "Dark red")); await Bun.sleep(3);
  // The other Mac gives it on, which takes the round, and then what was said here stands.
  await give(b, c.of(b), "Red", two.id); await a.tx(s => s.takeBack(row(a, "Red"))); await meet(a, b); alike(a, b); const to = row(a, "Red").to_session === one.id ? { m: a, by: one.id } : { m: b, by: two.id }; expect(await polls(to.m, c.of(to.m), to.by)).toContain("Red");
});
test("what an agent read stays as it was said while a reply to it waits, and it gets only what is new", () => eachWay(async meets => {
  const { a, b, one } = await pair(), c = claims([a, b]); await say(a, "Red", one.id); await meet(a, b); await polls(a, c.of(a), one.id); await b.tx(s => s.editDraft(row(b, "Red"), { text: "Blue" })); await Bun.sleep(20); await a.tx(s => s.reply(row(a, "Red"), "Dark")); await meets(a, b); alike(a, b);
  expect(texts(a)).toEqual(["1 Red / Dark / Blue"]); const told = await polls(a, c.of(a), one.id); for (const w of ["Blue", "Dark"]) expect(told).toContain(w); expect(a.store.all<{ text: string }>("select text from given where session_id=?", one.id).map(g => g.text).sort()).toEqual(["Blue", "Dark", "Red"]);
}));
test("what the person adds to a comment from the phone before its words are here doesn't take their place", async () => {
  const { a, b, one } = await pair(); await phone(a).leave([{ board: "loaf/order-page/basket", el: el(a, "<h1"), text: "Red", once: ONCE, to: phone(a).numbers.out("session", one.id) }]); await meet(a, b);
  // The words are newer than the rest and were changed on the other Mac, so a third one hears of them last.
  await b.tx(s => s.editDraft(row(b, "Red"), { text: "Blue" })); await meet(a, b); const c = mac("Mini"); await c.begin(); let said = false;
  await carry(b, c, 1, async () => { const x = c.store.get<Comment>("select * from comment"); if (!x || said || c.store.messages(x.id).length) return; said = true; await c.tx(s => s.reply(x, "Dark")); });
  await meet(a, b, c); alike(a, c); alike(b, c); expect(said).toBe(true); expect(a.store.messages(row(a, "Blue").id).map(m => m.text).sort()).toEqual(["Blue", "Dark"]); const told = await polls(a, claims([a, b, c]).of(a), one.id); for (const w of ["Blue", "Dark"]) expect(told).toContain(w);
});
test("a closed version shows what it closed with, also when that comes after it and the board is somewhere else by then", async () => {
  const { a, b, d } = await pair(); await b.design("Menu"); await meet(a, b); await a.edit("loaf/order-page/basket", [{ el: el(a, "<h1"), text: "New" }]); const was = a.store.boards(d.id)[0]!.hash; await end(a, b); await begin(a, b); await a.tx(s => s.closeVersion(d, "First"));
  // What was said under the newer name comes first, when the line breaks in between.
  const wire = a.shared.since(a.shared.me.id, 0)!; await b.tx(() => expect(b.shared.take(JSON.parse(JSON.stringify(wire)))).toBe(true)); expect(b.store.boards(b.at("loaf/order-page").design.id, 1)[0]!.hash).not.toBe(was); await b.tx(s => s.move("loaf/order-page/basket", { design: "loaf/menu" }));
  await meet(a, b); alike(a, b); for (const m of [a, b]) expect(m.store.boards(m.at("loaf/order-page").design.id, 1).map(x => x.hash)).toEqual([was]);
});
test("a board that one Mac brought back and drew on stays, also when the other one had no use for it any more", () => eachWay(async meets => {
  const { a, b, d } = await pair(); await a.design("Menu"); await a.tx(s => s.closeVersion(d, "First")); await a.tx(s => s.move("loaf/order-page/basket", { design: "loaf/menu" })); await meet(a, b); alike(a, b); const on = b.at("loaf/order-page").design;
  await b.tx(s => s.goOnFrom(on, 1)); await b.edit("loaf/order-page/basket", [{ el: el(b, "<h1"), text: "Mine" }]); await b.tx(s => s.closeVersion(on, "Second")); const was = b.store.boards(on.id, b.store.versions(on.id).find(v => v.name === "Second")!.n).map(x => x.hash); expect(was).toHaveLength(1); await a.tx(s => s.move("loaf/menu/basket", { design: "loaf/order-page" }));
  await meets(a, b); alike(a, b); for (const m of [a, b]) { const at = m.at("loaf/order-page").design.id, v = m.store.versions(at).find(v => v.name === "Second")!; expect(m.store.boards(at).some(x => m.store.blob(x.hash).includes("Mine"))).toBe(true); expect(m.store.boards(at, v.n).map(x => x.hash)).toEqual(was); }
}));
test("a comment that a phone gave to both is where the Mac that knew the board put it", async () => {
  for (const first of [0, 1]) { const { a, b, one } = await pair(), c = { board: "loaf/order-page/map", text: "Red", once: ONCE, to: null }; await a.write(a.at("loaf/order-page").design, "Map", BOARD); const put = [() => phone(a).leave([{ ...c, el: el(a, "<h1", "loaf/order-page/map") }]), () => phone(b).leave([{ ...c, el: el(a, "<h1", "loaf/order-page/map") }])]; await put[first]!(); await Bun.sleep(40); await put[1 - first]!(); expect(row(b, "Red").board_id).toBe(0); await Bun.sleep(40); await a.tx(s => s.giveTo(row(a, "Red"), one.id));
    await meet(a, b); alike(a, b); for (const m of [a, b]) { expect(m.store.all("select id from comment")).toHaveLength(1); expect(row(m, "Red")).toMatchObject({ board_id: m.at("loaf/order-page/map").board!.id, boards: null }); } }
});

/* ---- found by the sixth review ---- */

const sessions = (m: Mac, t: string | null) => session(m, t!);
/** What a phone leaves for this Mac, as the Mac takes it in, and again once something came from another one. */
const mail = (m: Mac, own = true) => { const numbers = new Numbers(m.store, m.shared), book = new Book(m.store); return { book, numbers, leave: (say: object[], send: [number, number][] = [], at = Date.now()) => m.tx(s => takeLeft(s, numbers, book, { at, ref: "loaf/order-page", to: null, say: say as any, send }, { name: "Phone", own })), again: () => m.tx(s => takeWaiting(s, numbers, book)) }; };
const undoLast = (m: Mac, kind: string) => m.tx(s => s.undo({ id: s.get<{ id: number }>("select max(id) id from decision where kind=?", kind)!.id }));
test("changing the words of a comment that went to another Mac's agent doesn't give it back to this one", async () => {
  const { a, b, one } = await pair(), two = await b.agent("two"), c = claims([a, b]); await meet(a, b);
  await say(b, "Red", sessions(b, one.task)); await meet(a, b); await give(b, c.of(b), "Red", two.id); expect(await polls(b, c.of(b), two.id)).toContain("Red");
  c.off.add(a); const mine = c.of(a); expect(await polls(a, mine, one.id)).not.toContain("Red"); await change(a, "Red", "Blue"); expect(await polls(a, mine, one.id)).not.toContain("Blue"); expect(await polls(a, c.of(a), one.id)).not.toContain("Blue");
  await meet(a, b); alike(a, b); expect(row(a, "Blue").to_session).toBe(sessions(a, two.task)); c.off.clear(); expect(await polls(b, c.of(b), two.id)).toContain("Blue");
});
test("an answer to what an agent read before doesn't close what the person sent after it", () => eachWay(async meets => {
  const { a, b, one } = await pair(), c = claims([a, b]), far = sessions(b, one.task); await say(b, "Red", far); await meet(a, b); expect(await polls(a, c.of(a), one.id)).toContain("Red"); await meet(a, b);
  // Taken back, other words, and sent again.
  await undoLast(b, "send"); await b.tx(s => s.editDraft(row(b, "Red"), { text: "Blue" })); await b.tx(s => s.sendReview(b.at("loaf/order-page").design, [[row(b, "Blue").id, far]])); await meets(a, b);
  const said = await answers(a, one.id, "done", "Made red"); expect(said).toContain("Blue"); expect(row(a, "Blue").state).toBe("working"); await answers(a, one.id, "done", "Made blue"); await meets(a, b); alike(a, b); expect(row(b, "Blue").state).toBe("done"); expect(a.store.all<{ text: string }>("select text from given").map(g => g.text)).toContain("Blue");
}));
test("the same when it was with another agent in between, and got more words there", async () => {
  const { a, b, one } = await pair(), c = claims([a, b]), two = await b.agent("two"); await say(a, "Red", one.id); await polls(a, c.of(a), one.id); await meet(a, b); await give(b, c.of(b), "Red", two.id); await polls(b, c.of(b), two.id); await b.tx(s => s.reply(row(b, "Red"), "And round")); await give(b, c.of(b), "Red", sessions(b, one.task)); await meet(a, b);
  expect(await answers(a, one.id, "done", "Made red")).toContain("And round"); expect(row(a, "Red").state).toBe("working");
});
test("an agent that was told to stop hears of it again when that is undone, also before the other Mac knows that it was told", async () => {
  const { a, b, one } = await pair(), c = claims([a, b]); await say(b, "Red", sessions(b, one.task)); await meet(a, b); await polls(a, c.of(a), one.id); await meet(a, b); await b.tx(s => s.takeBack(row(b, "Red"))); await carry(b, a);
  const stops = a.store.passedFrom(one.id); expect(stops).toHaveLength(1); await a.tx(s => s.toldPassed(one.id, stops.map(x => x.id))); await undoLast(b, "withdraw"); await meet(a, b); alike(a, b); expect(row(a, "Red").state).toBe("sent"); expect(await polls(a, c.of(a), one.id)).toContain("Red");
  // Once, and not again with whatever is said next.
  await meet(a, b); await b.tx(s => s.reply(row(b, "Red"), "Dark")); await meet(a, b); expect(await polls(a, c.of(a), one.id)).toContain("Dark"); for (let i = 0; i < 2; i++) { await meet(a, b); alike(a, b); expect(await polls(a, c.of(a), one.id)).toContain("No comments are waiting"); await answers(a, one.id, "question", `Which ${i}?`); }
});
test("two Macs that give a comment to different agents in the same moment make two rounds, and the one that stands gets it", async () => {
  const { a, b, one } = await pair(), c = claims([a, b]), two = await b.agent("two"), x = await a.agent("x"), now = Date.now; await say(a, "Red", one.id); await meet(a, b); const at = now() + 50;
  try { Date.now = () => at; await a.tx(s => s.giveTo(row(a, "Red"), x.id)); await b.tx(s => s.giveTo(row(b, "Red"), two.id)); expect(row(a, "Red").asked_at).toBe(row(b, "Red").asked_at); } finally { Date.now = now; }
  await polls(b, c.of(b), two.id); await meet(a, b); alike(a, b); const to = row(a, "Red").to_session === x.id ? { m: a, by: x.id } : { m: b, by: two.id }; if (to.m === a || row(b, "Red").state === "sent") expect(await polls(to.m, c.of(to.m), to.by)).toContain("Red"); else expect(row(b, "Red").state).toBe("working");
});
test("what a phone wrote about a board that isn't here yet waits for that board, and is never about another one", async () => {
  const { a, b, one } = await pair(), p = mail(b), q = mail(a); await a.write(a.at("loaf/order-page").design, "Map", BOARD); const on = (x: string) => q.numbers.out("board", a.at(`loaf/order-page/${x}`).board!.id), to = q.numbers.out("session", one.id);
  await p.leave([{ board: "loaf/order-page/map", on: on("map"), el: el(a, "<h1", "loaf/order-page/map"), text: "Red", once: ONCE, to }, { design: "loaf/order-page", boards: ["basket", "map"], on: [on("basket"), on("map")], text: "Both", once: "c".repeat(22), to }, { board: "loaf/order-page/basket", on: on("basket"), el: el(a, "<h1"), text: "Here", once: "d".repeat(22), to }]);
  expect(texts(b)).toEqual(["1 Here"]); expect(p.book.unplaced).toMatchObject([{ why: "away", text: "Red", from: "Phone" }, { why: "away", text: "Both" }]); await p.again(); expect(p.book.unplaced).toHaveLength(2);
  await expect(phone(b).ask("comment", { design: "loaf/order-page", boards: ["basket", "map"], on: [on("basket"), on("map")], text: "Now", once: "e".repeat(22) })).rejects.toThrow("not yet on the Mac");
  await phone(b).leave([{ board: "loaf/order-page/map", on: on("map"), text: "Guess", once: "g".repeat(22), to: null }]); expect(texts(b)).toEqual(["1 Here"]);
  await meet(a, b); await p.again(); expect(p.book.unplaced).toEqual([]); await meet(a, b); alike(a, b); for (const m of [a, b]) { expect(row(m, "Red")).toMatchObject({ board_id: m.at("loaf/order-page/map").board!.id, state: "sent" }); expect(JSON.parse(row(m, "Both").boards!).map((x: any) => x.id).sort()).toEqual(m.store.boards(m.at("loaf/order-page").design.id).map(x => x.id).sort()); }
  // One that is gone for good isn't waited for.
  const map = on("map"); await a.tx(s => s.removeBoard(a.at("loaf/order-page").design, a.at("loaf/order-page/map").board!, null)); await meet(a, b); await p.leave([{ board: "loaf/order-page/map", on: map, text: "Late", once: "f".repeat(22), to: null }]); expect(p.book.unplaced).toEqual([]); expect(row(b, "Late").board_id).toBe(0);
});
test("what a phone sent while the Mac that answers didn't have the comment yet is sent once it does", async () => {
  const { a, b, one } = await pair(), q = mail(a), p = mail(b), { design, board } = a.at("loaf/order-page/basket"), c = await a.tx(s => s.comment(design, board!, { el: el(a, "<h1"), text: "Red", state: "waiting" })); await p.leave([], [[q.numbers.out("comment", c.id), q.numbers.out("session", one.id)]]); await meet(a, b); expect(row(b, "Red").state).toBe("waiting"); await p.again(); await meet(a, b); alike(a, b); expect(row(a, "Red")).toMatchObject({ state: "sent", to_session: one.id });
});
test("what the person changed on a Mac stands, whichever Mac the phone says it to again: the words, the boards, and whether it is a note", () => eachWay(async meets => {
  for (const known of [false, true]) for (const late of [false, true]) { const { a, b, d, one } = await pair(); await a.write(d, "Map", BOARD); await meet(a, b); const q = mail(a), on = ["basket", "map"].map(x => q.numbers.out("board", a.at(`loaf/order-page/${x}`).board!.id)), to = q.numbers.out("session", one.id), c = (text: string, o: object = {}) => ({ design: "loaf/order-page", boards: ["basket", "map"], on, text, once: text.padEnd(22, "-"), to: null, ...o }), all = ["Words", "Boards", "Mine", "Kept"];
    await mail(a).leave([...all.map(t => c(t)), c("Yours", { note: true })]); if (known) await meet(a, b);
    const there = async () => { await change(a, "Words", "Other"); await a.tx(s => s.editDraft(row(a, "Boards"), { boards: ["map"] })); await a.tx(s => s.editDraft(row(a, "Mine"), { note: true })); await a.tx(s => s.editDraft(row(a, "Yours"), { note: false })); }, here = () => mail(b).leave([...all.map(t => c(t, { to })), c("Yours", { note: true })]);
    for (const f of late ? [there, here] : [here, there]) { await f(); await Bun.sleep(3); } await meets(a, b); alike(a, b); expect(mail(b).book.unplaced).toEqual([]);
    for (const m of [a, b]) { const at = (x: string) => JSON.parse(row(m, x).boards!).map((y: any) => m.store.get<{ slug: string }>("select slug from board where id=?", y.id)!.slug); expect(texts(m)).toHaveLength(5); expect(row(m, "Other").state).toBe("sent"); expect(row(m, "Boards").state).toBe("sent"); expect(at("Boards")).toEqual(["map"]); expect(row(m, "Kept").state).toBe("sent"); expect(at("Kept")).toEqual(["basket", "map"]); expect(row(m, "Yours").state).toBe("waiting"); if (!known) expect(row(m, "Mine").state).toBe("note"); } }
}));
test("a draft that a phone changes is about the boards it showed, whatever their addresses are by now", async () => {
  const { a, d } = await pair(); await a.write(d, "Map", BOARD); const p = phone(a), on = (x: string) => p.numbers.out("board", a.at(`loaf/order-page/${x}`).board!.id), c = await a.tx(s => s.commentAll(d, ["map"], { text: "Red", state: "waiting" })), basket = on("basket"), map = on("map"), was = a.at("loaf/order-page/basket").board!.id, asks: any[] = [], ask = allowed({ store: a.store, numbers: p.numbers, before: new Book(a.store), acts: { draft: async (b: any) => { asks.push(b); } } } as any);
  await ask("draft", { id: p.numbers.out("comment", c.id), boards: ["basket", "map"], on: [basket, map] }); expect(asks[0].boards.sort()).toEqual(["basket", "map"]); await swapped(a); await expect(ask("draft", { id: p.numbers.out("comment", c.id), boards: ["basket"], on: [basket] })).rejects.toThrow("isn’t there"); expect(asks).toHaveLength(1); expect(a.store.head(was).hash).not.toBeNull();
});
test("a board's number from before the Macs were connected isn't read as an address on the other one", async () => {
  const a = mac("Studio"), b = mac("Air"); await a.agent(); await a.repo(); await b.repo(); await a.write(await a.design("Order page"), "Basket", BOARD); const on = a.at("loaf/order-page/basket").board!.id; await a.begin(); await b.begin(); await meet(a, b); await swapped(a); await meet(a, b); const p = mail(b, false); await p.leave([{ board: "loaf/order-page/basket", on, text: "Red", once: ONCE, to: null }]); expect(texts(b)).toEqual([]); expect(p.book.unplaced).toMatchObject([{ text: "Red" }]);
});
test("a draft from the phone that was thrown away stays away when the phone says the same again", async () => {
  const { a, b } = await pair(), say1 = { board: "loaf/order-page/basket", on: mail(a).numbers.out("board", a.at("loaf/order-page/basket").board!.id), el: el(a, "<h1"), text: "Red", once: ONCE, to: null }; await mail(a).leave([say1]); await remove(a, "Red"); await meet(a, b); await mail(b).leave([say1]); await meet(a, b); alike(a, b); expect(texts(a)).toEqual([]); await mail(b).leave([{ ...say1, text: "Blue" }]); await meet(a, b); alike(a, b); expect(texts(a)).toEqual([]); expect(mail(b).book.unplaced).toMatchObject([{ why: "deleted", text: "Blue" }]);
});
test("a version that one Mac closed before it heard that its design is another's is on both", () => eachWay(async () => {
  const a = mac("Studio"), b = mac("Air"); for (const m of [a, b]) { await m.repo(); await m.write(await m.design("Ship"), "Pay", BOARD); await Bun.sleep(3); } await a.begin(); await b.begin(); await carry(b, a); await b.tx(s => s.closeVersion(b.at("loaf/ship").design, "First")); await meet(a, b); alike(a, b); for (const m of [a, b]) expect(m.store.versions(m.at("loaf/ship").design.id).map(v => v.name)).toEqual([null, "First"]);
}));
test("a picture that already stands in line stays here when the person says so before it goes", async () => {
  let room = () => {}, cut = false; const out: any[] = [], t = new Talk({ say: (h: any, b?: Uint8Array) => { out.push([h.h, b?.length ?? 0]); }, end() {} } as any, () => new Promise<void>(ok => { room = ok; }), () => {}, () => {}), one = t.say({ pic: "bread.png", from: 0, size: 3 } as any, new Uint8Array(3), true, () => (cut ? { nopic: "bread.png" } : null)); await Bun.sleep(2); cut = true; room(); await one; expect(out).toEqual([[{ nopic: "bread.png" }, 0]]);
});
test("a comment isn't given to its agent before the words that were changed since it was sent are here", async () => {
  const { a, b, one } = await pair(), c = claims([a, b]); await say(b, "Red", sessions(b, one.task)); await change(b, "Red", "Blue"); let n = 0;
  await carry(b, a, 1, async () => { const x = a.store.get<Comment>("select * from comment"); if (!x || a.store.messages(x.id).length) return; n++; expect(await polls(a, c.of(a), one.id)).toContain("No comments are waiting"); }); expect(n).toBeGreaterThan(0); expect(await polls(a, c.of(a), one.id)).toContain("Blue");
});
test("a comment without its words isn't given to its agent either when the Macs were disconnected just then", async () => {
  const { a, b, one } = await pair(), c = claims([a, b]), heard: number[] = []; a.store.onEvents(es => { for (const e of es) if (e.type === "comment") heard.push(e.id!); }); await say(b, "Red", sessions(b, one.task)); await change(b, "Red", "Blue"); let n = 0;
  await carry(b, a, 1, async () => { const x = a.store.get<Comment>("select * from comment"); if (!x || a.store.messages(x.id).length || n) return; n++; expect(a.store.waitingFor(one.id)).toEqual([]); heard.length = 0; }); expect(n).toBe(1);
  /* Who waits for it hears that they came. */ expect(heard).toContain(row(a, "Blue").id);
  expect(a.store.waitingFor(one.id).map(x => a.store.messages(x.id)[0]!.text)).toEqual(["Blue"]); expect(await polls(a, c.of(a), one.id)).toContain("Blue");
});
test("a note that one Mac threw away and the other went on with is there once, also when that is undone on the first one after all", () => eachWay(async meets => {
  const { a, b } = await pair(); await say(a, "Red"); await meet(a, b); await remove(a, "Red"); await change(b, "Red", "Blue"); await meets(a, b); const open = a.store.get<{ id: number }>("select id from decision where kind='delete' and undone is null");
  expect(open).toBeNull(); expect(texts(a)).toEqual(["1 Blue"]); alike(a, b);
  await remove(b, "Blue"); await meets(a, b); await remove(a, "Blue").catch(() => {}); await undoDelete(a); await undoDelete(b); await meets(a, b); expect(texts(a)).toEqual(["1 Blue"]); alike(a, b); for (const m of [a, b]) expect(m.store.get("select 1 from comment where id<1")).toBeNull();
}));
test("what was deleted keeps knowing which comment it was while that is gone on both Macs", () => eachWay(async meets => {
  const { a, b } = await pair(); await say(a, "Red"); await meet(a, b); await remove(a, "Red"); await remove(b, "Red"); await undoDelete(b); await meets(a, b); await a.tx(s => s.run("update decision set at=at where kind='delete'")); await meets(a, b);
  for (const m of [a, b]) for (const d of m.store.all<{ val: string }>("select p.val from part p where p.kind='decision' and p.part='data'")) expect(JSON.parse(d.val).is.comment.id).not.toBeNull();
  expect(texts(a)).toEqual(["1 Red"]); alike(a, b); if (a.store.get("select 1 from decision where kind='delete' and undone is null")) await undoDelete(a); await meets(a, b); expect(texts(a)).toEqual(["1 Red"]); alike(a, b);
}));
test("what both Macs said in a note that was thrown away and brought back while they were apart is in the same order on both", () => eachWay(async meets => {
  const { a, b } = await pair(); await say(b, "Red"); await meet(a, b); await end(a, b); await remove(a, "Red"); await undoDelete(a); await begin(a, b); await meets(a, b);
  await end(a, b); await change(b, "Red", "Blue"); await change(a, "Red", "Green"); await begin(a, b); await meets(a, b); expect(texts(a)[0]).toContain(" / "); alike(a, b);
}));
test("a board that only half arrived isn't taken for one that was thrown away", async () => {
  const { a, b } = await pair(), p = mail(b); await a.write(a.at("loaf/order-page").design, "Map", BOARD); const on = mail(a).numbers.out("board", a.at("loaf/order-page/map").board!.id); let n = 0;
  await carry(a, b, 1, async () => { if (n || !b.store.get("select 1 from board b where slug='map' and not exists (select 1 from rev where board_id=b.id)")) return; n++; await p.leave([{ board: "loaf/order-page/map", on, text: "Red", once: ONCE, to: null }]); expect(texts(b)).toEqual([]); }); expect(n).toBe(1); await p.again(); expect(row(b, "Red").board_id).toBe(b.at("loaf/order-page/map").board!.id);
});
test("what a phone said is there once, when it waited for its board on one Mac and the other had it all", async () => {
  const { a, b } = await pair(), p = mail(b), q = mail(a); await a.write(a.at("loaf/order-page").design, "Map", BOARD); const c = { board: "loaf/order-page/map", on: q.numbers.out("board", a.at("loaf/order-page/map").board!.id), once: ONCE, to: null }; await p.leave([{ ...c, text: "Red" }]); await Bun.sleep(5); await q.leave([{ ...c, text: "Red" }]); await Bun.sleep(5); await q.leave([{ ...c, text: "Blue" }]);
  await meet(a, b); await p.again(); await meet(a, b); alike(a, b); expect(p.book.unplaced).toEqual([]); expect(texts(a)).toEqual(["1 Red"]); expect(q.book.unplaced).toMatchObject([{ why: "late", text: "Blue" }]);
});
test("a comment that was given away on one Mac isn't handed over on the other when its agent got another name there meanwhile", async () => {
  const { a, b } = await pair(), c = claims([a, b]), two = await b.agent("two"), first = await a.tx(s => s.session("claude", null, "/work", "First")), mine = c.of(a); await meet(a, b); await say(b, "Red", sessions(b, "First")); await meet(a, b);
  await a.tx(s => { s.session("claude", "lasting", "/work", "Known"); s.bindSession(first.id, "lasting"); }); await give(b, c.of(b), "Red", two.id);
  expect(row(a, "Red").state).toBe("sent"); expect(await polls(a, mine, row(a, "Red").to_session!)).toContain("No comments are waiting"); expect(await polls(b, c.of(b), two.id)).toContain("Red"); await meet(a, b); alike(a, b);
});
test("what is just being handed over isn't what it was any more once another Mac's change comes, also one of the same moment", async () => {
  const { a, b, d } = await pair(), now = Date.now; await a.write(d, "Map", BOARD); await a.write(d, "Pay", BOARD); await meet(a, b); await a.tx(s => { const c = s.commentAll(d, ["basket", "map", "pay"], { text: "Red", state: "waiting" }); return c; }); await meet(a, b); const at = now() + 50;
  try { Date.now = () => at; await a.tx(s => s.editDraft(row(a, "Red"), { boards: ["map"] })); await b.tx(s => s.editDraft(row(b, "Red"), { boards: ["pay"] })); } finally { Date.now = now; } const was = [a, b].map(m => row(m, "Red")); expect(was[0]!.updated).toBe(was[1]!.updated);
  await meet(a, b); alike(a, b); let n = 0; for (const [i, m] of [a, b].entries()) if (row(m, "Red").boards !== was[i]!.boards) { n++; expect(row(m, "Red").updated).toBeGreaterThan(was[i]!.updated); } /* Both choices stand. */ expect(n).toBe(2);
});
test("a comment from the phone that was thrown away doesn't come back through the other Mac, nor wait there", async () => {
  const { a, b } = await pair(), said = { board: "loaf/order-page/basket", el: el(a, "<h1"), text: "Red", once: ONCE, to: null }, on = a.at("loaf/order-page/basket").board!.id; await mail(a).leave([{ ...said, on }]); expect(texts(a)).toEqual(["1 Red"]); await remove(a, "Red"); await meet(a, b);
  await phone(b).ask("comment", { ...said, on: mail(a).numbers.out("board", on) }); expect(texts(b)).toEqual([]);
  // That Mac can't know which board had the number on the other one.
  const p = mail(b, false); await p.leave([{ ...said, on }]); expect(p.book.unplaced).toEqual([]); await meet(a, b); alike(a, b); expect(texts(a)).toEqual([]);
});
test("a note that was thrown away before the other Mac heard of it can be brought back there, and has a number", async () => {
  const { a, b } = await pair(); await say(a, "Red"); await remove(a, "Red"); await meet(a, b); await undoDelete(b); expect(row(b, "Red").id).toBeGreaterThan(0); await meet(a, b); alike(a, b); expect(texts(a)).toHaveLength(1);
});

/* ---- found by the seventh review ---- */

/** An agent answers, and the other Mac is asked first whose it is, as it is when it fetches its comments. */
const claimed = (m: Mac, c: Claims, by: number, text: string) => uses(m, by, "answer", { comment: "loaf/order-page#c1", state: "done", text }, (cs, ps) => c.may(cs, ps));
test("an agent's answer doesn't get it what another agent has by now, nor close that", async () => {
  const { a, b, one } = await pair(), c = claims([a, b]), mine = c.of(a), two = await b.agent("two"); await say(a, "Red", one.id); await polls(a, mine, one.id); await meet(a, b); await b.tx(s => s.reply(row(b, "Red"), "Blue")); await meet(a, b); await give(b, c.of(b), "Red", two.id); expect(await polls(b, c.of(b), two.id)).toContain("Blue");
  expect(await polls(a, mine, one.id)).not.toContain("Blue"); for (let i = 0; i < 2; i++) { const e = await claimed(a, mine, one.id, "Made red").then(() => null, e => e as Error); expect(e?.message).toContain("another agent may have it"); expect(e!.message).not.toContain("Blue"); }
  await meet(a, b); alike(a, b); expect(row(a, "Red")).toMatchObject({ state: "working", to_session: sessions(a, two.task) }); expect(passes(a, one.id)).toEqual(["loaf/order-page#c1 given"]);
});
test("a comment that was thrown away stays away, and newer words from the phone are shown to the person once, on either Mac", async () => {
  const shown = (m: Mac) => mail(m).book.unplaced.map(u => [u.why, u.about, u.text]), want = [["deleted", "loaf/order-page", "Blue"]];
  for (const other of [false, true]) { const { a, b, one } = await pair(), q = mail(a), c = { board: "loaf/order-page/basket", on: q.numbers.out("board", a.at("loaf/order-page/basket").board!.id), el: el(a, "<h1"), once: ONCE }; await phone(a).ask("comment", { ...c, text: "Red", at: Date.now() }); await meet(a, b); await remove(a, "Red"); await meet(a, b); await Bun.sleep(3); const m = other ? b : a;
    await mail(m).leave([{ ...c, text: "Red", to: null }]); expect(texts(m)).toEqual([]); expect(shown(m)).toEqual([]); for (let i = 0; i < 2; i++) await mail(m).leave([{ ...c, text: "Blue", to: q.numbers.out("session", one.id) }]); await meet(a, b); alike(a, b); expect(texts(a)).toEqual([]); expect(shown(m)).toEqual(want); }
  // On one Mac alone as well.
  const m = mac("Studio"); await m.agent(); await m.repo(); await m.write(await m.design("Order page"), "Basket", BOARD); const c = { board: "loaf/order-page/basket", on: m.at("loaf/order-page/basket").board!.id, el: el(m, "<h1"), once: ONCE, to: null }; await mail(m).leave([{ ...c, text: "Red" }]); await remove(m, "Red"); await mail(m).leave([{ ...c, text: "Red" }]); expect(texts(m)).toEqual([]); expect(shown(m)).toEqual([]); await mail(m).leave([{ ...c, text: "Blue" }]); expect(texts(m)).toEqual([]); expect(shown(m)).toEqual(want);
});
test("words that the phone changed after the comment was sent or changed on the Mac are shown to the person, once", async () => {
  for (const sent of [false, true]) { const { a, b, one } = await pair(), q = mail(a), c = { board: "loaf/order-page/basket", on: q.numbers.out("board", a.at("loaf/order-page/basket").board!.id), el: el(a, "<h1"), once: ONCE, to: null }; await q.leave([{ ...c, text: "Red" }]); await meet(a, b);
    if (sent) await a.tx(s => s.sendReview(a.at("loaf/order-page").design, [[row(a, "Red").id, one.id]])); else await change(a, "Red", "Green"); await meet(a, b); await q.leave([{ ...c, text: "Red" }]); expect(q.book.unplaced).toEqual([]);
    for (let i = 0; i < 2; i++) { await Bun.sleep(3); await q.leave([{ ...c, text: "Blue" }]); } await meet(a, b); alike(a, b); expect(texts(a)).toEqual([sent ? "1 Red" : "1 Green"]); expect(q.book.unplaced).toMatchObject([{ why: "late", about: "loaf/order-page", text: "Blue" }]); }
});
test("what a phone said about several boards stays in their design, whether one of them was moved before or after it came", async () => {
  for (const late of [false, true]) { const { a, b, d, one } = await pair(); await a.write(d, "Map", BOARD); await a.write(await a.design("Menu"), "Pay", BOARD); await meet(a, b); const q = mail(a), on = ["basket", "map"].map(x => q.numbers.out("board", a.at(`loaf/order-page/${x}`).board!.id)), c = { design: "loaf/order-page", boards: ["basket", "map"], on, text: "Red", once: ONCE, to: q.numbers.out("session", one.id) }, move = () => a.tx(s => s.move("loaf/order-page/basket", { design: "loaf/menu" }));
    if (late) await move(); await mail(b).leave([c]); if (late) await mail(a).leave([c]); await meet(a, b); if (!late) await move(); await meet(a, b); alike(a, b); for (const m of [a, b]) { const x = row(m, "Red"); expect(x.design_id).toBe(m.at("loaf/order-page").design.id); expect(about(m, "Red")).toEqual(["map"]); expect(JSON.parse(x.boards!)).toHaveLength(2); }
    // And the phone can still say that it is about fewer.
    expect(row(a, "Red").state).toBe("sent"); }
});
test("a comment about many boards that the phone says again and sends goes out about those that are still there", async () => {
  const { a, b, d, one } = await pair(), names = Array.from({ length: 24 }, (_, i) => `b${i}`); for (const n of names) await a.write(d, n, BOARD); await a.write(await a.design("Menu"), "Pay", BOARD); await meet(a, b); const q = mail(a), all = { design: "loaf/order-page", boards: names, on: names.map(x => q.numbers.out("board", a.at(`loaf/order-page/${x}`).board!.id)), text: "Red", once: ONCE };
  await q.leave([{ ...all, to: null }]); await a.tx(s => s.move("loaf/order-page/b0", { design: "loaf/menu" })); await meet(a, b); await q.leave([{ ...all, to: q.numbers.out("session", one.id) }]); await meet(a, b); alike(a, b); for (const m of [a, b]) { const x = row(m, "Red"); expect(x.state).toBe("sent"); expect(about(m, "Red")).toHaveLength(23); }
});
test("a draft that a phone left with both Macs, and that became a note on one of them, is a note", () => eachWay(async meets => {
  for (const late of [false, true]) { const { a, b } = await pair(), c = { board: "loaf/order-page/basket", on: mail(a).numbers.out("board", a.at("loaf/order-page/basket").board!.id), el: el(a, "<h1"), text: "Red", once: ONCE, to: null }, at = Date.now(), all = [async () => { await mail(b).leave([c], [], at); await b.tx(s => s.editDraft(row(b, "Red"), { note: true })); }, () => mail(a).leave([c], [], at)];
    for (const f of late ? all.reverse() : all) { await f(); await Bun.sleep(3); } await meets(a, b); alike(a, b); expect(row(a, "Red").state).toBe("note"); }
}));
test("what an agent was handed is what it said then, also when it was changed while that took a moment", async () => {
  const { a, one } = await pair(); await say(a, "Red", one.id); const told = a.store.waitingFor(one.id), said = a.store.saying(told); await change(a, "Red", "Blue"); await a.tx(s => s.handed(told, said)); expect(await answers(a, one.id, "done", "Made red")).toContain("Blue"); expect(a.store.get<Comment>("select * from comment")!.state).toBe("working");
});
test("a reply that was changed on its way isn't left out when its comment goes out", async () => {
  const { a, b, one } = await pair(), c = claims([a, b]); await say(b, "Red", sessions(b, one.task)); await meet(a, b); await polls(a, c.of(a), one.id); await answers(a, one.id, "question", "Which?"); await meet(a, b); await b.tx(s => s.reply(row(b, "Red"), "Dark")); await change(b, "Red", "Darker").catch(() => {}); await b.edit("loaf/order-page/basket", [{ el: el(b, "<h1"), text: "Bread" }]); const heard: string[] = [];
  await carry(b, a, 1, async () => { const x = await polls(a, c.of(a), one.id); if (!x.includes("No comments are waiting")) heard.push(x); }); await meet(a, b); expect(heard).toHaveLength(1); expect(heard[0]).toContain("Darker");
});
test("what a phone sends isn't said to be sent when one of its comments isn't on the Mac that answers", async () => {
  const { a, b, one } = await pair(), q = mail(a); await say(a, "Red"); await meet(a, b); await say(a, "Blue"); const ids = ["Red", "Blue"].map(x => q.numbers.out("comment", row(a, x).id)), to = q.numbers.out("session", one.id), ask = (m: Mac) => mail(m).numbers.asked("send", { design: "loaf/order-page", to: ids.map(i => [i, to]) }, true);
  expect(() => ask(b)).toThrow("nothing was sent"); await meet(a, b); expect((ask(b).to as unknown[]).length).toBe(2); await remove(a, "Blue"); await meet(a, b); expect((ask(b).to as unknown[]).length).toBe(1);
});

/* ---- found by the eighth review ---- */

test("a draft from the phone that one Mac threw away stays away when the phone only says it again to the other, and goes out when it sends it there", () => eachWay(async meets => {
  for (const known of [false, true]) for (const send of [false, true]) { const { a, b, one } = await pair(), q = mail(a), c = { board: "loaf/order-page/basket", on: q.numbers.out("board", a.at("loaf/order-page/basket").board!.id), el: el(a, "<h1"), text: "Red", once: ONCE }; await q.leave([{ ...c, to: null }]); if (known) await meet(a, b); await remove(a, "Red"); await Bun.sleep(3);
    await mail(b).leave([{ ...c, to: send ? q.numbers.out("session", one.id) : null }]); await meets(a, b); alike(a, b); expect(texts(a)).toEqual(send ? ["1 Red"] : []); if (send) expect(row(a, "Red").state).toBe("sent"); }
}));
test("a draft from the phone that was thrown away and brought back says its words once, whichever Mac had it first", () => eachWay(async meets => {
  for (const first of ["ab", "ba", "a"]) for (const again of [false, true]) for (const between of [false, true]) { const { a, b } = await pair(), c = { board: "loaf/order-page/basket", on: mail(a).numbers.out("board", a.at("loaf/order-page/basket").board!.id), el: el(a, "<h1"), text: "Red", once: ONCE, to: null };
    for (const m of first) { await mail(m === "a" ? a : b).leave([c]); await Bun.sleep(3); } if (between && first !== "a") await meet(a, b); await remove(a, "Red"); await Bun.sleep(3); if (again || first === "a") await mail(b).leave([c]); if (between) await meets(a, b); await undoDelete(a); await meets(a, b); alike(a, b); expect(texts(a).map(t => t.slice(2))).toEqual(["Red"]); }
}));
test("a comment that was thrown away goes with its words at once, however little fits in one go", async () => {
  const { a, b } = await pair(); await say(a, "Red"); await meet(a, b); const me = a.shared.me.id, from = a.shared.had[me]!; await remove(a, "Red"); const gone = (p: { kind: string; part: string }) => p.part === "gone" ? [p.kind] : [], x: string[][] = [];
  for (let n = from, c; (c = a.shared.since(me, n, 1)); n = c.to) x.push(c.parts.flatMap(gone)); expect(x.filter(k => k.length)).toEqual([["comment", "msg"]]);
});
test("a draft from the phone that a person went on with stays, also when the other Mac threw it away", () => eachWay(async meets => {
  for (const [what, want] of [[{ text: "Blue" }, "Blue"], [{ note: true }, "Red"]] as const) { const { a, b } = await pair(), c = { board: "loaf/order-page/basket", on: mail(a).numbers.out("board", a.at("loaf/order-page/basket").board!.id), el: el(a, "<h1"), text: "Red", once: ONCE, to: null }; for (const m of [a, b]) await mail(m).leave([c]); await remove(a, "Red"); await b.tx(s => s.editDraft(row(b, "Red"), what)); await meets(a, b); alike(a, b); expect(texts(a).map(t => t.slice(2))).toEqual([want]); }
}));
test("words that come under a number whose first ones found no place are shown as well", async () => {
  const { a } = await pair(), q = mail(a), c = { board: "loaf/order-page/basket", on: q.numbers.out("board", a.at("loaf/order-page/basket").board!.id), once: ONCE, to: null }; await a.tx(s => s.putAway("loaf/order-page", true)); for (const text of ["Red", "Red", "Blue", "Blue"]) await q.leave([{ ...c, text }]); expect(q.book.unplaced.map(u => u.text)).toEqual(["Red", "Blue"]);
});
test("an answer waits until all that was said is here", async () => {
  const { a, b, one } = await pair(), c = claims([a, b]); await say(b, "Red", sessions(b, one.task)); await meet(a, b); await polls(a, c.of(a), one.id); await answers(a, one.id, "question", "Which?"); await meet(a, b); await b.tx(s => s.reply(row(b, "Red"), "Dark")); await change(b, "Red", "Darker").catch(() => {}); let half = 0;
  await carry(b, a, 1, async () => { if (row(a, "Red").state !== "sent" || !a.store.isShort!(row(a, "Red").id)) return; half++; await expect(claimed(a, c.of(a), one.id, "Made red")).rejects.toThrow("wasn't saved"); }); expect(half).toBeGreaterThan(0); await meet(a, b); expect(await polls(a, c.of(a), one.id)).toContain("Darker"); await claimed(a, c.of(a), one.id, "Made darker"); await meet(a, b); alike(a, b); expect(row(b, "Red").state).toBe("done");
});
test("an agent that asked for its comments doesn't get what went to another one while the other Mac was asked", async () => {
  const { a, b, one } = await pair(), c = claims([a, b]), two = await b.agent("two"); await say(a, "Red", one.id); await meet(a, b); let n = 0;
  const said = await uses(a, one.id, "comments", {}, async (cs, ps) => { const ok = await c.of(a).may(cs, ps); if (!n++) { await b.tx(s => s.reply(row(b, "Red"), "Dark")); await meet(a, b); await give(b, c.of(b), "Red", two.id); expect(await polls(b, c.of(b), two.id)).toContain("Dark"); } return ok; });
  expect(n).toBe(2); expect(said).toContain("No comments are waiting"); await meet(a, b); alike(a, b); expect(row(a, "Red").to_session).toBe(sessions(a, two.task));
});
test("an agent that fetched newer words while Codex took the older ones has the newer", async () => {
  const { a, one } = await pair(); await say(a, "Red", one.id); const told = a.store.waitingFor(one.id), had = a.store.saying(told); await change(a, "Red", "Blue"); expect(await polls(a, claims([a]).of(a), one.id)).toContain("Blue"); await a.tx(s => s.handed(told, had)); expect(a.store.all<{ text: string }>("select text from given").map(g => g.text)).toEqual(["Blue"]);
});

/* ---- found by the ninth review ---- */

/** What it shows that it is about. */ const about = (m: Mac, text: string) => m.store.aboutNow(row(m, text)).boards.map(b => b.slug).sort();
/** Both Macs have a draft about one of two boards, which a phone left, or a person. */
const drafted = async (meets: (a: Mac, b: Mac) => Promise<void>, by: "phone" | "person", more = true) => {
  const { a, b, d, one } = await pair(), two = await b.agent("two"); await a.write(d, "Map", BOARD); await meet(a, b); const q = mail(a), on = (x: string) => q.numbers.out("board", a.at(`loaf/order-page/${x}`).board!.id), said = { design: "loaf/order-page", boards: ["basket"], on: [on("basket")], text: "Red", once: ONCE, to: null };
  if (by === "phone") await mail(a).leave([said]); else await a.tx(s => s.commentAll(d, ["basket"], { text: "Red", state: "waiting" })); if (more) await meet(a, b); const edit = (m: Mac, o: object, t = "Red") => m.tx(s => s.editDraft(row(m, t), o)); await Bun.sleep(3); return { a, b, d, one, two, said, edit, c: claims([a, b]), meets };
};
const hears = async (m: Mac, session: number) => { let out = ""; await m.tx(s => { const cs = s.waitingFor(session).filter(c => c.handed_at === null); if (cs.length) { out = letter(s, cs); s.handed(cs); } }); return out; };

test("words and the boards that were chosen with them go together, whatever the other Mac did with the draft meanwhile", () => eachWay(async meets => {
  for (const by of ["phone", "person"] as const) for (const read of [true, false]) for (const note of [false, true]) { const x = await drafted(meets, by), { a, b, two, edit } = x; if (note) { await edit(a, { note: true }); await edit(a, { note: false }); }
    await edit(a, { text: "Only on Map", boards: ["map"] }); await b.tx(s => s.sendReview(b.at("loaf/order-page").design, [[row(b, "Red").id, two.id]])); if (read) expect(await hears(b, two.id)).toContain("Red");
    await meets(a, b); alike(a, b); for (const m of [a, b]) expect(about(m, "Only on Map")).toEqual(["map"]); if (note) continue; const got = await hears(b, two.id); expect(got).toContain("Only on Map"); expect(got).not.toContain("isn't about map"); }
}));
test("when only the boards were chosen anew after its agent had it, the agent gets it again for those, also when it was done", () => eachWay(async meets => {
  for (const done of [false, true]) { const { a, b, two, edit } = await drafted(meets, "phone"); await edit(a, { boards: ["map"] }); await b.tx(s => s.sendReview(b.at("loaf/order-page").design, [[row(b, "Red").id, two.id]])); await hears(b, two.id); if (done) await answers(b, two.id, "done", "Made red");
    await meets(a, b); alike(a, b); expect(about(b, "Red")).toEqual(["map"]); expect(await hears(b, two.id)).toContain("Red"); await meet(a, b); alike(a, b); expect(await hears(b, two.id)).toBe(""); }
}));
test("a person who writes what the phone had said means it", () => eachWay(async meets => {
  for (const other of ["gone", "Purple"]) { const { a, b, edit } = await drafted(meets, "phone"); await edit(a, { text: "Orange" }); await meet(a, b); if (other === "gone") await remove(a, "Orange"); else await edit(a, { text: other }, "Orange"); await Bun.sleep(3); await edit(b, { text: "Red" }, "Orange"); await meets(a, b); alike(a, b); const all = texts(a).join(); expect(all).toContain("Red"); if (other !== "gone") expect(all).toContain("Purple"); }
}));
test("a note on one Mac and other boards on the other: both stand, whichever was later", () => eachWay(async meets => {
  for (const by of ["phone", "person"] as const) for (const first of ["note", "map"]) { const { a, b, edit } = await drafted(meets, by), does = { note: () => edit(a, { note: true }), map: () => edit(b, { text: "Map only", boards: ["map"] }) }; for (const k of first === "note" ? ["note", "map"] as const : ["map", "note"] as const) { await does[k](); await Bun.sleep(3); }
    await meets(a, b); alike(a, b); for (const m of [a, b]) { expect(texts(m).map(t => t.slice(2))).toEqual(["Map only"]); expect(about(m, "Map only")).toEqual(["map"]); expect(row(m, "Map only").state).toBe("note"); } }
}));
test("whether it is a note goes by who said so last, when both Macs did", () => eachWay(async meets => {
  for (const last of ["note", "waiting"]) { const { a, b, edit } = await drafted(meets, "phone"), note = () => edit(a, { note: true }), not = async () => { await edit(b, { note: true }); await edit(b, { note: false }); }; for (const f of last === "note" ? [not, note] : [note, not]) { await Bun.sleep(80); await f(); } await meets(a, b); alike(a, b); expect(row(a, "Red").state).toBe(last as "note"); }
}));
test("what a person changed and threw away stays away when the phone only says it again", () => eachWay(async meets => {
  for (const how of [{ text: "Orange" }, { boards: ["map"] }, { note: true }]) { const { a, b, said, edit } = await drafted(meets, "phone", false); await edit(a, how); await remove(a, "text" in how ? "Orange" : "Red"); await Bun.sleep(3); await mail(b).leave([said]); await meets(a, b); alike(a, b); expect(texts(a)).toEqual([]); }
}));
test("sent on one Mac while the other changes it and throws it away: it is still there, and its agent hears what stands", () => eachWay(async meets => {
  for (const by of ["phone", "person"] as const) for (const how of [{ text: "Orange" }, { boards: ["map"] }, { note: true }]) { const { a, b, two, edit } = await drafted(meets, by); await edit(a, how); await remove(a, "text" in how ? "Orange" : "Red"); await Bun.sleep(3); await b.tx(s => s.sendReview(b.at("loaf/order-page").design, [[row(b, "Red").id, two.id]])); await meets(a, b); alike(a, b); if ("note" in how && by === "phone") { /* A note isn't sent until its person says so. */ expect(row(b, "Red").state).toBe("note"); continue; } const got = await hears(b, two.id); const t = "text" in how ? "Orange" : "Red"; expect(texts(b).join()).toContain(t); expect(got).toContain(t); await meet(a, b); alike(a, b); }
}));
test("thrown away on both Macs, each after a change of its own, it stays away", () => eachWay(async meets => {
  for (const by of ["phone", "person"] as const) for (const how of [{ text: "Purple" }, { boards: ["map"] }, { note: true }]) { const { a, b, edit } = await drafted(meets, by); await edit(a, { text: "Orange" }); await remove(a, "Orange"); await Bun.sleep(3); await edit(b, how); await remove(b, "text" in how ? "Purple" : "Red"); await meets(a, b); alike(a, b); expect(texts(a)).toEqual([]); expect(texts(b)).toEqual([]); }
}));
test("whether it is a note says nothing about its boards, which another person may have chosen anew", () => eachWay(async meets => {
  for (const by of ["phone", "person"] as const) { const { a, b, d, edit } = await drafted(meets, by); await edit(a, { boards: ["map"] }); await edit(b, { boards: ["map"] }); await edit(b, { boards: ["basket", "map"] }); await meet(a, b); await edit(a, { boards: ["map"] }); await b.write(d, "Map", `${BOARD}<p>drawn on</p>`); await Bun.sleep(3); await edit(b, { note: true, boards: ["basket", "map"] }); await meets(a, b); alike(a, b); expect(about(b, "Red")).toEqual(["map"]); expect(row(a, "Red").state).toBe("note"); }
}));
test("sent on one Mac and thrown away as a note on the other, and that comes in pieces: it is still there", async () => {
  for (const by of ["phone", "person"] as const) for (const size of [1, 1e9]) { const { a, b, two, edit } = await drafted(meet, by); await b.tx(s => s.sendReview(b.at("loaf/order-page").design, [[row(b, "Red").id, two.id]])); await Bun.sleep(80); await edit(a, { note: true }); await remove(a, "Red"); await carry(a, b, size); await carry(b, a, size); await meet(a, b); alike(a, b); expect(texts(a).join()).toContain("Red"); }
});
test("taking back what was added doesn't take back which boards the person chose on the other Mac", () => eachWay(async meets => {
  const { a, b, two, edit } = await drafted(meets, "person"); await edit(a, { boards: ["map"] }); await b.tx(s => s.sendReview(b.at("loaf/order-page").design, [[row(b, "Red").id, two.id]])); await hears(b, two.id); await answers(b, two.id, "question", "Which red?"); await b.tx(s => s.reply(row(b, "Red"), "Dark"));
  await meets(a, b); alike(a, b); expect(about(b, "Red")).toEqual(["map"]); await b.tx(s => s.takeBack(row(b, "Red"))); expect(about(b, "Red")).toEqual(["map"]); await meet(a, b); alike(a, b); expect(about(a, "Red")).toEqual(["map"]);
}));
test("an agent that has yet to hear that a comment isn't its any more hears it, also when that was deleted here and is back", () => eachWay(async meets => {
  const { a, b, one, two, edit } = await drafted(meets, "phone"), sent = await a.tx(s => s.sendReview(a.at("loaf/order-page").design, [[row(a, "Red").id, one.id]])); await hears(a, one.id); /* The person takes the sending back. */ await a.tx(s => s.undo({ id: sent.decision })); await meet(a, b); expect(row(a, "Red").state).toBe("waiting"); expect(a.store.passedFrom(one.id)).toHaveLength(1);
  await remove(a, "Red"); await edit(b, { text: "Blue" }); await meets(a, b); alike(a, b); await b.tx(s => s.sendReview(b.at("loaf/order-page").design, [[row(b, "Blue").id, two.id]])); await meet(a, b); alike(a, b); expect(a.store.passedFrom(one.id)).toHaveLength(1);
}));
test("an answer waits for words that are still coming, also when the comment doesn't say yet that it went out again", async () => {
  const { a, b, one } = await pair(), c = claims([a, b]); await say(b, "Red", sessions(b, one.task)); await meet(a, b); await polls(a, c.of(a), one.id); await answers(a, one.id, "question", "Which?"); await meet(a, b); await b.tx(s => s.reply(row(b, "Red"), "Dark")); let half = 0;
  await carry(b, a, 1, async () => { if (row(a, "Red").state === "sent" || !a.store.isShort!(row(a, "Red").id)) return; half++; await expect(claimed(a, c.of(a), one.id, "Made red")).rejects.toThrow("wasn't saved"); }); expect(half).toBeGreaterThan(0); await meet(a, b); expect(await polls(a, c.of(a), one.id)).toContain("Dark"); await claimed(a, c.of(a), one.id, "Made dark"); await meet(a, b); alike(a, b);
});
test("of many comments that were thrown away while the Macs were apart, each goes with its words", async () => {
  const { a, b } = await pair(); for (const t of ["Red", "Blue", "Green"]) await say(a, t); await meet(a, b); await end(a, b); for (const t of ["Red", "Blue", "Green"]) await remove(a, t); await begin(a, b); const me = a.shared.me.id, x: string[][] = []; for (let n = 0, c; (c = a.shared.since(me, n, 1)); n = c.to) x.push(c.parts.flatMap(p => (p.part === "gone" ? [p.kind] : []))); expect(x.filter(k => k.length)).toEqual([["comment", "msg"], ["comment", "msg"], ["comment", "msg"]]); await meet(a, b); alike(a, b);
});
test("what a Mac said under its older names goes in the order of those names", async () => {
  const { a, b } = await pair(), names = [a.shared.me.id]; for (const me of ["z-first", "a-second", "m-third"]) { await end(a, b); await a.tx(() => a.shared.begin(me, "-x")); await b.tx(() => b.shared.begin(`b-${me}`, "-y")); await say(a, me); names.push(me); } expect(a.shared.inOrder().filter(m => names.includes(m))).toEqual(names);
});

/* ---- found by the tenth review ---- */

test("a board that was moved to another design is nobody's choice, and doesn't bring back what was thrown away", () => eachWay(async meets => {
  for (const by of ["phone", "person"] as const) for (const then of ["chosen", "gone", "sent"]) { const { a, b, two, edit } = await drafted(meets, by); await a.write(a.at("loaf/order-page").design, "Pay", BOARD); await edit(a, { boards: ["basket", "map"] }); await meet(a, b); const other = await a.design("Other"); await a.tx(s => s.move("loaf/order-page/basket", { design: "loaf/other" })); expect(about(a, "Red")).toEqual(["map"]); await Bun.sleep(3);
    if (then === "gone") { await remove(b, "Red"); await meets(a, b); alike(a, b); expect(texts(a)).toEqual([]); continue; }
    if (then === "chosen") await edit(b, { boards: ["pay"] }); await b.tx(s => s.sendReview(b.at("loaf/order-page").design, [[row(b, "Red").id, two.id]])); await meets(a, b); alike(a, b); expect(about(b, "Red")).toEqual([then === "chosen" ? "pay" : "map"]); void other; }
}));
test("a board that was moved away and back is what the comment is about again, on both Macs", () => eachWay(async meets => {
  const { a, b, edit } = await drafted(meets, "person"); await edit(a, { boards: ["basket", "map"] }); await meet(a, b); await a.design("Other"); await a.tx(s => s.move("loaf/order-page/basket", { design: "loaf/other" })); await meets(a, b); alike(a, b); expect(about(b, "Red")).toEqual(["map"]);
  await b.tx(s => s.move("loaf/other/basket", { design: "loaf/order-page" })); expect(about(b, "Red")).toEqual(["basket", "map"]); await meets(a, b); alike(a, b); expect(about(a, "Red")).toEqual(["basket", "map"]);
}));
test("whatever is taken back, its agent hears which boards the person had chosen elsewhere, and an answer before that isn't saved", () => eachWay(async meets => {
  for (const how of ["reply", "held", "whole"]) { const { a, b, two, edit, c } = await drafted(meets, "person"); await edit(a, { boards: ["map"] }); await b.tx(s => s.sendReview(b.at("loaf/order-page").design, [[row(b, "Red").id, two.id]])); await hears(b, two.id); if (how === "held") await answers(b, two.id, "done", "Made red");
    const sent = how === "whole" ? await b.tx(s => s.takeBack(row(b, "Red"))) : await b.tx(s => s.reply(row(b, "Red"), "Dark", how === "held")); await meets(a, b); alike(a, b); expect(about(b, "Red")).toEqual(["map"]);
    if (how === "whole") await b.tx(s => s.undo({ id: (sent as { decision: number }).decision })); else if (how === "held") await b.tx(s => s.editDraft(row(b, "Red"), { delete: true })); else await b.tx(s => s.takeBack(row(b, "Red")));
    expect(about(b, "Red")).toEqual(["map"]); expect(await polls(b, c.of(b), two.id)).toContain("Red"); await meet(a, b); alike(a, b); expect(await polls(b, c.of(b), two.id)).not.toContain("Red"); }
}));
test("the first boards that are chosen after the trial version count as chosen", () => eachWay(async meets => {
  for (const chooses of ["a", "b"]) for (const other of ["sends", "words", "note", "gone"]) { const { a, b, two, edit } = await drafted(meets, "person"); /* It kept all of it in one piece. */ for (const m of [a, b]) { const gid = m.store.get<{ gid: string }>("select gid from part where kind='comment' and part='state'")!.gid, its = m.store.get<{ val: string }>("select val from part where gid=? and part='about'", gid)!.val, state = JSON.parse(m.store.get<{ val: string }>("select val from part where gid=? and part='state'", gid)!.val); m.store.run("update part set val=? where gid=? and part='state'", JSON.stringify({ ...state, boards: JSON.parse(its).map((x: object) => ({ ...x, answer: null })) }), gid); m.store.run("delete from part where gid=? and part='about'", gid); }
    const [x, y] = chooses === "a" ? [a, b] : [b, a]; await edit(x, { boards: ["map"] }); await Bun.sleep(3); if (other === "sends") await y.tx(s => s.sendReview(y.at("loaf/order-page").design, [[row(y, "Red").id, y.store.get<{ id: number }>("select id from session where task=?", two.task)!.id]])); else if (other === "gone") await remove(y, "Red"); else await edit(y, other === "words" ? { text: "Blue" } : { note: true });
    await meets(a, b); alike(a, b); const t = other === "words" ? "Blue" : "Red"; expect(texts(a).join()).toContain(t); for (const m of [a, b]) expect(about(m, t)).toEqual(["map"]); }
}));
test("an answer isn't saved while the round that goes with new words is still coming", async () => {
  const { a, b, one } = await pair(), c = claims([a, b]); await say(b, "Red", sessions(b, one.task)); await meet(a, b); await polls(a, c.of(a), one.id); await b.tx(s => s.reply(row(b, "Red"), "Stop")); let half = 0;
  await carry(b, a, 1, async () => { if (row(a, "Red").state === "sent" || !texts(a).join().includes("Stop")) return; half++; await expect(claimed(a, c.of(a), one.id, "Made red")).rejects.toThrow("wasn't saved"); }); expect(half).toBeGreaterThan(0); await meet(a, b); expect(await polls(a, c.of(a), one.id)).toContain("Stop"); await claimed(a, c.of(a), one.id, "Left it"); await meet(a, b); alike(a, b);
});
test("a board that is back is nothing new to an agent that is done, and is to one that had never heard of it", () => eachWay(async meets => {
  const { a, b, two, edit, c } = await drafted(meets, "person"); await edit(a, { boards: ["basket", "map"] }); await a.design("Other"); await a.tx(s => s.move("loaf/order-page/map", { design: "loaf/other" })); await meet(a, b); await b.tx(s => s.sendReview(b.at("loaf/order-page").design, [[row(b, "Red").id, two.id]])); expect(await polls(b, c.of(b), two.id)).toContain("Red"); await answers(b, two.id, "done", "Made red"); await meet(a, b);
  await a.tx(s => s.move("loaf/other/map", { design: "loaf/order-page" })); await meets(a, b); alike(a, b); for (const m of [a, b]) { expect(about(m, "Red")).toEqual(["basket", "map"]); expect(row(m, "Red").state).toBe("done"); } await b.tx(s => s.reply(row(b, "Red"), "Dark", true)); await b.tx(s => s.editDraft(row(b, "Red"), { delete: true })); expect(row(b, "Red").state).toBe("done");
}));
test("a comment that went along with the board chosen on another Mac is told to its agent, which had heard of the other one only", () => eachWay(async meets => {
  const { a, b, two, edit, c } = await drafted(meets, "person"); await edit(a, { boards: ["basket", "map"] }); await meet(a, b); await edit(a, { boards: ["map"] }); await b.design("Other"); await b.tx(s => s.move("loaf/order-page/map", { design: "loaf/other" })); await b.tx(s => s.sendReview(b.at("loaf/order-page").design, [[row(b, "Red").id, two.id]])); expect(await polls(b, c.of(b), two.id)).toContain("Red");
  await meets(a, b); alike(a, b); expect(about(b, "Red")).toEqual(["map"]); expect(await polls(b, c.of(b), two.id)).toContain("Red");
}));
test("an answer stands, also when a board that it is about was moved on the other Mac after that", () => eachWay(async meets => {
  const { a, b, two, edit, c } = await drafted(meets, "person"); await edit(a, { boards: ["basket", "map"] }); await a.design("Other"); await meet(a, b); await b.tx(s => s.sendReview(b.at("loaf/order-page").design, [[row(b, "Red").id, two.id]])); await polls(b, c.of(b), two.id); await meet(a, b);
  await answers(b, two.id, "done", "Made red"); await Bun.sleep(80); await a.tx(s => s.move("loaf/order-page/map", { design: "loaf/other" })); await meets(a, b); alike(a, b); expect(row(a, "Red").state).toBe("done"); expect(about(a, "Red")).toEqual(["basket"]);
}));

/* ---- found by the eleventh review ---- */

const both = async (meets: (a: Mac, b: Mac) => Promise<void>, by: "phone" | "person" = "person") => { const x = await drafted(meets, by); await x.edit(x.a, { boards: ["basket", "map"] }); await x.a.design("Other"); await meet(x.a, x.b); return x; };
const goes = (m: Mac, board: string, from: string, to: string) => m.tx(s => s.move(`loaf/${from}/${board}`, { design: `loaf/${to}` })), away = (m: Mac, x: string) => goes(m, x, "order-page", "other"), home = (m: Mac, x: string) => goes(m, x, "other", "order-page");
/** As Codex gets it: what it is told goes out first, and is only known to be there later. */
const codex = async (m: Mac, session: number, meanwhile = async () => {}) => { const cs = m.store.waitingFor(session).filter(c => c.handed_at === null), said = m.store.saying(cs), text = cs.length ? letter(m.store, cs) : ""; await meanwhile(); if (cs.length) await m.tx(s => s.handed(cs, said)); return text; };
const sends = (m: Mac, text: string, to: number) => m.tx(s => s.sendReview(s.resolve("loaf/order-page").design, [[row(m, text).id, to]]));

test("a board that is moved away and back says nothing about who has the comment, or how far they are", () => eachWay(async meets => {
  for (const board of ["basket", "map"]) for (const done of [false, true]) { const { a, b, one, two } = await both(meets); await sends(a, "Red", one.id); await hears(a, one.id); await meet(a, b); await b.tx(s => s.giveTo(row(b, "Red"), two.id)); expect(await hears(b, two.id)).toContain("Red"); if (done) await answers(b, two.id, "done", "Made red"); await Bun.sleep(3); await away(a, board); await home(a, board);
    await meets(a, b); alike(a, b); for (const m of [a, b]) expect(row(m, "Red").to_session).toBe(session(m, two.task!)); expect(b.store.passedFrom(two.id)).toEqual([]); expect(a.store.passedFrom(one.id)).toHaveLength(1); if (done) expect(row(a, "Red").state).toBe("done"); else expect(await answers(b, two.id, "done", "Made red")).toContain("will see it as done"); }
}));
test("an agent's last instruction is about the boards that stand, however it gets them, and a reply that is taken back doesn't tell it again", () => eachWay(async meets => {
  const { a, b, two, edit } = await drafted(meets, "person"); await sends(b, "Red", two.id); expect(await codex(b, two.id)).toContain("Red"); await edit(a, { boards: ["map"] }); await carry(a, b); expect(about(b, "Red")).toEqual(["map"]); expect(await codex(b, two.id)).toContain("Red"); await edit(a, { boards: ["basket"] }); await meets(a, b); alike(a, b); expect(about(b, "Red")).toEqual(["basket"]); expect(await codex(b, two.id)).toContain("Red"); expect(await codex(b, two.id)).toBe("");
  for (let i = 0; i < 3; i++) { await b.tx(s => s.reply(row(b, "Red"), "Dark")); await b.tx(s => s.takeBack(row(b, "Red"))); expect(await codex(b, two.id)).toBe(""); }
}));
test("what changes while an agent is being told is compared with what it was told", async () => {
  const { a, b, two, edit } = await drafted(meet, "person"); await sends(b, "Red", two.id); await hears(b, two.id); await edit(a, { boards: ["map"] }); await carry(a, b); await codex(b, two.id, async () => { await edit(a, { boards: ["basket"] }); await carry(a, b); }); await meet(a, b); alike(a, b); expect(about(b, "Red")).toEqual(["basket"]); expect(await codex(b, two.id)).toContain("Red");
  // It asks for it meanwhile, and what it got then is what it knows.
  await edit(a, { boards: ["map"] }).catch(() => {}); await b.tx(s => s.reply(row(b, "Red"), "Dark")); await codex(b, two.id, async () => { await polls(b, claims([a, b]).of(b), two.id); }); expect(await codex(b, two.id)).toBe("");
});
test("a board that a person took out of a comment is no board that only moved", () => eachWay(async meets => {
  const { a, b, d, one, edit } = await drafted(meets, "person"); void d; await edit(a, { boards: ["basket", "map"] }); await a.design("Other"); await meet(a, b); await edit(b, { boards: ["basket"] }); await sends(a, "Red", one.id); expect(await hears(a, one.id)).toContain("map"); await away(b, "map"); await carry(b, a); await home(a, "map"); await meets(a, b); alike(a, b);
  for (const m of [a, b]) expect(about(m, "Red")).toEqual(["basket"]); expect(await hears(a, one.id)).toContain("Red"); await meet(a, b); expect(await hears(a, one.id)).toBe("");
}));
test("while the rest of what the other Mac says is on its way, whoever read a comment before neither gets it again nor answers it", async () => {
  const { a, b, d, one, two, c } = await drafted(meet, "person"); await sends(a, "Red", one.id); await hears(a, one.id); await meet(a, b); await b.tx(s => s.reply(row(b, "Red"), "Dark")); await b.write(d, "Map", `<main>${"<p>A lot of it</p>".repeat(4000)}</main>`); await b.tx(s => s.giveTo(row(b, "Red"), two.id)); await polls(b, c.of(b), two.id); let half = 0;
  await carry(b, a, 1, async () => { if (!texts(a).join().includes("Dark") || row(a, "Red").to_session !== one.id) return; half++; expect(await polls(a, c.of(a), one.id)).not.toContain("Dark"); await answers(a, one.id, "done", "Made dark").then(() => { throw new Error("It was saved."); }, e => expect(String(e)).toMatch(/wasn't saved|another agent/)); }); expect(half).toBeGreaterThan(0);
  await meet(a, b); alike(a, b); expect(await answers(b, two.id, "done", "Made dark")).toContain("will see it as done"); await meet(a, b); alike(a, b); expect(row(a, "Red").to_session).toBe(session(a, two.task!));
});
test("an answer isn't saved once other boards have arrived, also while the rest is still coming", async () => {
  const { a, b, d, one, edit, c } = await drafted(meet, "person"); await edit(b, { boards: ["map"] }); await sends(a, "Red", one.id); await polls(a, c.of(a), one.id); await b.write(d, "Basket", `<main>${"<p>A lot of it</p>".repeat(4000)}</main>`).catch(() => {}); let half = 0;
  await carry(b, a, 1, async () => { if (about(a, "Red").join() !== "map" || row(a, "Red").state === "sent") return; half++; await expect(answers(a, one.id, "done", "Made red")).rejects.toThrow("wasn't saved"); }); expect(half).toBeGreaterThan(0); await meet(a, b); expect(await polls(a, c.of(a), one.id)).toContain("Red");
});
test("what an agent had before this version is known after it, so it hears what was changed elsewhere", () => eachWay(async meets => {
  for (const how of [{ boards: ["map"] }, { text: "Blue" }]) { const { a, b, two, edit } = await drafted(meets, "person"); await sends(b, "Red", two.id); await hears(b, two.id); await edit(a, how); /* As the trial version left it. */ b.store.close(); const db = new (await import("bun:sqlite")).Database(join(b.dir, "boards.db")); db.run("drop table told_of"); db.run("delete from given"); db.close(); const again = mac("Air", b.dir); await again.tx(() => { again.shared.awake(); again.shared.learn(); });
    await meets(a, again); alike(a, again); expect(await hears(again, two.id)).toContain("text" in how ? "Blue" : "Red"); macs.splice(macs.indexOf(b), 1); }
}));
test("a comment is about all that was chosen once a board is back, also when it was written, deleted or not shared while that was away", () => eachWay(async meets => {
  { const { a, b, said, c } = await drafted(meets, "phone", false); void c; const q = mail(a), on = (x: string) => q.numbers.out("board", a.at(`loaf/order-page/${x}`).board!.id), two_ = { ...said, boards: ["basket", "map"], on: [on("basket"), on("map")], text: "Both", once: "both".padEnd(22, "-") }; await a.design("Other"); await meet(a, b); await away(b, "map"); await mail(b).leave([two_]); expect(about(b, "Both")).toEqual(["basket"]); await meets(a, b); await home(a, "map"); await meet(a, b); alike(a, b); for (const m of [a, b]) expect(about(m, "Both")).toEqual(["basket", "map"]); }
  { const { a, b } = await both(meets); await away(a, "map"); await remove(a, "Red"); await meets(a, b); await undoDelete(a); await home(a, "map"); await meets(a, b); alike(a, b); for (const m of [a, b]) expect(about(m, "Red")).toEqual(["basket", "map"]); }
  { const { a, b } = await both(meets); await end(a, b); await away(a, "map"); await home(a, "map"); await begin(a, b); await meet(a, b); alike(a, b); for (const m of [a, b]) expect(about(m, "Red")).toEqual(["basket", "map"]); }
}));
test("an agent that got a comment from the phone for another place, because its own was put away there, hears where it belongs", () => eachWay(async meets => {
  for (const how of ["archived", "removed"]) { const { a, b, d, said, two } = await drafted(meets, "phone", false); void d; const q = mail(b), c = { once: "place".padEnd(22, "-"), text: "Here", design: "loaf/order-page", board: "loaf/order-page/basket", on: mail(a).numbers.out("board", a.at("loaf/order-page/basket").board!.id), to: null }; void said; await mail(a).leave([c]); await b.tx(s => { if (how === "archived") s.putAway("loaf/order-page/basket", true); else { const { design, board } = s.resolve("loaf/order-page/basket"); s.removeBoard(design, board!, null); } });
    await q.leave([{ ...c, to: q.numbers.out("session", two.id) }]); expect(row(b, "Here").board_id).toBe(0); await hears(b, two.id); await meets(a, b); await b.tx(s => { if (how === "archived") s.putAway("loaf/order-page/basket", false); }); await meet(a, b); alike(a, b); expect(row(b, "Here").board_id).toBe(b.store.get<{ id: number }>("select id from board where slug='basket'")!.id); if (how === "archived") expect(await hears(b, two.id)).toContain("Here"); else expect(row(b, "Here").handed_at).toBeNull(); }
}));
test("what is in another design for now is neither shown with a comment nor waited for, and choosing what is shown keeps it", () => eachWay(async meets => {
  { const { a, b, edit } = await both(meets); await away(a, "map"); await meet(a, b); await edit(a, { boards: ["basket"], text: "Blue" }); await a.tx(s => s.putAway("loaf/order-page/basket", true)); expect(a.store.unsent()).toEqual([]); await a.tx(s => s.putAway("loaf/order-page/basket", false)); expect(a.store.unsent()).toHaveLength(1); await home(a, "map"); await meets(a, b); alike(a, b); for (const m of [a, b]) expect(about(m, "Blue")).toEqual(["basket", "map"]); await away(a, "map"); const { design } = a.at("loaf/order-page"); await a.write(design, "Pay", BOARD); await edit(a, { boards: ["pay"] }, "Blue"); await home(a, "map"); await meets(a, b); alike(a, b); for (const m of [a, b]) expect(about(m, "Blue")).toEqual(["pay"]); }
  { const { a, b, one } = await both(meets), design = a.at("loaf/order-page").design, needs = () => a.store.yours().filter(y => y.ref === "loaf/order-page").length, seen = () => a.store.view(design).comments.length; await away(a, "map"); await sends(a, "Red", one.id); await polls(a, claims([a, b]).of(a), one.id);
    // Somebody draws on the one that is elsewhere: nothing that this is about here changed.
    await a.edit("loaf/other/map", [{ el: el(a, "<h1", "loaf/other/map"), text: "Maps" }]); await answers(a, one.id, "done", "Made red"); expect(a.store.view(design).comments[0]!.same).toBe(true); expect([needs(), seen()]).toEqual([1, 1]);
    // And once its only one here is put away, there is nothing to see, and nothing for the agent, until that is back.
    await a.tx(s => s.putAway("loaf/order-page/basket", true)); expect([needs(), seen()]).toEqual([0, 0]); await a.tx(s => s.putAway("loaf/order-page/basket", false)); expect([needs(), seen()]).toEqual([1, 1]); await a.tx(s => s.reply(row(a, "Red"), "Dark")); await a.tx(s => s.putAway("loaf/order-page/basket", true)); expect(a.store.waitingFor(one.id)).toEqual([]); await a.tx(s => s.putAway("loaf/order-page/basket", false)); expect(a.store.waitingFor(one.id)).toHaveLength(1); await meets(a, b); alike(a, b); }
}));
test("a design and its first version have one time, so both Macs say the same", async () => {
  const a = mac("Studio"), real = Date.now; let now = 1_800_000_000_000; Date.now = () => ++now; try { const d = await a.design("Order page"); expect(a.store.versions(d.id)[0]!.at).toBe(a.store.get<{ at: number }>("select at from design where id=?", d.id)!.at); } finally { Date.now = real; }
});
test("another choice of boards that arrives says nothing anew about who has the comment, whatever else is touched then", async () => {
  const { a, b, d, two, edit } = await drafted(meet, "person"); void d; await a.design("Other"); await meet(a, b); await edit(a, { boards: ["basket", "map"] }); await sends(b, "Red", two.id); await b.tx(() => b.shared.retry()); await carry(a, b); expect(about(b, "Red")).toEqual(["basket", "map"]);
  const says = () => b.store.get<{ n: number }>("select n from part where kind='comment' and part='state'")!.n, had = says(); await away(b, "basket"); await away(b, "map"); await b.tx(() => b.shared.retry()); expect(says()).toBe(had); await meet(a, b); alike(a, b);
});
test("a reply that is held here tells its agent to leave nothing, whatever else of the comment arrives", async () => {
  const { a, b, two } = await both(meet); await sends(b, "Red", two.id); await hears(b, two.id); await answers(b, two.id, "done", "Made red"); await meet(a, b); await b.tx(s => s.reply(row(b, "Red"), "Dark", true)); await away(a, "basket"); await away(a, "map"); await meet(a, b); alike(a, b); expect(b.store.passedFrom(two.id)).toEqual([]);
});
test("the same boards in another order are no change, so what an agent is being told counts as told", async () => {
  const { a, b, two, edit } = await drafted(meet, "person"); await a.design("Other"); await meet(a, b); await edit(b, { boards: ["map"] }); await edit(b, { boards: ["basket", "map"] }); await sends(b, "Red", two.id); await carry(b, a);
  await away(a, "basket"); await away(a, "map"); await codex(b, two.id, async () => { await carry(a, b); }); expect(row(b, "Red").handed_at).not.toBeNull(); await meet(a, b); alike(a, b);
});

/* ---- found by the twelfth review ---- */

/** As the trial version left it: which boards a comment is about was a part of who has it, drafts too, and what agents were told wasn't kept. */
const fromTrial = async (m: Mac) => {
  m.store.run("update part set val=json_set(val, '$.boards', json((select json_group_array(json_set(j.value, '$.answer', null)) from part a, json_each(a.val) j where a.gid=part.gid and a.part='about'))) where kind='comment' and part='state'"); m.store.run("update part set val=json_set(val, '$.phone', 'yes') where kind='comment' and part='state' and json_extract(val, '$.phone') is not null"); m.store.run("delete from part where kind='comment' and part in ('about','words')");
  m.store.close(); const db = new (await import("bun:sqlite")).Database(join(m.dir, "boards.db")); db.run("drop table told_of"); db.run("delete from given"); db.close(); const again = mac(m.name, m.dir); macs.splice(macs.indexOf(m), 1); await again.tx(() => { again.shared.awake(); again.shared.learn(); }); return again;
};
test("a draft from the trial version that is changed on one Mac keeps its agent, its answer and its words from the other", () => eachWay(async meets => {
  for (const by of ["phone", "person"] as const) for (const how of [{ text: "Blue" }, { boards: ["map"] }]) for (const first of ["change", "send"]) { const x = await drafted(meets, by), a = await fromTrial(x.a), b = await fromTrial(x.b), { two, edit } = x; if (first === "change") await edit(a, how); await Bun.sleep(3); await sends(b, "Red", two.id); await hears(b, two.id); await answers(b, two.id, "done", "Made red"); if (first === "send") { await Bun.sleep(3); await edit(a, how); }
    await meets(a, b); alike(a, b); const c = b.store.get<Comment>("select * from comment")!; expect(c.to_session).toBe(two.id); expect(texts(b).join()).toContain("Red"); expect(texts(b).join()).toContain("Made red"); expect(await hears(b, two.id)).toContain("text" in how ? "Blue" : "Red"); if ("boards" in how) expect(b.store.aboutNow(c).boards.map(x => x.slug)).toEqual(["map"]); }
}));
test("a note and other words, each from one Mac, both stand on a draft from the trial version", () => eachWay(async meets => {
  for (const by of ["phone", "person"] as const) { const x = await drafted(meets, by), a = await fromTrial(x.a), b = await fromTrial(x.b); await x.edit(a, { note: true }); await Bun.sleep(3); await x.edit(b, { text: "Blue" }); await meets(a, b); alike(a, b); expect(row(a, "Blue").state).toBe("note"); }
}));
test("what an agent was told before this version is known too while a reply to it is held", async () => {
  const x = await drafted(meet, "person"), { two, edit } = x; await sends(x.b, "Red", two.id); await hears(x.b, two.id); await answers(x.b, two.id, "done", "Made red"); await x.b.tx(s => s.reply(row(x.b, "Red"), "Dark", true)); const b = await fromTrial(x.b), a = await fromTrial(x.a); await edit(a, { text: "Blue" });
  await meet(a, b); alike(a, b); for (const w of ["Red", "Made red", "Dark", "Blue"]) expect(texts(b).join()).toContain(w); const c = b.store.get<Comment>("select * from comment")!; await b.tx(s => s.sendReview(b.at("loaf/order-page").design, [[c.id, two.id]])); const got = await hears(b, two.id); expect(got).toContain("Dark"); expect(got).toContain("Blue"); await meet(a, b); alike(a, b);
});
test("a reply that had to wait for the rest of a transfer goes to its agent when that is here, also when the rest says nothing of it", async () => {
  for (const harness of ["codex", "claude"]) { const { a, b, d } = await pair(), one = await a.agent("coder", harness); await a.tx(s => s.commentAll(d, ["basket"], { text: "Red", state: "waiting" })); await sends(a, "Red", one.id); await hears(a, one.id); await meet(a, b);
    const log = join(a.dir, "queued"), was = process.env.TACKBOARD_HOME; process.env.TACKBOARD_HOME = a.dir; const deliver = new Deliver(a.store, join(import.meta.dir, "fake-codex.sh")), got = harness === "claude" ? deliver.wait(one.id, 5000) : null;
    try { await b.tx(s => s.reply(row(b, "Red"), "Dark")); await b.tx(s => s.write(b.at("loaf/order-page").design, { board: "Wide", html: `<main>${"<p>A lot of it</p>".repeat(8000)}</main>` }, null)); await b.design("Later"); let held = 0;
      await carry(b, a, 1, async () => { if (!texts(a).join().includes("Dark") || a.store.waitingFor(one.id).length) return; held++; await Bun.sleep(90); expect(await Bun.file(log).exists()).toBe(false); }); expect(held).toBeGreaterThan(0);
      if (got) expect(await got).toContain("Dark"); else { for (let i = 0; i < 100 && !(await Bun.file(log).exists() && row(a, "Red").handed_at !== null); i++) await Bun.sleep(20); expect(await Bun.file(log).text()).toContain("Dark"); } expect(row(a, "Red").handed_at).not.toBeNull(); } finally { deliver.stop(); if (was === undefined) delete process.env.TACKBOARD_HOME; else process.env.TACKBOARD_HOME = was; } }
});
test("another agent that gets a comment while a transfer is on its way, and never read it, has nothing to wait for", async () => {
  const { a, b, d, one } = await drafted(meet, "person"), three = await a.agent("three"); await meet(a, b); await sends(a, "Red", one.id); await hears(a, one.id); await meet(a, b); await b.tx(s => s.giveTo(row(b, "Red"), session(b, three.task!))); await b.write(d, "Map", `<main>${"<p>A lot of it</p>".repeat(4000)}</main>`); let got = 0;
  await carry(b, a, 1, async () => { if (row(a, "Red").to_session === three.id && !got) { expect(await hears(a, three.id)).toContain("Red"); got++; } }); expect(got).toBe(1); await meet(a, b); alike(a, b);
});
test("what a phone said about some boards is about exactly those once they are back, wherever they were when a Mac took it, or the words are shown", async () => {
  const B = ["basket", "map", "pay"], some = (n: number) => B.filter((_, i) => n >> i & 1); let put = 0, kept = 0;
  const { a, d } = await pair(); await a.write(d, "Map", BOARD); await a.write(d, "Pay", BOARD); await a.design("Other"); const q = mail(a), on = new Map(B.map(x => [x, q.numbers.out("board", a.at(`loaf/order-page/${x}`).board!.id)] as const)); let n = 0;
  for (let moved = 0; moved < 8; moved++) for (let hidden = 0; hidden < 8; hidden++) for (let pick = 1; pick < 8; pick++) { const chosen = some(pick), at = (x: string) => (some(moved).includes(x) ? "other" : "order-page"), text = `t${++n}`;
    for (const x of some(moved)) await away(a, x); for (const x of some(hidden)) await a.tx(s => s.putAway(`loaf/${at(x)}/${x}`, true)); await mail(a).leave([{ design: "loaf/order-page", boards: chosen, on: chosen.map(x => on.get(x)), text, once: `o${n}`.padEnd(22, "-"), to: null }]); const c = a.store.get<Comment>("select c.* from comment c join msg m on m.comment_id=c.id where m.text=?", text);
    const seen = chosen.filter(x => !some(hidden).includes(x)); if (!seen.length) { expect(c, text).toBeNull(); const u = mail(a).book.unplaced.at(-1)!; expect([u.text, u.why], text).toEqual([text, "archived"]); kept++; } else { expect(a.store.aboutNow(c!).boards.length, text).toBeGreaterThan(0); put++; }
    for (const x of some(hidden)) await a.tx(s => s.putAway(`loaf/${at(x)}/${x}`, false)); for (const x of some(moved)) await home(a, x); if (c) { const now = a.store.get<Comment>("select * from comment where id=?", c.id)!; expect([...a.store.aboutNow(now).boards.map(b => b.slug)].sort(), text).toEqual(chosen); await a.tx(s => s.editDraft(now, { delete: true })); } }
  expect(put + kept).toBe(448); expect(kept).toBeGreaterThan(50);
});
test("to choose the boards that are shown is no choice, so one that is archived for now stays chosen", async () => {
  const { a, b, edit } = await drafted(meet, "person"); await edit(a, { boards: ["basket", "map"] }); await a.tx(s => s.putAway("loaf/order-page/map", true)); await edit(a, { text: "Blue", boards: ["basket"] }); await a.tx(s => s.putAway("loaf/order-page/map", false)); expect(about(a, "Blue")).toEqual(["basket", "map"]); await edit(a, { boards: ["map"] }, "Blue"); expect(about(a, "Blue")).toEqual(["map"]); await meet(a, b); alike(a, b);
});
test("a reply that waited for the rest of a transfer goes to its agent when the Macs are disconnected before that comes", async () => {
  const { a, b, d, one } = await drafted(meet, "person"); await sends(a, "Red", one.id); await hears(a, one.id); await meet(a, b); await b.tx(s => s.reply(row(b, "Red"), "Dark")); await b.write(d, "Map", `<main>${"<p>A lot of it</p>".repeat(4000)}</main>`); let events = 0;
  await carry(b, a, 1, () => { if (texts(a).join().includes("Dark") && row(a, "Red").state === "sent" && !a.store.waitingFor(one.id).length) throw new Error("enough"); }).catch(e => { if (e.message !== "enough") throw e; }); expect(a.store.waitingFor(one.id)).toEqual([]); a.store.onEvents(es => { events += es.filter(e => e.type === "comment").length; });
  await a.tx(() => a.shared.end()); expect(events).toBeGreaterThan(0); expect(await hears(a, one.id)).toContain("Dark");
});

/* ---- found by the thirteenth review ---- */

/** A phone that asks this Mac while it is awake, for what is about one board or several. */
const live = (m: Mac) => { const q = mail(m), ask = allowed({ store: m.store, numbers: q.numbers, before: q.book, acts: { comment: (b: any) => m.tx(s => { const { design, board } = s.resolve(b.boards ? b.design : b.board), c = b.boards ? s.commentAll(design, b.boards, { text: b.text, state: "waiting" }) : s.comment(design, board!, { ...b, state: "waiting" }); b.made(c.id); return c; }), draft: async () => ({}) } } as any); return { ...q, ask }; };
test("what a phone says is put where one of its boards can be seen, or refused, whichever designs are archived", async () => {
  const { a, b, d } = await pair(), B = ["basket", "map", "pay"], some = (n: number) => B.filter((_, i) => n >> i & 1); await a.write(d, "Map", BOARD); await a.write(d, "Pay", BOARD); await a.write(await a.design("Other"), "Rest", BOARD); await a.write(d, "Stays", BOARD); const q = live(a), on = new Map(B.map(x => [x, q.numbers.out("board", a.at(`loaf/order-page/${x}`).board!.id)] as const)); let n = 0, put = 0, not = 0;
  for (let moved = 0; moved < 8; moved++) for (let away_ = 0; away_ < 4; away_++) { const D = ["order-page", "other"], shut = D.filter((_, i) => away_ >> i & 1), at = (x: string) => (some(moved).includes(x) ? "other" : "order-page"); for (const x of some(moved)) await away(a, x); for (const x of shut) await a.tx(s => s.putAway(`loaf/${x}`, true));
    for (let pick = 1; pick < 8; pick++) for (const one of pick & (pick - 1) ? [false] : [true, false]) for (const how of ["live", "left"]) { const chosen = some(pick), text = `t${++n}`, say = one ? { board: `loaf/order-page/${chosen[0]}`, on: on.get(chosen[0]!), rect: { x: 1, y: 1, w: 20, h: 20 } } : { design: "loaf/order-page", boards: chosen, on: chosen.map(x => on.get(x)) }, seen = chosen.filter(x => !shut.includes(at(x))), once = `p${n}`.padEnd(22, "-");
      let refused: string | null = null; if (how === "live") await q.ask("comment", { ...say, text, once }).catch(e => { refused = e.message; }); else await mail(a).leave([{ ...say, text, once, to: null }]); const c = a.store.get<Comment & { slug: string }>("select c.*, d.slug from comment c join msg m on m.comment_id=c.id join design d on d.id=c.design_id where m.text=?", text), why = JSON.stringify({ moved: some(moved), shut, chosen, one, how });
      if (!seen.length) { expect(c, why).toBeNull(); expect(how === "live" ? refused !== null : mail(a).book.unplaced.at(-1)?.text === text, why).toBe(true); not++; continue; }
      expect(c, `${why} ${refused}`).not.toBeNull(); expect(shut, why).not.toContain(c!.slug); put++; if (one) expect(a.store.get<{ slug: string }>("select slug from board where id=?", c!.board_id)!.slug, why).toBe(chosen[0]!); else { const shown = a.store.aboutNow(c!).boards.map(x => x.slug); expect(shown.length, why).toBeGreaterThan(0); for (const x of shown) expect(chosen, why).toContain(x); expect((JSON.parse(c!.boards!) as unknown[]).length, why).toBe(chosen.length); }
      await a.tx(s => s.editDraft(c!, { delete: true })); }
    for (const x of shut) await a.tx(s => s.putAway(`loaf/${x}`, false)); for (const x of some(moved)) await home(a, x); }
  expect(put).toBeGreaterThan(200); expect(not).toBeGreaterThan(100); await meet(a, b); alike(a, b);
}, 60_000);
test("an answer from a turn that began before a reply was put in the queue is about what it read before", async () => {
  for (const first of ["done", "working"] as const) { const { a, d } = await pair(), one = await a.agent("coder", "codex"); await a.tx(s => s.commentAll(d, ["basket"], { text: "Red", state: "waiting" })); await sends(a, "Red", one.id); await hears(a, one.id); const turn = Date.now(); await Bun.sleep(3);
    const was = process.env.TACKBOARD_HOME; process.env.TACKBOARD_HOME = a.dir; const deliver = new Deliver(a.store, join(import.meta.dir, "fake-codex.sh")), by = a.store.get<any>("select * from session where id=?", one.id)!, answer = async (state: string, text: string, turn?: number) => (await TOOLS.find(t => t.name === "canvas_answer")!.run({ comment: "loaf/order-page#c1", state, text }, { store: a.store, session: by, deliver, images: {}, turn } as unknown as Ctx)).text;
    try { const queued = async () => { for (let i = 0; i < 100 && row(a, "Red").handed_at === null; i++) await Bun.sleep(20); expect(row(a, "Red").handed_at).not.toBeNull(); }; await a.tx(s => s.answer(row(a, "Red"), one.id, { state: "working", text: "" })); await a.tx(s => s.reply(row(a, "Red"), "Blue")); await queued();
      expect(await answer(first, "Made it red", turn)).toContain("Blue"); expect(row(a, "Red").state).toBe("working"); expect(texts(a).join()).not.toContain("Made it red"); expect(await answer("done", "Made it blue", turn)).not.toContain("said more"); expect(row(a, "Red").state).toBe("done");
      // The next turn has what was in the queue, and is asked nothing twice. Nor is an agent that doesn't say when its turn began.
      for (const next of [() => Date.now(), () => undefined]) { await a.tx(s => s.reply(row(a, "Red"), "Green")); await queued(); await Bun.sleep(3); expect(await answer("done", "Made it green", next())).not.toContain("said more"); expect(row(a, "Red").state).toBe("done"); }
    } finally { deliver.stop(); if (was === undefined) delete process.env.TACKBOARD_HOME; else process.env.TACKBOARD_HOME = was; } }
});
test("words that one Mac found no place for aren't shown as lost once another has put them somewhere, in either order", async () => {
  for (const order of ["lost first", "placed first", "other words"]) { const { a, b, d } = await pair(); await a.write(d, "Map", BOARD); await meet(a, b); const on = ["basket", "map"].map(x => mail(a).numbers.out("board", a.at(`loaf/order-page/${x}`).board!.id)), said = { design: "loaf/order-page", boards: ["basket", "map"], on, text: "Red", once: ONCE, to: null };
    for (const x of ["basket", "map"]) await a.tx(s => s.putAway(`loaf/order-page/${x}`, true)); if (order !== "placed first") { await mail(a).leave([said]); expect(mail(a).book.unplaced).toHaveLength(1); }
    await mail(b).leave([order === "other words" ? { ...said, text: "Blue" } : said]); expect(mail(b).book.unplaced).toHaveLength(0); await meet(a, b); if (order === "placed first") await mail(a).leave([said]); await mail(a).again(); expect(mail(a).book.unplaced.map(u => u.text), order).toEqual(order === "other words" ? ["Red"] : []); alike(a, b); }
});
test("a page that waited to be claimed goes to its agent when the Macs are disconnected", async () => {
  const { a, b } = await pair(), one = await a.agent("coder", "codex"); await meet(a, b); const was = process.env.TACKBOARD_HOME; process.env.TACKBOARD_HOME = a.dir; const deliver = new Deliver(a.store, join(import.meta.dir, "fake-codex.sh")); let free = false, asked = 0; deliver.may = async (cs, ps) => { asked++; return free ? [cs, ps] : [[], []]; };
  try { await b.tx(s => s.handOver(b.at("loaf/order-page").design, { boards: ["basket"], to: session(b, a.store.get<{ task: string }>("select task from session where id=?", one.id)!.task) })); await meet(a, b); for (let i = 0; i < 100 && !asked; i++) await Bun.sleep(10); expect(asked).toBeGreaterThan(0); await Bun.sleep(150); expect(a.store.page(a.at("loaf/order-page/basket").board!.id)!.handed_at).toBeNull();
    free = true; await a.tx(() => a.shared.end()); for (let i = 0; i < 100 && a.store.page(a.at("loaf/order-page/basket").board!.id)!.handed_at === null; i++) await Bun.sleep(20); expect(a.store.page(a.at("loaf/order-page/basket").board!.id)!.handed_at).not.toBeNull(); } finally { deliver.stop(); if (was === undefined) delete process.env.TACKBOARD_HOME; else process.env.TACKBOARD_HOME = was; }
});
test("an agent that gets its lasting ID is told what waited for it", async () => {
  const { a, d } = await pair(), one = await a.agent("coder", "codex"), ext = a.store.get<{ e: string }>("select ext_id e from session where id=?", one.id)!.e; a.store.run("update session set ext_id=null where id=?", one.id); const was = process.env.TACKBOARD_HOME; process.env.TACKBOARD_HOME = a.dir; const deliver = new Deliver(a.store, join(import.meta.dir, "fake-codex.sh"));
  try { await a.tx(s => s.commentAll(d, ["basket"], { text: "Red", state: "waiting" })); await sends(a, "Red", one.id); await Bun.sleep(200); expect(row(a, "Red").handed_at).toBeNull(); await a.tx(s => { s.run("update session set ext_id=? where id=?", ext, one.id); s.emit({ type: "session", id: one.id } as any); }); for (let i = 0; i < 100 && row(a, "Red").handed_at === null; i++) await Bun.sleep(20); expect(row(a, "Red").handed_at).not.toBeNull(); } finally { deliver.stop(); if (was === undefined) delete process.env.TACKBOARD_HOME; else process.env.TACKBOARD_HOME = was; }
});
test("a phone's comment about more boards than a Mac takes is refused, never cut", async () => { const { a } = await pair(), q = live(a), id = q.numbers.out("board", a.at("loaf/order-page/basket").board!.id); for (const ask of ["comment", "draft"]) await expect(q.ask(ask, { id: 1, design: "loaf/order-page", boards: Array(501).fill("basket"), on: Array(501).fill(id), text: "Red" })).rejects.toThrow("too many boards"); expect(texts(a)).toEqual([]); });
