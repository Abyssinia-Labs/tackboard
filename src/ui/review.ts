/** Your review: every comment you wrote on this design and haven't sent. It goes out together. Pure, but for what the page hands around, so it is tested without a browser. */
import { createContext } from "preact";
import { wordsFor } from "../steps";
import { type Page, builderOf, toAll } from "./built";
import { keep, recall } from "./keep";
import { type Board, type Comment, type Line, type Sessions, type View, agentName, asleepOn, count, defaultTo, fateOf, kindsOf, nameOf, reachOf } from "./lib";

type Of = Pick<View, "version" | "open" | "comments">;
/** What waits to be sent, as the boards are listed: first what is about all of them. */
export function toSend(v: Of & Pick<View, "boards">): Comment[] {
  if (v.version !== v.open) return []; const at = new Map(v.boards.map((b, i) => [b.id, i])), place = (c: Comment) => at.get(c.board_id) ?? -1;
  return v.comments.filter((c: Comment) => c.state === "waiting" && !c.going && (c.boards ? c.boards.length > 0 : at.has(c.board_id))).sort((a, b) => place(a) - place(b) || a.n - b.n);
}
/** Your words in a line of the list: what you say back once something was changed, and otherwise what you asked for. */
export const yourWords = (c: Pick<Comment, "msgs" | "reply">): string => (c.reply ? c.msgs.findLast(m => m.who === "you") : c.msgs[0])?.text ?? "";

const here = (v: Sessions, id: number | null, at: number) => id !== null && reachOf(v.sessions.find(s => s.id === id), at) !== "gone";
/**
 * Who gets a comment: the one you picked for the whole review, else whoever has it already, else whoever drew the board or built
 * the page. Somebody who left is never it. Null: nobody is here.
 */
export function aimOf(v: Pick<View, "boards" | "pages" | "sessions">, c: Pick<Comment, "to_session" | "board_id" | "boards" | "built">, picked: number | null, at = Date.now()): number | null {
  if (here(v, picked, at)) return picked; if (here(v, c.to_session, at)) return c.to_session; if (c.boards) return toAll(v);
  const b: Pick<Board, "by"> = v.boards.find(b => b.id === c.board_id) ?? { by: null }, page: Page | undefined = c.built ? v.pages.find(p => p.board_id === c.board_id) : undefined;
  return page ? builderOf(v, page, b) : defaultTo(v, b, at);
}
/** "Claude Code", "Claude Code and Codex" or "3 agents". Null when it is nobody. */
export function namesOf(v: Sessions, ids: (number | null)[]): string | null {
  const all = [...new Set(ids.filter(id => id !== null))], names = all.map(id => nameOf(v, id, all)); return !all.length ? null : all.length > 2 ? `${all.length} agents` : names.join(" and ");
}
/** The other Mac all of it goes to, for the line that says who gets it. */
export function farOf(v: Sessions, ids: (number | null)[]): string | null { const at = new Set(ids.map(id => v.sessions.find(s => s.id === id)?.mac?.name ?? null)); return at.size === 1 ? [...at][0]! : null; }
/** Said above Send while a Mac that gets some of it is asleep. */
export function waitLine(v: Sessions, ids: (number | null)[]): string | null {
  const off = [...new Set(ids.flatMap(id => asleepOn(v.sessions.find(s => s.id === id)) ?? []))]; if (!off.length) return null; const all = ids.every(id => asleepOn(v.sessions.find(s => s.id === id)));
  return `${off.join(" and ")} ${off.length > 1 ? "are" : "is"} asleep. ${!all ? "Some of them wait" : ids.length === 1 ? "Your comment waits" : "They wait"} for ${off.length > 1 ? "them" : "it"}, or you pick an agent here.`;
}
/** Why an agent is in the list of those who can get it. */
export function drewLine(v: Pick<View, "boards">, id: number): string | null {
  const drew = v.boards.filter(b => b.by === id).length; return !drew ? null : drew === v.boards.length ? (drew === 1 ? "Drew this board" : "Drew these boards") : `Drew ${drew} of ${v.boards.length} boards`;
}

