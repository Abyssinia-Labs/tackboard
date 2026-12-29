/**
 * Comments you began and haven't sent. Each board has at most one open, which is there again when you come back to it, also
 * after a reload. One you closed is put away with the thing it is about, and comes back when you comment on that again.
 */
import type { Draft } from "./board";
import { keep, recall } from "./keep";
import { redraw } from "./unsent";

type Begun = Draft & { /** Closed, but kept. */ shut?: boolean };
/** Of those that are put away on one board, how many are kept. */
const MOST = 20;
const all = new Map<string, Begun[]>(), keyOf = (ref: string, board: number) => `draft ${ref} ${board}`, says = (d: Draft) => d.text.trim() !== "";
const read = (key: string): Begun[] => { try { const x = JSON.parse(recall(key) ?? "[]"); return [x].flat().filter(d => typeof d?.text === "string"); } catch { return []; } };
function of(ref: string, board: number): Begun[] {
  const key = keyOf(ref, board), hit = all.get(key); if (hit) return hit; const list = read(key); all.set(key, list);
  // There used to be one for the whole design.
  const old = `draft ${ref}`, was = read(old).find(d => d.board === board); if (was) { list.push(was); keep(key, JSON.stringify(list)); keep(old, null); }
  return list;
}
function put(ref: string, board: number, list: Begun[]) {
  const away = list.filter(d => d.shut).slice(-MOST), now = [...away, ...list.filter(d => !d.shut).slice(-1)], worth = now.filter(says);
  all.set(keyOf(ref, board), now); keep(keyOf(ref, board), worth.length ? JSON.stringify(worth) : null); redraw();
}
/** Two comments about the same element, or about nearly the same area. */
export function sameThing(a: Draft, b: Draft): boolean {
  if (a.board !== b.board || !a.built !== !b.built || a.el !== b.el || a.inside !== b.inside) return false; const p = a.rect, q = b.rect; if (!p || !q) return !p && !q;
  const both = Math.max(0, Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x)) * Math.max(0, Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y)); return both >= (p.w * p.h + q.w * q.h - both) / 2;
}

/** The one that is open on this board. */
export const opened = (ref: string, board: number): Draft | null => of(ref, board).find(d => !d.shut) ?? null;
export const write = (ref: string, d: Draft) => put(ref, d.board, [...of(ref, d.board).filter(o => o.shut), d]);
/** Opens one. With nothing written in it yet, it goes on with what was put away about the same thing. */
export function begin(ref: string, d: Draft) {
  const list = of(ref, d.board).filter(o => o.shut), was = says(d) ? undefined : list.findLast(o => sameThing(o, d));
  put(ref, d.board, [...list.filter(o => o !== was), was ? { ...d, text: was.text } : d]);
}
/** It was sent, so nothing of it stays here. */
export const sent = (ref: string, board: number) => put(ref, board, of(ref, board).filter(d => d.shut));
/** Closes the open one. What was put away, or null when there was nothing in it. */
export function shut(ref: string, board: number): Draft | null {
  const d = opened(ref, board); if (!d) return null; const rest = of(ref, board).filter(o => o.shut), kept = says(d);
  put(ref, board, kept ? [...rest, { ...d, shut: true }] : rest); return kept ? d : null;
}
/** Opens that one again, and puts away what was begun meanwhile. */
export function reopen(ref: string, d: Draft) { shut(ref, d.board); const list = of(ref, d.board), i = list.findLastIndex(o => o.text === d.text && sameThing(o, d)); put(ref, d.board, [...list.filter((_, k) => k !== i), d]); }
/** You left the board. An empty box isn't worth coming back to. */
export function left(ref: string, board: number) { const d = opened(ref, board); if (d && !says(d)) sent(ref, board); }

/* ---- about the whole design ---- */

/** A comment on all boards that isn't sent. There is one for a design. `left`: the boards it isn't about, by address. */
export type Wide = { text: string; left: string[]; /** The comment it changes, by its number, instead of a new one. */ edit?: number; shut?: boolean };
const wides = new Map<string, Wide | null>(), wideKey = (ref: string) => `draft all ${ref}`;
function wideOf(ref: string): Wide | null {
  const hit = wides.get(ref); if (hit !== undefined) return hit; let w: Wide | null = null;
  try { const x = JSON.parse(recall(wideKey(ref)) ?? "null"); if (typeof x?.text === "string" && Array.isArray(x.left)) w = x; } catch {} wides.set(ref, w); return w;
}
/** One you added already and are changing. It stands apart, so what you began about all boards stays what it was. */
const changing = new Map<string, Wide>();
export function writeWide(ref: string, w: Wide | null) { if (w?.edit !== undefined) changing.set(ref, w); else { wides.set(ref, w); keep(wideKey(ref), w?.text.trim() ? JSON.stringify(w) : null); } redraw(); }
/** The one you are writing. */
export const openWide = (ref: string): Wide | null => { const c = changing.get(ref), w = c && !c.shut ? c : wideOf(ref); return w && !w.shut ? w : null; };
/** Begins one, or goes on with what was put away. `on`: one you added already, to change it. */
export function beginWide(ref: string, on?: { edit: number; text: string; left: string[] }) { const was = on ? changing.get(ref) : wideOf(ref); if (!on) changing.delete(ref); writeWide(ref, { ...(was && was.edit === on?.edit ? was : on ?? { text: "", left: [] }), shut: false }); }
/** It was added or saved, so nothing of it stays here. */
export function sentWide(ref: string) { const w = openWide(ref); if (w?.edit !== undefined) { changing.delete(ref); redraw(); } else writeWide(ref, null); }
/** Closes it. True when there was something in it, which is kept. */
export function shutWide(ref: string): boolean { const w = openWide(ref); if (!w) return false; const kept = w.text.trim() !== ""; if (kept) writeWide(ref, { ...w, shut: true }); else sentWide(ref); return kept; }

/** Forgets what is in memory, as a reload does. */
export const reloaded = () => { all.clear(); wides.clear(); changing.clear(); };
