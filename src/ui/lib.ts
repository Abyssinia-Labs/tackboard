import { createContext } from "preact";
import type { Store } from "../store";
import { again } from "./came";
import { type Unsent, way } from "./wire";
import { KIND, type Paint, type Seen, kindOf, tidy } from "../two";

type Raw = ReturnType<Store["view"]>;
export type Who = Raw["sessions"][number] & { now: boolean; failed: string | null; /** It works in T3 Code, where a comment goes to its thread. */ via?: "t3" | null; /** And why it doesn't get one now. */ held?: "busy" | "asks" | "closed" | null; /** The other Mac it works on. `on`: it is awake. */ mac?: { name: string; on: boolean; ours: boolean } | null };
export type View = Omit<Raw, "sessions" | "pages"> & { sessions: Who[]; pages: (Raw["pages"][number] & { /** T3 Code may have given it to its agent, and didn’t say. */ maybe?: boolean })[]; /** The name of the Mac this comes from, while there are others. */ mac?: string | null; /** Comments that may have gone to an agent on another Mac meanwhile. */ unsure?: number[] };
export type Board = View["boards"][number];
export type Comment = View["comments"][number] & { /** T3 Code may have given it to its agent, and didn’t say. What went out then, to say which time is meant. */ maybe?: string; /** Written on this phone a moment ago, and its Mac hasn't answered yet. */ going?: boolean; /** And it may have it, so it can only be sent until then. */ fixed?: boolean };
export type Variant = View["variants"][number];
export type Overview = ReturnType<Store["overview"]>;
export type Box = { x: number; y: number; w: number; h: number };
export type Route = { ref: string | null; /** The page of one project, when no design of it is open. */ project: string | null; board: string | null; version: number | null; /** The boards of one part of the design. */ part: string | null; versions: boolean; /** Looking for something, at the top level. */ find: boolean; /** What was put away, at the top level. */ archive: boolean };
export const HOME: Route = { ref: null, project: null, board: null, version: null, part: null, versions: false, find: false, archive: false };

export const api = <T = unknown>(path: string, body?: object) => way.api(path, body) as Promise<T>;
export function readRoute(at: { pathname: string; search: string } = way.here()): Route {
  const [, p, d, b] = at.pathname.split("/"), q = new URLSearchParams(at.search), version = Number(q.get("version")) || null;
  return { ref: p && d ? `${p}/${d}` : null, project: d ? null : p || q.get("project"), board: b || null, version, part: b ? null : q.get("part"), versions: q.has("versions") || version !== null, find: q.has("find"), archive: q.has("archive") && !p };
}
/** The page of a project. These names are the service's own addresses. */
export const projectAt = (slug: string) => (/^(mcp$|health$|events$|api|hook)/.test(slug) ? `/?project=${slug}` : `/${slug}`);
export function urlOf(r: Route): string {
  if (!r.ref && r.project) return projectAt(r.project);
  const q = !r.ref ? (r.find ? "?find" : r.archive ? "?archive" : "") : r.version ? `?version=${r.version}` : r.versions ? "?versions" : r.part && !r.board ? `?part=${encodeURIComponent(r.part)}` : "";
  return `/${r.ref ?? ""}${r.ref && r.board ? `/${r.board}` : ""}${q}`;
}

const NAMES: Record<string, string> = { claude: "Claude Code", codex: "Codex", cursor: "Cursor", terminal: "the terminal", gemini: "Gemini", windsurf: "Windsurf", "t3-code": "T3 Code" };
/** Whose agent it is. Some say more than their name when they connect, such as "cursor-vscode" or "gemini-cli-mcp-client". */
export const makerOf = (h: string) => /(?:^|-)(claude|codex|cursor|gemini|windsurf|t3-code)(?:-|$)/.exec(h)?.[1] ?? h;
export const agentName = (h: string) => NAMES[makerOf(h)] ?? h.replace(/-/g, " ").replace(/^./, c => c.toUpperCase());
export type Sessions = Pick<View, "sessions" | "mac">;
/** The Mac an agent works on, in words. Null while there is only one. A phone is at neither of them. */
export const macOf = (v: Sessions, id: number | null): string | null => { const s = v.sessions.find(s => s.id === id); return !s ? null : s.mac ? s.mac.name : v.mac ? (way.may ? v.mac : "this Mac") : null; };
/** The other Mac an agent works on, while that is asleep. */
export const asleepOn = (s: Who | undefined): string | null => (s?.mac?.ours && !s.mac.on ? s.mac.name : null);
/**
 * Who a session is, and what tells it from another one of the same agent: its task, then its folder, then its number.
 * `beside` are sessions it is shown next to, which count even if they left long ago.
 */
