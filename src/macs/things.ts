/**
 * What Macs share, thing by thing: how a row here is written down so that another Mac understands it, and how it becomes a row
 * there. Numbers differ from Mac to Mac, so everything that points at something else is written with that thing's global ID.
 *
 * A thing has parts. Each part is replaced as a whole and has its own stamp, so a new name and a new picture don't get in each
 * other's way. Parts of what this version doesn't know are kept and passed on as they are.
 */
import { basename } from "node:path";
import type { Store } from "../store";

export const KINDS = ["project", "session", "design", "board", "version", "rev", "variant", "build", "decision", "comment", "msg", "page", "passed", "called", "moved", "alias", "out", "visit"] as const;
export type Kind = (typeof KINDS)[number];
export type Row = Record<string, any>;
export type Parts = Record<string, any>;

/** Something this points at isn't here yet. */
export class Missing extends Error { constructor(readonly gid: string) { super(`${gid} isn't here yet`); } }
/** How things find each other: here by number, elsewhere by global ID. */
export type Refs = {
  store: Store; /** This Mac's ID and name. */ me: { id: string; name: string };
  /** Null when there is no such thing here. */ g(kind: Kind, id: unknown): string | null;
  /** A project stops going to other Macs, or goes to them again. */ apart(project: number, on: boolean): void;
  /** Throws `Missing`. */ l(kind: Kind, gid: unknown): number;
  /** Null when it isn't here yet. It is looked for again later. */ soft(kind: Kind, gid: unknown): number | null;
  /** Of a board that is only what a move left for the closed versions, the board itself. */ leftOf(gid: unknown): number | null;
  /** A revision's number on its board. */ rev(gid: unknown): number | null;
  /** The person had chosen other boards for it than its agent here was told. */ chosen(comment: number): void;
  /** What is known of one part of something. */ val(gid: string, part: string): any; /** The same by its number here. */ was(kind: Kind, id: unknown, part: string): any;
  /** The Mac a session is on, when it isn't this one. */ afar(session: number): string | null;
};
export type Thing = {
  table: string; /** The columns that make its key here. */ key: string[];
  /** What it can't be made without. */ needs: string[];
  /** Together with its number here, this tells apart two things that had the same number one after the other. */ mark(r: Row): string;
  read(r: Row, x: Refs): Parts; /** Returns its key here. `id` is null when it is new here. */ put(p: Parts, id: string | null, x: Refs, gid: string): string;
  /** The design it belongs to, by its number. */ design(r: Row, x: Refs): number | null;
};

