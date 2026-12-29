/** Handing a design over to be built. It opens where its button is, and the boards beside it show which go along. */
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { CalledOff, Store } from "../store";
import { type Face, type Page, LookCtx, barLine, buildLine, faceLine, offLine, stillToBuild, toBuildIt } from "./built";
import { openWide, sentWide, writeWide } from "./drafts";
import { ReviewCtx, sendWord } from "./review";
import { keep, recall } from "./keep";
import { type Board, Ctx, api, count, nameOf, reachOf, whoIs } from "./lib";
import { Icon, Key } from "./parts";
import { Agents } from "./talk";
import { may } from "./wire";

type Brief = ReturnType<Store["brief"]>;
const noteAt = (ref: string | null) => `build ${ref}`;
/** What was handed over is taken back: the note is there again for the next time, and this is what the page says. */
export function tookBack(ref: string | null, off: CalledOff): string { if (off.note && !recall(noteAt(ref))) keep(noteAt(ref), off.note); return offLine(off); }
/** Where the design was handed over, for as long as some of it isn't built. */
export function Unbuilt() {
  const { v, route, act } = useContext(Ctx), n = stillToBuild(v); if (!n || !may("stop-build")) return null;
  return <div class="unbuilt"><span>{count(n, "board")} still to build</span><button type="button" class="btn quiet" onClick={() => void act("stop-build", { design: route.ref }, (r: CalledOff) => tookBack(route.ref, r))}>Take back</button></div>;
}
export function Give({ close }: { close: () => void }) {
  const { v, route, act } = useContext(Ctx), { picked } = useContext(LookCtx), kept = noteAt(route.ref), field = useRef<HTMLTextAreaElement>(null);
  const [note, setNote] = useState(() => recall(kept) ?? ""), [to, setTo] = useState(() => toBuildIt(v)), [menu, setMenu] = useState(false), [brief, setBrief] = useState<Brief | null>(null), [busy, hold] = useState(false);
  useLayoutEffect(() => field.current?.focus({ preventScroll: true }), []);
  useEffect(() => { let on = true; void api<Brief>(`brief?ref=${encodeURIComponent(route.ref!)}`).then(b => on && setBrief(b), () => {}); return () => { on = false; }; }, []);
  const boards = v.boards.filter(b => picked?.has(b.slug)).map(b => b.slug), n = boards.length, settled = brief?.settled.filter(c => c.boards.some(b => boards.includes(b))).length ?? 0, acts = !!brief?.acts.some(b => boards.includes(b));
  const who = whoIs(v, to), here = reachOf(v.sessions.find(s => s.id === to)) !== "gone", ready = n > 0 && here && !busy;
  const send = async () => { if (!ready) return; hold(true); if (await act("build", { design: route.ref, boards, to, note }, `Sent ${count(n, "board")} to ${nameOf(v, to)}.`)) { keep(kept, null); close(); } else hold(false); };
  return <form class="give" aria-label="Build this design" onSubmit={e => { e.preventDefault(); void send(); }}>
    <h2>{!n ? "Pick a board to build" : `Build ${n === v.boards.length && n > 1 ? `all ${n} boards` : count(n, "board")}`}</h2>
    <textarea ref={field} aria-label="Anything it should know" placeholder="Anything it should know? For example where the page goes, or what can wait." value={note} onInput={e => { setNote(e.currentTarget.value); keep(kept, e.currentTarget.value.trim() ? e.currentTarget.value : null); }}
      onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); void send(); } }} />
    {(acts || settled > 0) && <p class="goes">It also gets {acts && <><b>how the boards behave</b> when you use them</>}{acts && settled > 0 && ", and "}{settled > 0 && <b>{settled === 1 ? "the comment you settled" : `the ${settled} comments you settled`}</b>}.</p>}
    <div class="whom"><button type="button" data-opens class="to" aria-expanded={menu} aria-label={`Who builds it: ${here ? [who.agent, who.which].filter(Boolean).join(", ") : "nobody yet"}`} onClick={() => setMenu(!menu)}><span><strong>{here ? who.agent : "Choose who builds it"}</strong>{here && who.which && ` ${who.which}`}</span><Icon i="down" s={15} /></button>
      <p class="reach" role="status">{buildLine(v, here ? to : null)}</p>{menu && <Agents to={to} close={() => setMenu(false)} pick={id => { if (id) setTo(id); setMenu(false); }} />}</div>
    <div class="end"><button type="button" class="btn quiet" onClick={close}>Cancel</button><button class="btn main" disabled={!ready}>Send <Key>⏎</Key></button></div>
  </form>;
}

