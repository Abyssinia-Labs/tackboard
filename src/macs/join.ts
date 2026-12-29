/**
 * Puts together what two Macs drew on the same board while they were apart. Both know the board as it was before (`was`), and both
 * have to come to the same result without asking each other. So nothing here depends on which Mac runs it: what is passed as `a`
 * and `b` may be swapped, and the result is the same, letter by letter.
 *
 * It goes element by element. What only one of them changed is taken. Where both changed the same element, the later one is on the
 * board and the other is kept beside it, for the person to choose. When anything is unclear the whole board is that choice, so
 * nothing is ever lost quietly.
 */
import { type Doc, type Edit, index, withIds } from "../html";

/** One side: the board, when it was drawn, and what it is known by. The later one is on the board where both want the same place. */
export type Side = { html: string; clock: number; id: string };
/** What wasn't taken. `el` is null when it is about the whole board. `html` is the board as it would be with it. */
export type Beside = { el: string | null; html: string; edits: Edit[] | null; /** Whose it is. */ of: string };
export type Joined = { html: string; beside: Beside[] };

type Token = { id: string | null; text: string };
class Unclear extends Error {}

/** The first is on the board where both can't be. */
export const later = (a: { clock: number; id: string }, b: { clock: number; id: string }) => a.clock > b.clock || (a.clock === b.clock && a.id > b.id);

/** What is in an element, in order: those inside that have an ID, and the text and other tags between them. For -1 it is the whole board. */
function tokens(d: Doc, i: number): Token[] {
  const out: Token[] = [], to = i < 0 ? d.html.length : d.nodes[i]!.closeStart; let at = i < 0 ? 0 : d.nodes[i]!.openEnd;
  const text = (end: number) => { if (end > at) out.push({ id: null, text: d.html.slice(at, end) }); };
  for (let k = i + 1; k < d.nodes.length && d.nodes[k]!.start < to; k++) { const n = d.nodes[k]!; if (n.id === null || n.start < at) continue; text(n.start); out.push({ id: n.id, text: "" }); at = n.end; }
  text(to); return out;
}
const same = (a: Token, b: Token) => a.id === b.id && a.text === b.text;

/** For each of `a` its partner in `b`, or -1: the longest run of the same in the same order. */
function pairs(a: Token[], b: Token[]): number[] {
  let head = 0; while (head < a.length && head < b.length && same(a[head]!, b[head]!)) head++;
  let tail = 0; while (tail < a.length - head && tail < b.length - head && same(a[a.length - 1 - tail]!, b[b.length - 1 - tail]!)) tail++;
  const n = a.length - head - tail, m = b.length - head - tail, out = a.map((_, i) => (i < head ? i : i >= a.length - tail ? i - a.length + b.length : -1));
  if (!n || !m) return out; if (n * m > 4_000_000) throw new Unclear();
  const best = new Uint32Array((n + 1) * (m + 1)), at = (i: number, j: number) => i * (m + 1) + j;
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) best[at(i, j)] = same(a[head + i]!, b[head + j]!) ? best[at(i + 1, j + 1)]! + 1 : Math.max(best[at(i + 1, j)]!, best[at(i, j + 1)]!);
  for (let i = 0, j = 0; i < n && j < m; ) if (same(a[head + i]!, b[head + j]!)) out[head + i++] = head + j++; else if (best[at(i + 1, j)]! >= best[at(i, j + 1)]!) i++; else j++;
  return out;
}

/** The stretches where one of them differs from what was, with what all three have there. */
function stretches(was: Token[], a: Token[], b: Token[]): { was: Token[]; a: Token[]; b: Token[] }[] {
  const pa = pairs(was, a), pb = pairs(was, b), out: { was: Token[]; a: Token[]; b: Token[] }[] = []; let w = 0, i = 0, j = 0;
  for (let k = 0; k <= was.length; k++) {
    const x = k < was.length ? pa[k]! : a.length, y = k < was.length ? pb[k]! : b.length; if (x < 0 || y < 0) continue;
    if (k > w || x > i || y > j) out.push({ was: was.slice(w, k), a: a.slice(i, x), b: b.slice(j, y) });
    if (k < was.length) out.push({ was: [was[k]!], a: [a[x]!], b: [b[y]!] }); w = k + 1; i = x + 1; j = y + 1;
  }
  return out;
}

export function join(was: string, one: Side, two: Side): Joined {
  // Always in the same order, whoever asks.
  const [top, low] = later(one, two) ? [one, two] : [two, one]; if (top.html === low.html || low.html === was) return { html: top.html, beside: [] }; if (top.html === was) return { html: low.html, beside: [] };
  try { return byElement(index(was, 1), index(top.html, 1), index(low.html, 1), low); }
  catch { return whole(top, low); }
}
/** One of the two is on the board, and the other beside it. Also for boards that never had anything in common. */
export function whole(one: Side, two: Side): Joined { const [top, low] = later(one, two) ? [one, two] : [two, one]; return { html: top.html, beside: top.html === low.html ? [] : [{ el: null, html: low.html, edits: null, of: low.id }] }; }

