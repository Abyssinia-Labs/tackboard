/** From the design to the real page: what is being built, what is there, and what can be built next. Pure, so it is tested without a browser. */
import { createContext } from "preact";
import type { CalledOff } from "../store";
import { again } from "./came";
import { type Board, type Comment, type Line, type Sessions, type View, DRAWING, count, defaultTo, fateOf, kindsOf, nameOf, reachLine, reachOf, reachable, when } from "./lib";

export type Page = View["pages"][number];
/** What is shown in a board's place: how it was drawn, or how it was built. */
export type Face = "design" | "built";
/** For the pictures of all boards: which face, the ones picked while they are handed over or commented on, and how those were that an answer changed. */
export type Look = { face: Face; picked: ReadonlySet<string> | null; /** What picking is for. */ verb: string; flip: (slug: string) => void; was: ReadonlyMap<number, string>; before: boolean };
export const LookCtx = createContext<Look>({ face: "design", picked: null, verb: "", flip: () => {}, was: new Map(), before: false });

type Pages = Pick<View, "pages">;
export const pageOf = (v: Pages, b: { id: number } | null): Page | null => (b && v.pages.find(p => p.board_id === b.id)) ?? null;
export const pictureOf = (p: Page | null) => (p?.image ? `/image/${p.image}${again(p.image)}` : null);
/** An agent is on it, or gets it when it next looks. Once that agent is gone it isn't, and the board is offered again. */
export const building = (v: Sessions, p: Page, at = Date.now()): boolean => (p.state === "sent" || p.state === "working") && !fateOf({ state: p.state, handed_at: p.handed_at, maybe: p.maybe }, v.sessions.find(s => s.id === p.to_session), at).stuck;
/** It needs the person. */
export const turn = (p: Page | null): p is Page => p?.state === "asked" || (p?.state === "built" && !!p.image);

/** What the list says about it when nothing there needs the person. */
export type Made = "sent" | "building" | "unbuilt" | "made";
export function madeOf(v: Sessions, p: Page | null, at = Date.now()): Made | null {
  if (!p) return null; if (building(v, p, at)) return p.state === "sent" && p.handed_at === null && p.talk.every(m => m.before) ? "sent" : "building";
  if (p.state === "sent" || p.state === "working") return "unbuilt";
  return p.state === "out" ? (p.now ? null : "unbuilt") : p.now ? "made" : "unbuilt";
}
/** Who is building and how many are to go, once somebody has begun. */
export function crewAt(v: Pick<View, "pages" | "sessions">, at = Date.now()): Line | null {
  const on = v.pages.filter(p => building(v, p, at)), first = on.find(p => p.handed_at !== null); return first ? { who: nameOf(v, first.to_session), kinds: kindsOf(v, [first.to_session]), when: `Building, ${on.length} to go` } : null;
}

export type Offer = { text: string; boards: string[] };
/**
 * What can be handed over once nothing is left to look at or answer: at first every board, later what changed since, or what
 * was left out. Null while an agent still draws, changes or builds something, because then it isn't settled yet.
 */
export function offer(v: Pick<View, "boards" | "pages" | "comments" | "sessions">, at = Date.now()): Offer | null {
  const at_ = new Map(v.pages.map(p => [p.board_id, p])), busy = (c: Comment) => (c.state === "sent" || c.state === "working") && !fateOf(c, v.sessions.find(s => s.id === c.to_session), at).stuck;
  if (!v.boards.length || v.pages.some(p => building(v, p, at) || turn(p)) || v.comments.some(c => c.state === "waiting" || c.state === "asked" || c.state === "done" || busy(c)) || v.boards.some(b => b.by && b.seen < b.rev && at - b.at < DRAWING)) return null;
  const left = v.boards.filter(b => { const p = at_.get(b.id); return !p || madeOf(v, p, at) === "unbuilt"; }), out = v.boards.filter(b => at_.get(b.id)?.state === "out"), all = left.length ? left : out; if (!all.length) return null;
  const n = all.length, text = !v.pages.length ? "Ready to build" : all.every(b => at_.get(b.id)?.image) ? `Build ${count(n, "change")}` : `Build ${n} more`; return { text, boards: all.map(b => b.slug) };
}
/** Every board that is to be built is, and is as it was drawn. */
export const allBuilt = (v: Pick<View, "boards" | "pages" | "sessions">) => v.pages.length > 0 && v.boards.every(b => { const p = pageOf(v, b); return !!p && (p.state === "out" || p.state === "kept") && p.now; }) && v.pages.some(p => p.image);

