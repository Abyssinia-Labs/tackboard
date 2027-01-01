/**
 * One group of devices, and the lines they have open. It passes on what it can't read, and keeps what is for a device that
 * isn't here until that device has it. It doesn't know where it runs: worker.ts puts it on Cloudflare, and the tests don't.
 */
import { fromText, join, random, sha256, toText } from "../src/wire/bytes";
import { Bucket, CLOSED, type FromRelay, HEAD, type Here, ID, KIND, LIMITS, MACS, type Member, PROTOCOL, SILENT, SORT, type ToRelay, type ToRelayFromMac, VERSION, type Why, frame } from "../src/wire/relay";

/** What is known about a line. It is kept with the line, so it is still there when this was asleep. */
export type Tag = { line: string; device: string; lead: boolean; /** Until when it may stay. */ until: number | null; since: number; /** What stands for its address today, for one that leads. */ from?: string; /** How far into its box it was sent. */ at?: number; /** It still has to ask for the rest. */ more?: boolean };
export type Line = { tag: Tag | null; send(data: string | Uint8Array): void; close(code: number, why: string): void; /** When it last said that it is there. */ heard(): number };
export type Place = { sql<T>(q: string, ...a: (string | number | Uint8Array | null)[]): T[]; /** Forgets all of it. */ wipe(): Promise<void>; lines(): Line[]; wake(at: number): Promise<void>; now(): number;
  /** Whether this much more may be left here: by that address today, and by everybody. And how much this group holds. */
  may(from: string, bytes: number, n: number): Promise<Extract<Why, "day" | "all"> | null>; holds(bytes: number): void };
export class Refused extends Error { constructor(readonly code: number, why: string) { super(why); } }

type Row = { id: string; hash: string; lead: number; until: number | null; last: number; /** Which of those that lead added it. */ by: string | null; gen: number };
type Boxed = { n: number; dest: string; who: string; id: string; sort: number; at: number; size: number };
const DAY = 86400_000, SCHEMA = [
  "create table member(id text primary key, hash text not null, lead integer not null, until integer, last integer not null) without rowid",
  "create table mail(n integer primary key, id text not null, who text not null, dest text not null, at integer not null, body blob not null, unique(who, id))",
];
/** Since there can be more than one Mac. Groups from before get these when somebody comes in. */
const MORE = [
  "alter table member add column by text", "alter table member add column gen integer not null default 0",
  "update member set by=(select id from member where lead=1) where lead=0",
  // The size stands before the body, so adding up what is here doesn't read all of it. No other index: each would count as one more row written.
  "create table box(dest text not null, n integer not null, who text not null, id text not null, sort integer not null, at integer not null, size integer not null, body blob not null, primary key(dest, n)) without rowid",
  "create table claim(key text primary key, who text not null, val text not null, at integer not null) without rowid",
  "create table gone(id text primary key, at integer not null) without rowid",
];
export const TABLES = ["member", "mail", "box", "claim", "gone"];
const place = (n: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, n); return b; };
const isId = (s: unknown): s is string => fromText(s, ID) !== null, isHash = (s: unknown): s is string => fromText(s, 32) !== null;

export class Group {
  private buckets = new WeakMap<Line, { n: Bucket; bytes: Bucket }>();
  /** What a line was told it may still leave. Gone when this sleeps, and then it has to ask again. */ private room = new WeakMap<Line, { bytes: number; n: number }>();
  /** What is in the boxes, without what it is. Read once each time this wakes up, because reading rows costs too. */ private index: Map<string, Boxed> | null = null;
  /** When this is to be woken, as far as it remembers. */ private due: number | null = null;
  constructor(private at: Place) {}
  /** Nothing is written for a group that was never made, so asking for one costs nothing. */
  private get there(): boolean { return this.has("member"); }
  private grow() { if (!this.has("gone")) for (const q of MORE) this.at.sql(q); }
  private has(table: string): boolean { return this.at.sql("select 1 from sqlite_master where type='table' and name=?", table).length > 0; }
  private members = () => this.at.sql<Row>("select * from member");
  private open = () => this.at.lines().filter(l => l.tag);
  private say = (l: Line, m: FromRelay) => { try { l.send(JSON.stringify(m)); } catch {} };
  /** Those that lead reach everybody, and everybody reaches those that lead. */
  private reach = (a: Tag, b: Tag) => a.line !== b.line && (a.lead || b.lead);
  private spent = (t: Tag, now: number) => t.until !== null && t.until <= now;
  /** A line whose device went to sleep stays open for a while. */
  private silent = (l: Line, now: number) => now - Math.max(l.heard(), l.tag!.since) > SILENT;

