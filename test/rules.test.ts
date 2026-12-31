/** The rules two Macs go by, each tried in the way a person would run into it. What happens in any order is in together.test.ts. */
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Claims } from "../src/macs/claims";
import type { Macs } from "../src/macs/macs";
import { type Comment, type Told, TwoOf } from "../src/store";
import { Mac, carry, looks, loose, meet } from "./macs";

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

/** The relay, as far as claims go: it gives each to the first who asks, while it can be reached. */
const claims = (ms: Mac[]) => { const gave = new Map<string, string>(), off = new Set<Mac>(), told: string[] = []; return { off, told, of: (m: Mac) => new Claims({ store: m.store, shared: m.shared, me: m.name, links: new Map(), circle: { any: true, get: (id: string) => ms.find(x => x.name === id) ?? null, all: () => ms.filter(x => x !== m).map(x => ({ self: x.shared.me.id, had: x.shared.had })) }, get ready() { return !off.has(m); }, ask: async ({ key }: { key: string }) => { if (off.has(m)) return null; if (!gave.has(key)) gave.set(key, m.name); return { t: "claimed", who: gave.get(key) }; }, afar: (s: number | null) => s !== null && !!m.store.get("select 1 from afar where session_id=?", s), told: (id: string) => told.push(id), news() {}, host: { takes: () => true, again: () => {} } } as unknown as Macs) }; };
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
  for (const m of [a, b]) { const c = row(m, "Calmer"); expect(c.design_id).toBe(m.at("loaf/order-page").design.id); expect(m.store.aboutNow(c).boards.map(x => x.slug)).toEqual(["pay"]); expect(JSON.parse(c.boards!)).toHaveLength(1); }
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
