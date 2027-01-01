/**
 * Everything Tackboard remembers. One process owns the file and is its only writer. Changes that arrive
 * together share one commit, and nobody is told "done" until that commit is on disk.
 */
import { Database, type Statement } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { basename, join } from "node:path";
import { NameTaken, UserError } from "./config";
import { SAME_BOARDS } from "./left-out";
import { linkTo } from "./links";
import { trailOf } from "./steps";
import { applyEdit, descendants, index, kindOf, nameOf, seenAt, takeBack, withIds, type Doc, type Edit } from "./html";
import { tell } from "./two";

export type Project = { id: number; key: string; slug: string; name: string; at: number };
export type Design = { id: number; project_id: number; slug: string; name: string; next_comment: number; at: number;
  /** What it changes for the person, in the agent's sentence. */ about: string | null; /** When an agent, or the person, called it finished. */ done: number | null; /** When the person opened it again. An agent can only finish it once more after drawing on it. */ reopened: number | null };
export type Version = { design_id: number; n: number; name: string | null; from_n: number | null; at: number; closed_at: number | null };
export type Board = { id: number; design_id: number; slug: string; name: string; w: number; h: number; sort: number; next_el: number;
  /** Its place among the boards to look at first. */ look: number | null; /** 1 when the person decided whether it is one of those. */ look_yours: number | null; /** What to look at on it, in the agent's line. */ why: string | null };
export type Session = { id: number; harness: string; ext_id: string | null; task: string | null; dir: string | null; seen: number; ended: number | null };
export type State = "note" | "waiting" | "sent" | "working" | "asked" | "done" | "kept";
export type Rect = { x: number; y: number; w: number; h: number };
export type Comment = {
  id: number; design_id: number; n: number; version: number; board_id: number; el: string | null; rect: string | null; label: string;
  rev: number; answer_rev: number | null; to_session: number | null; state: State; handed_at: number | null; at: number; updated: number;
  /** The board's revision, and the time, when the person asked for what is being done now. An answer to a question doesn't ask for something new. Null in comments from before this was kept. */
  asked_rev: number | null; asked_at: number | null;
  /** What the person did on the board to get to what they mean, as JSON. Null when they pointed at the board as it is drawn. */
  trail: string | null;
  /** Said about the built page and not about the drawing: a `Shown`, as JSON. */
  built: string | null;
  /** What it was before the person's last reply, as JSON, for as long as no agent has read that reply. */
  undo_to: string | null;
  /** The person took it back after it was sent. Its state is "kept" then: closed, and nobody's turn. */
  withdrawn: number | null;
  /** It is about the design and not about one board: an `About` for each board it goes for, as JSON. Its `board_id` is 0 then, and it points at nothing. */
  boards: string | null;
  /** The decision it was last sent with, together with everything else that was sent then. */
  review: number | null;
};
/** A board that a comment on the whole design is about: its revision when that was said, when it was last asked for, and when it was answered. */
export type About = { id: number; rev: number; asked: number; answer: number | null };
/** Which picture of the built page a comment points at, and what the design has in that place. */
export type Shown = { image: string; el: string | null };
/**
 * A board's page in the real app. `out`: not part of a build so far. `sent` and `working`: an agent has it. `asked`: it needs
 * an answer first. `built`: there to be checked. `kept`: checked.
 */
export type Page = {
  board_id: number; build_id: number | null; to_session: number | null; state: "out" | "sent" | "working" | "asked" | "built" | "kept";
  /** The revision that was handed over. */ rev: number; /** What was said about it since then, as JSON. */ talk: string; /** What the agent said last. */ said: string | null;
  /** The last picture of the real page, where that page is, and the revision it was built from. They stay while it is built again. */
  image: string | null; w: number | null; h: number | null; url: string | null; built_rev: number | null; built_at: number | null;
  handed_at: number | null; updated: number;
  /** What it was before it was handed over, as JSON: "null" when there was nothing. Null for pages that weren't, or not since this is kept. */
  undo_to: string | null;
  /** What the agent says differs from the design, as JSON. Null when it didn't list it. */ differs: string | null; /** 1 when the picture shows made-up data and not the running app as it is used. */ sample: number | null;
};
export type Said = { who: string; text: string; options?: string[]; /** With a picture of the page. */ built?: true };
/** One thing about a built page that isn't as it was drawn: what, why, and where. `el` is in the design, `area` on the picture, in the board's pixels. */
export type Differs = { what: string; why?: string; el?: string; area?: Rect };
export type Msg = { id: number; comment_id: number; who: string; text: string; options: string | null; at: number };
export type Variant = { id: number; op: string | null; board_id: number; el: string | null; base: number; head: number; session_id: number | null; hash: string; edits: string | null; state: "open" | "taken" | "dropped"; at: number };
/** Something the person decided, with all that undoing it needs. */
type Decision = { id: number; design_id: number; board_id: number; kind: "keep" | "choose" | "delete" | "withdraw" | "build" | "send"; data: string; at: number; undone: number | null };
/** `page`: it was the built page that was kept, with this picture. */
type Kept = { ids: number[]; page?: string };
/** `was` and `became` are the revisions around the change; they are the same when the board stayed as it was. */
type Chosen = { variant: number; was: number; became: number; neither: boolean; /** What the page said was chosen: it saw both versions drawn. */ said?: string };
type Withdrawn = { id: number; state: State; handed_at: number | null };
/** How a moved board stood where it was: its place, whether it was one to look at first, and the board that closed versions have instead. */
type Was = { sort: number; look: number | null; yours: number | null; ghost: number | null; /** The version that was open there. */ version: number };
/** Everything that was sent at once: how each comment was before, and the boards the person had seen, as they were then, and said nothing about. */
type Sent = { was: (Pick<Comment, "id"> & Partial<Comment>)[]; quiet: { id: number; rev: number }[] };
/** `out`: the boards that were noted as left out by it. */
type Built = { build: number; out: number[] };
type Deleted = { comment: Record<string, string | number | null>; msgs: { who: string; text: string; options: string | null; at: number }[] };
export type Event = { seq: number; type: "board" | "comment" | "version" | "design" | "session" | "variant" | "page" | "phones" | "macs" | "image"; /** Of boards whose images are here now. */ hashes?: string[]; project?: number; design?: number; board?: number; rev?: number; id?: number };
/** What the person can rename and archive. */
export type Kind = "project" | "design" | "board";

type Mark = { own: number; kids: number };
export type Head = { rev: number; hash: string | null; doc: Doc; marks: Map<string, Mark>; bytes: number };
type Job = { run: () => unknown; ok: (v: any) => void; no: (e: unknown) => void };

const SCHEMA = `
create table if not exists project(id integer primary key, key text not null unique, slug text not null unique, name text not null, at integer not null);
create table if not exists design(id integer primary key, project_id integer not null, slug text not null, name text not null, next_comment integer not null default 1, at integer not null, unique(project_id, slug));
create table if not exists version(design_id integer not null, n integer not null, name text, from_n integer, at integer not null, closed_at integer, primary key(design_id, n)) without rowid;
create table if not exists board(id integer primary key, design_id integer not null, slug text not null, name text not null, w integer not null, h integer not null, sort integer not null, next_el integer not null default 1, unique(design_id, slug));
create table if not exists rev(board_id integer not null, rev integer not null, version integer not null, session_id integer, hash text, op text, at integer not null, primary key(board_id, rev)) without rowid;
create table if not exists op(op text primary key, result text not null, at integer not null) without rowid;
create table if not exists blob(hash text primary key, body blob not null) without rowid;
create table if not exists mark(board_id integer not null, el text not null, own integer not null, kids integer not null, primary key(board_id, el)) without rowid;
create table if not exists variant(id integer primary key, op text, board_id integer not null, el text, base integer not null, head integer not null, session_id integer, hash text not null, edits text, state text not null, at integer not null);
create index if not exists variant_open on variant(board_id) where state = 'open';
create table if not exists session(id integer primary key, harness text not null, ext_id text, task text, dir text, seen integer not null, ended integer, unique(harness, ext_id));
/* The T3 Code thread that an agent of this Mac works in. Only its newest agent has it. Other Macs don't get this. */
create table if not exists thread(session_id integer primary key, id text not null unique, pid integer not null, since integer not null);
/* What is on its way to a T3 Code thread, as it was said. After a crash nobody knows whether it arrived, so it isn't sent again by itself. */
create table if not exists going(kind text not null, id integer not null, session_id integer not null, said text not null, try text not null, unsure integer not null default 0, primary key(kind, id, session_id, said)) without rowid;
create table if not exists mcp(id text primary key, session_id integer not null, client text not null, at integer not null) without rowid;
create table if not exists comment(id integer primary key, design_id integer not null, n integer not null, version integer not null, board_id integer not null, el text, rect text, label text not null, rev integer not null, answer_rev integer, to_session integer, state text not null, handed_at integer, at integer not null, updated integer not null, unique(design_id, n));
create index if not exists comment_to on comment(to_session, state);
create table if not exists msg(id integer primary key, comment_id integer not null, who text not null, text text not null, options text, at integer not null);
create index if not exists msg_of on msg(comment_id);
create table if not exists seen(board_id integer primary key, rev integer not null);
create table if not exists visit(design_id integer not null, session_id integer not null, at integer not null, primary key(design_id, session_id)) without rowid;
create table if not exists decision(id integer primary key, design_id integer not null, board_id integer not null, kind text not null, data text not null, at integer not null, undone integer);
create index if not exists decision_of on decision(design_id, board_id);
create table if not exists passed(comment_id integer not null, session_id integer not null, at integer not null, told integer, primary key(comment_id, session_id)) without rowid;
create index if not exists passed_new on passed(session_id) where told is null;
create index if not exists comment_on on comment(board_id);
create index if not exists variant_of on variant(board_id);
create table if not exists tidy(kind text not null, id integer not null, named integer, away integer, primary key(kind, id)) without rowid;
create table if not exists left_out(design_id integer not null, n integer not null, board_id integer not null, primary key(design_id, n, board_id)) without rowid;
create index if not exists comment_yours on comment(board_id) where state in ('done','asked');
create table if not exists build(id integer primary key, design_id integer not null, to_session integer, note text not null, at integer not null);
create table if not exists page(board_id integer primary key, build_id integer, to_session integer, state text not null, rev integer not null, talk text not null, said text, image text, w integer, h integer, url text, built_rev integer, built_at integer, handed_at integer, updated integer not null);
create index if not exists page_yours on page(board_id) where state in ('asked','built');
create index if not exists page_to on page(to_session) where state = 'sent';
create table if not exists called_off(board_id integer not null, session_id integer not null, at integer not null, told integer, primary key(board_id, session_id)) without rowid;
create index if not exists called_off_new on called_off(session_id) where told is null;
create index if not exists comment_unsent on comment(design_id) where state = 'waiting';
create table if not exists moved(design_id integer not null, slug text not null, board_id integer not null, was text not null, at integer not null, primary key(design_id, slug)) without rowid;
create table if not exists moved_comment(design_id integer not null, n integer not null, comment_id integer not null, primary key(design_id, n)) without rowid;
create table if not exists phone(id text primary key, name text not null, psk blob not null, hash text not null, added integer not null, seen integer not null) without rowid;
create table if not exists phone_far(id text primary key, grp text not null, name text not null, psk blob not null, hash text not null, added integer not null, seen integer not null) without rowid;
create table if not exists phone_key(id text primary key, gen integer not null, stale integer not null, old blob) without rowid;
create table if not exists phone_gone(id text primary key, at integer not null) without rowid;
create table if not exists phones(key text primary key, value text not null) without rowid;
create table if not exists had_mail(id text primary key, at integer not null) without rowid;
create table if not exists had_comment(once text primary key, comment_id integer not null, words text not null, at integer not null) without rowid;
create table if not exists held(design_id integer not null, n integer not null, board_id integer not null, rev integer not null, primary key(design_id, n, board_id)) without rowid;
create table if not exists repo(project_id integer primary key, origin text, first text);
create table if not exists said(msg_id integer primary key, clock integer not null, mac text not null);
create table if not exists only_on(project_id integer primary key, seen text not null);
create table if not exists afar(session_id integer primary key, mac text not null);
create table if not exists mac_name(self text primary key, name text not null) without rowid;
create table if not exists decided_on(decision_id integer primary key, mac text not null);
create table if not exists also_in(key text primary key, project_id integer not null) without rowid;
create table if not exists once_called(kind text not null, scope integer not null, slug text not null, id integer not null, primary key(kind, scope, slug, id)) without rowid;
create table if not exists given(msg_id integer not null, session_id integer not null, comment_id integer not null, text text not null, primary key(msg_id, session_id)) without rowid;
create table if not exists told_of(comment_id integer not null, session_id integer not null, boards text not null, primary key(comment_id, session_id)) without rowid;
create table if not exists named(session_id integer not null, kind text not null, id integer not null, primary key(session_id, kind, id)) without rowid;
create table if not exists knew(session_id integer not null, ref text not null, kind text not null, id integer not null, primary key(session_id, ref)) without rowid;
create table if not exists last_id(kind text primary key, n integer not null) without rowid;
${["project", "design", "board", "session", "variant", "build", "decision", "comment", "msg"].map(t => `create trigger if not exists last_${t} after delete on ${t} begin insert into last_id values('${t}', old.id) on conflict(kind) do update set n=max(n, excluded.n); end;`).join("\n")}
`;
/** Columns that came later. They may be empty, so an older build can still write to the same file. */
const ADDED = [["had_comment", "asked", "integer"], ["had_comment", "own", "integer"], ["comment", "asked_rev", "integer"], ["comment", "asked_at", "integer"], ["comment", "trail", "text"], ["comment", "built", "text"], ["comment", "undo_to", "text"], ["comment", "withdrawn", "integer"], ["comment", "boards", "text"], ["comment", "review", "integer"], ["page", "undo_to", "text"], ["page", "differs", "text"], ["page", "sample", "integer"],
  ["design", "about", "text"], ["design", "done", "integer"], ["design", "reopened", "integer"], ["board", "look", "integer"], ["board", "look_yours", "integer"], ["board", "why", "text"]] as const;
/** Not archived itself. What it is in can still be. */
const here = (kind: Kind, id: string) => `${id} not in (select id from tidy where kind='${kind}' and away is not null)`;
/** The same for what a comment is about. One on the whole design stays as long as one of its boards does. */
/** The messages of a comment in the order they were said. While Macs share boards that isn't the order they came here in, and their clocks can differ. */
const inTurn = "left join said t on t.msg_id=m.id", told = "t.clock is null, t.clock, t.mac, m.id";
const aboutHere = `case when c.boards is null then ${here("board", "c.board_id")} else exists(select 1 from json_each(c.boards) j join board o on o.id=json_extract(j.value, '$.id') where o.design_id=c.design_id and ${here("board", "o.id")}) end`;
/** What a comment is about is there to be seen: neither archived nor removed. */
const onView = (() => { const there = (id: string) => `${here("board", id)} and (select hash from rev where board_id=${id} order by rev desc limit 1) is not null`; return `case when c.boards is null then ${there("c.board_id")} else exists(select 1 from json_each(c.boards) j join board o on o.id=json_extract(j.value, '$.id') where o.design_id=c.design_id and ${there("o.id")}) end`; })();
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase() || (slugOf(a) !== "" && slugOf(a) === slugOf(b));

export const slugOf = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
const RECENT = 3600_000;
const HEAD_BYTES = 256 * 1024 * 1024;
export const MAX_HTML = 4 * 1024 * 1024;
/** How many boards an agent can ask the person to look at first. */
export const FIRST = 5;
/** A design that was opened and never drawn on isn't listed after this. */
const EMPTY = 600_000;
/** The person hasn't seen what is on it. A board that isn't one to look at first only counts once they opened it before. */
export const isFresh = (b: { by: unknown; seen: number; rev: number; look: number | null }, picked: boolean) => b.by !== null && b.seen < b.rev && (!picked || b.look !== null || b.seen > 0);
const inLook = <T extends { look: number | null }>(bs: T[]) => bs.filter(b => b.look !== null).sort((a, b) => a.look! - b.look!);
/** One line of an agent's words, as it is shown. */
const line = (s: string, most: number, what: string) => { const x = s.trim().replace(/\s+/g, " "); if (x.length > most) throw new UserError(`${what} is too long: ${x.length} letters, and ${most} is the most. One short sentence.`); return x; };

type Found = { project: Project; design: Design; board?: Board; version?: number; comment?: Comment };
/** Anything from nothing to a second, in steps of a 4096th of a millisecond, which is as fine as a time can be kept. */
export const secondOf = (s: string) => (parseInt(new Bun.CryptoHasher("sha256").update(s).digest("hex").slice(0, 12), 16) % (997 * 4096)) / 4096;
/** An address that stands for two things, for the agent that says it. */
export class TwoOf extends UserError { constructor(text: string, readonly by: number, readonly ref: string) { super(text); } }
export class Store {
  readonly db: Database;
  private stmts = new Map<string, Statement>();
  private heads = new Map<number, Head>();
  private headBytes = 0;
  private queue: Job[] = [];
  private armed = false;
  private touched = new Set<number>();
  private pending: Event[] = [];
  private listeners = new Set<(e: Event[]) => void>();
  private seenAt = new Map<number, number>();
  seq = Date.now() * 1000; // Never goes back, even across restarts.
  commits = 0; writes = 0;
  /** What the IDs of new elements end with here, while there is another Mac that draws too. */ tail = "";
  /** Whether something that was said in this comment on another Mac is still on its way here. */ isShort: ((comment: number) => boolean) | null = null; /** The same for many at once. */ areShort: (() => (comment: number) => boolean) | null = null;
  /** Whether the comment that was deleted is there again already: another Mac had gone on with it. */ isBack: ((decision: number) => boolean) | null = null;
  /** A comment that was deleted is there again, with these messages. */ back: ((decision: number, comment: number, msgs: number[]) => void) | null = null;
  /** Runs at the end of every commit, as a part of it. */ last: (() => void) | null = null;
  /** An agent turned out to be one that was here already. */ became: ((of: number, to: number) => void) | null = null;
  /** Something was undone, so whoever remembers what is in the file has to look again. */ undone: (() => void) | null = null;

  constructor(readonly home: string) {
    mkdirSync(home, { recursive: true, mode: 0o700 });
    this.db = new Database(join(home, "boards.db"));
    this.db.exec("pragma journal_mode=wal; pragma synchronous=full; pragma fullfsync=1; pragma busy_timeout=2000; pragma cache_size=-65536; pragma wal_autocheckpoint=2000;");
    const v = (this.db.query("pragma user_version").get() as { user_version: number }).user_version;
    if (v > 1) throw new Error(`These designs were saved by a newer version of Tackboard (format ${v}). Update the app to open them.`);
    const kept = !!this.db.query("select 1 from sqlite_master where name='told_of'").get(); this.db.exec(SCHEMA);
    this.db.exec("insert into last_id select 'session', max(n) from (select cast(substr(who, 2) as integer) n from msg where who glob 's[0-9]*' union all select session_id from visit) where n is not null having count(*)>0 on conflict(kind) do update set n=max(n, excluded.n)"); // An older version gave them again.
    for (const [table, column, type] of ADDED) if (!this.db.query(`select 1 from pragma_table_info('${table}') where name='${column}'`).get()) this.db.exec(`alter table ${table} add column ${column} ${type}`);
    this.db.exec("pragma user_version=1; delete from visit where session_id not in (select id from session)"); // Up to 0.5.1 they stayed when two sessions became one.
    if (!kept) this.readBefore();
  }

  /** An older version didn't keep what its agents were told. Whoever has a comment has read what it says now, other than a reply that still has to go out. */
  private readBefore() {
    this.db.transaction(() => { for (const c of this.all<Comment>("select * from comment where to_session is not null and to_session not in (select session_id from afar) and (state in ('working','asked','done','kept') or undo_to is not null or (state='sent' and handed_at is not null))")) {
      if (this.hasRead(c.id, c.to_session!)) { this.tellsOf(c, c.to_session!); continue; } const mine = this.messages(c.id).filter(m => m.who === "you"), read = c.undo_to !== null && (c.handed_at === null || c.state === "waiting") ? mine.slice(0, -1) : mine; if (!read.length) continue; for (const m of read) this.run("insert or ignore into given(msg_id,session_id,comment_id,text) values(?,?,?,?)", m.id, c.to_session, c.id, m.text); this.tellsOf(c, c.to_session!);
    } })();
  }

  close() { this.flushSeen(); this.db.exec("pragma wal_checkpoint(truncate)"); this.db.close(); }

