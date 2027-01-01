/**
 * Everything a phone may ask this Mac for. What isn't in this list is refused, whatever it is called and however it is asked:
 * nothing a phone says is ever passed on to the service's own addresses. Of what it may ask, only what is named here is read.
 */
import { UserError } from "../config";
import type { Comment, Design, Rect, Store } from "../store";
import { ASKS, type Ask, UNDOES } from "./list";
import type { Numbers } from "./numbers";

export const REFUSED = "Phones can open designs, use them, comment and send. Do this on the Mac.";
/** Null: nothing new to say. */
export type Answer = { type: string; body: Uint8Array };
type With = Record<string, unknown>;

/** Whether something with this number came before, and that it has now. For a comment also which one it became, and with which words. */
export type Before = { had(once: string): boolean; firstTime(once: string): boolean; became(once: string, comment: number, words: string, as?: string | null): void; is(once: string): { id: number; words: string } | null };

/** What the service does for its own pages too. */
export type Service = {
  store: Store; acts: Record<string, (b: any) => Promise<unknown>>;
  design(ref: string, version?: number): object; board(hash: string): string | null; use(hash: string): Promise<string | null>;
  /** What came from phones before. */ before: Before; numbers: Numbers;
  picture(name: string): Promise<{ path: string; type: string } | null>; image(name: string): { path: string; type: string } | null;
};

const MOST_WORDS = 20_000;
const text = (x: unknown) => { const s = String(x ?? ""); if (s.length > MOST_WORDS) throw new UserError("That is too long to send."); return s; };
const word = (x: unknown) => (typeof x === "string" && x.length <= 300 ? x : undefined), number = (x: unknown) => (Number.isFinite(x) ? x as number : undefined);
/** Made here, by `Numbers`, of what the phone said, however many boards that names. */
const saidAs = (x: unknown) => (typeof x === "string" ? x : undefined);
const list = (x: unknown) => (Array.isArray(x) ? x.slice(0, 500) : undefined), names = (x: unknown) => list(x)?.flatMap(s => word(s) ?? []);
const area = (x: any): Rect | undefined => (x && [x.x, x.y, x.w, x.h].every(Number.isFinite) ? { x: x.x, y: x.y, w: x.w, h: x.h } : undefined);
const to = (x: unknown) => (x === null ? null : number(x)), page = (x: any) => (x && typeof x === "object" ? { name: word(x.name) ?? "", el: word(x.el) } : undefined);
/** A comment, as a phone may write one. */
const comment = (b: With) => ({ design: word(b.design), boards: names(b.boards), board: word(b.board), el: word(b.el), rect: area(b.rect), text: text(b.text), to: to(b.to), note: b.note === true, trail: b.trail, built: page(b.built) });

/**
 * A phone says which boards it means, and not only the address they had when it saw them: that may be another board's by now.
 * `lost`: what it is about isn't on any screen of this Mac. `away`: some of it isn't here yet, or can't be known here, and then
 * nothing is guessed.
 */
function placed(store: Store, b: With, /** The design that it is in already. */ home?: number): With & { lost?: boolean; away?: boolean } {
  if (b.on === undefined) return b; const all = Array.isArray(b.on); if (all ? (b.on as unknown[]).includes(null) : b.on === null) return { ...b, board: undefined, boards: undefined, lost: true, away: true }; const ids = (all ? b.on as unknown[] : [b.on]).filter((x): x is number => Number.isFinite(x)), all_ = ids.flatMap(id => store.get<{ d: number }>("select design_id d from board where id=?", id)?.d ?? []);
  // One of them may have been moved since. What is said about several stays with the others, as it does when the Mac has it by then.
  const design = all_.find(d => d === (home ?? said(() => store.resolve(word(b.design) ?? "").design.id))) ?? all_[0];
  if (design === undefined) return { ...b, board: undefined, boards: undefined, lost: true }; const there = store.boards(design).filter(x => ids.includes(x.id)), at = store.nowAt("design", design)!;
  return { ...b, design: at, board: !all && there.length ? `${at}/${there[0]!.slug}` : undefined, boards: all && there.length ? there.map(x => x.slug) : undefined, lost: !there.length };
}

/** A phone that didn't hear the answer says the same thing again, under the same number. */
const onceOf = (b: With) => (typeof b.once === "string" && /^[\w-]{22}$/.test(b.once) ? b.once : null);
const json = (x: unknown): Answer => ({ type: "application/json", body: Buffer.from(JSON.stringify(x ?? {})) });
const html = (s: string | null): Answer => { if (s === null) throw new UserError("That board is gone."); return { type: "text/html", body: Buffer.from(s) }; };
const file = async (f: { path: string; type: string } | null): Promise<Answer> => { if (!f) throw new UserError("That picture is gone."); return { type: f.type, body: await Bun.file(f.path).bytes() }; };

