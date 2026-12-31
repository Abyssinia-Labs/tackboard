/**
 * What this Mac has in common with others, and how their changes become its own.
 *
 * Every shared thing is kept a second time as parts (see things.ts), and each part has a stamp: which Mac changed it, that Mac's
 * running number, a clock, and how far that Mac had heard of the others by then. "Give me everything of A after 812" is all that
 * catching up takes, and it is the same question after a day apart, after a crash, and the first time.
 *
 * Triggers in the database note which rows changed, so nothing that writes has to think of this, and an older version of Tackboard
 * that writes to the same file doesn't either. The stamps are made in the same commit as the change.
 *
 * Whatever has to be decided when both Macs changed something is decided here by both, from the same facts, with the same result.
 */
import type { Edit } from "../html";
import { index } from "../html";
import { type Store, slugOf } from "../store";
import { type Beside, type Side, join, later, whole } from "./join";
import { KINDS, type Kind, Missing, type Parts, type Refs, type Row, THINGS, WATCHED, fromPhone, isTemporary } from "./things";

export type Stamp = { mac: string; n: number; clock: number; /** How far it had heard of the others. */ seen: Record<string, number> };
export type Part = Stamp & { gid: string; kind: string; part: string; /** As JSON. */ val: string; design: string | null; project: string | null };
/** Everything of one Mac from one number to another. Nothing in between is left out, other than what was changed again since. */
export type Batch = { mac: string; from: number; to: number; parts: Part[]; /** In which runs of that Mac these numbers were given. */ eras?: Era[] };
/** One run of a Mac's service, and the last number that was given before it. A Mac that is set back to a copy gives the same numbers again, but never in the same run. */
export type Era = [id: string, after: number];
type Node = { gid: string; up: string[]; hash: string | null; at: number; clock: number; by: string | null; v: number };

const SCHEMA = `
create table if not exists shared(key text primary key, value text not null) without rowid;
create table if not exists had(mac text primary key, n integer not null) without rowid;
create table if not exists part(gid text not null, part text not null, kind text not null, val text not null, mac text not null, n integer not null, clock integer not null, seen text not null, design text, project text, primary key(gid, part)) without rowid;
create index if not exists part_n on part(mac, n);
create index if not exists part_design on part(design);
create table if not exists gid(kind text not null, id text not null, gid text not null, primary key(kind, id)) without rowid;
create index if not exists gid_of on gid(gid);
create table if not exists same(gid text primary key, other text not null) without rowid;
create table if not exists dirty(kind text not null, id text not null, primary key(kind, id)) without rowid;
create table if not exists waits(gid text primary key, kind text not null, why text not null) without rowid;
create table if not exists era(mac text not null, id text not null, n integer not null, primary key(mac, id)) without rowid;
create table if not exists gid_was(kind text not null, id text not null, gid text not null, mark text not null, primary key(kind, id)) without rowid;
`;
/** So many runs are remembered of each Mac. */
const ERAS = 300;
/** The run in which a number was given. */
const eraOf = (all: Era[], n: number): Era | undefined => all.findLast(([, after]) => after < n);
/** What this version understands: the things themselves, and that two of them are one. */
const known = (kind: string) => kind in THINGS || kind === "same";
const TABLES = ["shared", "had", "part", "gid", "same", "dirty", "waits", "era"];
/** A comment goes to an agent by its state. So that comes after the words it is about, or an agent could be given one without them. */
type Half = "words" | "state";
const turn = (kind: Kind | "seen", half?: Half) => (kind === "seen" ? KINDS.length : half === "state" ? KINDS.indexOf("msg") + 0.5 : KINDS.indexOf(kind));
const halves = <T extends { kind: Kind | "seen" }>(x: T): (T & { half?: Half })[] => (x.kind === "comment" ? [{ ...x, half: "words" }, { ...x, half: "state" }] : [x]);
const hash = (...xs: unknown[]) => new Bun.CryptoHasher("sha256").update(xs.join("\0")).digest("base64url").slice(0, 22);
/** Things that are known by what they belong to: there is only one for each of these together. */
const OF: Partial<Record<Kind, string[]>> = { version: ["design", "n"], page: ["board_id"], passed: ["comment", "session"], called: ["board", "session"], moved: ["design", "slug"], alias: ["design", "n"], out: ["design", "n", "board"], visit: ["design", "session"] };
/** Whoever wrote the first knew the second. */
const after = (a: Stamp, b: Stamp) => (a.mac === b.mac ? a.n > b.n : b.n <= (a.seen[b.mac] ?? 0));
const byAge = (a: { at: number; gid: string }, b: { at: number; gid: string }) => a.at - b.at || (a.gid < b.gid ? -1 : 1);

/** As another Mac said them. */
export const erasOf = (x: unknown): Era[] => (Array.isArray(x) ? x.slice(-ERAS).filter((e): e is Era => Array.isArray(e) && typeof e[0] === "string" && e[0].length < 40 && Number.isInteger(e[1])) : []);

export class Shared implements Refs {
  me = { id: "", name: "" }; private n = 0; private clock = 0; private seen: Record<string, number> = {}; private stopped = true;
  /** Added to this Mac's clock, when the relay says that it is off. */ off = 0;
  private soften = false; private own: [string, string][] = []; private lost: { design: string; closed: any }[] = []; private again: string[] = []; private changed = new Set<number>(); private mixed = new Set<number>();
  /** Something here was stamped, and is there for the others. */ onNew: () => void = () => {}; onUndone: () => void = () => {};
  constructor(readonly store: Store, name: string) { store.db.exec(SCHEMA); this.me.name = name; if (this.read("me")) this.resume(); }

  read<T = string>(key: string): T | null { const r = this.store.get<{ value: string }>("select value from shared where key=?", key); return r && JSON.parse(r.value) as T; }
  write(key: string, value: unknown) { if (value === null) this.store.run("delete from shared where key=?", key); else this.store.run("insert into shared values(?1,?2) on conflict do update set value=?2", key, JSON.stringify(value)); }
  get on() { return !this.stopped; }

  /* ---- beginning and ending ---- */