export function whoIs(v: Sessions, id: number | null, beside: (number | null)[] = []): { agent: string; which: string | null } {
  const s = v.sessions.find(s => s.id === id); if (!s) return { agent: "The agent", which: null };
  const twins = v.sessions.filter(o => o.id !== s.id && o.harness === s.harness && (reachOf(o) !== "gone" || beside.includes(o.id)));
  if (!twins.length) return { agent: agentName(s.harness), which: null };
  const like = twins.filter(o => o.task === s.task), alike = like.filter(o => o.folder === s.folder);
  // Two that are the same but for where they work.
  if (alike.length && alike.every(o => macOf(v, o.id) !== macOf(v, s.id))) return { agent: agentName(s.harness), which: [s.task, macOf(v, s.id) ?? `session ${s.id}`].filter(Boolean).join(", ") };
  return { agent: agentName(s.harness), which: [s.task, like.length && s.folder ? `in ${s.folder}` : null, alike.length || (!s.task && !(like.length && s.folder)) ? `session ${s.id}` : null].filter(Boolean).join(", ") };
}
/** "Codex", or "Codex, Phone layout" when two Codex sessions are on this design. */
export const nameOf = (v: Sessions, id: number | null, beside?: (number | null)[]) => { const w = whoIs(v, id, beside); return w.agent + (w.which ? `, ${w.which}` : ""); };
/** One of two sessions side by side, with no more than it takes to tell those two apart. */
export const inPair = (v: Sessions, id: number | null, pair: (number | null)[]) => nameOf({ sessions: v.sessions.filter(s => pair.includes(s.id)) }, id, pair);
export const picture = (b: { hash: string; w: number; h: number }, to: 320 | 640 | 1280 | 2560) => `/picture/${b.hash}-${b.w}x${b.h}@${to}.png${again(b.hash)}`;
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export function when(at: number): string {
  const d = new Date(at), today = new Date(); today.setHours(0, 0, 0, 0); const days = Math.ceil((today.getTime() - at) / 864e5);
  return days <= 0 ? d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : days === 1 ? "Yesterday" : d.toLocaleDateString(undefined, { day: "numeric", month: "long" });
}

export const ago = (at: number) => { const m = Math.round((Date.now() - at) / 6e4); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : when(at); };
/** Working here a moment ago: it looks again soon, also while it is busy with a comment and nothing listens for it. */
const HERE = 10 * 6e4, GONE = 2 * 864e5;
export type Reach = "now" | "soon" | "later" | "failed" | "gone";
/** It works in a thread that takes a message at any time. */
const isThread = (s: Who) => s.harness === "codex" || s.via === "t3";
/**
 * The one rule for who a comment can get to: at once, soon, when it next looks, perhaps (the last try failed), or not at all.
 * A thread takes a message however old it is, so for Codex and T3 Code only a recent visit says that somebody is there.
 */
export function reachOf(s: Who | undefined, at = Date.now()): Reach {
  if (!s || s.ended || (s.mac && !s.mac.ours)) return "gone"; const away = at - s.seen;
  if (s.now && (!isThread(s) || away < GONE)) return "now";
  return away >= GONE ? "gone" : s.failed || s.held === "closed" ? "failed" : away < HERE ? "soon" : "later";
}
const NEAR: Record<Reach, number> = { now: 0, soon: 1, later: 2, failed: 3, gone: 4 };
/** The sessions a comment can go to: those that get it first come first, then whoever was here last. */
export const reachable = (v: Sessions, at = Date.now()) => v.sessions.filter(s => reachOf(s, at) !== "gone").sort((a, b) => NEAR[reachOf(a, at)] - NEAR[reachOf(b, at)] || b.seen - a.seen);

