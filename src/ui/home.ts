/** What the first page says, and how large. Pure, so it is tested without a browser. */
import { phone, topOf } from "./layout";
import { type Overview, DRAWING, ago, agentName, count, newsOf } from "./lib";

type Raw = Overview[number]["designs"][number];
export type Named = Raw["names"][number];
export type OneDesign = Raw & { ref: string; project: string };
export const designsOf = (all: Overview): OneDesign[] => all.flatMap(p => p.designs.map(d => ({ ...d, ref: `${p.slug}/${d.slug}`, project: p.name })));
/** Nothing is left to do on it. Something that waits for you is never put aside, whoever called it finished. */
export const isDone = (d: Pick<Raw, "done" | "waiting" | "unsent">) => d.done !== null && !d.waiting && !d.unsent;

/** It has a row of its own: something is drawn there, or waits for you. */
export const isOpen = (d: Pick<Raw, "done" | "waiting" | "unsent" | "boards">) => !isDone(d) && (d.boards > 0 || d.waiting + d.unsent > 0);

/** What was where when the person came. It stays there while agents draw, so nothing moves away from under the pointer. */
export type Held = { order: number[]; shown: Map<number, string[]>; fresh: boolean };
/** What needs you first, then what changed last. `fresh` is false for what was known before the person was somewhere else: that can be shown, but only what comes next is held. */
export function hold(ds: OneDesign[], was: Held | null, fresh = true): Held {
  const yours = (d: OneDesign) => Number(d.waiting + d.unsent > 0), order = [...ds].sort((a, b) => yours(b) - yours(a) || b.at - a.at).map(d => d.id), all = (d: OneDesign) => picks(d).map(b => b.slug);
  if (!was?.fresh) return { order, shown: new Map(ds.map(d => [d.id, all(d)])), fresh };
  // What somebody picked is shown as it was picked. The rest keeps its place, and what is new goes behind it.
  const here = new Set(order), known = new Set(was.order), shown = new Map(ds.map(d => { const now = all(d), old = was.shown.get(d.id)?.filter(s => now.includes(s)) ?? []; return [d.id, d.look.length ? now : [...old, ...now.filter(s => !old.includes(s))]]; }));
  return { order: [...order.filter(id => !known.has(id)), ...was.order.filter(id => here.has(id))], shown, fresh: true };
}

/** The boards of a design in the order they are worth showing: what waits, then what somebody picked, or else what you haven't seen. */
export function picks(d: OneDesign): Named[] {
  const by = new Map(d.names.map(b => [b.slug, b])), slugs = [...d.todo.map(t => t.slug), ...(d.look.length ? d.look : [...d.names.filter(b => b.news), ...d.names].map(b => b.slug))];
  return [...new Set(slugs)].flatMap(s => by.get(s) ?? []);
}
/** What isn't among the pictures, in words. Null when all of it is. */
export function rest(d: OneDesign, shown: string[]): string | null {
  const hidden = d.names.filter(b => !shown.includes(b.slug)).length; return hidden ? `${hidden} more ${hidden === 1 ? "board" : "boards"}` : null;
}

/** Who is drawing right now, or null. */
export function drawing(d: OneDesign, now = Date.now()): string | null {
  const at = d.latest.filter(l => l.by && now - l.at < DRAWING), who = [...new Set(at.map(l => agentName(l.by!)))]; if (!who.length) return null;
  return who.length === 1 ? `${who[0]} is drawing${at.every(l => l.mac && l.mac === at[0]!.mac) ? ` on ${at[0]!.mac}` : ""}` : who.length === 2 ? `${who[0]} and ${who[1]} are drawing` : `${who.length} agents are drawing`;
}
/** Who drew on it last, when, and on which Mac unless it is this one. */
export function changed(d: OneDesign, now = Date.now()): string { const l = d.latest[0]; return drawing(d, now) ?? (!l ? "Nothing drawn yet" : `${l.by ? `${agentName(l.by)} · ` : ""}${l.mac ? `${ago(l.at).replace("just now", "now").replace(/^Y/, "y")}, on ${l.mac}` : ago(l.at)}`); }
/** What you haven't seen of it. */
export const news = (d: OneDesign) => newsOf(d.unopened, d.unseen - d.unopened, d.boards);
export const WHY = { pick: "Two versions", asked: "Question", done: "Changed", same: "No change", built: "Built" } as const;
/** What needs you on a design: the thing itself when it is one, or several of a kind. */
export function needing(d: Pick<OneDesign, "todo">): string | null {
  const n = d.todo.length, kind = d.todo[0]?.kind; if (!kind) return null; if (n === 1) return WHY[kind];
  const same = d.todo.every(t => t.kind === kind); return same && kind === "built" ? `${n} built` : same && kind === "done" ? `${n} changed` : same && kind === "asked" ? count(n, "question") : `${n} need you`;
}
/** What the agent said, or for two versions what happened. */
export const words = (t: { kind: keyof typeof WHY; said: string | null }) => (t.kind === "pick" ? "Two agents changed the same part. Choose one." : t.said);