  /** From now on changes are noted. What is here already gets its stamps too, the design that was used last first. Runs inside a change. */
  begin(me: string, tail: string) { this.write("kinds", KINDS); this.odd = null;
    const { store } = this; this.write("me", me); this.write("tail", tail); this.write("n", 0); this.resume(); this.awake();
    const last = new Map(store.all<{ d: number; at: number }>("select b.design_id d, max(r.at) at from rev r join board b on b.id=r.board_id group by b.design_id").map(x => [x.d, x.at])), when = (d: number | null) => (d === null ? Infinity : last.get(d) ?? 0);
    const all: { kind: Kind; key: string; design: number | null; at: number; half?: Half }[] = [];
    // About agents of another Mac, and what was decided there, that one knows better.
    const theirs = (kind: Kind, r: Row) => (kind === "session" && store.get("select 1 from afar where session_id=?", r.id)) || (kind === "decision" && store.get("select 1 from decided_on where decision_id=?", r.id));
    for (const kind of KINDS) for (const r of store.all<Row>(`select * from ${THINGS[kind].table}`)) all.push(...halves({ kind, key: this.key(kind, r), design: kind === "design" ? null : THINGS[kind].design(r, this), at: theirs(kind, r) ? -1 : r.updated ?? r.at ?? 0 }));
    all.sort((a, b) => when(b.design) - when(a.design) || (a.design ?? 0) - (b.design ?? 0) || turn(a.kind, a.half) - turn(b.kind, b.half)); for (const x of all) this.one(x.kind, x.key, x.at, x.half);
    for (const s of store.all<{ board_id: number }>("select board_id from seen")) this.one("seen", String(s.board_id), 0);
    // Two designs with the same address are one if they were the same when their Macs met, also in the versions that were closed.
    const look = (d: number, n?: number) => store.boards(d, n).map(b => `${b.slug} ${b.hash}`).sort(); for (const d of store.all<{ id: number }>("select id from design")) this.stamp(this.g("design", d.id)!, "design", "like", JSON.stringify(hash(...look(d.id), ...store.versions(d.id).filter(v => v.closed_at !== null).map(v => JSON.stringify([v.n, v.name, look(d.id, v.n)])))), 0);
    store.run("delete from dirty"); this.write("n", this.n); this.cut = null;
  }
  private resume() {
    this.look(); this.stopped = false; this.watch(); this.store.last = () => this.flush(); this.store.back = (...x) => this.isBack(...x); this.store.undone = () => { this.cut = null; this.own = []; this.lost = []; this.again = []; this.changed.clear(); this.mixed.clear(); this.onUndone(); if (this.read("me")) this.look(); else { this.stopped = true; this.store.last = this.store.back = null; this.store.tail = ""; } };
  }
  private look() {
    const { store } = this; this.me.id = this.read("me")!; this.n = this.read<number>("n") ?? 0; this.announced = Math.min(this.announced, this.n); store.tail = this.read("tail") ?? ""; this.clock = store.get<{ c: number | null }>("select max(clock) c from part")!.c ?? 0;
    this.seen = Object.fromEntries(store.all<{ mac: string; n: number }>("select mac, n from had").map(h => [h.mac, h.n]));
  }
  /** A statement with its own rule for conflicts puts it in place of the one in a trigger, so these look first whether it is noted already. */
  private watch() {
    const note = (kind: string, id: string) => `insert into dirty select ${kind}, cast(${id} as text) where not exists (select 1 from dirty where kind=${kind} and id=cast(${id} as text));`;
    for (const { table, kind, on, kindOf } of WATCHED) for (const [when, rows] of [["insert", ["new"]], ["update", ["old", "new"]], ["delete", ["old"]]] as const)
      this.store.db.exec(`create trigger if not exists shared_${table}_${kind}_${when} after ${when} on ${table} begin ${rows.map(r => note(kindOf ? kindOf(r) : `'${kind}'`, on(r))).join(" ")} end`);
  }
  /** Not shared any more. Everything stays as it is here. What it was called is kept, so it is the same thing if these Macs are connected again. Runs inside a change. */
  end() {
    if (this.read("me")) { this.store.run("delete from gid_was"); for (const g of this.store.all<{ kind: Kind; id: string; gid: string }>("select kind, id, gid from gid")) if (g.kind in THINGS && !(g.kind in OF)) { const r = this.row(g.kind, g.id); if (r) this.store.run("insert into gid_was values(?,?,?,?)", g.kind, g.id, g.gid, this.markOf(g.kind, r)); } }
    for (const { table, kind } of WATCHED) for (const when of ["insert", "update", "delete"]) this.store.db.exec(`drop trigger if exists shared_${table}_${kind}_${when}`);
    for (const t of TABLES) this.store.run(`delete from ${t}`); this.stopped = true; this.store.last = this.store.back = null; this.store.tail = ""; this.n = this.clock = this.announced = 0; this.seen = {}; this.cut = null; this.store.run("update only_on set seen='{}'");
  }

  /**
   * This Mac came back from a copy, and others know more of it than it does. So it goes on as another one, and gets from them what it
   * had been. What it changed after `had`, the last that it knows they have, is said again under the new name. Runs inside a change.
   */
  renew(me: string, had: number) {
    this.stamps(); const { store } = this, old = this.me.id, again = store.all<Part & { seen: string }>("select * from part where mac=? and n>? order by n", old, had);
    this.me.id = me; this.n = this.announced = 0; this.seen = { ...this.seen, [old]: had }; this.write("me", me); store.run("insert into had values(?1,?2) on conflict do update set n=?2", old, had); store.run("delete from era where mac=? and n>=?", old, had); this.awake(); for (const p of again) this.keep({ ...p, mac: me, n: ++this.n, seen: this.seen });
    // Its agents work on the Mac that has this name now.
    for (const s of store.all<{ id: number }>("select id from session where id not in (select session_id from afar)")) { const gid = this.known("session", s.id), made = gid && this.val(gid, "made"); if (made) this.stamp(gid, "session", "made", JSON.stringify({ ...made, mac: me })); } this.write("n", this.n);
  }

  /* ---- runs ---- */

  /** This Mac's service has started. Runs inside a change. */
  awake() { const me = this.me.id; this.store.run("delete from era where mac=? and n=?", me, this.n); /* Nothing was changed in that run. */ this.store.run("insert into era values(?,?,?)", me, hash(crypto.randomUUID()).slice(0, 10), this.n); this.store.run("delete from era where mac=?1 and n<(select n from era where mac=?1 order by n desc limit 1 offset ?2)", me, ERAS - 1); }
  /** The runs of a Mac that are known here. */
  eras(mac: string): Era[] { return this.store.all<{ id: string; n: number }>("select id, n from era where mac=? order by n, id", mac).map(e => [e.id, e.n]); }
  /**
   * Another Mac has this one's changes up to `had`, given in the runs `theirs`. Null: they are the ones this Mac made. Otherwise this
   * Mac was set back to a copy and went on from there, and this is the last number that both have the same of.
   */
  fork(had: number, theirs: Era[], mac = this.me.id): number | null {
    const mine = this.eras(mac), a = eraOf(mine, had), b = eraOf(theirs, had); if (!b || (a && a[0] === b[0]) || (!a && mine.length >= ERAS)) return null;
    const i = theirs.findLastIndex(([id]) => mine.some(m => m[0] === id)), j = i < 0 ? -1 : mine.findIndex(m => m[0] === theirs[i]![0]); return Math.max(0, Math.min(had, this.had[mac] ?? 0, mine[j + 1]?.[1] ?? Infinity, theirs[i + 1]?.[1] ?? Infinity));
  }

  /**
   * A Mac was set back to a copy, and gave the numbers after `fork` twice. What this Mac has of the first time it says itself from now
   * on, so nobody loses it, and it can take in the second. Runs inside a change.
   */
  private split(mac: string, fork: number) {
    this.stamps(); const { store } = this; for (const p of store.all<Part & { seen: string }>("select * from part where mac=? and n>? order by n", mac, fork)) this.keep({ ...p, mac: this.me.id, n: ++this.n, seen: JSON.parse(p.seen) }); this.write("n", this.n);
    this.seen = { ...this.seen, [mac]: fork }; store.run("update had set n=? where mac=?", fork, mac); store.run("delete from era where mac=? and n>=?", mac, fork); this.wasSplit = true;
  }
  /** Another Mac may think that this one has more than it has now. Whoever talks to it clears this. */ wasSplit = false;

  /* ---- global IDs ---- */