/* ---- the list ---- */

export type Part = { name: string; boards: Board[]; /** A board that shares its first words with no other. */ single: boolean; /** Not boards that share a name, but the ones to look at first, or all the others. */ kind?: "first" | "rest" };
export const FIRST = "Look at first", REST = "Other sizes and states";
/** Boards belong together when their names share the words before " · ". Once somebody said which to look at first, that is what divides them. */
export function partsOf(boards: Board[]): Part[] {
  const first = boards.filter(b => b.look !== null).sort((a, b) => a.look! - b.look!), rest = boards.filter(b => b.look === null);
  if (first.length) return [{ name: FIRST, boards: first, single: false, kind: "first" }, ...(rest.length ? [{ name: REST, boards: rest, single: false, kind: "rest" as const }] : [])];
  const of = (b: Board) => (b.name.includes(" · ") ? b.name.slice(0, b.name.indexOf(" · ")).trim() : null), n = new Map<string, number>();
  for (const b of boards) { const p = of(b); if (p) n.set(p, (n.get(p) ?? 0) + 1); }
  const out: Part[] = [], made = new Map<string, Part>();
  for (const b of boards) {
    const p = of(b); if (!p || n.get(p)! < 2) { out.push({ name: b.name.split(" · ").join(", "), boards: [b], single: true }); continue; }
    let g = made.get(p); if (!g) { g = { name: p, boards: [], single: false }; made.set(p, g); out.push(g); } g.boards.push(b);
  }
  return out;
}
/** A board's name without the part it is listed under. */
export const shortName = (b: Pick<Board, "name">, p?: Part) => { const s = (p && !p.single && !p.kind ? b.name.slice(b.name.indexOf(" · ") + 3) : b.name).split(" · ").join(", "); return s.replace(/^./, c => c.toUpperCase()); };

