/** The open board, as large as fits and in the middle of its room. Click anything on it to say what should change; the words go in beside it. */
import type { ComponentChildren } from "preact";
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { PAIR, boardAir, leftOf, placeBeside, placeName, seenAround, spotOf, stripOf } from "./layout";
import type { Page } from "./built";
import { type Board as B, type Box, type Comment, type Variant, Ctx, areaName, boxOf, busyAt, covers, elementName, find, picture, targetOf, under, within } from "./lib";
import { Icon, Img, Key, Live, Pic, Pin } from "./parts";
import { wordsFor, type Step, type Trail } from "../steps";
import { fromPlace, placeOf, spotted, trail as trailFor } from "./hold";
import { ReviewCtx, yourWords, sendWord } from "./review";
import { recall } from "./keep";
import { shut as shutEdit, type as retype, unsent, write as writeEdit } from "./unsent";
import { Says } from "./hand";
import { Nothing, Past, Run, type Using } from "./use";

export type Draft = { board: number; el: string | null; rect: Box | null; name: string; text: string; /** Asked for instead of these two versions. */ instead?: number; /** What was done on the board to get to it. */ steps?: Step[]; /** For what a script made: the way down to it from `el`, and what it was. */ inside?: string; made?: string; /** It was clicked, and did nothing. */ ask?: boolean; /** It is about the built page: what the design has in that place. */ built?: { name: string; el?: string } };
type Picked = Pick<Draft, "el" | "rect" | "name" | "inside" | "made">;
export const trailIn = (d: Draft): Trail | null => (d.steps?.length || d.inside ? { steps: d.steps ?? [], ...(d.inside ? { inside: d.inside, made: d.made ?? "" } : {}) } : null);