  /** Who is calling. Throws `Refused` when they aren't in this group. */
  async admit(protocols: string | null): Promise<Tag> {
    const [name, said, more] = (protocols ?? "").split(",").map(s => s.trim()), [how, id, token, rest] = (said ?? "").split("."), key = fromText(token, 32), now = this.at.now();
    if (name !== PROTOCOL) throw new Refused(CLOSED.old, "Another version");
    if (more !== undefined || rest !== undefined || !isId(id) || !key || (how !== "new" && how !== "in")) throw new Refused(CLOSED.bad, "Not understood");
    const hash = toText(await sha256(key));
    if (!this.there) {
      if (how !== "new") throw new Refused(CLOSED.ended, "No such group");
      for (const q of SCHEMA) this.at.sql(q); this.grow(); this.at.sql("insert into member(id,hash,lead,until,last) values(?,?,1,null,?)", id, hash, now); await this.next();
    }
    this.grow(); const m = this.at.sql<Row>("select * from member where id=?", id)[0];
    if (!m || m.hash !== hash || (m.until !== null && m.until <= now)) throw new Refused(CLOSED.out, "Not in this group");
    const all = this.open(); if (all.length >= LIMITS.lines) throw new Refused(CLOSED.much, "Too many lines");
    // A device that comes back over and over takes the place of its oldest line. One that leads has only one.
    const own = all.filter(l => l.tag!.device === id).sort((a, b) => a.tag!.since - b.tag!.since); for (const l of own.slice(0, Math.max(0, own.length + 1 - (m.lead ? 1 : LIMITS.linesEach)))) this.drop(l, CLOSED.much, "Opened somewhere else");
    return { line: toText(random(ID)), device: id, lead: !!m.lead, until: m.until, since: now };
  }
  /** The line is open and has its tag. */
  came(line: Line) {
    const me = line.tag!, now = this.at.now(), lines: Here[] = [], away: Record<string, number> = {};
    this.at.sql("update member set last=? where id=?", now, me.device);
    for (const l of this.open()) if (this.reach(me, l.tag!) && !this.spent(l.tag!, now) && !this.silent(l, now)) { lines.push({ line: l.tag!.line, device: l.tag!.device }); this.say(l, { t: "came", line: me.line, device: me.device }); }
    for (const m of this.members()) if (m.lead && m.id !== me.device && !lines.some(l => l.device === m.id)) away[m.id] = Math.max(m.last, ...this.open().filter(l => l.tag!.device === m.id).map(l => l.heard()));
    this.say(line, { t: "welcome", v: VERSION, line: me.line, lines, away, can: [MACS], now, ...(me.lead && { leads: this.members().filter(m => m.lead).map(m => m.id) }) }); this.post(line);
    if (me.lead) line.tag = { ...me, at: 0, more: true };
  }
  /** What waited for the device goes to the line it has just opened. It stays until the device says that it has it. */
  private post(line: Line) { for (const m of this.at.sql<{ id: string; who: string; body: Uint8Array | ArrayBuffer }>("select id, who, body from mail where dest=? order by n", line.tag!.device)) line.send(frame(KIND.mail, fromText(m.who)!, new Uint8Array(m.body))); }

