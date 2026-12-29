/** Holds a board that was used still, so it can be pointed at: the plain drawing, brought to where its scripts had taken it. */
import type { Snap } from "../inside";
import { trailOf, type Trail } from "../steps";
import { find } from "./lib";
import { way } from "./wire";

/** Not a place of its own when counting the way down to something a script made. The frame counts the same way. */
const counts = (e: Element) => !/^(script|style|noscript|template|x-none)$/i.test(e.tagName) && !e.hasAttribute("data-veil");
/** An ID Tackboard gave for as long as the board is held. */
const lent = (e: Element) => (e.getAttribute("data-id") ?? "~").startsWith("~");
/** What a comment on this element points at: the element, or the nearest one an agent can find and the way down from there. */
export function placeOf(e: Element): { el: string | null; inside?: string } {
  const way: number[] = [];
  for (let x: Element | null = e; x && x !== x.ownerDocument.body; x = x.parentElement) { if (!lent(x)) return { el: x.getAttribute("data-id"), ...(way.length ? { inside: way.join("/") } : {}) }; way.unshift([...(x.parentElement?.children ?? [])].filter(counts).indexOf(x)); }
  return { el: null };
}
/** The other way round. Null when it isn't there. */
export function spotted(doc: Document | null, el: string, inside?: string | null): Element | null {
  let e = find(doc, el); for (const i of inside ? inside.split("/") : []) e = (e && [...e.children].filter(counts)[Number(i)]) ?? null; return e;
}
/** As the frame writes it: "e12/0/2". */
export const fromPlace = (doc: Document | null, at: string) => { const [el, ...way] = at.split("/"); return el ? spotted(doc, el, way.join("/")) : null; };
export const trail = (steps: Trail["steps"], e: Element | null, inside?: string): Trail | null => trailOf({ steps, inside, made: inside && e ? way.asDrawn(e.outerHTML).replace(/ data-id="~\d+"/g, "").slice(0, 400) : undefined });

const latin = (r: string) => !r || r === "U+0-10FFFF" || /U\+0{1,4}(-|\b)/i.test(r), wait = (ms: number) => new Promise<void>(ok => setTimeout(ok, ms));
/**
 * What the snapshot shows was put there by a script, and could hold what somebody typed. So the drawing loads as always,
 * then its frame is cut off from the network, and only then does the rest go in. False: it can't be cut off, and nothing went in.
 */
export async function hold(doc: Document, snap: Snap): Promise<boolean> {
  await Promise.race([wait(1500), (async () => { await Promise.all([...doc.fonts].filter(f => f.status === "unloaded" && latin(f.unicodeRange)).slice(0, 24).map(f => f.load().catch(() => {}))); await doc.fonts.ready; })()]);
  const cut = new Promise<boolean>(ok => { doc.addEventListener("securitypolicyviolation", e => { if (e.blockedURI.includes("sealed.invalid")) ok(true); }); setTimeout(() => ok(false), 1500); });
  const m = doc.createElement("meta"); m.httpEquiv = "Content-Security-Policy"; m.content = `default-src 'none'; style-src 'unsafe-inline'; img-src data: blob: ${location.origin}/image/; font-src data:; media-src data: blob:`; doc.head.prepend(m);
  const probe = doc.createElement("img"); probe.src = "https://sealed.invalid/"; if (!(await cut)) { m.remove(); return false; }
  const next = new DOMParser().parseFromString(await way.draws(snap.html), "text/html");
  for (const e of next.querySelectorAll("script, noscript, template, iframe, frame, object, embed, link, meta, base, style[data-link]")) e.remove();
  const known = new Set<string>(); let n = 0;
  for (const e of next.body.querySelectorAll("*")) { const id = e.getAttribute("data-id"); if (id && !id.startsWith("~") && !known.has(id)) known.add(id); else if (!e.closest("svg") || e.tagName.toLowerCase() === "svg") { if (counts(e)) e.setAttribute("data-id", `~${n++}`); } else e.removeAttribute("data-id"); }
  like(doc.documentElement, next.documentElement); like(doc.body, next.body);
  // Styles that are the same stay as they are, and with them the fonts they brought.
  const styles = [...doc.head.querySelectorAll("style")], now = [...next.head.querySelectorAll("style")], kept = new Set<Element>();
  for (const s of now) { const old = styles.find(o => !kept.has(o) && o.textContent === s.textContent); if (old) kept.add(old); else { const e = doc.importNode(s, true); doc.head.append(e); kept.add(e); } } for (const o of styles) if (!kept.has(o)) o.remove();
  bring(doc, doc.body, next.body);
  for (const [at, top, left] of snap.scroll) { const e = at.startsWith("/") ? null : fromPlace(doc, at); if (e) { e.scrollTop = top; e.scrollLeft = left; } }
  return true;
}
function like(a: Element, b: Element) {
  for (const x of [...a.attributes]) if (!b.hasAttribute(x.name)) a.removeAttribute(x.name);
  for (const x of b.attributes) if (!/^on/i.test(x.name) && a.getAttribute(x.name) !== x.value) try { a.setAttributeNS(x.namespaceURI, x.name, x.value); } catch {}
}
/** Makes `a` hold what `b` holds. What is there already is used again, wherever it was: its pictures are loaded, and could not load any more. */
function bring(doc: Document, a: Element, b: Element) {
  const loose = [...a.childNodes].filter(n => !(n instanceof doc.defaultView!.Element) || !n.hasAttribute("data-id")), put: Node[] = [];
  for (const c of b.childNodes) {
    if (c.nodeType === 3) { put.push(doc.createTextNode(c.nodeValue ?? "")); continue; } if (c.nodeType !== 1) continue;
    const e = c as Element, id = e.getAttribute("data-id"), same = (o: Element | null) => (o && o.tagName === e.tagName && o.namespaceURI === e.namespaceURI ? o : null);
    let to = id && !id.startsWith("~") ? same(find(doc, id)) : null;
    if (!to) { const i = loose.findIndex(o => o.nodeType === 1 && same(o as Element) && (e.tagName !== "STYLE" || o.textContent === e.textContent)); if (i >= 0) to = loose.splice(i, 1)[0] as Element; }
    if (to && to.contains(a)) to = null;
    const x = to ?? (doc.importNode(e, false) as Element); like(x, e); if (!(e.tagName === "STYLE" && to)) bring(doc, x, e); put.push(x);
  }
  a.replaceChildren(...put);
}