export const DRAWING = 15_000;
export type Todo = { board: Board; kind: "pick" | "asked" | "done" | /** The real page is there to be checked. */ "built"; comments: Comment[]; variants: Variant[] };
/** What needs the person, in the order the boards are on the page. Nobody waits for a built page to be checked in a finished design, as in the store. */
export function todos(v: View): Todo[] {
  if (v.version !== v.open) return [];
  return v.boards.flatMap((board): Todo[] => {
    const variants = v.variants.filter(x => x.board_id === board.id), cs = v.comments.filter(c => c.board_id === board.id && (c.state === "done" || c.state === "asked"));
    if (variants.length) return [{ board, kind: "pick", comments: cs, variants }];
    const page = v.pages.find(p => p.board_id === board.id), asked = page?.state === "asked" || cs.some(c => c.state === "asked");
    return asked || cs.length || (page?.state === "built" && v.design.done === null) ? [{ board, kind: asked ? "asked" : cs.length ? "done" : "built", comments: cs, variants }] : [];
  });
}
/** What was said about the whole design, or several boards of it at once, and isn't decided yet. */
export const wide = (v: Pick<View, "version" | "open" | "comments">) => (v.version === v.open ? v.comments.filter(c => c.boards) : []);
/** An answer to something you said about all boards changed these, by board, with how each was before. When several did, the first says it. */
export function wideBefore(cs: Comment[]): ReadonlyMap<number, string> {
  const out = new Map<number, string>(); for (const c of cs) if (c.state === "done") for (const b of c.boards ?? []) if (b.changed && b.before && !out.has(b.id)) out.set(b.id, b.before); return out;
}
/** The one thing to say about all boards at once. Null leaves room for how many there are. */
export function wideMark(cs: Comment[]): { is: "asked" | "done" | "same" | "sent" } | { is: "held"; n: number } | null {
  const done = cs.filter(c => c.state === "done"), held = cs.filter(c => c.state === "waiting").length; if (cs.some(c => c.state === "asked")) return { is: "asked" };
  return done.length ? { is: done.every(c => c.same) ? "same" : "done" } : held ? { is: "held", n: held } : cs.some(c => c.state === "sent" || c.state === "working") ? { is: "sent" } : null;
}
export type Mark = { is: "pick" | "asked" | "done" | "same" | "built" | "building" | "unbuilt" | "made" | "drawing" | "sent" | /** By an answer about all boards, which is decided there. */ "changed" | "updated" | "new" } | { is: "held"; n: number };
/** The one thing to say about a board in a list: what needs you first, then what is going on, then what you haven't seen. */
export function markOf(b: Board, list: Todo[], comments: Comment[], now = Date.now(), /** How far its real page is. */ page: "sent" | "building" | "unbuilt" | "made" | null = null): Mark | null {
  const t = list.find(t => t.board.id === b.id); if (t) return { is: t.kind === "done" && t.comments.every(c => c.same) ? "same" : t.kind };
  if (b.by && b.seen < b.rev && now - b.at < DRAWING) return { is: "drawing" };
  const cs = comments.filter(c => c.board_id === b.id), n = cs.filter(c => c.state === "waiting").length; if (n) return { is: "held", n };
  if (cs.some(c => c.state === "sent" || c.state === "working")) return { is: "sent" };
  if (wideBefore(comments).has(b.id)) return { is: "changed" };
  if (page === "sent" || page === "building") return { is: page };
  return isUnseen(b) ? { is: b.seen ? "updated" : "new" } : page && { is: page };
}
/** You haven't seen it as it is now. One that isn't to be looked at first only says so once you opened it before. */
export const isUnseen = (b: Pick<Board, "by" | "seen" | "rev" | "rest">) => !!b.by && b.seen < b.rev && (b.seen > 0 || !b.rest);

/** Boards you haven't seen as they are now, in the words a board's own line has: "New" was never opened, "Updated" was. */
export const unseen = (n: number, updated: number) => [n && `${n} new`, updated && `${updated} updated`].filter(Boolean).join(", ");
/** The mark for several boards at once. New ones are what counts most: "New" when you know none of them, or how many. `all` says the rest too. */
export function newsOf(n: number, updated: number, boards: number): { is: "new" | "updated"; text: string; all: string } | null {
  const all = unseen(n, updated); return n ? { is: "new", text: n === boards ? "New" : `${n} new`, all } : updated ? { is: "updated", text: all, all } : null;
}
/** The same as one number, for the button that leads through them. `picked`: somebody said which ones to look at. */
export const toSee = (all: number, updated: number, picked = false) => (picked ? `${all} to look at` : !updated ? count(all, "new board") : updated === all ? count(all, "updated board") : `${all} new or updated`);