  private key = (kind: Kind, r: Row) => THINGS[kind].key.map(k => r[k]).join("/");
  private row(kind: Kind, key: string): Row | null { const { table, key: ks } = THINGS[kind], v = key.split("/"); return this.store.get<Row>(`select * from ${table} where ${ks.map(k => `${k}=?`).join(" and ")}`, ...v.map(x => (/^-?\d+$/.test(x) ? Number(x) : x))); }
  /** The number something has here, or null. */
  numberOf(kind: Kind, gid: string): number | null { const id = this.store.get<{ id: string }>("select id from gid where kind=? and gid=?", kind, this.is(gid))?.id; return id === undefined ? null : Number(id); }
  /** What something goes by since it was put together with another. */
  is(gid: string): string { for (let s; (s = this.store.get<{ other: string }>("select other from same where gid=?", gid)); ) gid = s.other; return gid; }
  private known(kind: string, id: unknown): string | null { return this.store.get<{ gid: string }>("select gid from gid where kind=? and id=?", kind, String(id))?.gid ?? null; }
  private know(kind: string, id: string, gid: string) { this.store.run("insert into gid values(?1,?2,?3) on conflict do update set gid=?3", kind, id, gid); }
  g(kind: Kind, id: unknown): string | null { if (id === null || id === undefined) return null; const had = this.known(kind, id); if (had) return had; const r = this.row(kind, String(id)); return r && this.name(kind, String(id), r); }
  /** The first copy of something that was here before the Macs met is known by what it is. So a Mac that was set up as a copy of another has the same things. */
  private name(kind: Kind, key: string, r: Row): string {
    const phone = kind === "comment" ? fromPhone(this.store, r as { id: number; at: number }) : kind === "msg" ? this.firstWords(r) : null; if (phone) { const gid = hash(kind, "phone", phone.once); this.know(kind, key, gid); return gid; }
    // These Macs were connected before, and it had a name then.
    const was = kind in OF || this.read("begun") ? null : this.store.get<{ gid: string; mark: string }>("select gid, mark from gid_was where kind=? and id=?", kind, key); if (was && was.mark === this.markOf(kind, r) && !this.store.get("select 1 from gid where gid=?", was.gid)) { this.know(kind, key, was.gid); return was.gid; }
    const gid = kind in OF ? this.nameOf(kind, THINGS[kind].read(r, this))! : hash(kind, ...([key, kind === "board" ? this.firstOf(r.id) : THINGS[kind].mark(r), ...(this.n && this.read("begun") ? [this.me.id, this.n] : [])])); this.know(kind, key, gid); return gid;
  }
  private firstWords(r: Row) { const c = this.store.get<{ id: number; at: number; first: number }>("select id, at, (select min(id) from msg where comment_id=c.id) first from comment c where id=?", r.comment_id); return c && c.first === r.id ? fromPhone(this.store, c) : null; }
  private nameOf(kind: Kind, p: Parts): string | null { const v = p.made ?? p.is; return OF[kind] && v ? hash(kind, ...OF[kind].map(k => (typeof v[k] === "string" && k !== "slug" ? this.is(v[k]) : v[k]))) : null; }
  private markOf = (kind: Kind, r: Row): string => (kind === "board" ? this.firstOf(r.id) : THINGS[kind].mark(r));
  /** A comment that was deleted is there again. It is the one it was, with the same words, also if it was brought back on another Mac as well. */
  private isBack(decision: number, comment: number, msgs: number[]) {
    const d = this.known("decision", decision), gid = d && this.val(d, "data")?.is?.comment?.id; if (!gid || this.val(gid, "gone") !== true) return; this.store.run("delete from gid where kind='comment' and gid=? and id<>?", gid, String(comment));
    this.know("comment", String(comment), gid); msgs.forEach((m, i) => { const was = hash("back", gid, i); this.store.run("delete from gid where kind='msg' and gid=?", was); this.know("msg", String(m), was); });
  }
  private firstOf(board: number) { const r = this.store.get<Row>("select at, hash from rev where board_id=? order by rev limit 1", board); return `${r?.at} ${r?.hash}`; }
  l(kind: Kind, gid: unknown): number { const is = this.is(String(gid)), r = this.store.get<{ id: string }>("select id from gid where gid=? and kind=?", is, kind); if (!r) throw new Missing(is); return Number(r.id); }
  soft(kind: Kind, gid: unknown): number | null { if (!gid) return null; try { return this.l(kind, gid); } catch { if (this.val(this.is(String(gid)), "gone") !== true) this.soften = true; /* What was thrown away isn't waited for. */ return null; } }
  rev(gid: unknown): number | null { if (!gid) return null; const r = this.store.get<{ id: string }>("select id from gid where gid=? and kind='rev'", String(gid)); if (!r) { this.soften = true; return null; } return Number(r.id.split("/")[1]); }
  afar(session: number): string | null { return this.store.get<{ mac: string }>("select mac from afar where session_id=?", session)?.mac ?? null; }

  /* ---- what changed here ---- */

  /** Projects whose changes don't go to other Macs, each with what this Mac had seen of the others when that began. */
  private cut: Map<string, Record<string, number>> | null = null; private before: Record<string, number> | null = null;
  private cuts() { return (this.cut ??= new Map(this.store.all<{ project_id: number; seen: string }>("select * from only_on").flatMap(o => { const g = this.known("project", o.project_id); return g ? [[g, JSON.parse(o.seen)] as const] : []; }))); }
  /** The Macs that say their own changes again themselves. */ others: () => string[] = () => [];
  /** "Only on this Mac", and back. What changed on either Mac meanwhile goes to the other one then, and is put together. Runs inside a change. */
  apart(project: number, on: boolean) {
    const { store } = this; if (on) { store.run("insert or ignore into only_on values(?,?)", project, JSON.stringify(this.before ?? this.had)); this.cut = null; return; }
    const gid = this.g("project", project)!; store.run("delete from only_on where project_id=?", project); this.stamps(); this.cut = null; const there = new Set(this.others());
    for (const p of store.all<Part & { seen: string }>("select * from part where project=? and part<>'only' order by n", gid)) if (!there.has(p.mac)) this.keep({ ...p, mac: this.me.id, n: ++this.n, seen: JSON.parse(p.seen) }); this.write("n", this.n); queueMicrotask(() => this.onNew());
  }
  isCut(project: string | null | undefined): boolean { return !!project && this.cuts().has(project); }
  /** An agent that only ever worked on such a project. Others don't hear what it is called or where it works. */
  private hidden(gid: string): boolean { if (!this.cuts().size) return false; const id = this.store.get<{ id: string }>("select id from gid where gid=? and kind='session'", gid)?.id, on = id ? this.store.all<{ p: number }>("select distinct d.project_id p from visit v join design d on d.id=v.design_id where v.session_id=?", Number(id)) : []; return on.length > 0 && on.every(x => this.isCut(this.known("project", x.p))); }

  now() { return Date.now() + this.off; }
  private tick() { return (this.clock = Math.max(this.now(), this.clock + 1)); }
  private stamp(gid: string, kind: string, part: string, val: string, clock = this.tick()) {
    const { design, project } = this.place(gid, kind); this.keep({ gid, kind, part, val, mac: this.me.id, n: ++this.n, clock, seen: (project && this.cuts().get(project)) || this.seen, design, project });
  }
  private keep(p: Part) { if (p.kind === "msg" && p.part === "made") this.spoken(p.gid, p.clock, p.mac); this.store.run("insert into part values(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10) on conflict do update set val=?4, mac=?5, n=?6, clock=?7, seen=?8, design=?9, project=?10", p.gid, p.part, p.kind, p.val, p.mac, p.n, p.clock, JSON.stringify(p.seen), p.design, p.project); }
  /** When something was said, by a clock that is never behind what its Mac had heard. */
  private spoken(gid: string, clock: number, mac: string) { const id = this.store.get<{ id: string }>("select id from gid where gid=? and kind='msg'", gid)?.id; if (id) this.store.run("insert into said values(?1,?2,?3) on conflict do update set clock=?2, mac=?3", Number(id), clock, mac); }
  /** The design and the project it belongs to. */
  private place(gid: string, kind: string): { design: string | null; project: string | null } {
    const at = this.store.get<{ id: string }>("select id from gid where gid=?", gid)?.id, had = () => this.store.get<{ design: string | null; project: string | null }>("select design, project from part where gid=? limit 1", gid) ?? { design: null, project: null };
    if (at === undefined || !(kind in THINGS)) return had(); if (kind === "session") return { design: null, project: null }; if (kind === "project") return { design: null, project: gid };
    const r = this.row(kind as Kind, at), d = r && THINGS[kind as Kind].design(r, this); if (!d) return had();
    return { design: this.g("design", d), project: this.g("project", this.store.get<{ p: number }>("select project_id p from design where id=?", d)?.p) };
  }
  val(gid: string, part: string): any { const p = this.store.get<{ val: string }>("select val from part where gid=? and part=?", gid, part); return p && JSON.parse(p.val); }
  private parts(gid: string): Parts { return Object.fromEntries(this.store.all<Part>("select part, val from part where gid=?", gid).map(p => [p.part, JSON.parse(p.val)])); }