function byElement(was: Doc, top: Doc, low: Doc, lost: Side): Joined {
  const outer = (d: Doc, id: string) => { const n = d.nodes[d.byId.get(id)!]!; return d.html.slice(n.start, n.end); }, has = (d: Doc, id: string) => d.byId.has(id);
  const clashes = new Map<string, Edit>();
  /** An element that all three have, or that one of them brought. */
  const element = (id: string): string => {
    const t = has(top, id), l = has(low, id), w = has(was, id);
    if (t && l && outer(top, id) === outer(low, id)) return outer(top, id);
    if (!w) { if (t && l) throw new Unclear(); return outer(t ? top : low, id); } // The same ID for two different things: they were a copy of each other once.
    if (!t || !l) throw new Unclear();
    if (outer(top, id) === outer(was, id)) return outer(low, id); if (outer(low, id) === outer(was, id)) return outer(top, id);
    const open = (d: Doc) => { const n = d.nodes[d.byId.get(id)!]!; return d.html.slice(n.start, n.openEnd); }, shut = (d: Doc) => { const n = d.nodes[d.byId.get(id)!]!; return d.html.slice(n.closeStart, n.end); };
    const pick = (f: (d: Doc) => string) => (f(top) === f(low) || f(low) === f(was) ? f(top) : f(top) === f(was) ? f(low) : null), o = pick(open), s = pick(shut), inner = o === null || s === null ? null : inside(id);
    if (o !== null && s !== null && inner !== null) return o + inner + s;
    // Both changed this one. All of the later one is on the board, also what it has inside.
    for (const k of clashes.keys()) if (within(top, k, id) || within(low, k, id)) clashes.delete(k); clashes.set(id, { el: id, html: outer(low, id) }); return outer(top, id);
  };
  const within = (d: Doc, id: string, of: string) => { const i = d.byId.get(id), o = d.byId.get(of); return i !== undefined && o !== undefined && d.nodes[i]!.start >= d.nodes[o]!.start && d.nodes[i]!.end <= d.nodes[o]!.end; };
  /** What is in it. Null: both changed the same place there. */
  const inside = (id: string | null): string | null => {
    const of = (d: Doc) => tokens(d, id === null ? -1 : d.byId.get(id)!), W = of(was), T = of(top), L = of(low); let out = "";
    const put = (ts: Token[], from?: Doc) => { for (const t of ts) out += t.id === null ? t.text : from && !has(from === top ? low : top, t.id) ? outer(from, t.id) : element(t.id); };
    const eq = (a: Token[], b: Token[]) => a.length === b.length && a.every((x, i) => same(x, b[i]!));
    for (const s of stretches(W, T, L)) {
      if (eq(s.a, s.b)) { put(s.a); continue; }
      const other = eq(s.a, s.was) ? { put: s.b, from: low, still: top } : eq(s.b, s.was) ? { put: s.a, from: top, still: low } : null;
      if (other) {
        // One of them took something out. If the other one changed just that, it stays, and taking it out is the other version.
        const back: Token[] = []; for (const w of s.was) if (w.id !== null && !has(other.from, w.id) && outer(other.still, w.id) !== outer(was, w.id)) { back.push(w); clashes.set(w.id, { el: w.id, remove: true }); }
        put(other.put, other.from); for (const w of back) out += outer(other.still, w.id!); continue;
      }
      // Both added something in the same place: it is all there, what was added first before the other.
      if (!s.was.length && s.a.every(t => t.id !== null || !t.text.trim()) && s.b.every(t => t.id !== null || !t.text.trim()) && !s.a.some(t => t.id !== null && s.b.some(x => x.id === t.id))) { put(s.b, low); put(s.a, top); continue; }
      return null;
    }
    return out;
  };
  const html = inside(null); if (html === null) throw new Unclear(); check(was, top, low, html, clashes);
  const doc = index(html, 1), beside = [...clashes].map(([el, e]): Beside => { const n = doc.nodes[doc.byId.get(el)!]!, with_ = html.slice(0, n.start) + (e.html ?? "") + html.slice(n.end); clean(with_); return { el, html: with_, edits: [e], of: lost.id }; });
  return { html, beside };
}
/** It has to be a board like any other: every element once, and nothing that a browser would move. */
function clean(html: string): Doc { const d = withIds(html, 1); if (d.html !== html) throw new Unclear(); return d; }
/** What either of them did has to be there, or in what the person can choose. An element that one moved and the other changed is the way this could go wrong. */
function check(was: Doc, top: Doc, low: Doc, html: string, clashes: Map<string, Edit>) {
  const out = clean(html), own = (d: Doc, i: number) => { const n = d.nodes[i]!; return d.html.slice(n.start, n.openEnd) + tokens(d, i).map(t => (t.id === null ? t.text : "")).join("").replace(/\s+/g, ""); };
  const covered = (d: Doc, i: number) => { for (let k = i; k >= 0; k = d.nodes[k]!.parent) { const id = d.nodes[k]!.id; if (id !== null && clashes.has(id)) return true; } return false; };
  for (const d of [top, low]) {
    const other = d === top ? low : top;
    for (const [id, i] of d.byId) {
      const w = was.byId.get(id), o = out.byId.get(id); if (w !== undefined && own(was, w) === own(d, i)) continue; if (covered(d, i)) continue;
      if (o === undefined) throw new Unclear(); const x = other.byId.get(id), mine = own(d, i), now = own(out, o); if (now === mine) continue;
      // It isn't as this one left it, so the other one has to have changed the rest of it.
      if (x === undefined || w === undefined || own(other, x) === own(was, w)) throw new Unclear();
    }
    for (const id of was.byId.keys()) if (!d.byId.has(id) && out.byId.has(id) && !covered(out, out.byId.get(id)!)) throw new Unclear();
  }
}
