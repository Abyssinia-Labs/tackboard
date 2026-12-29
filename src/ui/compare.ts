/** Compares the picture of a built page with its design, so that what the agent didn't mention is said as well. */
import type { Differs } from "../store";
import { type Area, type Pixels, differ, empty, moved } from "./differ";
import { type Board, type Box, areaName, boxOf, covers, elementName, find, picture, under } from "./lib";

/** A line of the list: what differs, why, and where in each of the two. */
export type Line = { what: string; why: string | null; design: Box | null; built: Box | null };
/** Null: the page is laid out so differently that naming single places would say nothing. */
export type Unsaid = Line[] | null;

const wait = (ms: number) => new Promise(ok => setTimeout(ok, ms));
async function pixels(url: string, w: number): Promise<Pixels> {
  let r = await fetch(url); // A picture that was taken before everything was there isn't kept, and is taken again.
  for (let i = 0; i < 3 && r.ok && r.headers.get("cache-control") === "no-store"; i++) { await wait(1500); r = await fetch(url); }
  if (!r.ok) throw new Error(`${url} isn't there.`); const i = await createImageBitmap(await r.blob()), h = Math.max(1, Math.round(w * i.height / i.width)), g = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true })!;
  g.imageSmoothingQuality = "high"; g.drawImage(i, 0, 0, w, h); i.close(); return g.getImageData(0, 0, w, h);
}

const meets = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const around = (a: Box, b: Box): Box => { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; };
/** What you see of it. A line of words is as wide as the page to the browser, but not to you, unless it has a colour or an edge of its own. */
function seen(e: Element): Box {
  const box = boxOf(e), s = getComputedStyle(e); if (s.backgroundColor !== "rgba(0, 0, 0, 0)" || s.backgroundImage !== "none" || parseFloat(s.borderTopWidth) > 0 || !(e as HTMLElement).innerText?.trim()) return box;
  const range = e.ownerDocument.createRange(); range.selectNodeContents(e); const r = range.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? { x: r.x, y: r.y, w: r.width, h: r.height } : box;
}
/** What of the design is in an area that differs. A box around half the page isn't what differs. */
function thingAt(doc: Document, r: Area, b: Board): Element | null {
  for (const [fx, fy] of [[.5, .5], [.2, .5], [.8, .5], [.5, .2], [.5, .8]] as const) { const e = under(doc, Math.min(b.w - 1, r.x + r.w * fx), Math.min(b.h - 1, r.y + r.h * fy), b, 8); if (!e || covers(e, b)) continue; const o = boxOf(e); if (o.w * o.h < b.w * b.h / 5 && meets(o, r)) return e; }
  return null;
}
/** What differs, in the design's own words. Several areas of one thing are one line. */
export function unsaid(doc: Document, a: Pixels, p: Pixels, b: Board): Unsaid {
  const areas = differ(a, p); if (!areas) return null; const things = new Map<Element, Area>(), rest: Area[] = [];
  /** The same, only somewhere else nearby. Where the design has nothing, it is what the page has there that may have come from beside it. */
  const same = (at: Box, r: Area) => (empty(a, r) ? moved(p, a, r) : moved(a, p, at));
  for (const r of areas) { const e = thingAt(doc, r, b); if (!e) rest.push(r); else { const had = things.get(e); things.set(e, had ? around(had, r) : r); } }
  const line = (name: string, at: Box, r: Area, see: Box = r): Line => { const what = name === "This area" || name === "Box" ? null : `“${name}”`; return { what: empty(a, r) ? `Something${what ? ` at ${what}` : " here"} isn’t in the design` : empty(p, at) ? `${what ?? "Something"} isn’t here` : `${what ?? "This part"} looks different`, why: null, design: around(see, r), built: around(see, r) }; };
  return [...[...things].filter(([e, r]) => !same(boxOf(e), r)).map(([e, r]) => line(elementName(e), boxOf(e), r, seen(e))), ...rest.filter(r => !same(r, r)).map(r => line(areaName(doc, r), r, r))].sort((m, n) => m.design!.y - n.design!.y || m.design!.x - n.design!.x);
}
const kept = new Map<string, Promise<Unsaid>>();
/** The same two pictures are compared once, however often the board is opened. */
export function compare(doc: Document, b: Board, image: string): Promise<Unsaid> {
  const key = `${b.hash} ${b.w}x${b.h} ${image}`; let is = kept.get(key);
  if (!is) { is = Promise.all([pixels(picture(b, b.w > 640 ? 2560 : 1280), b.w), pixels(image, b.w), doc.fonts.ready]).then(([a, p]) => unsaid(doc, a, p, b)); kept.set(key, is); is.catch(() => kept.delete(key)); }
  return is;
}

/** What the agent said, with its places. Without one of its own, a thing is where the design has it. */
export const said = (doc: Document | null, list: Differs[]): Line[] => list.map(d => { const e = d.el ? find(doc, d.el) : null, r = e && boxOf(e), at = r && r.w > 0 && r.h > 0 ? r : null; return { what: d.what, why: d.why ?? null, design: at ?? d.area ?? null, built: d.area ?? at }; });
/** What is left once the agent's own list is taken off. If it named something without a place, what was found could be just that, so nothing is held against it. */
export function besides(own: Line[], found: Line[]): Line[] {
  if (own.some(l => !l.design && !l.built)) return []; const near = 12, wide = (r: Box): Box => ({ x: r.x - near, y: r.y - near, w: r.w + 2 * near, h: r.h + 2 * near });
  return found.filter(f => !own.some(o => [o.design, o.built].some(r => r && [f.design, f.built].some(q => q && meets(wide(r), q) >= Math.min(r.w * r.h, q.w * q.h) / 2))));
}
