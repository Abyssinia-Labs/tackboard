/**
 * What a phone left, as this Mac takes it in. The phone may have written it about something that only another Mac has so far: a board
 * that was drawn there, or a comment that was written there. That waits here until it has arrived, and the person sees that it does.
 * Everything in here runs inside a change.
 */
import type { Store } from "../store";
import { MAIL_AGE } from "../wire/session";
import { type Left, take } from "./allowed";
import type { Book } from "./book";
import type { Numbers } from "./numbers";

/** As the phone said it, with its own numbers. `own`: it was connected with this Mac's code. */
export type Kept = { say: Record<string, unknown>; ref: string; to: unknown; own: boolean; /** When, by its clock. */ at: number };
/** A comment that isn't here yet, and who gets it. */
export type Later = { to: [comment: number, session: number]; own: boolean; at: number };

export function takeLeft(store: Store, numbers: Numbers, book: Book, left: Partial<Left>, p: { name: string; own: boolean }): void {
  const say = Array.isArray(left.say) ? left.say : [], send = Array.isArray(left.send) ? left.send : [], ref = typeof left.ref === "string" ? left.ref.slice(0, 300) : "";
  const waits = say.filter(s => numbers.awaits(s, p.own)), later = send.filter(x => Array.isArray(x) && numbers.unheard("comment", x[0], p.own)); take(store, numbers.left({ ...left, say: say.filter(s => !waits.includes(s)), send }, p.own), book, u => { if (!u.once || !numbers.isPlaced(u.once, u.text)) book.lose(u, p.name); });
  for (const s of waits) { const text = String(s.text ?? "").trim().slice(0, 20_000), old = book.unplaced.find(u => u.keep && u.keep.say.once !== undefined && u.keep.say.once === s.once); if (!text) continue; /* The same again, maybe with other words. */ if (old && old.keep!.at > (Number(left.at) || 0)) continue; if (old) book.seenUnplaced(old.id); book.lose({ about: String(s.board ?? s.design ?? ref).split("/").slice(0, 2).join("/").slice(0, 300), why: "away", text }, p.name, { say: s, ref, to: left.to ?? null, own: p.own, at: Number(left.at) || 0 }); }
  if (later.length) book.later = [...book.later, ...later.map((to): Later => ({ to, own: p.own, at: Date.now() }))].slice(-500);
}
/** Something came from another Mac: what waited for it is put in its place now. True if there was any. */
export function takeWaiting(store: Store, numbers: Numbers, book: Book): boolean {
  const ready = book.unplaced.filter(u => u.keep && !numbers.awaits(u.keep.say, u.keep.own)), all = book.later, still = all.filter(l => l.at > Date.now() - MAIL_AGE && numbers.unheard("comment", l.to[0], l.own)), sends = all.filter(l => l.at > Date.now() - MAIL_AGE && !still.includes(l));
  for (const u of ready) { book.seenUnplaced(u.id); const { say, ref, to, own, at } = u.keep!; take(store, numbers.left({ at, ref, to: to as number | null, say: [say], send: [] }, own), book, x => book.lose(x, u.from)); }
  for (const l of sends) take(store, numbers.left({ ref: "", to: null, say: [], send: [l.to] }, l.own), book, () => {}); if (still.length !== all.length) book.later = still; const found = book.found((once, words) => numbers.isPlaced(once, words)); return found || ready.length > 0;
}
