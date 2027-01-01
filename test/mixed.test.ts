/** What must neither get lost nor mixed up when two Macs come together: versions, old addresses and numbers, words, and who gets what. */
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Claims } from "../src/macs/claims";
import type { Macs } from "../src/macs/macs";
import { Pictures } from "../src/macs/pictures";
import { type Comment, type Page, type Told, TwoOf } from "../src/store";
import { Mac, looks, loose, meet } from "./macs";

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

/** The agent hears that the address is something else's now. */
const hears = async (m: Mac, f: () => unknown, now: string) => { let e: unknown = null; try { f(); } catch (x) { e = x; } expect(e).toBeInstanceOf(TwoOf); expect((e as Error).message).toContain(now); await m.tx(s => s.heard(e as TwoOf)); };

test("two designs that are the same now but were closed differently stay two, and no version is lost", async () => {
  const a = mac("Studio"), b = mac("Air"); for (const m of [a, b]) { await m.repo(); const d = await m.design("Order page"); await m.write(d, "Basket", `<h1>As ${m.name} had it</h1>`); await m.tx(s => s.closeVersion(d, `From ${m.name}`)); await m.write(d, "Basket", BOARD); await Bun.sleep(3); }
  await a.begin(); await b.begin(); await meet(a, b); alike(a, b); const all = looks(a).flatMap(p => p.designs).flatMap(d => d.versions.filter(v => v.closed).map(v => v.name)); expect(all.sort()).toEqual(["From Air", "From Studio"]);
});
test("two copies of a repository with a design of one name: an agent that knew one of them still changes that one", async () => {
  const a = mac("Studio"), x = await a.agent("x"), y = await a.agent("y"), draw = async (project: string, text: string, by: number) => { const d = await a.design("Order", project); await a.write(d, "Pay", `<h1>${text}</h1>`, by); await a.tx(s => s.visit(d.id, by)); await Bun.sleep(3); return d; };
  await a.repo("Loaf", "bakery"); await draw("Loaf", "First", x.id); await a.repo("Copy", "bakery"); await draw("Copy", "Second", y.id); const b = mac("Air"); await a.begin(); await b.begin(); await meet(a, b); alike(a, b);
  const html = (m: Mac, ref: string, by?: number) => { const r = m.store.resolve(ref, by); return m.store.head(r.board!.id).doc.html; }; expect(looks(a).map(p => p.designs.map(d => d.slug))).toEqual([["order", "order-studio"]]);
  for (const by of [y.id, x.id, undefined]) expect(html(a, "copy/order/pay", by)).toContain("Second"); expect(html(b, "copy/order/pay")).toContain("Second"); expect(html(a, "loaf/order/pay", x.id)).toContain("First");
  // It is written to by the old address with the revision that was read.
  await a.tx(s => { const { design, board } = s.resolve("copy/order/pay", y.id); return s.edit(design, board!, { base: 1, edits: [{ el: "e1", text: "Changed" }] }, y.id); }); expect(html(a, "loaf/order/pay")).toContain("First"); expect(html(a, "loaf/order-studio/pay")).toContain("Changed");
});
test("a design that gave its address to an older one is still found by the agent that worked on it, and only by that one", async () => {
  const a = mac("Studio"), b = mac("Air"), y = await b.agent("y"); await a.repo(); await a.write(await a.design("Order page"), "Basket", BOARD); await Bun.sleep(3); await b.repo(); const e = await b.design("Order page"); await b.write(e, "Basket", BOARD.replace("Rye", "Spelt"), y.id); await b.tx(s => s.visit(e.id, y.id)); await a.begin(); await b.begin(); await meet(a, b); alike(a, b);
  const z = await b.agent("z"), at = (by: number) => b.store.resolve("loaf/order-page/basket", by).design.slug; expect(at(z.id)).toBe("order-page"); await hears(b, () => at(y.id), "loaf/order-page-air/basket"); expect(b.store.resolve("loaf/order-page-air/basket", y.id).design.slug).toBe("order-page-air");
  // Also when it opens the design again by its name.
  expect(await b.tx(s => s.design(b.at("loaf/order-page").project.id, "order-page", y.id).slug)).toBe("order-page-air"); expect(await b.tx(s => s.design(b.at("loaf/order-page").project.id, "order-page", z.id).slug)).toBe("order-page");
});
test("a third Mac knows the old links of a project that became one with another before it was there", async () => {
  const a = mac("Studio"); await a.repo("Loaf", "bakery"); await a.write(await a.design("Order", "Loaf"), "Pay", "<h1>First</h1>"); await Bun.sleep(3); await a.repo("Copy", "bakery"); await a.write(await a.design("Order", "Copy"), "Pay", "<h1>Second</h1>"); await a.write(await a.design("Pick-up", "Copy"), "When", "<h1>Noon</h1>");
  const b = mac("Air"); await a.begin(); await b.begin(); await meet(a, b); const c = mac("Mini"); await c.begin(); await meet(b, c); alike(a, b, c); for (const m of [a, b, c]) { expect(m.html("copy/pick-up/when"), m.name).toContain("Noon"); expect(m.html("copy/order/pay"), m.name).toContain("Second"); }
});
test("a new board isn't taken for one that went into another", async () => {
  const a = mac("Studio"); for (const p of ["Loaf", "Copy"]) { await a.repo(p, "bakery"); await a.write(await a.design("Order", p), "Pay", BOARD); await Bun.sleep(3); } for (const p of ["loaf", "copy"]) a.store.head(a.at(`${p}/order/pay`).board!.id); const b = mac("Air"); await a.begin(); await b.begin(); await meet(a, b); alike(a, b); expect(looks(a)[0]!.designs).toHaveLength(1);
  const d = a.at("loaf/order").design; await a.write(d, "Ship", "<h1>By bike</h1>"); await b.write(b.at("loaf/order").design, "Shop", "<h1>In town</h1>"); await meet(a, b); alike(a, b); expect(a.html("loaf/order/ship")).toContain("By bike"); expect(b.html("loaf/order/shop")).toContain("In town");
});