  /** False: it was closed for what it sent. */
  private fair(line: Line, size: number): boolean {
    const now = this.at.now(); let b = this.buckets.get(line); if (!b) this.buckets.set(line, (b = { n: new Bucket(LIMITS.perSecond, LIMITS.burst, now), bytes: new Bucket(LIMITS.bytesPerSecond, LIMITS.bytesBurst, now) }));
    if (this.spent(line.tag!, now)) { this.drop(line, CLOSED.out, "The code has run out"); return false; }
    if (size <= LIMITS.frame && b.n.take(1, now) && b.bytes.take(size, now)) return true; this.drop(line, CLOSED.much, "Too much"); return false;
  }
  bytes(line: Line, data: Uint8Array) {
    const me = line.tag; if (!me || !this.fair(line, data.length)) return;
    if (data.length < HEAD || data[0] !== VERSION) return this.drop(line, CLOSED.bad, "Not understood");
    const to = toText(data.subarray(2, HEAD)), body = data.subarray(HEAD);
    if (data[1] === KIND.live) { const l = this.open().find(l => l.tag!.line === to); if (l && this.reach(me, l.tag!)) try { l.send(frame(KIND.live, fromText(me.line)!, body)); } catch {} return; }
    if (data[1] === KIND.mail) return this.mail(line, to, body);
    if (data[1] === KIND.box && me.lead) return this.box(line, to, body);
    this.drop(line, CLOSED.bad, "Not understood");
  }
  private mail(line: Line, to: string, body: Uint8Array) {
    const me = line.tag!, id = toText(body.subarray(0, ID)), now = this.at.now(), dest = this.at.sql<Row>("select * from member where id=?", to)[0];
    if (body.length <= ID) return this.drop(line, CLOSED.bad, "Not understood");
    // A code that is only shown can't leave anything here.
    if (!dest || me.until !== null || !(me.lead || dest.lead) || body.length > LIMITS.mail) return this.say(line, { t: "full", id });
    if (!this.at.sql("select 1 from mail where who=? and id=?", me.device, id).length) {
      const { n, size } = this.at.sql<{ n: number; size: number }>("select count(*) n, coalesce(sum(length(body)),0) size from mail")[0]!;
      if (n >= LIMITS.mails || size + body.length > LIMITS.mailBytes) return this.say(line, { t: "full", id });
      this.at.sql("insert into mail(id,who,dest,at,body) values(?,?,?,?,?)", id, me.device, to, now, body.slice()); void this.next();
      for (const l of this.open()) if (l.tag!.device === to) try { l.send(frame(KIND.mail, fromText(me.device)!, body)); } catch {}
    }
    this.say(line, { t: "kept", id });
  }

  /* ---- what waits for one that leads, from another ---- */