const went = (x: Refs, design: number, from: number | null | undefined) => (from ? x.g("version", `${design}/${from}`) : null);
const nul = <T>(x: T | undefined | null): T | null => x ?? null, json = (s: unknown) => (typeof s === "string" ? JSON.parse(s) : null);
const revAt = (x: Refs, board: unknown, rev: unknown) => (board && typeof rev === "number" && rev > 0 ? x.g("rev", `${board}/${rev}`) : null);
const who = (x: Refs, s: string) => { const n = /^s(\d+)$/.exec(s)?.[1]; return n ? { s: x.g("session", Number(n)) } : s; };
const whoHere = (x: Refs, w: unknown) => (typeof w === "string" ? w : `s${x.soft("session", (w as { s: string }).s) ?? 0}`);
/** The columns of a comment or a page that point somewhere, wherever they turn up: in the row, in what it was before, in a decision. */
export function pack(r: Row, x: Refs, board = r.board_id): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(r)) out[k] =
    k === "to_session" ? x.g("session", v) : k === "design_id" ? x.g("design", v) : k === "board_id" ? (v ? x.g("board", v) : null) : k === "build_id" ? x.g("build", v) : k === "review" ? x.g("decision", v) :
    k === "rev" || k === "asked_rev" || k === "answer_rev" || k === "built_rev" ? revAt(x, board, v) :
    k === "boards" && typeof v === "string" ? (json(v) as Row[]).map(a => ({ id: x.g("board", a.id), rev: revAt(x, a.id, a.rev), asked: revAt(x, a.id, a.asked), answer: revAt(x, a.id, a.answer) })) :
    k === "undo_to" && typeof v === "string" ? { was: v === "null" ? null : pack(json(v), x, board) } :
    k === "talk" && typeof v === "string" ? (json(v) as Row[]).map(m => ({ ...m, who: who(x, m.who) })) : v;
  return out;
}
export function unpack(p: Row, x: Refs): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(p)) out[k] =
    k === "to_session" ? x.soft("session", v) : k === "design_id" ? x.soft("design", v) : k === "board_id" ? (v ? x.soft("board", v) : 0) : k === "build_id" ? x.soft("build", v) : k === "review" ? x.soft("decision", v) :
    k === "rev" || k === "asked_rev" || k === "answer_rev" || k === "built_rev" ? x.rev(v) ?? (k === "rev" ? 0 : null) :
    k === "boards" && v ? JSON.stringify((v as Row[]).flatMap(a => { const id = x.soft("board", a.id); return id ? [{ id, rev: x.rev(a.rev) ?? 0, asked: x.rev(a.asked) ?? 0, answer: x.rev(a.answer) }] : []; })) :
    k === "undo_to" && v ? (v.was === null ? "null" : JSON.stringify(unpack(v.was, x))) :
    k === "talk" && v ? JSON.stringify((v as Row[]).map(m => ({ ...m, who: whoHere(x, m.who) }))) : v;
  return out;
}
/** What was decided, by what it was. */
function packData(kind: string, d: Row, board: unknown, x: Refs): Row {
  if (kind === "keep") return { ...d, ids: d.ids.map((i: number) => x.g("comment", i)) };
  if (kind === "choose") return { ...d, variant: x.g("variant", d.variant), was: revAt(x, board, d.was), became: revAt(x, board, d.became) };
  if (kind === "withdraw") return { ...d, id: x.g("comment", d.id) };
  if (kind === "build") return { ...d, build: x.g("build", d.build), out: d.out.map((b: number) => x.g("board", b)) };
  if (kind === "send") return { ...d, was: d.was.map((c: Row) => { const on = x.store.get<{ b: number }>("select board_id b from comment where id=?", c.id)?.b; return { ...pack(c, x, on), id: x.g("comment", c.id) }; }), quiet: d.quiet.map((q: Row) => ({ id: x.g("board", q.id), rev: revAt(x, q.id, q.rev) })) };
  if (kind === "delete") return { comment: { ...pack(d.comment, x), id: x.g("comment", d.comment.id) }, msgs: d.msgs.map((m: Row) => ({ ...m, who: who(x, m.who) })) };
  return d;
}
/** What was decided never changes, but what it was about may be gone here by now. Then it is still about that. */
function still(now: any, was: any): any {
  if (now === null) return was ?? null; if (typeof now !== "object" || !was || typeof was !== "object") return now;
  return Array.isArray(now) ? now.map((x, i) => still(x, was[i])) : Object.fromEntries(Object.entries(now).map(([k, v]) => [k, still(v, was[k])]));
}
function unpackData(kind: string, d: Row, x: Refs): Row {
  const c = (gid: unknown) => x.soft("comment", gid) ?? 0;
  if (kind === "keep") return { ...d, ids: d.ids.map(c) };
  if (kind === "choose") return { ...d, variant: x.soft("variant", d.variant) ?? 0, was: x.rev(d.was) ?? 0, became: x.rev(d.became) ?? 0 };
  if (kind === "withdraw") return { ...d, id: c(d.id) };
  if (kind === "build") return { ...d, build: x.soft("build", d.build) ?? 0, out: d.out.map((b: string) => x.soft("board", b) ?? 0) };
  if (kind === "send") return { ...d, was: d.was.map((w: Row) => ({ ...unpack(w, x), id: c(w.id) })), quiet: d.quiet.map((q: Row) => ({ id: x.soft("board", q.id) ?? 0, rev: x.rev(q.rev) ?? 0 })) };
  if (kind === "delete") return { comment: { ...unpack(d.comment, x), id: x.soft("comment", d.comment.id) ?? 0 }, msgs: d.msgs.map((m: Row) => ({ ...m, who: whoHere(x, m.who) })) };
  return d;
}