test("an answer goes to the comment the agent was given, also when that has another number now", async () => {
  const { a, b, one } = await pair(), far = b.store.get<{ id: number }>("select id from session where task=?", one.task)!.id; await say(b, "Darker", far); await Bun.sleep(3); await say(a, "Rounder", one.id); await a.tx(s => s.handed(s.waitingFor(one.id))); await meet(a, b); alike(a, b); expect(texts(a)).toEqual(["1 Darker", "2 Rounder"]);
  const of = (by?: number) => { const c = a.store.resolve("loaf/order-page#c1", by).comment!; return a.store.messages(c.id)[0]!.text; }; await hears(a, () => of(one.id), "#c2"); expect(a.store.resolve("loaf/order-page#c2", one.id).comment!.id).toBe(row(a, "Rounder").id); expect(of()).toBe("Darker"); expect(of((await a.agent("z")).id)).toBe("Darker");
  // Once it was given the other #1 as well, the number alone doesn't say which. It hears that once, and then a number is what it says.
  await a.tx(s => s.handed(s.waitingFor(one.id))); expect(of(one.id)).toBe("Darker");
});
test("no agent is given a reply before its words are here", async () => {
  const { a, b, one } = await pair(); await say(a, "Which one?", one.id); await a.tx(s => s.handed(s.waitingFor(one.id))); await a.tx(s => s.answer(row(a, "Which one?"), one.id, { state: "question", text: "Which colour?" })); await meet(a, b);
  for (let i = 0; i < 6; i++) await b.tx(s => s.rename("loaf/order-page", `Order page ${i} ${"x".repeat(60)}`)); await b.tx(s => s.reply(row(b, "Which one?"), "Blue")); await say(b, "A new one", b.store.get<{ id: number }>("select id from session where task=?", one.task)!.id);
  // Whatever fits into one parcel, down to a single change.
  const me = b.shared.me.id; for (let more = true; more; ) { const x = b.shared.since(me, a.shared.had[me] ?? 0, 1); more = !!x; if (!x) break; await a.tx(() => a.shared.take(JSON.parse(JSON.stringify(x)))); for (const c of a.store.waitingFor(one.id)) if (c.handed_at === null) { const said = a.store.messages(c.id).map(m => m.text); expect(said.at(-1) === "Blue" || said[0] === "A new one", said.join(" / ")).toBe(true); } } expect(a.store.waitingFor(one.id)).toHaveLength(2); await meet(a, b); alike(a, b);
});
test("connected again after they were apart, nothing is there twice", async () => {
  const a = mac("Studio"), b = mac("Air"); for (const m of [a, b]) { await m.repo(); await m.write(await m.design(`By ${m.name}`), "Basket", BOARD); await say(m, `From ${m.name}`, null, `loaf/by-${m.name.toLowerCase()}/basket`); } await a.begin(); await b.begin(); await meet(a, b); alike(a, b); const was = looks(a);
  for (let i = 0; i < 2; i++) { for (const m of [a, b]) await m.tx(() => m.shared.end()); for (const m of [b, a]) await m.tx(() => m.shared.begin(`id-${m.name}-${i}`, `-${i}${m.name[0]!.toLowerCase()}`)); await meet(a, b); alike(a, b); expect(looks(a)).toEqual(was); }
  // What each did alone is on both, and a number that something else had before isn't taken for that.
  for (const m of [a, b]) await m.tx(() => m.shared.end()); await remove(a, "From Air"); await say(a, "New one", null, "loaf/by-air/basket"); await b.edit("loaf/by-studio/basket", [{ el: el(b, "Rye", "loaf/by-studio/basket"), text: "Spelt" }]); await a.edit("loaf/by-studio/basket", [{ el: el(a, "Order", "loaf/by-studio/basket"), text: "Buy" }]); for (const m of [a, b]) await m.tx(() => m.shared.begin(`id-${m.name}-x`, `-x${m.name[0]!.toLowerCase()}`)); await meet(a, b); alike(a, b);
  expect(a.html("loaf/by-studio/basket")).toMatch(/Spelt.*Buy/s); expect(looks(a)[0]!.designs.flatMap(d => d.choices)).toEqual([]); expect(texts(a).filter(t => t.includes("New one"))).toHaveLength(1);
});
test("a comment that was deleted, and brought back on both Macs, is there once", async () => {
  const { a, b } = await pair(); await say(a, "Rounder"); await a.tx(s => s.run("insert into msg(comment_id,who,text,at) values(?,'you','And softer',?)", row(a, "Rounder").id, Date.now())); await meet(a, b);
  for (let i = 0; i < 2; i++) { const by = i ? b : a; await remove(by, "Rounder"); await meet(a, b); alike(a, b); expect(texts(a)).toEqual([]); for (const m of [a, b]) await m.tx(s => s.undo({ id: s.get<{ id: number }>("select max(id) id from decision where kind='delete'")!.id })); await meet(a, b); alike(a, b); expect(texts(a)).toEqual(["1 Rounder / And softer"]); }
});

