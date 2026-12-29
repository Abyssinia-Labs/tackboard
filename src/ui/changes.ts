/**
 * What is different between two states of a board, in words a person would use. An agent may have written the whole board
 * again without the elements' IDs, so what has no ID in common is paired by what it is and says. Comparing is pure; only
 * reading a board needs a browser.
 */
import { boxOf, elementName } from "./lib";

/** One element that shows. `up` is the nearest one around it, "" for the board itself. */
export type Fact = { up: string; tag: string; /** Its own words. */ text: string; /** Everything it says, with what is inside it. */ all: string; name: () => string; /** How it looks by itself, one entry for each thing that can be different. */ look: Record<string, string> };
export type Facts = Map<string, Fact>;
/** `now` and `was` are the elements to point at in each of the two. */
export type Change = { what: string; then: string; now: string[]; was: string[]; /** It isn't on the board any more. */ gone?: true };

const WHOLE = "", flat = (s: string) => s.replace(/\s+/g, " ").trim();
/** These are passed on to what is inside, where they aren't a change of its own. */
const PASSED = ["color", "font-family", "font-size", "font-weight", "font-style", "letter-spacing", "line-height", "text-align", "text-transform"];
const LOOK = [...PASSED, "background-color", "background-image", "opacity", "box-shadow", "border-top-left-radius", "border-top-right-radius", "border-bottom-left-radius", "border-bottom-right-radius", "padding-top", "padding-right", "padding-bottom", "padding-left", "display", "flex-direction", "justify-content", "align-items", "row-gap", "column-gap", "object-fit", "filter", "text-decoration-line"];
/** Said on the element itself. Anywhere else a size only follows from what is around it or in it. */
const SET = ["width", "height", "margin-top", "margin-right", "margin-bottom", "margin-left", "left", "top", "right", "bottom", "grid-template-columns", "transform"];

/** Reads every element that shows, in the order of the board. */
export function factsOf(doc: Document): Facts {
  const out: Facts = new Map(), win = doc.defaultView!;
  const read = (e: HTMLElement, up: string): Fact => {
    const s = win.getComputedStyle(e), look: Record<string, string> = {}; for (const p of LOOK) look[p] = s.getPropertyValue(p);
    for (const p of ["top", "right", "bottom", "left"]) look[`border-${p}`] = parseFloat(s.getPropertyValue(`border-${p}-width`)) ? ["width", "style", "color"].map(x => s.getPropertyValue(`border-${p}-${x}`)).join(" ") : "";
    for (const p of SET) look[`set ${p}`] = e.style?.getPropertyValue(p) ?? "";
    const tag = e.tagName.toLowerCase(), field = tag === "input" || tag === "textarea";
    if (tag === "svg") look.drawn = e.innerHTML.replace(/ data-id="[^"]*"/g, ""); else if (tag === "img" || field) look.is = ["src", "type", "checked", "disabled"].map(a => e.getAttribute(a) ?? "").join(" ");
    const own = tag === "svg" ? "" : field ? e.getAttribute("value") || e.getAttribute("placeholder") || e.textContent || "" : up === WHOLE && e === doc.body ? "" : [...e.childNodes].map(n => (n.nodeType === 3 ? n.nodeValue : n.nodeType === 1 && !(n as Element).hasAttribute("data-id") && !/^(style|script|template)$/i.test((n as Element).tagName) ? n.textContent : " ")).join("");
    return { up, tag, text: flat(own), all: tag === "svg" ? look.drawn! : flat(e.textContent ?? ""), name: () => (e === doc.body ? "The whole board" : elementName(e)), look };
  };
  out.set(WHOLE, read(doc.body, WHOLE));
  for (const e of doc.querySelectorAll<HTMLElement>("[data-id]")) {
    const r = boxOf(e); if (!r.w || !r.h || win.getComputedStyle(e).visibility !== "visible") continue;
    let up = e.parentElement?.closest("[data-id]") ?? null; while (up && !out.has(up.getAttribute("data-id")!)) up = up.parentElement?.closest("[data-id]") ?? null;
    out.set(e.getAttribute("data-id")!, read(e, up?.getAttribute("data-id") ?? WHOLE));
  }
  return out;
}

const kidsOf = (f: Facts) => { const out = new Map<string, string[]>(); for (const [id, x] of f) if (id !== WHOLE) out.set(x.up, [...(out.get(x.up) ?? []), id]); return out; };
/** The longest run of things two lists have in common, in order, as pairs of places. */
function common(a: string[], b: string[]): [number, number][] {
  if (a.length * b.length > 250_000) return a.flatMap((x, i) => (x === b[i] ? [[i, i] as [number, number]] : []));
  const n = a.length, m = b.length, t = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i]![j] = a[i] === b[j] ? t[i + 1]![j + 1]! + 1 : Math.max(t[i + 1]![j]!, t[i]![j + 1]!);
  const out: [number, number][] = []; let i = 0, j = 0;
  while (i < n && j < m) if (a[i] === b[j]) out.push([i++, j++]); else if (t[i + 1]![j]! >= t[i]![j + 1]!) i++; else j++;
  return out;
}
/** Which element of the one is which of the other: the same ID, or else the same place among the same things. */
export function pairs(was: Facts, now: Facts): Map<string, string> {
  const to = new Map<string, string>([[WHOLE, WHOLE]]), taken = new Set<string>([WHOLE]), a = kidsOf(was), b = kidsOf(now), join = (x: string, y: string) => { to.set(x, y); taken.add(y); };
  for (const [id, x] of was) if (id !== WHOLE && now.get(id)?.tag === x.tag) join(id, id);
  const walk = (x: string, y: string) => {
    const left = (a.get(x) ?? []).filter(i => !to.has(i)), right = (b.get(y) ?? []).filter(i => !taken.has(i));
    if (left.length && right.length) {
      const says = (f: Facts) => (i: string) => `${f.get(i)!.tag} ${f.get(i)!.all}`, same = common(left.map(says(was)), right.map(says(now)));
      // Between two that are the same, the others go by what they are.
      let i = 0, j = 0;
      for (const [p, q] of [...same, [left.length, right.length] as [number, number]]) {
        const l = left.slice(i, p), r = right.slice(j, q); for (const [m, n] of common(l.map(k => was.get(k)!.tag), r.map(k => now.get(k)!.tag))) join(l[m]!, r[n]!);
        if (p < left.length) join(left[p]!, right[q]!); i = p + 1; j = q + 1;
      }
    }
    for (const k of a.get(x) ?? []) { const t = to.get(k); if (t !== undefined) walk(k, t); }
  };
  walk(WHOLE, WHOLE); return to;
}