export function allowed({ store, acts, numbers, ...at }: Service): (what: unknown, b: With, own?: boolean) => Promise<Answer> {
  const act = async (name: string, b: object) => json(numbers.gave(await acts[name]!(b)));
  const can: Record<Ask, (b: With) => Promise<Answer>> = {
    overview: async () => json(numbers.overview(store.overview())),
    // Where the project is on this Mac is nobody else's business.
    design: async b => { const d = at.design(word(b.ref) ?? "", number(b.version)) as Parameters<Numbers["design"]>[0]; return json({ ...numbers.design(d), project: { ...d.project, root: "" } }); },
    decided: async b => { const { design, board } = store.resolve(word(b.of) ?? ""); return json(numbers.decided(store.decided(board ?? { id: 0, design_id: design.id }))); },
    board: async b => html(at.board(word(b.hash) ?? "")), use: async b => html(await at.use(word(b.hash) ?? "")),
    picture: async b => file(await at.picture(word(b.name) ?? "")), image: async b => file(at.image(word(b.name) ?? "")),
    seen: async b => (number(b.board) === undefined ? json({}) : act("seen", { board: number(b.board), rev: number(b.rev) })),
    comment: async b => { const once = onceOf(b); if (once && (at.before.had(once) || numbers.isThrown(b))) return json({}); const p = placed(store, b); if (p.lost) throw new UserError("That board isn’t there any more, or not yet on the Mac that answered. Your comment wasn’t saved."); const c = comment(p); /* In the same change, so another Mac hears of both together. */ return json(numbers.gave(await acts.comment!({ ...c, made: (id: number) => { if (once) { at.before.firstTime(once); at.before.became(once, id, c.text.trim(), saidAs(b.as)); } } }))); },
    draft: async was => { const b = was.boards === undefined || was.on === undefined ? was : placed(store, was), c = b !== was && store.get<{ d: number }>("select design_id d from comment where id=?", number(was.id) ?? 0); if (b.lost || (c && (store.nowAt("design", c.d) !== b.design || (b.boards as string[]).length < (was.on as unknown[]).length))) throw new UserError("One of these boards isn’t there any more, or not yet on the Mac that answered. Nothing was changed."); return act("draft", { id: number(b.id), ...(b.text !== undefined && { text: text(b.text) }), ...(b.to !== undefined && { to: to(b.to) }), ...(typeof b.note === "boolean" && { note: b.note }), ...(b.boards !== undefined && { boards: names(b.boards) }), ...(b.delete === true && { delete: true }) }); },
    reply: b => act("reply", { id: number(b.id), text: text(b.text), hold: b.hold === true }),
    "take-back": b => act("take-back", { id: number(b.id) }),
    // What a phone can't decide, it can't undo either.
    undo: async b => { const d = store.get<{ kind: string }>("select kind from decision where id=?", number(b.id) ?? 0); if (!d || !UNDOES.includes(d.kind)) throw new UserError(REFUSED); return act("undo", { id: number(b.id) }); },
    send: b => { const of = list(b.to)?.flatMap(p => (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? [[p[0], p[1]]] : [])); if (!of) throw new UserError("Choose who gets this first."); return act("send", { design: word(b.design), to: of }); },
    give: b => act("give", { id: number(b.id), to: number(b.to) }),
  };
  return async (what, b, own = true) => { if (typeof what !== "string" || !ASKS.has(what)) throw new UserError(REFUSED); return can[what as Ask](numbers.asked(what as Ask, b && typeof b === "object" ? b : {}, own)); };
}

/**
 * What was written on a phone while this Mac was away: new comments, ones that were there already, and who gets them. A phone
 * can leave this and nothing else. It runs inside one change.
 */
export type Left = { at: number; ref: string; say: With[]; send: [comment: number, session: number][]; to: number | null };
/** Words that found no place, and what they were about: a design that is archived, has no boards any more, or isn't on this Mac. */
export type Unplaced = { about: string; why: "archived" | "empty" | "gone" | /** It isn't here yet. */ "away" | /** The comment was deleted meanwhile. */ "deleted" | /** It was sent or changed meanwhile. */ "late"; text: string };
/** Null when the store says no to it, which it also would the next time. What goes wrong otherwise is thrown on, so that it is tried again. */
const said = <T>(f: () => T): T | null => { try { return f(); } catch (e) { if (e instanceof UserError) return null; throw e; } };
/**
 * The design may have changed meanwhile, and the phone has said that this was sent. So each comment goes where it was meant to,
 * also when its board is in another design by now, or else on the whole design. If there is no such place, or it was put away, where
 * nobody would see the comment, its words are handed to `lose`. One that has no place doesn't take the others with it.
 *
 * One may be here already: the Mac took it just before it fell asleep, and the phone never heard. It isn't made again, but it is
 * sent, and gets the words it has on the phone by now, the boards it is about there, and whether it is a note, each unless that was
 * changed here. The phone's own clock says which of two that it left came first.
 */