  /** Stamps what this commit changed. If that can't be done now, the change itself is saved all the same, and this is tried again with the next one. */
  private flush() {
    if (this.stopped) return; if (!this.store.get("select 1 from dirty limit 1")) return this.announce(); const { n, clock } = this; this.store.db.exec("savepoint stamps");
    try { this.stamps(); this.store.db.exec("release stamps"); } catch (e) { this.store.db.exec("rollback to stamps; release stamps"); this.n = n; this.clock = clock; console.error("What changed couldn't be noted for your other Mac.", e); return; }
    this.announce();
  }
  /** Also what got its number while something from another Mac was taken in, in the same commit. */
  private announce() { if (this.n > this.announced) queueMicrotask(() => this.onNew()); this.announced = this.n; }
  private announced = 0;
  private stamps() {
    if (!this.read("begun")) this.write("begun", true); const all = this.store.all<{ kind: Kind | "seen"; id: string }>("select kind, id from dirty"), { n } = this; this.store.run("delete from dirty");
    for (const d of all.flatMap(halves).sort((a, b) => turn(a.kind, a.half) - turn(b.kind, b.half) || (a.id.length - b.id.length) || (a.id < b.id ? -1 : 1))) this.one(d.kind, d.id, undefined, d.half); if (this.n > n) this.write("n", this.n);
  }
  private one(kind: Kind | "seen", key: string, clock?: number, half?: Half) {
    if (kind === "seen") { const s = this.store.get<{ rev: number }>("select rev from seen where board_id=?", Number(key)), gid = s && s.rev > 0 ? this.g("rev", `${key}/${s.rev}`) : null; if (gid && this.val(gid, "seen") !== true) this.stamp(gid, "rev", "seen", "true", clock); return; }
    const r = this.row(kind, key), had = this.known(kind, key); if (!r) { if (had && this.val(had, "gone") !== true) this.stamp(had, kind, "gone", "true"); if (kind === "session") this.store.run("delete from gid where kind='session' and id=?", key); return; }
    let gid = had ?? this.name(kind, key, r), now = THINGS[kind].read(r, this), old = this.old(gid);
    // The number went to something new after the first was thrown away. Rows of other kinds stay.
    if ((kind === "comment" || kind === "msg") && old.made && now.made && JSON.parse(old.made).at !== now.made.at) { if (old.gone !== "true") this.stamp(gid, kind, "gone", "true"); this.store.run("delete from gid where kind=? and id=?", kind, key); gid = this.name(kind, key, r); now = THINGS[kind].read(r, this); old = {}; }
    if (old.gone === "true") this.stamp(gid, kind, "gone", "false", clock);
    for (const [part, v] of Object.entries(now)) {
      if (half && (part === "state") !== (half === "state")) continue; if (part === "made" && old.made) continue; if ((part === "slug" && isTemporary(v)) || (kind === "comment" && part === "n" && v <= 0)) continue;
      if (kind === "rev" && part === "made") { const c = clock ?? this.tick(); this.stamp(gid, kind, part, JSON.stringify({ ...v, clock: c }), c); continue; }
      const val = JSON.stringify(v ?? null); if (val !== (old[part] ?? "null") || (old[part] === undefined && THINGS[kind].needs.includes(part))) this.stamp(gid, kind, part, val, clock);
    }
  }
  private old(gid: string): Record<string, string> { return Object.fromEntries(this.store.all<Part>("select part, val from part where gid=?", gid).map(p => [p.part, p.val])); }

  /* ---- for the others ---- */

  /** How far this Mac has everything of each. */
  get had(): Record<string, number> { return { ...this.seen, ...(this.me.id ? { [this.me.id]: this.n } : {}) }; }
  /** What one Mac changed after a number, as much as fits. Null when there is nothing. */
  since(mac: string, from: number, most = 512 * 1024, cap = Infinity, more: (p: Part) => number = () => 0): Batch | null {
    const top = Math.min(this.had[mac] ?? 0, cap); if (top <= from) return null; const parts: Part[] = [], cut = this.cuts(); let size = 0, to = top;
    // In pages, because a read that is broken off halfway stays open.
    for (let at = from, page: (Part & { seen: string })[]; to === top && (page = this.store.all("select * from part where mac=? and n>? and n<=? order by n limit 200", mac, at, top)).length; at = page.at(-1)!.n)
      for (const p of page) { if (cut.size && ((p.project && p.part !== "only" && cut.has(p.project)) || (p.kind === "session" && p.part === "is" && this.hidden(p.gid) && (p.val = JSON.stringify({ task: null, folder: null })) === ""))) continue; if (size > most) { to = parts.at(-1)!.n; break; } size += p.val.length + 120 + more(p); parts.push({ ...p, seen: JSON.parse(p.seen) }); }
    const eras = this.eras(mac).filter(([, n]) => n < to), at = eras.findLastIndex(([, n]) => n < from); return { mac, from, to, parts, ...(eras.length && { /* A few more, so there is one that both know. */ eras: eras.slice(Math.max(0, at - 5)) }) };
  }

  /* ---- what others changed ---- */

  /**
   * Takes in what another Mac sent, and puts it in place. Runs inside a change, so all of it is saved or nothing. False: something
   * before it is missing, and nothing was taken. The same again does nothing.
   */
  take(b: Batch): boolean {
    if (b.mac === this.me.id) return false; const eras = erasOf(b.eras), fork = this.fork(Math.min(this.seen[b.mac] ?? 0, b.to), eras, b.mac); if (fork !== null) this.split(b.mac, fork);
    if (b.from > (this.seen[b.mac] ?? 0)) return false; if (b.to <= (this.seen[b.mac] ?? 0)) return true;
    for (const [id, n] of eras) this.store.run("insert or ignore into era values(?,?,?)", b.mac, id, n);
    this.stamps(); const touched = new Map<string, string>(); for (const p of b.parts) { if (this.accept(p)) touched.set(p.gid, p.kind); if (!known(p.kind)) this.odd = true; }
    this.before = this.seen; this.seen = { ...this.seen, [b.mac]: b.to }; this.store.run("insert into had values(?1,?2) on conflict do update set n=?2", b.mac, b.to); try { this.settle(touched); } finally { this.before = null; } return true;
  }
  /** Something that others waited for is here now, such as what is on a board. Runs inside a change. */
  retry() { this.stamps(); this.settle(new Map()); }
  /** Another Mac has things that this version doesn't know. They are kept, and passed on. */
  get newer(): boolean { return (this.odd ??= this.store.all<{ kind: string }>("select distinct kind from part").some(p => !known(p.kind))); }
  private odd: boolean | null = null;
  /** What an older version kept without knowing it shows now. Runs inside a change. */
  learn() {
    this.aliases();
    const knew = this.read<string[]>("kinds"); if (knew?.join() === KINDS.join()) return; if (knew) { const all = this.store.all<{ gid: string; kind: string }>("select distinct gid, kind from part").filter(p => p.kind in THINGS && !knew.includes(p.kind)); if (all.length) this.settle(new Map(all.map(p => [p.gid, p.kind]))); } this.write("kinds", KINDS); }
  /** An address of a project that became one with another still leads there, and with it to the design that had that address there. */
  private aliases() {
    const { store } = this; for (const { gid } of store.all<{ gid: string }>("select gid from same")) {
      const slug = this.val(gid, "slug"), id = typeof slug === "string" ? this.numberOf("project", gid) : null; if (id === null) continue; if (store.get<{ s: string }>("select slug s from project where id=?", id)!.s !== slug) store.run("insert or ignore into once_called values('project',0,?,?)", slug, id);
      for (const p of store.all<{ part: string; val: string }>("select part, val from part where gid=? and part like 'in %'", hash("same", gid))) { const d = this.numberOf("design", JSON.parse(p.val)); if (d !== null) store.run("insert or ignore into once_called values('design in',0,?,?)", `${slug}/${p.part.slice(3)}`, d); }
    }
  }
  /** The boards' contents that something waits for. */
  get wanted(): string[] { return this.store.all<{ why: string }>("select distinct why from waits where why like 'blob %'").map(w => w.why.slice(5)); }