/** Says something once about all boards, or about those that stay ticked beside it. It joins the review like any other. */
export function GiveAll({ close, add }: { close: () => void; add: () => void }) {
  const { v, route, act } = useContext(Ctx), { picked } = useContext(LookCtx), { n: all, kept, send } = useContext(ReviewCtx), ref = route.ref!, w = openWide(ref) ?? { text: "", left: [] }, field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => { const e = field.current!; e.focus({ preventScroll: true }); e.setSelectionRange(e.value.length, e.value.length); }, [w.edit]);
  const n = v.boards.filter(b => picked?.has(b.slug)).length, ready = n > 0 && !!w.text.trim(), c = v.comments.find(c => c.id === w.edit);
  return <form class="give" aria-label="Comment on several boards" onSubmit={e => { e.preventDefault(); if (ready) add(); }}>
    <h2>{!n ? "Pick a board to comment on" : `Comment on ${n === v.boards.length ? `all ${n} boards` : count(n, "board")}`}</h2>
    <textarea ref={field} aria-label="Your comment" placeholder="What should change?" value={w.text} onInput={e => writeWide(ref, { ...w, text: e.currentTarget.value })} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.isComposing) { e.preventDefault(); if (ready) add(); } }} />
    <div class="end">{c ? <><button type="button" class="btn quiet" onClick={() => { sentWide(ref); void act("draft", { id: c.id, delete: true }, "Your comment is deleted."); }}>Delete</button>{!c.reply && <button type="button" class="btn quiet" onClick={() => { add(); void act("draft", { id: c.id, note: c.state !== "note" }, c.state === "note" ? "It goes to the agent with the rest." : "This one stays with you, as a note."); }}>{c.state === "note" ? "For the agent" : "Just for me"}</button>}</>
      : <button type="button" class="btn quiet" disabled={!all || (!n && !!w.text.trim())} onClick={() => void send()}>{sendWord({ n: all, kept })} <Key>⌘ ⏎</Key></button>}<span class="grow" /><button type="button" class="btn quiet" onClick={close}>Cancel</button><button class="btn main" disabled={!ready}>{c ? "Save" : "Add"} <Key>⏎</Key></button></div>
  </form>;
}

/** Which of the two you see, whose it is and when it was made. */
export function Says({ face, b, page, small }: { face: Face; b: Board; page: Page; small?: boolean }) { const { v } = useContext(Ctx), [name, rest] = faceLine(v, face, b, page, small); return <><b>{name}</b>{rest}</>; }
/** Design or built, always in the same place. B goes to the other one. Where there is room for both, they can stand side by side. */
export function Look({ face, set, can = true, keyed = true, both, all }: { face: Face; set: (f: Face | "both") => void; /** Whether both show now. Undefined where there is no room for that. */ both?: boolean; /** It is about every board. */ all?: boolean; /** There is a picture of the built page. */ can?: boolean; /** B does this, and nothing else here. */ keyed?: boolean }) {
  const one = (f: Face, name: string, more = "") => <button type="button" aria-label={name + more} aria-pressed={!both && face === f} disabled={!can && f === "built"} onClick={() => set(f)}><em>{name}{more && <em class="long">{more}</em>}</em> {can && keyed && face !== f && <Key>B</Key>}</button>;
  return <div class="seg look" role="group" aria-label="What you see">{both !== undefined && <button type="button" aria-pressed={both} onClick={() => set("both")}>Both</button>}{one("design", "Design")}{one("built", "Built", all ? " pages" : " page")}</div>;
}
/** The line under all boards: how they are shown once one of them is built, and a comment on all of them. */
export function Bar({ look, ask, left, width }: { look: { face: Face; set: (f: Face | "both") => void; keyed: boolean } | null; ask: (() => void) | null; left: number; width: number }) {
  const { v } = useContext(Ctx);
  return <div class="strip" style={{ left, width }}>{look && <Look {...look} all />}{ask && <button type="button" class="btn all" onClick={ask}><Icon i="talk" /><span>Comment on all<span class="wide"> boards</span></span> <Key>C</Key></button>}<p role="status">{look && barLine(v, look.face)}</p><button type="button" class="ask" data-opens aria-label="Show the keys" title="Show the keys (?)" onClick={() => dispatchEvent(new Event("keys"))}>?</button></div>;
}