export type Mate = { id: number; /** Whose agent, for its logo. */ kind: string; name: string; task: string | null; seen: number; here: boolean; /** Whether a comment gets to it. */ reach: string; lost: boolean; /** What keeps it from being reached, if that is known. */ off?: string };
const REACH: Record<Reach, string> = { now: "Gets a comment at once", soon: "Sees a comment when it next looks", later: "Sees a comment when it next looks", failed: "Couldn’t be reached last time", gone: "Closed" };
/** The same for an agent in T3 Code, where something else may be in between. */
export const reachIn = (s: Who, r: Reach, words = REACH) => (s.via !== "t3" || (r !== "now" && r !== "failed") ? words[r] : s.held === "closed" ? `${words === REACH ? "Gets a comment" : "Gets it"} when T3 Code is open` : r === "failed" ? words[r] : s.held === "asks" ? "Waits for your answer in T3 Code" : `${words === REACH ? "Gets a comment" : "Gets it"} in T3 Code`);
/** And where it is chosen who gets one. */
export const GETS: Record<Reach, string> = { now: "Gets it now", soon: "Sees it when it next looks", later: "Sees it when it next looks", failed: "Couldn’t be reached last time", gone: "Closed" };
/** The agents of this design: those here now, then whoever was here in the last two days. Who a comment can get to is `reachOf`'s to say. */
export function crewOf(sessions: Who[], now = Date.now()): Mate[] {
  return sessions.map((s): Mate => {
    const r = reachOf(s, now);
    // A thread can be handed a comment at any time, so for one `now` doesn't mean that it's here.
    return { id: s.id, kind: makerOf(s.harness), name: agentName(s.harness).replace(/^./, c => c.toUpperCase()), task: s.task, seen: s.seen, lost: r === "gone" || r === "failed", ...(r === "failed" && s.held === "closed" ? { off: "T3 Code is closed" } : {}), here: r !== "gone" && !asleepOn(s) && (now - s.seen < HERE || (s.now && !isThread(s))), reach: asleepOn(s) ? `${asleepOn(s)} is asleep` : s.mac && r !== "gone" ? `${reachIn(s, r)}, on ${s.mac.name}` : reachIn(s, r) };
  }).filter(m => m.here || now - m.seen < GONE).sort((a, b) => Number(b.here) - Number(a.here) || b.seen - a.seen);
}
/** Agents in a few words, and whose they are, for their logos. */
export type Line = { who: string; when: string; kinds: string[] };
/** Whose agents these are, each once. */
export const kindsOf = (v: Sessions, ids: (number | null)[]) => [...new Set(ids.flatMap(id => { const s = v.sessions.find(s => s.id === id); return s ? [makerOf(s.harness)] : []; }))];
export function crewLine(crew: Mate[]): Line | null {
  const first = crew[0]; if (!first) return null; if (!first.here) return { who: first.name, when: first.lost ? first.off ?? "Can’t be reached" : ago(first.seen), kinds: [first.kind] };
  const n = new Map<string, number>(); for (const m of crew) if (m.here) n.set(m.name, (n.get(m.name) ?? 0) + 1);
  return { who: n.size > 2 ? `${crew.filter(m => m.here).length} agents` : [...n].map(([name, k]) => (k > 1 ? `${name} ×${k}` : name)).join(", "), when: "Here now", kinds: [...new Set(crew.filter(m => m.here).map(m => m.kind))] };
}

/** What the composer says about who gets this, before it is sent. Null when they get it at once. */
export function reachLine(v: Sessions, to: number | null, at = Date.now()): string | null {
  const live = reachable(v, at); if (to === null) return live.length ? "Only you see this." : "No agent is here to get this. It’s kept as a note, and you can give it to one later.";
  const s = v.sessions.find(s => s.id === to), r = reachOf(s, at), off = asleepOn(s); if (off && r !== "gone") return `${off} is asleep. It gets this when that Mac is awake.`;
  switch (r) {
    case "now": return s?.held === "asks" ? "It waits for your answer in T3 Code, and gets this after that." : null;
    case "soon": return "It’s here, and sees this when it next looks.";
    case "later": return `${NEAR[reachOf(live[0], at)] > NEAR.soon ? "No agent can get this right now. " : ""}It sees this when it next looks.`;
    case "failed": return s?.held === "closed" ? "T3 Code is closed. It gets this when that’s open again." : s?.via === "t3" ? "It couldn’t be reached last time. Tackboard tries again by itself." : "It couldn’t be reached last time. It gets this when it next uses Tackboard.";
    case "gone": return "That session isn’t here any more. Choose who gets this.";
  }
}
/** What became of a comment that was sent: the words after the agent's name. `stuck`: it won't be picked up as things are. */
export function fateOf(c: Pick<Comment, "state" | "handed_at"> & { maybe?: string | boolean }, s: Who | undefined, at = Date.now()): { says: string; stuck: boolean } {
  const r = reachOf(s, at), safe = "Your comment is safe here.", took = c.state === "working";
  if (r === "gone") return { stuck: true, says: !s ? `isn’t here any more. ${safe}` : s.ended ? (took ? `closed before it finished. ${safe}` : `is closed. ${safe}`) : `${took ? "was on it, but " : ""}hasn’t been here since ${when(s.seen)}. ${safe}` };
  const off = asleepOn(s); if (off) return { stuck: true, says: took || c.handed_at ? `has this, and ${off} is asleep. ${safe}` : `gets this when ${off} is awake.` };
  if (took) return { says: "is on it.", stuck: false };
  if (c.maybe) return { says: "may have this already. T3 Code didn’t say.", stuck: true };
  if (c.handed_at) return { says: "has this.", stuck: false };
  if (s?.held === "closed" && r === "failed") return { says: "gets this when T3 Code is open again.", stuck: true };
  if (r === "now" && s?.held) return s.held === "asks" ? { says: "gets this once you’ve answered it in T3 Code.", stuck: true } : { says: "gets this when it next looks, or once its turn is over.", stuck: false };
  return r === "failed" ? { says: `couldn’t be reached. ${s?.via === "t3" ? "Tackboard tries again by itself." : "It gets this when it next uses Tackboard."}`, stuck: true } : { says: r === "now" ? "is getting this." : "sees this when it next looks.", stuck: false };
}
/** Who a comment goes to unless the person says otherwise: whoever drew this board if it's here, else whoever gets it first. */
export function defaultTo(v: Sessions, b: { by: number | null }, at = Date.now()): number | null {
  const live = reachable(v, at), near = (s: Who) => NEAR[reachOf(s, at)], mine = live.find(s => s.id === b.by);
  return (mine && near(mine) <= Math.max(near(live[0]!), NEAR.soon) ? mine : live[0])?.id ?? null;
}

