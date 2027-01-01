/**
 * Finds every element in a board's HTML with its exact position in the text, so one element can be
 * changed by cutting the string: no DOM, and nothing else in the board is touched.
 *
 * It only accepts HTML whose text structure is the structure a browser will build. Anything a browser
 * would silently rearrange (an unclosed div, a div in a paragraph, a link in a link) is refused with
 * a message, because after that an element's place in the text would no longer be its place on screen.
 */
import { UserError } from "./config";
import { KIND, kindOf as wordFor, tidy, type Seen } from "./two";

export type Node = {
  tag: string; id: string | null; start: number; openEnd: number; closeStart: number; end: number;
  /** Where the tag name ends, which is where a new attribute goes. */
  nameEnd: number; parent: number; svg: boolean; attrs: Attr[];
};
export type Attr = { name: string; value: string; start: number; end: number };

const words = (s: string) => new Set(s.split(" "));
const VOID = words("area base br col embed hr img input link meta source track wbr");
const RAW = words("script style textarea title xmp iframe noembed noframes noscript");
const NO_ID = words("html head body meta title style script link base br wbr source track col template");
const CLOSES_P = words("address article aside blockquote center details dialog dir div dl fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr main menu nav ol p pre search section summary table ul li dd dt");
const HEADING = /^h[1-6]$/;
/** An open tag ends these when they are the innermost open element. */
const ENDS: Record<string, Set<string>> = {
  p: words("p"), li: words("li"), dt: words("dt dd"), dd: words("dt dd"), option: words("option"),
  optgroup: words("option optgroup"), tr: words("tr td th"), td: words("td th"), th: words("td th"),
  tbody: words("tr td th tbody thead tfoot"), thead: words("tr td th tbody thead tfoot"), tfoot: words("tr td th tbody thead tfoot"),
};
/** Elements whose closing tag may be left out. */
const OPTIONAL_END = words("p li dt dd option optgroup tr td th tbody thead tfoot html head body");
const TABLE_KIDS: Record<string, Set<string>> = {
  table: words("caption colgroup col thead tbody tfoot tr script style template"),
  thead: words("tr script style template"), tbody: words("tr script style template"), tfoot: words("tr script style template"),
  tr: words("td th script style template"),
};
const isSpace = (c: number) => c === 32 || (c >= 9 && c <= 13);