  private get boxes(): Map<string, Boxed> { return (this.index ??= new Map(this.at.sql<Boxed>("select n, dest, who, id, sort, at, size from box").map(b => [`${b.dest} ${b.id}`, b]))); }
  private left(dest: string, sort: number): number { let n = 0, bytes = 0, pictures = 0; for (const b of this.boxes.values()) if (b.dest === dest) { n++; bytes += b.size; if (b.sort === SORT.picture) pictures += b.size; } const all = LIMITS.boxBytes - bytes; return n >= LIMITS.boxes ? 0 : Math.max(0, sort === SORT.picture ? Math.min(all, LIMITS.boxPictures - pictures) : all); }
  private toss(which: (b: Boxed) => boolean) { for (const [k, b] of this.boxes) if (which(b)) { this.at.sql("delete from box where dest=? and n=?", b.dest, b.n); this.boxes.delete(k); } this.told(); }
  private leads = (id: string) => this.at.sql<Row>("select * from member where id=? and lead=1", id)[0];
  /** What the group holds is told now and then, so there is an end to what all of them do together. */
  private told() { let all = 0; for (const b of this.boxes.values()) all += b.size; this.at.holds(all); }
  private async ask(line: Line, m: Extract<ToRelayFromMac, { t: "room" }>) {
    const me = line.tag!, say = (why: Why | null, left = 0) => this.say(line, { t: "room", q: m.q, why, left });
    if (!Number.isFinite(m.bytes) || !Number.isFinite(m.n) || m.bytes <= 0 || m.n <= 0) return this.drop(line, CLOSED.bad, "Not understood");
    if (m.to === me.device || !this.leads(m.to)) return say("gone"); const left = this.left(m.to, m.sort); if (m.bytes > left) return say("box", left);
    const no = await this.at.may(me.from ?? "", m.bytes, m.n); if (no) return say(no, left);
    const r = this.room.get(line) ?? { bytes: 0, n: 0 }; this.room.set(line, { bytes: r.bytes + m.bytes, n: r.n + m.n }); say(null, left);
  }
  private box(line: Line, to: string, body: Uint8Array) {
    const me = line.tag!, id = toText(body.subarray(0, ID)), sort = body[ID]!, size = body.length - ID - 1, now = this.at.now(), r = this.room.get(line);
    if (size <= 0 || size > LIMITS.box || (sort !== SORT.change && sort !== SORT.picture)) return this.drop(line, CLOSED.bad, "Not understood");
    if (to === me.device || !this.leads(to)) return this.say(line, { t: "full", id });
    if (!this.boxes.has(`${to} ${id}`)) {
      if (!r || r.n < 1 || r.bytes < size || size > this.left(to, sort)) return this.say(line, { t: "full", id }); r.n--; r.bytes -= size;
      // Places only ever go up, also when the box was emptied in between. Or somebody who says that they have an old one would throw away a new one.
      let n = now * 1000; for (const b of this.boxes.values()) if (b.dest === to && b.n >= n) n = b.n + 1; this.boxes.set(`${to} ${id}`, { n, dest: to, who: me.device, id, sort, at: now, size });
      this.at.sql("insert into box values(?,?,?,?,?,?,?,?)", to, n, me.device, id, sort, now, size, body.slice(ID + 1)); void this.soon(now + LIMITS.mailDays * DAY); this.told();
      for (const l of this.open()) if (l.tag!.device === to && l.tag!.at !== undefined && !l.tag!.more) this.page(l);
    }
    this.say(line, { t: "kept", id });
  }
  /** The next of its box, as much as it takes at once. */
  private page(line: Line) {
    const me = line.tag!; let size = 0, at = me.at ?? 0, more = false; const rest = [...this.boxes.values()].filter(b => b.dest === me.device && b.n > at).sort((a, b) => a.n - b.n);
    for (const b of rest) { if (size && size + b.size > LIMITS.page) { more = true; break; } size += b.size; at = b.n; const { body } = this.at.sql<{ body: Uint8Array | ArrayBuffer }>("select body from box where dest=? and n=?", b.dest, b.n)[0]!; try { line.send(frame(KIND.box, fromText(b.who)!, join(place(b.n), fromText(b.id)!, Uint8Array.of(b.sort), new Uint8Array(body)))); } catch { return; } }
    line.tag = { ...me, at, more }; this.say(line, { t: "page", more });
  }
  private async mac(line: Line, m: ToRelayFromMac) {
    const me = line.tag!, now = this.at.now(), bad = () => this.drop(line, CLOSED.bad, "Not understood");
    if (m.t === "more") return this.page(line);
    if (m.t === "had") { if (!Array.isArray(m.ns)) return bad(); const ns = new Set(m.ns.slice(0, LIMITS.boxes)); return this.toss(b => b.dest === me.device && ns.has(b.n)); }
    if (m.t === "clear") { if (!isId(m.to)) return bad(); const ids = Array.isArray(m.ids) ? new Set(m.ids) : null; return this.toss(b => b.dest === m.to && b.who === me.device && b.sort === m.sort && (!ids || ids.has(b.id))); }
    if (!Number.isInteger(m.q)) return bad(); const done = (ok: boolean) => this.say(line, { t: "done", q: m.q, ok });
    if (m.t === "room") return isId(m.to) ? this.ask(line, m) : bad();
    if (m.t === "claim") {
      if (!isHash(m.key) || typeof m.val !== "string" || !/^[\w-]{0,43}$/.test(m.val)) return bad();
      if (!this.at.sql("select 1 from claim where key=?", m.key).length) { if (this.at.sql<{ n: number }>("select count(*) n from claim")[0]!.n >= LIMITS.claims) return this.say(line, { t: "claimed", q: m.q, key: m.key, who: null, val: "" }); this.at.sql("insert into claim values(?,?,?,?)", m.key, me.device, m.val, now); void this.soon(now + LIMITS.claimDays * DAY); }
      const c = this.at.sql<{ who: string; val: string }>("select who, val from claim where key=?", m.key)[0]!; return this.say(line, { t: "claimed", q: m.q, key: m.key, who: c.who, val: c.val });
    }
    if (!isId(m.id)) return bad();
    if (m.t === "remove") { if (m.id === me.device) { done(true); return this.leave(me.device); } this.out(m.id, me.device); this.at.sql("insert or ignore into gone values(?,?)", m.id, now); return done(true); }
    if (m.t !== "add" || !isHash(m.hash) || (m.ms !== undefined && !(Number.isFinite(m.ms) && m.ms > 0))) return bad();
    if (this.at.sql("select 1 from gone where id=?", m.id).length) return done(false);
    const all = this.members(), had = all.find(x => x.id === m.id), gen = Number.isInteger(m.gen) ? m.gen! : 0, until = m.ms === undefined ? null : now + Math.min(m.ms, LIMITS.inviteMs);
    if (had) { if (!!had.lead !== !!m.lead) return done(false); if (gen > had.gen) this.at.sql("update member set hash=?, gen=? where id=?", m.hash, gen, m.id); else if (had.hash !== m.hash) return done(false); this.at.sql("update member set until=? where id=?", until, m.id); await this.next(); return done(true); }
    if (m.lead ? until !== null || all.filter(x => x.lead).length >= LIMITS.leads : all.filter(x => !x.lead).length > LIMITS.devices) return done(false);
    this.at.sql("insert into member(id,hash,lead,until,last,by,gen) values(?,?,?,?,?,?,?)", m.id, m.hash, m.lead ? 1 : 0, until, now, me.device, gen); await this.next(); done(true);
  }
  /** It is out at once, with all that it left and all that waits for it. Those it had added stay, and belong to `heir`. */
  private out(id: string, heir: string | null) {
    this.at.sql("delete from member where id=?", id); this.at.sql("delete from mail where who=?1 or dest=?1", id); if (heir) this.at.sql("update member set by=? where by=?", heir, id);
    for (const l of this.open()) if (l.tag!.device === id) this.drop(l, CLOSED.out, "Not in this group"); if (this.boxes.size) this.toss(b => b.who === id || b.dest === id);
  }
  /** One that leads goes. With the last of them the group goes too. */
  private async leave(id: string) { const other = this.members().find(m => m.lead && m.id !== id); if (!other) return this.end(); this.out(id, other.id); this.at.sql("insert or ignore into gone values(?,?)", id, this.at.now()); await this.next(); }