/** A page of rows, one for each feature: the words beside the pictures, or above them. */
export type Rows = { /** Side by side in a very wide window. */ two: boolean; /** The words stand above the pictures. */ above: boolean; /** Pictures beside each other. */ n: number; /** Lines of pictures at most. */ lines: number };
/** The shape of a picture. */
export const SHAPE = 1.6;
/** What styles.css has: the words and what is between them and the pictures, between two pictures, and between two features beside each other. */
const WORDS = 256, SPACE = 44, BETWEEN = 24, APART = 96;
const TWO = 2000, LEAST = 180, HEADING = 96, LINE = 28, AROUND = 84, MOST = 8;
/** The room for the pictures of one feature. */
export const wideOf = (rows: Pick<Rows, "two" | "above">, room: number) => (rows.two ? (room - APART) / 2 : room) - (rows.above ? 0 : WORDS + SPACE);
/**
 * As few and as large pictures as show everything on one screen, so one feature fills it and a handful is still all there. More than
 * that get one line each, and the page scrolls.
 */
export function rowsOf(shown: number[], room: number, tall: number, /** The most that somebody picked to be looked at first: where two stand beside each other there is room to show them all. */ picked = 0): Rows {
  const two = room >= TWO && shown.length > 1, above = two || room < 820, wide = wideOf({ two, above }, room), most = Math.max(1, Math.min(6, Math.floor((wide + BETWEEN) / (LEAST + BETWEEN)))), many = Math.max(1, ...shown.map(s => Math.min(s, MOST))), /** Beside another, a second line would leave a hole there. */ deep = (s: number, n: number) => (two ? 1 : Math.max(1, Math.ceil(Math.min(s, MOST) / n)));
  for (let n = Math.min(two ? 3 : 2, most); n <= Math.min(most, Math.max(2, many)); n++) {
    const pic = (wide - BETWEEN * (n - 1)) / n / SHAPE + LINE, high = (s: number) => { const l = deep(s, n); return l * pic + (l - 1) * 10 + AROUND + (above ? HEADING : 0); };
    let all = 0; for (let i = 0; i < shown.length; i += two ? 2 : 1) all += Math.max(high(shown[i]!), two && i + 1 < shown.length ? high(shown[i + 1]!) : 0);
    if (all <= tall) return { two, above, n, lines: two ? 1 : Math.ceil(MOST / n) };
  }
  return { two, above, n: Math.max(1, Math.min(most, wide < 480 ? 2 : Math.max(3, Math.min(5, Math.floor((wide + BETWEEN) / 284))))), lines: 1 };
}

type Size = { w: number; h: number };
/** How wide a picture this high is. A phone is as wide as it is, but never narrower than its name needs. */
export const acrossOf = (b: Size, high: number) => (phone(b) ? Math.max(112, Math.ceil(high * Math.max(topOf(b).w / topOf(b).h, .46))) : Math.floor(high * SHAPE));
/** How high all pictures are. Where everything fits on the screen they grow until the fullest row is full, or the screen is. */
export function highOf(all: Size[][], rows: Rows, room: number, tall: number): number {
  const wide = wideOf(rows, room); let high = Math.floor((wide - BETWEEN * (rows.n - 1)) / rows.n / SHAPE); if (rows.lines > 1) return high;
  const most = tall / Math.ceil(all.length / (rows.two ? 2 : 1)) - LINE - AROUND - (rows.above ? HEADING : 0), fits = (h: number) => all.every(bs => bs.slice(0, rows.n).reduce((a, b) => a + acrossOf(b, h) + BETWEEN, -BETWEEN) <= wide);
  while (high + 1 <= most && fits(high + 1)) high++;
  return high;
}
/** As many as fit, one after the other, on the lines there are. */
export function flow<T extends Size>(all: T[], rows: Rows, room: number, high: number): T[] {
  const wide = wideOf(rows, room), out: T[] = []; let left = wide, line = 1;
  for (const b of all.slice(0, MOST)) { const w = acrossOf(b, high); if (out.length && w > left) { if (++line > rows.lines) break; left = wide; } left -= w + BETWEEN; out.push(b); }
  return out;
}

/** The page of one group: large pictures of what to look at first, and small ones of the rest. As large as leaves both on one screen. */
export function groupOf(first: number, others: number, room: number, tall: number): { large: number; small: number } {
  const /** With enough room none of them is left alone on a second line. */ one = (room + 32) / first - 32 >= 420, small = Math.max(2, Math.floor((room + 32) / 232), Math.min(others, Math.floor((room + 32) / 176))), below = others ? 88 + Math.min(2, Math.ceil(others / small)) * ((room - 32 * (small - 1)) / small / SHAPE + 30) : 0, most = Math.max(1, Math.floor((room + 32) / 280));
  if (one && first > 3) return { large: first, small: Math.min(small, Math.max(first + 2, others)) };
  for (let n = 1; n < most; n++) { const w = (room - 32 * (n - 1)) / n, lines = Math.ceil(first / n); if (36 + lines * (w / SHAPE + 28 + 30) + (lines - 1) * 32 + below <= tall) return { large: n, small }; }
  return { large: Math.min(most, first % 4 === 1 || first === 6 ? 3 : 4), small };
}