/** Which face a board opens with: the one that what needs the person is about. A design that has moved on shows itself. */
export function faceOf(p: Page | null, pick: boolean, first: Comment | undefined): Face {
  if (!p?.image || pick) return "design"; if (first) return first.built ? "built" : "design";
  return p.state === "built" || p.now ? "built" : "design";
}
/** Every board at once: the built ones, unless the design has moved on since. */
export const facesOf = (v: Pick<View, "pages" | "sessions">): Face => (v.pages.some(p => p.image) && !v.pages.some(p => p.image && madeOf(v, p) === "unbuilt") ? "built" : "design");
/** The line under all boards. */
export function barLine(v: Pick<View, "boards" | "pages" | "sessions">, face: Face): string {
  const with_ = v.boards.flatMap(b => pageOf(v, b) ?? []).filter(p => p.image), n = with_.length, of = v.boards.length;
  if (face === "design") return with_.some(p => madeOf(v, p) === "unbuilt") ? "Every board as it is drawn now" : "Every board as it was drawn";
  if (n < of) return `${n} of ${of} ${n === 1 ? "is" : "are"} built. The others show the design`;
  return `Every page as it was built, ${takenAt(Math.max(...with_.map(p => p.built_at ?? 0)))}`;
}
/** When a picture was taken, inside a sentence. */
export function takenAt(at: number): string { const said = when(at); return /^\d{1,2}[:.]/.test(said) ? `today at ${said}` : said.replace(/^Y/, "y"); }
/** What you are looking at: its name, and the rest of the sentence. `small` is for a small window. */
export function faceLine(v: Pick<View, "sessions">, face: Face, b: Pick<Board, "by">, p: Page, small = false): [string, string] {
  const by = b.by ? ` ${nameOf(v, b.by)} drew` : "";
  if (face === "design") return ["The design", small ? by : `${by}${p.now ? ", before it was built" : ", changed since it was built"}`];
  const who = p.to_session ? ` ${nameOf(v, p.to_session)} took` : "", at = p.built_at === null ? "" : takenAt(p.built_at);
  if (small) return p.sample ? ["The built page", " with sample data"] : ["The built page,", ` a picture${at ? ` from ${at.replace(/ at .*/, "")}` : ""}`];
  const shot = `picture${who}${at ? ` ${at}` : ""}`; return p.sample ? ["The built page", ` with sample data. A ${shot}`] : ["The built page,", ` a ${shot}`];
}
const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
/** What comes before the list. `found`: what comparing the pictures gave besides the agent's own list; null when they can't be compared, undefined when they weren't (yet). */
export function differLine(own: number, found: number | null | undefined): string {
  const n = own + (found ?? 0); if (n) return `${WORDS[n] ?? n} ${n === 1 ? "thing differs" : "things differ"} from the design:`;
  return found === 0 ? "It looks the same as the design." : "It says nothing differs from the design.";
}

/** The other Mac that a page runs on, when its address only leads somewhere there. */
export function runsOn(v: Pick<View, "sessions">, p: Pick<Page, "url" | "to_session">): string | null {
  if (!p.url || !URL.canParse(p.url) || !/^(localhost|.+\.localhost|127(\.\d+){3}|0\.0\.0\.0|\[::1?\])$/.test(new URL(p.url).hostname)) return null; return v.sessions.find(s => s.id === p.to_session)?.mac?.name ?? null;
}
/** Who a remark about a built page goes to: whoever built it, as long as it's there. */
export const builderOf = (v: Sessions, p: Page, b: Pick<Board, "by">): number | null => (reachOf(v.sessions.find(s => s.id === p.to_session)) === "gone" ? defaultTo(v, b) : p.to_session);
/** Whoever drew most of the boards. */
function drewMost(v: Pick<View, "boards">): number | null { const n = new Map<number, number>(); for (const b of v.boards) if (b.by) n.set(b.by, (n.get(b.by) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null; }
/** Who gets a comment on all boards unless the person says otherwise. */
export const toAll = (v: Pick<View, "boards" | "sessions">) => defaultTo(v, { by: drewMost(v) });
/** Who gets the build unless the person says otherwise: whoever built before, else whoever drew most of it. */
export function toBuildIt(v: Pick<View, "boards" | "pages" | "sessions">): number | null {
  const last = [...v.pages].sort((a, b) => b.updated - a.updated).find(p => p.to_session)?.to_session ?? null; return defaultTo(v, { by: last ?? drewMost(v) });
}
/** What is said about them before the design is sent. */
export function buildLine(v: Pick<View, "boards" | "sessions" | "project">, to: number | null): string {
  const s = v.sessions.find(s => s.id === to); if (!s) return reachable(v).length ? "Choose who builds this." : "No agent is here to build this. Ask one to open this design, then send it.";
  const drew = v.boards.some(b => b.by === to), wait = reachLine(v, to); if (wait) return `${drew ? "It drew this. " : ""}${wait}`;
  const own = s.folder && v.project.root.split("/").pop() === s.folder, where = s.folder ? (own ? `in ${v.project.name}’s folder` : `in the folder “${s.folder}”`) : "here"; return `${drew ? "It drew this, and it" : "It"} is ${where} now.`;
}
/** How many boards were handed over and aren't built yet. */
export const stillToBuild = (v: Pick<View, "pages">) => v.pages.filter(p => p.build_id !== null && (p.state === "sent" || p.state === "working" || p.state === "asked")).length;
/** What is said once that was taken back. */
export const offLine = (o: Pick<CalledOff, "boards" | "told" | "stays">) => `${count(o.boards, "board is", "boards are")} taken back.${o.told ? " The agent is told to stop." : ""}${o.stays ? " What is built stays." : ""}`;