export function parse(html: string): Node[] {
  const nodes: Node[] = [];
  const stack: number[] = [];
  const n = html.length;
  const line = (at: number) => { let l = 1; for (let i = html.indexOf("\n"); i >= 0 && i < at; i = html.indexOf("\n", i + 1)) l++; return `line ${l}`; };
  const top = () => (stack.length ? nodes[stack[stack.length - 1]!]! : null);
  const close = (at: number) => { const node = nodes[stack.pop()!]!; node.closeStart = at; node.end = at; };
  let i = 0;
  while (i < n) {
    const lt = html.indexOf("<", i);
    if (lt < 0) break;
    const c = html.charCodeAt(lt + 1);
    if (c === 33 || c === 63) { // <! or <?
      if (html.startsWith("<!--", lt)) {
        const e = html.indexOf("-->", lt + 4);
        if (e < 0) throw new UserError(`The comment on ${line(lt)} is never closed.`);
        i = e + 3;
      } else { const e = html.indexOf(">", lt); i = e < 0 ? n : e + 1; }
      continue;
    }
    if (c === 47) { // closing tag
      const e = html.indexOf(">", lt);
      if (e < 0) throw new UserError(`The closing tag on ${line(lt)} is cut off.`);
      const tag = html.slice(lt + 2, e).trim().toLowerCase();
      let k = stack.length - 1;
      while (k >= 0 && nodes[stack[k]!]!.tag !== tag) k--;
      if (k < 0) throw new UserError(`</${tag}> on ${line(lt)} closes nothing.`);
      while (stack.length - 1 > k) {
        const open = top()!;
        if (!OPTIONAL_END.has(open.tag) || open.svg) throw new UserError(`<${open.tag}> on ${line(open.start)} isn't closed before </${tag}> on ${line(lt)}.`);
        close(lt);
      }
      const node = nodes[stack.pop()!]!;
      node.closeStart = lt; node.end = e + 1;
      i = e + 1;
      continue;
    }
    if (!((c >= 65 && c <= 90) || (c >= 97 && c <= 122))) { i = lt + 1; continue; } // a bare "<" in text

    let p = lt + 1;
    while (p < n && !isSpace(html.charCodeAt(p)) && html[p] !== ">" && html[p] !== "/") p++;
    const nameEnd = p, tag = html.slice(lt + 1, p).toLowerCase();
    const attrs: Attr[] = [];
    let id: string | null = null, selfClosed = false;
    for (;;) {
      while (p < n && isSpace(html.charCodeAt(p))) p++;
      if (p >= n) throw new UserError(`<${tag}> on ${line(lt)} is cut off.`);
      if (html[p] === ">") { p++; break; }
      if (html[p] === "/") { selfClosed = html[p + 1] === ">"; p++; continue; }
      const as = p;
      p++;
      while (p < n && !isSpace(html.charCodeAt(p)) && html[p] !== "=" && html[p] !== ">" && html[p] !== "/") p++;
      const name = html.slice(as, p).toLowerCase();
      let q = p, value = "";
      while (q < n && isSpace(html.charCodeAt(q))) q++;
      if (html[q] === "=") {
        q++;
        while (q < n && isSpace(html.charCodeAt(q))) q++;
        const quote = html[q];
        if (quote === '"' || quote === "'") {
          const e = html.indexOf(quote, q + 1);
          if (e < 0) throw new UserError(`A quote in <${tag}> on ${line(lt)} is never closed.`);
          value = html.slice(q + 1, e); p = e + 1;
        } else { const vs = q; while (q < n && !isSpace(html.charCodeAt(q)) && html[q] !== ">") q++; value = html.slice(vs, q); p = q; }
      }
      if (!attrs.some(a => a.name === name)) { attrs.push({ name, value, start: as, end: p }); if (name === "data-id") id = value; }
    }

    let parent = top();
    const inSvg = !!parent && parent.svg && parent.tag !== "foreignobject";
    if (!inSvg) {
      for (let ends = ENDS[tag]; ends && parent && ends.has(parent.tag); parent = top()) close(lt);
      if (parent?.tag === "p" && CLOSES_P.has(tag)) throw new UserError(`<${tag}> on ${line(lt)} is inside a <p>, which browsers don't allow. Use a <div> for the outer one.`);
      const allowed = parent && TABLE_KIDS[parent.tag];
      if (allowed && !allowed.has(tag)) throw new UserError(`<${tag}> on ${line(lt)} can't sit directly in <${parent!.tag}>.`);
      if (parent && HEADING.test(tag) && HEADING.test(parent.tag)) throw new UserError(`<${tag}> on ${line(lt)} is inside <${parent.tag}>. Headings can't nest.`);
      if (tag === "a" || tag === "button" || tag === "form")
        for (const s of stack) if (nodes[s]!.tag === tag) throw new UserError(`<${tag}> on ${line(lt)} is inside another <${tag}>, which browsers don't allow.`);
    }
    const node: Node = { tag, id, start: lt, openEnd: p, closeStart: p, end: p, nameEnd, parent: stack.length ? stack[stack.length - 1]! : -1, svg: inSvg || tag === "svg" || tag === "math", attrs };
    nodes.push(node);
    i = p;
    if (!node.svg && VOID.has(tag)) continue;
    if (node.svg && selfClosed) continue;
    if (!node.svg && RAW.has(tag)) {
      const e = new RegExp(`</${tag}[\\s/>]`, "gi"); e.lastIndex = p;
      const m = e.exec(html);
      if (!m) throw new UserError(`<${tag}> on ${line(lt)} is never closed.`);
      const gt = html.indexOf(">", m.index);
      node.closeStart = m.index; node.end = gt < 0 ? n : gt + 1; i = node.end;
      continue;
    }
    stack.push(nodes.length - 1);
  }
  while (stack.length) {
    const open = top()!;
    if (!OPTIONAL_END.has(open.tag) || open.svg) throw new UserError(`<${open.tag}> on ${line(open.start)} is never closed.`);
    close(n);
  }
  return nodes;
}

export type Doc = { html: string; nodes: Node[]; byId: Map<string, number>; next: number; /** What the IDs made here end with, so two Macs that draw on the same board never give the same one. Empty while there is only one Mac. */ tail?: string };