export function elementName(e: Element): string {
  // The first line that says something: for a card that is its title, not the title and the text run together.
  const said = ((e as HTMLElement).innerText || e.textContent || "").split("\n").find(l => /[\p{L}\p{N}]/u.test(l)) ?? "";
  let t = (e.getAttribute("aria-label") || e.getAttribute("alt") || e.getAttribute("placeholder") || said).replace(/\s+/g, " ").trim();
  if (t.length > 32) t = t.slice(0, 32).replace(/\s+\S*$/, "") + "…";
  const k = KIND[tag(e)]; if (!t) return k ? k[0]!.toUpperCase() + k.slice(1) : "Box";
  return k && !t.toLowerCase().endsWith(k) ? `${t} ${k}` : t;
}
/** What a click means: the button and not the words in it, the icon and not one of its lines. */
export function targetOf(e: Element | null): Element | null {
  const x = e?.closest("[data-id]") ?? null, whole = x?.closest("button[data-id], a[data-id], [role=button][data-id], svg[data-id]");
  if (!whole || boxOf(whole).h > 64) return x;
  return whole.tagName.toLowerCase() === "svg" ? targetOf(whole.parentElement?.closest("button, a, [role=button]") ?? null) ?? whole : whole;
}
const tag = (e: Element) => e.tagName.toLowerCase(), SHOWN = new Set(["img", "svg", "video", "canvas", "picture", "input", "textarea", "select", "button", "hr"]);
/** Words of its own, a picture or a field: something to read, not a box around other things. */
const says = (e: Element) => SHOWN.has(tag(e)) || !!e.closest("svg") || [...e.childNodes].some(n => n.nodeType === 3 && /\S/.test(n.nodeValue!));
/** How much of its own background shows, from 0 to 1. */
function filled(e: Element): number { const s = getComputedStyle(e); if (s.backgroundImage !== "none") return 1; const c = s.backgroundColor; if (c === "transparent") return 0; const a = /^rgba\(.*,\s*([\d.]+)\)$|\/\s*([\d.]+)\)$/.exec(c); return a ? Number(a[1] ?? a[2]) : 1; }
const off = (r: Box, x: number, y: number) => Math.hypot(Math.max(r.x - x, 0, x - r.x - r.w), Math.max(r.y - y, 0, y - r.y - r.h));
/**
 * What is under a point: what you see there, not the box around it. A layer over the whole board, such as the dimming behind
 * a dialog, lets the click through, and so does a clear one, such as a link stretched over a card. In the gap between two
 * things, one that is no farther than `near` counts as pointed at.
 */