test("a Mac that was set back to a copy finds out, also when it has changed just as much since", async () => {
  for (const more of [1, 2, 4]) {
    const { a, b } = await pair(); for (const m of [a, b]) await m.tx(() => m.shared.awake()); await a.edit("loaf/order-page/basket", [{ el: el(a, "Rye"), text: "Before" }]); await meet(a, b); const copy = mkdtempSync(join(tmpdir(), "tackboard-mac-")); a.store.db.query("vacuum into ?").run(join(copy, "boards.db"));
    await a.edit("loaf/order-page/basket", [{ el: el(a, "Before"), text: "Lost with the copy" }]); await a.edit("loaf/order-page/basket", [{ el: el(a, "Order"), text: "Buy" }]); await meet(a, b);
    const c = mac("Studio", copy); await c.tx(() => c.shared.awake()); for (let i = 0; i < more; i++) await c.edit("loaf/order-page/basket", [{ el: el(c, i ? `After ${i - 1}` : "Before"), text: `After ${i}` }]);
    const me = c.shared.me.id, fork = c.shared.fork(b.shared.had[me]!, b.shared.eras(me)); expect(fork).not.toBeNull(); expect(c.shared.fork(0, [])).toBeNull(); await c.tx(() => c.shared.renew(`id-new-${more}`, fork!)); await meet(b, c); alike(b, c);
    // Both are there: what the other Mac still had, and what was done since.
    const [d] = looks(c)[0]!.designs, all = d!.boards[0]!.html + d!.choices.map(x => x.html).join(); expect(all).toContain("Buy"); expect(all).toContain(`After ${more - 1}`); expect(all).toContain("Lost with the copy");
    await b.edit("loaf/order-page/basket", [{ el: el(b, "Sourdough"), text: "Sour" }]); await meet(b, c); alike(b, c);
  }
});
test("one that only sleeps, starts again or is far behind isn't taken for a copy", async () => {
  const { a, b } = await pair(), me = a.shared.me.id, fine = () => expect(a.shared.fork(b.shared.had[me]!, b.shared.eras(me))).toBeNull(); fine(); for (let i = 0; i < 40; i++) { await a.tx(() => a.shared.awake()); if (i % 3) await a.tx(s => s.rename("loaf/order-page", `Name ${i}`)); if (i % 7 === 0) await meet(a, b); fine(); } await meet(a, b); fine(); alike(a, b);
});