export function take(store: Store, b: Partial<Left>, before: Before, lose: (u: Unplaced) => void): void {
  const at = (ref: unknown) => said(() => store.resolve(word(ref) ?? "")), there = (s: unknown): s is number => Number.isFinite(s) && store.get("select 1 from session where id=?", s as number) !== null, out = new Map<number, { design: Design; to: [number, number][] }>();
  const goes = (design: Design, comment: number, to: number) => { const o = out.get(design.id) ?? { design, to: [] }; o.to.push([comment, to]); out.set(design.id, o); };
  for (const was of list(b.say) ?? []) {
    if (!was || typeof was !== "object") continue; let raw = placed(store, was as With); const words = typeof raw.text === "string" ? raw.text.trim() : "", once = onceOf(raw); if (!words) continue; const goesTo = there(raw.to) ? raw.to : b.to;
    const had = once ? before.is(once) : null, is = had && store.get<Comment>("select * from comment where id=?", had.id);
    // Words that are newer than what this Mac heard, and have no place in the comment by now, are shown to the person, once. Only they know which of the two they meant.
    const came = raw.was as { on: unknown; note: boolean; at: number } | undefined, older = !!came && Number(raw.at) < came.at, late = (why: "deleted" | "late") => { if (words !== had?.words && !older && before.firstTime(`${once} ${new Bun.CryptoHasher("sha256").update(words).digest("hex")}`)) lose({ about: word(raw.design) ?? word(raw.board)?.split("/").slice(0, 2).join("/") ?? word(b.ref) ?? "", why, text: words.slice(0, MOST_WORDS) }); };
    // It was thrown away, and stays so.
    if (once && (had ? !is : raw.gone)) { late("deleted"); continue; }
    if (once && !before.firstTime(once)) {
      const c = is; if (!had || !c) continue; const has = store.messages(c.id), here = has.some(m => m.text === words); if (c.state !== "waiting" && c.state !== "note") { if (!here) late("late"); continue; } raw = placed(store, was as With, c.design_id);
      const d = store.get<Design>("select * from design where id=?", c.design_id)!;
      // What the phone said before that waited somewhere, and comes after what it said since.
      if (older) { if (there(goesTo)) goes(d, c.id, goesTo); continue; } if (words !== had.words && has.length === 1 && has[0]!.text === had.words && said(() => { store.editDraft(c, { text: text(raw.text) }); return true; })) before.became(once, c.id, words); else if (!here) late("late");
      /* One that was moved to another design since isn't among them any more. */ const on = (x: unknown) => (Array.isArray(x) ? x.filter(i => i > 0 && store.get("select 1 from board where id=? and design_id=?", i, c.design_id)).sort().join() : null), about = (c.boards ? (JSON.parse(c.boards) as { id: number }[]).map(x => x.id) : null), note = raw.note === true;
      if (came) { const now = () => store.get<Comment>("select * from comment where id=?", c.id)!; if (note !== came.note && came.note === (c.state === "note")) said(() => store.editDraft(now(), { note })); if (!raw.lost && about && on(raw.on) && on(raw.on) !== on(came.on) && on(about) === on(came.on)) said(() => store.editDraft(now(), { boards: names(raw.boards) })); before.became(once, c.id, before.is(once)!.words, saidAs(raw.as)); }
      if (there(goesTo)) goes(d, c.id, goesTo); continue;
    }
    if (raw.away) { lose({ about: word(raw.design) ?? word(b.ref) ?? "", why: "away", text: words.slice(0, MOST_WORDS) }); continue; }
    const c = said(() => comment(raw)), on = c?.boards ? null : at(raw.board), home = on ?? at(raw.design) ?? at(b.ref), away = home && store.archived(home.project.id, home.design.id), board = on?.board && !store.archived(on.project.id, on.design.id, on.board.id) ? on.board : null;
    const about = c && { text: c.text, to: null, state: c.note ? "note" as const : "waiting" as const }; let made: { id: number } | null = null;
    if (c && about && home && !away) {
      const { design } = home; if (c.boards) made = said(() => store.commentAll(design, c.boards!, about));
      if (board) made = said(() => store.comment(design, board, { ...about, el: c.el, rect: c.el ? undefined : c.rect, trail: c.trail, built: c.built })) ?? said(() => store.comment(design, board, { ...about, rect: c.rect ?? { x: 0, y: 0, w: board.w, h: board.h } }));
      made ??= said(() => store.commentAll(design, store.boards(design.id).map(b => b.slug), about));
    }
    if (!made) { lose({ about: home?.design.name ?? word(b.ref) ?? "", why: away ? "archived" : home ? "empty" : "gone", text: words.slice(0, MOST_WORDS) }); continue; }
    if (raw.changed) late("late"); if (once) before.became(once, made.id, words, saidAs(raw.as)); if (there(goesTo)) goes(home!.design, made.id, goesTo);
  }
  // One that was there already may have gone to another design with its board.
  for (const p of list(b.send) ?? []) if (Array.isArray(p) && there(p[1])) { const d = store.get<Design>("select d.* from comment c join design d on d.id=c.design_id where c.id=? and c.state='waiting'", number(p[0]) ?? 0); if (d) goes(d, p[0], p[1]); }
  // What can't be sent stays there, and shows as not sent.
  for (const { design, to } of out.values()) said(() => store.sendReview(design, to));
}