  /** Whether it is newer than what is here. When neither knew of the other, both Macs choose the same one. */
  private accept(p: Part): boolean {
    this.clock = Math.max(this.clock, p.clock); if (p.design) p.design = this.is(p.design); if (p.project) p.project = this.is(p.project); const r = this.store.get<Part & { seen: string }>("select * from part where gid=? and part=?", p.gid, p.part); if (!r) { this.keep(p); return true; }
    const here: Part = { ...r, seen: JSON.parse(r.seen) }; if (after(p, here)) { this.keep(p); return p.val !== here.val; } if (after(here, p)) return false;
    const wins = p.val !== here.val ? this.wins(p, here) : null, better = wins ?? later({ clock: p.clock, id: p.mac }, { clock: here.clock, id: here.mac }); if (better) this.keep(p); return better && p.val !== here.val;
  }
  /** Both changed it while neither knew. Null: the later one wins. */
  private wins(p: Part, here: Part): boolean | null {
    const a = JSON.parse(p.val), b = JSON.parse(here.val), mine = later({ clock: here.clock, id: here.mac }, { clock: p.clock, id: p.mac });
    if (p.kind === "comment" && p.part === "state") { const rank = (s: any) => (!s.phone || s.undo_to !== null || s.withdrawn !== null ? 2 : s.state === "waiting" && !s.asked_at ? 0 : s.phone === "first" && s.state === "sent" && s.handed_at === null ? 1 : 2);
      // A phone gave the same comment to both. What one of them did with it already counts.
      if (rank(a) !== rank(b)) return rank(a) > rank(b); const has = (s: any) => ["sent", "working", "asked", "done"].includes(s.state) && (s.state !== "sent" || s.handed_at !== null); if (a.to_session === b.to_session && [a, b].every(s => (has(s) || s.state === "sent") && s.undo_to === null) && has(a) !== has(b)) return has(a);
      const person = (s: any) => ["note", "waiting", "kept"].includes(s.state) || (s.state === "sent" && s.handed_at === null); return person(a) === person(b) ? null : person(a); }
    if (p.kind === "variant" && p.part === "state" && a !== "open" && b !== "open") { this.again.push(p.gid); return a === "taken"; }
    if (p.kind === "variant" && p.part === "state") return a !== "open";
    // The one that was closed first keeps the number. The Mac whose version has to move puts it after the others.
    if (p.kind === "version" && p.part === "closed" && a && b) { const loser = mine ? { mac: here.mac, closed: b } : { mac: p.mac, closed: a }; if (loser.mac === this.me.id) this.lost.push({ design: this.val(p.gid, "made").design, closed: loser.closed }); return mine; }
    if (p.part === "seen") return a === true; return null;
  }

  private settle(touched: Map<string, string>) {
    for (let turn = 0; turn < 20; turn++) {
      this.project(touched); this.store.run("delete from dirty"); for (const [kind, id] of this.own) this.store.run("insert or ignore into dirty values(?,?)", kind, id); this.own = [];
      touched = this.repair(); this.stamps(); if (!touched.size) break;
    }
    this.aliases();
    this.write("n", this.n);
  }
  /** Makes rows of parts. What points at something that isn't here yet waits for it. */
  private project(touched: Map<string, string>) {
    const { store } = this, events = new Map<number, Set<string>>(), waiting = new Map(store.all<{ gid: string; kind: string }>("select gid, kind from waits").map(w => [w.gid, w.kind]));
    const todo = new Map([...waiting, ...touched]); store.run("delete from waits"); const wait = (gid: string, kind: string, why: string) => store.run("insert or replace into waits values(?,?,?)", gid, kind, why);
    for (let more = true; more && todo.size; ) {
      more = false; const next = new Map<string, string>();
      for (const [gid, kind] of todo) if (kind === "same") { todo.delete(gid); const s = this.val(gid, "is"); if (s) for (const [g, k] of this.fold(s.kind, s.of, s.to)) { if (!todo.has(g)) more = true; next.set(g, k); } }
      for (const kind of KINDS) {
        const gids = [...todo].filter(([g, k]) => k === kind && !this.over(kind, g)).map(([g]) => g); if (!gids.length) continue;
        if (kind === "rev") { const by = Map.groupBy(gids, g => this.val(g, "made")?.board as string | undefined); for (const [board, revs] of by) { let id: number; try { if (!board) throw new Missing("made"); id = this.l("board", board); } catch (e) { for (const g of revs) next.set(g, kind); continue; } if (this.land(id, revs, (g, why) => { next.set(g, kind); if (why) wait(g, kind, why); })) { more = true; this.note(events, this.store.get<{ d: number }>("select design_id d from board where id=?", id)?.d, `board ${id}`); } } continue; }
        for (const gid of gids) {
          const p = this.parts(gid), name = this.nameOf(kind, p); if (name && name !== gid && this.val(name, OF[kind]!.includes("n") && kind === "version" ? "made" : "is") !== null) continue; // Of the one that this one was put together with.
          const is = this.is(gid), id = store.get<{ id: string }>("select id from gid where gid=? and kind=?", is, kind)?.id ?? null; if (is !== gid) continue;
          if (p.gone === true) { if (id !== null) { this.note(events, this.designOf(kind, id), ""); this.drop(kind, id); more = true; } continue; }
          if (kind === "project" && p.only && !p.made) continue; // It stays on another Mac, and nothing else is known of it.
          if (THINGS[kind].needs.some(n => p[n] === undefined)) { next.set(gid, kind); continue; }
          this.soften = false;
          try {
            const before = id === null ? null : this.address(kind, id), at = THINGS[kind].put(p, id, this, gid), now = before && this.address(kind, at); if (before && now && before.scope === now.scope && before.slug !== now.slug) store.remember(before.kind, Number(at), before.scope, before.slug); this.know(kind, at, gid); if (kind === "msg") { const s = store.get<{ clock: number; mac: string }>("select clock, mac from part where gid=? and part='made'", gid)!; this.spoken(gid, s.clock, s.mac); } if (p.gone === false && id === null) for (const c of store.all<{ gid: string; kind: string }>("select distinct gid, kind from part where design=(select design from part where gid=?1 limit 1) and gid<>?1", gid)) if (!store.get("select 1 from gid where gid=?", c.gid)) next.set(c.gid, c.kind); // It is back, with everything on it.
            if (!waiting.has(gid) || id === null) more = true; if (this.soften) next.set(gid, kind); this.note(events, this.designOf(kind, at), kind === "comment" ? `comment ${at}` : kind === "page" ? `page ${at}` : kind === "called" ? `page ${at.split("/")[0]}` : kind === "passed" ? `comment ${at.split("/")[0]}` : "");
          } catch (e) { if (!(e instanceof Missing)) throw e; next.set(gid, kind); wait(gid, kind, e.gid); }
        }
      }
      todo.clear(); for (const [g, k] of next) { todo.set(g, k); if (!store.get("select 1 from waits where gid=?", g)) wait(g, k, ""); } for (const w of store.all<{ gid: string }>("select gid from waits")) if (!todo.has(w.gid)) store.run("delete from waits where gid=?", w.gid);
      // What only waits for the same things again won't get any further now.
      for (const g of next.keys()) waiting.set(g, next.get(g)!);
    }
    // Of two that were drawn apart, nobody has read what is on it now, whatever revision they name.
    for (const b of this.mixed) { const h = store.head(b); if (h.hash === null) continue; for (const x of h.doc.nodes) if (x.id) store.run("insert into mark values(?1,?2,?3,?3) on conflict do update set own=?3, kids=?3", b, x.id, h.rev); store.forget(b); } this.mixed.clear();
    for (const [design, what] of events) { this.changed.add(design); const project = store.get<{ p: number }>("select project_id p from design where id=?", design)?.p; if (!project) continue; store.emit({ type: "design", project, design }); for (const w of what) { const [type, id] = w.split(" "); if (type === "comment") { const c = store.get<{ b: number }>("select board_id b from comment where id=?", Number(id)); if (c) store.emit({ type: "comment", project, design, board: c.b || undefined, id: Number(id) }); } else if (type === "page") store.emit({ type: "page", project, design, board: Number(id) }); else if (type === "board") { const rev = store.get<{ r: number }>("select max(rev) r from rev where board_id=?", Number(id))?.r; if (rev) store.emit({ type: "board", project, design, board: Number(id), rev }); } } }
  }
  /** What agents here know it by. Nothing for one that has no lasting address yet. */
  private address(kind: Kind, id: string): { kind: "design" | "board" | "comment"; scope: number; slug: string } | null {
    if (kind === "comment") { const c = this.store.get<{ d: number; n: number }>("select design_id d, n from comment where id=?", Number(id)); return c && c.n > 0 ? { kind, scope: c.d, slug: String(c.n) } : null; } if (kind !== "design" && kind !== "board") return null;
    const r = this.store.get<{ s: number; slug: string }>(`select ${kind === "design" ? "project_id" : "design_id"} s, slug from ${kind} where id=?`, Number(id)); return r && !r.slug.startsWith("~") ? { kind, scope: r.s, slug: r.slug } : null;
  }
  /** It was thrown away together with what it was on. A revision that is gone itself goes here too. */
  private over(kind: Kind, gid: string): boolean {
    const gone = (g: unknown) => typeof g === "string" && this.val(this.is(g), "gone") === true; if (kind === "rev" && this.val(gid, "gone") === true) { const id = this.store.get<{ id: string }>("select id from gid where gid=? and kind='rev'", gid)?.id; if (id) this.drop("rev", id); return true; }
    if (gone(gid)) return false; const p = this.parts(gid), v = p.made ?? p.is ?? {}; return gone(v.board) || gone(v.board_id) || gone(v.design) || gone(v.comment) || gone(p.on?.design_id) || gone(p.in);
  }
  private note(events: Map<number, Set<string>>, design: number | null | undefined, what: string) { if (!design) return; if (!events.has(design)) events.set(design, new Set()); if (what) events.get(design)!.add(what); }
  private designOf(kind: Kind, id: string): number | null { const r = this.row(kind, id); return r && THINGS[kind].design(r, this); }
  private drop(kind: Kind, id: string) {
    const { table, key } = THINGS[kind], v = id.split("/"); if (kind === "comment") for (const m of this.store.all<{ id: number }>("select id from msg where comment_id=?", Number(id))) this.drop("msg", String(m.id));
    if (kind === "project") this.store.run("delete from also_in where project_id=?", Number(id)); if (kind === "design" || kind === "board" || kind === "comment") this.store.unknow(kind, Number(id));
    if (kind === "board") for (const t of ["mark", "seen", "page"]) this.store.run(`delete from ${t} where board_id=?`, Number(id));
    this.store.run(`delete from ${table} where ${key.map(k => `${k}=?`).join(" and ")}`, ...v.map(x => (/^-?\d+$/.test(x) ? Number(x) : x))); this.store.run("delete from gid where kind=? and id=?", kind, id);
  }