/** Writes some columns of a row, or makes it. Returns its number. */
function set(x: Refs, table: string, id: string | null, cols: Row): string {
  const ks = Object.keys(cols); if (id !== null) { x.store.run(`update ${table} set ${ks.map(k => `${k}=?`).join(",")} where id=?`, ...ks.map(k => cols[k]), Number(id)); return id; }
  return String(x.store.run(`insert into ${table}(id,${ks.join(",")}) values(?,${ks.map(() => "?").join(",")})`, x.store.fresh(table as Parameters<Store["fresh"]>[0]), ...ks.map(k => cols[k])));
}
const tidied = (x: Refs, kind: string, id: unknown) => { const t = x.store.get<{ named: number | null; away: number | null }>("select named, away from tidy where kind=? and id=?", kind, id); return { named: t?.named ?? null, away: t?.away ?? null }; };
const tidy = (x: Refs, kind: string, id: string, p: Parts) => { const { named = null, away = null } = p; if (named !== null || away !== null || x.store.get("select 1 from tidy where kind=? and id=?", kind, Number(id))) x.store.run("insert into tidy(kind,id,named,away) values(?1,?2,?3,?4) on conflict do update set named=?3, away=?4", kind, Number(id), named, away); return id; };
/** An address, or a number for now when something else has it. Who keeps it is settled right after. */
const free = (x: Refs, table: string, within: string, scope: unknown[], id: string | null, slug: string, gid: string) => (x.store.get(`select 1 from ${table} where ${within} slug=? and id is not ?`, ...scope, slug, id === null ? null : Number(id)) ? `~${gid}` : slug);
/** What it wants to be called, while it is only called something for now. */
export const isTemporary = (slug: string) => slug.startsWith("~");
const boardDesign = (x: Refs, board: unknown) => nul(x.store.get<{ d: number }>("select design_id d from board where id=?", board)?.d), commentDesign = (x: Refs, c: unknown) => nul(x.store.get<{ d: number }>("select design_id d from comment where id=?", c)?.d);

/** No agent has it, and it isn't an answer to one. */
export const isDraft = (s: Row) => (s.state === "waiting" || s.state === "note") && (s.undo_to ?? null) === null && (s.withdrawn ?? null) === null;
/** It was given to an agent before, and when isn't known here. */
const ASKED = -1;
/** Written on a phone, which gave it a number of its own. Another Mac may have been given the same one, so that number says what it is. */
export function fromPhone(store: Store, c: { id: number; at: number }): { once: string; asked: number | null; words: string; own: number | null } | null { return store.get<{ once: string; asked: number | null; words: string; own: number | null }>("select once, asked, words, own from had_comment where comment_id=? and at>=? order by at desc limit 1", c.id, c.at); }