type Props = { b: B; k: number; /** Where it stands in its room. */ place: { x: number; y: number }; /** Changes when the page scrolled by itself. */ placed: number; room: number; cs: Comment[]; pick: Variant | null; hash: string; was: string | null; before: boolean; draft: Draft | null; setDraft: (d: Draft) => void; /** Starts a comment, or moves the open one to something else. */ begin: (d: Draft) => void; /** Closes it. What is in it is kept. */ shut: () => void; /** It joins the review. */ add: () => void; /** One that is there already, opened in its place. */ edit: Comment | null; save: (c: Comment) => void; /** The keys that start or move a comment are this board's. */ keys?: boolean; hot: number | null; setHot: (n: number | null) => void; onGone: (ids: number[]) => void; /** The pointer came to the board, or left it. */ onAim: (on: boolean) => void; use: Using; /** The picture of the built page, when that is what shows. */ built: { page: Page } | null; /** That picture, also while it waits behind the design. */ image: string | null; /** What you point at in a list of changes, on what shows here. */ spots: Box[] | null; /** The design stands beside the built page: what to point at there, and how to see it alone. */ twin: { spots: Box[]; alone: () => void } | null };
export function Board({ b, k, place, placed, room, cs, pick, hash, was, before, draft, setDraft, begin, shut, add, edit, save, keys = true, hot, setHot, onGone, onAim, use, built, image, spots, twin }: Props) {
  const { v } = useContext(Ctx), { open } = useContext(ReviewCtx), [doc, setDoc] = useState<Document | null>(null), old = v.version !== v.open, me = useRef<HTMLElement>(null), [laid, lay] = useState(0), [stands, setStands] = useState(0);
  // A board's own fonts can arrive after it does, and then everything on it moves a little.
  useEffect(() => { let on = true; void doc?.fonts.ready.then(() => on && lay(x => x + 1)); return () => { on = false; }; }, [doc]);
  /** Where each comment points, on this board as it is now. Null: the element is gone. */
  const at = useMemo(() => new Map(cs.map(c => [c.id, c.built ? c.rect : !use.settled || !use.here(c) ? undefined : c.rect ?? (doc && c.el ? (e => (e ? boxOf(e) : c.trail?.inside && !c.trail.steps.length ? undefined : null))(spotted(doc, c.el, c.trail?.inside)) : undefined)])), [cs, doc, laid, use.steps, use.settled]);
  useEffect(() => { if (doc) onGone(cs.filter(c => at.get(c.id) === null).map(c => c.id)); }, [at]);
  const spot = draft && (draft.rect ?? (doc && draft.el ? (e => e && boxOf(e))(spotted(doc, draft.el, draft.inside)) : null)), both = !draft && !edit && pick?.el && doc ? find(doc, pick.el) : null;
  /** On the picture there is nothing to point at, so it goes by what the design has in the same place. */
  const start = (d: Picked, ask?: boolean, walked?: boolean) => {
    const to = walked ? setDraft : begin; // The arrow keys only pass by, so what was put away there stays put away.
    // What is written about something is added when you go on to the next. Only what you want instead of two versions goes along: it isn't about this place, but about the choice.
    const same = { board: b.id, text: walked || draft?.instead ? draft?.text ?? "" : "", instead: draft?.instead }; if (!built) return to({ ...same, steps: use.steps, ask: ask ?? (walked ? draft?.ask : undefined), ...d });
    const e = d.el && spotted(doc, d.el, d.inside), r = e ? boxOf(e) : null, whole = !r || covers(e as Element, b);
    to({ ...same, el: null, name: whole && !d.rect ? "The whole page" : d.name, rect: d.rect ?? (whole ? { x: 0, y: 0, w: b.w, h: b.h } : within(r, b)), built: { name: whole && !d.rect ? "The whole page" : d.name, el: d.el ?? undefined } });
  };
  return <main ref={me} class={`stage${b.w * k > room + 1 ? " big" : ""}`} aria-label={b.name} style={{ width: b.w * k, height: b.h * k, marginLeft: place.x, marginTop: place.y }} onPointerEnter={() => onAim(true)} onPointerLeave={() => onAim(false)}>
    <Pic src={picture(b, 640)} alt="" />
    <Live hash={hash} held={use.held} w={b.w} h={b.h} scale={k} onDoc={(d, n) => { setDoc(d); setStands(n); }} />
    {/* It stays in sight until the same picture stands still behind it. */}
    {use.runs && <Run key={use.run} hash={hash} w={b.w} h={b.h} scale={k} name={b.name} steps={use.steps} using={use.using} show={use.using || (use.resume && !!use.held && stands !== use.held.n)} asks={use.asks} on={use.on} left={use.left} />}
    {use.using && use.dead && <Nothing dead={use.dead} k={k} w={b.w * k} h={b.h * k} ask={() => use.comment("pointer")} />}
    {was && before && <div class="before" role="img" aria-label={`${b.name} before the change`}>{use.steps.length ? <Past key={use.run} hash={was} steps={use.steps} name={b.name} w={b.w} h={b.h} scale={k} /> : <Live hash={was} w={b.w} h={b.h} scale={k} onDoc={nothing} />}</div>}
    {/* Always there, so going from one to the other is at once and only what differs moves. */}
    {image && <div class={`real${built ? " on" : ""}`} role="img" aria-label={`${b.name}, as it was built`} aria-hidden={!built}><Img src={image} alt="" /></div>}
    {twin && built && <>
      <div class="cap"><Says face="built" b={b} page={built.page} /></div>
      <div class="twin" style={{ width: b.w * k, height: b.h * k, left: -b.w * k - PAIR }}><div class="cap"><Says face="design" b={b} page={built.page} small /></div><Pic src={picture(b, 640)} alt="" /><Live hash={b.hash} w={b.w} h={b.h} scale={k} onDoc={nothing} />
        <button type="button" aria-label="Show only the design" title="Show only the design (B)" onClick={twin.alone} />{!draft && twin.spots.map((r, i) => <Mark key={i} r={r} k={k} kind="none" hot />)}</div>
    </>}
    {!old && !use.using && <Pointer aim={use.held && stands === use.held.n ? use.aim : null} aimed={use.aimed} b={b} k={k} room={room} doc={doc} draft={draft} keys={keys} pick={start} />}
    {both && !use.using && !built && <Mark r={boxOf(both)} k={k} kind="mine" />}
    {!before && !use.using && cs.filter(c => c !== edit && !!c.built === !!built).map(c => { const r = at.get(c.id), mine = c.state === "done" || c.state === "asked"; return r && <Mark key={c.id} r={r} k={k} wide={b.w} kind={mine ? "mine" : "none"} n={c.n} hot={hot === c.id} over={h => setHot(h ? c.id : null)} open={() => open(c)} />; })}
    {!draft && !edit && spots?.map((r, i) => <Mark key={`spot ${i}`} r={r} k={k} kind="none" hot />)}
    {draft && <>{spot && <Mark r={spot} k={k} kind={draft.rect ? "area" : "mine"} />}<Compose key="new" name={draft.name} steps={draft.steps} text={draft.text} at={`${draft.el} ${draft.rect?.x} ${draft.rect?.y}`} built={!!draft.built} spot={large(spot, k)} hint={draft.built ? "What is off?" : draft.instead ? "What should it be instead?" : draft.ask ? "What should happen?" : "What should change?"} {...{ room, placed, shut }} write={text => setDraft({ ...draft, text })} done={add} stage={() => me.current!} /></>}
    {edit && !draft && <Change key={edit.id} c={edit} spot={at.get(edit.id) ?? null} {...{ k, room, placed, save }} stage={() => me.current!} />}
  </main>;
}