  async text(line: Line, s: string) {
    const me = line.tag; if (!me || !this.fair(line, s.length)) return; let m: ToRelay; try { m = JSON.parse(s); } catch { return this.drop(line, CLOSED.bad, "Not understood"); }
    if (m?.t === "got" && Array.isArray(m.ids)) { for (const id of m.ids.slice(0, LIMITS.mails)) if (isId(id)) this.at.sql("delete from mail where dest=? and id=?", me.device, id); return; }
    if (!me.lead) return this.drop(line, CLOSED.bad, "Not understood");
    if (m?.t === "members" && Array.isArray(m.all)) return this.only(line, m.all);
    if (m?.t === "end") return this.leave(me.device);
    if (["add", "remove", "claim", "room", "clear", "had", "more"].includes(m?.t)) return this.mac(line, m as ToRelayFromMac);
    this.drop(line, CLOSED.bad, "Not understood");
  }
  /**
   * What version 0.4.0 says: these are in the group besides those that lead, and nobody else. Whoever isn't any more is out at once,
   * and what they left is gone. It knows nothing of another Mac, so it only speaks for those that it added itself.
   */
  private async only(line: Line, all: Member[]) {
    const now = this.at.now(), lead = new Set(this.members().filter(m => m.lead).map(m => m.id));
    if (all.length > LIMITS.devices + 1 || !all.every(m => isId(m?.id) && isHash(m.hash) && !lead.has(m.id) && (m.ms === undefined || (Number.isFinite(m.ms) && m.ms > 0)))) return this.drop(line, CLOSED.bad, "Not understood");
    const said = new Map(all.map(m => [m.id, m])), gone = new Set(this.at.sql<{ id: string }>("select id from gone").map(g => g.id));
    for (const m of this.members()) if (!m.lead && m.by === line.tag!.device && !m.gen && said.get(m.id)?.hash !== m.hash) this.out(m.id, null);
    for (const m of all) if (!gone.has(m.id)) this.at.sql("insert into member(id,hash,lead,until,last,by) values(?1,?2,0,?3,?4,?5) on conflict(id) do update set until=?3", m.id, m.hash, m.ms === undefined ? null : now + Math.min(m.ms, LIMITS.inviteMs), now, line.tag!.device);
    await this.next();
  }
  private async end() { for (const l of this.open()) this.drop(l, CLOSED.ended, "The group is over", false); if (this.index?.size) this.at.holds(0); this.index = null; this.due = null; await this.at.wipe(); }