export const THINGS: Record<Kind, Thing> = {
  project: {
    table: "project", key: ["id"], needs: ["made", "name", "slug"], mark: r => `${r.at} ${r.slug}`, design: () => null,
    read: (r, x) => { const repo = x.store.get<Row>("select origin, first from repo where project_id=?", r.id); return { made: { at: r.at }, name: r.name, slug: r.slug, repo: repo ? { origin: repo.origin, first: repo.first } : null, /** What is in it doesn't go to other Macs. */ only: x.store.get("select 1 from only_on where project_id=?", r.id) ? true : null, ...tidied(x, "project", r.id) }; },
    put: (p, id, x, gid) => { const at = set(x, "project", id, { ...(id === null && { key: `mac:${gid}`, at: p.made.at }), slug: free(x, "project", "", [], id, p.slug, gid), name: p.name }); if (p.repo) x.store.run("insert into repo values(?1,?2,?3) on conflict do update set origin=coalesce(origin,?2), first=coalesce(first,?3)", Number(at), p.repo.origin, p.repo.first); if (!!p.only !== !!x.store.get("select 1 from only_on where project_id=?", Number(at))) x.apart(Number(at), !!p.only); return tidy(x, "project", at, p); },
  },
  session: {
    table: "session", key: ["id"], needs: ["made", "is"], mark: r => `${r.harness} ${r.ext_id}`, design: () => null,
    read: (r, x) => ({ made: { harness: r.harness, mac: x.afar(r.id) ?? x.me.id }, is: { task: r.task, folder: r.dir ? basename(r.dir) : null }, ended: r.ended, /** To the hour, so it isn't new all the time. */ seen: Math.floor(r.seen / 36e5) * 36e5 }),
    // The ID that delivery uses stays where it is, so nobody here can hand anything to an agent elsewhere.
    put: (p, id, x) => { const at = set(x, "session", id, { ...(id === null && { harness: p.made.harness, seen: 0 }), task: p.is.task, dir: p.is.folder, ended: nul(p.ended) }); if (p.seen) x.store.run("update session set seen=max(seen,?) where id=?", p.seen, Number(at)); if (id === null) x.store.run("insert or ignore into afar values(?,?)", Number(at), p.made.mac); else x.store.run("update afar set mac=? where session_id=?", p.made.mac, Number(at)); /* One that works here does, whatever another Mac says. */ return at; },
  },
  design: {
    table: "design", key: ["id"], needs: ["made", "in", "name", "slug"], mark: r => `${r.at} ${r.slug}`, design: r => r.id,
    read: (r, x) => ({ made: { at: r.at, mac: x.me.name }, in: x.g("project", r.project_id), name: r.name, slug: r.slug, about: r.about, done: { done: r.done, reopened: r.reopened }, /** The version that the open one started from. */ from: went(x, r.id, x.store.get<{ f: number | null }>("select from_n f from version where design_id=? and closed_at is null", r.id)?.f), ...tidied(x, "design", r.id) }),
    put: (p, id, x, gid) => {
      const project = x.l("project", p.in), at = set(x, "design", id, { ...(id === null && { at: p.made.at }), project_id: project, slug: free(x, "design", "project_id=? and", [project], id, p.slug, gid), name: p.name, about: nul(p.about), done: nul(p.done?.done), reopened: nul(p.done?.reopened) });
      if (id === null) x.store.run("insert or ignore into version(design_id,n,at) values(?,1,?)", Number(at), p.made.at); return tidy(x, "design", at, p);
    },
  },
  board: {
    table: "board", key: ["id"], needs: ["made", "in", "name", "slug", "size"], mark: r => `${r.id}`, design: r => r.design_id,
    read: (r, x) => { const left = x.store.get<{ b: number }>("select board_id b from moved where design_id=? and json_extract(was, '$.ghost')=?", r.design_id, r.id); return { made: { at: x.store.get<{ at: number }>("select at from rev where board_id=? order by rev limit 1", r.id)?.at ?? 0, /** Where it was drawn. It only is the same as another one with its address if it was never moved there. */ in: x.g("design", r.design_id), ...(x.store.get("select 1 from moved where board_id=?", r.id) ? { moved: true } : {}), /** What stayed for the versions when that board was moved. */ ...(left ? { of: x.g("board", left.b) } : {}) }, in: x.g("design", r.design_id), slug: r.slug, name: r.name, size: { w: r.w, h: r.h }, sort: r.sort, look: { look: r.look, yours: r.look_yours, why: r.why }, ...tidied(x, "board", r.id) }; },
    put: (p, id, x, gid) => { const design = x.l("design", p.in); return tidy(x, "board", set(x, "board", id, { design_id: design, slug: free(x, "board", "design_id=? and", [design], id, p.slug, gid), name: p.name, w: p.size.w, h: p.size.h, sort: p.sort ?? 0, look: nul(p.look?.look), look_yours: nul(p.look?.yours), why: nul(p.look?.why) }), p); },
  },
  // Only closed ones. Each is a thing of its own, and its number says how many were closed before it, on any Mac. See `versions` in shared.ts.
  version: {
    table: "version", key: ["design_id", "n"], needs: ["made", "closed"], mark: r => `${r.at} ${r.closed_at} ${r.name}`, design: r => r.design_id,
    read: (r, x) => {
      const its = x.g("version", `${r.design_id}/${r.n}`)!, was = x.val(its, "closed")?.holds as [string, string][] | undefined, first = r.n > 1 ? x.g("version", `${r.design_id}/${r.n - 1}`) : null, before = first && (x.val(first, "made")?.turn ?? x.val(first, "closed")?.at ?? 0);
      return { made: { design: x.g("design", r.design_id), n: r.n, from: went(x, r.design_id, r.from_n), at: r.at, /** By a clock that is never behind the version before it. */ turn: Math.max(r.closed_at, before === null ? 0 : before + 1) },
        // What was in it was decided when it was closed. Only a board that is gone since is looked for again.
        closed: { name: r.name, at: r.closed_at, holds: was && !was.some(([b]) => x.val(b, "gone") === true) ? was : x.store.boards(r.design_id, r.n).map(b => [x.g("board", b.id), revAt(x, b.id, b.rev)]) } };
    },
    put: () => { throw new Error("Versions are put in place design by design."); },
  },
  rev: {
    table: "rev", key: ["board_id", "rev"], needs: ["made"], mark: r => `${r.at} ${r.hash}`, design: (r, x) => boardDesign(x, r.board_id),
    // `up`: what it was drawn on. `clock` is put in when it gets its stamp.
    read: (r, x) => { const up = x.store.get<{ rev: number }>("select rev from rev where board_id=? and rev<? order by rev desc limit 1", r.board_id, r.rev), by = x.g("session", r.session_id); return { made: { board: x.g("board", r.board_id), up: up ? [revAt(x, r.board_id, up.rev)] : [], hash: r.hash, at: r.at, /** Somebody drew it. Who comes on its own, and may come later. */ ...(by !== null && { signed: true }) }, v: r.version, by }; },
    put: () => { throw new Error("Revisions are put in place board by board."); },
  },
  variant: {
    table: "variant", key: ["id"], needs: ["made", "state"], mark: r => `${r.at} ${r.hash}`, design: (r, x) => boardDesign(x, r.board_id),
    read: (r, x) => ({ made: { board: x.g("board", r.board_id), el: r.el, base: revAt(x, r.board_id, r.base), head: revAt(x, r.board_id, r.head), hash: r.hash, edits: r.edits, at: r.at }, by: x.g("session", r.session_id), state: r.state }),
    put: (p, id, x) => { if (!x.store.get("select 1 from blob where hash=?", p.made.hash)) throw new Missing(`blob ${p.made.hash}`); return set(x, "variant", id, { ...(id === null && { el: p.made.el, hash: p.made.hash, edits: p.made.edits, at: p.made.at }), board_id: x.l("board", p.made.board), base: x.rev(p.made.base) ?? 0, head: x.rev(p.made.head) ?? 0, session_id: x.soft("session", p.by), state: p.state }); },
  },
  build: {
    table: "build", key: ["id"], needs: ["made"], mark: r => `${r.at}`, design: r => r.design_id,
    read: (r, x) => ({ made: { design: x.g("design", r.design_id), to: x.g("session", r.to_session), note: r.note, at: r.at } }),
    put: (p, id, x) => set(x, "build", id, { design_id: x.l("design", p.made.design), to_session: x.soft("session", p.made.to), note: p.made.note, at: p.made.at }),
  },
  decision: {
    table: "decision", key: ["id"], needs: ["made", "data"], mark: r => `${r.at} ${r.kind}`, design: r => r.design_id,
    read: (r, x) => ({ made: { kind: r.kind, at: r.at, mac: x.store.get<{ mac: string }>("select mac from decided_on where decision_id=?", r.id)?.mac ?? x.me.id }, data: { design: x.g("design", r.design_id), board: r.board_id ? x.g("board", r.board_id) : null, is: still(packData(r.kind, json(r.data), r.board_id, x), x.was("decision", r.id, "data")?.is) }, undone: r.undone }),
    put: (p, id, x) => { const at = set(x, "decision", id, { ...(id === null && { kind: p.made.kind, at: p.made.at }), design_id: x.l("design", p.data.design), board_id: !p.data.board ? 0 : x.val(p.data.board, "gone") === true ? x.leftOf(p.data.board) ?? 0 : x.l("board", p.data.board), data: JSON.stringify(unpackData(p.made.kind, p.data.is, x)), undone: nul(p.undone) }); if (id === null && p.made.mac !== x.me.id) x.store.run("insert or ignore into decided_on values(?,?)", Number(at), p.made.mac); return at; },
  },
  comment: {
    table: "comment", key: ["id"], needs: ["made", "on", "n", "state"], mark: r => `${r.at}`, design: r => r.design_id,
    read: (r, x) => { const { state, to_session, handed_at, asked_rev, asked_at, answer_rev, undo_to, withdrawn, review, built, boards, updated } = r, phone = fromPhone(x.store, r as { id: number; at: number });
      if (phone && phone.asked === null && state === "sent" && asked_at) { x.store.run("update had_comment set asked=? where once=?", asked_at, phone.once); phone.asked = asked_at; }
      // Which boards it is about is a choice of its own. Whether it is a note, or who has it, doesn't say that again. What was done on each of them goes with who has it.
      const its = typeof boards === "string" ? pack({ boards }, x).boards as Row[] : null, draft = isDraft(r);
      return { made: { at: r.at, ...(phone && { once: phone.once }) }, /** As the phone said them. */ ...(phone?.words && { words: phone.words }), on: { ...pack({ design_id: r.design_id, board_id: r.board_id, rev: r.rev }, x), version: r.version, el: r.el, rect: r.rect, label: r.label, trail: r.trail }, n: r.n, about: its && its.map(({ id, rev, asked }) => ({ id, rev, asked })), state: { ...pack({ state, to_session, handed_at, asked_rev, asked_at, answer_rev, undo_to, withdrawn, review, built, boards: draft ? null : boards, updated }, x, r.board_id), /** `new`: no agent was ever given it. `first`: this is the first time that one is. */ ...(phone && { phone: phone.asked === null ? "new" : phone.asked === asked_at ? "first" : "yes" }) } }; },
    put: (p, id, x) => {
      const design = x.l("design", p.on.design_id), its = p.on.board_id && x.val(p.on.board_id, "gone") === true ? x.leftOf(p.on.board_id) : null, board = its ?? (p.on.board_id ? x.l("board", p.on.board_id) : 0), rev = its === null ? x.rev(p.on.rev) : x.store.head(its).rev; if (p.on.rev && rev === null) throw new Missing(p.on.rev);
      const taken = x.store.get("select 1 from comment where design_id=? and n=? and id is not ?", design, p.n, id === null ? null : Number(id)), low = x.store.get<{ n: number }>("select min(n) n from comment where design_id=?", design)?.n ?? 0;
      const was = id === null ? null : x.store.get<Row>("select * from comment where id=?", Number(id)), { phone, ...state } = p.state, done = (state.boards ?? []) as Row[]; if (p.about) state.boards = (p.about as Row[]).map(a => done.find(b => b.id === a.id) ?? { ...a, answer: null }); const now = unpack(state, x);
      // Both Macs got it from a phone, and only one of them had its place. It is on a board, or about several, and never half of each.
      if (board) now.boards = null; else if (!now.boards) now.boards = x.store.aboutEvery(design);
      // What was being handed to its agent while this came isn't what it was any more, whatever the other Mac's clock says.
      if (was) now.updated = Object.keys(now).some(k => k !== "updated" && (now[k] ?? null) !== (was[k] ?? null)) ? Math.max(now.updated, was.updated + 1) : was.updated;
      const at = set(x, "comment", id, { ...((id === null || p.made.once) && { at: p.made.at }), ...p.on, ...now, design_id: design, board_id: board, rev: rev ?? 0, n: taken ? Math.min(0, low) - 1 : p.n });
      if (p.made.once) x.store.run("insert into had_comment(once,comment_id,words,at,asked) values(?1,?2,?5,?3,?4) on conflict do update set comment_id=?2, at=max(at,?3), asked=case when ?4=-1 then coalesce(asked,-1) else coalesce(?4,asked) end, words=case when ?5='' then words else ?5 end", p.made.once, Number(at), Math.max(p.made.at, Date.now()), phone === "first" ? now.asked_at : phone === "new" ? null : ASKED, p.words ?? "");
      // Its agent here has read it, and on the other Mac the person had chosen other boards. One that left the design is nobody's choice.
      if (was?.to_session && was.to_session === now.to_session && was.boards && now.boards && x.store.hasRead(Number(id), was.to_session)) { const ids = (s: unknown) => (json(s) as { id: number }[]).map(b => b.id), a = ids(was.boards), b = ids(now.boards), in_ = new Set(x.store.boards(design).map(b => b.id)); if (b.some(i => !a.includes(i)) || a.some(i => !b.includes(i) && in_.has(i))) x.chosen(Number(id)); }
      // Its agent here had it, and on another Mac it went to somebody else or was taken back. So the agent is told to leave it.
      if (was?.to_session && was.state !== "done" && was.state !== "kept" && (was.handed_at !== null || was.state === "working" || was.state === "asked" || x.store.hasRead(Number(id), was.to_session)) && now.state !== "done" && (now.to_session !== was.to_session || (now.withdrawn !== null && was.withdrawn === null) || now.state === "waiting") && !x.store.get("select 1 from afar where session_id=?", was.to_session)) x.store.run("insert or ignore into passed(comment_id,session_id,at) values(?,?,?)", Number(at), was.to_session, Date.now());
      if (!taken) x.store.run("update design set next_comment=max(next_comment,?) where id=?", p.n + 1, design); return at;
    },
  },
  msg: {
    table: "msg", key: ["id"], needs: ["made", "text"], mark: r => `${r.at} ${r.comment_id}`, design: (r, x) => commentDesign(x, r.comment_id),
    read: (r, x) => ({ made: { comment: x.g("comment", r.comment_id), who: who(x, r.who), options: r.options, at: r.at }, text: r.text }),
    put: (p, id, x) => { const c = x.l("comment", p.made.comment); if (id === null || x.store.get("select 1 from msg where id=? and text<>?", Number(id), p.text)) x.store.run("update comment set updated=max(updated+1,?) where id=?", Date.now(), c); return set(x, "msg", id, { ...(id === null && { options: p.made.options }), /* Both Macs may have made the first words of a comment from the phone. */ at: p.made.at, comment_id: c, who: whoHere(x, p.made.who), text: p.text }); },
  },
  page: {
    table: "page", key: ["board_id"], needs: ["is"], mark: () => "", design: (r, x) => boardDesign(x, r.board_id),
    read: (r, x) => ({ is: pack(r, x) }),
    put: (p, _, x) => { const r = { ...unpack(p.is, x), board_id: x.l("board", p.is.board_id) } as Row, ks = Object.keys(r); x.store.run(`insert or replace into page(${ks.join(",")}) values(${ks.map(() => "?").join(",")})`, ...ks.map(k => r[k])); return String(r.board_id); },
  },
  passed: {
    table: "passed", key: ["comment_id", "session_id"], needs: ["is"], mark: () => "", design: (r, x) => commentDesign(x, r.comment_id),
    read: (r, x) => ({ is: { comment: x.g("comment", r.comment_id), session: x.g("session", r.session_id), at: r.at, told: r.told } }),
    put: (p, _, x) => { const c = x.l("comment", p.is.comment), s = x.l("session", p.is.session); x.store.run("insert or replace into passed values(?,?,?,?)", c, s, p.is.at, p.is.told); return `${c}/${s}`; },
  },
  called: {
    table: "called_off", key: ["board_id", "session_id"], needs: ["is"], mark: () => "", design: (r, x) => boardDesign(x, r.board_id),
    read: (r, x) => ({ is: { board: x.g("board", r.board_id), session: x.g("session", r.session_id), at: r.at, told: r.told } }),
    put: (p, _, x) => { const b = x.l("board", p.is.board), s = x.l("session", p.is.session); x.store.run("insert or replace into called_off values(?,?,?,?)", b, s, p.is.at, p.is.told); return `${b}/${s}`; },
  },
  moved: {
    table: "moved", key: ["design_id", "slug"], needs: ["is"], mark: () => "", design: r => r.design_id,
    read: (r, x) => { const was = json(r.was); return { is: { design: x.g("design", r.design_id), slug: r.slug, board: x.g("board", r.board_id), was: { ...was, ghost: was.ghost && x.g("board", was.ghost) }, at: r.at } }; },
    put: (p, _, x) => { const d = x.l("design", p.is.design), { was } = p.is; x.store.run("insert or replace into moved values(?,?,?,?,?)", d, p.is.slug, x.l("board", p.is.board), JSON.stringify({ ...was, ghost: was.ghost && x.soft("board", was.ghost) }), p.is.at); return `${d}/${p.is.slug}`; },
  },
  alias: {
    table: "moved_comment", key: ["design_id", "n"], needs: ["is"], mark: () => "", design: r => r.design_id,
    read: (r, x) => ({ is: { design: x.g("design", r.design_id), n: r.n, comment: x.g("comment", r.comment_id) } }),
    put: (p, _, x) => { const d = x.l("design", p.is.design); x.store.run("insert or replace into moved_comment values(?,?,?)", d, p.is.n, x.l("comment", p.is.comment)); return `${d}/${p.is.n}`; },
  },
  out: {
    table: "left_out", key: ["design_id", "n", "board_id"], needs: ["is"], mark: () => "", design: r => r.design_id,
    read: (r, x) => ({ is: { design: x.g("design", r.design_id), n: r.n, board: x.g("board", r.board_id) } }),
    put: (p, _, x) => { const d = x.l("design", p.is.design), b = x.l("board", p.is.board); x.store.run("insert or ignore into left_out values(?,?,?)", d, p.is.n, b); return `${d}/${p.is.n}/${b}`; },
  },
  visit: {
    table: "visit", key: ["design_id", "session_id"], needs: ["is"], mark: () => "", design: r => r.design_id,
    read: (r, x) => ({ is: { design: x.g("design", r.design_id), session: x.g("session", r.session_id), at: r.at } }),
    put: (p, _, x) => { const d = x.l("design", p.is.design), s = x.l("session", p.is.session); x.store.run("insert or replace into visit values(?,?,?)", d, s, p.is.at); return `${d}/${s}`; },
  },
};

/** Which rows make a thing different when they change. `on` gives its key from that row. */
export const WATCHED: { table: string; kind: Kind | "seen"; on: (r: "new" | "old") => string; /** For tables that hold more than one kind. */ kindOf?: (r: "new" | "old") => string }[] = [
  ...KINDS.map(kind => ({ table: THINGS[kind].table, kind, on: (r: string) => THINGS[kind].key.map(k => `${r}.${k}`).join(" || '/' || ") })),
  { table: "tidy", kind: "project", on: r => `${r}.id`, kindOf: r => `${r}.kind` }, { table: "repo", kind: "project", on: r => `${r}.project_id` }, { table: "version", kind: "design", on: r => `${r}.design_id` }, { table: "only_on", kind: "project", on: r => `${r}.project_id` }, { table: "seen", kind: "seen", on: r => `${r}.board_id` },
];
