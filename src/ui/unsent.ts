/** The reply or edit you are writing under a comment. It is kept outside the comments, which are drawn anew elsewhere when the sidebar opens or closes, and it outlives a reload. */
import { useLayoutEffect, useState } from "preact/hooks";
import type { Comment } from "./lib";
import { keep, recall } from "./keep";

export type Unsent = { mode: "reply" | "edit"; text: string; /** Just opened, so its field takes the focus. */ fresh: boolean; /** Closed, but kept. */ shut?: boolean; /** It was an edit until an agent got the comment. */ late?: boolean };
export type Of = Pick<Comment, "id" | "at" | "state" | "msgs" | "edits">;
/** The time is part of it, because the number of a deleted comment is used again. */
const all = new Map<string, Unsent | null>(), keyOf = (c: Of) => `words ${c.id} ${c.at}`;
const REPLY = ["asked", "done", "sent", "working"], fits = (c: Of, mode: Unsent["mode"]) => (mode === "edit" ? c.edits !== null : REPLY.includes(c.state)), before = (c: Of) => c.msgs[c.edits ?? 0]?.text ?? "";
function get(c: Of): Unsent | null {
  const key = keyOf(c), hit = all.get(key); if (hit !== undefined) return hit; let u: Unsent | null = null;
  try { const x = JSON.parse(recall(key) ?? "null"); if (typeof x?.text === "string" && (x.mode === "reply" || x.mode === "edit")) u = { ...x, fresh: false }; } catch {} all.set(key, u); return u;
}
function put(c: Of, u: Unsent | null) { all.set(keyOf(c), u); keep(keyOf(c), u?.text.trim() ? JSON.stringify(u) : null); }

/** What is being written changed somewhere else on the page. */
const draws = new Set<() => void>();
export const redraw = () => { for (const d of draws) d(); };
export function useRedraw() { const [, draw] = useState(0); useLayoutEffect(() => { const f = () => draw(x => x + 1); draws.add(f); return () => { draws.delete(f); }; }, []); }

/** What you are writing under this comment. An edit that comes too late, because an agent has the comment by now, goes on as something you add. */
export function unsent(c: Of): Unsent | null {
  const u = get(c); if (!u || u.shut) return null; if (fits(c, u.mode)) return u;
  if (u.mode === "edit" && fits(c, "reply") && c.msgs.every(m => m.text !== u.text.trim())) { put(c, Object.assign(u, { mode: "reply", late: true })); return u; }
  return null;
}
/** Opens a reply or an edit, with what you had written there before if you closed it, or `text`. Null: it was sent. */
export function write(c: Of, mode: Unsent["mode"] | null, text?: string) {
  const was = get(c); put(c, !mode ? null : text === undefined && was?.shut && was.mode === mode ? { ...was, shut: false, fresh: true } : { mode, text: text ?? (mode === "edit" ? before(c) : ""), fresh: true }); redraw();
}
/** `shows`: it is written on the board, which is drawn from here. */
export function type(c: Of, text: string, shows = false) { const u = get(c); if (u) { u.text = text; put(c, u); if (shows) redraw(); } }
/** Closes it. What was put away, or null when there was nothing worth keeping. */
export function shut(c: Of): Unsent | null {
  const u = get(c), kept = !!u && u.text.trim() !== "" && !(u.mode === "edit" && u.text.trim() === before(c)); put(c, kept ? { ...u, shut: true } : null); redraw(); return kept ? u : null;
}
/** It was changed, and that wasn't saved yet. */
export const edited = (c: Of) => { const u = unsent(c); return u?.mode === "edit" && u.text.trim() !== "" && u.text.trim() !== before(c) ? u.text.trim() : null; };
export function reopen(c: Of, u: Unsent) { put(c, { ...u, shut: false, fresh: true }); redraw(); }
export function useUnsent(c: Of): [Unsent["mode"] | null, (mode: Unsent["mode"] | null) => void] { useRedraw(); return [unsent(c)?.mode ?? null, mode => write(c, mode)]; }
/** Forgets what is in memory, as a reload does. */
export const reloaded = () => all.clear();