  private s(sql: string): Statement { let q = this.stmts.get(sql); if (!q) this.stmts.set(sql, (q = this.db.prepare(sql))); return q; }
  get<T>(sql: string, ...a: any[]): T | null { return this.s(sql).get(...a) as T | null; }
  all<T>(sql: string, ...a: any[]): T[] { return this.s(sql).all(...a) as T[]; }
  run(sql: string, ...a: any[]): number { return Number(this.s(sql).run(...a).lastInsertRowid); }
  /** A number for something new. What is gone takes its number along: a link, an agent or another Mac may still know it by that. */
  fresh(table: "project" | "design" | "board" | "session" | "variant" | "build" | "decision" | "comment" | "msg"): number { return Math.max(this.get<{ n: number | null }>(`select max(id) n from ${table}`)!.n ?? 0, this.get<{ n: number }>("select n from last_id where kind=?", table)?.n ?? 0) + 1; }
  private changed(sql: string, ...a: any[]): number { return this.s(sql).run(...a).changes; }

  /* ---- writing ---- */

  /** Runs a change in the next shared commit. If it throws, only that change is undone. */
  tx<T>(run: () => T): Promise<T> {
    return new Promise<T>((ok, no) => {
      this.queue.push({ run, ok, no });
      if (!this.armed) { this.armed = true; setImmediate(() => this.commit()); }
    });
  }

  private commit() {
    this.armed = false;
    const batch = this.queue; this.queue = [];
    const done: (() => void)[] = [], all = new Set<number>(); let events: Event[] = [];
    try {
      this.db.exec("begin immediate");
      for (const job of batch) {
        this.touched.clear(); this.pending = [];
        this.db.exec("savepoint job");
        try {
          const v = job.run();
          this.db.exec("release job");
          for (const b of this.touched) all.add(b);
          events = events.concat(this.pending);
          done.push(() => job.ok(v));
        } catch (e) {
          this.db.exec("rollback to job; release job");
          for (const b of this.touched) this.forget(b);
          this.undone?.(); done.push(() => job.no(e));
        }
      }
      if (this.last) this.last();
      this.db.exec("commit");
    } catch (e) {
      try { this.db.exec("rollback"); } catch {}
      for (const b of all) this.forget(b);
      for (const b of this.touched) this.forget(b);
      this.undone?.();
      for (const job of batch) job.no(new Error(`Nothing was saved: ${e instanceof Error ? e.message : e}`));
      return;
    }
    this.commits++; this.writes += batch.length;
    for (const d of done) d();
    if (events.length) for (const l of this.listeners) l(events);
    this.trim();
  }