export function under(doc: Document | null, x: number, y: number, b: { w: number; h: number }, near = 0): Element | null {
  const every = doc?.elementsFromPoint(x, y).filter(e => e.closest("[data-id]")) ?? [], end = every.findIndex(e => covers(e, b) && filled(e) === 1), all = end < 0 ? every : every.slice(0, end + 1);
  const parts = all.filter(e => !covers(e, b)), here = parts.filter(e => off(boxOf(e), x, y) <= 1), top = parts[0] ?? all[0]; if (!top) return null;
  const seen = here.find(e => says(e) || filled(e) > 0); let to = seen && !seen.contains(top) && !(says(top) && here.includes(top)) ? seen : top;
  if (near && !says(to)) {
    let least = near; const box = to;
    for (const e of box.children) { if (!e.hasAttribute("data-id") || covers(e, b)) continue; const r = boxOf(e), d = r.w && r.h ? off(r, x, y) : 0; if (d > 0 && d <= least) { least = d; to = e; } }
  }
  return targetOf(to);
}
/** Whether something to read is at a point, so that a label can stay clear of it. */
export const busyAt = (doc: Document | null, x: number, y: number) => { const e = doc?.elementFromPoint(x, y); return !!e && says(e); };
export const covers = (e: Element, b: { w: number; h: number }) => { const r = boxOf(e); return r.w * r.h > b.w * b.h * .9; };
/** Named after what lies wholly inside it. */
export function areaName(doc: Document | null, a: Box): string {
  const inside = [...(doc?.querySelectorAll("[data-id]") ?? [])].filter(e => { const r = boxOf(e); return r.w > 0 && r.x >= a.x - 2 && r.y >= a.y - 2 && r.x + r.w <= a.x + a.w + 2 && r.y + r.h <= a.y + a.h + 2; });
  let top = inside.filter(e => !inside.some(o => o !== e && o.contains(e)));
  while (top.length === 1 && !KIND[tag(top[0]!)]) { const kids = [...top[0]!.children].filter(c => c.hasAttribute("data-id") && boxOf(c).w > 0); if (!kids.length) break; top = kids; }
  const names = [...new Set(top.map(elementName))].filter(n => n !== "Box");
  return !names.length ? "This area" : names.length === 1 ? names[0]! : names.length === 2 ? `${names[0]} and ${names[1]}` : `${names[0]} and ${names.length - 1} more`;
}
/** How each element looks by itself: its tag, attributes and own words, without what is inside it. */
export type Look = Map<string, { own: string; up: string | null }>;
export const lookOf = (doc: Document): Look => new Map([...doc.querySelectorAll("[data-id]")].map(e => [e.getAttribute("data-id")!, {
  own: `${e.tagName}${[...e.attributes].map(a => `${a.name}=${a.value}`).join("\n")}\n${[...e.childNodes].map(n => (n.nodeType === 3 ? n.nodeValue : (n as Element).hasAttribute?.("data-id") ? "" : (n as Element).outerHTML ?? "")).join(" ").replace(/\s+/g, " ").trim()}`,
  up: e.parentElement?.closest("[data-id]")?.getAttribute("data-id") ?? null,
}]));
/** The elements to point at in each of two versions of a board, inside `within` if only that is in question. */
export function differs(a: Look, b: Look, within: string | null): [string[], string[]] {
  const inside = (l: Look, id: string) => { if (!within) return true; for (let x: string | null = id; x; x = l.get(x)?.up ?? null) if (x === within) return true; return false; };
  const side = (x: Look, y: Look) => {
    const out = new Set<string>();
    for (const [id, e] of x) if (inside(x, id)) { const o = y.get(id); if (o ? o.own !== e.own : !e.up || y.has(e.up)) out.add(id); }
    if (!out.size) for (const [id, e] of y) if (inside(y, id) && !x.has(id)) { let up = e.up; while (up && !x.has(up)) up = y.get(up)?.up ?? null; if (up) out.add(up); } // Only something missing here: point at where it would be.
    return out.size ? [...out] : within && x.has(within) ? [within] : [];
  };
  return [side(a, b), side(b, a)];
}
const FIELD = /^(text|search|email|tel|url|number|submit|button|reset|date|time|month|week|datetime-local)$/;
let dab: CanvasRenderingContext2D | null = null;
/** Any colour a style can name, as what is painted. */
function paint(c: string): Paint { dab ??= new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true }) as unknown as CanvasRenderingContext2D; dab.clearRect(0, 0, 1, 1); dab.fillStyle = c; dab.fillRect(0, 0, 1, 1); return [...dab.getImageData(0, 0, 1, 1).data] as Paint; }
/** One version of an element, or of the whole board for null, as it is seen. `alone`: the versions differ in it and nowhere else. */
export function seenIn(doc: Document, id: string | null, alone: boolean): Seen | null {
  const e = id === null ? doc.body : find(doc, id); if (!e) return null; const s = getComputedStyle(e); if ((!e.getClientRects().length && s.display !== "contents") || s.visibility === "hidden") return null;
  const lines = tidy((e as HTMLElement).innerText ?? ""); for (const f of [e, ...e.querySelectorAll("input, textarea")]) if (f.matches("textarea") || (f.matches("input") && FIELD.test((f as HTMLInputElement).type))) lines.push(...tidy((f as HTMLInputElement).value || (f as HTMLInputElement).placeholder));
  return { kind: id === null ? "part" : kindOf(tag(e), e.getAttribute("role"), lines.length > 0 && !e.querySelector("[data-id]")), lines, look: alone ? { back: s.backgroundImage === "none" ? paint(s.backgroundColor) : null, ink: paint(s.color), font: parseFloat(s.fontSize), box: boxOf(e) } : null };
}
export const find = (doc: Document | null, id: string): Element | null => doc?.querySelector(`[data-id="${CSS.escape(id)}"]`) ?? null;
/** What of it is on the board, in whole pixels, as a comment on an area has it. */
export function within(r: Box, b: { w: number; h: number }): Box { const x = Math.min(b.w - 1, Math.max(0, Math.round(r.x))), y = Math.min(b.h - 1, Math.max(0, Math.round(r.y))); return { x, y, w: Math.max(1, Math.min(b.w - x, Math.round(r.w))), h: Math.max(1, Math.min(b.h - y, Math.round(r.h))) }; }
export function boxOf(e: Element): Box { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }

export type App = { v: View; /** The same as soon as anything you did is in it, for what goes on after that. */ now: () => View; route: Route; go: (r: Partial<Route>, replace?: boolean) => void; /** `said` is what the page says when it worked. A decision can be undone from there. */ act: (path: string, body: object, said?: string | ((r: any) => string), /** Gives its own answer to a refusal, and then returns true. */ refused?: (e: Error & { taken?: boolean }) => boolean) => Promise<boolean>; say: Say; undo: (id?: number) => void; /** What isn’t sent yet, for the corner. */ offerSend: (u: Unsent | null) => void };
/** Says something in the corner. What it is about can be taken back from there: a decision, by its number, or something only this page knows of. */
export type Say = (text: string, undo?: number | (() => void), /** Also while the Mac is away. */ always?: boolean) => void;
/** Shows a board, or all of them for null, unless it is what you are looking at. */
export function show(go: App["go"], ref: string, board: string | null) { const to = { ...HOME, ref, board }; if (urlOf(readRoute()) !== urlOf(to)) go(to); }
export const Ctx = createContext<App>(null!);

/** With a finger nobody clicks. What the page says about it, there and with a mouse. */
export const TOUCH = typeof matchMedia === "function" && matchMedia("(hover: none) and (pointer: coarse)").matches;
export const Tap = TOUCH ? "Tap" : "Click";