const short = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n).replace(/\s+\S*$/, "")}…` : s), quote = (s: string) => `“${short(s)}”`;
/** In the order of the board, what is gone last. Null when hardly anything is left of what was there. */
export function changesOf(was: Facts, now: Facts): Change[] | null {
  const to = pairs(was, now), from = new Map([...to].map(([a, b]) => [b, a])), out: Change[] = [], loose: { id: string; from: string; sign: string; name: string }[] = [], restyled = new Set<string>();
  if (was.size > 4 && to.size - 1 < Math.min(was.size, now.size) / 4) return null;
  const a = kidsOf(was), b = kidsOf(now), looks = new Map<string, Change>();
  const within = (f: Facts, id: string, test: (up: string) => boolean) => { for (let u = id; u !== WHOLE; ) { u = f.get(u)!.up; if (test(u)) return true; if (u === WHOLE) break; } return false; };
  for (const [id, y] of now) {
    const o = from.get(id);
    if (o === undefined) { if (from.has(y.up)) out.push({ what: y.name(), then: "New", now: [id], was: [] }); continue; }
    const x = was.get(o)!, at = { now: [id], was: [o] };
    const up = id === WHOLE ? null : now.get(y.up)!, before = id === WHOLE ? null : was.get(x.up)!;
    const other = Object.keys({ ...x.look, ...y.look }).filter(k => (x.look[k] ?? "") !== (y.look[k] ?? "") && !(PASSED.includes(k) && up && before && before.look[k] === x.look[k] && up.look[k] === y.look[k]));
    // What is around it looks different already, so that is said once.
    const looks = other.length > 0 && !within(now, id, u => restyled.has(u)); if (looks) restyled.add(id);
    if (x.text !== y.text) { out.push({ what: y.text ? quote(y.text) : y.name(), then: `${x.text ? `Was ${quote(x.text)}` : "New words"}${looks ? ", and looks different" : ""}`, ...at }); continue; }
    if (id !== WHOLE && from.get(y.up) !== x.up) { out.push({ what: y.name(), then: "In another place", ...at }); continue; }
    if (looks) { const c = { what: y.name(), then: "Looks different", ...at }; out.push(c); loose.push({ id, from: o, name: c.what, sign: `${y.tag} ${other.map(k => `${k}:${x.look[k]}>${y.look[k]}`).join(";")}` }); }
    const order = (b.get(id) ?? []).map(k => from.get(k)).filter(k => k !== undefined && was.get(k)!.up === o), old = (a.get(o) ?? []).filter(k => to.has(k) && now.get(to.get(k)!)!.up === id);
    if (!looks && order.some((k, i) => k !== old[i])) out.push({ what: y.name(), then: "In another order", ...at });
  }
  // Five cards that all became rounder are one change.
  for (const l of loose) { const c = out.find(c => c.then === "Looks different" && c.now[0] === l.id)!, first = looks.get(l.sign); if (!first) looks.set(l.sign, c); else { first.now.push(l.id); first.was.push(l.from); out.splice(out.indexOf(c), 1); } }
  for (const c of looks.values()) if (c.now.length > 1) c.what = `${c.what} and ${c.now.length - 1} more`;
  // Nothing is there to point at now, so that is what was around it.
  for (const [id, x] of was) if (!to.has(id) && to.has(x.up)) { const up = to.get(x.up)!; out.push({ what: x.text ? quote(x.text) : x.name(), then: "Removed", now: up === WHOLE ? [] : [up], was: [id], gone: true }); }
  return out;
}

type Seen = { hash: string; by: number[] };
export type Since = Seen & { board: number; rev: number; /** What needs the person says it already. */ told: boolean };
/**
 * What the open board looked like when the person last saw it. A board counts as seen after a second, so it is remembered
 * here for as long as the board stays open, and grows when an agent goes on.
 */
export function sinceOf(last: Since | null, b: { id: number; rev: number; hash: string; since: Seen | null } | null, told: boolean): Since | null {
  const kept = b && last?.board === b.id ? last : null; if (!b) return null;
  if (told) return kept || b.since ? { ...(kept ?? b.since!), board: b.id, rev: b.rev, told } : null;
  if (kept && (!kept.told || kept.rev === b.rev)) return { ...kept, rev: b.rev, by: [...new Set([...(b.since?.by ?? []), ...kept.by])] };
  return b.since && { ...b.since, board: b.id, rev: b.rev, told };
}