/** What stays with you until you send it, and then where it is. */
export function sentLine(v: Pick<View, "comments" | "sessions" | "progress">, at = Date.now()): Line | null {
  const all = v.progress.filter(p => !fateOf({ state: "working", handed_at: null }, v.sessions.find(s => s.id === p.session), at).stuck); if (!all.length) return null;
  const done = all.reduce((a, p) => a + p.done, 0), of = all.reduce((a, p) => a + p.of, 0), theirs = v.comments.filter(c => all.some(p => p.session === c.to_session) && (c.state === "sent" || c.state === "working"));
  const who = all.length > 1 ? `${all.length} agents` : agentName(v.sessions.find(s => s.id === all[0]!.session)?.harness ?? "agent");
  return { who, kinds: kindsOf(v, all.map(p => p.session)), when: done || theirs.some(c => c.state === "working") || !theirs.length ? `${done} of ${of} done` : theirs.some(c => c.handed_at !== null) ? "Reading" : "Not read yet" };
}
/** Instead of "Nothing needs you", while an agent is at what you sent. */
export const heldBy = (v: Pick<View, "comments" | "sessions" | "progress">): string | null => { const l = sentLine(v); return l && `${l.who} ${/^\d/.test(l.who) ? "have" : "has"} your comments`; };

/** All of it as words, for an agent that isn't connected. */
export function asText(v: Pick<View, "boards" | "project" | "design">, cs: Pick<Comment, "board_id" | "boards" | "built" | "el" | "rect" | "label" | "trail" | "msgs" | "reply" | "n">[]): string {
  const ref = `${v.project.slug}/${v.design.slug}`, one = (c: (typeof cs)[number]) => {
    const words = yourWords(c), on = (id: number) => v.boards.find(b => b.id === id); if (c.boards) { const some = c.label !== "All boards"; return `${c.n}. ${some ? `Boards ${c.boards.flatMap(b => on(b.id)?.slug ?? []).join(", ")}` : "All boards"}: ${words}`; }
    const b = on(c.board_id), r = c.rect, where = c.built ? `the built page, ${c.label}` : c.el ? `element ${c.el} (${c.label})` : r ? `${c.label}, the area x ${r.x}, y ${r.y}, ${r.w}×${r.h}` : c.label;
    return `${c.n}. Board ${b?.slug ?? "?"}, ${where}, revision ${b?.rev ?? "?"}${c.trail?.steps.length ? `. ${wordsFor(c.trail.steps, 40)}` : ""}: ${words}`;
  };
  return `${count(cs.length, "comment")} on ${v.design.name}, Tackboard design ${ref}:\n${cs.map(one).join("\n")}`;
}

/** Who you picked for the whole review. It counts until that is sent, also after a reload. */
const key = (ref: string) => `review to ${ref}`;
export const pickedFor = (ref: string): number | null => Number(recall(key(ref))) || null;
export const pickFor = (ref: string, to: number | null) => keep(key(ref), to === null ? null : String(to));

export type Review = {
  /** How many there are to send, with the words you are writing. */ n: number; /** The same without them. */ kept: number;
  /** Everything goes out, also what you are writing. */ send: () => Promise<void>; /** Shows a comment where it is: open to be changed until it is sent. */ open: (c: Comment) => void;
  /** The one that is open. */ on: number | null; /** The one you wanted to see more of. It is a new one each time. */ wanted: { id: number } | null; to: number | null; pick: (to: number | null) => void;
  /** Who gets each of them, with the words you are writing. */ aims: (number | null)[];
  /** Adds what you are still writing, and gives the design with it. Null: something couldn't be added. */ gather: () => Promise<View | null>;
};
/** The quiet button in a box that you write in: everything goes, also what isn't in this box. */
export const sendWord = (r: Pick<Review, "n" | "kept">): string => (r.n > 1 ? `Send all ${r.n}` : r.kept ? "Send 1" : "Send now");
export const ReviewCtx = createContext<Review>({ n: 0, kept: 0, send: async () => {}, open: () => {}, on: null, wanted: null, to: null, pick: () => {}, aims: [], gather: async () => null });

/** Words in the list beside the board that are part of the review once they are added: what is still wrong with a change or a built page. */
export type Writing = { text: string; /** Who it is said to. */ to: number | null; add: () => Promise<boolean> };
export const writings = new Set<Writing>();
