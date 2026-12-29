/**
 * One group of devices, and the lines they have open. It passes on what it can't read, and keeps what is for a device that
 * isn't here until that device has it. It doesn't know where it runs: worker.ts puts it on Cloudflare, and the tests don't.
 */
import { fromText, sha256, toText, random } from "../src/wire/bytes";
import { Bucket, CLOSED, type FromRelay, HEAD, type Here, ID, KIND, LIMITS, type Member, PROTOCOL, SILENT, type ToRelay, VERSION, frame } from "../src/wire/relay";

/** What is known about a line. It is kept with the line, so it is still there when this was asleep. */
export type Tag = { line: string; device: string; lead: boolean; /** Until when it may stay. */ until: number | null; since: number };
export type Line = { tag: Tag | null; send(data: string | Uint8Array): void; close(code: number, why: string): void; /** When it last said that it is there. */ heard(): number };
export type Place = { sql<T>(q: string, ...a: (string | number | Uint8Array | null)[]): T[]; /** Forgets all of it. */ wipe(): Promise<void>; lines(): Line[]; wake(at: number): Promise<void>; now(): number };
export class Refused extends Error { constructor(readonly code: number, why: string) { super(why); } }

type Row = { id: string; hash: string; lead: number; until: number | null; last: number };
const DAY = 86400_000, SCHEMA = [
  "create table member(id text primary key, hash text not null, lead integer not null, until integer, last integer not null) without rowid",
  "create table mail(n integer primary key, id text not null, who text not null, dest text not null, at integer not null, body blob not null, unique(who, id))",
];
const isId = (s: unknown): s is string => fromText(s, ID) !== null, isHash = (s: unknown): s is string => fromText(s, 32) !== null;

export class Group {
  private buckets = new WeakMap<Line, { n: Bucket; bytes: Bucket }>();
  constructor(private at: Place) {}
  /** Nothing is written for a group that was never made, so asking for one costs nothing. */
  private get there(): boolean { return this.at.sql("select 1 from sqlite_master where type='table' and name='member'").length > 0; }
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
      for (const q of SCHEMA) this.at.sql(q); this.at.sql("insert into member values(?,?,1,null,?)", id, hash, now); await this.next();
    }
    const m = this.at.sql<Row>("select * from member where id=?", id)[0];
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
    this.say(line, { t: "welcome", v: VERSION, line: me.line, lines, away }); this.post(line);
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
  async text(line: Line, s: string) {
    const me = line.tag; if (!me || !this.fair(line, s.length)) return; let m: ToRelay; try { m = JSON.parse(s); } catch { return this.drop(line, CLOSED.bad, "Not understood"); }
    if (m?.t === "got" && Array.isArray(m.ids)) { for (const id of m.ids.slice(0, LIMITS.mails)) if (isId(id)) this.at.sql("delete from mail where dest=? and id=?", me.device, id); return; }
    if (!me.lead) return this.drop(line, CLOSED.bad, "Not understood");
    if (m?.t === "members" && Array.isArray(m.all)) return this.only(line, m.all);
    if (m?.t === "end") return this.end();
    this.drop(line, CLOSED.bad, "Not understood");
  }
  /** These are in the group besides those that lead, and nobody else. Whoever isn't any more is out at once, and what they left is gone. */
  private async only(line: Line, all: Member[]) {
    const now = this.at.now(), lead = new Set(this.members().filter(m => m.lead).map(m => m.id));
    if (all.length > LIMITS.devices + 1 || !all.every(m => isId(m?.id) && isHash(m.hash) && !lead.has(m.id) && (m.ms === undefined || (Number.isFinite(m.ms) && m.ms > 0)))) return this.drop(line, CLOSED.bad, "Not understood");
    const had = new Map(this.members().map(m => [m.id, m])), stay = new Set(all.map(m => m.id));
    for (const m of had.values()) if (!m.lead && (!stay.has(m.id) || all.find(x => x.id === m.id)!.hash !== m.hash)) { this.at.sql("delete from member where id=?", m.id); this.at.sql("delete from mail where who=?1 or dest=?1", m.id); for (const l of this.open()) if (l.tag!.device === m.id) this.drop(l, CLOSED.out, "Not in this group"); }
    for (const m of all) this.at.sql("insert into member values(?1,?2,0,?3,?4) on conflict(id) do update set until=?3", m.id, m.hash, m.ms === undefined ? null : now + Math.min(m.ms, LIMITS.inviteMs), now);
    await this.next();
  }
  private async end() { for (const l of this.open()) this.drop(l, CLOSED.ended, "The group is over", false); await this.at.wipe(); }

  private drop(line: Line, code: number, why: string, tell = true) { const t = line.tag; try { line.close(code, why); } catch {} if (t && tell) this.went(line); line.tag = null; }
  /** The line is closed, by them or by us. It is only told once. */
  went(line: Line) {
    const me = line.tag; if (!me) return; line.tag = null; if (!this.there) return; const now = this.at.now(), at = Math.min(now, Math.max(line.heard(), me.since));
    this.at.sql("update member set last=? where id=?", at, me.device);
    for (const l of this.open()) if (this.reach(me, l.tag!)) this.say(l, { t: "went", line: me.line, device: me.device, at });
  }

  /** When something here runs out next. */
  private async next() {
    if (!this.there) return; const a = this.at.sql<{ at: number | null }>("select min(until) at from member where until is not null")[0]!.at, b = this.at.sql<{ at: number | null }>("select min(at) at from mail")[0]!.at, c = this.at.sql<{ at: number | null }>("select max(last) at from member where lead=1")[0]!.at;
    await this.at.wake(Math.min(a ?? Infinity, b === null ? Infinity : b + LIMITS.mailDays * DAY, (c ?? this.at.now()) + LIMITS.idleDays * DAY));
  }
  async tick() {
    if (!this.there) return; const now = this.at.now();
    const lead = this.at.sql<Row>("select * from member where lead=1"); if (!this.open().some(l => l.tag!.lead && !this.silent(l, now)) && lead.every(m => m.last + LIMITS.idleDays * DAY <= now)) return this.end();
    for (const m of this.at.sql<Row>("select * from member where until<=?", now)) { for (const l of this.open()) if (l.tag!.device === m.id) this.drop(l, CLOSED.out, "The code has run out"); this.at.sql("delete from member where id=?", m.id); }
    this.at.sql("delete from mail where at<=?", now - LIMITS.mailDays * DAY);
    for (const l of this.open()) if (l.tag!.lead && !this.silent(l, now)) this.at.sql("update member set last=? where id=?", now, l.tag!.device); // Still here, so it isn't idle.
    await this.next();
  }
}