const nothing = () => {};
const large = (r: Box | null | undefined, k: number) => (r ? { x: r.x * k, y: r.y * k, w: r.w * k, h: r.h * k } : null);
function Mark({ r, k, kind, n, hot, over, open, wide }: { /** How wide the board is, so the number at its corner stays with it. */ wide?: number; r: Box; k: number; kind: "mine" | "area" | "none"; n?: number; hot?: boolean; over?: (h: boolean) => void; /** Pressing its number shows the comment. */ open?: () => void }) {
  const p = kind === "area" ? 0 : 5; // The number hangs over the corner by 13, but never further than 6 off the board: past that a small window would cut it off, or scroll.
  const right = wide === undefined ? -13 : Math.max(-13, (r.x + r.w - wide) * k + p - 6), top = Math.max(-13, -r.y * k + p - 6);
  return <div class={`mark ${kind}${hot ? " hot" : ""}`} style={{ left: r.x * k - p, top: r.y * k - p, width: r.w * k + 2 * p, height: r.h * k + 2 * p }}>{n !== undefined && <button type="button" aria-label={`Comment ${n}`} style={{ right, top }} onPointerEnter={() => over?.(true)} onPointerLeave={() => over?.(false)} onClick={open}><Pin n={n} on={kind === "mine"} /></button>}</div>;
}

/** Click an element or drag an area. The arrow keys walk from there: out, in, and to its neighbours. */
function Pointer({ b, k, room, doc, draft, keys, pick, aim, aimed }: { keys: boolean; /** What to start a comment on, coming from using the board. */ aim: Using["aim"]; aimed: () => void; b: B; k: number; room: number; doc: Document | null; draft: Draft | null; pick: (d: Picked, ask?: boolean, walked?: boolean) => void }) {
  const me = useRef<HTMLDivElement>(null), from = useRef<{ x: number; y: number } | null>(null), [over, setOver] = useState<{ e: Element; r: Box; name: string; at: { x: number; y: number } } | null>(null), [area, setArea] = useState<Box | null>(null);
  const trail = useRef<string[]>([]), pos = (e: PointerEvent) => spotOf({ x: e.clientX, y: e.clientY }, me.current!.getBoundingClientRect(), b);
  /** The same for hovering and clicking, so what is outlined is what you get. */
  const hit = (p: { x: number; y: number }) => under(doc, Math.min(p.x, b.w - 1), Math.min(p.y, b.h - 1), b, 6 / k);
  const label = (e: Element) => (covers(e, b) ? "The whole board" : elementName(e)), select = (e: Element, ask?: boolean, walked?: boolean) => { const at = placeOf(e); pick({ rect: null, name: label(e), ...at, made: trailFor([], e, at.inside)?.made }, ask, walked); };
  useEffect(() => { if (!aim || !doc) return; const e = "x" in aim ? hit(aim) : fromPlace(doc, aim.at); aimed(); if (e) select(targetOf(e) ?? e, "at" in aim); }, [aim, doc]);
  const box = (a: { x: number; y: number }, c: { x: number; y: number }) => ({ x: Math.round(Math.min(a.x, c.x)), y: Math.round(Math.min(a.y, c.y)), w: Math.round(Math.abs(a.x - c.x)), h: Math.round(Math.abs(a.y - c.y)) });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement, typing = t.matches("textarea, input") && (t as HTMLTextAreaElement).value !== "";
      if (!keys || e.metaKey || e.ctrlKey || e.altKey || document.querySelector(".panel")) return;
      if (e.key === "c" && !draft && !t.matches("textarea, input")) { const first = doc?.querySelector("[data-id]"); if (first) { e.preventDefault(); select(first); } return; }
      if (!draft?.el || typing || !e.key.startsWith("Arrow")) return;
      const now = spotted(doc, draft.el, draft.inside); if (!now) return;
      const side = (d: "nextElementSibling" | "previousElementSibling") => { let x = now[d]; while (x && !x.hasAttribute("data-id")) x = x[d]; return x; };
      const to = e.key === "ArrowUp" ? now.parentElement?.closest("[data-id]") : e.key === "ArrowDown" ? (t => (t && now.contains(t) ? t : now.querySelector("[data-id]")))(find(doc, trail.current[trail.current.length - 1] ?? "")) : side(e.key === "ArrowRight" ? "nextElementSibling" : "previousElementSibling");
      e.preventDefault(); if (!to) return;
      if (e.key === "ArrowUp") trail.current.push(now.getAttribute("data-id")!); else if (e.key === "ArrowDown") trail.current.pop(); else trail.current = [];
      select(to, undefined, true);
    };
    addEventListener("keydown", key); return () => removeEventListener("keydown", key);
  }, [doc, draft, keys]);
  /** The name is under the pointer, or no longer in sight. It is as large as what it names is, so that can happen without leaving it. */
  const inWay = (e: PointerEvent) => { const n = me.current!.querySelector(".name")?.getBoundingClientRect(), s = inSight(room); return !!n && ((e.clientX > n.left - 8 && e.clientX < n.right + 8 && e.clientY > n.top - 8 && e.clientY < n.bottom + 8) || n.left < s.left || n.right > s.right || n.top < s.top || n.bottom > s.bottom); };
  return <div ref={me} class="pointer"
    onPointerDown={e => { if (e.button !== 0) return; from.current = pos(e); setOver(null); me.current!.setPointerCapture(e.pointerId); }}
    onPointerMove={e => { const p = pos(e), a = from.current; if (a && (area || Math.hypot(p.x - a.x, p.y - a.y) * k > 6)) { setArea(box(a, p)); setOver(null); } else if (!a) { const x = hit(p); if (x !== over?.e || inWay(e)) setOver(x && { e: x, r: boxOf(x), name: label(x), at: { x: p.x * k, y: p.y * k } }); } }}
    onPointerUp={e => { const a = from.current; from.current = null; if (!a) return; if (area) { setArea(null); if (area.w * k > 8 && area.h * k > 8) pick({ el: null, rect: area, name: areaName(doc, area) }); return; } trail.current = []; const x = hit(a); if (x) select(x); }}
    onPointerCancel={() => { from.current = null; setArea(null); }} onPointerLeave={() => { if (!from.current) setOver(null); }}>
    {over && !area && <Over {...over} {...{ k, room, doc }} />}
    {area && <Mark r={area} k={k} kind="area" />}
  </div>;
}

