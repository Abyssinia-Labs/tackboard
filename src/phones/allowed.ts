/**
 * Everything a phone may ask this Mac for. What isn't in this list is refused, whatever it is called and however it is asked:
 * nothing a phone says is ever passed on to the service's own addresses. Of what it may ask, only what is named here is read.
 */
import { UserError } from "../config";
import type { Rect, Store } from "../store";
import { ASKS, type Ask, UNDOES } from "./list";

export const REFUSED = "Phones can open designs, use them, comment and send. Do this on the Mac.";
/** Null: nothing new to say. */
export type Answer = { type: string; body: Uint8Array };
type With = Record<string, unknown>;

/** What the service does for its own pages too. */
export type Service = {
  store: Store; acts: Record<string, (b: any) => Promise<unknown>>;
  design(ref: string, version?: number): object; board(hash: string): string | null; use(hash: string): Promise<string | null>;
  /** Whether something with this number came before, and that it has now. */ had(once: string): boolean; firstTime(once: string): boolean;
  picture(name: string): Promise<{ path: string; type: string } | null>; image(name: string): { path: string; type: string } | null;
};

const MOST_WORDS = 20_000;
const text = (x: unknown) => { const s = String(x ?? ""); if (s.length > MOST_WORDS) throw new UserError("That is too long to send."); return s; };
const word = (x: unknown) => (typeof x === "string" && x.length <= 300 ? x : undefined), number = (x: unknown) => (Number.isFinite(x) ? x as number : undefined);
const list = (x: unknown) => (Array.isArray(x) ? x.slice(0, 500) : undefined), names = (x: unknown) => list(x)?.flatMap(s => word(s) ?? []);
const area = (x: any): Rect | undefined => (x && [x.x, x.y, x.w, x.h].every(Number.isFinite) ? { x: x.x, y: x.y, w: x.w, h: x.h } : undefined);
const to = (x: unknown) => (x === null ? null : number(x)), page = (x: any) => (x && typeof x === "object" ? { name: word(x.name) ?? "", el: word(x.el) } : undefined);
/** A comment, as a phone may write one. */
const comment = (b: With) => ({ design: word(b.design), boards: names(b.boards), board: word(b.board), el: word(b.el), rect: area(b.rect), text: text(b.text), to: to(b.to), note: b.note === true, trail: b.trail, built: page(b.built) });

/** A phone that didn't hear the answer says the same thing again, under the same number. */
const onceOf = (b: With) => (typeof b.once === "string" && /^[\w-]{22}$/.test(b.once) ? b.once : null);
const json = (x: unknown): Answer => ({ type: "application/json", body: Buffer.from(JSON.stringify(x ?? {})) });
const html = (s: string | null): Answer => { if (s === null) throw new UserError("That board is gone."); return { type: "text/html", body: Buffer.from(s) }; };
const file = async (f: { path: string; type: string } | null): Promise<Answer> => { if (!f) throw new UserError("That picture is gone."); return { type: f.type, body: await Bun.file(f.path).bytes() }; };

export function allowed({ store, acts, ...at }: Service): (what: unknown, b: With) => Promise<Answer> {
  const act = async (name: string, b: object) => json(await acts[name]!(b));
  const can: Record<Ask, (b: With) => Promise<Answer>> = {
    overview: async () => json(store.overview()),
    // Where the project is on this Mac is nobody else's business.
    design: async b => { const d = at.design(word(b.ref) ?? "", number(b.version)) as { project: object }; return json({ ...d, project: { ...d.project, root: "" } }); },
    decided: async b => { const { design, board } = store.resolve(word(b.of) ?? ""); return json(store.decided(board ?? { id: 0, design_id: design.id })); },
    board: async b => html(at.board(word(b.hash) ?? "")), use: async b => html(await at.use(word(b.hash) ?? "")),
    picture: async b => file(await at.picture(word(b.name) ?? "")), image: async b => file(at.image(word(b.name) ?? "")),
    seen: b => act("seen", { board: number(b.board), rev: number(b.rev) }),
    comment: async b => { const once = onceOf(b); if (once && at.had(once)) return json({}); const r = await act("comment", comment(b)); if (once) at.firstTime(once); return r; },
    draft: b => act("draft", { id: number(b.id), ...(b.text !== undefined && { text: text(b.text) }), ...(b.to !== undefined && { to: to(b.to) }), ...(typeof b.note === "boolean" && { note: b.note }), ...(b.boards !== undefined && { boards: names(b.boards) }), ...(b.delete === true && { delete: true }) }),
    reply: b => act("reply", { id: number(b.id), text: text(b.text), hold: b.hold === true }),
    "take-back": b => act("take-back", { id: number(b.id) }),
    // What a phone can't decide, it can't undo either.
    undo: async b => { const d = store.get<{ kind: string }>("select kind from decision where id=?", number(b.id) ?? 0); if (!d || !UNDOES.includes(d.kind)) throw new UserError(REFUSED); return act("undo", { id: number(b.id) }); },
    send: b => { const of = list(b.to)?.flatMap(p => (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? [[p[0], p[1]]] : [])); if (!of) throw new UserError("Choose who gets this first."); return act("send", { design: word(b.design), to: of }); },
    give: b => act("give", { id: number(b.id), to: number(b.to) }),
  };
  return async (what, b) => { if (typeof what !== "string" || !ASKS.has(what)) throw new UserError(REFUSED); return can[what as Ask](b && typeof b === "object" ? b : {}); };
}

/**
 * What was written on a phone while this Mac was away: new comments, ones that were there already, and who gets them. A phone
 * can leave this and nothing else. It runs inside one change.
 */
export type Left = { at: number; ref: string; say: With[]; send: [comment: number, session: number][]; to: number | null };
export function take(store: Store, b: Partial<Left>, firstTime: (once: string) => boolean): void {
  const { design } = store.resolve(word(b.ref) ?? ""), there = (s: unknown): s is number => Number.isFinite(s) && store.get("select 1 from session where id=?", s as number) !== null, out: [number, number][] = [];
  for (const raw of list(b.say) ?? []) {
    const c = comment(raw), about = { text: c.text, to: null, state: c.note ? "note" as const : "waiting" as const }, all = () => store.boards(design.id).map(b => b.slug); const once = onceOf(raw); if (!c.text.trim() || (once && !firstTime(once))) continue;
    /** The design may have changed meanwhile. What was said isn't lost for that: it is about the place then, or about the whole design. */
    const tries = [
      () => { if (c.boards) return store.commentAll(design, c.boards, about); const { board } = store.resolve(c.board ?? ""); if (!board || board.design_id !== design.id) throw new UserError("That board is gone."); return store.comment(design, board, { ...about, el: c.el, rect: c.el ? undefined : c.rect, trail: c.trail, built: c.built }); },
      () => { const { board } = store.resolve(c.board ?? ""), rect = c.rect ?? (board && { x: 0, y: 0, w: board.w, h: board.h }); if (!board || !rect) throw new UserError("That board is gone."); return store.comment(design, board, { ...about, rect }); },
      () => store.commentAll(design, all(), about),
    ];
    let made; for (const go of tries) try { made = go(); break; } catch (e) { if (!(e instanceof UserError) || go === tries.at(-1)) throw e; }
    const who = there(raw.to) ? raw.to : b.to; if (made && there(who)) out.push([made.id, who]);
  }
  for (const p of list(b.send) ?? []) if (Array.isArray(p) && there(p[1]) && store.get("select 1 from comment where id=? and design_id=? and state='waiting'", number(p[0]) ?? 0, design.id)) out.push([p[0], p[1]]);
  if (out.length) store.sendReview(design, out);
}
