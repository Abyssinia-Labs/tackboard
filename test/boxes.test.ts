/** The relay with more than one Mac in a group: who may do what, who gets something first, and what waits for whom. */
import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { Meter, standsFor } from "../relay/meter";
import { fromText, join, random, sha256, toText } from "../src/wire/bytes";
import { CLOSED, ID, KIND, LIMITS, SORT, credentials, frame } from "../src/wire/relay";
import { Plain, Relay, until } from "./relay";

let r: Relay, group = ""; beforeEach(() => { r = new Relay(); group = toText(random(16)); }); afterEach(() => r.stop());
const device = async () => { const id = toText(random(16)), key = toText(random(32)); return { id, key, hash: toText(await sha256(fromText(key)!)) }; }; type Device = Awaited<ReturnType<typeof device>>;
const enter = (d: Device, create = false) => Plain.in(r.at, group, credentials(d.id, d.key, create));
let q = 0; const ask = async (p: Plain, m: object): Promise<any> => { const n = ++q; p.say({ ...m, q: n }); let a: any; await until(() => (a = p.said.find(x => x.q === n))); return a; };
const add = async (p: Plain, d: Device, more = {}) => (await ask(p, { t: "add", id: d.id, hash: d.hash, ...more })).ok;
const rows = (what: string) => r.of(group).db.query(`select * from ${what}`).all() as any[];
const box = (to: string, b: Uint8Array, sort: number = SORT.change, id = random(ID)) => frame(KIND.box, fromText(to)!, join(id, Uint8Array.of(sort), b));
/** What came out of the box: its place, which sort it is, and what it is. */
const out = (b: Uint8Array) => ({ from: toText(b.subarray(2, 18)), n: new DataView(b.buffer, b.byteOffset).getFloat64(18), id: toText(b.subarray(26, 42)), sort: b[42], body: b.subarray(43) });
const leave = async (p: Plain, to: string, bs: Uint8Array[], sort: number = SORT.change) => { const a = await ask(p, { t: "room", to, sort, bytes: bs.reduce((n, b) => n + b.length, 0), n: bs.length }); if (a.why) return a; const had = p.heard("kept").length; for (const b of bs) p.ws.send(box(to, b, sort)); await until(() => p.heard("kept").length === had + bs.length); return a; };
/** Two Macs, both here. */
const pair = async () => { const one = await device(), two = await device(), a = await enter(one, true); expect(await add(a, two, { lead: true })).toBe(true); const b = await enter(two); return { one, two, a, b }; };