  emit(e: Omit<Event, "seq">) { this.pending.push({ ...e, seq: ++this.seq }); }
  onEvents(l: (e: Event[]) => void) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }

  /* ---- boards in memory ---- */

  forget(board: number) { const h = this.heads.get(board); if (h) { this.headBytes -= h.bytes; this.heads.delete(board); } }
  private keep(board: number, h: Head) { this.forget(board); this.heads.set(board, h); this.headBytes += h.bytes; }
  private trim() { for (const [id] of this.heads) { if (this.headBytes <= HEAD_BYTES || this.heads.size <= 1) break; this.forget(id); } }

  head(board: number): Head {
    const hit = this.heads.get(board);
    if (hit) { this.heads.delete(board); this.heads.set(board, hit); return hit; }
    const r = this.get<{ rev: number; hash: string | null }>("select rev, hash from rev where board_id=? order by rev desc limit 1", board);
    const next = this.get<{ next_el: number }>("select next_el from board where id=?", board)?.next_el ?? 1;
    const html = r?.hash ? this.blob(r.hash) : "";
    const marks = new Map<string, Mark>();
    for (const m of this.all<Mark & { el: string }>("select el, own, kids from mark where board_id=?", board)) marks.set(m.el, { own: m.own, kids: m.kids });
    const h: Head = { rev: r?.rev ?? 0, hash: r?.hash ?? null, doc: index(html, next, this.tail), marks, bytes: html.length * 4 + 2000 };
    this.keep(board, h);
    return h;
  }

  /** The other Mac that a board was last drawn on, or something was said on. Null: it was here. */
  drawnOn(board: number): string | null { return this.get<{ name: string }>("select n.name from rev r join afar a on a.session_id=r.session_id join mac_name n on n.self=a.mac where r.board_id=?1 and r.rev=(select max(rev) from rev where board_id=?1)", board)?.name ?? null; }
  saidOn(msg: number): string | null { return this.get<{ name: string }>("select n.name from said s join mac_name n on n.self=s.mac where s.msg_id=?", msg)?.name ?? null; }
  blob(hash: string): string {
    const b = this.get<{ body: Uint8Array }>("select body from blob where hash=?", hash);
    if (!b) throw this.tail ? new UserError("This older version is still on its way from your other Mac. Try again in a while.") : new Error(`Saved content ${hash} is missing.`);
    return new TextDecoder().decode(Bun.gunzipSync(b.body as Uint8Array<ArrayBuffer>));
  }
  putBlob(html: string): string {
    const hash = new Bun.CryptoHasher("sha256").update(html).digest("hex").slice(0, 40);
    if (!this.get("select 1 from blob where hash=?", hash)) this.run("insert into blob values(?,?)", hash, Bun.gzipSync(Buffer.from(html), { level: 1 }));
    return hash;
  }
  hashAt(board: number, rev: number): string | null { return this.get<{ hash: string | null }>("select hash from rev where board_id=? and rev<=? order by rev desc limit 1", board, rev)?.hash ?? null; }
  hashIn(board: number, version: number): string | null { return this.get<{ hash: string | null }>("select hash from rev where board_id=? and version<=? order by rev desc limit 1", board, version)?.hash ?? null; }

  /* ---- finding things ---- */

  private freeSlug(want: string, taken: (s: string) => boolean): string { const base = want || "untitled"; for (let i = 1; ; i++) { const s = i === 1 ? base : `${base}-${i}`; if (!taken(s)) return s; } }

  /** The project a folder belongs to. One that was put together from two copies of a repository has the folders of both. */
  projectIn(key: string): Project | null { return this.get("select * from project where key=?", key) ?? this.get("select p.* from also_in a join project p on p.id=a.project_id where a.key=?", key); }
  /** By its address, or one it had before it became one with another project. */
  projectAt(slug: string): Project | null { return this.get("select * from project where slug=?", slug) ?? this.get("select p.* from once_called o join project p on p.id=o.id where o.kind='project' and o.slug=? order by p.id limit 1", slug); }
  /** One more folder of it. The one that was opened last is where its files go. */
  alsoIn(project: number, key: string) {
    const had = this.get<Project>("select * from project where id=?", project)!.key; if (had === key) return;
    this.run("delete from also_in where key=?", key); this.run("update project set key=? where id=?", key, project); if (!had.startsWith("mac:")) this.run("insert or replace into also_in values(?,?)", had, project);
  }

  /** `was` is a key the same project may still be known by; it is taken over once, and never from a project that has its own. */
  project(key: string, name: string, was?: string): Project {
    const p = this.projectIn(key); if (p) { this.alsoIn(p.id, key); return { ...p, key }; }
    const old = was && this.get<Project>("select * from project where key=?", was);
    if (old) { this.run("update project set key=? where id=?", key, old.id); return { ...old, key }; }
    const slug = this.freeSlug(slugOf(name), s => !!this.get("select 1 from project where slug=?", s));
    const id = this.run("insert into project(id,key,slug,name,at) values(?,?,?,?,?)", this.fresh("project"), key, slug, name.replace(/^./, c => c.toUpperCase()), Date.now());
    this.emit({ type: "design", project: id });
    return this.get<Project>("select * from project where id=?", id)!;
  }

  /**
   * When things of two Macs want one address or number, the older one keeps it. An agent that worked on the other one here still knows
   * that by it, and would change the wrong thing. So what it knew is noted, and when it says that address, it hears that there are two.
   */
  remember(ref: string, kind: "project" | "design" | "board" | "comment", id: number) {
    const who = kind === "comment" ? "select to_session s from comment where id=?3 and (handed_at is not null or undo_to is not null or state in ('working','asked','done','kept')) union select session_id from passed where comment_id=?3 union select session_id from given where comment_id=?3"
      : `select v.session_id s from visit v join design d on d.id=v.design_id left join board b on b.design_id=d.id where ${kind}.id=?3 union select r.session_id from rev r join board b on b.id=r.board_id join design d on d.id=b.design_id where ${kind}.id=?3 union select c.to_session from comment c join design d on d.id=c.design_id left join board b on b.id=c.board_id where ${kind}.id=?3 union select g.to_session from page g join board b on b.id=g.board_id join design d on d.id=b.design_id where ${kind}.id=?3`.replaceAll("project.id", "d.project_id").replaceAll("design.id", "d.id").replaceAll("board.id", "b.id");
    this.run(`insert or ignore into knew select s, ?1, ?2, ?3 from (${who} union select session_id from named where kind=?2 and id=?3) where s is not null and s not in (select session_id from afar)`, ref, kind, id);
  }
  /** An agent said an address, and what it meant was found. So it knows it by that, also if it only read it. */
  private names(by: number, f: Found): Found {
    for (const [kind, id] of [["project", f.project.id], ["design", f.design.id], ["board", f.board?.id], ["comment", f.comment?.id]] as const) if (id && !this.get("select 1 from named where session_id=? and kind=? and id=?", by, kind, id)) this.run("insert into named values(?,?,?)", by, kind, id);
    return f;
  }
  /** It isn't there any more. */
  unknow(kind: "project" | "design" | "board" | "comment", id: number) { for (const t of ["knew", "named"]) this.run(`delete from ${t} where kind=? and id=?`, kind, id); this.run("delete from once_called where kind in (?1, ?1 || ' in') and id=?2", kind, id); if (kind === "board") this.forget(id); }
  /** It was told that there are two, so from now on the address is what it says. */
  heard(e: TwoOf) { this.run("delete from knew where session_id=? and ref=?", e.by, e.ref); }
  /** What it is, by the address it has now. Null when it is gone. */
  nowAt(kind: string, id: number): string | null {
    return this.get<{ ref: string }>(kind === "project" ? "select slug ref from project where id=?" : kind === "design" ? "select p.slug||'/'||d.slug ref from design d join project p on p.id=d.project_id where d.id=?" : `select p.slug||'/'||d.slug||${kind === "board" ? "'/'||x.slug" : "'#c'||x.n"} ref from ${kind} x join design d on d.id=x.design_id join project p on p.id=d.project_id where x.id=?`, id)?.ref ?? null;
  }

  design(project: number, name: string, by?: number | null): Design {
    // It opens the one it worked on, and hears where that is now.
    const knew = by ? this.all<Design>("select distinct d.* from knew k join design d on d.id=k.id where k.session_id=? and k.kind='design' and d.project_id=? and substr(k.ref, instr(k.ref, '/')+1)=?", by, project, slugOf(name)) : []; if (knew.length === 1) return knew[0]!;
    // Asked for by the name the person gave it, or by the one it was made with, which is still its address.
    const d = this.called<Design>("design", "project_id", project, name); if (d) return d;
    const slug = slugOf(name); if (!slug) throw new UserError("The design needs a name.");
    const id = this.run("insert into design(id,project_id,slug,name,at) values(?,?,?,?,?)", this.fresh("design"), project, slug, name.trim(), Date.now());
    this.run("insert into version(design_id,n,at) select id,1,at from design where id=?", id);
    this.emit({ type: "design", project, design: id });
    return this.get<Design>("select * from design where id=?", id)!;
  }

  /** "loaf/order-page" → the design; "loaf/order-page/basket" → its board; "…/v4#c7" → a comment. `by`: the agent that says so, which may know something by an address it had before. */
  resolve(ref: string, by?: number | null): Found {
    const [path, hash] = ref.trim().split("#"), [p, d, last] = path!.split("/"), n = hash && /^c?(\d+)$/.exec(hash)?.[1], board = last && !/^v\d+$/.test(last) ? last : null;
    const known = by ? [n && `${p}/${d}#c${Number(n)}`, board && `${p}/${d}/${board}`, `${p}/${d}`, p!].flatMap(at => (at ? this.all<{ ref: string; kind: string; id: number }>("select ref, kind, id from knew where session_id=? and ref=?", by, at) : [])).find(k => !k.ref.includes("#") || n) : undefined;
    const now = known && this.nowAt(known.kind, known.id); if (!known || !now) return by ? this.names(by, this.find(ref)) : this.find(ref);
    // The same words with the address that it has now.
    const rest = known.kind === "project" ? `/${ref.trim().slice(p!.length + 1)}` : known.kind === "design" ? ref.trim().slice(known.ref.length) : known.kind === "board" && hash ? `#${hash}` : "", its = `${now}${rest}`; let said = null as Found | null, own = null as Found | null;
    try { said = this.find(ref); } catch (e) { if (!(e instanceof UserError)) throw e; } try { own = this.find(its); } catch (e) { if (!(e instanceof UserError) || !said) throw e; }
    const same = (x: Found | null, y: Found | null) => !!x && !!y && x.design.id === y.design.id && x.board?.id === y.board?.id && x.comment?.id === y.comment?.id; if (own && (!said || same(said, own))) return this.names(by!, own);
    const words = (x: Found | null) => (x?.comment ? `“${(this.messages(x.comment.id)[0]?.text ?? "").slice(0, 80)}”` : "");
    throw new TwoOf(known.kind === "comment" ? `There are two comments you may mean by #c${n}, because they were written on two Macs at the same time. ${words(own)}, which you were given as #c${n} before, is ${own!.project.slug}/${own!.design.slug}#c${own!.comment!.n} now, and #c${n} is ${words(said)}. Nothing was saved. Send it again with the number of the one you mean.`
      : `${known.ref} is the address of something else now: the person's other Mac had ${known.kind === "project" ? "another project" : `an older ${known.kind}`} by that name. What you worked on is at ${now}. Nothing was saved or changed. Say ${its} if you mean that, or read ${known.ref} first if you mean the other one.`, by!, known.ref);
  }
  /** The same for anybody who doesn't know it from before, such as a link. */
  private find(ref: string): Found {
    const [path, hash] = ref.trim().split("#"), [p, d, last, more] = path!.split("/");
    if (!p || !d || more !== undefined) throw new UserError(`"${ref}" isn't a reference. They look like project/design/board, or project/design#c7.`);
    const project = this.projectAt(p);
    if (!project) throw new UserError(`There is no project "${p}". Known: ${this.all<Project>(`select * from project where ${here("project", "id")} order by at desc limit 12`).map(x => x.slug).join(", ") || "none yet"}.`);
    // Said with the address its project had before that became one with another, it is the one that was there.
    const once = (project.slug === p ? null : this.get<{ id: number }>("select id from once_called where kind='design in' and slug=? order by id limit 1", `${p}/${d}`)?.id);
    let design = (once && this.get<Design>("select * from design where id=?", once)) || this.get<Design>("select * from design where project_id=? and slug=?", project.id, d);
    if (!design) throw new UserError(`${project.name} has no design "${d}". It has: ${this.designs(project.id).map(x => x.slug).join(", ") || "none yet"}.`);
    let board: Board | undefined, version: number | undefined, comment: Comment | undefined;
    if (last && /^v\d+$/.test(last)) {
      version = Number(last.slice(1));
      if (!this.get("select 1 from version where design_id=? and n=?", design.id, version)) throw new UserError(`${design.name} has no version ${version}.`);
    } else if (last) {
      board = this.get<Board>("select * from board where design_id=? and slug=?", design.id, last) ?? undefined;
      const to = board && this.isThere(board.id) ? null : this.movedTo(design.id, last); if (to) ({ board, design } = to);
      if (!board) throw new UserError(`${design.name} has no board "${last}". It has: ${this.boards(design.id).map(b => b.slug).join(", ") || "none yet"}.`);
    }
    if (hash) {
      const n = /^c?(\d+)$/.exec(hash)?.[1];
      comment = (n && (this.get<Comment>("select * from comment where design_id=? and n=?", design.id, Number(n)) || this.get<Comment>("select c.* from moved_comment m join comment c on c.id=m.comment_id where m.design_id=? and m.n=?", design.id, Number(n)))) || undefined;
      if (comment && comment.design_id !== design.id) design = this.get<Design>("select * from design where id=?", comment.design_id)!; // It went along with its board.
      if (!comment) throw new UserError(`${design.name} has no comment #${hash}.`);
    }
    return { project, design, board, version, comment };
  }

  private isThere(board: number): boolean { return !!this.get<{ hash: string | null }>("select hash from rev where board_id=? order by rev desc limit 1", board)?.hash; }
  /** Where the person moved the board that had this address. */
  private movedTo(design: number, slug: string): { board: Board; design: Design } | null {
    const board = this.get<Board>("select b.* from moved m join board b on b.id=m.board_id where m.design_id=? and m.slug=? and b.design_id<>m.design_id", design, slug);
    return board && { board, design: this.get<Design>("select * from design where id=?", board.design_id)! };
  }
  projects(): Project[] { return this.all(`select * from project where ${here("project", "id")} order by at`); }
  designs(project: number): Design[] { return this.all(`select * from design where project_id=? and ${here("design", "id")} order by at`, project); }
  openVersion(design: number): number { return this.get<{ n: number }>("select max(n) n from version where design_id=?", design)!.n; }
  /** Boards that exist in a version (the open one if not given). A removed board has a last revision with no content. Archived ones are only in versions that were closed with them in. */
  boards(design: number, version = 1e9): (Board & { rev: number; hash: string; session_id: number | null; at: number })[] {
    if (version < 1e9 && this.get("select 1 from held where design_id=? and n=?", design, version)) return this.all("select b.*, r.rev, r.hash, r.session_id, r.at from held h join board b on b.id=h.board_id join rev r on r.board_id=h.board_id and r.rev=h.rev where h.design_id=? and h.n=? and r.hash is not null order by b.sort, b.id", design, version);
    return this.all(`select b.*, r.rev, r.hash, r.session_id, r.at from board b join rev r on r.board_id=b.id
      and r.rev=(select max(rev) from rev where board_id=b.id and version<=?1) where b.design_id=?2 and r.hash is not null
      and case when ?1 < (select max(n) from version where design_id=?2) then b.id not in (select board_id from left_out where design_id=?2 and n=?1) else ${here("board", "b.id")} end order by b.sort, b.id`, version, design);
  }

  /* ---- who is talking ---- */

  private static HEX = /^[\w.:-]{1,200}$/;
  session(harness: string, ext: string | null, dir?: string | null, task?: string | null): Session {
    if (ext !== null && !Store.HEX.test(ext)) throw new UserError("That session ID isn't one.");
    let s = ext === null ? null : this.get<Session>("select * from session where harness=? and ext_id=?", harness, ext);
    if (!s) { const id = this.run("insert into session(id,harness,ext_id,task,dir,seen) values(?,?,?,?,?,?)", this.fresh("session"), harness, ext, task ?? null, dir ?? null, Date.now()); this.emit({ type: "session", id }); return this.get<Session>("select * from session where id=?", id)!; }
    if ((dir && dir !== s.dir) || (task && task !== s.task) || s.ended) {
      this.run("update session set dir=coalesce(?,dir), task=coalesce(?,task), ended=null, seen=? where id=?", dir ?? null, task ?? null, Date.now(), s.id);
      this.emit({ type: "session", id: s.id }); s = this.get<Session>("select * from session where id=?", s.id)!;
    }
    return s;
  }
  describeSession(id: number, dir: string, task?: string) { this.run("update session set dir=?, task=coalesce(?,task), ended=null, seen=? where id=?", dir, task || null, Date.now(), id); this.emit({ type: "session", id }); }
  /** Joins what the MCP connection knows with the session ID a hook reported later. */
  bindSession(id: number, ext: string): number {
    const s = this.get<Session>("select * from session where id=?", id); if (!s) throw new UserError(`There is no session s${id}.`);
    if (s.ext_id === ext) return id;
    const other = this.get<Session>("select * from session where harness=? and ext_id=?", s.harness, ext);
    if (!other) { this.run("update session set ext_id=?, ended=null where id=?", ext, id); this.emit({ type: "session", id }); return id; }
    this.became?.(id, other.id); this.isAlso(id, other.id);
    this.run("update session set task=coalesce(?,task), dir=coalesce(?,dir), seen=max(seen,?), ended=null where id=?", s.task, s.dir, s.seen, other.id); this.touch(other.id, this.lastSeen(s)); this.run("delete from session where id=?", id);
    this.emit({ type: "session", id: other.id });
    return other.id;
  }
  /** Whatever the first was given, drew, said and took part in is the second one's: they are the same agent. */
  isAlso(id: number, to: number) {
    this.run("update mcp set session_id=? where session_id=?", to, id);
    this.run("update comment set to_session=? where to_session=?", to, id);
    this.run("update or replace passed set session_id=? where session_id=?", to, id);
    this.run("update rev set session_id=? where session_id=?", to, id);
    this.run("update variant set session_id=? where session_id=?", to, id);
    this.run("update or replace given set session_id=? where session_id=?", to, id); this.run("update or replace told_of set session_id=? where session_id=?", to, id);
    this.run("update page set to_session=? where to_session=?", to, id);
    this.run("update or replace called_off set session_id=? where session_id=?", to, id);
    const its = (q: string) => `replace(replace(${q}, '"to_session":${id},', '"to_session":${to},'), '"to_session":${id}}', '"to_session":${to}}')`; this.run("update msg set who=? where who=?", `s${to}`, `s${id}`); this.run("update build set to_session=? where to_session=?", to, id);
    this.run(`update page set talk=replace(talk, '"who":"s${id}"', '"who":"s${to}"') where talk like '%"who":"s${id}"%'`); for (const [t, q] of [["comment", "undo_to"], ["page", "undo_to"], ["decision", "data"]] as const) this.run(`update ${t} set ${q}=${its(q)} where ${q} like '%"to_session":${id}%'`);
    this.run("update or replace thread set session_id=? where session_id=?", to, id); for (const t of ["knew", "named", "visit"]) { this.run(`update or ignore ${t} set session_id=? where session_id=?`, to, id); this.run(`delete from ${t} where session_id=?`, id); }
  }
  endSession(id: number) { this.run("update session set ended=? where id=?", Date.now(), id); this.emit({ type: "session", id }); }
  /** The T3 Code thread it works in, as its hook says each time. Null: none. Whoever had that thread before isn't there any more, and is returned. False: this comes too late, from a program that another one came after. */
  inThread(id: number, now: { thread: string; pid: number; since: number } | null): number | null | false {
    if (now && this.isPast(id, now)) return false; const had = now ? this.threadsOf(id, now) : [], key = this.program; if (this.retired.size > 10_000) this.retired.clear(); if (now) for (const h of had) if (key(h.session_id, h) !== key(id, now)) this.retired.add(key(h.session_id, h));
    this.run("delete from thread where session_id=? or id=?", id, now?.thread ?? null); if (now) this.run("insert into thread values(?,?,?,?)", id, now.thread, now.pid, now.since);
    const other = had.find(h => h.session_id !== id); if (!other) return null; this.endSession(other.session_id); return other.session_id;
  }
  private threadsOf(id: number, now: { thread: string }) { return this.all<{ session_id: number; id: string; pid: number; since: number }>("select * from thread where id=? or session_id=?", now.thread, id); }
  private program = (session: number, p: { pid: number; since: number }) => `${session} ${p.pid} ${p.since}`;
  /** Another program came after this one, in its thread or for its session. */
  isPast(id: number, now: { thread: string; pid: number; since: number }): boolean { return this.threadsOf(id, now).some(h => h.since > now.since) || this.isRetired(id, now); }
  isRetired(id: number, p: { pid: number; since: number }) { return this.retired.has(this.program(id, p)); }
  /** Programs that another one came after. Two can start in the same second, so when they began doesn't always tell. */ private retired = new Set<string>();
  programOf(id: number) { return this.get<{ pid: number; since: number }>("select pid, since from thread where session_id=?", id); }
  /** What is said there, whatever else about it changes. */
  private saidIn(x: Comment | Page): string { return "board_id" in x && "talk" in x ? JSON.stringify([x.build_id, x.rev, (JSON.parse(x.talk) as Said[]).map(m => m.text)]) : JSON.stringify([(x as Comment).asked_at, this.messages((x as Comment).id).map(m => [m.id, m.text])]); }
  /** It is being sent to a thread. Said before that begins, and returns which try this is. */
  going(session: number, cs: Comment[], ps: Page[]): string {
    this.run("delete from going where (kind='comment' and id not in (select id from comment)) or (kind='page' and id not in (select board_id from page))"); /* What is taken back or answered can be undone, and then it is as unsure as before. */ const mine = crypto.randomUUID();
    for (const c of cs) this.run("insert or replace into going values('comment',?,?,?,?,0)", c.id, session, this.saidIn(c), mine); for (const p of ps) this.run("insert or replace into going values('page',?,?,?,?,0)", p.board_id, session, this.saidIn(p), mine); return mine;
  }
  /** It is known what came of that try. */
  went(mine: string) { this.run("delete from going where try=?", mine); }
  /** Nobody will know. It counts as handed over, as its agent may be at work on it, and only the page says that it may not be. */
  unsure(mine: string) { this.run("update going set unsure=1 where try=?", mine); }
  /** That thread may have it already, just so, and it isn't to go there again. */
  isGoing(x: Comment | Page, session: number): boolean { return !!this.tryOf(x, session); }
  private tryOf(x: Comment | Page, session: number) { const page = "talk" in x; return this.get<{ unsure: number }>("select unsure from going where kind=? and id=? and session_id=? and said=?", page ? "page" : "comment", page ? x.board_id : (x as Comment).id, session, this.saidIn(x)); }
  /** What came of that try is here, and nothing that it says is different by now, though it may have been for a moment. So it was handed over as it is. */
  asSent<T extends Comment | Page>(xs: T[], session: number): T[] { return xs.map(t => { const x = "talk" in t ? this.page(t.board_id) : this.things("comment", t.id); return x && x.state === "sent" && x.to_session === session && this.isGoing(x, session) ? { ...t, updated: x.updated } : t; }); }
  isMaybe(x: Comment | Page): boolean { return x.state === "sent" && x.handed_at !== null && x.to_session !== null && !!this.tryOf(x, x.to_session)?.unsure; }
  private things(kind: string, id: number) { return kind === "page" ? this.page(id) : this.get<Comment>("select * from comment where id=?", id); }
  maybes(session: number): { kind: "comment" | "page"; id: number }[] { return this.all<{ kind: "comment" | "page"; id: number }>("select kind, id from going where session_id=? and unsure=1", session).filter(g => { const x = this.things(g.kind, g.id); return !!x && x.to_session === session && this.isMaybe(x); }); }
  isUnsettled(session: number | null): boolean { return !!this.get("select 1 from going where unsure=0 and (?1 is null or session_id=?1)", session) || (session !== null && this.backAgain(session).some(x => x.length > 0)); }
  /** It says again what its agent may have from before, after it said something else for a while. */
  private backAgain(session: number): [Told[], Page[]] { const is = (x: Comment | Page) => x.handed_at === null && this.isGoing(x, session); return [this.waitingFor(session).filter(is), this.toBuild(session).filter(is)]; }
  /** What was being sent when this service stopped, or couldn't save what came of it. Its agent may have it, as it was then. */
  settle(session: number | null) {
    for (const g of this.all<{ kind: string; id: number; session_id: number; said: string; try: string }>("select * from going where unsure=0 and (?1 is null or session_id=?1)", session)) {
      const x = this.things(g.kind, g.id), same = !!x && x.state === "sent" && x.to_session === g.session_id && g.said === this.saidIn(x), as = { to_session: g.session_id, updated: same ? x.updated : -1 };
      if (g.kind === "page") this.gotPages([{ ...x, board_id: g.id, build_id: JSON.parse(g.said)[0], ...as } as Page]);
      else if (x) { const then = new Map(JSON.parse(g.said)[1] as [number, string][]), ms = this.messages(g.id).flatMap(m => (then.has(m.id) ? [{ ...m, text: then.get(m.id)! }] : [])); this.handed([{ ...(x as Comment), ...as, last: Math.max(0, ...then.keys()) }], { words: new Map([[g.id, ms]]), since: this.asks_ }); }
      this.unsure(g.try);
    }
    if (session !== null) { const [cs, ps] = this.backAgain(session); this.handed(cs); this.gotPages(ps); }
  }
  /** What goes out this time, the same on every Mac. */
  timeOf(c: Pick<Comment, "id" | "asked_at">): string { return new Bun.CryptoHasher("sha256").update(JSON.stringify([c.asked_at, this.messages(c.id).map(m => m.text)])).digest("hex").slice(0, 16); }
  /** Something waits for an agent in T3 Code. One that just started again, and isn't known yet, may be the one. */
  waitsInT3(): boolean { return !!this.get("select 1 from thread t where t.session_id in (select to_session from comment where state='sent' and (handed_at is null or id in (select id from going where kind='comment')) union select to_session from page where state='sent' and (handed_at is null or board_id in (select id from going where kind='page')))"); }
  threadOf(id: number): string | null { return this.get<{ id: string }>("select t.id from thread t join session s on s.id=t.session_id where s.id=? and s.ended is null and s.id not in (select session_id from afar)", id)?.id ?? null; }
  /** Being seen is worth remembering but not worth a disk write each time. */
  touch(id: number, at = Date.now()) { if (at > (this.seenAt.get(id) ?? 0)) this.seenAt.set(id, at); }
  lastSeen(s: Session) { return Math.max(s.seen, this.seenAt.get(s.id) ?? 0); }
  flushSeen() { if (!this.seenAt.size) return; const q = this.s("update session set seen=max(seen,?) where id=?"); this.db.transaction(() => { for (const [id, at] of this.seenAt) q.run(at, id); })(); this.seenAt.clear(); }

  addMcp(id: string, session: number, client: string) { this.run("insert or replace into mcp values(?,?,?,?)", id, session, client, Date.now()); }
  mcp(id: string) { return this.get<{ id: string; session_id: number; client: string }>("select * from mcp where id=?", id); }

  visit(design: number, session: number) { this.run("insert into visit values(?,?,?) on conflict do update set at=excluded.at", design, session, Date.now()); }

  /* ---- for the screens ---- */

  /** Every board that needs the person, why, and what the agent said, in the order of the boards. Nothing archived or removed. A built page in a finished design can still be checked, but nobody waits for that. The sign changes when there is something new to look at. "in ('done','asked')" is what lets it use its index. */
  yours(): Yours[] {
    return [...this.yoursInAll(), ...this.all<Yours>(`select b.design_id design, d.name called, p.slug || '/' || d.slug ref, b.slug, b.name, b.w, b.h, r.hash,
        (select harness from session where id=coalesce((select to_session from comment where board_id=b.id and state in ('done','asked') order by state='asked' desc, n limit 1), (select to_session from page where board_id=b.id and state in ('asked','built')))) who,
        case when exists(select 1 from variant where board_id=b.id and state='open') then 'pick' when exists(select 1 from comment where board_id=b.id and state in ('done','asked') and state='asked') or exists(select 1 from page where board_id=b.id and state in ('asked','built') and state='asked') then 'asked'
          when not exists(select 1 from comment where board_id=b.id and state in ('done','asked')) then 'built'
          when not exists(select 1 from comment c where c.board_id=b.id and c.state in ('done','asked') and ((select hash from rev where board_id=b.id and rev<=coalesce(c.asked_rev, c.rev) order by rev desc limit 1) is not r.hash or c.built is not null)) then 'same' else 'done' end kind,
        coalesce((select substr(m.text, 1, 200) from comment c join msg m on m.comment_id=c.id ${inTurn} where c.board_id=b.id and c.state in ('done','asked') order by c.state='asked' desc, c.n, ${told.replaceAll(",", " desc,")} desc limit 1),
          (select substr(said, 1, 200) from page where board_id=b.id and state in ('asked','built'))) said,
        coalesce((select group_concat('c' || c.id || ' ' || c.state || ' ' || (select count(*) from msg where comment_id=c.id)) from comment c where c.board_id=b.id and c.state in ('done','asked')), '')
          || coalesce((select group_concat('v' || v.id) from variant v where v.board_id=b.id and v.state='open'), '')
          || coalesce((select 'p' || state || updated from page where board_id=b.id and state in ('asked','built')), '') sign
      from board b join design d on d.id=b.design_id join project p on p.id=d.project_id join rev r on r.board_id=b.id and r.rev=(select max(rev) from rev where board_id=b.id)
      where b.id in (select board_id from comment where state in ('done','asked') union select board_id from variant where state='open' union select board_id from page where state in ('asked','built') and (state='asked' or d.done is null))
        and r.hash is not null and ${here("board", "b.id")} and ${here("design", "d.id")} and ${here("project", "d.project_id")} order by b.design_id, b.sort, b.id`)].sort((a, b) => a.design - b.design);
  }
  /** Designs where a comment on all boards needs the person. It comes before the boards, and its address is the design's: it has no board. */
  private yoursInAll(): Yours[] {
    const cs = this.all<Comment & { called: string; ref: string; who: string | null }>(`select c.*, d.name called, p.slug || '/' || d.slug ref, (select harness from session where id=c.to_session) who from comment c join design d on d.id=c.design_id join project p on p.id=d.project_id
      where c.board_id=0 and c.state in ('done','asked') and ${aboutHere} and ${here("design", "d.id")} and ${here("project", "d.project_id")} order by c.design_id, c.state='asked' desc, c.n`);
    return [...Map.groupBy(cs, c => c.design_id)].flatMap(([design, cs]) => {
      const first = cs[0]!, cover = this.boards(design)[0], beside = this.openVariants(design); if (!cover) return [];
      return [{ design, called: first.called, ref: first.ref, who: first.who, slug: "", name: ALL, w: cover.w, h: cover.h, hash: cover.hash, kind: first.state === "asked" ? "asked" as const : cs.every(c => this.unchanged(c, null, beside, null)) ? "same" as const : "done" as const,
        said: this.messages(first.id).pop()?.text.slice(0, 200) ?? null, sign: cs.map(c => `c${c.id} ${c.state} ${this.messages(c.id).length}`).join() }];
    });
  }
  /** Those of one design. */
  needing(design: number, all = this.yours()): { slug: string; sign: string }[] { return all.filter(y => y.design === design).map(({ slug, sign }) => ({ slug, sign })); }
  /** Designs with comments that the person wrote and hasn't sent, the last written first. */
  unsent(): { design: number; ref: string; name: string; n: number }[] {
    return this.all(`select d.id design, p.slug || '/' || d.slug ref, d.name, count(*) n from comment c join design d on d.id=c.design_id join project p on p.id=d.project_id where c.state='waiting' and ${onView} and ${here("design", "d.id")} and ${here("project", "d.project_id")} group by d.id order by max(c.updated) desc`);
  }
  /** How far each agent is with what it was sent together, while some of it is still to do. */
  private progress(design: number): { session: number; done: number; of: number }[] {
    return this.all("select to_session session, sum(state not in ('sent','working','asked')) done, count(*) of from comment where design_id=?1 and withdrawn is null and to_session is not null and review in (select review from comment where design_id=?1 and state in ('sent','working','asked')) group by to_session having done < of", design);
  }
  markSeen(board: number, rev: number) { this.run("insert into seen values(?,?) on conflict do update set rev=max(rev, excluded.rev)", board, rev); }

  /** Runs again and again while agents draw, so it asks a fixed number of questions, however many designs there are. */
  overview() {
    type Row = { d: number; slug: string; name: string; w: number; h: number; look: number | null; rev: number; hash: string; at: number; by: string | null; mac: string | null; seen: number };
    const boards = Map.groupBy(this.all<Row>(`select b.design_id d, b.slug, b.name, b.w, b.h, b.look, r.rev, r.hash, r.at, x.harness by, (select n.name from afar a join mac_name n on n.self=a.mac where a.session_id=r.session_id) mac, coalesce(s.rev, 0) seen
      from board b join rev r on r.board_id=b.id and r.rev=(select max(rev) from rev where board_id=b.id) left join seen s on s.board_id=b.id left join session x on x.id=r.session_id
      where r.hash is not null and ${here("board", "b.id")} order by b.design_id, b.sort, b.id`), b => b.d);
    const yours = Map.groupBy(this.yours(), y => y.design), unsent = new Map(this.unsent().map(u => [u.design, u.n])), designs = Map.groupBy(this.all<Design>(`select * from design where ${here("design", "id")} order by at`).filter(d => boards.has(d.id) || d.at > Date.now() - EMPTY), d => d.project_id);
    const only = new Set(this.all<{ project_id: number }>("select project_id from only_on").map(o => o.project_id));
    return this.projects().map(p => ({
      slug: p.slug, name: p.name, /** It stays on this Mac. */ ...(only.has(p.id) && { only: true }), designs: (designs.get(p.id) ?? []).map(d => {
        const bs = boards.get(d.id) ?? [], b = bs[0], todo = yours.get(d.id) ?? [], look = inLook(bs), unseen = (b: Row) => isFresh(b, look.length > 0);
        return {
          id: d.id, slug: d.slug, name: d.name, about: d.about, done: d.done, /** The boards to look at first. */ look: look.map(b => b.slug), boards: bs.length, waiting: todo.length, /** Comments the person wrote and hasn't sent. */ unsent: unsent.get(d.id) ?? 0, first: todo[0]?.slug ?? null, at: bs.reduce((a, b) => Math.max(a, b.at), d.at), cover: b && { hash: b.hash, w: b.w, h: b.h }, names: bs.map(b => ({ slug: b.slug, name: b.name, hash: b.hash, w: b.w, h: b.h, /** What the person hasn't seen of it. */ news: !unseen(b) ? null : b.seen ? "updated" as const : "new" as const })),
          todo: todo.map(({ slug, kind, said }) => ({ slug, kind, said })), waits: todo.map(waits), unseen: bs.filter(unseen).length, /** Of those, the ones never opened. */ unopened: bs.filter(b => unseen(b) && !b.seen).length,
          /** What changed last, and by whom. */
          latest: [...bs].sort((x, y) => y.at - x.at).slice(0, LATEST).map(b => ({ slug: b.slug, at: b.at, by: b.by, /** The other Mac it was drawn on. */ ...(b.mac && { mac: b.mac }) }) as { slug: string; at: number; by: string | null; mac?: string }),
        };
      }),
    }));
  }

  /* ---- names, and things put away ---- */

  /** What an address leads to: "loaf", "loaf/order-page" or "loaf/order-page/basket". */
  thing(ref: string): { kind: Kind; id: number; project: Project; design?: Design; board?: Board } {
    if (/^[a-z0-9-]+$/.test(ref)) { const project = this.projectAt(ref); if (!project) throw new UserError(`There is no project "${ref}".`); return { kind: "project", id: project.id, project }; }
    const { project, design, board, version, comment } = this.resolve(ref); if (version || comment) throw new UserError(`"${ref}" isn't a project, a design or a board.`);
    return board ? { kind: "board", id: board.id, project, design, board } : { kind: "design", id: design.id, project, design };
  }
  private isAway(kind: Kind, id: number): boolean { return !!this.get("select 1 from tidy where kind=? and id=? and away is not null", kind, id); }
  private isNamed(kind: Kind, id: number): boolean { return !!this.get("select 1 from tidy where kind=? and id=? and named is not null", kind, id); }
  /** What an agent means by a name: what the person calls that, or else what was made with it. Something archived is only meant when nothing else is. */
  private called<T extends { id: number; name: string; slug: string }>(kind: "design" | "board", within: "project_id" | "design_id", id: number, name: string): T | undefined {
    const made = this.get<T>(`select * from ${kind} where ${within}=? and slug=?`, id, slugOf(name)) ?? undefined;
    const named = this.all<T>(kind === "design" ? "select * from design where project_id=? order by at" : "select x.* from board x join tidy t on t.kind='board' and t.id=x.id where x.design_id=? and t.named is not null", id).filter(x => sameName(x.name, name));
    return [...named, ...(made ? [made] : [])].find(x => !this.isAway(kind, x.id)) ?? named[0] ?? made;
  }
  /** Another one with this name, when the person named either: then a name would no longer say which is meant. */
  private clash<T extends { id: number; name: string }>(kind: Kind, x: { id: number; name: string }, among: T[]): T | undefined { return among.find(o => o.id !== x.id && sameName(o.name, x.name) && (this.isNamed(kind, o.id) || this.isNamed(kind, x.id))); }
  private beside(t: { kind: Kind; project: Project; design?: Design }): { id: number; name: string }[] { return t.kind === "board" ? this.boards(t.design!.id) : t.kind === "design" ? this.designs(t.project.id) : this.projects(); }

  /** Changes the name and never the address, because agents and open pages hold that. */
  rename(ref: string, to: string) {
    const t = this.thing(ref), name = to.trim().replace(/\s+/g, " "), was = (t.board ?? t.design ?? t.project).name;
    if (!name) throw new UserError("Give it a name."); if (name.length > 80) throw new UserError("That name is too long. 80 letters is the most.");
    if (name === was) return;
    if (this.beside(t).some(x => x.id !== t.id && sameName(x.name, name))) throw new UserError(`There is already a ${t.kind} called “${name}”${t.board ? ` in ${t.design!.name}` : t.design ? ` in ${t.project.name}` : ""}.`);
    this.run(`update ${t.kind} set name=? where id=?`, name, t.id);
    this.run("insert into tidy(kind,id,named) values(?,?,?) on conflict do update set named=excluded.named", t.kind, t.id, Date.now());
    this.emit({ type: "design", project: t.project.id, design: t.design?.id });
  }

  /* ---- one feature, one design ---- */

  /** What an agent says about a design: its name, what it changes for the person, and that it is finished. Gives back what it has to know. */
  introduce(design: Design, a: { name?: string; about?: string; done?: boolean }): string[] {
    const told: string[] = [], set = (k: "name" | "about" | "done", v: string | number | null) => { this.run(`update design set ${k}=? where id=?`, v, design.id); moved = true; }; let moved = false;
    const name = a.name && line(a.name, 80, "The name"), about = a.about !== undefined ? line(a.about, 140, "about") : undefined;
    if (name && name !== design.name) {
      if (this.isNamed("design", design.id)) told.push(`The person named it “${design.name}”, so that stays.`);
      else { const other = this.designs(design.project_id).find(d => d.id !== design.id && sameName(d.name, name)); if (other) throw new UserError(`There is already a design called “${other.name}” here. If it is the same feature, go on there.`); set("name", name); }
    }
    if (about !== undefined && (about || null) !== design.about) set("about", about || null);
    if (a.done === false && design.done) set("done", null);
    if (a.done && !design.done) {
      const last = Math.max(0, ...this.boards(design.id).map(b => b.at));
      if (design.reopened && last <= design.reopened) told.push("The person opened it again after it was done, and nothing was drawn since, so it stays open."); else set("done", Date.now());
    }
    if (moved) this.emit({ type: "design", project: design.project_id, design: design.id });
    return told;
  }
  /** The person says that it is finished, or that it isn't. */
  finish(design: Design, done: boolean) { this.mustBeHere(design.project_id, design.id); this.run("update design set done=?, reopened=? where id=?", done ? Date.now() : null, done ? null : Date.now(), design.id); this.emit({ type: "design", project: design.project_id, design: design.id }); }
  /** An agent drew on it, so it isn't finished. */
  private goesOn(design: Design) { if (this.changed("update design set done=null where id=? and done is not null", design.id)) this.emit({ type: "design", project: design.project_id, design: design.id }); }
  /** What an agent hasn't said about a design yet, and the person would need. */
  missing(design: number): ("about" | "first")[] { const d = this.get<Design>("select * from design where id=?", design)!, bs = this.boards(design); return [...(d.about ? [] : ["about" as const]), ...(bs.length > FIRST && !inLook(bs).length ? ["first" as const] : [])]; }

  /** The boards to look at first, as an agent sees it. What the person decided about one stays, and is said. */
  lookFirst(design: Design, first: { board: string; why: string }[]): string[] {
    this.mustBeHere(design.project_id, design.id); if (first.length > FIRST) throw new UserError(`Pick ${FIRST} boards at most: the ones that need a decision.`);
    const now = this.boards(design.id), told: string[] = [], put = (b: Board, look: number | null, why: string | null) => { if (look !== b.look || why !== b.why) this.run("update board set look=?, why=? where id=?", look, why, b.id); }; let n = 0;
    const picked = first.map(x => { const slug = slugOf(x.board.split("/").pop()!), b = now.find(b => b.slug === slug); if (!b) throw new UserError(`${design.name} has no board "${slug}". It has: ${now.map(b => b.slug).join(", ") || "none yet"}.`); return { b, why: line(x.why, 140, `The line for ${b.slug}`) || null }; });
    if (new Set(picked.map(x => x.b.id)).size < picked.length) throw new UserError("Name each board once.");
    for (const { b, why } of picked) { const no = b.look_yours && b.look === null; if (no) told.push(`The person put ${b.name} under other sizes and states, so it stays there.`); put(b, no ? null : ++n, why); }
    for (const b of inLook(now)) if (!picked.some(x => x.b.id === b.id)) { if (b.look_yours) { told.push(`The person wants to look at ${b.name} first, so it stays with these.`); put(b, ++n, b.why); } else put(b, null, null); }
    this.emit({ type: "design", project: design.project_id, design: design.id }); return told;
  }
  /** The person decides whether a board is one to look at first. */
  look(design: Design, b: Board, first: boolean) {
    this.mustBeHere(design.project_id, design.id, b.id); if ((b.look !== null) === first) return;
    this.run("update board set look=?, look_yours=1 where id=?", first ? Math.max(0, ...inLook(this.boards(design.id)).map(x => x.look!)) + 1 : null, b.id); this.emit({ type: "design", project: design.project_id, design: design.id });
  }

  /**
   * The person puts a board in another design of the same project, or in a new one. What was said and decided about it goes along, and its
   * old address leads to it. Versions that were closed keep it as it was, under a board that only they have. Moved back, everything is as before.
   */
  move(ref: string, to: { design?: string; name?: string }): { ref: string; design: string } {
    const { project, design: from, board: b } = this.thing(ref); if (!b || !from) throw new UserError("Say which board."); this.mustBeHere(project.id, from.id, b.id);
    let into: Design;
    if (to.name !== undefined) {
      const name = line(to.name, 80, "The name"); if (!name) throw new UserError("Give the group a name.");
      if (this.designs(project.id).some(d => sameName(d.name, name))) throw new UserError(`There is already a group called “${name}” in ${project.name}.`);
      const slug = slugOf(name); if (!slug) throw new UserError("Give it a name with letters in it.");
      // An archived one can still have that address.
      const id = this.run("insert into design(id,project_id,slug,name,at) values(?,?,?,?,?)", this.fresh("design"), project.id, this.freeSlug(slug, s => !!this.get("select 1 from design where project_id=? and slug=?", project.id, s)), name, Date.now());
      this.run("insert into version(design_id,n,at) select id,1,at from design where id=?", id); this.run("insert into tidy(kind,id,named) values('design',?,?)", id, Date.now()); into = this.get<Design>("select * from design where id=?", id)!;
    } else { const t = this.thing(String(to.design)); if (t.kind !== "design" || t.project.id !== project.id) throw new UserError("Pick a group in the same project."); into = t.design!; this.mustBeHere(project.id, into.id); }
    if (into.id === from.id) return { ref, design: into.name };
    if (this.get("select 1 from page where board_id=? and state in ('sent','working','asked')", b.id)) throw new UserError(`An agent is building ${b.name} right now. Move it once that is done, or take it back first.`);
    if (this.clash("board", b, this.boards(into.id))) throw new UserError(`${into.name} already has a board called “${b.name}”. Rename one of them first.`);
    const here = this.openVersion(from.id), there = this.openVersion(into.id), back = this.get<{ slug: string; was: string }>("select slug, was from moved where design_id=? and board_id=?", into.id, b.id), was = back && JSON.parse(back.was) as Was, left = was?.ghost && !this.isThere(was.ghost) && !this.get("select 1 from rev g where g.board_id=?1 and g.hash is not null and not exists(select 1 from rev r where r.board_id=?2 and r.rev=g.rev and r.hash=g.hash)", was.ghost, b.id) ? was.ghost : null; // Going back to a version can have made what stayed for it a board of its own again, and that may have been drawn on.
    // Where it leaves: the closed versions still have it.
    let ghost: number | null = null; const slug = b.slug;
    if (this.get("select 1 from rev where board_id=? and version<?", b.id, here)) {
      this.run("update board set slug='' where id=?", b.id);
      ghost = this.run("insert into board(id,design_id,slug,name,w,h,sort,next_el) values(?,?,?,?,?,?,?,?)", this.fresh("board"), from.id, slug, b.name, b.w, b.h, b.sort, b.next_el);
      this.run("insert into rev select ?, rev, version, session_id, hash, op, at from rev where board_id=? and version<?", ghost, b.id, here); this.run("insert into rev values(?,?,?,null,null,null,?)", ghost, this.head(b.id).rev + 1, here, Date.now());
      this.run("update left_out set board_id=? where design_id=? and board_id=?", ghost, from.id, b.id);
      this.run("insert or ignore into rev select ?, r.rev, r.version, r.session_id, r.hash, r.op, r.at from held h join rev r on r.board_id=h.board_id and r.rev=h.rev where h.design_id=? and h.board_id=?", ghost, from.id, b.id); this.run("update held set board_id=? where design_id=? and board_id=?", ghost, from.id, b.id);
    }
    this.run("insert or replace into moved values(?,?,?,?,?)", from.id, slug, b.id, JSON.stringify({ sort: b.sort, look: b.look, yours: b.look_yours, ghost, version: here } satisfies Was), Date.now());
    // Where it arrives: everything on it belongs to the version that is open there. Back where it was, each version has its own again.
    this.run("update rev set version=? where board_id=?", there, b.id);
    if (was && left) { for (const r of this.all<{ rev: number; version: number }>("select rev, version from rev where board_id=? and hash is not null", left)) this.run("update rev set version=? where board_id=? and rev=?", r.version, b.id, r.rev); this.run("update left_out set board_id=? where board_id=?", b.id, left); for (let n = was.version; n < there; n++) this.run("insert or ignore into left_out values(?,?,?)", into.id, n, b.id); this.run("update or replace held set board_id=? where board_id=?", b.id, left); this.run("update version set name=name where design_id=? and closed_at is not null", into.id); this.run("delete from rev where board_id=?", left); this.run("delete from board where id=?", left); }
    const free = (s: string) => this.freeSlug(s, s => !!this.get("select 1 from board where design_id=? and slug=?", into.id, s)), at = back ? free(back.slug) : free(slug);
    const before = this.movedTo(into.id, at)?.board; if (before && before.id !== b.id) this.remember(`${project.slug}/${into.slug}/${at}`, "board", before.id); // That address led to another one until now.
    this.run("update board set design_id=?, slug=?, sort=?, look=?, look_yours=? where id=?", into.id, at, was ? was.sort : this.get<{ n: number }>("select coalesce(max(sort),0)+1 n from board where design_id=?", into.id)!.n, was?.look ?? null, was?.yours ?? null, b.id);
    if (back) this.run("delete from moved where design_id=? and board_id=?", into.id, b.id);
    this.run("update decision set design_id=? where design_id=? and board_id=?", into.id, from.id, b.id);
    for (const c of this.comments(from.id)) this.goesAlong(c, b.id, into.id);
    this.run("update design set done=null where id=? and done is not null", into.id);
    for (const d of [from, into]) this.emit({ type: "design", project: project.id, design: d.id });
    return { ref: `${project.slug}/${into.slug}/${at}`, design: into.name };
  }

  /** A number that no comment has or had there. */
  nextComment(design: number): number { return this.get<{ n: number }>("select max(next_comment, (select coalesce(max(n), 0) + 1 from comment where design_id=?1), (select coalesce(max(n), 0) + 1 from moved_comment where design_id=?1)) n from design where id=?1", design)!.n; }
  /** What was said about a board goes along with it. What was said about several stays in the design while any of them is there. It stays about all of them: only a person chooses that. */
  goesAlong(c: Comment, board: number, into: number) {
    if (c.boards ? !this.about(c).some(a => a.id === board) || this.isIn(c.design_id, this.about(c)) : c.board_id !== board) return;
    const old = this.get<{ n: number }>("select n from moved_comment m where design_id=? and comment_id=? and not exists(select 1 from comment where design_id=m.design_id and n=m.n)", into, c.id)?.n, n = old ?? this.nextComment(into);
    this.run("update design set next_comment=max(next_comment,?) where id=?", n + 1, into); if (old !== undefined) this.run("delete from moved_comment where design_id=? and n=?", into, n);
    this.run("insert or replace into moved_comment values(?,?,?)", c.design_id, c.n, c.id); this.run("update comment set design_id=?, n=?, version=? where id=?", into, n, this.openVersion(into), c.id);
  }

  private isIn(design: number, about: { id: number }[]) { return about.some(a => this.get("select 1 from board where id=? and design_id=?", a.id, design)); }
  /** What a comment is about and is in its design. The others are elsewhere for now, and nothing is shown or said of them there. */
  private aboutIn(c: Pick<Comment, "boards" | "design_id">): About[] { return this.about(c).filter(a => this.isIn(c.design_id, [a])); }
  /** What was said and decided about a board is where the board is. It may have been moved while that was gone, or on another Mac. */
  astray() {
    for (const x of this.all<{ id: number; board: number; design: number }>("select c.id, b.id board, b.design_id design from comment c join board b on b.id=c.board_id where b.design_id<>c.design_id and c.n>0 union all select c.id, b.id, b.design_id from comment c, json_each(c.boards) a join board b on b.id=json_extract(a.value, '$.id') where c.boards is not null and b.design_id<>c.design_id and c.n>0")) { const c = this.get<Comment>("select * from comment where id=?", x.id)!; if (c.design_id !== x.design) this.goesAlong(c, x.board, x.design); }
    this.run("update decision set design_id=(select design_id from board where id=board_id) where id in (select d.id from decision d join board b on b.id=d.board_id where b.design_id<>d.design_id)");
  }

  /** Takes it out of every list, or brings it back as it was. Nothing in it changes, and what is in it goes along. If something else took its name meanwhile, it needs a new one to come back. */
  putAway(ref: string, away: boolean, name?: string) {
    if (!away && name?.trim()) this.rename(ref, name);
    const t = this.thing(ref), x = t.board ?? t.design ?? t.project;
    if (!away && this.clash(t.kind, x, this.beside(t))) throw new NameTaken(`Another ${t.kind} is called “${x.name}” now. Give this one a new name to bring it back.`);
    this.setAway(t.kind, t.id, away); this.emit({ type: "design", project: t.project.id, design: t.design?.id });
  }
  private setAway(kind: Kind, id: number, away: boolean) {
    this.run("insert into tidy(kind,id,away) values(?,?,?) on conflict do update set away=excluded.away", kind, id, away ? Date.now() : null); if (away) return;
    // A comment that was on its way when its board went out of sight goes out now.
    const at = { board: "c.board_id", design: "d.id", project: "d.project_id" }[kind];
    for (const c of this.all<{ id: number; design_id: number; board_id: number; project_id: number }>(`select c.id, c.design_id, c.board_id, d.project_id from comment c join design d on d.id=c.design_id where c.state='sent' and c.handed_at is null and (${at}=?1${kind === "board" ? " or exists(select 1 from json_each(c.boards) where json_extract(value, '$.id')=?1)" : ""})`, id)) this.emit({ type: "comment", project: c.project_id, design: c.design_id, board: c.board_id || undefined, id: c.id });
  }

  /** The outermost of these that is archived. */
  archived(project: number, design?: number, board?: number): { kind: Kind; name: string; ref: string } | null {
    const away = (kind: Kind, id?: number) => !!id && this.isAway(kind, id);
    const kind = away("project", project) ? "project" : away("design", design) ? "design" : away("board", board) ? "board" : null; if (!kind) return null;
    const p = this.get<Project>("select * from project where id=?", project)!, d = kind !== "project" && this.get<Design>("select * from design where id=?", design!), b = kind === "board" && this.get<Board>("select * from board where id=?", board!);
    return { kind, name: (b || d || p).name, ref: [p, d, b].flatMap(x => (x ? [x.slug] : [])).join("/") };
  }
  /** Nobody draws on what the person put away. The answer says what happened and what to do. */
  mustBeHere(project: number, design?: number, board?: number) {
    const a = this.archived(project, design, board); if (!a) return;
    throw new UserError(`The person archived the ${a.kind} ${a.name} (${a.ref}), so nothing was saved. If your work belongs there, ask them to bring it back at ${linkTo("/?archive")}, then try again. If it is something else, give it another name.`);
  }
  archivedBoards(design: number): number { return this.get<{ n: number }>("select count(*) n from board where design_id=? and id in (select id from tidy where kind='board' and away is not null)", design)!.n; }

  /** What can be brought back, last archived first. What went along with something else comes back with it, so it isn't named. */
  archive(): Away[] {
    const of = <T>(kind: Kind) => this.all<T & { away: number }>(`select x.*, t.away from tidy t join ${kind} x on x.id=t.id where t.kind='${kind}' and t.away is not null`), pic = (b?: { hash: string; w: number; h: number }) => (b ? { hash: b.hash, w: b.w, h: b.h } : null);
    const out: Away[] = of<Project>("project").map(p => { const ds = this.designs(p.id); return { kind: "project" as const, ref: p.slug, name: p.name, inside: null, at: p.away, holds: ds.length, cover: pic(ds.map(d => this.boards(d.id)[0]).find(b => b)) }; });
    for (const d of of<Design>("design")) { if (this.archived(d.project_id)) continue; const p = this.get<Project>("select * from project where id=?", d.project_id)!, bs = this.boards(d.id); out.push({ kind: "design", ref: `${p.slug}/${d.slug}`, name: d.name, inside: p.name, at: d.away, holds: bs.length, cover: pic(bs[0]) }); }
    for (const b of of<Board>("board")) {
      const d = this.get<Design>("select * from design where id=?", b.design_id)!, hash = this.hashIn(b.id, 1e9); if (this.archived(d.project_id, d.id)) continue;
      const p = this.get<Project>("select * from project where id=?", d.project_id)!; out.push({ kind: "board", ref: `${p.slug}/${d.slug}/${b.slug}`, name: b.name, inside: d.name, at: b.away, holds: 0, cover: hash ? { hash, w: b.w, h: b.h } : null });
    }
    return out.sort((x, y) => y.at - x.at);
  }

  view(design: Design, version?: number) {
    const open = this.openVersion(design.id), project = this.get<Project>("select * from project where id=?", design.project_id)!;
    const boards = this.boards(design.id, version && version < open ? version : undefined);
    const seen = new Map(this.all<{ board_id: number; rev: number }>("select s.* from seen s join board b on b.id=s.board_id where b.design_id=?", design.id).map(x => [x.board_id, x.rev]));
    const away = new Set(this.all<{ id: number }>("select b.id from board b join tidy t on t.kind='board' and t.id=b.id and t.away is not null where b.design_id=?", design.id).map(x => x.id));
    const every = this.comments(design.id).filter(c => (c.boards ? this.aboutIn(c).some(a => !away.has(a.id)) : !away.has(c.board_id))), beside = this.openVariants(design.id), pages = this.pages(design.id), images = new Map(pages.map(p => [p.board_id, p.image])), hash = new Map(boards.map(b => [b.id, b.hash]));
    /** How much was decided on each board. `moves` goes up with every decision and every undo, so the page knows when to ask for the list again. */
    const decided: Record<number, { n: number; moves: number }> = {}, tally = (b: number, n: number, moves: number) => { const d = (decided[b] ??= { n: 0, moves: 0 }); d.n += n; d.moves += moves; };
    for (const c of every) if (c.state === "kept") tally(c.board_id, 1, 0);
    for (const x of this.all<{ b: number; n: number }>("select v.board_id b, count(*) n from variant v join board b on b.id=v.board_id where b.design_id=? and v.state<>'open' group by v.board_id", design.id)) tally(x.b, x.n, 0);
    for (const x of this.all<{ b: number; n: number; gone: number }>("select board_id b, count(*) + count(undone) n, sum(undone is null and (kind='delete' or (kind='keep' and json_extract(data, '$.page') is not null))) gone from decision where design_id=? group by board_id", design.id)) tally(x.b, x.gone, x.n);
    const comments = every.filter(c => c.state !== "kept").map(({ undo_to, withdrawn: _, review: __, ...c }) => ({ ...c, rect: c.rect ? JSON.parse(c.rect) as Rect : null, trail: c.trail ? trailOf(JSON.parse(c.trail)) : null, built: c.built ? JSON.parse(c.built) as Shown : null, before: c.boards ? null : this.hashAt(c.board_id, c.rev),
      /** For one on the whole design, the boards it is about that are there now, with what each was before it. `changed`: it isn't that any more. */
      boards: c.boards ? this.about(c).flatMap(a => { const now = hash.get(a.id), before = this.hashAt(a.id, a.rev); return now ? [{ id: a.id, before, changed: before !== now }] : []; }) : null, same: c.state === "done" && this.unchanged(c, hash.get(c.board_id) ?? null, beside, images.get(c.board_id)), msgs: this.messages(c.id).map(m => ({ who: m.who, text: m.text, options: m.options ? JSON.parse(m.options) as string[] : null })),
      /** Which of the messages can still be changed: what the person said last, until an agent has it. */ edits: this.editable(c) ? this.lastWords(this.messages(c.id), undo_to !== null) : null, /** The person's last words are a reply that no agent has read yet. */ reply: undo_to !== null }));
    const variants = beside.map(v => ({ id: v.id, board_id: v.board_id, el: v.el, hash: v.hash, by: v.session_id, other: this.drewFirst(v) }));
    const here = this.all<Session & { at: number }>("select s.*, v.at from visit v join session s on s.id=v.session_id where v.design_id=? order by v.at desc limit 12", design.id);
    /** What an agent changed on a board that the person saw before: how it was then, and who changed it since. */
    const since = (b: Board & { rev: number; hash: string; session_id: number | null }) => {
      const s = seen.get(b.id) ?? 0, was = s && s < b.rev && b.session_id !== null ? this.hashAt(b.id, s) : null; if (!was || was === b.hash) return null;
      return { hash: was, by: this.all<{ s: number }>("select session_id s from rev where board_id=? and rev>? and session_id is not null group by session_id order by max(rev) desc", b.id, s).map(x => x.s) };
    };
    const changed = new Map(version && version < open ? [] : boards.map(b => [b.id, since(b)]));
    const more = new Set([...boards.map(b => b.session_id), ...[...changed.values()].flatMap(x => x?.by ?? []), ...comments.flatMap(c => [c.to_session, ...c.msgs.map(m => Number(/^s(\d+)$/.exec(m.who)?.[1]) || null)]), ...variants.flatMap(v => [v.by, v.other]), ...pages.flatMap(p => [p.to_session, ...p.talk.map(m => Number(/^s(\d+)$/.exec(m.who)?.[1]) || null)])].filter((x): x is number => !!x && !here.some(h => h.id === x)));
    const sessions = [...here, ...[...more].map(id => this.get<Session>("select * from session where id=?", id)).filter(x => !!x)].map(s => this.who(s!));
    const yours = this.yours();
    return {
      seq: this.seq, project: { slug: project.slug, name: project.name, root: project.key.replace(/\/\.(git|bare)$/, "") }, design: { id: design.id, slug: design.slug, name: design.name, about: design.about, done: design.done }, /** The others in this project, where a board can be moved to. */ groups: this.designs(project.id).filter(d => d.id !== design.id).sort((a, b) => Number(!!a.done) - Number(!!b.done) || b.at - a.at).map(d => ({ slug: d.slug, name: d.name })),
      /** Old addresses of boards that the person moved elsewhere. */ moved: Object.fromEntries(this.all<{ was: string; ref: string }>("select m.slug was, p.slug||'/'||d.slug||'/'||b.slug ref from moved m join board b on b.id=m.board_id join design d on d.id=b.design_id join project p on p.id=d.project_id where m.design_id=? and b.design_id<>m.design_id", design.id).map(x => [x.was, x.ref])), open, version: version && version < open ? version : open,
      boards: boards.map(b => ({ id: b.id, slug: b.slug, name: b.name, w: b.w, h: b.h, look: version && version < open ? null : b.look, /** Others are to be looked at first. */ rest: !(version && version < open) && b.look === null && boards.some(b => b.look !== null), why: b.why, rev: b.rev, hash: b.hash, by: b.session_id, at: b.at, seen: seen.get(b.id) ?? 0, since: changed.get(b.id) ?? null })),
      versions: this.versions(design.id).map(v => ({ ...v, changes: this.get<{ n: number }>("select count(*) n from rev r join board b on b.id=r.board_id where b.design_id=? and r.version=?", design.id, v.n)!.n, asked: this.all<{ t: string }>(`select (select m.text from msg m ${inTurn} where m.comment_id=c.id order by ${told} limit 1) t from comment c where c.design_id=? and c.version=? and c.state in ('done','kept') and c.withdrawn is null order by c.n limit 4`, design.id, v.n).map(x => x.t) })),
      comments, variants, sessions, pages: version && version < open ? [] : pages, decided, needing: this.needing(design.id, yours),
      elsewhere: this.elsewhere(design.id, yours), /** Other designs with comments that weren't sent. */ left: this.unsent().filter(u => u.design !== design.id), progress: this.progress(design.id), waits: yours.map(waits), archived: away.size,
    };
  }

  /** Other designs that need the person, and which boards in each. */
  private elsewhere(design: number, all: Yours[]) {
    return [...new Set(all.map(y => y.design))].filter(id => id !== design).map(id => {
      const x = this.get<{ p: string; ps: string; d: string; ds: string }>("select p.name p, p.slug ps, d.name d, d.slug ds from design d join project p on p.id=d.project_id where d.id=?", id)!;
      return { project: x.p, design: x.d, ref: `${x.ps}/${x.ds}`, needing: this.needing(id, all) };
    });
  }

  private who(s: Session) { return { id: s.id, harness: s.harness, task: s.task, folder: s.dir ? basename(s.dir) : null, ended: !!s.ended, seen: this.lastSeen(s) }; }

  /* ---- drawing ---- */

  private seenOp<T>(op: string | undefined): T | null { if (!op) return null; const r = this.get<{ result: string }>("select result from op where op=?", op); return r ? { ...JSON.parse(r.result), replay: true } : null; }
  private saveOp<T>(op: string | undefined, r: T): T { if (op) this.run("insert into op values(?,?,?)", op, JSON.stringify(r), Date.now()); return r; }

  private addRev(board: number, doc: Doc, design: Design, session: number | null, op: string | undefined, marks: Map<string, Mark>, changed: Iterable<string>): number {
    if (doc.html.length > MAX_HTML) throw new UserError(`That board is ${(doc.html.length / 1e6).toFixed(1)} MB of HTML; the limit is ${MAX_HTML / 1048576} MB. Link images instead of putting them in the HTML.`);
    this.touched.add(board);
    const rev = this.head(board).rev + 1, hash = this.putBlob(doc.html);
    this.run("insert into rev values(?,?,?,?,?,?,?)", board, rev, this.openVersion(design.id), session, hash, op ?? null, Date.now());
    if (doc.next !== this.head(board).doc.next) this.run("update board set next_el=? where id=?", doc.next, board);
    for (const el of changed) { const m = marks.get(el)!; this.run("insert into mark values(?,?,?,?) on conflict do update set own=excluded.own, kids=excluded.kids", board, el, m.own, m.kids); }
    this.keep(board, { rev, hash, doc, marks, bytes: doc.html.length * 4 + 2000 });
    this.emit({ type: "board", project: design.project_id, design: design.id, board, rev });
    return rev;
  }

  private addVariant(op: string | undefined, board: Board, design: Design, el: string | null, base: number, session: number | null, html: string, edits: Edit[] | null): number {
    const id = this.run("insert into variant(id,op,board_id,el,base,head,session_id,hash,edits,state,at) values(?,?,?,?,?,?,?,?,?,'open',?)", this.fresh("variant"), op ?? null, board.id, el, base, this.head(board.id).rev, session, this.putBlob(html), edits && JSON.stringify(edits), Date.now());
    this.emit({ type: "variant", project: design.project_id, design: design.id, board: board.id, id });
    return id;
  }

  /**
   * An agent names a board within a design. If it knows another board by that address, wherever that is by now, it hears that there
   * are two. The same as `resolve` does for a whole address.
   */
  means(design: Design, board: string, by: number) {
    const slug = slugOf(board), now = this.get<{ id: number }>("select id from board where design_id=? and slug=?", design.id, slug); if (!now) return;
    const its = (ref: string) => { try { return this.find(ref).design.id === design.id; } catch (e) { if (e instanceof UserError) return false; throw e; } };
    for (const k of this.all<{ ref: string; id: number; design: number; slug: string }>("select k.ref, b.id, b.design_id design, b.slug from knew k join board b on b.id=k.id where k.session_id=? and k.kind='board' and b.id<>?", by, now.id)) {
      const cut = k.ref.lastIndexOf("/"); if (k.ref.slice(cut + 1) !== slug || (k.design !== design.id && !its(k.ref.slice(0, cut)))) continue; const at = k.design === design.id ? k.slug : this.nowAt("board", k.id);
      throw new TwoOf(`“${slug}” is another board now, which the person's other Mac had by that name. The one you worked on is “${at}”. Nothing was saved. Say “${at}” if you mean that, or read “${slug}” first if you mean the other one.`, by, k.ref);
    }
    this.run("insert or ignore into named values(?,'board',?)", by, now.id);
  }

  /** Puts a whole board down, new or replaced. A replacement must say which revision it was based on. */
  write(design: Design, a: { board: string; name?: string; html: string; w?: number; h?: number; base?: number; op?: string }, session: number | null): WriteResult {
    const again = this.seenOp<WriteResult>(a.op); if (again) return again;
    const slug = slugOf(a.board); if (!slug) throw new UserError("The board needs a name.");
    if (/^v\d+$/.test(slug)) throw new UserError(`"${slug}" is how versions are written. Give the board another name.`);
    if (!a.html.trim()) throw new UserError("The board's HTML is empty.");
    for (const x of [a.w, a.h]) if (x !== undefined && !(Number.isInteger(x) && x >= 16 && x <= 20000)) throw new UserError("A board's width and height are whole numbers of pixels, 16 to 20000.");
    // Its exact address is that board and no other: an agent that read it holds its revision.
    // Of two that were drawn on two Macs under this name, it says which one it means.
    if (session) this.means(design, slug, session);
    let b = (a.board.trim() === slug && this.get<Board>("select * from board where design_id=? and slug=?", design.id, slug)) || this.called<Board>("board", "design_id", design.id, a.board) || null;
    this.mustBeHere(design.project_id, design.id, b?.id);
    const gone = b && this.isThere(b.id) ? null : this.movedTo(design.id, slug); if (gone) throw new UserError(`The person moved ${gone.board.name} to ${gone.design.name}, so nothing was saved. It is ${this.get<Project>("select * from project where id=?", design.project_id)!.slug}/${gone.design.slug}/${gone.board.slug} now, at revision ${this.head(gone.board.id).rev}. Draw it there, or give this one another name.`);
    this.goesOn(design);
    if (!b) {
      const sort = this.get<{ n: number }>("select coalesce(max(sort),0)+1 n from board where design_id=?", design.id)!.n;
      const id = this.run("insert into board(id,design_id,slug,name,w,h,sort) values(?,?,?,?,?,?,?)", this.fresh("board"), design.id, slug, a.name?.trim() || a.board.trim(), a.w ?? 1440, a.h ?? 900, sort);
      b = this.get<Board>("select * from board where id=?", id)!;
    }
    this.touched.add(b.id);
    const head = this.head(b.id);
    if (head.hash !== null && a.base === undefined) throw new UserError(`${b.name} already exists, at revision ${head.rev}. To replace it, read it first and pass base. To change part of it, edit it.`);
    if (a.base !== undefined && a.base > head.rev) throw new UserError(`${b.name} is only at revision ${head.rev}, so base ${a.base} can't be right.`);
    const doc = withIds(a.html, head.doc.next, this.tail);
    if (head.hash !== null && a.base! < head.rev) {
      const id = this.addVariant(a.op, b, design, null, a.base!, session, doc.html, null);
      return this.saveOp(a.op, { board: b.slug, rev: head.rev, variants: [id], applied: 0 });
    }
    // A name the person gave stays.
    if (a.name || a.w || a.h) this.run("update board set name=coalesce(?,name), w=coalesce(?,w), h=coalesce(?,h) where id=?", (!this.isNamed("board", b.id) && a.name?.trim()) || null, a.w ?? null, a.h ?? null, b.id);
    // Only what really changed is marked, so rewriting a board doesn't make every element look new.
    const rev = head.rev + 1, marks = new Map<string, Mark>(), changed: string[] = [];
    for (const node of doc.nodes) {
      if (!node.id) continue;
      const was = head.doc.byId.get(node.id), o = was === undefined ? undefined : head.doc.nodes[was]!;
      const same = o && head.doc.html.slice(o.start, o.end) === doc.html.slice(node.start, node.end);
      const m = same ? (head.marks.get(node.id) ?? { own: 0, kids: 0 }) : { own: rev, kids: rev };
      marks.set(node.id, m); if (!same) changed.push(node.id);
    }
    return this.saveOp(a.op, { board: b.slug, rev: this.addRev(b.id, doc, design, session, a.op, marks, changed), variants: [], applied: 1 });
  }

  /**
   * Changes elements. An edit lands if nobody has changed that element since the revision it was based on.
   * Otherwise it is kept beside the board as another version of it, for a person to choose.
   */
  edit(design: Design, b: Board, a: { base: number; edits: Edit[]; op?: string }, session: number | null): WriteResult {
    const again = this.seenOp<WriteResult>(a.op); if (again) return again;
    this.mustBeHere(design.project_id, design.id, b.id);
    this.touched.add(b.id);
    const head = this.head(b.id);
    if (head.hash === null) throw new UserError(`${b.name} was removed.`);
    if (!Number.isInteger(a.base) || a.base < 1 || a.base > head.rev) throw new UserError(`base must be the revision you read, 1 to ${head.rev}.`);
    if (!a.edits.length) throw new UserError("There are no edits.");
    this.goesOn(design);
    const rev = head.rev + 1, marks = new Map(head.marks), changed = new Set<string>(), clash: Edit[] = [];
    let doc = head.doc;
    for (const e of a.edits) {
      const kind = kindOf(e), i = doc.byId.get(e.el);
      if (i === undefined) {
        if (!marks.has(e.el) && !this.wasAt(b.id, a.base, e.el)) throw new UserError(`${b.name} has no element ${e.el}. Read the board again for its current elements.`);
        clash.push(e); continue;
      }
      if (this.clashes(doc, i, kind, marks, a.base, rev)) { clash.push(e); continue; }
      const before = doc, node = doc.nodes[i]!, up = node.parent >= 0 ? doc.nodes[node.parent]!.id : null;
      doc = applyEdit(doc, e);
      const mark = (id: string | null, k: "own" | "kids") => { if (!id) return; const m = { ...(marks.get(id) ?? { own: 0, kids: 0 }) }; m[k] = rev; marks.set(id, m); changed.add(id); };
      if (kind === "remove") for (const k of [i, ...descendants(before, i)]) mark(before.nodes[k]!.id, "own");
      else mark(e.el, "own");
      if (kind === "text" || kind === "html" || kind === "prepend" || kind === "append") mark(e.el, "kids");
      if (kind === "remove" || kind === "before" || kind === "after" || kind === "html") mark(up, "kids");
      for (const n of doc.nodes) if (n.id && !before.byId.has(n.id)) mark(n.id, "own");
      if (kind === "html") { const at = doc.byId.get(e.el); if (at !== undefined) for (const k of descendants(doc, at)) mark(doc.nodes[k]!.id, "own"); }
    }
    const landed = a.edits.length - clash.length;
    const at = landed ? this.addRev(b.id, doc, design, session, a.op, marks, changed) : head.rev;
    const variants: number[] = [];
    if (clash.length) {
      // Shown as the board would look with this agent's edits: on today's board, or on the one it read if the element is gone.
      let alt = clash.every(e => doc.byId.has(e.el)) ? doc : index(this.blob(this.hashAt(b.id, a.base)!), doc.next, this.tail);
      for (const e of clash) if (alt.byId.has(e.el)) alt = applyEdit(alt, e);
      variants.push(this.addVariant(a.op, b, design, clash.length === 1 ? clash[0]!.el : null, a.base, session, alt.html, clash));
    }
    return this.saveOp(a.op, { board: b.slug, rev: at, variants, applied: landed });
  }

  private wasAt(board: number, rev: number, el: string) { const h = this.hashAt(board, rev); return !!h && this.blob(h).includes(`data-id="${el}"`); }

  /** `now` is the revision being built: an earlier edit in the same call is ours, not somebody else's. */
  private clashes(doc: Doc, i: number, kind: string, marks: Map<string, Mark>, base: number, now: number): boolean {
    const newer = (r: number | undefined) => r !== undefined && r > base && r !== now;
    const m = marks.get(doc.nodes[i]!.id!);
    if (kind === "before" || kind === "after" || kind === "prepend" || kind === "append") return false; // Adding beside something takes nothing away.
    if (newer(m?.own)) return true;
    if (kind === "style" || kind === "attrs") return false;
    if (newer(m?.kids)) return true;
    return descendants(doc, i).some(k => { const x = marks.get(doc.nodes[k]!.id ?? ""); return newer(x?.own) || newer(x?.kids); });
  }

  /** Puts the named boards first, in this order; the others follow as they were. */
  order(design: Design, first: string[]): string[] {
    this.mustBeHere(design.project_id, design.id);
    const now = this.all<Board>("select * from board where design_id=? order by sort, id", design.id), names = [...new Set(first.map(s => slugOf(s.split("/").pop()!)))];
    const head = names.map(n => { const b = now.find(b => b.slug === n); if (!b) throw new UserError(`${design.name} has no board "${n}". It has: ${this.boards(design.id).map(b => b.slug).join(", ") || "none yet"}.`); return b; });
    [...head, ...now.filter(b => !head.includes(b))].forEach((b, i) => { if (b.sort !== i + 1) this.run("update board set sort=? where id=?", i + 1, b.id); });
    this.emit({ type: "design", project: design.project_id, design: design.id });
    return this.boards(design.id).map(b => b.slug);
  }

  removeBoard(design: Design, b: Board, session: number | null): number {
    this.mustBeHere(design.project_id, design.id, b.id);
    this.touched.add(b.id);
    const head = this.head(b.id); if (head.hash === null) return head.rev;
    this.run("insert into rev values(?,?,?,?,null,null,?)", b.id, head.rev + 1, this.openVersion(design.id), session, Date.now());
    this.forget(b.id); this.emit({ type: "board", project: design.project_id, design: design.id, board: b.id, rev: head.rev + 1 });
    return head.rev + 1;
  }

  /* ---- two versions of one board ---- */

  openVariants(design: number): (Variant & { slug: string })[] { return this.all(`select v.*, b.slug from variant v join board b on b.id=v.board_id where b.design_id=? and v.state='open' and ${here("board", "b.id")} order by v.id`, design); }

  /** Keep the board as it is, or take the other version. Either way both stay in the history. `neither`: the board stays only until something else is drawn. */
  choose(id: number, take: boolean, neither = false, said?: string): { board: string; rev: number; decision: number } {
    const v = this.get<Variant>("select * from variant where id=?", id); if (!v) throw new UserError("That version is gone.");
    if (v.state !== "open") throw new UserError("That was already decided.");
    const b = this.get<Board>("select * from board where id=?", v.board_id)!, design = this.get<Design>("select * from design where id=?", b.design_id)!;
    this.setVariant(v, design, take ? "taken" : "dropped");
    this.touched.add(b.id);
    const head = this.head(b.id); let rev = head.rev;
    if (take) {
      let doc: Doc | null = null;
      if (v.edits) { const edits = JSON.parse(v.edits) as Edit[]; if (edits.every(e => head.doc.byId.has(e.el))) { doc = head.doc; for (const e of edits) if (doc.byId.has(e.el)) doc = applyEdit(doc, e); } }
      doc ??= withIds(this.blob(v.hash), head.doc.next, this.tail);
      rev = this.replaceAll(b.id, design, doc, v.session_id);
    }
    this.markSeen(b.id, rev); // The person just looked at it.
    return { board: b.slug, rev, decision: this.decide(design.id, b.id, "choose", { variant: id, was: head.rev, became: rev, neither, said } satisfies Chosen) };
  }
  private setVariant(v: Variant, design: Design, state: Variant["state"]) { this.run("update variant set state=? where id=?", state, v.id); this.emit({ type: "variant", project: design.project_id, design: design.id, board: v.board_id, id: v.id }); }

  private replaceAll(board: number, design: Design, doc: Doc, session: number | null): number {
    const { marks, changed } = this.differ(board, doc, this.head(board).rev + 1); return this.addRev(board, doc, design, session, undefined, marks, changed);
  }
  /** Revisions of a board came from another Mac, and are in the table by now. This is what the last of them, or none, makes of it here. */
  follow(board: number, rev: number, hash: string | null, was: Head) {
    this.touched.add(board); this.keep(board, was); if (hash === null) return this.forget(board);
    const doc = index(this.blob(hash), was.doc.next, this.tail), next = withIds(doc.html, was.doc.next).next, { marks, changed } = this.differ(board, doc, rev);
    for (const el of changed) { const m = marks.get(el)!; this.run("insert into mark values(?,?,?,?) on conflict do update set own=excluded.own, kids=excluded.kids", board, el, m.own, m.kids); }
    this.run("update board set next_el=max(next_el,?) where id=?", next, board); this.forget(board);
  }
  /** Which elements aren't as they were, from this revision on. */
  private differ(board: number, doc: Doc, rev: number): { marks: Map<string, Mark>; changed: string[] } {
    const head = this.head(board), marks = new Map<string, Mark>(), changed: string[] = [];
    for (const node of doc.nodes) {
      if (!node.id) continue;
      const w = head.doc.byId.get(node.id), o = w === undefined ? undefined : head.doc.nodes[w]!;
      if (o && head.doc.html.slice(o.start, o.end) === doc.html.slice(node.start, node.end)) marks.set(node.id, head.marks.get(node.id) ?? { own: 0, kids: 0 });
      else { marks.set(node.id, { own: rev, kids: rev }); changed.push(node.id); }
    }
    return { marks, changed };
  }

  /* ---- what the person decided, and taking it back ---- */

  private decide(design: number, board: number, kind: Decision["kind"], data: object): number { return this.run("insert into decision(id,design_id,board_id,kind,data,at) values(?,?,?,?,?,?)", this.fresh("decision"), design, board, kind, JSON.stringify(data), Date.now()); }

  /**
   * Takes back one decision, or the last one on a design that wasn't taken back yet, if it was made in the last hour:
   * a stray key shouldn't open something again from weeks ago. Everything is as it was before it, and what agents drew
   * on other parts of the board since stays. If that can't be, it says why and nothing changes.
   */
  undo(which: { id: number } | { design: number }): { ref: string; /** Null when it was about the whole design. */ board: string | null; kind: Decision["kind"]; n: number; neither: boolean; /** The comment went out again. */ again?: boolean; off?: CalledOff; /** Of what was sent: how many had an answer by then and stay, and whether an agent is told to leave the rest. */ stays?: number; told?: boolean } {
    const d = "id" in which ? this.get<Decision>("select * from decision where id=?", which.id) : this.get<Decision>("select * from decision where design_id=? and undone is null and kind not in ('build','send') and id not in (select decision_id from decided_on) order by id desc limit 1", which.design); // A stray key never stops a build, or takes back what was sent.
    if (!d) throw new UserError("There is nothing to undo.");
    if ("design" in which && d.at < Date.now() - RECENT) throw new UserError("Nothing was decided here lately. Older decisions can be undone under Decided, on their board.");
    if (d.undone) throw new UserError("That was already undone.");
    const b = d.board_id ? this.get<Board>("select * from board where id=?", d.board_id)! : null, design = this.get<Design>("select * from design where id=?", d.design_id)!, data = JSON.parse(d.data);
    const ref = `${this.get<Project>("select * from project where id=?", design.project_id)!.slug}/${design.slug}`, away = this.archived(design.project_id, design.id, d.kind === "build" ? undefined : b?.id); if (away) throw new UserError(`The ${away.kind} ${away.name} is archived. Bring it back first, then this can be undone.`);
    if (d.kind === "build") { const off = this.callOff(design, (data as Built).build); this.run("update decision set undone=? where id=?", Date.now(), d.id); return { ref, board: null, kind: d.kind, n: off.boards, neither: false, off }; }
    if (d.kind === "send") { const back = this.unsend(d.id, data as Sent); this.run("update decision set undone=? where id=?", Date.now(), d.id); return { ref, board: null, kind: d.kind, neither: false, ...back }; }
    if (b && this.head(b.id).hash === null) throw new UserError(`${b.name} was removed since, so this can’t be undone.`);
    let n = 1, neither = false, again = false;
    if (d.kind === "keep") {
      const cs = (data as Kept).ids.map(id => this.get<Comment>("select * from comment where id=?", id)); n = cs.length;
      if ((data as Kept).page) { const p = this.page(d.board_id); if (p?.state !== "kept" || p.image !== (data as Kept).page) throw new UserError("The built page went on since, so this can’t be undone."); this.putPage(p, { state: "built" }); }
      for (const c of cs) { if (c?.state !== "kept") throw new UserError(`${c ? `Comment ${c.n}` : "A comment"} went on since, so this can’t be undone.`); this.put(c, { state: "done" }); this.catchUp(c.id); /* The person may have said more on another Mac while it was kept. */ }
    } else if (d.kind === "choose" && b) {
      const c = data as Chosen, v = this.get<Variant>("select * from variant where id=?", c.variant); neither = c.neither;
      if (!v || v.state === "open") throw new UserError("That choice is already open again.");
      if (c.became !== c.was) this.putBack(b, design, c);
      this.setVariant(v, design, "open");
    } else if (d.kind === "withdraw") again = this.giveBack(data as Withdrawn);
    else if (!this.isBack?.(d.id)) {
      const { comment: { id, ...rest }, msgs } = data as Deleted;
      if (rest.to_session && !this.get("select 1 from session where id=?", rest.to_session)) rest.to_session = null;
      if (id && !this.get("select 1 from comment where id=?", id)) rest.id = id; else rest.id = this.fresh("comment"); // An older version may have given its number to a newer comment, and one from another Mac may never have had one here.
      // On another Mac, its number may have gone to a comment as well.
      if (this.get("select 1 from comment where design_id=? and n=?", rest.design_id, rest.n)) { rest.n = this.nextComment(Number(rest.design_id)); this.run("update design set next_comment=? where id=?", Number(rest.n) + 1, rest.design_id); }
      const keys = Object.keys(rest), back = this.run(`insert into comment(${keys.join(",")}) values(${keys.map(() => "?").join(",")})`, ...keys.map(k => rest[k]));
      const said = msgs.map(m => this.run("insert into msg(id,comment_id,who,text,options,at) values(?,?,?,?,?,?)", this.fresh("msg"), back, m.who, m.text, m.options, m.at)); this.back?.(d.id, back, said); this.astray();
      this.emit({ type: "comment", project: design.project_id, design: design.id, board: b?.id, id: back });
      if (rest.state === "waiting") this.looked(this.get<Comment>("select * from comment where id=?", back)!);
    }
    this.run("update decision set undone=? where id=?", Date.now(), d.id);
    return { ref, board: b?.slug ?? null, kind: d.kind, n, neither, again };
  }

  /** The board without the version that was taken. */
  private putBack(b: Board, design: Design, c: Chosen) {
    this.touched.add(b.id);
    const head = this.head(b.id), at = (rev: number) => index(this.blob(this.hashAt(b.id, rev)!), head.doc.next), was = at(c.was), back = takeBack(was, at(c.became), head.doc);
    const no = (el: string | null) => new UserError(`${el === null ? b.name : `The ${nameOf(head.doc.byId.has(el) ? head.doc : was, el)}`} was changed again since, so this can’t be undone. Nothing was changed.`);
    if ("el" in back) throw no(back.el);
    let doc: Doc; try { doc = withIds(back.html, head.doc.next, this.tail); } catch { throw no(null); }
    if (doc.html !== back.html) throw no(null); // An element is somewhere else now, so it would be there twice.
    if (doc.html === head.doc.html) return;
    const by = this.get<{ s: number | null }>("select session_id s from rev where board_id=? and rev=?", b.id, head.rev === c.became ? c.was : head.rev)!.s;
    this.markSeen(b.id, this.replaceAll(b.id, design, doc, by));
  }

  /** What was decided on a board, the latest first, or with id 0 about the whole design. Only asked for when the person opens it. */
  decided(b: Pick<Board, "id" | "design_id">) {
    const how = new Map<string, { id: number; at: number; n: number; neither: boolean; was?: number; said?: string }>(), deleted: { kind: "deleted"; key: string; n: number; text: string; by: null; at: number; undo: number; with: number }[] = [], pages: { kind: "page"; key: string; by: null; at: number; undo: number; with: number }[] = [];
    for (const d of this.all<Decision>("select * from decision where design_id=? and board_id=? and undone is null order by id", b.design_id, b.id)) {
      if (d.kind === "build" || d.kind === "send") continue; const x = JSON.parse(d.data); if (d.kind === "keep" && (x as Kept).page) { pages.push({ kind: "page", key: `p${d.id}`, by: null, at: d.at, undo: d.id, with: 1 }); continue; } if (d.kind === "delete") { const { comment, msgs } = x as Deleted; deleted.push({ kind: "deleted", key: `d${d.id}`, n: Number(comment.n), text: msgs[0]?.text ?? "", by: null, at: d.at, undo: d.id, with: 1 }); continue; }
      const of = d.kind === "keep" ? (x as Kept).ids.map(i => `c${i}`) : d.kind === "withdraw" ? [`c${(x as Withdrawn).id}`] : [`v${(x as Chosen).variant}`];
      for (const k of of) how.set(k, { id: d.id, at: d.at, n: of.length, neither: !!x.neither, was: x.was, said: x.said });
    }
    const comments = this.all<Comment>("select * from comment where design_id=? and board_id=? and state='kept'", b.design_id, b.id).map(c => { const h = how.get(`c${c.id}`), ms = this.messages(c.id), last = ms.filter(m => m.who !== "you").pop(); return { kind: "comment" as const, back: c.withdrawn !== null, key: `c${c.id}`, n: c.n, text: ms[0]?.text ?? "", said: last?.text ?? "", by: Number(last?.who.slice(1)) || c.to_session, at: h?.at ?? c.updated, undo: h?.id ?? null, with: h?.n ?? 1 }; });
    const choices = this.all<Variant>("select * from variant where board_id=? and state<>'open'", b.id).map(v => { const h = how.get(`v${v.id}`), other = this.drewFirst(v), took = v.state === "taken"; return { kind: "choice" as const, key: `v${v.id}`, said: h?.said ?? this.tellOf(v, h?.was ?? v.head, other, h?.neither ? null : took), neither: h?.neither ?? false, by: took ? v.session_id : other, over: took ? other : v.session_id, at: h?.at ?? v.at, undo: h?.id ?? null, with: 1 }; });
    const items = [...comments, ...choices, ...deleted, ...pages].sort((a, b) => b.at - a.at || (b.undo ?? 0) - (a.undo ?? 0));
    return { items, sessions: [...new Set(items.flatMap(i => [i.by, i.kind === "choice" ? i.over : null]))].map(id => id && this.get<Session>("select * from session where id=?", id)).filter(s => !!s).map(s => this.who(s as Session)) };
  }
  /** What was chosen, as far as the HTML of both versions tells. `took` is null for neither. */
  private tellOf(v: Variant, was: number, other: number | null, took: boolean | null): string {
    const hash = this.hashAt(v.board_id, was), at = (h: string) => seenAt(index(this.blob(h), 1), v.el), t = tell(hash ? at(hash) : null, at(v.hash), { whole: v.el === null, same: v.session_id === other }); return took === null ? t.neither : t.said[took ? 1 : 0];
  }
  /** Whose version was on the board when the other one came. */
  private drewFirst(v: Variant): number | null { return this.get<{ s: number | null }>("select session_id s from rev where board_id=? and rev>? and rev<=? order by rev desc limit 1", v.board_id, v.base, v.head)?.s ?? null; }

  /* ---- versions ---- */

  versions(design: number): Version[] { return this.all("select * from version where design_id=? order by n desc", design); }

  closeVersion(design: Design, name: string): number {
    if (!name.trim()) throw new UserError("Give the version a name, so you can find it again.");
    const n = this.openVersion(design.id);
    if (!this.boards(design.id).length) throw new UserError("There is nothing to close yet: the design has no boards.");
    this.closes(design.id, n, name.trim());
    this.emit({ type: "version", project: design.project_id, design: design.id });
    return n + 1;
  }

  /** Closes the open version, and opens the next one. What is on the boards now is what it closes with, also where something came from another Mac that had closed more of them. */
  private closes(design: number, n: number, name: string, from: number | null = null) {
    this.run("update rev set version=?1 where version>?1 and board_id in (select id from board where design_id=?2)", n, design);
    this.run("update version set name=?, closed_at=? where design_id=? and n=?", name, Date.now(), design, n); this.leaveOut(design, n);
    this.run("insert into version(design_id,n,from_n,at) values(?,?,?,?)", design, n + 1, from, Date.now());
  }
  /** What was archived when a version closed was never in it, also once it is back. */
  private leaveOut(design: number, n: number) { this.run("delete from left_out where design_id=? and n=? and board_id in (select id from board where design_id=?)", design, n, design); this.run("insert or ignore into left_out select b.design_id, ?, b.id from board b join tidy t on t.kind='board' and t.id=b.id and t.away is not null where b.design_id=?", n, design); }

  /** Starts a new version that looks like an earlier one. Nothing that came between is lost. */
  goOnFrom(design: Design, from: number): number {
    const open = this.openVersion(design.id);
    if (from >= open) throw new UserError(from === open ? "That version is already open." : `There is no version ${from}.`);
    const old = this.boards(design.id, from), now = this.boards(design.id), back = old.filter(b => b.design_id === design.id && this.isAway("board", b.id));
    for (const b of back) if (this.clash("board", b, old)) throw new UserError(`Version ${from} has “${b.name}”, which is archived, and another of its boards has that name now. Bring it back from the archive under a new name first.`);
    this.closes(design.id, open, this.get<{ name: string | null }>("select name from version where design_id=? and n=?", design.id, open)!.name ?? `Before going back to ${from}`, from);
    // It looks the way that version did, so a board archived since then is back.
    for (const b of back) this.setAway("board", b.id, false);
    const its = new Set<number>();
    for (const b of old) { const id = this.hereAgain(design, b, old); its.add(id); this.touched.add(id); if (this.head(id).hash !== b.hash) this.replaceAll(id, design, withIds(this.blob(b.hash), this.head(id).doc.next, this.tail), null); }
    for (const b of now) if (!its.has(b.id)) this.removeBoard(design, b, null);
    this.emit({ type: "version", project: design.project_id, design: design.id });
    return open + 1;
  }

  /** The board of this design that shows what was in a version. One that belongs to another design by now stays what it is there, and this one gets its own again. */
  private hereAgain(design: Design, b: Board, all: Board[]): number {
    const slug = b.design_id === design.id ? b.slug : this.get<{ slug: string }>("select slug from moved where design_id=? and board_id=?", design.id, b.id)?.slug ?? b.slug, to = this.movedTo(design.id, slug)?.board;
    // Its address led to the one that was moved until now.
    if (to && !this.get("select 1 from board where design_id=? and slug=? and id in (select board_id from rev r where r.hash is not null and r.rev=(select max(rev) from rev where board_id=r.board_id))", design.id, slug)) this.remember(`${this.get<Project>("select * from project where id=?", design.project_id)!.slug}/${design.slug}/${slug}`, "board", to.id);
    if (b.design_id === design.id) return b.id; const free = this.get<Board>("select * from board where design_id=? and slug=?", design.id, slug); if (free && !this.isThere(free.id) && !all.some(x => x.id === free.id) /* That one is in the version too. */) return free.id;
    return this.run("insert into board(id,design_id,slug,name,w,h,sort) values(?,?,?,?,?,?,?)", this.fresh("board"), design.id, this.freeSlug(slug, s => !!this.get("select 1 from board where design_id=? and slug=?", design.id, s)), b.name, b.w, b.h, b.sort);
  }

  /* ---- comments ---- */

  messages(comment: number): Msg[] { return this.all(`select m.* from msg m ${inTurn} where m.comment_id=? order by ${told}`, comment); }
  comments(design: number): Comment[] { return this.all("select * from comment where design_id=? order by n", design); }
  /** What this agent still has to get. What is on a board that is just becoming one with another Mac’s waits until it is there, and so does one whose words are still on their way. */
  waitingFor(session: number): Told[] { const all = this.all<Told>(`select c.*, (select max(id) from msg where comment_id=c.id) last from comment c join design d on d.id=c.design_id where c.to_session=? and c.state='sent' and exists (select 1 from msg where comment_id=c.id) and (c.board_id=0 or c.board_id in (select id from board)) and ${aboutHere} and ${here("design", "d.id")} and ${here("project", "d.project_id")} order by c.id`, session), short = all.length ? this.areShort?.() : null; return short ? all.filter(c => !short(c.id)) : all; }
  private put(c: Comment, set: Partial<Comment>) {
    const keys = Object.keys(set) as (keyof Comment)[];
    this.run(`update comment set ${keys.map(k => `${k}=?, `).join("")}updated=? where id=?`, ...keys.map(k => set[k]), Math.max(Date.now(), c.updated + 1), c.id); // Always later, so "the same as when it was read" can be told from it.
    const d = this.get<Design>("select * from design where id=?", c.design_id)!;
    this.emit({ type: "comment", project: d.project_id, design: d.id, board: c.board_id || undefined, id: c.id });
  }
  private about(c: Pick<Comment, "boards">): About[] { return c.boards ? JSON.parse(c.boards) : []; }
  /** The boards it is about that are still there, and how many the design has in all. */
  aboutNow(c: Pick<Comment, "boards" | "design_id">) { const all = this.boards(c.design_id), is = new Map(this.about(c).map(a => [a.id, a])); return { of: all.length, boards: all.flatMap(b => { const a = is.get(b.id); return a ? [{ slug: b.slug, name: b.name, rev: a.rev, changed: this.hashAt(b.id, a.asked) !== b.hash }] : []; }), others: all.filter(b => !is.has(b.id)).map(b => b.slug) }; }
  private say(comment: number, who: string, text: string, options?: string[]): number { return this.run("insert into msg(id,comment_id,who,text,options,at) values(?,?,?,?,?,?)", this.fresh("msg"), comment, who, text, options?.length ? JSON.stringify(options) : null, Date.now()); }

  comment(design: Design, b: Board, a: { el?: string; rect?: Rect; text: string; to?: number | null; state: "note" | "waiting"; trail?: unknown; /** It is about the built page: `rect` is on its picture, and this is what the design has there. */ built?: { name: string; el?: string } }): Comment {
    if (!a.el === !a.rect) throw new UserError("A comment points at an element or an area.");
    const head = this.head(b.id);
    if (a.el && !head.doc.byId.has(a.el)) throw new UserError("That element isn't on the board any more. Point at it again.");
    const image = a.built && this.page(b.id)?.image; if (a.built && (!image || !a.rect)) throw new UserError("There is no picture of the built page to point at.");
    const shown = a.built && JSON.stringify({ image: image!, el: a.built.el && head.doc.byId.has(a.built.el) ? a.built.el : null } satisfies Shown), named = a.built?.name.trim().slice(0, 80), trail = trailOf(a.trail);
    const c = this.addComment(design, a, { board_id: b.id, el: a.el ?? null, rect: a.rect ? JSON.stringify(a.rect) : null, label: a.el ? nameOf(head.doc, a.el) : named || "Area", rev: head.rev, asked_rev: head.rev, trail: trail && JSON.stringify(trail), built: shown || null });
    if (c.state === "waiting") this.looked(c); return c;
  }
  /** Says something once about several boards, or all of them. It points at nothing: the agent finds what it goes for on each. */
  commentAll(design: Design, slugs: string[], a: { text: string; to?: number | null; state: "note" | "waiting" }): Comment {
    return this.addComment(design, a, { board_id: 0, rev: 0, ...this.aboutAll(design, slugs) });
  }
  private aboutAll(design: Pick<Design, "id">, slugs: string[]): { label: string; boards: string } {
    const all = this.boards(design.id), on = all.filter(b => slugs.includes(b.slug)), lost = slugs.find(s => !all.some(b => b.slug === s));
    if (lost) throw new UserError(`The board ${lost} isn’t there any more. Pick the boards again.`); if (!on.length) throw new UserError("Pick a board to comment on.");
    return { label: on.length === all.length ? ALL : `${on.length} of ${all.length} boards`, boards: JSON.stringify(on.map((b): About => ({ id: b.id, rev: b.rev, asked: b.rev, answer: null }))) };
  }
  /** The person chose these for it. The ones it shows already are no choice, so it stays about what is elsewhere or archived for now too. */
  private chosen(c: Comment, slugs: string[]): Partial<Comment> { const now = this.aboutAll({ id: c.design_id }, slugs), its = this.about(now), seen = new Set(this.boards(c.design_id).map(b => b.id)), was = this.about(c).filter(a => seen.has(a.id)); return its.length === was.length && its.every(a => was.some(b => b.id === a.id)) ? { boards: JSON.stringify(this.about(c).map(a => its.find(b => b.id === a.id) ?? a)) } : now; }
  /** A phone said it about these too, and they were moved to another design or archived before this Mac heard of it. */
  isAlsoAbout(comment: number, boards: number[]) { const c = this.get<Comment>("select * from comment where id=?", comment); if (!c?.boards) return; const its = this.about(c), more = boards.filter(id => !its.some(a => a.id === id) && this.get("select 1 from board where id=?", id)); if (more.length) this.run("update comment set boards=? where id=?", JSON.stringify([...its, ...more.map((id): About => { const { rev } = this.head(id); return { id, rev, asked: rev, answer: null }; })]), comment); }
  /** What a comment on the whole design is about. */
  aboutEvery(design: number): string { return JSON.stringify(this.boards(design).map((b): About => ({ id: b.id, rev: b.rev, asked: b.rev, answer: null }))); }
  private addComment(design: Design, a: { text: string; to?: number | null; state: "note" | "waiting" }, on: Pick<Comment, "board_id" | "label" | "rev"> & Partial<Comment>): Comment {
    const text = a.text.trim(); if (!text) throw new UserError("The comment is empty.");
    if (a.to && !this.get("select 1 from session where id=?", a.to)) throw new UserError("That session isn't known here.");
    const n = this.nextComment(design.id), now = Date.now();
    this.run("update design set next_comment=? where id=?", n + 1, design.id);
    const row: Partial<Comment> = { id: this.fresh("comment"), design_id: design.id, n, version: this.openVersion(design.id), to_session: a.to ?? null, state: a.state, at: now, updated: now, asked_at: now, ...on }, keys = Object.keys(row) as (keyof Comment)[];
    const id = this.run(`insert into comment(${keys.join(",")}) values(${keys.map(() => "?").join(",")})`, ...keys.map(k => row[k]));
    this.say(id, "you", text);
    this.emit({ type: "comment", project: design.project_id, design: design.id, board: on.board_id || undefined, id });
    return this.get<Comment>("select * from comment where id=?", id)!;
  }

  /** Nobody else has it yet: it is held, a note, or sent to an agent that hasn't fetched it. */
  private editable(c: Pick<Comment, "state" | "handed_at">) { return c.state === "waiting" || c.state === "note" || (c.state === "sent" && c.handed_at === null); }
  /** What the person said last, as long as nothing was answered to it, or else what they said first. */
  private lastWords(ms: { who: string }[], reply = false) { return reply ? Math.max(0, ms.findLastIndex(m => m.who === "you")) : ms[ms.length - 1]?.who === "you" ? ms.length - 1 : 0; }

  /** The person may say it in other words, and about the same boards. An older page names those it shows along with the words. */
  sameBoards(c: Comment, slugs: unknown) { if (!c.boards) return; const its = this.aboutNow(c).boards.map(b => b.slug), all = new Set(Array.isArray(slugs) ? slugs.map(String) : []); if (all.size !== its.length || its.some(s => !all.has(s))) throw new UserError(SAME_BOARDS); }
  /** Until an agent has it, its words can be changed. Before it is sent it can also go to somebody else, stay with the person as a note, be about other boards, or be thrown away. A reply that is thrown away leaves the comment as it was. */
  editDraft(c: Comment, a: { text?: string; to?: number | null; note?: boolean; boards?: string[]; delete?: boolean }): { decision: number } | undefined {
    const mine = c.state === "waiting" || c.state === "note", reply = c.undo_to !== null;
    if (c.withdrawn !== null) throw new UserError("You took that comment back.");
    if (!this.editable(c)) throw new UserError(c.state === "sent" || c.state === "working" ? "An agent has that comment now. Add to it instead." : "That comment was already answered. Reply to it instead.");
    if (!mine && (a.delete || a.to !== undefined || a.note !== undefined || a.boards)) throw new UserError("That comment was already sent. Take it back, or give it to another agent.");
    if (a.delete && reply) { this.dropReply(c); return; }
    if (a.delete) {
      const decision = this.decide(c.design_id, c.board_id, "delete", { comment: { ...c }, msgs: this.messages(c.id).map(({ who, text, options, at }) => ({ who, text, options, at })) } satisfies Deleted);
      this.run("delete from msg where comment_id=?", c.id); this.run("delete from comment where id=?", c.id); const d = this.get<Design>("select * from design where id=?", c.design_id)!; this.emit({ type: "comment", project: d.project_id, design: d.id, board: c.board_id || undefined, id: c.id });
      if (c.state === "waiting") this.unlooked(c); return { decision };
    }
    if (a.boards && reply) throw new UserError("That is a reply to an agent, so it stays about the same boards.");
    if (a.note && reply) throw new UserError("That is a reply to an agent, so it can’t be a note.");
    if (a.text !== undefined) { if (!a.text.trim()) throw new UserError("The comment is empty."); const ms = this.messages(c.id); if (!ms.length) throw new UserError("Its words are still on their way from your other Mac. Try again in a moment."); this.run("update msg set text=? where id=?", a.text.trim(), ms[this.lastWords(ms, reply)]!.id); }
    this.put(c, { ...(a.to !== undefined ? { to_session: a.to } : {}), ...(a.note !== undefined ? { state: a.note ? "note" as const : "waiting" as const } : {}), ...(a.boards && c.boards ? this.chosen(c, a.boards) : {}) }); /* From here on it is what a person made of it, and not only what a phone said. */ this.run("update had_comment set own=1 where comment_id=? and at>=?", c.id, c.at);
    if (a.note === true && c.state === "waiting") this.unlooked(c); else if (a.note === false) this.looked(c);
  }
  /** The person's last words go, and the comment is as it was before them. */
  private dropReply(c: Comment) { this.run("delete from msg where id=?", this.messages(c.id).findLast(m => m.who === "you")?.id ?? 0); this.putAsItWas(c, JSON.parse(c.undo_to!)); this.catchUp(c.id); /* It may not be all that its agent hasn't read. */ }

  /**
   * Takes back what the person said last. A reply that no agent has read yet goes, and the comment is as it was before it.
   * Otherwise the whole comment goes, and an agent that has it is told to leave it. That can be undone.
   */
  takeBack(c: Comment): { decision?: number } {
    if (c.withdrawn !== null) throw new UserError("You already took that comment back.");
    if (c.state !== "sent" && c.state !== "working" && c.state !== "asked") throw new UserError(c.state === "waiting" || c.state === "note" ? "That comment wasn’t sent." : "That one is finished.");
    if (c.undo_to !== null && this.editable(c)) { this.dropReply(c); return {}; }
    if (c.to_session && (!this.editable(c) || this.hasRead(c.id, c.to_session))) this.pass(c.id, c.to_session);
    this.put(c, { state: "kept", withdrawn: Date.now(), undo_to: null }); this.unlooked(c);
    return { decision: this.decide(c.design_id, c.board_id, "withdraw", { id: c.id, state: c.state, handed_at: c.handed_at } satisfies Withdrawn) };
  }
  /** Undoes that. An agent that was told to leave it has to hear of it again, so it goes out once more. */
  private giveBack(w: Withdrawn): boolean {
    const c = this.get<Comment>("select * from comment where id=?", w.id); if (!c || c.withdrawn === null) throw new UserError("That comment is already open again.");
    const told = !!this.get("select 1 from passed where comment_id=? and session_id=? and told is not null", c.id, c.to_session), again = w.state === "sent" && w.handed_at === null || (told && w.state !== "asked");
    this.run("delete from passed where comment_id=? and session_id=?", c.id, c.to_session);
    this.put(c, { withdrawn: null, ...(again ? { state: "sent", handed_at: null, ...this.round(c) } : { state: w.state, handed_at: w.handed_at }) }); if (!again) this.catchUp(c.id); /* The words may have changed on another Mac meanwhile. */ this.looked(c); return again;
  }

  /** What it is about was chosen differently, on this Mac or another one, than its agent here was told. A board that only moved is still chosen, so it is nothing new. */
  private otherBoards(c: Comment): boolean {
    const was = this.get<{ boards: string }>("select boards from told_of where comment_id=? and session_id=?", c.id, c.to_session); if (!was) return false; const a = JSON.parse(was.boards) as number[] | { one: number }, b = this.about(c).map(x => x.id);
    if (!Array.isArray(a)) return c.boards !== null && !(b.length === 1 && b[0] === a.one); if (!c.boards) return !(a.length === 1 && a[0] === c.board_id);
    return b.some(x => !a.includes(x)) || a.some(x => !b.includes(x) && !!this.get("select 1 from board where id=?", x));
  }
  /** What this agent was told last that a comment is about. */
  private tellsOf(c: Pick<Comment, "id" | "boards" | "board_id">, to: number) { this.run("insert or replace into told_of values(?,?,?)", c.id, to, JSON.stringify(c.boards ? this.about(c).map(a => a.id) : { one: c.board_id })); }
  /** That was undone on another Mac, where nobody knew yet that its agent here had been told to leave it. */
  stillOpen(c: Comment) { if (c.withdrawn === null && (c.state === "working" || (c.state === "sent" && c.handed_at !== null))) this.put(c, { state: "sent", handed_at: null, ...this.round(c) }); }

  send(ids: number[]): Comment[] {
    const out: Comment[] = [];
    for (const id of ids) {
      const c = this.get<Comment>("select * from comment where id=?", id);
      if (!c || c.state !== "waiting") continue;
      if (!c.to_session) throw new UserError(`Choose who gets #c${c.n} first.`);
      this.put(c, { state: "sent", handed_at: null, ...this.asks(c) }); this.looked(c); out.push({ ...c, state: "sent" });
    }
    return out;
  }
  /**
   * Sends a whole review at once, each comment to whom it is for. It is one decision, so it can be taken back as one, and it
   * remembers which boards the person had seen by then without a word about them.
   */
  sendReview(design: Design, to: [comment: number, session: number][]): { n: number; decision: number } {
    const cs = to.flatMap(([id, session]) => { const c = this.get<Comment>("select * from comment where id=? and design_id=?", id, design.id); return c?.state === "waiting" ? [{ c, session }] : []; });
    if (!cs.length) throw new UserError("Everything was sent already.");
    if (cs.some(x => !this.get("select 1 from session where id=?", x.session))) throw new UserError("Choose who gets this first.");
    const was = cs.map(({ c: { id, state, to_session, handed_at, asked_rev, asked_at, built, boards, undo_to, review } }) => ({ id, state, to_session, handed_at, asked_rev, asked_at, built, boards, undo_to, review }));
    const decision = this.decide(design.id, 0, "send", { was, quiet: this.unsaid(design.id) } satisfies Sent);
    for (const { c, session } of cs) {
      const other = c.undo_to !== null && !!c.to_session && c.to_session !== session; if (other) this.pass(c.id, c.to_session!);
      this.run("delete from passed where comment_id=? and session_id=?", c.id, session);
      this.put(c, { state: "sent", to_session: session, handed_at: null, review: decision, ...(other ? { undo_to: null } : {}), ...this.asks(c) }); this.looked(c);
    }
    return { n: cs.length, decision };
  }
  /** Boards the person has seen as they are now, with nothing said about them that is still open: not to an agent, and not to themselves. */
  private unsaid(design: number): Sent["quiet"] {
    const said = new Set(this.comments(design).filter(c => c.state !== "kept").flatMap(c => (c.boards ? this.about(c).map(a => a.id) : c.board_id))), seen = (b: number) => this.get<{ rev: number }>("select rev from seen where board_id=?", b)?.rev ?? 0;
    return this.boards(design).filter(b => !said.has(b.id) && seen(b.id) >= b.rev).map(b => ({ id: b.id, rev: b.rev }));
  }
  /** Of the boards that were seen without a word when these were sent, those of which that still goes. */
  quietAt(cs: Pick<Comment, "review" | "undo_to">[]): string[] {
    // An answer to a question goes out by itself, and says nothing new about other boards.
    const reviews = new Set(cs.flatMap(c => (c.review && (c.undo_to === null || JSON.parse(c.undo_to).state === "done") ? [c.review] : [])));
    return [...reviews].flatMap(id => {
      const d = this.get<Decision>("select * from decision where id=?", id); if (d?.kind !== "send") return []; const now = new Map(this.unsaid(d.design_id).map(b => [b.id, b.rev]));
      return (JSON.parse(d.data) as Sent).quiet.filter(q => now.get(q.id) === q.rev).map(q => this.get<{ ref: string }>("select p.slug||'/'||d.slug||'/'||b.slug ref from board b join design d on d.id=b.design_id join project p on p.id=d.project_id where b.id=?", q.id)!.ref);
    }).filter((x, i, all) => all.indexOf(x) === i);
  }
  /** Undoes that: what has no answer yet waits again, as it was. An agent that has it is told to leave it. */
  private unsend(id: number, sent: Sent): { n: number; stays: number; told: boolean } {
    let n = 0, stays = 0, told = false;
    for (const { id: of, ...was } of sent.was) {
      const c = this.get<Comment>("select * from comment where id=?", of); if (!c || c.withdrawn !== null || c.state === "waiting") continue;
      if (c.review !== id || (c.state !== "sent" && c.state !== "working")) { stays++; continue; }
      if (c.to_session && (c.handed_at !== null || c.state === "working" || this.hasRead(c.id, c.to_session))) { this.pass(c.id, c.to_session); told = true; }
      this.putAsItWas(c, was); n++;
    }
    if (!n) throw new UserError(stays ? "The agent has answered already, so nothing was taken back." : "None of it is on its way any more.");
    return { n, stays, told };
  }
  /** An agent has these words now, by whichever way they got to it, and knows what they are about. */
  gave(comment: number) { const c = this.get<Comment>("select * from comment where id=?", comment); if (!c?.to_session) return; for (const m of this.messages(comment)) this.gaveWords(m.id, c.to_session, comment, m.text); this.tellsOf(c, c.to_session); this.askedAt.set(`${comment} ${c.to_session}`, ++this.asks_); }
  private gaveWords(msg: number, to: number, comment: number, text: string) { this.run("insert or replace into given(msg_id,session_id,comment_id,text) values(?,?,?,?)", msg, to, comment, text); }
  /** When an agent was given a comment last, counted and not by a clock. */ private askedAt = new Map<string, number>(); private asks_ = 0;
  /** These are about to be handed over in a way that takes a while, as they are now. */
  saying(told: Told[]): Saying { return { words: new Map(told.map(c => [c.id, this.messages(c.id)])), since: this.asks_ }; }
  /** An agent that works here has read it, whatever became of it since on another Mac. */
  hasRead(comment: number, session: number) { return !!this.get("select 1 from given where comment_id=? and session_id=?", comment, session); }
  /** An agent was told about these, as they were then. One that was replied to since has to be told again. If it was taken back meanwhile or somebody else has it by now, the agent has to hear that. */
  handed(told: Told[], /** What they said then, if that was a while ago. What they were about is in `told`. */ said?: Saying) {
    for (const t of told) {
      const had = said?.words.get(t.id); if (t.to_session && had && /* It may have asked for it meanwhile, and has what it got then. */ (this.askedAt.get(`${t.id} ${t.to_session}`) ?? 0) <= said!.since) { const now = new Set(this.messages(t.id).map(m => m.id)); for (const m of had) if (now.has(m.id)) this.gaveWords(m.id, t.to_session, t.id, m.text); this.tellsOf(t, t.to_session); }
      const c = this.get<Comment>("select * from comment where id=?", t.id); if (!c || !t.to_session) continue;
      if (c.withdrawn !== null || c.state === "waiting") this.pass(c.id, t.to_session);
      else if (c.to_session !== t.to_session) { if (c.state !== "kept") this.pass(c.id, t.to_session); }
      else if (c.state === "sent" && c.updated === t.updated) { if (!had) this.gave(c.id); this.put(c, { handed_at: Date.now(), undo_to: null }); }
      else if (!this.get("select 1 from msg where id=? and comment_id=?", t.last, c.id)) this.pass(c.id, t.to_session);
    }
  }
  /** It was given to another agent while nobody could say whether the first one had it. It did, so that one is told to leave it. */
  hadIt(c: Comment, session: number) { if (c.to_session !== session) this.pass(c.id, session); }
  /** Both Macs gave it to somebody else at the same time. Whoever read it here and has it no more is told to leave it, unless they were. */
  passOn(comment: number) { this.run("insert or ignore into passed(comment_id,session_id,at) select distinct c.id, g.session_id, ? from given g join comment c on c.id=g.comment_id where c.id=? and c.state in ('sent','working','asked') and c.withdrawn is null and g.session_id is not c.to_session and g.session_id in (select id from session where id not in (select session_id from afar))", Date.now(), comment); }
  /** Gives it to another agent. One that already knew about it is told to leave it, so that two don't do the same work. */
  giveTo(c: Comment, session: number, /** An agent on another Mac may have it, though that isn't known here yet. */ had = false) {
    if (c.state === "done" || c.state === "kept") throw new UserError("That one is finished."); if (!this.get("select 1 from session where id=?", session)) throw new UserError("That agent isn't known on this Mac.");
    if (c.to_session && c.to_session !== session && (had || c.handed_at !== null || c.undo_to !== null || c.state === "working" || c.state === "asked" || this.hasRead(c.id, c.to_session))) this.pass(c.id, c.to_session);
    this.run("delete from passed where comment_id=? and session_id=?", c.id, session);
    this.put(c, { to_session: session, state: "sent", handed_at: null, undo_to: null, ...(c.state === "note" || c.state === "waiting" ? this.asks(c) : { /* A new round, also for the same agent: the Mac where the person did this may have taken the last one. */ asked_at: Date.now() > (c.asked_at ?? 0) ? Date.now() : c.asked_at! + 1 + this.odd() }) }); this.looked(c);
  }
  private pass(comment: number, from: number) { this.run("insert or replace into passed(comment_id,session_id,at) values(?,?,?)", comment, from, Date.now()); }
  /** The comments a session had that it is to leave, and wasn't told so yet: the person took them back (`whole`, or only their last words), or they went to another agent. */
  passedFrom(session: number): { id: number; ref: string; why: "whole" | "words" | "given" }[] { return this.all("select c.id, p.slug||'/'||d.slug||'#c'||c.n ref, case when c.withdrawn is not null or (c.state='waiting' and c.undo_to is null) then 'whole' when c.state='waiting' or c.to_session=x.session_id then 'words' else 'given' end why from passed x join comment c on c.id=x.comment_id join design d on d.id=c.design_id join project p on p.id=d.project_id where x.session_id=? and x.told is null order by c.id", session); }
  hadBefore(comment: number): number[] { return this.all<{ s: number }>("select session_id s from passed where comment_id=? and told is null", comment).map(x => x.s); }
  toldPassed(session: number, ids: number[]) { for (const id of ids) this.run("update passed set told=? where comment_id=? and session_id=?", Date.now(), id, session); }

  /** What the person says back: an answer to a question, or what is still wrong. It goes to the same agent. `hold`: what is still wrong waits, and goes out with the next review. */
  reply(c: Comment, text: string, hold = false) {
    if (!text.trim()) throw new UserError("The reply is empty.");
    if (!c.to_session) throw new UserError("Nobody has this comment yet.");
    if (c.withdrawn !== null) throw new UserError("You took that comment back.");
    // It waits already: these are its words now, and nothing goes out by itself.
    if (hold && c.state === "waiting") { this.editDraft(c, { text }); return; }
    this.say(c.id, "you", text.trim()); this.goesOut(c, hold && c.state === "done");
  }
  /** Something was added to it, so it goes to its agent again. */
  private goesOut(c: Comment, waits = false) {
    const { state, handed_at, asked_rev, asked_at, built, boards, undo_to } = c; this.put(c, { state: waits ? "waiting" : "sent", handed_at: null, undo_to: JSON.stringify({ state, handed_at, asked_rev, asked_at, built, boards, undo_to } satisfies Partial<Comment>), ...(waits ? {} : c.state === "done" ? this.asks(c) : this.round(c)) });
  }
  /**
   * Its agent has it, and on another Mac the person had changed the words before that was known there, or added some. What the agent
   * was given stays as it was, and what it wasn't given goes out to it. What is finished isn't opened again for it. Returns the
   * words that became a message of their own, and the message they came in.
   */
  catchUp(comment: number): { of: number; id: number }[] {
    const c = this.get<Comment>("select * from comment where id=?", comment); if (!c || !c.to_session || !this.keepsWords(c)) return []; const out: { of: number; id: number }[] = [], got = (id: number) => this.get<{ text: string }>("select text from given where msg_id=? and session_id=?", id, c.to_session)?.text ?? null;
    const ms = this.messages(comment).filter(m => m.who === "you"); /* Read by an agent before this was kept, or by one on another Mac. */ if (!this.hasRead(comment, c.to_session)) return out; let news = false;
    for (const m of ms) {
      const was = got(m.id); if (was === m.text) continue; news = true; if (was === null) continue;
      // Both had changed it, and what the agent has is a message of its own already.
      const same = ms.find(o => o.id !== m.id && o.text === was && got(o.id) === null); if (same) { this.run("insert or replace into given select ?,session_id,comment_id,text from given where msg_id=? and session_id=?", same.id, m.id, c.to_session); this.run("delete from given where msg_id=? and session_id=?", m.id, c.to_session); continue; }
      this.run("update msg set text=? where id=?", was, m.id); if (!ms.some(o => o.id !== m.id && o.text === m.text)) out.push({ of: m.id, id: this.say(comment, "you", m.text) });
    }
    if (c.withdrawn === null && c.state !== "kept" && !this.editable(c)) { if (news && ms.some(m => got(m.id) !== m.text || out.some(o => o.of === m.id))) this.goesOut(c); else if (this.otherBoards(c)) this.put(c, { state: "sent", handed_at: null, ...this.round(c) }); } return out;
  }
  /** What its agent was given stays where it was said. While only a reply waits to go out, the person can change that one, and nothing before it. */
  keepsWords(c: Pick<Comment, "state" | "handed_at" | "undo_to" | "to_session">) { return c.to_session !== null && (!this.editable(c) || c.undo_to !== null); }
  /** The person sent it out again, and this agent hasn't read it since. What it answers is about what it read before, so it gets this first. */
  unread(c: Comment, session: number) { return c.state === "sent" && c.handed_at === null && c.to_session === session && (c.undo_to !== null || this.hasRead(c.id, session)); }
  /** Somebody else has this, and what comes of an answer depends on who it is from. */
  dependsOnWho(c: Comment, session: number): boolean { if (c.to_session === null || c.to_session === session) return false; const known = "select id from session where harness='claude' and ext_id is not null and id not in (select session_id from afar)"; return (this.unread(c, c.to_session) && !!this.get(`select 1 where ?1 in (${known})`, c.to_session)) || !!this.get(`select 1 from passed where comment_id=? and session_id in (${known})`, c.id); }
  /** Kept together, so they are undone together too. */
  keepResult(...cs: Comment[]): { decision: number } {
    if (!cs.length) throw new UserError("There is no result to keep yet.");
    for (const c of cs) { if (c.state !== "done") throw new UserError("There is no result to keep yet."); this.put(c, { state: "kept" }); if (c.answer_rev) this.markSeen(c.board_id, c.answer_rev); for (const a of this.about(c)) if (a.answer) this.markSeen(a.id, a.answer); } // However quickly it was kept, it was looked at.
    return { decision: this.decide(cs[0]!.design_id, cs[0]!.board_id, "keep", { ids: cs.map(c => c.id) } satisfies Kept) };
  }
  /** As it was before something that is undone. If it still has to go out, that is a new round too. It may be about several boards since, as another Mac had it. */
  /** Which boards it is about isn't part of that: on another Mac the person may have chosen others since. */
  private putAsItWas(c: Comment, was: Partial<Comment>) { const had = this.about({ boards: was.boards ?? null }); this.put(c, { ...was, ...("boards" in was && { boards: c.board_id ? null : c.boards ? JSON.stringify(this.about(c).map(a => had.find(b => b.id === a.id) ?? a)) : was.boards }), ...(was.state === "sent" && (was.handed_at ?? null) === null ? this.round({ ...c, ...was }) : {}) }); }
  /** It goes out once more for what was asked before. That is a new round, as the Mac where the person does this may have taken the last one. When it was asked stays nearly what it was, never later, so what was drawn since still counts. */
  private round(c: Comment): Partial<Comment> { return { asked_at: (c.asked_at ?? c.at) - 1 - this.odd() }; }
  /** Less than a second, and no other round of this comment has the same, on whichever Mac. */
  private odd(): number { return secondOf(crypto.randomUUID()); }
  private asks(c: Comment): Partial<Comment> { if (c.boards) return { asked_at: Date.now(), boards: JSON.stringify(this.about(c).map(a => ({ ...a, asked: this.head(a.id).rev }))) }; const image = c.built && this.page(c.board_id)?.image; return { asked_rev: this.head(c.board_id).rev, asked_at: Date.now(), ...(image ? { built: JSON.stringify({ ...JSON.parse(c.built!), image }) } : {}) }; }
  /** Saying what is off with a built page is having checked it, also before that is sent. From then on it is about the comment. */
  private looked(c: Comment) { const p = c.built && this.page(c.board_id); if (p && p.state === "built") this.putPage(p, { state: "kept" }); }
  /** What was said about the built page was taken back, so it is to be checked again, unless that was settled another way. */
  private unlooked(c: Comment) {
    const p = c.built && this.page(c.board_id); if (!p || p.state !== "kept" || p.image !== (JSON.parse(c.built!) as Shown).image) return;
    if (this.get("select 1 from comment where board_id=? and id<>? and withdrawn is null and state<>'note' and json_extract(built, '$.image')=?", c.board_id, c.id, p.image) || this.get("select 1 from decision where board_id=? and kind='keep' and undone is null and json_extract(data, '$.page')=?", c.board_id, p.image)) return;
    this.putPage(p, { state: "built" });
  }
  /** Nothing on the board changed since the person asked. A change that waits beside the board for a choice does count. */
  private unchanged(c: Omit<Comment, "undo_to" | "withdrawn" | "review">, now: string | null, waiting: Variant[], image: string | null | undefined): boolean {
    if (c.built) return (JSON.parse(c.built) as Shown).image === image;
    const on = c.boards ? this.aboutIn(c) : null;
    if (on ? on.some(a => this.hashAt(a.id, a.asked) !== this.hashIn(a.id, 1e9)) : now !== this.hashAt(c.board_id, c.asked_rev ?? c.rev)) return false;
    const beside = waiting.filter(v => (on ? on.some(a => a.id === v.board_id) : v.board_id === c.board_id)); if (!beside.length) return true;
    const asked = c.asked_at ?? c.at; return !beside.some(v => v.at >= asked);
  }

  answer(c: Comment, session: number, a: { state: "working" | "done" | "question"; text: string; options?: string[]; /** A new picture of the built page. */ picture?: Picture; /** What still differs there. As before, if not given. */ differs?: Differs[] }): { same: boolean } {
    if (c.state === "waiting" && c.undo_to !== null) throw new UserError(`The person has seen what you did about #c${c.n} and is writing back. It comes to you as a comment, so wait for that. Your answer wasn't saved.`);
    if (c.state === "waiting" && this.get("select 1 from passed where comment_id=? and session_id=?", c.id, session)) throw new UserError(`The person took #c${c.n} back, so leave it. Your answer wasn't saved. If you already changed the board for it, leave the board as it is. If they send it again, it comes to you as a comment.`);
    if (c.state === "waiting" || c.state === "note") throw new UserError(`#c${c.n} hasn't been sent to anyone.`);
    if (c.withdrawn !== null) throw new UserError(`The person took #c${c.n} back, so leave it. Your answer wasn't saved. If you already changed the board for it, leave the board as it is.`);
    if (c.state === "kept") throw new UserError(`#c${c.n} is closed for now: the person kept the result. If they open it again, it comes back to you as a comment.`);
    if (c.to_session !== session && this.get("select 1 from passed where comment_id=? and session_id=?", c.id, session)) throw new UserError(`The person gave #c${c.n} to another agent, so leave it to them. What you drew stays on the board.`);
    if (a.state === "question" && !a.text.trim()) throw new UserError("Say what you want to know.");
    if (a.picture && !c.built) throw new UserError(`#c${c.n} is about the design, not about the built page. Change the board with canvas_edit, and answer without a picture.`);
    if (a.picture) { const p = this.page(c.board_id)!; if (a.differs) this.arePlaced(c.board_id, p.built_rev ?? p.rev, a.differs); this.putPage(p, { image: a.picture.image, w: a.picture.w, h: a.picture.h, built_at: Date.now(), ...(a.differs ? { differs: JSON.stringify(a.differs) } : {}) }); }
    if (a.text.trim()) this.say(c.id, `s${session}`, a.text.trim(), a.options);
    this.put(c, { state: a.state === "question" ? "asked" : a.state, to_session: session, undo_to: null, ...(a.state !== "done" ? {} : c.boards ? { boards: JSON.stringify(this.about(c).map(a => (this.isIn(c.design_id, [a]) ? { ...a, answer: this.head(a.id).rev } : a))) } : { answer_rev: this.head(c.board_id).rev }) });
    return { same: a.state === "done" && this.unchanged(c, c.boards ? null : this.head(c.board_id).hash, this.openVariants(c.design_id), this.page(c.board_id)?.image) };
  }

  /* ---- the real page ---- */

  page(board: number): Page | null { return this.get<Page>("select * from page where board_id=?", board); }
  /** What the screens show of every page of a design. `now` is false once the board changed after it was built, or since it was left out. */
  pages(design: number) {
    return this.all<Page>(`select p.* from page p join board b on b.id=p.board_id where b.design_id=? and ${here("board", "b.id")}`, design).map(({ talk, said: _, undo_to: __, differs, sample, ...p }) => ({ ...p, talk: JSON.parse(talk) as Said[], differs: differs ? JSON.parse(differs) as Differs[] : null, sample: !!sample, now: this.hashAt(p.board_id, p.state === "out" ? p.rev : p.built_rev ?? p.rev) === this.hashIn(p.board_id, 1e9) }));
  }
  private putPage(p: Page, set: Partial<Page>) {
    const keys = Object.keys(set) as (keyof Page)[];
    this.run(`update page set ${keys.map(k => `${k}=?, `).join("")}updated=? where board_id=?`, ...keys.map(k => set[k]), Math.max(Date.now(), p.updated + 1), p.board_id); this.toldOf(p.board_id);
  }
  private toldOf(board: number) { const d = this.get<Design>("select d.* from design d join board b on b.design_id=d.id where b.id=?", board)!; this.emit({ type: "page", project: d.project_id, design: d.id, board }); }
  private addPage(board: number, state: Page["state"], rev: number, build: number | null = null, to: number | null = null) {
    this.run("insert into page(board_id,build_id,to_session,state,rev,talk,updated) values(?,?,?,?,?,'[]',?)", board, build, to, state, rev, Date.now()); this.toldOf(board); return this.page(board)!;
  }

  /** The person hands boards to an agent to build. The rest are noted as left out, so only a later change offers them again. */
  handOver(design: Design, a: { boards: string[]; to: number; note?: string }, /** Its agent may have it or not, also one on another Mac. */ unsure = (p: Page) => this.isMaybe(p)) {
    this.mustBeHere(design.project_id, design.id);
    const all = this.boards(design.id), want = new Set(a.boards), n = all.filter(b => want.has(b.slug)).length;
    if (!n || n < want.size) throw new UserError(n ? "One of those boards isn’t there any more. Look again, then send." : "Pick at least one board to build.");
    if (!this.get("select 1 from session where id=?", a.to)) throw new UserError("Choose who builds this first.");
    this.goesOn(design);
    const before = all.flatMap(b => { const p = want.has(b.slug) ? this.page(b.id) : null; return p?.state === "sent" && (p.handed_at === null || unsure(p)) ? this.answered(p, b.slug) : []; }), note = [(a.note ?? "").trim(), before.length ? `${ANSWERED}\n${before.join("\n")}` : ""].filter(Boolean).join("\n\n");
    const out: number[] = [], build = this.run("insert into build(id,design_id,to_session,note,at) values(?,?,?,?,?)", this.fresh("build"), design.id, a.to, note, Date.now());
    for (const b of all) {
      const p = this.page(b.id);
      if (!want.has(b.slug)) { if (!p) { this.addPage(b.id, "out", b.rev); out.push(b.id); } continue; }
      this.run("delete from called_off where board_id=? and session_id=?", b.id, a.to);
      if (p) this.putPage(p, { build_id: build, to_session: a.to, state: "sent", rev: b.rev, talk: "[]", said: null, handed_at: null, undo_to: JSON.stringify({ ...p, undo_to: null } satisfies Page) });
      else this.putPage(this.addPage(b.id, "sent", b.rev, build, a.to), { undo_to: "null" });
    }
    return { boards: n, decision: this.decide(design.id, all.find(b => want.has(b.slug))!.id, "build", { build, out } satisfies Built) };
  }
  /**
   * What the person answered about a page, when it didn't go out yet or may not have arrived. Handed over again, it goes along in the
   * note, which a Mac with an older Tackboard brings to its agent too.
   */
  private answered(p: Page, slug: string): string[] {
    const went = noteOf(this.get<{ note: string }>("select note from build where id=?", p.build_id)?.note ?? "").before.find(x => x.split("\n")[0] === `- ${slug}`), said = (JSON.parse(p.talk) as Said[]).filter(m => m.text).map(m => `  ${m.who === "you" ? "Answer" : "Question"}: ${m.text.replaceAll("\n", "\n  ")}`);
    return went || said.length ? [[went ?? `- ${slug}`, ...said].join("\n")] : []; // What went along the last time, and what was said since.
  }
  /**
   * Takes back what was handed over and isn't built yet, or only that of one build. Those boards are as they were before, and
   * an agent that knows of them is told to stop. What is built stays.
   */
  callOff(design: Design, build?: number): CalledOff {
    const on = this.all<Page>("select p.* from page p join board b on b.id=p.board_id where b.design_id=?1 and p.build_id is not null and p.state in ('sent','working','asked') and (?2 is null or p.build_id=?2)", design.id, build ?? null), builds = [...new Set(on.map(p => p.build_id!))];
    if (!on.length) throw new UserError("Everything that was sent is built or taken back already.");
    let told = false; const note = this.get<{ note: string }>("select note from build where id=?", Math.max(...builds))!.note;
    for (const p of on) {
      if (p.to_session && (p.handed_at !== null || p.state !== "sent" || p.talk !== "[]")) { this.offFor(p.board_id, p.to_session); told = true; }
      const was = p.undo_to === null ? (p.image ? { ...p, state: "kept" as const, build_id: null, handed_at: null, talk: "[]", said: null } : null) : JSON.parse(p.undo_to) as Page | null;
      if (was) { const { board_id: _, updated: __, ...rest } = was; this.putPage(p, rest); } else this.dropPage(p.board_id);
    }
    // Once nothing of it was built, what was left out wasn't either. Then the whole design is offered again.
    let stays = 0; for (const id of builds) {
      const made = this.get<{ n: number }>("select count(*) n from page where build_id=? and state in ('built','kept')", id)!.n, d = this.get<Decision>("select * from decision where kind='build' and design_id=? and json_extract(data, '$.build')=?", design.id, id); stays += made;
      if (d && !d.undone) this.run("update decision set undone=? where id=?", Date.now(), d.id);
      if (d && !made) for (const b of (JSON.parse(d.data) as Built).out) if (this.get("select 1 from page where board_id=? and state='out' and build_id is null and talk='[]'", b)) this.dropPage(b);
    }
    return { boards: on.length, stays, told, note: noteOf(note).said };
  }
  private dropPage(board: number) { this.run("delete from page where board_id=?", board); this.toldOf(board); }
  private offFor(board: number, session: number) { this.run("insert or replace into called_off(board_id,session_id,at) values(?,?,?)", board, session, Date.now()); this.toldOf(board); }
  /** Boards this agent is to stop building, and wasn't told so yet. */
  offFrom(session: number): { id: number; ref: string }[] { return this.all("select b.id, p.slug||'/'||d.slug||'/'||b.slug ref from called_off x join board b on b.id=x.board_id join design d on d.id=b.design_id join project p on p.id=d.project_id where x.session_id=? and x.told is null order by b.sort, b.id", session); }
  calledOff(board: number): number[] { return this.all<{ s: number }>("select session_id s from called_off where board_id=? and told is null", board).map(x => x.s); }
  toldOff(session: number, boards: number[]) { for (const id of boards) this.run("update called_off set told=? where board_id=? and session_id=?", Date.now(), id, session); }
  /** What this agent was given to build, or was answered about, and hasn't fetched yet. */
  toBuild(session: number): Page[] { return this.all(`select p.* from page p join board b on b.id=p.board_id join design d on d.id=b.design_id where p.to_session=? and p.state='sent' and (select hash from rev where board_id=b.id order by rev desc limit 1) is not null and ${here("board", "b.id")} and ${here("design", "d.id")} and ${here("project", "d.project_id")} order by d.id, b.sort, b.id`, session); }
  /** The agent was told about these, or has fetched them, unless something was said since. */
  gotPages(told: Page[], working = false) {
    for (const t of told) {
      const p = this.page(t.board_id), same = p?.state === "sent" && p.to_session === t.to_session;
      if (same && p.updated === t.updated) this.putPage(p, working ? { state: "working", handed_at: p.handed_at ?? Date.now() } : { handed_at: Date.now() });
      else if (!same && t.to_session && p?.build_id !== t.build_id) this.offFor(t.board_id, t.to_session); // Taken back while it was on its way.
    }
  }

  /** What the agent has to say about a page: here it is, a question, or that it leaves it out. Also for one it was asked to build elsewhere, such as in a chat. */
  built(design: Design, b: Board, session: number, a: { state: "built" | "question" | "left_out"; text: string; picture?: Picture; url?: string; rev?: number; options?: string[]; differs?: Differs[]; sample?: boolean }) {
    this.mustBeHere(design.project_id, design.id, b.id);
    const head = this.head(b.id); if (head.hash === null) throw new UserError(`${b.name} was removed.`);
    if (this.get("select 1 from called_off where board_id=? and session_id=?", b.id, session)) throw new UserError(`The person took ${b.name} back before it was built, so stop building it. Nothing was saved. If they want it after all, they can send it to you again on Tackboard.`);
    const p = this.page(b.id), rev = a.rev ?? p?.rev ?? head.rev; if (rev < 1 || rev > head.rev) throw new UserError(`revision must be the one you built from, 1 to ${head.rev}.`);
    if (a.differs) this.arePlaced(b.id, rev, a.differs);
    const now = p ?? this.addPage(b.id, "working", rev, null, session), talk: Said[] = [...JSON.parse(now.talk) as Said[], { who: `s${session}`, text: a.text, ...(a.options?.length ? { options: a.options } : {}), ...(a.picture ? { built: true } : {}) }];
    this.putPage(now, { to_session: session, talk: JSON.stringify(talk), said: a.text || (a.differs?.length ? `${a.differs.map(d => d.what).join(". ")}.` : "The page is there."), state: a.state === "built" ? "built" : a.state === "question" ? "asked" : "out", handed_at: now.handed_at ?? Date.now(), ...(a.state === "question" ? {} : { rev }),
      ...(a.picture ? { image: a.picture.image, w: a.picture.w, h: a.picture.h, built_rev: rev, built_at: Date.now(), differs: a.differs ? JSON.stringify(a.differs) : null, sample: a.sample ? 1 : 0, ...(a.url ? { url: a.url } : {}) } : {}) });
    return { rev, now: this.hashAt(b.id, rev) === head.hash };
  }
  /** What is pointed at has to be in the design the page was built from. */
  private arePlaced(board: number, rev: number, ds: Differs[]) { for (const d of ds) if (d.el && !this.wasAt(board, rev, d.el)) throw new UserError(`Revision ${rev} of the board has no element ${d.el}, for “${d.what}”. Read the board for its elements, or give an area.`); }
  /** The person's answer to what the agent asked before it could go on. */
  answerPage(b: Board, text: string) {
    const p = this.page(b.id), said = text.trim(); if (!said) throw new UserError("The answer is empty."); if (p?.state !== "asked") throw new UserError("That was already answered.");
    this.putPage(p, { talk: JSON.stringify([...JSON.parse(p.talk) as Said[], { who: "you", text: said }]), state: "sent", handed_at: null });
  }
  keepPage(design: Design, b: Board): { decision: number } {
    const p = this.page(b.id); if (p?.state !== "built" || !p.image) throw new UserError("There is no built page to keep.");
    this.putPage(p, { state: "kept" }); return { decision: this.decide(design.id, b.id, "keep", { ids: [], page: p.image } satisfies Kept) };
  }
  /** What goes along with these boards: which of them react when they are used, and what the person settled on each. */
  brief(design: Design): { acts: string[]; settled: { /** One, or those that a comment on the whole design was about. */ boards: string[]; whole: boolean; n: number; label: string; said: string[] }[] } {
    const wide = this.all<Comment>("select * from comment where design_id=? and board_id=0 and state='kept' and withdrawn is null order by n", design.id).map(c => ({ id: c.id, n: c.n, label: c.label, whole: true, boards: this.aboutNow(c).boards.map(b => b.slug) }));
    const kept = this.all<{ id: number; n: number; label: string; board: string }>(`select c.id, c.n, c.label, b.slug board from comment c join board b on b.id=c.board_id where c.design_id=? and c.state='kept' and c.withdrawn is null and c.built is null and ${here("board", "b.id")} order by b.sort, c.n`, design.id);
    return { acts: this.boards(design.id).filter(b => /<script[\s>]|<a\s[^>]*href=/i.test(this.head(b.id).doc.html)).map(b => b.slug), settled: [...wide, ...kept.map(({ board, ...c }) => ({ ...c, whole: false, boards: [board] }))].map(({ id, ...c }) => ({ ...c, said: this.messages(id).map(m => `${m.who === "you" ? "The person" : "Agent"}: ${m.text}`) })) };
  }
}