  /* ---- boards ---- */

  private node(gid: string): Node { const p = this.parts(gid); return { gid, up: p.made.up.filter((u: string | null) => u), hash: p.made.hash, at: p.made.at, clock: p.made.clock ?? p.made.at, by: p.by ?? null, v: p.v ?? 1 }; }
  /**
   * Adds revisions to a board. If it went on in two places since they last had the same, both are put together, and that is one more
   * revision, with the same ID on every Mac. All of it or nothing: a board is never shown with only a part of what is on it.
   */
  private land(board: number, revs: string[], wait: (gid: string, why: string | null) => void): boolean {
    const { store } = this, rows = store.all<{ rev: number }>("select rev from rev where board_id=? order by rev", board), all = new Map<string, Node>(), number = new Map<string, number>();
    for (const r of rows) { const gid = this.g("rev", `${board}/${r.rev}`)!, p = this.parts(gid); number.set(gid, r.rev); if (p.made) all.set(gid, this.node(gid)); else all.set(gid, { gid, up: [], hash: store.hashAt(board, r.rev), at: 0, clock: 0, by: null, v: 1 }); }
    const known = revs.filter(g => number.has(g)), fresh: Node[] = []; let rest = revs.filter(g => !number.has(g)).map(g => this.node(g)).sort((a, b) => a.clock - b.clock || (a.gid < b.gid ? -1 : 1));
    for (const g of known) this.facts(board, g, number.get(g)!); // Its version, or that it was seen.
    for (let more = true; more; ) { more = false; const left: Node[] = []; for (const n of rest) if (n.up.every(u => all.has(u))) { all.set(n.gid, n); fresh.push(n); more = true; } else left.push(n); rest = left; }
    for (const n of rest) wait(n.gid, null); if (!fresh.length) { if (known.length) this.sawBoth(board, all, number); return known.length > 0; }
    const was = store.head(board), { n, clock } = this, owned = this.own.length; store.db.exec("savepoint land");
    try {
      let at = rows.at(-1)?.rev ?? 0; const add = (x: Node) => { number.set(x.gid, ++at); this.know("rev", `${board}/${at}`, x.gid); store.run("insert into rev values(?,?,?,?,?,null,?)", board, at, x.v, this.soft("session", x.by), x.hash, x.at); };
      for (const x of fresh) add(x); let heads = this.heads(all);
      while (heads.length > 1) { const m = this.merge(board, all, heads[0]!, heads[1]!, number, add); all.set(m.gid, m); heads = this.heads(all); }
      const head = heads[0]!; if (head.hash) this.has(head.hash); store.follow(board, at, head.hash, was); store.db.exec("release land");
    } catch (e) {
      store.db.exec("rollback to land; release land"); this.n = n; this.clock = clock; this.own.length = owned; store.follow(board, was.rev, was.hash, was); if (!(e instanceof Missing)) throw e; for (const x of fresh) wait(x.gid, e.gid); return false;
    }
    this.sawBoth(board, all, number); return true;
  }
  private has(hash: string) { if (!this.store.get("select 1 from blob where hash=?", hash)) throw new Missing(`blob ${hash}`); }
  private heads(all: Map<string, Node>): Node[] { const below = new Set([...all.values()].flatMap(n => n.up)); return [...all.values()].filter(n => !below.has(n.gid)).sort((a, b) => (a.gid < b.gid ? -1 : 1)); }
  private facts(board: number, gid: string, rev: number) { const n = this.node(gid); this.store.run("update rev set version=?, session_id=? where board_id=? and rev=?", n.v, this.soft("session", n.by), board, rev); }
  /** A revision that was seen anywhere was seen, and so is one that was put together from two that were. */
  private sawBoth(board: number, all: Map<string, Node>, number: Map<string, number>) {
    const saw = (g: string): boolean => this.val(g, "seen") === true || ((all.get(g)?.up.length ?? 0) > 1 && all.get(g)!.up.every(saw)), top = Math.max(0, ...[...number].filter(([g]) => saw(g)).map(([, r]) => r)); if (top > (this.store.get<{ rev: number }>("select rev from seen where board_id=?", board)?.rev ?? 0)) this.store.markSeen(board, top);
  }
  /** What both had last, before they went apart. */
  private common(all: Map<string, Node>, a: Node, b: Node): Node | null {
    const above = (n: Node) => { const out = new Set<string>(), go = [n.gid]; for (let g = go.pop(); g; g = go.pop()) if (!out.has(g)) { out.add(g); go.push(...(all.get(g)?.up ?? [])); } return out; };
    const x = above(a), y = above(b), both = [...x].filter(g => y.has(g)).map(g => all.get(g)!), older = new Set(both.flatMap(n => n.up.flatMap(u => (all.get(u) ? [...above(all.get(u)!)] : [])))); return both.filter(n => !older.has(n.gid)).sort((p, q) => (later({ clock: p.clock, id: p.gid }, { clock: q.clock, id: q.gid }) ? -1 : 1))[0] ?? null;
  }
  private merge(board: number, all: Map<string, Node>, a: Node, b: Node, number: Map<string, number>, add: (n: Node) => void): Node {
    const { store } = this, up = [a.gid, b.gid].sort(), gid = hash("join", ...up), top = later({ clock: a.clock, id: a.gid }, { clock: b.clock, id: b.gid }) ? a : b, base = this.common(all, a, b), html = (n: Node) => { this.has(n.hash!); return store.blob(n.hash!); }, side = (n: Node): Side => ({ html: html(n), clock: n.clock, id: n.gid });
    // One of them removed it, and the other went on with it: then it is still wanted.
    let put: string | null = null, beside: Beside[] = []; if (a.hash && b.hash) ({ html: put, beside } = base?.hash ? join(html(base), side(a), side(b)) : whole(side(a), side(b))); else if (a.hash || b.hash) put = html(a.hash ? a : b);
    const by = !a.hash ? b.by : !b.hash ? a.by : top.by, m: Node = { gid, up, hash: put === null ? null : store.putBlob(put), at: Math.max(a.at, b.at), clock: Math.max(a.clock, b.clock), by, v: Math.max(a.v, b.v) }; add(m);
    const boardGid = this.g("board", board)!; this.stamp(gid, "rev", "made", JSON.stringify({ board: boardGid, up, hash: m.hash, at: m.at, clock: m.clock })); this.stamp(gid, "rev", "v", JSON.stringify(m.v)); this.stamp(gid, "rev", "by", JSON.stringify(m.by));
    for (const x of beside) {
      const other = store.putBlob(x.html), v = hash("beside", gid, x.el ?? ""); if (this.store.get("select 1 from part where gid=?", v) || store.get("select 1 from variant where board_id=? and state='open' and hash=? and el is ?", board, other, x.el)) continue;
      const id = store.run("insert into variant(op,board_id,el,base,head,session_id,hash,edits,state,at) values(null,?,?,?,?,?,?,?,'open',?)", board, x.el, base ? number.get(base.gid)! : 0, number.get(gid)!, this.soft("session", all.get(x.of)?.by), other, x.edits && JSON.stringify(x.edits), m.at); this.know("variant", String(id), v); this.own.push(["variant", String(id)]);
    }
    return m;
  }