export function index(html: string, next: number, tail = ""): Doc {
  const nodes = parse(html), byId = new Map<string, number>();
  nodes.forEach((node, i) => { if (node.id !== null) byId.set(node.id, i); });
  return { html, nodes, byId, next, tail };
}

/** Whether people can point at it, and so whether it needs an ID. The inside of a drawing counts as one thing. */
const pointable = (node: Node, nodes: Node[]) => !NO_ID.has(node.tag) && !(node.svg && node.parent >= 0 && nodes[node.parent]!.svg);

/** Gives every element an ID. IDs come from a counter that only goes up, so a new element never inherits an old one's comments. */
export function withIds(html: string, next: number, tail = ""): Doc {
  const nodes = parse(html), seen = new Set<string>();
  let out = "", at = 0, changed = false;
  for (const node of nodes) {
    const m = node.id && /^e(\d+)(-\w+)?$/.exec(node.id);
    if (m) next = Math.max(next, Number(m[1]) + 1);
  }
  for (const node of nodes) {
    const ok = node.id !== null && /^[\w.:-]{1,80}$/.test(node.id) && !seen.has(node.id);
    if (ok) { seen.add(node.id!); continue; }
    const old = node.attrs.find(a => a.name === "data-id");
    if (!old && !pointable(node, nodes)) continue;
    const id = `e${next++}${tail}`;
    seen.add(id); changed = true;
    if (old) { out += html.slice(at, old.start) + `data-id="${id}"`; at = old.end; }
    else { out += html.slice(at, node.nameEnd) + ` data-id="${id}"`; at = node.nameEnd; }
  }
  return changed ? index(out + html.slice(at), next, tail) : index(html, next, tail);
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
export const unesc = (s: string) => s.replace(/&(amp|lt|gt|quot|#39|nbsp|rsquo|lsquo|hellip|middot|times);/g, (_, e: string) => (({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " ", rsquo: "’", lsquo: "‘", hellip: "…", middot: "·", times: "×" }) as Record<string, string>)[e]!);

export type Edit = {
  el: string;
  /** Exactly one of these. */
  html?: string; text?: string; style?: Record<string, string | null>; attrs?: Record<string, string | null>; remove?: true;
  before?: string; after?: string; prepend?: string; append?: string;
};
export const KINDS = ["html", "text", "style", "attrs", "remove", "before", "after", "prepend", "append"] as const;
export type Kind = (typeof KINDS)[number];
export function kindOf(e: Edit): Kind {
  const given = KINDS.filter(k => e[k] !== undefined);
  if (given.length !== 1) throw new UserError(`The edit to ${e.el} needs exactly one of ${KINDS.join(", ")}; it has ${given.length ? given.join(" and ") : "none"}.`);
  return given[0]!;
}

const cut = (s: string, from: number, to: number, put: string) => s.slice(0, from) + put + s.slice(to);

export function applyEdit(doc: Doc, e: Edit): Doc {
  const kind = kindOf(e), i = doc.byId.get(e.el);
  if (i === undefined) throw new UserError(`There is no element ${e.el} on this board.`);
  const node = doc.nodes[i]!, h = doc.html;
  const closed = () => { if (VOID.has(node.tag) || node.openEnd === node.end && h[node.openEnd - 2] === "/") throw new UserError(`<${node.tag}> can't have content. Use attrs, or replace it with html.`); };
  let out: string;
  switch (kind) {
    case "text": closed(); out = cut(h, node.openEnd, node.closeStart, esc(e.text!)); break;
    case "html": {
      const nodes = parse(e.html!), roots = nodes.filter(x => x.parent < 0);
      let put = e.html!;
      // One element replacing another keeps its ID, so comments stay attached to it.
      if (roots.length === 1 && roots[0]!.id === null) put = cut(put, roots[0]!.nameEnd, roots[0]!.nameEnd, ` data-id="${e.el}"`);
      out = cut(h, node.start, node.end, put); break;
    }
    case "remove": out = cut(h, node.start, node.end, ""); break;
    case "before": out = cut(h, node.start, node.start, e.before!); break;
    case "after": out = cut(h, node.end, node.end, e.after!); break;
    case "prepend": closed(); out = cut(h, node.openEnd, node.openEnd, e.prepend!); break;
    case "append": closed(); out = cut(h, node.closeStart, node.closeStart, e.append!); break;
    case "style": {
      const decl = new Map<string, string>();
      for (const d of splitDecls(unesc(node.attrs.find(a => a.name === "style")?.value ?? ""))) decl.set(d[0], d[1]);
      for (const [k, v] of Object.entries(e.style!)) { const name = k.startsWith("--") ? k : k.replace(/[A-Z]/g, c => "-" + c.toLowerCase()); if (v === null) decl.delete(name); else decl.set(name, String(v)); }
      out = setAttr(h, node, "style", decl.size ? [...decl].map(([k, v]) => `${k}:${v}`).join(";") : null); break;
    }
    case "attrs": {
      let next = h;
      for (const [k, v] of Object.entries(e.attrs!)) {
        if (!/^[a-zA-Z_:@][\w:.@-]*$/.test(k)) throw new UserError(`"${k}" isn't an attribute name.`);
        if (k.toLowerCase() === "data-id") throw new UserError("data-id belongs to Tackboard and can't be changed.");
        const now = parse(next)[i]!; // Its place in the list doesn't move; its attributes do.
        next = setAttr(next, now, k.toLowerCase(), v === null ? null : String(v));
      }
      out = next; break;
    }
  }
  return withIds(out, doc.next, doc.tail);
}

function setAttr(h: string, node: Node, name: string, value: string | null): string {
  const old = node.attrs.find(a => a.name === name);
  if (value === null) return old ? cut(h, old.start, old.end, "") : h;
  const put = `${name}="${escAttr(value)}"`;
  return old ? cut(h, old.start, old.end, put) : cut(h, node.nameEnd, node.nameEnd, " " + put);
}

/** Splits a style attribute on semicolons that aren't inside quotes or brackets, as in url(data:…;base64,…). */
function splitDecls(style: string): [string, string][] {
  const out: [string, string][] = []; let depth = 0, quote = "", from = 0;
  const push = (to: number) => { const d = style.slice(from, to), c = d.indexOf(":"); if (c > 0) out.push([d.slice(0, c).trim(), d.slice(c + 1).trim()]); from = to + 1; };
  for (let i = 0; i < style.length; i++) {
    const c = style[i]!;
    if (quote) { if (c === quote) quote = ""; } else if (c === '"' || c === "'") quote = c; else if (c === "(") depth++; else if (c === ")") depth--; else if (c === ";" && !depth) push(i);
  }
  push(style.length); return out;
}

export function descendants(doc: Doc, i: number): number[] {
  const out: number[] = [], end = doc.nodes[i]!.end;
  for (let k = i + 1; k < doc.nodes.length && doc.nodes[k]!.start < end; k++) out.push(k);
  return out;
}

export function textOf(doc: Doc, i: number): string {
  const node = doc.nodes[i]!;
  return unesc(doc.html.slice(node.openEnd, node.closeStart).replace(/<(style|script)[\s\S]*?<\/\1>/gi, "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

/** What a person would call it: "Import button", "Ways to start section". */
export function nameOf(doc: Doc, id: string): string {
  const i = doc.byId.get(id); if (i === undefined) return id;
  const node = doc.nodes[i]!, attr = (n: string) => unesc(node.attrs.find(a => a.name === n)?.value ?? "");
  let text = attr("aria-label") || attr("alt") || attr("placeholder") || textOf(doc, i);
  if (text.length > 32) text = text.slice(0, 32).replace(/\s+\S*$/, "") + "…";
  const kind = attr("role") === "button" ? "button" : KIND[node.tag];
  if (!text) return kind ? kind[0]!.toUpperCase() + kind.slice(1) : `<${node.tag}>`;
  return kind && !text.toLowerCase().endsWith(kind) ? `${text} ${kind}` : text;
}

/** What it says, line by line, as far as the HTML alone can tell. Null: it isn't on this board. No ID: the whole board. */
export function seenAt(doc: Doc, id: string | null): Seen | null {
  const i = id === null ? -1 : doc.byId.get(id); if (i === undefined) return null;
  const node = doc.nodes[i], html = (node ? doc.html.slice(node.openEnd, node.closeStart) : doc.html).replace(/<!--[\s\S]*?-->|<(style|script)[\s\S]*?<\/\1>/gi, ""), lines = tidy(unesc(html.replace(/\s+/g, " ").replace(/<\/?(b|i|em|strong|u|mark|code|sup|sub)(\s[^>]*)?>/gi, "").replace(/<[^>]+>/g, "\n")));
  return { kind: node ? wordFor(node.tag, node.attrs.find(a => a.name === "role")?.value ?? null, lines.length > 0 && !descendants(doc, i).some(k => doc.nodes[k]!.id)) : "part", lines, look: null };
}

/** One line per element, indented, for an agent that needs the shape and not the styles. */
export function outline(doc: Doc): string {
  const depth: number[] = [], hasChild = new Set(doc.nodes.filter(x => x.id && x.parent >= 0).map(x => x.parent));
  return doc.nodes.map((node, i) => {
    depth[i] = node.parent < 0 ? 0 : depth[node.parent]! + (doc.nodes[node.parent]!.id ? 1 : 0);
    if (!node.id) return "";
    const t = !hasChild.has(i) ? textOf(doc, i).slice(0, 60) : "";
    return `${"  ".repeat(depth[i]!)}${node.id} <${node.tag}>${t ? ` ${t}` : ""}`;
  }).filter(Boolean).join("\n");
}

/** The nearest elements with an ID inside this one, or on the whole board for -1. */
function kids(doc: Doc, i: number): number[] {
  const out: number[] = [], end = i < 0 ? doc.html.length : doc.nodes[i]!.end;
  for (let k = i + 1; k < doc.nodes.length && doc.nodes[k]!.start < end; k++) {
    if (doc.nodes[k]!.id === null) continue;
    out.push(k); const stop = doc.nodes[k]!.end; while (k + 1 < doc.nodes.length && doc.nodes[k + 1]!.start < stop) k++;
  }
  return out;
}
/** What lies between those elements: words, and tags without an ID. */
function between(doc: Doc, i: number, inside: number[]): string[] {
  const out: string[] = []; let at = i < 0 ? 0 : doc.nodes[i]!.openEnd;
  for (const k of inside) { out.push(doc.html.slice(at, doc.nodes[k]!.start)); at = doc.nodes[k]!.end; }
  out.push(doc.html.slice(at, i < 0 ? doc.html.length : doc.nodes[i]!.end)); return out;
}
const same = <T>(a: T[], b: T[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Undoes one change on a board that may have moved on. `was` and `became` are the board just before and after that
 * change, `now` is the board today. Only the parts the change touched are put back, so what was drawn elsewhere since
 * stays. If such a part isn't as the change left it, nothing can be put back: `el` is that part, or null for the board.
 */
export function takeBack(was: Doc, became: Doc, now: Doc): { html: string } | { el: string | null } {
  if (now.html === became.html) return { html: was.html };
  const parts: { el: string; open: boolean }[] = []; let whole = false;
  const walk = (w: number, b: number) => {
    const wk = kids(was, w), bk = kids(became, b);
    if (!same(wk.map(k => was.nodes[k]!.id), bk.map(k => became.nodes[k]!.id)) || !same(between(was, w, wk), between(became, b, bk))) { if (w < 0) whole = true; else parts.push({ el: was.nodes[w]!.id!, open: false }); return; }
    if (w >= 0) { const x = was.nodes[w]!, y = became.nodes[b]!; if (was.html.slice(x.start, x.openEnd) !== became.html.slice(y.start, y.openEnd)) parts.push({ el: x.id!, open: wk.length > 0 }); } // A button's look and its words are one part; a box and what is in it are not.
    wk.forEach((k, j) => { const x = was.nodes[k]!, y = became.nodes[bk[j]!]!; if (was.html.slice(x.start, x.end) !== became.html.slice(y.start, y.end)) walk(k, bk[j]!); });
  };
  walk(-1, -1); if (whole) return { el: null };
  const slice = (doc: Doc, p: { el: string; open: boolean }) => { const i = doc.byId.get(p.el), n = i === undefined ? null : doc.nodes[i]!; return n && { start: n.start, end: p.open ? n.openEnd : n.end, html: doc.html.slice(n.start, p.open ? n.openEnd : n.end) }; };
  const cuts: { start: number; end: number; put: string }[] = [];
  for (const p of parts) {
    const n = slice(now, p); if (!n || n.html !== slice(became, p)!.html) return { el: p.el };
    cuts.push({ start: n.start, end: n.end, put: slice(was, p)!.html });
  }
  return { html: cuts.sort((a, b) => b.start - a.start).reduce((h, c) => cut(h, c.start, c.end, c.put), now.html) };
}