/** A comment on its way to an agent, with the last message that goes along. */
const ANSWERED = "What I answered before about these pages:";
/** What the person wrote to go along, and what they had answered before, page by page. */
function noteOf(note: string): { said: string; before: string[] } { const i = `\n${note}`.lastIndexOf(`\n${ANSWERED}\n- `); return i < 0 ? { said: note.trim(), before: [] } : { said: note.slice(0, i).trim(), before: note.slice(i + ANSWERED.length + 1).split(/\n(?=- )/) }; }
export type Told = Comment & { last: number };
/** What some comments said when they began to be handed over, and how often anything had been by then. */
export type Saying = { words: Map<number, Msg[]>; since: number };
/** `note`: what the person had written to go along, so it isn't lost. */
export type CalledOff = { boards: number; /** How many of the same build are built, and stay. */ stays: number; /** An agent knew of them, and is told to stop. */ told: boolean; note: string };
/** A picture from this Mac, brought in. */
export type Picture = { image: string; w: number; h: number };
/** How many of a design's boards the overview says more about: enough for its picture, whatever their shapes. */
const LATEST = 8;
/** What stands for the whole design where a board's name would. Its slug is empty. */
const ALL = "All boards";
type Yours = { design: number; /** The design's name and address. */ called: string; ref: string; /** Which agent it is about. */ who: string | null; /** Empty when it is about the whole design. */ slug: string; name: string; w: number; h: number; hash: string; kind: "pick" | "asked" | "done" | /** Done, and nothing on the board changed. */ "same" | /** The real page is there to be checked. */ "built"; said: string | null; sign: string };
/** A board that needs the person, for the count on the tab and for notifications. */
const waits = ({ ref, called, slug, name, kind, said, who, sign }: Yours) => ({ ref, design: called, slug, name, kind, said, who, sign });
export type Waits = ReturnType<typeof waits>;
export type Away = { kind: Kind; ref: string; name: string; inside: string | null; at: number; holds: number; cover: { hash: string; w: number; h: number } | null };
export type WriteResult = { board: string; rev: number; variants: number[]; applied: number; replay?: true };