  private drop(line: Line, code: number, why: string, tell = true) { const t = line.tag; try { line.close(code, why); } catch {} if (t && tell) this.went(line); line.tag = null; }
  /** The line is closed, by them or by us. It is only told once. */
  went(line: Line) {
    const me = line.tag; if (!me) return; line.tag = null; if (!this.there) return; const now = this.at.now(), at = Math.min(now, Math.max(line.heard(), me.since));
    this.at.sql("update member set last=? where id=?", at, me.device);
    for (const l of this.open()) if (this.reach(me, l.tag!)) this.say(l, { t: "went", line: me.line, device: me.device, at });
  }

  /** Setting an alarm costs as much as writing a row, so it is only set when it isn't early enough already. */
  private async soon(at: number) { if (this.due !== null && this.due <= at) return; if (this.due === null) return this.next(); this.due = at; await this.at.wake(at); }
  /** When something here runs out next. */
  private async next() {
    if (!this.there) return; const a = this.at.sql<{ at: number | null }>("select min(until) at from member where until is not null")[0]!.at, b = this.at.sql<{ at: number | null }>("select min(at) at from mail")[0]!.at, c = this.at.sql<{ at: number | null }>("select max(last) at from member where lead=1")[0]!.at;
    const d = this.boxes.size ? Math.min(...[...this.boxes.values()].map(b => b.at)) : null, e = this.at.sql<{ at: number | null }>("select min(at) at from claim")[0]!.at, days = (at: number | null, n: number) => (at === null ? Infinity : at + n * DAY);
    const due = Math.min(a ?? Infinity, days(b, LIMITS.mailDays), days(d, LIMITS.mailDays), days(e, LIMITS.claimDays), (c ?? this.at.now()) + LIMITS.idleDays * DAY); if (due === this.due) return; this.due = due; await this.at.wake(due);
  }
  async tick() {
    this.due = null; if (!this.there) return; const now = this.at.now(); this.grow();
    // A Mac may have been here for months with one line, and be asleep right now. What counts is when it was last heard.
    for (const l of this.open()) if (l.tag!.lead) this.at.sql("update member set last=max(last,?) where id=?", Math.min(now, l.heard()), l.tag!.device);
    const lead = this.at.sql<Row>("select * from member where lead=1"); if (!this.open().some(l => l.tag!.lead && !this.silent(l, now)) && lead.every(m => m.last + LIMITS.idleDays * DAY <= now)) return this.end();
    for (const m of this.at.sql<Row>("select * from member where until<=?", now)) { for (const l of this.open()) if (l.tag!.device === m.id) this.drop(l, CLOSED.out, "The code has run out"); this.at.sql("delete from member where id=?", m.id); }
    this.at.sql("delete from mail where at<=?", now - LIMITS.mailDays * DAY); if (this.boxes.size) this.toss(b => b.at <= now - LIMITS.mailDays * DAY); this.at.sql("delete from claim where at<=?", now - LIMITS.claimDays * DAY);
    for (const l of this.open()) if (l.tag!.lead && !this.silent(l, now)) this.at.sql("update member set last=? where id=?", now, l.tag!.device); // Still here, so it isn't idle.
    await this.next();
  }
}