/** The part of the window where a board shows: beside the list, under the bar, above the line at the bottom. */
const inSight = (room: number) => { const vw = document.documentElement.clientWidth; return { left: leftOf(room, vw, boardAir(innerWidth)), right: vw, top: Math.max(0, document.querySelector(".bar")?.getBoundingClientRect().bottom ?? 0), bottom: innerHeight - stripOf(innerWidth) }; };
/** Where the board stands, or comes to rest when it is still gliding there. What is placed on it then is right when it arrives. */
const restOf = (stage: HTMLElement) => { const r = stage.offsetParent!.getBoundingClientRect(); return { left: r.left + stage.offsetLeft, top: r.top + stage.offsetTop }; };
/** The outline of what a click would pick, and its name beside it. */
function Over({ r, name, at, k, room, doc }: { r: Box; name: string; at: { x: number; y: number }; k: number; room: number; doc: Document | null }) {
  const me = useRef<HTMLSpanElement>(null), [to, set] = useState<{ x: number; y: number } | null>(null), box = { x: r.x * k, y: r.y * k, w: r.w * k, h: r.h * k };
  useLayoutEffect(() => {
    const s = restOf(me.current!.closest<HTMLElement>(".stage")!), see = inSight(room), size = { w: me.current!.offsetWidth, h: me.current!.offsetHeight };
    const free = { x: see.left - s.left + 2, y: see.top - s.top + 2, right: see.right - s.left - 2, bottom: see.bottom - s.top - 2 };
    set(placeName(box, size, free, at, q => [.05, .35, .65, .95].some(f => busyAt(doc, (q.x + q.w * f) / k, (q.y + q.h / 2) / k))));
  }, [r, k, at]);
  return <><div class="over" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} /><span ref={me} class="name" style={{ left: to?.x ?? 0, top: to?.y ?? 0, opacity: to ? "1" : "0" }}>{name}</span></>;
}