/** As they do over a line: what isn't taken is offered again from where the other one is by then. */
const loosely = async (...ms: Mac[]) => { for (let i = 0; i < 6; i++) for (const from of ms) for (const to of ms) if (from !== to) for (const who of Object.keys(from.shared.had)) { const x = who === to.shared.me.id ? null : from.shared.since(who, to.shared.had[who] ?? 0); if (x) await to.tx(s => { for (const p of x.parts) if (p.part === "made" && (p.kind === "rev" || p.kind === "variant")) { const h = JSON.parse(p.val).hash; if (h && !s.get("select 1 from blob where hash=?", h)) s.putBlob(from.store.blob(h)); } to.shared.take(JSON.parse(JSON.stringify(x))); }); } };

/** The relay, as far as claims go: it gives each to the first who asks, while it can be reached. */
const claims = (ms: Mac[]) => { const gave = new Map<string, string>(), off = new Set<Mac>(), told: string[] = []; return { off, told, of: (m: Mac) => new Claims({ store: m.store, shared: m.shared, me: m.name, links: new Map(), circle: { any: true, get: (id: string) => ms.find(x => x.name === id) ?? null, all: () => ms.filter(x => x !== m).map(x => ({ self: x.shared.me.id, had: x.shared.had })) }, get ready() { return !off.has(m); }, ask: async ({ key }: { key: string }) => { if (off.has(m)) return null; if (!gave.has(key)) gave.set(key, m.name); return { t: "claimed", who: gave.get(key) }; }, afar: (s: number | null) => s !== null && !!m.store.get("select 1 from afar where session_id=?", s), told: (id: string) => told.push(id), news() {}, host: { takes: () => true, again: () => {} } } as unknown as Macs) }; };
const given = async (m: Mac, c: Claims, session: number): Promise<string[]> => { const [cs] = await c.may(m.store.waitingFor(session).filter(x => x.handed_at === null) as Told[], []); await m.tx(s => s.handed(cs)); return cs.map(x => m.store.messages(x.id)[0]!.text); };
const give = async (m: Mac, c: Claims, text: string, to: number) => { const free = await c.take(row(m, text)); await m.tx(s => s.giveTo(row(m, text), to, !free)); };
test("given to another agent while the relay can't be asked, a comment doesn't go to both by itself", async () => {
  const { a, b, one } = await pair(), here = await b.agent("here"), net = claims([a, b]), far = (m: Mac, id: number) => m.store.get<{ id: number }>("select id from session where task=?", (m === b ? a : b).store.get<{ task: string }>("select task from session where id=?", id)!.task)!.id; await meet(a, b);
  await say(b, "Rounder", far(b, one.id)); await meet(a, b); const ca = net.of(a), cb = net.of(b); expect(await given(a, ca, one.id)).toEqual(["Rounder"]); net.off.add(b); await give(b, cb, "Rounder", here.id); expect(await given(b, cb, here.id)).toEqual([]); expect([...cb.unsure.values()]).toEqual([here.id]);
  // Also after a restart, and once it can ask, but hasn't heard from the other Mac.
  expect(await given(b, net.of(b), here.id)).toEqual([]); net.off.clear(); const again = net.of(b), got = await given(b, again, here.id); got.push(...(await given(b, again, here.id))); await meet(a, b);
  // The person did give it away. So it goes there after all, once, and the first agent is told to leave it.
  if (!got.length) got.push(...(await given(b, again, here.id))); expect(got).toEqual(["Rounder"]); await meet(a, b); expect(a.store.passedFrom(one.id).map(x => x.why)).toEqual(["given"]); expect(await given(a, ca, one.id)).toEqual([]);
});
test("given away offline before anybody had it, it goes to the new one alone", async () => {
  const { a, b, one } = await pair(), here = await b.agent("here"), net = claims([a, b]); await meet(a, b); await say(b, "Rounder", b.store.get<{ id: number }>("select id from session where task=?", one.task)!.id); await meet(a, b); const ca = net.of(a), cb = net.of(b); net.off.add(b); await give(b, cb, "Rounder", here.id); expect(await given(b, cb, here.id)).toEqual([]); net.off.clear(); expect(await given(b, cb, here.id)).toEqual(["Rounder"]); expect(await given(a, ca, one.id)).toEqual([]); await meet(a, b); expect(await given(a, ca, one.id)).toEqual([]); expect(a.store.passedFrom(one.id)).toEqual([]);
});
test("a page that is handed over on one Mac reaches the agent on the other", async () => {
  const { a, b, d, one } = await pair(), net = claims([a, b]), heard: string[] = []; a.store.onEvents(es => { for (const e of es) heard.push(`${e.type} ${e.board ?? ""}`); }); await b.tx(s => s.handOver(b.at("loaf/order-page").design, { boards: ["basket"], to: s.get<{ id: number }>("select id from session where task=?", one.task)!.id })); await meet(a, b); expect(heard).toContain(`page ${a.store.boards(d.id)[0]!.id}`);
  const ca = net.of(a); expect(() => ca.cap()).not.toThrow(); const [, ps] = await ca.may([], a.store.toBuild(one.id) as Page[]); expect(ps).toHaveLength(1); ca.stop(); const cb = net.of(b); expect(() => cb.cap()).not.toThrow(); cb.stop();
});
test("images of a project that stays on its Mac aren't left for another one", async () => {
  const { a, b, d } = await pair(), dir = mkdtempSync(join(tmpdir(), "tackboard-images-")); try {
    const p = new Pictures(a.store, dir), name = (c: string) => `${c.repeat(40)}.png`, leave = () => p.toLeave("b", a.shared.me.id, b.shared.had[a.shared.me.id] ?? 0, h => a.store.blob(h), p => a.shared.isCut(p)); for (const c of ["a", "b"]) await Bun.write(join(dir, name(c)), "x");
    await a.write(await a.design("Open", "Other"), "Shop", `<img src="/images/${name("b")}">`); await a.tx(() => a.shared.apart(d.project_id, true)); await a.write(d, "Secret", `<img src="/images/${name("a")}">`); expect(leave()).toEqual([name("b")]); await a.tx(() => a.shared.apart(d.project_id, false)); expect(leave().sort()).toEqual([name("a"), name("b")]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test("a third Mac that heard the restored one first, and one that heard it before, still come to the same", async () => {
  const { a, b } = await pair(); await a.edit("loaf/order-page/basket", [{ el: el(a, "Rye"), text: "Before" }]); await meet(a, b); const c = mac("Mini"); await c.repo(); await c.begin(); await meet(a, b, c); const copy = mkdtempSync(join(tmpdir(), "tackboard-mac-")); a.store.db.query("vacuum into ?").run(join(copy, "boards.db")); await a.edit("loaf/order-page/basket", [{ el: el(a, "Before"), text: "Lost with the copy" }]); await meet(a, b);
  // The third one was asleep, and hears first what was done on the copy.
  const r = mac("Studio", copy); await r.tx(() => r.shared.awake()); await r.edit("loaf/order-page/basket", [{ el: el(r, "Order"), text: "Buy" }]); await r.edit("loaf/order-page/basket", [{ el: el(r, "Sourdough"), text: "Sour" }]); await meet(r, c); alike(r, c); await loosely(b, c); await loosely(b, c, r); alike(b, c, r);
  const [d] = looks(c)[0]!.designs, all = d!.boards[0]!.html + d!.choices.map(x => x.html).join(); for (const x of ["Buy", "Sour", "Lost with the copy"]) expect(all).toContain(x);
});
test("whoever read a board that both drew anew can't write over what the other one drew", async () => {
  const { a, b, d, e } = await pair(), x = await a.agent("x"), y = await b.agent("y"); await a.write(d, "Pay", "<main><h1>Card</h1><p>Now</p></main>", x.id); await Bun.sleep(3); await b.write(e, "Pay", "<main><h1>Cash</h1><p>Later</p></main>", y.id); const read = new Map([[a, el(a, "Card", "loaf/order-page/pay")], [b, el(b, "Cash", "loaf/order-page/pay")]]); await meet(a, b); alike(a, b);
  for (const [m, by] of [[a, x], [b, y]] as const) { const was = m.html("loaf/order-page/pay"), r = await m.tx(s => { const { design, board } = s.resolve("loaf/order-page/pay", by.id); return s.edit(design, board!, { base: 1, edits: [{ el: read.get(m)!, text: `By ${m.name}` }] }, by.id); }).catch((e: Error) => { expect(e.message).toContain("has no element"); return { applied: 0 }; }); expect(r.applied, m.name).toBe(0); expect(m.html("loaf/order-page/pay")).toBe(was); }
});
test("an agent hears at once that what it builds on its Mac was taken back on the other", async () => {
  const { a, b, one } = await pair(), heard: string[] = [], e = () => b.at("loaf/order-page").design; await b.tx(s => s.handOver(e(), { boards: ["basket"], to: s.get<{ id: number }>("select id from session where task=?", one.task)!.id })); await meet(a, b); await a.tx(s => s.gotPages(s.toBuild(one.id), true)); await meet(a, b); a.store.onEvents(es => { for (const x of es) heard.push(x.type); }); await b.tx(s => s.callOff(e())); await meet(a, b); expect(heard).toContain("page"); expect(a.store.offFrom(one.id)).toHaveLength(1);
});
test("an agent whose session gets its lasting ID later takes along where it was, and the next one doesn't inherit it", async () => {
  const { a, b, d } = await pair(), known = await a.tx(s => s.session("claude", "lasting", "/work", "Known")), first = await a.tx(s => s.session("claude", null, "/work", "First")); const two = a.at("loaf/order-page/basket").board!.id;
  await a.tx(s => { s.visit(d.id, first.id); for (const by of [known.id, first.id]) s.run("insert into knew values(?,'loaf/order-page/pay','board',?)", by, two); s.bindSession(first.id, "lasting"); }); expect(a.store.all("select session_id s from visit where design_id=?", d.id)).toEqual([{ s: known.id }]);
  const next = await a.tx(s => s.session("claude", null, "/work", "Next")); expect(next.id).toBeGreaterThan(first.id); expect(a.store.all("select session_id s, id from knew")).toEqual([{ s: known.id, id: two }]); expect(a.store.get("select 1 from visit where session_id=?", next.id)).toBeNull();
  await meet(a, b); alike(a, b); expect(b.store.all("select * from visit").length).toBe(1);
});
test("visits that an earlier version left behind go away, on both Macs", async () => {
  const { a, b, d } = await pair(), gone = await a.agent("gone"); await a.tx(s => s.visit(d.id, gone.id)); await meet(a, b); await a.tx(s => s.run("delete from session where id=?", gone.id)); await meet(a, b);
  a.store.close(); macs.splice(macs.indexOf(a), 1); const again = mac("Studio", a.dir); expect(again.store.get("select 1 from visit where session_id=?", gone.id)).toBeNull(); await again.tx(() => again.shared.learn()); await meet(again, b); expect(b.store.all("select * from visit")).toEqual([]); alike(again, b);
});