  /* ---- two that want the same address, or are the same ---- */

  /** Everything of one goes to the other. Returns what has to be put in place again. */
  private fold(kind: Kind, of: string, to: string): Map<string, string> {
    const out = new Map<string, string>(), { store } = this; if (!of || !to) return out; const L = this.is(of), W = this.is(to); if (L === W) return out; store.run("insert or replace into same values(?,?)", L, W);
    const l = store.get<{ id: string }>("select id from gid where gid=? and kind=?", L, kind)?.id, w = store.get<{ id: string }>("select id from gid where gid=? and kind=?", W, kind)?.id; if (l === undefined) return out;
    if (w === undefined) { store.run("update gid set gid=? where gid=?", W, L); if (kind === "project") this.stays(Number(l), Number(l), W); out.set(W, kind); return out; } // The other one isn't here yet, and takes this one's place.
    if (kind === "design" || kind === "project") store.run(`update part set ${kind}=?1 where ${kind}=?2`, W, L);
    const again = (q: string, ...a: any[]) => { for (const p of store.all<{ gid: string; kind: string }>(`select distinct gid, kind from part where ${q}`, ...a)) if (p.kind in THINGS && this.is(p.gid) === p.gid) out.set(p.gid, p.kind); };
    if (kind === "project") {
      const from = store.get<Row>("select key, slug from project where id=?", Number(l))!, into = store.get<Row>("select key from project where id=?", Number(w))!, repo = store.get<Row>("select * from repo where project_id=?", Number(l)); again("kind='design' and part='in' and val=?", JSON.stringify(of)); again("kind='design' and part='in' and val=?", JSON.stringify(L));
      store.run("delete from repo where project_id=?", Number(l)); store.run("update project set key=?, slug=? where id=?", `gone:${l}`, `~gone-${l}`, Number(l)); if (!String(from.key).startsWith("mac:") && String(into.key).startsWith("mac:")) store.run("update project set key=? where id=?", from.key, Number(w));
      // An agent in either folder still finds it, and so does a link to either of them.
      else if (!String(from.key).startsWith("mac:")) store.run("insert or replace into also_in values(?,?)", from.key, Number(w)); store.run("update also_in set project_id=? where project_id=?", Number(w), Number(l));
      store.run("update or replace once_called set id=? where kind='project' and id=?", Number(w), Number(l)); if (!String(from.slug).startsWith("~")) store.run("insert or ignore into once_called values('project',0,?,?)", from.slug, Number(w));
      if (repo && !store.get("select 1 from repo where project_id=?", Number(w))) store.run("insert into repo values(?,?,?)", Number(w), repo.origin, repo.first); store.run("update design set project_id=?, slug='~' || id || '-' || slug where project_id=?", Number(w), Number(l)); this.stays(Number(l), Number(w), W); store.run("delete from tidy where kind='project' and id=?", Number(l)); store.run("delete from project where id=?", Number(l));
    } else {
      const d = kind === "board" ? store.get<{ d: number }>("select design_id d from board where id=?", Number(l))!.d : Number(l); again("design=?", kind === "design" ? W : this.g("design", d)); if (kind === "board") again("design=?", this.g("design", store.get<{ d: number }>("select design_id d from board where id=?", Number(w))!.d));
      if (kind === "board" && store.head(Number(l)).hash !== store.head(Number(w)).hash) this.mixed.add(Number(w));
      for (const b of kind === "board" ? [Number(l)] : store.all<{ id: number }>("select id from board where design_id=?", d).map(b => b.id)) if (kind === "board") {
        store.run("delete from gid where kind='rev' and id like ?", `${b}/%`); store.run("delete from rev where board_id=?", b); for (const t of ["mark", "seen", "page", "called_off", "left_out"]) store.run(`delete from ${t} where board_id=?`, b); store.run("delete from tidy where kind='board' and id=?", b); store.run("delete from board where id=?", b); store.unknow("board", b);
      } else store.run("update board set design_id=?, slug='~' || id || '-' || slug where id=?", Number(w), b);
      if (kind === "design") {
        // Agents here go on with what they knew, wherever it is now.
        for (const c of store.all<{ id: number; n: number }>("select id, n from comment where design_id=? and n>0", d)) store.remember("comment", c.id, Number(w), String(c.n)); store.run("update or replace once_called set id=? where kind in ('design','design in') and id=?", Number(w), d); store.run("update or replace knew set id=? where kind='design' and id=?", Number(w), d); store.run("update or replace knew set scope=? where kind='board' and scope=?", Number(w), d); store.run("update comment set design_id=?, n=-id-1000000 where design_id=?", Number(w), d); for (const t of ["version", "visit", "moved", "moved_comment", "left_out"]) store.run(`delete from ${t} where design_id=?`, d); store.run("delete from tidy where kind='design' and id=?", d); store.run("delete from design where id=?", d); }
    }
    store.run("delete from gid where kind=? and id=?", kind, l); out.set(W, kind); return out;
  }
  /** If one of the two was only for its own Mac, what became of them is, too. */
  private stays(of: number, to: number, gid: string) {
    const on = this.store.get<{ seen: string }>("select seen from only_on where project_id=?", of); this.cut = null; if (!on) return;
    if (of !== to) { this.store.run("insert or ignore into only_on values(?,?)", to, on.seen); this.store.run("delete from only_on where project_id=?", of); } if (this.val(gid, "only") !== true) this.stamp(gid, "project", "only", "true");
  }
  /** Says to all Macs that these two are one. */
  private same(kind: Kind, of: string, to: string, out: Map<string, string>) { if (!of || !to || of === to) throw new Error(`These can't be one: ${kind} ${of} and ${to}.`); const gid = hash("same", of); this.stamp(gid, "same", "is", JSON.stringify({ kind, of, to })); if (kind === "project") for (const d of this.store.all<{ id: number }>("select id from design where project_id=?", this.numberOf("project", of) ?? 0)) { const g = this.g("design", d.id)!, slug = this.val(g, "slug"); if (typeof slug === "string") this.stamp(gid, "same", `in ${slug}`, JSON.stringify(g)); } const noted = this.store.all<{ kind: string; id: string }>("select kind, id from dirty"); for (const [g, k] of this.fold(kind, of, to)) out.set(g, k); this.store.run("delete from dirty"); for (const x of noted) this.store.run("insert into dirty values(?,?)", x.kind, x.id); }
  private repair(): Map<string, string> {
    const { store } = this, out = new Map<string, string>(), about = (kind: Kind, id: number) => { const gid = this.g(kind, id)!, made = this.val(gid, "made") ?? {}; return { id, gid, at: Number(made.at) || 0, mac: String(made.mac ?? "") }; };
    // The same repository is the same project.
    for (const [origin, ps] of Map.groupBy(store.all<{ project_id: number; origin: string }>("select project_id, origin from repo where origin is not null"), r => r.origin)) if (ps.length > 1 && origin) { const [first, ...rest] = ps.map(p => about("project", p.project_id)).sort(byAge); for (const p of rest) this.same("project", p.gid, first!.gid, out); return out; }
    for (const kind of ["project", "design", "board"] as const) for (const r of store.all<Row>(`select * from ${kind} where slug like '~%' order by id`)) {
      const x = about(kind, r.id), want = this.val(x.gid, "slug") as string, scope = kind === "project" ? 0 : kind === "design" ? r.project_id : r.design_id, within = kind === "project" ? "?=0" : kind === "design" ? "project_id=?" : "design_id=?", taken = (s: string) => store.get<Row>(`select * from ${kind} where ${within} and slug=? and id<>?`, scope, s, r.id), had = taken(want); if (!want) continue;
      if (!had) { store.run(`update ${kind} set slug=? where id=?`, want, r.id); continue; } const y = about(kind, had.id), [first, second] = [x, y].sort(byAge) as [typeof x, typeof y];
      if (kind === "board" ? !store.get("select 1 from moved where board_id in (?,?)", x.id, y.id) : kind === "design" && this.val(x.gid, "like") !== null && this.val(x.gid, "like") === this.val(y.gid, "like")) { this.same(kind, second.gid, first.gid, out); return out; }
      const name = second === x ? r.name : had.name, mac = kind === "board" ? "" : second.mac || "other Mac", base = `${want}-${slugOf(mac) || "2"}`; let slug = base; for (let i = 2; taken(slug); i++) slug = `${base}-${i}`; if (kind !== "project") store.remember(kind, second.id, scope, want);
      store.run(`update ${kind} set slug=?, name=? where id=?`, slug, mac && kind === "design" ? `${name} · ${mac}` : name, second.id); if (second === y) store.run(`update ${kind} set slug=? where id=?`, want, x.id); store.run("insert or ignore into once_called values(?,?,?,?)", kind, scope, want, second.id);
    }
    for (const c of store.all<{ id: number; design_id: number }>("select id, design_id from comment where n<=0 order by design_id, n desc")) {
      const x = about("comment", c.id), want = this.val(x.gid, "n") as number, had = store.get<{ id: number }>("select id from comment where design_id=? and n=? and id<>?", c.design_id, want, c.id); let loser = x;
      if (had) { const y = about("comment", had.id); loser = [x, y].sort(byAge)[1]!; const n = Math.max(store.get<{ n: number }>("select max(n)+1 n from comment where design_id=?", c.design_id)!.n, store.get<{ n: number }>("select next_comment n from design where id=?", c.design_id)!.n); if (loser !== x) store.remember("comment", loser.id, c.design_id, String(want)); store.run("update comment set n=? where id=?", n, loser.id); store.run("update design set next_comment=? where id=?", n + 1, c.design_id); store.run("insert or ignore into once_called values('comment',?,?,?)", c.design_id, String(want), loser.id); }
      if (!had || loser !== x) store.run("update comment set n=? where id=?", want, c.id); store.run("update design set next_comment=max(next_comment,?) where id=?", want + 1, c.design_id);
    }
    for (const { design, closed } of this.lost.splice(0)) { let d: number; try { d = this.l("design", design); } catch { continue; } const n = store.openVersion(d); store.run("update version set name=?, closed_at=? where design_id=? and n=?", closed.name, closed.at, d, n); for (const [b, r] of closed.holds as [string, string][]) { const id = this.soft("board", b), rev = this.rev(r); if (id && rev) store.run("insert or replace into held values(?,?,?,?)", d, n, id, rev); } store.run("insert into version(design_id,n,at) values(?,?,?)", d, n + 1, closed.at); }
    // A closed version keeps what was in it, also when a change to one of its boards comes later.
    for (const v of store.all<{ design_id: number; n: number }>("select design_id, n from version where closed_at is not null and design_id in (select value from json_each(?))", JSON.stringify([...this.changed]))) {
      const holds = this.val(this.g("version", `${v.design_id}/${v.n}`)!, "closed")?.holds as [string, string][] | undefined; if (!holds) continue; const want = holds.map(([b, r]) => [this.soft("board", b), this.rev(r)] as const); if (want.some(([b, r]) => !b || !r)) continue;
      const said = (xs: (readonly [unknown, unknown])[]) => xs.map(x => x.join("/")).sort().join(); if (said(want) === said(store.boards(v.design_id, v.n).map(b => [b.id, b.rev] as const))) continue;
      store.run("delete from held where design_id=? and n=?", v.design_id, v.n); for (const [b, r] of want.length ? want : [[0, 0]]) store.run("insert into held values(?,?,?,?)", v.design_id, v.n, b, r);
    }
    this.changed.clear();
    // One took it and the other didn't, so it is open again: what isn't on the board now can be chosen once more.
    for (const gid of new Set(this.again.splice(0))) {
      const id = store.get<{ id: string }>("select id from gid where gid=? and kind='variant'", gid)?.id, v = id && store.get<Row>("select * from variant where id=?", Number(id)), next = hash("again", gid); if (!v || store.get("select 1 from gid where gid=?", next)) continue;
      const head = store.head(v.board_id), old = store.hashAt(v.board_id, v.head); if (!old || head.hash === null || old === head.hash) continue; const then = index(store.blob(old), 1), i = v.el === null ? undefined : then.byId.get(v.el), j = v.el === null ? undefined : head.doc.byId.get(v.el); let html = then.html, edits: Edit[] | null = null, el: string | null = null;
      if (i !== undefined && j !== undefined) { const a = then.nodes[i]!, b = head.doc.nodes[j]!; el = v.el; edits = [{ el: el!, html: then.html.slice(a.start, a.end) }]; html = head.doc.html.slice(0, b.start) + edits[0]!.html + head.doc.html.slice(b.end); }
      if (html === head.doc.html) continue; const by = store.get<{ s: number | null }>("select session_id s from rev where board_id=? and rev=?", v.board_id, v.head)?.s ?? null, at = store.run("insert into variant(op,board_id,el,base,head,session_id,hash,edits,state,at) values(null,?,?,?,?,?,?,?,'open',?)", v.board_id, el, v.head, head.rev, by, store.putBlob(html), edits && JSON.stringify(edits), v.at); this.know("variant", String(at), next);
    }
    return out;
  }
  /** The person says that two projects are the same one. Both are here, by their numbers. Runs inside a change. */
  isSame(a: number, b: number) { this.stamps(); const two = [a, b].flatMap(id => { const gid = this.g("project", id); return gid ? [{ gid, at: Number(this.val(gid, "made")?.at) || 0 }] : []; }).sort(byAge); if (two.length < 2 || two[0]!.gid === two[1]!.gid) return; const [first, second] = two, out = new Map<string, string>(); this.same("project", second!.gid, first!.gid, out); this.settle(out); }
}