/** Where what floats has to end: above the line at the bottom, or above a keyboard on the screen, with the address that Safari shows over it. */
const floor = () => { const v = visualViewport, end = innerHeight - stripOf(innerWidth); return v && v.scale === 1 && innerHeight - v.height > 150 ? Math.min(end, v.offsetTop + v.height - 52) : end; };
const WIDE = 324, /** What is said most about a built page. */ LIKE = "Make this like the design";
/** Goes beside what you picked, and stays out of its way. What you write joins your review; nothing is sent until you say so. */
function Compose({ name, steps, text, at: about, built, spot, hint, room, placed, write, shut, done, stage, change }: { name: string; steps?: Step[]; text: string; /** Changes with what it is about. */ at: string; built: boolean; /** Where that is, in the window's own size. */ spot: Box | null; hint: string; room: number; placed: number; write: (text: string) => void; shut: () => void; done: () => void; stage: () => HTMLElement; /** It was added before: what else can be done with it. */ change?: ComponentChildren }) {
  const { kept, n, send } = useContext(ReviewCtx), box = useRef<HTMLTextAreaElement>(null), me = useRef<HTMLFormElement>(null), [at, setAt] = useState<{ x: number; y: number } | null>(null), [first] = useState(() => !change && !recall("commented")), [end, setEnd] = useState(floor), empty = !text.trim();
  useLayoutEffect(() => { const e = box.current!; e.focus({ preventScroll: true }); e.setSelectionRange(e.value.length, e.value.length); }, [about]);
  useEffect(() => { const v = visualViewport, f = () => setEnd(floor()); v?.addEventListener("resize", f); return () => v?.removeEventListener("resize", f); }, []);
  useLayoutEffect(() => {
    const t = box.current!; t.style.height = "0"; t.style.height = `${Math.min(220, Math.max(46, t.scrollHeight))}px`;
    const s = restOf(stage()), wide = Math.min(WIDE, room - 8), seen = seenAround(s, leftOf(room, document.documentElement.clientWidth, boardAir(innerWidth)), room, floor());
    const to = placeBeside(spot ?? { x: 0, y: 0, w: 0, h: 0 }, { w: wide, h: me.current!.offsetHeight }, seen);
    setAt(was => (was && was.x === to.x && was.y === to.y ? was : to));
  }, [text, about, spot?.x, spot?.y, spot?.w, spot?.h, room, placed, end]);
  return <form ref={me} class="pop" aria-label={change ? `Your comment on ${name}` : `New comment on ${name}`} style={{ left: at?.x ?? 0, top: at?.y ?? 0, width: Math.min(WIDE, room - 8), opacity: at ? "1" : "0" }} onSubmit={e => { e.preventDefault(); if (!empty) done(); }}>
    <div class="top"><strong>{name}</strong><button type="button" class="tool" aria-label="Close" title="Close (Esc)" onClick={shut}><Icon i="close" s={17} /></button></div>
    {!!steps?.length && <p class="after">{wordsFor(steps)}</p>}
    <textarea ref={box} aria-label="Your comment" placeholder={hint} value={text} onInput={e => write(e.currentTarget.value)} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.isComposing) { e.preventDefault(); if (!empty) done(); } }} />
    {built && !change && <button type="button" class="btn quick" onClick={() => { write(LIKE); box.current?.focus({ preventScroll: true }); }}>{LIKE}</button>}
    {first && <p class="first">The agent gets nothing until you send.</p>}
    <div class="end">{change ?? <button type="button" class="btn quiet" disabled={!n} onClick={() => void send()}>{sendWord({ n, kept })} <Key>⌘ ⏎</Key></button>}<button class="btn main" disabled={empty}>{change ? "Save" : "Add"} <Key>⏎</Key></button></div>
  </form>;
}

/** A comment you added, opened where it is. Until it is sent it can still be changed, thrown away, or stay with you. */
function Change({ c, spot, k, room, placed, save, stage }: { c: Comment; spot: Box | null; k: number; room: number; placed: number; save: (c: Comment) => void; stage: () => HTMLElement }) {
  const { act, say } = useContext(Ctx), text = unsent(c)?.text ?? yourWords(c), note = c.state === "note";
  const gone = async () => { writeEdit(c, null); await act("draft", { id: c.id, delete: true }, c.reply ? "What you said back is gone. The change waits for you again." : "Your comment is deleted."); };
  const flip = async () => { save(c); await act("draft", { id: c.id, note: !note }, note ? "It goes to the agent with the rest." : "This one stays with you, as a note."); };
  return <Compose name={c.label} steps={c.trail?.steps} text={text} at={String(c.id)} built={!!c.built} spot={large(spot, k)} hint={c.reply ? "What’s still wrong?" : "What should change?"} {...{ room, placed, stage }} write={t => retype(c, t, true)}
    shut={() => { const u = shutEdit(c); if (u) say("Not saved. What you wrote is kept.", () => writeEdit(c, "edit")); }} done={() => save(c)}
    change={<><button type="button" class="btn quiet" onClick={() => void gone()}>Delete</button>{!c.reply && <button type="button" class="btn quiet" title={note ? "Send it with your other comments" : "Keep it as a note. No agent gets it."} onClick={() => void flip()}>{note ? "For the agent" : "Just for me"}</button>}<span class="grow" /></>} />;
}