test("the relay says what it can do, what time it is, and which Macs there are", async () => {
  const { one, two, a, b } = await pair(), p = await device(); expect(a.said[0]).toMatchObject({ v: 1, can: ["macs"], leads: [one.id] }); expect(a.said[0].now).toBeWithin(Date.now() - 5000, Date.now() + 1);
  expect(b.said[0].leads.sort()).toEqual([one.id, two.id].sort()); expect(b.said[0].lines).toEqual([{ line: a.line, device: one.id }]);
  await add(a, p); const x = await enter(p); expect(x.said[0].leads).toBeUndefined(); expect(x.said[0].lines).toHaveLength(2); // A phone reaches both.
  for (const m of [{ t: "add", id: p.id, hash: p.hash }, { t: "claim", key: p.hash, val: "" }, { t: "more" }]) { const y = await enter(p); y.say({ ...m, q: 1 }); await until(() => y.closed !== null); expect(y.closed).toBe(CLOSED.bad); }
});
test("a Mac that only knows version 0.4.0 can't throw out what the other one added", async () => {
  const { one, two, a, b } = await pair(), p1 = await device(), p2 = await device(), p3 = await device(); await add(a, p1); await add(b, p2); const line = await enter(p2);
  a.say({ t: "members", all: [{ id: p3.id, hash: p3.hash }] }); await until(() => rows("member").some(m => m.id === p3.id)); expect(rows("member").map(m => m.id).sort()).toEqual([one, two, p2, p3].map(d => d.id).sort()); expect(line.closed).toBeNull();
  a.say({ t: "members", all: [{ id: p3.id, hash: p3.hash }, { id: p2.id, hash: p1.hash }] }); await ask(a, { t: "remove", id: p1.id }); expect(rows("member").find(m => m.id === p2.id).hash).toBe(p2.hash); expect(line.closed).toBeNull(); // It can't change the other's either.
  a.say({ t: "end" }); await until(() => a.closed !== null); expect(b.closed).toBeNull(); expect(rows("member").map(m => m.id).sort()).toEqual([two, p2, p3].map(d => d.id).sort()); expect((await enter(one)).closed).toBe(CLOSED.out);
  b.say({ t: "end" }); await until(() => b.closed !== null && line.closed !== null); expect((await enter(two)).closed).toBe(CLOSED.ended);
});
test("whoever was removed stays out, and an old key doesn't come back", async () => {
  const { one, two, a, b } = await pair(), p = await device(), next = await device(); await add(a, p); const line = await enter(p);
  expect(await add(b, { ...p, hash: next.hash })).toBe(false); expect(await add(b, { ...p, hash: next.hash }, { gen: 1 })).toBe(true); expect(await add(a, p)).toBe(false); expect(line.closed).toBeNull();
  a.say({ t: "members", all: [{ id: p.id, hash: p.hash }] }); expect((await enter(p)).closed).toBe(CLOSED.out); expect((await enter({ ...p, key: next.key })).closed).toBeNull();
  await leave(b, one.id, [random(100)]); await leave(a, two.id, [random(100)]); expect((await ask(a, { t: "remove", id: two.id })).ok).toBe(true); await until(() => b.closed !== null); expect(b.closed).toBe(CLOSED.out); expect(rows("box")).toEqual([]);
  expect(await add(a, two, { lead: true })).toBe(false); expect((await enter(two)).closed).toBe(CLOSED.out); expect((await ask(a, { t: "remove", id: p.id })).ok).toBe(true); expect(await add(a, p)).toBe(false); a.say({ t: "members", all: [{ id: p.id, hash: p.hash }] }); await ask(a, { t: "claim", key: p.hash, val: "" }); expect(rows("member")).toHaveLength(1);
  for (let i = 1; i < LIMITS.leads; i++) expect(await add(a, await device(), { lead: true })).toBe(true); expect(await add(a, await device(), { lead: true })).toBe(false);
});
test("of two that claim the same thing at the same moment, both hear the same answer", async () => {
  const { one, two, a, b } = await pair(); const wins = new Set<string>();
  for (let i = 0; i < 20; i++) { const key = toText(random(32)), first = i % 2 ? [a, b] : [b, a], [x, y] = await Promise.all(first.map((p, j) => ask(p, { t: "claim", key, val: `v${j}` }))); expect(x.who).toBe(y.who); expect(x.val).toBe(y.val); wins.add(x.who); }
  expect(wins).toEqual(new Set([one.id, two.id])); const key = toText(random(32)); await ask(a, { t: "claim", key, val: "mine" }); await a.end(); expect(await ask(b, { t: "claim", key, val: "no" })).toMatchObject({ who: one.id, val: "mine" });
  await r.later((LIMITS.claimDays - 1) * 864e5); expect(rows("claim")).toHaveLength(21); await ask(b, { t: "claim", key, val: "" }); await r.later(2 * 864e5); expect(rows("claim")).toEqual([]);
});
test("a box is sent a page at a time, in order, and what is in it goes once it was had", async () => {
  const { one, two, a, b } = await pair(); await b.end(); const all = Array.from({ length: 40 }, (_, i) => { const x = random(128 * 1024); x[0] = i; return x; }); expect((await leave(a, two.id, all)).why).toBeNull();
  const back = await enter(two); await Bun.sleep(30); expect(back.got).toEqual([]); // Nothing before it asks: 0.4.0 wouldn't know what it is.
  const seen: number[] = []; for (let more = true; more; ) { const n = back.heard("page").length, had = back.got.length; back.say({ t: "more" }); await until(() => back.heard("page").length > n); more = back.heard("page").at(-1).more; const page = back.got.slice(had).map(out); expect(page.reduce((n, p) => n + p.body.length, 0)).toBeLessThanOrEqual(LIMITS.page); expect(page.every(p => p.from === one.id)).toBe(true); seen.push(...page.map(p => p.body[0]!)); }
  expect(seen).toEqual(all.map((_, i) => i)); expect(rows("box")).toHaveLength(40);
  await leave(a, two.id, [Uint8Array.of(99)]); await until(() => back.got.length === 41); back.say({ t: "had", ns: back.got.slice(0, 30).map(x => out(x).n) }); await until(() => rows("box").length === 11); await back.end(); // What comes while it is here comes at once.
  const again = await enter(two); again.say({ t: "more" }); await until(() => again.got.length === 11); expect(out(again.got[0]!).body[0]).toBe(30);
  // An emptied box doesn't use a place again, so an old "had" throws nothing new away.
  const old = again.got.map(x => out(x).n); a.say({ t: "clear", to: two.id, sort: SORT.change }); await leave(a, two.id, [Uint8Array.of(7)]); again.say({ t: "had", ns: old }); await ask(again, { t: "claim", key: toText(random(32)), val: "" }); expect(rows("box")).toHaveLength(1);
  await r.later((LIMITS.mailDays + 1) * 864e5); expect(rows("box")).toEqual([]);
});
test("a box is full at some point, and pictures get no more than their part of it", async () => {
  const { two, a } = await pair(), piece = new Uint8Array(LIMITS.box), many = (bytes: number) => Array.from({ length: Math.floor(bytes / piece.length) }, () => piece), fill = async (n: number, sort: number) => { for (let bs = many(n); bs.length; bs = bs.slice(20)) { const a1 = await leave(a, two.id, bs.slice(0, 20), sort); if (a1.why) return a1; } return null; };
  expect(await fill(LIMITS.boxPictures, SORT.picture)).toBeNull(); expect(await leave(a, two.id, [piece], SORT.picture)).toMatchObject({ why: "box" }); expect(await fill(LIMITS.boxBytes - LIMITS.boxPictures, SORT.change)).toBeNull(); expect(await leave(a, two.id, many(2 * piece.length))).toMatchObject({ why: "box" });
  a.say({ t: "clear", to: two.id, sort: SORT.picture }); expect((await leave(a, two.id, many(2 * piece.length))).why).toBeNull(); expect(rows("box").every(b => b.sort === SORT.change)).toBe(true);
  a.ws.send(box(two.id, Uint8Array.of(1))); await until(() => a.heard("full").length === 1); // Whoever didn't ask for room gets none.
  a.ws.send(box(toText(random(16)), Uint8Array.of(1))); await until(() => a.heard("full").length === 2); a.ws.send(box(two.id, new Uint8Array(LIMITS.box + 1))); await until(() => a.closed !== null); expect(a.closed).toBe(CLOSED.bad);
}, 20_000);
test("one address can only leave so much in a day, and all of them together only so much", async () => {
  const { two, a } = await pair(); await r.meters.day.spend(LIMITS.dayBytes - 1000, 1); expect((await leave(a, two.id, [random(900)])).why).toBeNull(); expect((await leave(a, two.id, [random(200)])).why).toBe("day"); expect((await leave(a, two.id, [random(100)])).why).toBeNull();
  r.meters.all.holds("others", LIMITS.allBytes); expect((await leave(a, two.id, [random(1)])).why).toBe("all"); r.meters.all.holds("others", 0); expect(r.held.get(group)).toBe(1000); a.say({ t: "clear", to: two.id, sort: SORT.change }); await until(() => r.held.get(group) === 0);
  let now = 0; const db = new Database(":memory:"), m = new Meter({ sql: <T>(s: string, ...x: any[]) => db.query(s).all(...x) as T[], now: () => now, wake: async () => {}, wipe: async () => {} }), first = m.salt(); now = 864e5 - 1; expect(m.salt()).toEqual(first); now++; expect(m.salt().salt).not.toBe(first.salt); expect(JSON.stringify(db.query("select * from salt").all())).not.toContain(first.salt);
  expect(await standsFor("a", "192.0.2.1")).not.toBe(await standsFor("b", "192.0.2.1"));
});
test("a Mac that was here for months and is asleep right now doesn't lose its group", async () => {
  const { a, b, two } = await pair(); await b.end(); for (let i = 0; i < 5; i++) { await r.later(40 * 864e5); await ask(a, { t: "claim", key: toText(random(32)), val: "" }); }
  await r.later(10 * 864e5); expect(a.closed).toBeNull(); expect((await enter(two)).closed).toBeNull();
});
test("a group from the relay of 0.4.0 goes on, with its Mac, its phones and what waited", async () => {
  const mac = await device(), phone = await device(), { db } = r.of(group); db.exec("create table member(id text primary key, hash text not null, lead integer not null, until integer, last integer not null) without rowid; create table mail(n integer primary key, id text not null, who text not null, dest text not null, at integer not null, body blob not null, unique(who, id))");
  db.query("insert into member values(?,?,1,null,?)").run(mac.id, mac.hash, Date.now()); db.query("insert into member values(?,?,0,null,?)").run(phone.id, phone.hash, Date.now()); db.query("insert into mail(id,who,dest,at,body) values(?,?,?,?,?)").run(toText(random(16)), phone.id, mac.id, Date.now(), random(30));
  const a = await enter(mac); await until(() => a.got.length === 1); expect((await enter(phone)).closed).toBeNull(); expect(rows("member").find(m => m.id === phone.id).by).toBe(mac.id);
  a.say({ t: "members", all: [] }); await until(() => rows("member").length === 1); expect(await add(a, await device(), { lead: true })).toBe(true);
});
