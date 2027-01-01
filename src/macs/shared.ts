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
import { type Comment, type Store, secondOf, slugOf } from "../store";
import { type Beside, type Side, join, later, whole } from "./join";
import { KINDS, type Kind, Missing, type Parts, type Refs, type Row, THINGS, WATCHED, fromPhone, isDraft, isTemporary, unpack } from "./things";

export type Stamp = { mac: string; n: number; clock: number; /** How far it had heard of the others. */ seen: Record<string, number> };
export type Part = Stamp & { gid: string; kind: string; part: string; /** As JSON. */ val: string; design: string | null; project: string | null };
/** Everything of one Mac from one number to another. Nothing in between is left out, other than what was changed again since. */
export type Batch = { mac: string; from: number; to: number; parts: Part[]; /** In which runs of that Mac these numbers were given. */ eras?: Era[]; /** There is more of that Mac than what fits in this. */ more?: true };
/** One run of a Mac's service, and the last number that was given before it. A Mac that is set back to a copy gives the same numbers again, but never in the same run. */
export type Era = [id: string, after: number];
type Node = { gid: string; up: string[]; hash: string | null; at: number; clock: number; by: string | null; v: number };

type Leads = [kind: "project" | "design" | "board" | "comment", id: number, old?: boolean];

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
create table if not exists stood(gid text not null, part text not null, val text not null, primary key(gid, part)) without rowid;
create table if not exists era(mac text not null, id text not null, n integer not null, primary key(mac, id)) without rowid;
create table if not exists round(gid text primary key, key text not null, mac text not null, n integer not null) without rowid;
create table if not exists read_as(gid text not null, part text not null, val text not null, primary key(gid, part)) without rowid;
insert into last_id select kind, max(cast(id as integer)) from gid where kind in ('project','design','board','session','variant','build','decision','comment','msg') group by kind having count(*)>0 on conflict(kind) do update set n=max(n, excluded.n);
`;
/** The way things are put in place. What an older version put in place in another way is done again. */
const RULES = 2;
/** So many runs are remembered of each Mac. */
const ERAS = 300;
/** The run in which a number was given. */
const eraOf = (all: Era[], n: number): Era | undefined => all.findLast(([, after]) => after < n);
/** What this version understands: the things themselves, and that two of them are one. */
const known = (kind: string) => kind in THINGS || kind === "same";
/** A comment goes to an agent by its state. So that comes after the words it is about, or an agent could be given one without them. */
type Half = "words" | "state";
/** A part as it stands here, without when it was touched last. */
const stands = (v: any) => JSON.stringify(v && typeof v === "object" ? { ...v, updated: undefined } : v ?? null);
const turn = (kind: Kind | "seen", half?: Half) => (kind === "seen" ? KINDS.length : half === "state" ? KINDS.indexOf("msg") + 0.5 : KINDS.indexOf(kind));
const halves = <T extends { kind: Kind | "seen" }>(x: T): (T & { half?: Half })[] => (x.kind === "comment" ? [{ ...x, half: "words" }, { ...x, half: "state" }] : [x]);
const hash = (...xs: unknown[]) => new Bun.CryptoHasher("sha256").update(xs.join("\0")).digest("base64url").slice(0, 22);
/** Things that are known by what they belong to: there is only one for each of these together. */
const OF: Partial<Record<Kind, string[]>> = { page: ["board_id"], passed: ["comment", "session"], called: ["board", "session"], moved: ["design", "slug"], alias: ["design", "n"], out: ["design", "n", "board"], visit: ["design", "session"] };
/** Whoever wrote the first knew the second. */
const after = (a: Stamp, b: Stamp) => (a.mac === b.mac ? a.n > b.n : b.n <= (a.seen[b.mac] ?? 0));
/** A comment, or a page to build, goes out in rounds, and each round goes to one agent. Null: this says nothing of a round. */
export const roundOf = (kind: string, part: string, val: string): string | null => { if (!(kind === "comment" && part === "state") && !(kind === "page" && part === "is")) return null; const v = JSON.parse(val); return !v ? null : kind === "page" ? `${v.build_id} ${(v.talk as unknown[] | null)?.length ?? 0}` : v.phone === "first" ? "first" : String(v.asked_at); };
/** A phone said it, and no person has changed it on a Mac. Each Mac can have heard it from the phone by itself, and whatever a person makes of it on one of them stands over that. */
const SAID = 0, onlySaid = (p: Pick<Part, "clock">) => p.clock === SAID;
/** Which boards a comment is about, in no order. */
const which = (about: { id: string }[] | null) => (about ?? []).map(b => b.id).sort().join();
const byAge = (a: { at: number; gid: string }, b: { at: number; gid: string }) => a.at - b.at || (a.gid < b.gid ? -1 : 1);

/** As another Mac said them. */
export const erasOf = (x: unknown): Era[] => (Array.isArray(x) ? x.slice(-ERAS).filter((e): e is Era => Array.isArray(e) && typeof e[0] === "string" && e[0].length < 40 && Number.isInteger(e[1])) : []);

export class Shared implements Refs {
  me = { id: "", name: "" }; private n = 0; private clock = 0; private seen: Record<string, number> = {}; private stopped = true;
  /** Added to this Mac's clock, when the relay says that it is off. */ off = 0;
  private soften = false; private own: [string, string][] = []; /** What came last is only a part of what that Mac says. */ private partly = false; /** Comments that something came for. */ private spokenOf = new Set<string>(); private both: Part[] = []; /** What two of them said while neither knew of the other, in this batch, as each of them said it. */ private lost: Part[] = []; /** And where both threw the same away. */ private ends: Part[] = []; private again: string[] = []; /** What stands here for another reason than that it came last. */ private stands: Part[] = []; private changed = new Set<number>(); private mixed = new Set<number>(); /** Things that became another, by the numbers they had here. */ private went = new Map<string, number>();
  /** Something here was stamped, and is there for the others. */ onNew: () => void = () => {}; onUndone: () => void = () => {};
  constructor(readonly store: Store, name: string) { store.db.exec(SCHEMA); this.me.name = name; store.became = (of, to) => this.isAgent(of, to); store.back = (...x) => this.isBack(...x); store.isBack = d => this.hasBack(d); store.alsoAbout = id => this.elsewhere(id); store.isShort = id => this.short(id) || this.behind(id); if (this.read("me")) this.resume(); }

  read<T = string>(key: string): T | null { const r = this.store.get<{ value: string }>("select value from shared where key=?", key); return r && JSON.parse(r.value) as T; }
  write(key: string, value: unknown) { if (value === null) this.store.run("delete from shared where key=?", key); else this.store.run("insert into shared values(?1,?2) on conflict do update set value=?2", key, JSON.stringify(value)); }
  get on() { return !this.stopped; }

  /* ---- beginning and ending ---- */

  /** From now on changes are noted. What is here already gets its stamps too, the design that was used last first. Runs inside a change. */
  begin(me: string, tail: string) {
    const { store } = this, was = this.read<{ me: string; n: number }>("was"); this.write("kinds", KINDS); this.write("rules", RULES); this.odd = null; this.write("me", me); this.named(me); this.write("tail", tail); this.write("n", 0); this.write("begun", was ? true : null); this.write("was", null); this.resume(); this.awake();
    const last = new Map(store.all<{ d: number; at: number }>("select b.design_id d, max(r.at) at from rev r join board b on b.id=r.board_id group by b.design_id").map(x => [x.d, x.at])), when = (d: number | null) => (d === null ? Infinity : last.get(d) ?? 0);
    const all: { kind: Kind; key: string; design: number | null; at: number; half?: Half }[] = [];
    for (const kind of KINDS) for (const r of store.all<Row>(`select * from ${THINGS[kind].table}`)) all.push(...halves({ kind, key: this.key(kind, r), design: kind === "design" ? null : THINGS[kind].design(r, this), at: r.updated ?? r.at ?? 0 }));
    // Connected before: it is known what everything is and who changed it last, so only what is different by now is new. What is gone was thrown away.
    if (was) { this.skip = new Map(store.all<{ gid: string; part: string; val: string }>("select * from read_as").map(x => [`${x.gid} ${x.part}`, x.val])); for (const g of store.all<{ kind: Kind; id: string }>("select kind, id from gid")) if (g.kind in THINGS && !this.row(g.kind, g.id)) all.push({ kind: g.kind, key: g.id, design: null, at: 0 }); }
    // Which agent one became is said before that it is gone.
    for (const [gid, to] of this.read<[string, number][]>("turned") ?? []) if (store.get("select 1 from session where id=?", to)) this.agentIs(gid, to); this.write("turned", null);
    all.sort((a, b) => when(b.design) - when(a.design) || (a.design ?? 0) - (b.design ?? 0) || turn(a.kind, a.half) - turn(b.kind, b.half) || (a.kind === "version" ? Number(a.key.split("/")[1]) - Number(b.key.split("/")[1]) : 0)); for (const x of all) this.one(x.kind, x.key, was ? undefined : x.at, x.half);
    for (const s of store.all<{ board_id: number }>("select board_id from seen")) this.one("seen", String(s.board_id), was ? undefined : 0); this.skip = null; store.run("delete from read_as"); if (was) this.ours();
    // Two designs with the same address are one if they were the same when their Macs met, also in the versions that were closed.
    const look = (d: number, n?: number) => store.boards(d, n).map(b => `${b.slug} ${b.hash}`).sort(); for (const d of store.all<{ id: number }>("select id from design")) { const g = this.g("design", d.id)!; if (!was || this.val(g, "like") === null) this.stamp(g, "design", "like", JSON.stringify(hash(...look(d.id), ...store.versions(d.id).filter(v => v.closed_at !== null).map(v => JSON.stringify([v.n, v.name, look(d.id, v.n)])))), was ? undefined : 0); }
    store.run("delete from dirty"); this.write("n", this.n); this.cut = null;
  }
  /** What the phone brought here as well, while something another Mac said of it still waited for the rest, and whether its words are needed. */ private readonly twice = new Map<string, boolean>(); /** Of these, what is made again of what is known. */ private readonly met = new Map<string, Kind>();
  /** What is different only by the way it is read, such as what points at something that is gone. */ private skip: Map<string, string> | null = null;
  private resume() {
    this.look(); this.stopped = false; this.watch(); this.store.last = () => this.flush(); this.store.undone = () => { this.cut = null; this.own = []; this.both = []; this.went.clear(); this.again = []; this.changed.clear(); this.mixed.clear(); this.onUndone(); if (this.read("me")) this.look(); else { this.stopped = true; this.store.last = null; this.store.tail = ""; } };
  }
  private look() {
    const { store } = this; this.me.id = this.read("me")!; this.n = this.read<number>("n") ?? 0; this.announced = Math.min(this.announced, this.n); const spoken = this.read<string[]>("spoken"); this.partly = spoken !== null; this.spokenOf = new Set(spoken ?? []); store.tail = this.read("tail") ?? ""; this.clock = store.get<{ c: number | null }>("select max(clock) c from part")!.c ?? 0;
    this.seen = Object.fromEntries(store.all<{ mac: string; n: number }>("select mac, n from had").map(h => [h.mac, h.n]));
  }
  /** A statement with its own rule for conflicts puts it in place of the one in a trigger, so these look first whether it is noted already. */
  private watch() {
    const note = (kind: string, id: string) => `insert into dirty select ${kind}, cast(${id} as text) where not exists (select 1 from dirty where kind=${kind} and id=cast(${id} as text));`;
    for (const { table, kind, on, kindOf } of WATCHED) for (const [when, rows] of [["insert", ["new"]], ["update", ["old", "new"]], ["delete", ["old"]]] as const)
      this.store.db.exec(`create trigger if not exists shared_${table}_${kind}_${when} after ${when} on ${table} begin ${rows.map(r => note(kindOf ? kindOf(r) : `'${kind}'`, on(r))).join(" ")} end`);
  }
  /**
   * Not shared any more. Everything stays as it is here, and so does what is known of it: what it is called, who changed it last and
   * who knew of that. If these Macs are connected again, that is where they go on. Runs inside a change.
   */
  end() {
    const { store } = this; if (this.read("me")) {
      this.stamps(); if (this.partly) { /* The rest won't come any more. */ this.partly = false; store.astray(); this.catchUp(); } store.run("delete from read_as"); for (const kind of KINDS) for (const r of store.all<Row>(`select * from ${THINGS[kind].table}`)) { const key = this.key(kind, r), gid = this.known(kind, key); if (!gid || (kind === "version" && r.closed_at === null)) continue; const old = this.old(gid); for (const [part, v] of Object.entries(THINGS[kind].read(r, this))) { const val = JSON.stringify(v ?? null); if (val !== (old[part] ?? "null")) store.run("insert or replace into read_as values(?,?,?)", gid, part, val); } }
      store.run("insert or replace into had values(?,?)", this.me.id, this.n);
    }
    for (const { table, kind } of WATCHED) for (const when of ["insert", "update", "delete"]) store.db.exec(`drop trigger if exists shared_${table}_${kind}_${when}`);
    const was = this.read("me") ? { me: this.me.id, n: this.n } : this.read("was"), turned = this.read("turned"), names = this.read("names"); for (const t of ["shared", "dirty"]) store.run(`delete from ${t}`); this.write("was", was); this.write("turned", turned); this.write("names", names); this.stopped = true; store.last = null; store.tail = ""; this.me.id = ""; this.n = this.clock = this.announced = 0; this.seen = {}; this.cut = null;
  }

  /**
   * This Mac came back from a copy, and others know more of it than it does. So it goes on as another one, and gets from them what it
   * had been. What it changed after `had`, the last that it knows they have, is said again under the new name. Runs inside a change.
   */
  renew(me: string, had: number) {
    this.stamps(); const { store } = this, old = this.me.id, again = store.all<Part & { seen: string }>("select * from part where mac=? and n>? order by n", old, had);
    this.me.id = me; this.n = this.announced = 0; this.seen = { ...this.seen, [old]: had }; this.write("me", me); this.named(me); store.run("insert into had values(?1,?2) on conflict do update set n=?2", old, had); store.run("delete from era where mac=? and n>=?", old, had); this.awake(); for (const p of again) this.keep({ ...p, mac: me, n: ++this.n, seen: this.seen }); this.ours(); this.write("n", this.n);
  }
  /** The agents here work on the Mac that has this name now. */
  private ours() { for (const s of this.store.all<{ id: number }>("select id from session where id not in (select session_id from afar)")) { const gid = this.known("session", s.id), made = gid && this.val(gid, "made"); if (made && made.mac !== this.me.id) this.stamp(gid, "session", "made", JSON.stringify({ ...made, mac: this.me.id })); } }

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
    const mine = this.eras(mac), a = eraOf(mine, had), b = eraOf(theirs, had); if (!b || (a && a[0] === b[0]) || !mine.length /* It never said. */ || (!a && mine.length >= ERAS)) return null;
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
  was(kind: Kind, id: unknown, part: string): any { const gid = this.known(kind, id); return gid && this.val(gid, part); }
  private known(kind: string, id: unknown): string | null { return this.store.get<{ gid: string }>("select gid from gid where kind=? and id=?", kind, String(id))?.gid ?? null; }
  private know(kind: string, id: string, gid: string) { this.store.run("insert into gid values(?1,?2,?3) on conflict do update set gid=?3", kind, id, gid); /* When it was said goes with what it is. */ if (kind === "msg") { const s = this.store.get<{ clock: number; mac: string }>("select clock, mac from part where gid=? and part='made'", gid); if (s) this.spoken(gid, s.clock, s.mac); } }
  g(kind: Kind, id: unknown): string | null { if (id === null || id === undefined) return null; const had = this.known(kind, id); if (had) return had; const r = this.row(kind, String(id)); return r && this.name(kind, String(id), r); }
  /** The first copy of something that was here before the Macs met is known by what it is. So a Mac that was set up as a copy of another has the same things. */
  private name(kind: Kind, key: string, r: Row): string {
    const once = this.once(kind, r); if (once) { if (this.val(once, "gone") !== true && this.store.get("select 1 from part where gid=? limit 1", once)) this.meet(once, kind, r); this.know(kind, key, once); return once; }
    // A comment was thrown away and brought back while the Macs were apart: its words are the ones they were.
    const c = kind === "msg" ? this.known("comment", r.comment_id) : null, was = c && this.sayings(c).find(m => !m.here && m.p.made.at === r.at && m.p.text === r.text); if (was) { this.store.run("delete from gid where kind='msg' and gid=?", was.gid); this.know(kind, key, was.gid); return was.gid; }
    // Nothing says that two agents without a lasting ID are the same one.
    const run = () => [this.me.id, this.n, /* Set back to a copy, it counts from there again. */ this.eras(this.me.id).at(-1)?.[0]], alone = kind === "session" && r.ext_id === null ? run() : [];
    const gid = kind in OF ? this.nameOf(kind, THINGS[kind].read(r, this))! : hash(kind, ...([key, kind === "board" ? this.firstOf(r.id) : THINGS[kind].mark(r), ...(this.read("begun") ? run() : alone)])); this.know(kind, key, gid); return gid;
  }
  /** What comes from the phone is called the same on every Mac, whichever of them made it, and whenever. */
  private once(kind: Kind, r: Row): string | null { const phone = kind === "comment" ? fromPhone(this.store, r as { id: number; at: number }) : kind === "msg" ? this.firstWords(r) : null; return phone && hash(kind, "phone", phone.once); }
  /** Of a comment that another Mac had from the phone, its words may still be on their way. What is said here until then isn't them. */
  private firstWords(r: Row) { const c = this.store.get<{ id: number; at: number; first: number }>("select id, at, (select min(id) from msg where comment_id=c.id) first from comment c where id=?", r.comment_id); const phone = c && c.first === r.id ? fromPhone(this.store, c) : null, gid = phone && hash("comment", "phone", phone.once); return gid && !this.met.has(gid) && this.store.get("select 1 from part where gid=? and part='made' and mac<>?", gid, this.me.id) && this.known("comment", c!.id) === gid && !this.known("msg", r.id) ? null : phone; }
  /** A comment from a phone was thrown away, on any Mac. */
  isGone(once: string): boolean { return !this.stopped && this.val(hash("comment", "phone", once), "gone") === true; }
  /** And with the words that the phone has. */
  thrown(once: string, words: string): boolean { const gid = hash("comment", "phone", once); return this.val(gid, "gone") === true && this.val(gid, "words") === words; }
  /** Somebody changed it on another Mac, which this one knows before it has the comment itself. That stays, whatever the phone says now that is new. */
  isChanged(once: string, words: string): boolean { if (this.stopped) return false; const text = this.val(hash("msg", "phone", once), "text"); return typeof text === "string" && ![text, this.val(hash("comment", "phone", once), "words")].includes(words); }
  private nameOf(kind: Kind, p: Parts): string | null { const v = p.made ?? p.is; return OF[kind] && v ? hash(kind, ...OF[kind].map(k => (typeof v[k] === "string" && k !== "slug" ? this.is(v[k]) : v[k]))) : null; }
  /** Everything that was said in a comment, as far as it is known, and whether it is here. */
  private sayings(comment: string) { return this.store.all<{ gid: string }>("select gid from part where kind='msg' and part='made' and instr(val, ?)>0", comment).map(m => ({ gid: m.gid, p: this.parts(m.gid), here: !!this.store.get("select 1 from gid g join msg m on m.id=cast(g.id as integer) where g.kind='msg' and g.gid=?", m.gid) })); }
  /** Whether another Mac said something in this comment that hasn't all arrived. Who gets it can come before what it goes out with. */
  private short(comment: number): boolean { const gid = !this.stopped && this.known("comment", comment); return !!gid && this.sayings(gid).some(m => m.p.text === undefined && m.p.gone !== true); }
  /** The words of a reply are here, and that it went out again with them is still coming. Its agent hasn't read them. */
  private behind(comment: number): boolean {
    const gid = !this.stopped && this.partly && this.known("comment", comment); if (!gid || !this.spokenOf.has(gid)) return false; const c = this.store.get<{ state: string; handed_at: number | null; to_session: number | null }>("select state, handed_at, to_session from comment where id=?", comment);
    return !!c?.to_session && !(c.state === "sent" && c.handed_at === null) && this.store.hasRead(comment, c.to_session) && !!this.store.get("select 1 from msg m left join given g on g.msg_id=m.id and g.session_id=?2 where m.comment_id=?1 and m.who='you' and g.text is not m.text", comment, c.to_session);
  }
  /** Whether the comment that this decision deleted is there. */
  private hasBack(decision: number): boolean { const d = this.known("decision", decision), gid = d && this.val(d, "data")?.is?.comment?.id; return !!gid && !!this.store.get("select 1 from gid g join comment c on c.id=cast(g.id as integer) where g.kind='comment' and g.gid=?", this.is(gid)); }
  /** A comment that was deleted is there again. It is the one it was, with the same words, also if it was brought back on another Mac as well. */
  private isBack(decision: number, comment: number, msgs: number[]) {
    const d = this.known("decision", decision); if (!d) return; const gid = this.val(d, "data")?.is?.comment?.id ?? /* It was gone before the Macs met. */ hash("back", d); if (this.val(gid, "gone") === false) return; this.store.run("delete from gid where kind='comment' and gid=? and id<>?", gid, String(comment));
    this.know("comment", String(comment), gid); const had = this.sayings(gid).filter(m => !m.here), once = this.val(gid, "made")?.once, phones = once ? hash("msg", "phone", once) : null;
    msgs.forEach((m, i) => { const r = this.store.get<Row>("select at, text from msg where id=?", m)!, same = had.findIndex(h => h.p.made.at === r.at && h.p.text === r.text), /* Each Mac that a phone left it with has its own time for it. */ j = same < 0 && i === 0 ? had.findIndex(h => h.gid === phones) : same, was = j < 0 ? hash("back", gid, i) : had.splice(j, 1)[0]!.gid; this.store.run("delete from gid where kind='msg' and gid=?", was); this.know("msg", String(m), was); });
    // What another Mac said in it since, or brought back, can take its place now.
    for (const m of had) if (m.p.gone !== true) this.met.set(m.gid, "msg");
  }
  /** An agent here turned out to be another one. What names the first anywhere, also what comes later, means the second. */
  private isAgent(of: number, to: number) {
    // While these Macs are apart it is only remembered, and said when they meet again.
    if (this.stopped) { const gid = this.known("session", of), was = this.read<[string, number][]>("turned") ?? []; if (gid || was.length) this.write("turned", [...was.map(([g, n]) => [g, n === of ? to : n]), ...(gid ? [[gid, to]] : [])]); return; }
    this.agentIs(this.known("session", of), to);
  }
  private agentIs(gid: string | null, to: number) { const is = this.g("session", to); if (!gid || !is || gid === is) return; this.stamp(gid, "session", "now", JSON.stringify(is)); this.store.run("insert or replace into same values(?,?)", gid, is); }
  private firstOf(board: number) { const r = this.store.get<Row>("select at, hash from rev where board_id=? order by rev limit 1", board); return `${r?.at} ${r?.hash}`; }
  l(kind: Kind, gid: unknown): number { const is = this.is(String(gid)), r = this.store.get<{ id: string }>("select id from gid where gid=? and kind=?", is, kind); if (!r) throw new Missing(is); return Number(r.id); }
  soft(kind: Kind, gid: unknown): number | null { if (!gid) return null; try { return this.l(kind, gid); } catch { if (this.val(this.is(String(gid)), "gone") !== true) this.soften = true; /* What was thrown away isn't waited for. */ return null; } }
  rev(gid: unknown): number | null { if (!gid) return null; const r = this.store.get<{ id: string }>("select id from gid where gid=? and kind='rev'", String(gid)); if (!r) { const board = (this.val(this.is(String(gid)), "made") as { board?: string } | null)?.board; if (!board || this.val(this.is(board), "gone") !== true) this.soften = true; /* Nor is a step of a board that was. */ return null; } return Number(r.id.split("/")[1]); }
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
    for (const p of store.all<Part & { seen: string }>("select * from part where project=?1 and part<>'only' union select p.* from part p join gid g on g.gid=p.gid and g.kind='session' join visit v on v.session_id=cast(g.id as integer) join design d on d.id=v.design_id where p.kind='session' and p.part='is' and d.project_id=?2 order by n", gid, project)) if (!there.has(p.mac)) this.keep({ ...p, mac: this.me.id, n: ++this.n, seen: JSON.parse(p.seen) }); this.write("n", this.n); queueMicrotask(() => this.onNew());
  }
  /** Which projects those are. */ get staying(): string { return [...this.cuts().keys()].sort().join(); }
  isCut(project: string | null | undefined): boolean { return !!project && this.cuts().has(project); }
  /** An agent that only ever worked on such a project. Others don't hear what it is called or where it works. */
  private hidden(gid: string): boolean { if (!this.cuts().size) return false; const id = this.store.get<{ id: string }>("select id from gid where gid=? and kind='session'", gid)?.id, on = id ? this.store.all<{ p: number }>("select distinct d.project_id p from visit v join design d on d.id=v.design_id where v.session_id=?", Number(id)) : []; return on.length > 0 && on.every(x => this.isCut(this.known("project", x.p))); }

  now() { return Date.now() + this.off; }
  private tick() { return (this.clock = Math.max(this.now(), this.clock + 1)); }
  private stamp(gid: string, kind: string, part: string, val: string, clock = this.tick()) {
    // Whoever changes something knew what it was before, and all that was known when it became that.
    const { design, project } = this.place(gid, kind), was = this.store.get<{ mac: string; n: number; seen: string }>("select mac, n, seen from part where gid=? and part=?", gid, part), seen = { ...((project && this.cuts().get(project)) || this.seen) };
    if (was) for (const [mac, n] of [...Object.entries(JSON.parse(was.seen) as Record<string, number>), [was.mac, was.n] as const]) if (mac !== this.me.id && n > (seen[mac] ?? 0)) seen[mac] = n;
    this.keep({ gid, kind, part, val, mac: this.me.id, n: ++this.n, clock, seen, design, project });
  }
  private keep(p: Part) { const round = roundOf(p.kind, p.part, p.val); /* Who began it, and when: whoever had heard of that by then can have taken it, whatever was changed on it since. */ if (round !== null) this.store.run("insert into round values(?1,?2,?3,?4) on conflict do update set key=?2, mac=?3, n=?4 where key<>?2", p.gid, round, p.mac, p.n); if (p.kind === "msg" && p.part === "made") this.spoken(p.gid, p.clock, p.mac); this.store.run("insert into part values(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10) on conflict do update set val=?4, mac=?5, n=?6, clock=?7, seen=?8, design=?9, project=?10", p.gid, p.part, p.kind, p.val, p.mac, p.n, p.clock, JSON.stringify(p.seen), p.design, p.project); }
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
  /** Another Mac made it already, also when only a part of it is here yet. */
  private heard(gid: string) { return !!this.store.get("select 1 from part where gid=?", gid); }
  private parts(gid: string): Parts { return Object.fromEntries(this.store.all<Part>("select part, val from part where gid=?", gid).map(p => [p.part, JSON.parse(p.val)])); }

  /** Stamps what this commit changed. If that can't be done now, the change itself is saved all the same, and this is tried again with the next one. */
  private flush() {
    const redo = [...this.changed]; if (this.stopped) return; if (!this.store.get("select 1 from dirty limit 1")) return this.announce(); const { n, clock } = this; this.store.db.exec("savepoint stamps");
    try { this.stamps(); if (this.changed.size) { for (const d of this.changed) this.versions(d); this.changed.clear(); this.stamps(); this.write("n", this.n); } if (this.met.size) this.settle(new Map()); this.store.db.exec("release stamps"); } catch (e) { this.store.db.exec("rollback to stamps; release stamps"); this.n = n; this.clock = clock; this.twice.clear(); this.met.clear(); for (const d of redo) this.changed.add(d); console.error("What changed couldn't be noted for your other Mac.", e); return; }
    this.announce();
  }
  /** Also what got its number while something from another Mac was taken in, in the same commit. */
  private announce() { if (this.n > this.announced) queueMicrotask(() => this.onNew()); this.announced = this.n; }
  private announced = 0;
  private stamps() {
    if (!this.read("begun")) this.write("begun", true); /* Before anything else, or what it was about there would look like a choice. */ if (this.store.all<{ id: number; d: number }>("select b.id, b.design_id d from dirty join board b on b.id=cast(dirty.id as integer) where dirty.kind='board'").some(b => { const gid = this.known("board", b.id); return !!gid && (this.val(gid, "in") ?? null) !== this.known("design", b.d); })) this.rejoin();
    const all = this.store.all<{ kind: Kind | "seen"; id: string }>("select kind, id from dirty"), { n } = this; this.store.run("delete from dirty");
    for (const d of all.flatMap(halves).sort((a, b) => turn(a.kind, a.half) - turn(b.kind, b.half) || (a.id.length - b.id.length) || (a.id < b.id ? -1 : 1))) this.one(d.kind, d.id, undefined, d.half); if (this.n > n) this.write("n", this.n); this.twice.clear();
  }
  private one(kind: Kind | "seen", key: string, clock?: number, half?: Half) {
    if (kind === "seen") { const s = this.store.get<{ rev: number }>("select rev from seen where board_id=?", Number(key)), gid = s && s.rev > 0 ? this.g("rev", `${key}/${s.rev}`) : null; if (gid && this.val(gid, "seen") !== true) this.stamp(gid, "rev", "seen", "true", clock); return; }
    if (kind === "moved") this.changed.add(Number(key.split("/")[0])); // The versions there have what it left behind, or itself again.
    const r = this.row(kind, key), had = this.known(kind, key); if (kind === "version" && (!r || r.closed_at === null)) return; if (!r) { if (had && this.val(had, "gone") !== true) { this.stamp(had, kind, "gone", "true"); /* What was said in it goes right after it, so the two stay together on their way. */ if (kind === "comment") for (const m of this.sayings(had)) if (!m.here && m.p.gone !== true && this.store.get("select 1 from gid where kind='msg' and gid=?", m.gid)) this.stamp(m.gid, "msg", "gone", "true"); } if (kind === "session") this.store.run("delete from gid where kind='session' and id=?", key); return; }
    if (kind === "rev") { const b = this.store.get<{ d: number }>("select design_id d from board where id=?", r.board_id), on = this.known("board", r.board_id); if (b && on && (r.hash === null || this.val(on, "made")?.of)) this.changed.add(b.d); /* It may be what a version shows of a board that moved. */ }
    // An agent that only worked on what stays here goes to something shared, so others hear what it is called.
    if (kind === "visit" && !had && this.cuts().size) { const s = this.known("session", r.session_id), on = this.store.all<{ p: number; d: number }>("select d.project_id p, d.id d from visit v join design d on d.id=v.design_id where v.session_id=?", r.session_id), cut = (p: number) => this.isCut(this.known("project", p)), its = on.find(x => x.d === r.design_id), was = on.filter(x => x !== its), is = s && this.val(s, "is"); if (is && its && !cut(its.p) && was.length && was.every(x => cut(x.p))) this.stamp(s, "session", "is", JSON.stringify(is)); }
    let now = THINGS[kind].read(r, this); if ([...(OF[kind] ?? []), ...(kind === "alias" ? ["comment"] : kind === "moved" ? ["board"] : [])].some(k => ((now.is ?? now.made)?.[k] ?? null) === null)) return; // It is about something that is gone.
    let gid = had ?? this.name(kind, key, r), old = this.old(gid);
    // The number went to something new after the first was thrown away. Rows of other kinds stay.
    if ((kind === "comment" || kind === "msg") && old.made && now.made && JSON.parse(old.made).at !== now.made.at && this.once(kind, r) !== gid) { if (old.gone !== "true") this.stamp(gid, kind, "gone", "true"); this.store.run("delete from gid where kind=? and id=?", kind, key); gid = this.name(kind, key, r); now = THINGS[kind].read(r, this); old = {}; }
    if (old.gone === "true") this.stamp(gid, kind, "gone", "false", clock);
    const said = this.fromPhoneOnly(kind, gid, r), /* A board that was moved away is nobody's choice, and nobody did anything with the comment either. */ there = (about: { id: string }[] | null) => this.there(about, r.design_id), bare = (s: any) => (s && kind === "comment" ? { ...s, boards: isDraft(s) ? null : there(s.boards ?? null) } : s);
    for (const [part, v] of Object.entries(now)) {
      if (this.twice.has(gid) && old[part] !== undefined) { const its = this.store.get<Part>("select * from part where gid=? and part=?", gid, part)!; if (part === "words" || part === "text" ? !this.twice.get(gid) : part !== "state" || this.wins({ ...its, val: JSON.stringify(v), clock: isDraft(v) ? SAID : Infinity }, its) === false) continue; }
      if (kind === "comment" && part === "on" && old.on && this.missing(JSON.parse(old.on).board_id)) continue; // Where it is can only be said as a whole.
      if (half && (part === "state") !== (half === "state")) continue; if (part === "made" && old.made) { this.says(gid, kind, v, old.made); continue; } if ((part === "slug" && isTemporary(v)) || (kind === "comment" && part === "n" && v <= 0)) continue;
      if (kind === "rev" && part === "made") { const c = clock ?? this.tick(); this.stamp(gid, kind, part, JSON.stringify({ ...v, clock: c }), c); continue; }
      let val = JSON.stringify(v ?? null); if (old[part] !== undefined && val !== old[part]) val = JSON.stringify(this.filled(v, JSON.parse(old[part])) ?? null); if (this.skip?.get(`${gid} ${part}`) === val) continue;
      // When it was touched last is its Mac's own business. Other words, which are noted by themselves, don't say anew who has it: another Mac may have given it away meanwhile.
      if (kind === "comment" && part === "state" && old[part] !== undefined && val !== old[part] && stands(JSON.parse(val)) === stands(bare(JSON.parse(old[part])))) continue;
      let when = clock; if (said && old[part] === undefined && (part === "text" || part === "about" || (part === "state" && v.phone === "new" && isDraft(v)))) when = SAID;
      if (kind === "comment" && part === "about") {
        // The same boards, as they are by now, is no choice. What they were when it was sent goes with who has it. An older version said it all in one.
        if (old.about !== undefined && which(JSON.parse(val)) === which(there(JSON.parse(old.about)))) continue; if (old.about === undefined && old.state !== undefined && which(v) === which(there(JSON.parse(old.state).boards ?? null))) when = SAID;
      }
      if (old[part] !== undefined && val !== old[part]) { const stood = this.store.get<{ val: string }>("select val from stood where gid=? and part=?", gid, part); if (stood?.val === stands(v)) continue; if (stood) this.store.run("delete from stood where gid=? and part=?", gid, part); }
      if (val !== (old[part] ?? "null") || (old[part] === undefined && THINGS[kind].needs.includes(part))) this.stamp(gid, kind, part, val, when);
    }
  }
  /** Those of these boards that are in this design. One that isn't here yet may be. */
  private there<T extends { id: string }>(about: T[] | null, design: number): T[] | null { if (!about) return about; const in_ = about.filter(b => { const id = this.numberOf("board", b.id); return id === null || !!this.store.get("select 1 from board where id=? and design_id=?", id, design); }); return in_.length ? in_ : about; }
  /** A board that is back in its design is what a comment there is about again. So both Macs have the same, whatever each heard of meanwhile. True: something changed. */
  private rejoin(): boolean {
    let changed = false; for (const c of this.store.all<{ id: number; design_id: number; boards: string }>("select id, design_id, boards from comment where boards is not null and n>0")) {
      const gid = this.known("comment", c.id), about = gid && this.val(gid, "about") as Row[] | null; if (!about) continue; const now = JSON.parse(c.boards) as Row[], back = about.filter(b => { const id = this.numberOf("board", String(b.id)); return id !== null && !now.some(x => x.id === id) && !!this.store.get("select 1 from board where id=? and design_id=?", id, c.design_id); }); if (!back.length) continue;
      const done = (this.val(gid, "state")?.boards ?? []) as Row[], rows = JSON.parse(unpack({ boards: back.map(b => done.find(d => d.id === b.id) ?? { ...b, answer: null }) }, this).boards as string) as Row[]; this.store.run("update comment set boards=? where id=?", JSON.stringify([...now, ...rows]), c.id); changed = true;
    } return changed;
  }
  /** What a comment is about too, but is in another design for now. */
  private elsewhere(comment: number): number[] {
    const c = this.store.get<{ boards: string | null }>("select boards from comment where id=?", comment), gid = !this.stopped && c?.boards ? this.known("comment", comment) : null, about = gid ? this.val(gid, "about") as { id: string }[] | null : null; if (!about) return []; const now = (JSON.parse(c!.boards!) as { id: number }[]).map(b => b.id);
    return about.flatMap(b => { const id = this.numberOf("board", b.id); return id === null || now.includes(id) ? [] : [id]; });
  }
  /** A phone said it, and nobody here has changed it since. */
  private fromPhoneOnly(kind: Kind, gid: string, r: Row): boolean {
    const c = kind === "comment" ? r as { id: number; at: number } : kind === "msg" ? this.store.get<{ id: number; at: number }>("select id, at from comment where id=?", r.comment_id) : null, phone = c && fromPhone(this.store, c); return !!phone && !phone.own && gid === hash(kind, "phone", phone.once);
  }
  /** Something of it was heard here already, so what the phone brings is no change of that. */
  private meet(gid: string, kind: Kind, r: Row) {
    const c = kind === "comment" ? r as { id: number; at: number } : this.store.get<{ id: number; at: number }>("select id, at from comment where id=?", r.comment_id)!, { once } = fromPhone(this.store, c)!;
    // Only its words may be needed, if those haven't arrived.
    this.twice.set(gid, this.twice.get(hash("comment", "phone", once)) ?? this.val(hash("msg", "phone", once), "text") === undefined); this.met.set(gid, kind);
  }
  /** It was heard of, and isn't here yet. */
  private missing(x: unknown): boolean { return typeof x === "string" && /^[\w-]{22}$/.test(x) && this.val(this.is(x), "gone") !== true && !this.store.get("select 1 from gid where gid=?", this.is(x)); }
  /** What this points at but isn't here yet reads as nothing. That is no change: it stays what it was. */
  private filled(now: any, old: any): any {
    const missing = (x: unknown) => this.missing(x);
    if ((now ?? null) === null) return missing(old) ? old : now; if (typeof now !== "object" || typeof old !== "object" || old === null || Array.isArray(now) !== Array.isArray(old)) return now;
    if (!Array.isArray(now)) return Object.fromEntries(Object.entries(now).map(([k, v]) => [k, this.filled(v, old[k])])); if (now.length === old.length) return now.map((v, i) => this.filled(v, old[i]));
    const left = [...now], out = old.flatMap((o: any) => { const at = left.findIndex(v => v?.id && v.id === o?.id); return at >= 0 ? [this.filled(left.splice(at, 1)[0], o)] : missing(o?.id) ? [o] : []; }); return [...out, ...left];
  }
  /** Whose it is can change when an agent's session gets its lasting ID. When it was said doesn't. */
  private says(gid: string, kind: Kind, now: Row, old: string) { const by = kind === "msg" ? "who" : kind === "build" ? "to" : null; if (!by || !now[by]) return; const was = JSON.parse(old), s = by === "who" ? now.who.s : now.to; if (s && JSON.stringify(was[by]) !== JSON.stringify(now[by])) this.stamp(gid, kind, "made", JSON.stringify({ ...was, [by]: now[by] }), this.store.get<{ clock: number }>("select clock from part where gid=? and part='made'", gid)!.clock); }
  private old(gid: string): Record<string, string> { return Object.fromEntries(this.store.all<Part>("select part, val from part where gid=?", gid).map(p => [p.part, p.val])); }

  /* ---- for the others ---- */

  /** How far this Mac has everything of each. */
  get had(): Record<string, number> { return { ...this.seen, ...(this.me.id ? { [this.me.id]: this.n } : {}) }; }
  /** All that are in `had`, and this Mac's own names as it got them, the first one first. */
  inOrder(): string[] { const mine = this.read<string[]>("names") ?? []; return Object.keys(this.had).sort((a, b) => mine.indexOf(a) - mine.indexOf(b)); }
  private named(me: string) { this.write("names", [...(this.read<string[]>("names") ?? []).filter(m => m !== me), me].slice(-1000)); }
  /** What one Mac changed after a number, as much as fits. Null when there is nothing. */
  since(mac: string, from: number, most = 512 * 1024, cap = Infinity, more: (p: Part) => number = () => 0): Batch | null {
    const top = Math.min(this.had[mac] ?? 0, cap); if (top <= from) return null; const parts: Part[] = [], cut = this.cuts(); let size = 0, to = top;
    // In pages, because a read that is broken off halfway stays open.
    for (let at = from, page: (Part & { seen: string })[]; to === top && (page = this.store.all("select * from part where mac=? and n>? and n<=? order by n limit 200", mac, at, top)).length; at = page.at(-1)!.n)
      for (const p of page) { if (cut.size && ((p.project && p.part !== "only" && cut.has(p.project)) || (p.kind === "session" && p.part === "is" && this.hidden(p.gid) && (p.val = JSON.stringify({ task: null, folder: null })) === ""))) continue; if (size > most && !(/* What went with a comment goes with it: halfway, the other one can't tell why it is gone. */ p.kind === "msg" && p.part === "gone" && parts.at(-1)!.part === "gone")) { to = parts.at(-1)!.n; break; } size += p.val.length + 120 + more(p); parts.push({ ...p, seen: JSON.parse(p.seen) }); }
    const eras = this.eras(mac).filter(([, n]) => n < to), at = eras.findLastIndex(([, n]) => n < from); return { mac, from, to, parts, ...(to < (this.had[mac] ?? 0) && { more: true as const }), ...(eras.length && { /* A few more, so there is one that both know. */ eras: eras.slice(Math.max(0, at - 5)) }) };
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
    this.stamps(); this.lost = []; this.ends = []; this.stands = []; this.partly = b.more === true; const touched = new Map<string, string>(); for (const p of b.parts) { if (this.accept(p)) touched.set(p.gid, p.kind); if (!known(p.kind)) this.odd = true; }
    this.before = this.seen; this.seen = { ...this.seen, [b.mac]: b.to }; this.store.run("insert into had values(?1,?2) on conflict do update set n=?2", b.mac, b.to);
    // What stands though it wasn't the last is said again, by one that knew both. Or a third Mac, or this other one meanwhile, could choose something else.
    for (const p of this.stands) if (this.store.get<{ val: string }>("select val from part where gid=? and part=?", p.gid, p.part)!.val === p.val) this.stamp(p.gid, p.kind, p.part, p.val); this.stands = [];
    for (const c of new Set(b.parts.flatMap(p => (p.kind === "comment" ? [p.gid] : p.kind === "msg" ? [this.val(p.gid, "made")?.comment as string] : [])))) if (c) { this.goesOn(c, touched); this.spokenOf.add(c); } for (const p of b.parts) if (p.kind === "passed") { const c = (this.val(p.gid, "is") as { comment: string } | null)?.comment; if (c) this.spokenOf.add(c); }
    for (const d of new Set(b.parts.flatMap(p => (p.kind === "board" && p.part === "gone" ? [p.gid] : p.kind === "rev" ? [this.val(p.gid, "made")?.board as string] : [])))) if (d) this.drawnOn(d, touched);
    if (!this.partly) for (const c of this.spokenOf) this.hasWords(c, touched); try { this.settle(touched); this.catchUp(); } finally { this.before = null; } return true;
  }
  /** Something that others waited for is here now, such as what is on a board. Runs inside a change. */
  retry() { this.stamps(); this.settle(new Map()); }
  /** Another Mac has things that this version doesn't know. They are kept, and passed on. */
  get newer(): boolean { return (this.odd ??= this.store.all<{ kind: string }>("select distinct kind from part").some(p => !known(p.kind))); }
  private odd: boolean | null = null;
  /** What an older version kept without knowing it shows now. Runs inside a change. */
  learn() {
    this.aliases();
    // An open version isn't a thing for others, only that it was closed is.
    if ((this.read<number>("rules") ?? 1) < RULES) { const { store } = this; store.run("delete from gid where kind='version' and id in (select design_id||'/'||n from version where closed_at is null)"); const all = store.all<{ gid: string; kind: string }>("select gid, kind from part where kind='version' and part='closed' and val<>'null'"); this.write("rules", RULES); if (all.length) this.settle(new Map(all.map(p => [p.gid, p.kind]))); }
    const knew = this.read<string[]>("kinds"); if (knew?.join() === KINDS.join()) return; if (knew) { const all = this.store.all<{ gid: string; kind: string }>("select distinct gid, kind from part").filter(p => p.kind in THINGS && !knew.includes(p.kind)); if (all.length) this.settle(new Map(all.map(p => [p.gid, p.kind]))); } this.write("kinds", KINDS); }
  /** An address of a project that became one with another still leads there, and with it to the design that had that address there. */
  private aliases() {
    const { store } = this; for (const { gid } of store.all<{ gid: string }>("select gid from same")) { const slug = this.val(gid, "slug"), id = typeof slug === "string" ? this.numberOf("project", gid) : null; if (id !== null && store.get<{ s: string }>("select slug s from project where id=?", id)!.s !== slug) store.run("insert or ignore into once_called values('project',0,?,?)", slug, id); }
    for (const p of store.all<{ gid: string; part: string }>("select gid, part from part where kind='design' and part like 'at %'")) { const d = this.numberOf("design", p.gid); if (d !== null) store.run("insert or ignore into once_called values('design in',0,?,?)", p.part.slice(3), d); }
  }
  /** The boards' contents that something waits for. */
  get wanted(): string[] { return this.store.all<{ why: string }>("select distinct why from waits where why like 'blob %'").map(w => w.why.slice(5)); }

  /** Whatever the person said, its agent here is given, also when it was said or changed where nobody had heard yet that it has the comment. */
  private catchUp() {
    const { store } = this; this.stamps(); this.write("spoken", this.partly ? [...this.spokenOf] : null); if (this.partly) return; for (const g of this.spokenOf) {
      const id = this.numberOf("comment", g), c = id === null ? null : store.get<Comment>("select * from comment where id=?", id); if (id !== null) store.passOn(id); if (id === null || !c?.to_session || this.afar(c.to_session) !== null) continue;
      // Its agent here was told to leave it, and whoever undid that didn't know. So it goes out again, once.
      const passed = hash("passed", g, this.g("session", c.to_session)), was = (part: string) => { const p = store.get<Part & { seen: string }>("select * from part where gid=? and part=?", passed, part); return p && { ...p, seen: JSON.parse(p.seen) } as Part; }, gone = was("gone"), is = was("is"); if (gone?.val === "true" && is && JSON.parse(is.val).told && !after(gone, is)) { store.stillOpen(c); this.stamp(passed, "passed", "gone", "true"); }
      // The words its agent has stay where they were said, so a copy of them that the other Mac had set aside isn't needed. Unless that Mac knew them as they stand here: then what it preferred is still on its way.
      const stamp = (m: number, part: string) => { const p = store.get<Part & { seen: string }>("select p.* from part p join gid g on g.gid=p.gid where g.kind='msg' and g.id=? and p.part=?", String(m), part); return p && { ...p, seen: JSON.parse(p.seen) } as Part | null; }, knew = (copy: number, its: number) => { const a = stamp(copy, "made"), b = stamp(its, "text"); return !!a && !!b && after(a, b); };
      const said = store.messages(id).filter(m => m.who === "you"), read = (m: (typeof said)[number]) => store.get<{ text: string }>("select text from given where msg_id=? and session_id=?", m.id, c.to_session)?.text === m.text; if (store.keepsWords(c)) for (const m of said) if (!read(m) && said.some(o => o.at === m.at && o.text === m.text && read(o) && !knew(m.id, o.id))) store.run("delete from msg where id=?", m.id);
      for (const { of, id: m } of store.catchUp(id)) { const its = this.known("msg", of), gid = its && hash("both", its, JSON.stringify(store.get<{ text: string }>("select text from msg where id=?", m)!.text)); if (gid && !this.heard(gid)) this.know("msg", String(m), gid); }
    }
    this.spokenOf.clear(); this.stamps(); this.write("n", this.n);
  }
  /** A comment that is there has words. If it was thrown away and brought back on several Macs, those can have gone with a deletion that didn't last. */
  private hasWords(comment: string, touched: Map<string, string>) {
    const its = this.parts(comment); if (!its.made || its.gone === true) return; const all = this.store.all<{ gid: string }>("select gid from part where kind='msg' and part='made' and instr(val, ?)>0", comment).filter(m => this.val(m.gid, "text") !== null).map(m => ({ gid: m.gid, gone: this.store.get<{ val: string; mac: string; clock: number }>("select val, mac, clock from part where gid=? and part='gone'", m.gid) }));
    if (!all.length || all.some(m => m.gone?.val !== "true")) return; const last = all.map(m => m.gone!).sort((a, b) => b.clock - a.clock || (a.mac < b.mac ? -1 : 1))[0]!; for (const m of all) if (m.gone!.mac === last.mac) { this.stamp(m.gid, "msg", "gone", "false"); touched.set(m.gid, "msg"); }
  }
  /** One of them had no use for a board any more, such as what stayed behind for a closed version, and the other drew on it before it heard. Then it is there again, with what went with it. */
  private drawnOn(board: string, touched: Map<string, string>) {
    const of = (gid: string, part: string) => { const p = this.store.get<Part & { seen: string }>("select * from part where gid=? and part=?", gid, part); return p ? { ...p, seen: JSON.parse(p.seen) } as Part : null; }, gone = of(board, "gone"); if (gone?.val !== "true") return;
    const revs = this.store.all<{ gid: string }>("select gid from part where kind='rev' and part='made' and instr(val, ?)>0", board).map(r => ({ gid: r.gid, made: of(r.gid, "made")!, gone: of(r.gid, "gone") })).filter(r => JSON.parse(r.made.val).board === board);
    if (!revs.some(r => JSON.parse(r.made.val).hash && r.gone?.val !== "true" && !after(gone, r.made) && !after(r.made, gone))) return;
    this.stamp(board, "board", "gone", "false"); touched.set(board, "board"); for (const r of revs) { if (r.gone?.val === "true" && r.gone.mac === gone.mac) this.stamp(r.gid, "rev", "gone", "false"); touched.set(r.gid, "rev"); }
  }
  /** One of them threw a comment or a message away, and the other went on with it before it heard. Then it is still wanted, as with what is on a board. */
  private goesOn(comment: string, touched: Map<string, string>) {
    const { store } = this, of = (gid: string) => store.all<Part & { seen: string }>("select * from part where gid=?", gid).map((p): Part => ({ ...p, seen: JSON.parse(p.seen) })), end = (ps: Part[]) => ps.find(p => p.part === "gone" && p.val === "true"), once = this.val(comment, "made")?.once, first = once ? hash("msg", "phone", once) : null, /* A phone that only says it again doesn't go on with it. */ apart = (gone: Part) => (p: Part) => !onlySaid(p) && !(p.gid === first && p.part === "made") && !after(gone, p) && !after(p, gone), /* Both threw it away, each knowing what was done with it there. */ known = (p: Part) => this.ends.some(e => (e.gid === comment || e.gid === p.gid) && after(e, p));
    const said = store.all<{ gid: string }>("select gid from part where kind='msg' and part='made' and instr(val, ?)>0", comment).map(m => ({ gid: m.gid, ps: [...of(m.gid), ...this.lost.filter(p => p.gid === m.gid)] })), words = said.map(m => ({ ...m, gone: end(m.ps), ps: m.ps.filter(p => p.part !== "gone") })), its = [...of(comment), ...this.lost.filter(p => p.gid === comment)], gone = end(of(comment)), went = gone ? [...its.filter(p => p.part === "state" || p.part === "about"), ...words.flatMap(m => m.ps)].filter(apart(gone)) : [], back = went.some(p => !known(p));
    if (gone && went.length && !back) { this.stamp(comment, "comment", "gone", "true"); for (const m of words) if (m.gone) this.stamp(m.gid, "msg", "gone", "true"); return; }
    if (back) { this.stamp(comment, "comment", "gone", "false"); touched.set(comment, "comment"); for (const m of words) touched.set(m.gid, "msg"); }
    // Its messages went in the same act, after it.
    for (const { gid, ps, gone: g } of words) if (g && ((back && g.mac === gone!.mac && g.n > gone!.n) || ps.some(apart(g)))) { this.stamp(gid, "msg", "gone", "false"); touched.set(gid, "msg"); }
    if (back || (!gone && this.val(comment, "gone") === false)) for (const d of store.all<{ id: string }>("select g.id from part p join gid g on g.gid=p.gid and g.kind='decision' where p.kind='decision' and p.part='data' and instr(p.val, ?)>0", comment)) if (store.get("select 1 from decision where id=? and kind='delete' and undone is null", Number(d.id))) { store.run("update decision set undone=? where id=?", this.now(), Number(d.id)); this.own.push(["decision", d.id]); }
  }
  /** Whether it is newer than what is here. When neither knew of the other, both Macs choose the same one. */
  private accept(p: Part): boolean {
    this.clock = Math.max(this.clock, p.clock); if (p.design) p.design = this.is(p.design); if (p.project) p.project = this.is(p.project); const r = this.store.get<Part & { seen: string }>("select * from part where gid=? and part=?", p.gid, p.part); if (!r) { this.keep(p); return true; }
    const here: Part = { ...r, seen: JSON.parse(r.seen) }; if (after(p, here)) { this.keep(p); return p.val !== here.val; } if (after(here, p)) return false;
    const wins = p.val !== here.val ? this.wins(p, here) : null, better = wins ?? later({ clock: p.clock, id: p.mac }, { clock: here.clock, id: here.mac }); if (wins !== null && wins !== later({ clock: p.clock, id: p.mac }, { clock: here.clock, id: here.mac })) this.stands.push(better ? p : here); if (p.kind === "comment" || p.kind === "msg") { if (p.part !== "gone") this.lost.push(here, { ...p }); else this.ends.push(...[here, { ...p }].filter(x => x.val === "true")); } const round = p.kind === "comment" && p.val !== here.val ? (p.part === "state" ? this.round(better ? p : here, better ? here : p) : p.part === "about" ? this.all(better ? p : here, better ? here : p) : null) : null; /* What became of two people's choices is known here, and somebody who throws it away elsewhere knows of one of them only. */ if (!round && p.kind === "comment" && p.part === "state" && p.val !== here.val && !onlySaid(p) && !onlySaid(here) && !this.stands.includes(better ? p : here)) this.stands.push(better ? p : here); if (round) { this.keep(round); this.stands.push(round); return true; } if (better) this.keep(p); return better && p.val !== here.val;
  }
  /** One of them gave it to somebody at that moment, and that isn't what stands. The Mac where that was done may have taken the round that stands, and hands it to nobody. So it is a new one, the same on every Mac, and another one for another clash. */
  private round(stands: Part, other: Part): Part | null {
    const s = JSON.parse(stands.val), o = JSON.parse(other.val);
    if (s.state !== "sent" || s.handed_at !== null || s.phone === "first" || !o.asked_at || (s.asked_at === o.asked_at && /* Or both gave it away in the same moment, each to another one. */ this.agentOf(s) === this.agentOf(o))) return null; return { ...stands, val: JSON.stringify({ ...s, asked_at: Math.max(s.asked_at ?? 0, o.asked_at) + 1 + secondOf([stands.val, other.val].sort().join()) }) };
  }
  /** A person chose boards for it on both, and the words of both stay. So it is about all of them. */
  private all(stands: Part, other: Part): Part | null {
    const a = JSON.parse(stands.val) as { id: string }[] | null, b = JSON.parse(other.val) as { id: string }[] | null; if (!a || !b || onlySaid(stands) || onlySaid(other) || which(a) === which(b)) return null;
    return { ...stands, val: JSON.stringify([...a, ...b.filter(y => !a.some(x => x.id === y.id))].sort((x, y) => (x.id < y.id ? -1 : 1))) };
  }
  private agentOf(state: { to_session: unknown }) { return typeof state.to_session === "string" ? this.is(state.to_session) : null; }
  /** Comments that a phone said in two ways. */ private readonly twoWays = new Set<string>();
  /** Both changed it while neither knew. Null: the later one wins. */
  private wins(p: Part, here: Part): boolean | null {
    const a = JSON.parse(p.val), b = JSON.parse(here.val), its = later({ clock: p.clock, id: p.mac }, { clock: here.clock, id: here.mac });
    if (p.kind === "comment" && p.part === "state") { const fresh = (s: any) => s.phone === "new" && isDraft(s), rank = (x: Part, s: any) => (!s.phone || s.undo_to !== null || s.withdrawn !== null ? 3 : fresh(s) ? (onlySaid(x) ? 0 : s.state === "note" ? 3 : 1) : s.phone === "first" && s.state === "sent" && s.handed_at === null ? 2 : 3);
      // Both are still only written down. What a person did with it stands, and of two people's choices the later one.
      if (fresh(a) && fresh(b)) return null;
      // A phone gave the same comment to both. What one of them did with it already counts.
      if (rank(p, a) !== rank(here, b)) return rank(p, a) > rank(here, b); const has = (s: any) => ["sent", "working", "asked", "done"].includes(s.state) && (s.state !== "sent" || s.handed_at !== null); if (a.to_session === b.to_session && [a, b].every(s => (has(s) || s.state === "sent") && s.undo_to === null) && has(a) !== has(b)) return has(a);
      const person = (s: any) => ["note", "waiting", "kept"].includes(s.state) || (s.state === "sent" && s.handed_at === null); return person(a) === person(b) ? null : person(a); }
    // A phone gave it to both, and only one of them had its place.
    if (p.kind === "comment" && p.part === "on" && (a.board_id === null) !== (b.board_id === null) && this.val(this.is(a.board_id ?? b.board_id), "gone") !== true) return a.board_id !== null;
    if (p.kind === "variant" && p.part === "state" && a !== "open" && b !== "open") { this.again.push(p.gid); return a === "taken"; }
    if (p.kind === "variant" && p.part === "state") return a !== "open";
    // A phone that still has an older page open said it in other words to each. Both are kept.
    if (p.kind === "comment" && p.part === "words") { this.twoWays.add(p.gid); return null; }
    // What a person made of it stands over what the phone said.
    if (p.kind === "msg" && p.part === "text") { const c = this.is(String(this.val(p.gid, "made")?.comment ?? "")), one = onlySaid(p) !== onlySaid(here); if (one && !this.twoWays.has(c)) return onlySaid(here); }
    // Two versions that an older build closed under one number, or two people's words in one place: both are kept.
    if ((p.kind === "version" && p.part === "closed" && a && b) || (p.kind === "msg" && p.part === "text")) { this.both.push(its ? here : p); return its; }
    if (p.part === "seen") return a === true; return null;
  }

  private settle(touched: Map<string, string>, before = this.refs()) {
    touched = new Map([...this.met, ...touched]); this.met.clear();
    for (let turn = 0; turn < 20; turn++) {
      this.project(touched); this.store.run("delete from dirty"); for (const [kind, id] of this.own) this.store.run("insert or ignore into dirty values(?,?)", kind, id); this.own = [];
      touched = this.repair(); this.stamps(); if (!touched.size) break;
    }
    this.aliases(); this.told(before);
    this.write("n", this.n);
  }
  /** Every address here, and what it is. `old`: it has another one now, and this still leads there. */
  private refs(): Map<string, Leads> {
    const out = new Map<string, Leads>(), { store } = this; if (!store.get("select 1 from session where id not in (select session_id from afar) limit 1")) return out;
    for (const [kind, sql] of [["project", "select id, slug ref from project"], ["design", "select d.id, p.slug||'/'||d.slug ref from design d join project p on p.id=d.project_id"], ["board", "select b.id, p.slug||'/'||d.slug||'/'||b.slug ref from board b join design d on d.id=b.design_id join project p on p.id=d.project_id"], ["comment", "select c.id, p.slug||'/'||d.slug||'#c'||c.n ref from comment c join design d on d.id=c.design_id join project p on p.id=d.project_id where c.n>0"]] as const)
      for (const r of store.all<{ id: number; ref: string }>(sql)) if (!r.ref.includes("~")) out.set(r.ref, [kind, r.id]);
    const old = (ref: string, kind: Leads[0], id: number) => { if (!ref.includes("~")) out.set(ref, [kind, id, true]); };
    for (const r of store.all<{ ref: string; id: number }>("select o.slug ref, min(o.id) id from once_called o join project p on p.id=o.id where o.kind='project' group by o.slug")) if (!out.has(r.ref)) old(r.ref, "project", r.id);
    for (const r of store.all<{ ref: string; id: number }>("select p.slug||'/'||d.slug||'/'||m.slug ref, m.board_id id from moved m join board b on b.id=m.board_id and b.design_id<>m.design_id join design d on d.id=m.design_id join project p on p.id=d.project_id")) { const had = out.get(r.ref); if (!had || store.head(had[1]).hash === null) old(r.ref, "board", r.id); }
    for (const r of store.all<{ ref: string; id: number }>("select p.slug||'/'||d.slug||'#c'||m.n ref, m.comment_id id from moved_comment m join comment c on c.id=m.comment_id join design d on d.id=m.design_id join project p on p.id=d.project_id")) if (!out.has(r.ref)) old(r.ref, "comment", r.id);
    return out;
  }
  /** Where something has another address now, the agents that worked on it here still know the one before. */
  private told(before: ReturnType<Shared["refs"]>) {
    const leads = this.refs(), now = new Map([...leads].flatMap(([ref, [kind, id, old]]) => (old ? [] : [[`${kind} ${id}`, ref] as const]))); for (const [ref, [kind, was, old]] of before) { let id = was; for (let to; (to = this.went.get(`${kind} ${id}`)) !== undefined; ) id = to; const at = now.get(`${kind} ${id}`); if (old && leads.get(ref)?.[1] === id) continue; if (at !== undefined && at !== ref && (kind !== "project" || id === was /* An old address of one that went into another leads to each design that was there. */)) this.store.remember(ref, kind, id); } this.went.clear();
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
        if (kind === "version") { for (const g of gids) { const d = this.numberOf("design", String(this.val(g, "made")?.design)); if (d === null || this.val(g, "closed") === null) { if (this.val(g, "closed") !== null) next.set(g, kind); continue; } this.changed.add(d); this.note(events, d, ""); if (!waiting.has(g)) more = true; } continue; }
        if (kind === "rev") { const by = Map.groupBy(gids, g => this.val(g, "made")?.board as string | undefined); for (const [board, revs] of by) { let id: number; try { if (!board) throw new Missing("made"); id = this.l("board", board); } catch (e) { for (const g of revs) next.set(g, kind); continue; } if (this.land(id, revs, (g, why) => { next.set(g, kind); if (why) wait(g, kind, why); }) || revs.some(g => !waiting.has(g))) { more = true; this.note(events, this.store.get<{ d: number }>("select design_id d from board where id=?", id)?.d, `board ${id}`); } } continue; }
        for (const gid of gids) {
          const p = this.parts(gid), name = this.nameOf(kind, p); if (name && name !== gid && this.val(name, "is") !== null) continue; // Of the one that this one was put together with.
          const is = this.is(gid); if (is !== gid) continue; let id = store.get<{ id: string }>("select id from gid where gid=? and kind=?", is, kind)?.id ?? null; if (id !== null && !this.row(kind, id)) { store.run("delete from gid where kind=? and id=?", kind, id); id = null; } // It was thrown away here.
          if (kind === "session" && typeof p.now === "string" && this.is(p.now) !== gid) { for (const [g, k] of this.oneAgent(gid, this.is(p.now), id)) next.set(g, k); more = true; continue; }
          if (p.gone === true && kind === "session" && id !== null && store.get("select 1 from comment where to_session=?1 union select 1 from page where to_session=?1", Number(id))) { next.set(gid, kind); continue; } // An agent only goes because it is another one, and which one hasn't come yet. What it was given goes along then.
          if (p.gone === true) { if (id !== null) { this.note(events, this.designOf(kind, id), ""); this.drop(kind, id); more = true; } continue; }
          if (kind === "project" && p.only && !p.made) continue; // It stays on another Mac, and nothing else is known of it.
          if (THINGS[kind].needs.some(n => p[n] === undefined)) { next.set(gid, kind); if (id !== null) this.standing(kind, gid, id); continue; }
          this.soften = false;
          try {
            if ((kind === "board" || kind === "comment") && id !== null) this.note(events, this.designOf(kind, id), ""); /* Where it leaves changes too: the versions there may have it. */ const at = THINGS[kind].put(p, id, this, gid); this.know(kind, at, gid); store.run("delete from stood where gid=?", gid); if (this.soften) this.standing(kind, gid, at); if (kind === "comment" && p.on.board_id && this.known("board", store.get<{ b: number }>("select board_id b from comment where id=?", Number(at))!.b) !== this.is(p.on.board_id)) this.own.push(["comment", at]); if (p.gone === false && id === null) for (const [g, k] of this.below(gid, true)) { const on = store.get<{ id: string }>("select id from gid where gid=?", g); if (!on || /* Who still has to hear that it isn't theirs any more was noted for the number it had. */ k === "passed" || (k in THINGS && !this.row(k as Kind, on.id))) next.set(g, k); } // It is back, with everything on it. What went with it may still have the number it had.
            if (!waiting.has(gid) || id === null) more = true; if (this.soften) next.set(gid, kind); this.note(events, this.designOf(kind, at), kind === "comment" ? `comment ${at}` : kind === "msg" ? `comment ${store.get<{ c: number }>("select comment_id c from msg where id=?", Number(at))!.c}` : kind === "page" ? `page ${at}` : kind === "called" ? `page ${at.split("/")[0]}` : kind === "passed" ? `comment ${at.split("/")[0]}` : "");
          } catch (e) { if (!(e instanceof Missing)) throw e; next.set(gid, kind); wait(gid, kind, e.gid); if (id !== null) this.standing(kind, gid, id); }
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
  /** What is known of it can't take its place yet. How it stands here until then is no change, whatever else is changed on it. */
  private standing(kind: Kind, gid: string, id: string) {
    const r = this.row(kind, id), old = this.old(gid); if (r) for (const [part, v] of Object.entries(THINGS[kind].read(r, this))) if (old[part] !== undefined && JSON.stringify(v ?? null) !== old[part]) this.store.run("insert or replace into stood values(?,?,?)", gid, part, stands(v));
  }
  /** It was thrown away together with what it was on. A revision that is gone itself goes here too. */
  private over(kind: Kind, gid: string): boolean {
    const gone = (g: unknown) => typeof g === "string" && this.val(this.is(g), "gone") === true; if (kind === "rev" && this.val(gid, "gone") === true) { const id = this.store.get<{ id: string }>("select id from gid where gid=? and kind='rev'", gid)?.id; if (id) this.drop("rev", id); return true; }
    if (gone(gid)) return false; const p = this.parts(gid), v = p.made ?? p.is ?? {}; return gone(v.board) || gone(v.board_id) || gone(v.design) || gone(v.comment) || gone(p.on?.design_id) || gone(p.in);
  }
  private note(events: Map<number, Set<string>>, design: number | null | undefined, what: string) { if (!design) return; if (!events.has(design)) events.set(design, new Set()); if (what) events.get(design)!.add(what); }
  private designOf(kind: Kind, id: string): number | null { const r = this.row(kind, id); return r && THINGS[kind].design(r, this); }
  /** Of a board that is only what a move left for the closed versions, the board itself. */
  leftOf(gid: unknown): number | null { const of = typeof gid === "string" ? this.val(this.is(gid), "made")?.of : null; return typeof of === "string" ? this.numberOf("board", of) : null; }
  /** What was said on it goes to the board itself. It was said before all of the move was here. */
  private bySelf(left: number, board: number): number[] { const ids = this.store.all<{ id: number }>("select id from comment where board_id=? and boards is null", left).map(c => c.id); this.store.run("update decision set board_id=? where board_id=?", board, left); for (const id of ids) this.store.run("update comment set board_id=?, rev=? where id=?", board, this.store.head(board).rev, id); return ids; }
  private drop(kind: Kind, id: string) {
    if (kind === "board") { const of = this.leftOf(this.known("board", id)); if (of !== null) for (const c of this.bySelf(Number(id), of)) this.own.push(["comment", String(c)]); }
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
    // Its version, who drew it, or that it was seen. Who drew it may come later than what they drew.
    const unsigned = new Map<string, string>(), by = (n: Node) => { this.soften = false; const s = this.soft("session", n.by); if (this.soften) unsigned.set(n.gid, String(n.by)); return s; }, sign = () => { for (const [g, s] of unsigned) wait(g, s); };
    for (const g of known) { const n = this.node(g); store.run("update rev set version=?, session_id=? where board_id=? and rev=?", n.v, by(n), board, number.get(g)!); }
    for (let more = true; more; ) { more = false; const left: Node[] = []; for (const n of rest) if (n.up.every(u => all.has(u))) { all.set(n.gid, n); fresh.push(n); more = true; } else left.push(n); rest = left; }
    for (const n of rest) wait(n.gid, null); if (!fresh.length) { if (known.length) this.sawBoth(board, all, number); sign(); return false; }
    const was = store.head(board), { n, clock } = this, owned = this.own.length; store.db.exec("savepoint land");
    try {
      let at = rows.at(-1)?.rev ?? 0; const add = (x: Node) => { number.set(x.gid, ++at); this.know("rev", `${board}/${at}`, x.gid); store.run("insert into rev values(?,?,?,?,?,null,?)", board, at, x.v, by(x), x.hash, x.at); };
      for (const x of fresh) add(x); let heads = this.heads(all);
      while (heads.length > 1) { const m = this.merge(board, all, heads[0]!, heads[1]!, number, add); all.set(m.gid, m); heads = this.heads(all); }
      const head = heads[0]!; if (head.hash) this.has(head.hash); store.follow(board, at, head.hash, was); store.db.exec("release land");
    } catch (e) {
      store.db.exec("rollback to land; release land"); this.n = n; this.clock = clock; this.own.length = owned; store.follow(board, was.rev, was.hash, was); if (!(e instanceof Missing)) throw e; for (const x of fresh) wait(x.gid, e.gid); return false;
    }
    this.sawBoth(board, all, number); sign(); return true;
  }
  private has(hash: string) { if (!this.store.get("select 1 from blob where hash=?", hash)) throw new Missing(`blob ${hash}`); }
  private heads(all: Map<string, Node>): Node[] { const below = new Set([...all.values()].flatMap(n => n.up)); return [...all.values()].filter(n => !below.has(n.gid)).sort((a, b) => (a.gid < b.gid ? -1 : 1)); }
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
    // Who drew each comes with it, or a little later.
    for (const n of [a, b]) if (this.val(n.gid, "made")?.signed && this.val(n.gid, "by") === null) throw new Missing(n.gid);
    // One of them removed it, and the other went on with it: then it is still wanted.
    let put: string | null = null, beside: Beside[] = []; if (a.hash && b.hash) ({ html: put, beside } = base?.hash ? join(html(base), side(a), side(b)) : whole(side(a), side(b))); else if (a.hash || b.hash) put = html(a.hash ? a : b);
    const by = !a.hash ? b.by : !b.hash ? a.by : top.by, m: Node = { gid, up, hash: put === null ? null : store.putBlob(put), at: Math.max(a.at, b.at), clock: Math.max(a.clock, b.clock), by, v: Math.max(a.v, b.v) }; add(m);
    const boardGid = this.g("board", board)!; this.stamp(gid, "rev", "made", JSON.stringify({ board: boardGid, up, hash: m.hash, at: m.at, clock: m.clock, ...(m.by !== null && { signed: true }) })); this.stamp(gid, "rev", "v", JSON.stringify(m.v)); this.stamp(gid, "rev", "by", JSON.stringify(m.by));
    for (const x of beside) {
      const drew = all.get(x.of)?.by ?? null; this.soften = false; const from = this.soft("session", drew); if (this.soften) throw new Missing(String(drew));
      const other = store.putBlob(x.html), v = hash("beside", gid, x.el ?? ""); if (this.store.get("select 1 from part where gid=?", v) || store.get("select 1 from variant where board_id=? and state='open' and hash=? and el is ?", board, other, x.el)) continue;
      const id = store.run("insert into variant(id,op,board_id,el,base,head,session_id,hash,edits,state,at) values(?,null,?,?,?,?,?,?,?,'open',?)", store.fresh("variant"), board, x.el, base ? number.get(base.gid)! : 0, number.get(gid)!, from, other, x.edits && JSON.stringify(x.edits), m.at); this.know("variant", String(id), v); this.own.push(["variant", String(id)]);
    }
    return m;
  }

  /* ---- two that want the same address, or are the same ---- */

  /** What belongs to something, or names it, by any of the names it had. `deep`: and what belongs to that. */
  private below(gid: string, deep = false): Map<string, string> {
    const out = new Map<string, string>(), names = this.store.all<{ gid: string }>("select gid from same").map(x => x.gid).filter(g => this.is(g) === this.is(gid)), go = [...new Set([gid, ...names])]; for (let g = go.pop(); g; g = go.pop()) for (const p of this.store.all<{ gid: string; kind: string }>("select distinct gid, kind from part where kind<>'same' and instr(val, ?)>0", g)) if (p.gid !== gid && !out.has(p.gid) && p.kind in THINGS && this.is(p.gid) === p.gid) { out.set(p.gid, p.kind); if (deep && ["design", "board", "comment"].includes(p.kind)) go.push(p.gid); }
    return out;
  }
  /** When something was made, also when only that it is the same as another is known of it. */
  private age(gid: string): number { const at = Number(this.val(gid, "made")?.at); if (at) return at; for (const p of this.store.all<{ val: string }>("select val from part where kind='same' and instr(val, ?)>0", gid)) { const s = JSON.parse(p.val) as { of: string; to: string; at?: [number, number] }; if (s.at) return s.at[s.of === gid ? 0 : 1]; } return 0; }
  /** Everything of one goes to the other. Returns what has to be put in place again. */
  private fold(kind: Kind, of: string, to: string): Map<string, string> {
    // However many turn out to be one, and in whatever order, they go by the oldest.
    const out = new Map<string, string>(), { store } = this; if (!of || !to) return out; const two = [this.is(of), this.is(to)].map(gid => ({ gid, at: this.age(gid) })).sort(byAge), L = two[1]!.gid, W = two[0]!.gid; if (L === W) return out; store.run("insert or replace into same values(?,?)", L, W);
    // What is known of one is of both from now on, such as the versions of a design, whether either is here yet or not.
    if (kind === "design" || kind === "project") store.run(`update part set ${kind}=?1 where ${kind}=?2`, W, L);
    const here = (gid: string) => { const id = store.get<{ id: string }>("select id from gid where gid=? and kind=?", gid, kind)?.id; if (id === undefined || this.row(kind, id)) return id; store.run("delete from gid where kind=? and id=?", kind, id); /* It was thrown away here. */ return undefined; }, l = here(L), w = here(W); if (l === undefined) return out;
    if (w === undefined) { store.run("update gid set gid=? where gid=?", W, L); if (kind === "project") this.stays(Number(l), Number(l), W); if (kind === "design") this.changed.add(Number(l)); out.set(W, kind); return out; } // The other one isn't here yet, and takes this one's place.
    this.went.set(`${kind} ${l}`, Number(w));
    if (kind !== "project") for (const [g, k] of this.below(L)) out.set(g, k);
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
        store.run("delete from gid where kind='rev' and id like ?", `${b}/%`); store.run("delete from rev where board_id=?", b); for (const t of ["mark", "seen", "page", "called_off", "left_out"]) store.run(`delete from ${t} where board_id=?`, b); store.run("delete from tidy where kind='board' and id=?", b); store.run("delete from board where id=?", b); for (const t of ["knew", "named"]) store.run(`update or ignore ${t} set id=? where kind='board' and id=?`, Number(w), b); store.unknow("board", b);
      } else store.run("update board set design_id=?, slug='~' || id || '-' || slug where id=?", Number(w), b);
      if (kind === "design") {
        store.run("update or replace once_called set id=? where kind in ('design','design in') and id=?", Number(w), d); store.run("delete from held where design_id=?", d); store.run("delete from gid where kind='version' and id like ?", `${d}/%`); store.run("update comment set design_id=?, n=-id-1000000 where design_id=?", Number(w), d); for (const t of ["version", "visit", "moved", "moved_comment", "left_out"]) store.run(`delete from ${t} where design_id=?`, d); store.run("delete from tidy where kind='design' and id=?", d); store.run("delete from design where id=?", d); }
    }
    for (const t of ["knew", "named"]) { store.run(`update or ignore ${t} set id=? where kind=? and id=?`, Number(w), kind, Number(l)); } store.run("delete from gid where kind=? and id=?", kind, l); out.set(W, kind); return out;
  }
  /** What was said of the first agent is of the second. Returns what has to be put in place again. */
  private oneAgent(of: string, to: string, id: string | null): Map<string, string> {
    const { store } = this; store.run("insert or replace into same values(?,?)", of, to); const w = store.get<{ id: string }>("select id from gid where gid=? and kind='session'", to)?.id;
    if (id !== null && w === undefined) store.run("update gid set gid=? where gid=?", to, of); else if (id !== null) { store.isAlso(Number(id), Number(w)); store.run("delete from afar where session_id=?", Number(id)); this.drop("session", id); }
    return new Map([[to, "session"], ...store.all<{ gid: string; kind: string }>("select distinct gid, kind from part where instr(val, ?)>0 and part<>'now'", of).filter(p => p.kind in THINGS && this.is(p.gid) === p.gid).map(p => [p.gid, p.kind] as const)]);
  }
  /** If one of the two was only for its own Mac, what became of them is, too. */
  private stays(of: number, to: number, gid: string) {
    const on = this.store.get<{ seen: string }>("select seen from only_on where project_id=?", of); this.cut = null; if (!on) return;
    if (of !== to) { this.store.run("insert or ignore into only_on values(?,?)", to, on.seen); this.store.run("delete from only_on where project_id=?", of); } if (this.val(gid, "only") !== true) this.stamp(gid, "project", "only", "true");
  }
  /** Says to all Macs that these two are one. */
  private same(kind: Kind, of: string, to: string, out: Map<string, string>) { if (!of || !to || of === to) throw new Error(`These can't be one: ${kind} ${of} and ${to}.`); const gid = hash("same", of, to); this.stamp(gid, "same", "is", JSON.stringify({ kind, of, to, at: [this.age(of), this.age(to)] })); const its = kind === "project" ? this.val(of, "slug") : null; if (kind === "project") for (const d of this.store.all<{ id: number }>("select id from design where project_id=?", this.numberOf("project", of) ?? 0)) { const g = this.g("design", d.id)!, slug = this.val(g, "slug"); if (typeof slug === "string" && typeof its === "string") this.stamp(g, "design", `at ${its}/${slug}`, "true"); } const noted = this.store.all<{ kind: string; id: string }>("select kind, id from dirty"); for (const [g, k] of this.fold(kind, of, to)) out.set(g, k); this.store.run("delete from dirty"); for (const x of noted) this.store.run("insert into dirty values(?,?)", x.kind, x.id); }
  /**
   * The closed versions of a design, one after the other as they were closed, on whichever Mac, and the open one after them. A number
   * says no more than that place. What was in a version was written down when it was closed, so it stays that, also when a change to
   * one of its boards comes later.
   */
  private versions(design: number) {
    const { store } = this, g = this.known("design", design), were = this.read<number[]>("short") ?? [], short = (is: boolean) => { if (is !== were.includes(design)) this.write("short", is ? [...were, design] : were.filter(d => d !== design)); }; if (!g || !store.get("select 1 from design where id=?", design)) { short(false); return; } type Row = { n: number; name: string | null; from_n: number | null; at: number; closed_at: number | null };
    const parts = new Map<string, Parts>(); for (const p of store.all<{ gid: string; part: string; val: string }>("select gid, part, val from part where kind='version' and design=?", g)) parts.set(p.gid, { ...parts.get(p.gid), [p.part]: JSON.parse(p.val) });
    const all = [...parts].filter(([, p]) => p.made && p.closed && p.gone !== true).map(([gid, p]) => ({ gid, ...p, turn: Number(p.made.turn ?? p.closed.at) }) as { gid: string; made: any; closed: any; turn: number }).sort((a, b) => a.turn - b.turn || (a.gid < b.gid ? -1 : 1)), at = new Map(all.map((v, i) => [v.gid, i + 1]));
    const has = store.all<Row>("select n, name, from_n, at, closed_at from version where design_id=? order by n", design), open = has.find(v => v.closed_at === null) ?? { n: 0, name: null, from_n: null, at: all.at(-1)?.closed.at ?? Date.now(), closed_at: null }, from = (x: unknown) => (typeof x === "string" ? at.get(x) ?? null : (x as number | null) ?? null);
    const want: Row[] = [...all.map((v, i) => ({ n: i + 1, name: v.closed.name, from_n: from(v.made.from), at: v.made.at, closed_at: v.closed.at })), { ...open, n: all.length + 1, from_n: from(this.val(g, "from")) }];
    if (JSON.stringify(want) !== JSON.stringify(has) || all.some((v, i) => this.known("version", `${design}/${i + 1}`) !== v.gid)) {
      store.run("delete from version where design_id=?", design); store.run("delete from held where design_id=?", design); store.run("delete from gid where kind='version' and id like ?", `${design}/%`); for (const v of want) store.run("insert into version(design_id,n,name,from_n,at,closed_at) values(?,?,?,?,?,?)", design, v.n, v.name, v.from_n, v.at, v.closed_at); for (const [gid, n] of at) this.know("version", `${design}/${n}`, gid);
    }
    let some = false; const said = (xs: (readonly [unknown, unknown])[]) => xs.map(x => x.join("/")).sort().join(); for (const [i, v] of all.entries()) {
      const its = (v.closed.holds as [string, string][]).map(([b, r]) => [this.soft("board", b), this.rev(r)] as const), /* Two boards of a version are never shown as one. */ used = new Set(its.map(([b]) => b)), holds = its.map(([b, r]) => this.asLeft(design, b, r, used)); if (holds.some(([b, r], i) => (!b || !r) && !v.closed.holds[i].some((g: unknown) => this.val(this.is(String(g)), "gone") === true))) some = true; if (holds.some(([b, r]) => !b || !r) || said(holds) === said(store.boards(design, i + 1).map(b => [b.id, b.rev] as const))) continue;
      store.run("delete from held where design_id=? and n=?", design, i + 1); for (const [b, r] of holds.length ? holds : [[0, 0]]) store.run("insert or replace into held values(?,?,?,?)", design, i + 1, b, r);
    }
    // Something that one of them shows isn't here yet, and by the time it comes it may be on a board that is in another design.
    short(some);
  }
  /** A board that was moved to another design left a copy behind for the versions it was in. */
  private asLeft(design: number, board: number | null, rev: number | null, used: Set<number | null>): readonly [number | null, number | null] {
    const { store } = this; if (!board || !rev || /* It is there itself, also when it has been away since. */ store.get("select 1 from board where id=? and design_id=?", board, design)) return [board, rev];
    const left = store.all<{ id: number; r: number }>("select b.id, max(r.rev) r from board b join rev r on r.board_id=b.id where b.design_id=? and r.hash=? group by b.id", design, store.hashAt(board, rev)).filter(b => store.get("select 1 from rev where board_id=? and hash is null", b.id)).map(b => { const gid = this.known("board", b.id) ?? "", of = this.val(gid, "made")?.of; return { ...b, gid, of: typeof of === "string" ? this.is(of) : null }; }).sort((a, b) => (a.gid < b.gid ? -1 : 1)), its = this.known("board", board), copy = left.find(b => b.of === its && !used.has(b.id)) ?? left.find(b => b.of === null && !used.has(b.id)); if (copy) { used.add(copy.id); return [copy.id, copy.r]; }
    return [board, rev];
  }
  private repair(): Map<string, string> {
    const { store } = this, out = new Map<string, string>(), about = (kind: Kind, id: number) => { const gid = this.g(kind, id)!, made = this.val(gid, "made") ?? {}; return { id, gid, at: Number(made.at) || 0, mac: String(made.mac ?? "") }; };
    // The same repository is the same project.
    for (const [origin, ps] of Map.groupBy(store.all<{ project_id: number; origin: string }>("select project_id, origin from repo where origin is not null"), r => r.origin)) if (ps.length > 1 && origin) { const [first, ...rest] = ps.map(p => about("project", p.project_id)).sort(byAge); for (const p of rest) this.same("project", p.gid, first!.gid, out); return out; }
    for (const kind of ["project", "design", "board"] as const) for (const r of store.all<Row>(`select * from ${kind} where slug like '~%' order by id`)) {
      const x = about(kind, r.id), want = this.val(x.gid, "slug") as string, scope = kind === "project" ? 0 : kind === "design" ? r.project_id : r.design_id, within = kind === "project" ? "?=0" : kind === "design" ? "project_id=?" : "design_id=?", taken = (s: string) => store.get<Row>(`select * from ${kind} where ${within} and slug=? and id<>?`, scope, s, r.id), had = taken(want); if (!want) continue;
      if (!had) { store.run(`update ${kind} set slug=? where id=?`, want, r.id); continue; } const y = about(kind, had.id), left = (z: typeof x) => (kind === "board" && !!this.val(z.gid, "made")?.of && store.head(z.id).hash === null ? 1 : 0), [first, second] = [x, y].sort((a, b) => /* What only versions show keeps no address from one that is there. */ left(a) - left(b) || byAge(a, b)) as [typeof x, typeof y];
      if (kind === "board" ? !this.wasMoved(x.id, x.gid) && !this.wasMoved(y.id, y.gid) : kind === "design" && this.val(x.gid, "like") !== null && this.val(x.gid, "like") === this.val(y.gid, "like")) { this.same(kind, second.gid, first.gid, out); return out; }
      const name = second === x ? r.name : had.name, mac = kind === "board" ? "" : second.mac || "other Mac", base = `${want}-${slugOf(mac) || "2"}`; let slug = base; for (let i = 2; taken(slug); i++) slug = `${base}-${i}`;
      store.run(`update ${kind} set slug=?, name=? where id=?`, slug, mac && kind === "design" ? `${name} · ${mac}` : name, second.id); if (second === y) store.run(`update ${kind} set slug=? where id=?`, want, x.id); store.run("insert or ignore into once_called values(?,?,?,?)", kind, scope, want, second.id);
    }
    for (const c of store.all<{ id: number; design_id: number }>("select id, design_id from comment where n<=0 order by design_id, n desc")) {
      const x = about("comment", c.id), want = this.val(x.gid, "n") as number, had = store.get<{ id: number }>("select id from comment where design_id=? and n=? and id<>?", c.design_id, want, c.id); let loser = x;
      if (had) { const y = about("comment", had.id); loser = [x, y].sort(byAge)[1]!; const n = store.nextComment(c.design_id); store.run("update comment set n=? where id=?", n, loser.id); store.run("update design set next_comment=? where id=?", n + 1, c.design_id); store.run("insert or ignore into once_called values('comment',?,?,?)", c.design_id, String(want), loser.id); }
      if (!had || loser !== x) store.run("update comment set n=? where id=?", want, c.id); store.run("update design set next_comment=max(next_comment,?) where id=?", want + 1, c.design_id);
    }
    // Something was said about a board on one Mac while it was moved on another: it goes along, once all that the other one says is here.
    if (!this.partly) { for (const b of store.all<{ id: number }>("select distinct b.id from comment c join board b on b.id=c.board_id join rev r on r.board_id=b.id where r.hash is null")) { const of = store.head(b.id).hash === null ? this.leftOf(this.known("board", b.id)) : null; if (of !== null) this.bySelf(b.id, of); } store.astray(); this.rejoin(); }
    for (const p of new Map(this.both.splice(0).map(p => [`${p.gid} ${p.val}`, p])).values()) {
      const gid = hash("both", p.gid, p.val), val = JSON.parse(p.val); if (this.heard(gid) || store.get("select 1 from gid where gid=?", gid)) continue; const made = this.val(p.gid, "made"); if (!made) continue;
      if (p.kind === "version") { this.stamp(gid, "version", "made", JSON.stringify({ ...made, turn: val.at }), p.clock); this.stamp(gid, "version", "closed", p.val, p.clock); store.run("update part set design=(select design from part where gid=?1 limit 1), project=(select project from part where gid=?1 limit 1) where gid=?2", p.gid, gid); const d = this.numberOf("design", made.design); if (d !== null) this.changed.add(d); continue; }
      const m = store.get<Row>("select m.* from msg m join gid g on g.kind='msg' and cast(g.id as integer)=m.id where g.gid=?", p.gid); if (!m) continue; const id = store.fresh("msg"); this.know("msg", String(id), gid); store.run("insert into msg(id,comment_id,who,text,options,at) values(?,?,?,?,?,?)", id, m.comment_id, m.who, val, m.options, m.at);
    }
    for (const d of new Set([...this.changed, ...(this.read<number[]>("short") ?? [])])) this.versions(d);
    this.changed.clear();
    // One took it and the other didn't, so it is open again: what isn't on the board now can be chosen once more.
    for (const gid of new Set(this.again.splice(0))) {
      const id = store.get<{ id: string }>("select id from gid where gid=? and kind='variant'", gid)?.id, v = id && store.get<Row>("select * from variant where id=?", Number(id)), next = hash("again", gid); if (!v || store.get("select 1 from gid where gid=?", next)) continue;
      const head = store.head(v.board_id), old = store.hashAt(v.board_id, v.head); if (!old || head.hash === null || old === head.hash) continue; const then = index(store.blob(old), 1), i = v.el === null ? undefined : then.byId.get(v.el), j = v.el === null ? undefined : head.doc.byId.get(v.el); let html = then.html, edits: Edit[] | null = null, el: string | null = null;
      if (i !== undefined && j !== undefined) { const a = then.nodes[i]!, b = head.doc.nodes[j]!; el = v.el; edits = [{ el: el!, html: then.html.slice(a.start, a.end) }]; html = head.doc.html.slice(0, b.start) + edits[0]!.html + head.doc.html.slice(b.end); }
      if (html === head.doc.html) continue; const by = store.get<{ s: number | null }>("select session_id s from rev where board_id=? and rev=?", v.board_id, v.head)?.s ?? null, at = store.run("insert into variant(id,op,board_id,el,base,head,session_id,hash,edits,state,at) values(?,null,?,?,?,?,?,?,?,'open',?)", store.fresh("variant"), v.board_id, el, v.head, head.rev, by, store.putBlob(html), edits && JSON.stringify(edits), v.at); this.know("variant", String(at), next);
    }
    return out;
  }
  private wasMoved(id: number, gid: string) { const made = this.val(gid, "made"); return !!made?.moved || !!made?.of /* It is what one that was moved left behind. */ || (typeof made?.in === "string" && this.is(made.in) !== this.is(String(this.val(gid, "in")))) || !!this.store.get("select 1 from moved where board_id=?", id); }
  /** The person says that two projects are the same one. Both are here, by their numbers. Runs inside a change. */
  isSame(a: number, b: number) { this.stamps(); const before = this.refs(), two = [a, b].flatMap(id => { const gid = this.g("project", id); return gid ? [{ gid, at: Number(this.val(gid, "made")?.at) || 0 }] : []; }).sort(byAge); if (two.length < 2 || two[0]!.gid === two[1]!.gid) return; const [first, second] = two, out = new Map<string, string>(); this.same("project", second!.gid, first!.gid, out); this.settle(out, before); }
}
