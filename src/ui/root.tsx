import { options } from "preact";
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import "./styles.css";
import { Board, type Draft, trailIn } from "./board";
import { inApp } from "./app";
import { Start } from "./start";
import { keep as store, recall } from "./keep";
import { PAIR, SMALL, type Turn, abreast, airOf, boardAir, choiceOf, comes, leftOf, pairOf, placeOf, scaleOf, sideOf, stripOf } from "./layout";
import type { Store } from "../store";
import { type App, type Box, type Overview, type Route, type Say, type View, Ctx, type Comment, DRAWING, HOME, Tap, api, count, partsOf, readRoute, isUnseen, shortName, show as showBoard, toSee, todos, urlOf, wide, wideBefore } from "./lib";
import { isDone } from "./home";
import { Boards, Designs, InProject, Elsewhere, Foot, type Found, Crew, Named, type Next, type Others, type Out, Rail, State, StateAll, THERE, Toggle, Toward, Versions, changedOnly, findIn, leftWith, needs } from "./list";
import { type Passed, step } from "./next";
import { type Face, LookCtx, allBuilt, faceOf, facesOf, offer, pageOf, pictureOf, stillToBuild, turn as needsYou, runsOn } from "./built";
import { Bar as Under, Give, GiveAll, Says, Unbuilt, tookBack } from "./hand";
import { begin as beginDraft, beginWide, left as leftBoard, openWide, opened, reopen, sameThing, sent as sentDraft, sentWide, shut as shutDraft, shutWide, write as writeDraft, writeWide } from "./drafts";
import { Icon, Key, Shape } from "./parts";
import { Archive, Back } from "./archive";
import { Does } from "./menu";
import { All, Home, OneProject, Together } from "./pictures";
import { Abreast } from "./abreast";
import { MacsCtx, Missing, SameOne, comingAt, notHere, useMacs } from "./macs";
import { type Review, ReviewCtx, aimOf, heldBy, namesOf, waitLine, pickFor, pickedFor, toSend, writings, yourWords } from "./review";
import { bring, type Side, SideCtx, holdFocus, useGlide, useSide } from "./side";
import { Keys, Strip } from "./strip";
import { Talk, inOrder, ofPage, quiet } from "./talk";
import { edited, reopen as reopenEdit, shut as shutEdit, unsent, useRedraw, write as writeEdit } from "./unsent";
import { sameSteps } from "../steps";
import { useUse } from "./use";
import { AskFirst, commented, useAway } from "./bell";
import { type Since, sinceOf } from "./changes";
import { Changed, type Spots } from "./changed";
import type { Sites } from "./differences";
import { type Unsent, may, way } from "./wire";
import { EVERY, ON_RETURN_AFTER, RUNNING, newerBuild } from "./version";

// Sizes are written as plain numbers all over; Preact 11 wants the unit.
const hook = options.vnode;
options.vnode = n => { const p = n.props as { style?: unknown }; if (typeof n.type === "string" && p.style && typeof p.style === "object") p.style = Object.fromEntries(Object.entries(p.style).map(([k, x]) => [k, typeof x === "number" ? `${x}px` : x])); hook?.(n); };

/** Something is being written or picked, so ⌘Z isn't about what you decided. The notice hides its key then, see styles.css. */
const WRITING = ".pop, .form, .panel, .give";
const typing = (e: Event) => (e.target as HTMLElement).matches?.("textarea, input, [contenteditable]");
const useSize = () => { const get = () => ({ vw: document.documentElement.clientWidth, vh: innerHeight, narrow: innerWidth < SMALL, /** At the edge of a page, and around an open board. */ air: airOf(innerWidth), near: boardAir(innerWidth), strip: stripOf(innerWidth) }), [s, set] = useState(get); useEffect(() => { const f = () => set(get()); addEventListener("resize", f); return () => removeEventListener("resize", f); }, []); return s; };

/** What a page has beside the sidebar and inside its air. In a small window the bar is above it instead. */
const roomOf = (s: ReturnType<typeof useSize>, side: number, air = s.air) => ({ room: s.vw - (s.narrow ? 0 : side) - 2 * air, tall: s.narrow ? s.vh - 56 - 12 : s.vh - 2 * air });

/** What Space has left behind. It outlives going from one design to another; every design's page starts a new round, and so does a reload. */
let passed: Passed = new Map();

export function Root() {
  const [route, setRoute] = useState(readRoute), [v, setV] = useState<View | null>(null), [wrong, setWrong] = useState<string | null>(null), [note, setNote] = useState<Said | null>(null), [lost, setLost] = useState(false), [away, setAway] = useState<{ ref: string; name: string } | null>(null), [all, setAll] = useState<Overview | null>(null), [fresh, setFresh] = useState(false), [unsent, offerSend] = useState<Unsent | null>(null);
  const macs = useMacs(), late = comingAt(macs?.m, route.ref); const asleep = way.useAsleep(), now = useRef(route); now.current = route; if (!route.ref && passed.size) passed = new Map();
  const say = useCallback<Say>((text, undo, always) => { setNote(n => ({ key: (n?.key ?? 0) + 1, text, undo, always })); }, []);
  const go = useCallback((r: Partial<Route>, replace = false) => { const next = { ...now.current, ...r }; next.board ||= null; now.current = next; history[replace ? "replaceState" : "pushState"](null, "", way.href(urlOf(next))); setRoute(next); }, []);
  useEffect(() => { const f = () => { now.current = readRoute(); setRoute(now.current); }; addEventListener("popstate", f); return () => removeEventListener("popstate", f); }, []);

  // One request at a time, and never more than four a second, however many agents are drawing.
  const busy = useRef(false), again = useRef(false), turn = useRef(0), asked = useRef<Promise<void> | null>(null), latest = useRef<View | null>(null);
  const load = useCallback(async () => {
    if (busy.current) { again.current = true; return; } busy.current = true; again.current = false;
    await (asked.current = ask()); asked.current = null;
    clearTimeout(turn.current); turn.current = window.setTimeout(() => { busy.current = false; if (again.current) { again.current = false; void load(); } }, 250);
  }, []);
  /** What you did yourself shows at once: this doesn't wait for its turn, only for a request that is on its way. */
  const loadNow = useCallback(async () => { await asked.current; clearTimeout(turn.current); busy.current = false; await load(); }, []);
  const ask = async () => {
    const { ref, version } = now.current;
    try {
      if (!ref) { const o = await api<Overview>("overview"); setAll(o); setFresh(!now.current.ref); setWrong(null); }
      else { const d = await api<View>(`design?ref=${encodeURIComponent(ref)}${version ? `&version=${version}` : ""}`); if (now.current.ref === ref && now.current.version === version) { latest.current = d; setV(d); setWrong(null); store("last", ref); } else again.current = true; }
    } catch (e) { if (!(e instanceof TypeError)) { setWrong((e as Error).message); setAway((e as { archived?: { ref: string; name: string } }).archived ?? null); setV(null); } }
  };
  useEffect(() => { if (route.ref) setFresh(false); void load(); }, [route.ref, route.version]);
  useEffect(() => way.hear({ change: () => void load(), up: () => { setLost(false); say("Reconnected. Nothing was lost."); dispatchEvent(new Event("reconnected")); }, down: () => setLost(true) }), []);
  useEffect(() => { way.watching?.(v && route.ref ? v.design.id : 0); }, [route.ref ? v?.design.id : 0]);
  // "Drawing" ends by itself a while after the last change.
  const [, tick] = useState(0); useEffect(() => { if (!v?.boards.some(b => Date.now() - b.at < DRAWING)) return; const t = setTimeout(() => tick(x => x + 1), 3000); return () => clearTimeout(t); });

  const act = useCallback<App["act"]>(async (path, body, said, refused) => { try { const r = await api<{ decision?: number } | null>(path, body); await loadNow(); const words = typeof said === "function" ? said(r) : said; if (words || r?.decision) say(words ?? "Done.", r?.decision); return true; } catch (e) { if (!refused?.(e as Error)) wrongly(e); return false; } }, []);
  const wrongly = (e: unknown) => (e instanceof TypeError ? say(way.unreached(e)) : /* This page said no by itself, so its Mac needn't be there. */ say((e as Error).message, undefined, true));
  /** Takes back one decision, or the last one on this design if it was made in the last hour, and shows the board it was on, unless you are writing. */
  const undo = useCallback(async (id?: number) => {
    try {
      const r = await api<ReturnType<Store["undo"]>>("undo", id === undefined ? { design: now.current.ref } : { id }), at = now.current;
      if (!document.querySelector(WRITING) && (at.ref !== r.ref || (r.kind !== "build" && r.kind !== "send" && (at.board !== r.board || (!r.board && (at.part || at.versions)))) || at.version)) go({ ...HOME, ref: r.ref, board: r.board });
      await loadNow(); say(r.kind === "send" ? `${count(r.n, "comment is", "comments are")} back with you, not sent.${r.told ? " The agent is told to leave what it had." : ""}${r.stays ? ` ${count(r.stays, "is", "are")} answered already and stay${r.stays === 1 ? "s" : ""}.` : ""}` : r.off ? tookBack(r.ref, r.off) : r.kind === "withdraw" ? `Your comment is back${r.again ? ", and on its way again" : ""}.` : r.kind === "keep" && !r.n ? "The built page is open again." : r.kind === "choose" ? `The choice is open again.${r.neither ? " What you wrote instead stays." : ""}` : r.kind === "delete" ? "Your comment is back." : r.n > 1 ? `${r.n} comments are open again.` : "The comment is open again.");
    } catch (e) { wrongly(e); }
  }, []);
  const back = (u: number | (() => void) | undefined) => { if (typeof u === "function") u(); else void undo(u); };
  // While a notice offers Undo, ⌘Z means that one, wherever you are by now, from the moment it shows.
  useLayoutEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "z" || typing(e) || document.querySelector(WRITING)) return;
      const id = lost ? undefined : note?.undo; if (id === undefined && (!now.current.ref || now.current.version)) return;
      e.preventDefault(); if (e.repeat) return; if (id !== undefined) setNote(null); back(id);
    };
    addEventListener("keydown", f); return () => removeEventListener("keydown", f);
  }, [note, lost]);
  const here = route.ref ? v && `${v.project.slug}/${v.design.slug}` === route.ref ? v : null : all;
  useAway(useMemo(() => here && ("waits" in here ? here.waits : here.flatMap(p => p.designs.flatMap(d => d.waits))), [here]), here && "design" in here ? `${here.design.name}, ${here.project.name}` : "Tackboard", go);
  const app = useMemo<App | null>(() => v && { v, now: () => latest.current ?? v, route, go, act, say, undo: id => void undo(id), offerSend }, [v, route]);
  const does = useMemo(() => ({ go, act, say }), []);
  // A click leaves nothing focused, so Space and Enter keep meaning what the page says they do.
  useEffect(() => { const f = (e: MouseEvent) => { const a = document.activeElement as HTMLElement | null; if (e.detail && a?.matches("button, a") && !a.closest(".panel")) a.blur(); }; addEventListener("click", f); return () => removeEventListener("click", f); }, []);
  return <Does.Provider value={does}><MacsCtx.Provider value={macs}>
    {!route.ref ? all && (route.archive || all.some(p => p.designs.length) || notHere(macs?.m).length ? route.project ? <Project key={route.project} all={all} slug={route.project} fresh={fresh} go={go} /> : <Top all={all} fresh={fresh} route={route} go={go} /> : <Empty archive={() => go({ ...HOME, archive: true })} />) || (!all && way.Nothing && <way.Nothing />)
      : wrong && !v && away ? <div class="empty"><h1>{away.name} is archived</h1><p>Nothing in it is deleted. Bring it back to see it, and so that agents can draw on it again.</p><div class="does"><Back at={away.ref} name={away.name} cls="main">Bring it back</Back><button type="button" class="btn quiet" onClick={() => go({ ...HOME })}>See every design</button></div></div>
      : wrong && !v && late ? <div class="empty"><h1>{late.name} is on its way</h1><p>{late.here ? `It comes from ${late.from}, and shows up here by itself.` : `It isn’t here yet. It comes when ${late.from} is back.`}</p><button type="button" class="btn main" onClick={() => go({ ...HOME })}>See every design</button></div>
      : wrong && !v ? <div class="empty"><h1>That design isn’t here</h1><p>{wrong}</p><button type="button" class="btn main" onClick={() => go({ ...HOME })}>See every design</button></div>
      : app && v && `${v.project.slug}/${v.design.slug}` === route.ref ? <Ctx.Provider value={app}><Design key={route.ref} /></Ctx.Provider> : way.Nothing && <way.Nothing />}
    <div class="corner" aria-live="polite">{way.Corner && <way.Corner unsent={unsent} />}{lost ? <div class="slip">Tackboard stopped. Waiting for it to come back.</div> : note && !(asleep && !note.undo && !note.always) && <Notice key={note.key} note={note} undo={back} close={() => setNote(n => (n === note ? null : n))} />}<AskFirst />{/* Loading the page again would lose the design while its Mac is away. */ !asleep && <Update />}</div>
    <Keys />
  </MacsCtx.Provider></Does.Provider>;
}

type Said = { key: number; text: string; /** What it is about can be taken back. */ undo?: number | (() => void); /** Also while the Mac is away. */ always?: boolean };
/** Says what happened and leaves by itself, but not while you point at it or are on its button. */
function Notice({ note, undo, close }: { note: Said; undo: (what: number | (() => void)) => void; close: () => void }) {
  const [held, hold] = useState(false);
  useEffect(() => { if (held) return; const t = setTimeout(close, note.undo ? 12_000 : Math.max(5000, note.text.length * 90)); return () => clearTimeout(t); }, [held]);
  return <div class="slip note" onPointerEnter={() => hold(true)} onPointerLeave={() => hold(false)} onFocusIn={() => hold(true)} onFocusOut={() => hold(false)}><p>{note.text}</p>{note.undo && <button type="button" class="btn" aria-keyshortcuts="Meta+Z" onClick={() => { close(); undo(note.undo!); }}>Undo <Key>⌘ Z</Key></button>}</div>;
}

function Empty({ archive }: { archive: () => void }) {
  const [away, setAway] = useState(false); useEffect(() => { if (may("archive")) void api<unknown[]>("archive").then(l => setAway(l.length > 0), () => {}); }, []);
  const [did, set] = useState(""), at = `${location.origin}/mcp`, lines = [["Claude Code", `claude mcp add --scope user --transport http tackboard ${at}`], ["Codex", `codex mcp add tackboard --url ${at}`]] as const;
  if (away) return <main class="empty"><h1>Everything is archived</h1><p>Nothing is deleted. New designs show up here as soon as an agent draws one.</p><button type="button" class="btn main" onClick={archive}>See the archive</button></main>;
  if (inApp) return <Start />; if (!may("connect")) return <main class="empty"><h1>No designs yet</h1><p>They show up here by themselves, as soon as an agent draws one on your Mac.</p></main>;
  return <main class="empty"><h1>No designs yet</h1><p>Connect an agent once, then ask it to design something on Tackboard. It shows up here by itself.</p>{lines.map(([n, l]) => <div class="connect" key={n}><strong>{n}</strong><code>{l}</code><button type="button" class="btn" onClick={() => void navigator.clipboard.writeText(l).then(() => set(n))}>{did === n ? "Copied" : "Copy"}</button></div>)}<p class="soft"><code>bun src/cli.ts setup</code>, run in Tackboard’s folder, prints these too, and the hook that gets your comments to Claude Code right away instead of the next time it looks.</p></main>;
}

type Bar = { up: string; to: () => void; where?: string; name: string; next: Next; others?: Others; out?: Out };
/**
 * The sidebar, and beside it whatever is picked. Closed, it is a narrow strip, and what is said about the open board goes between
 * the two (`beside`). In a small window the list slides over the page instead, and the talk goes under the board (`under`).
 */
function Frame({ side, left, least, bar, list, rail, beside, over, under, children }: { side: Side; left: number; /** How tall the page stays at least. */ least?: number; bar: Bar; list: preact.ComponentChildren; rail: preact.ComponentChildren; beside?: preact.ComponentChildren; /** The same above what is picked. */ over?: preact.ComponentChildren; under?: preact.ComponentChildren; children: preact.ComponentChildren }) {
  const { shut, narrow } = side, me = useRef<HTMLDivElement>(null), slid = narrow && !shut;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && slid && !document.querySelector(".panel")) { e.stopPropagation(); e.preventDefault(); side.set(true); }
      else if (e.key === "s" && !e.repeat && !e.isComposing && !e.metaKey && !e.ctrlKey && !e.altKey && !typing(e) && !document.querySelector(".panel")) { e.preventDefault(); side.set(!shut); }
    };
    addEventListener("keydown", key, true); return () => removeEventListener("keydown", key, true);
  });
  // What has the focus can go away with its half of the sidebar. This runs while the page still shows the old one.
  const was = useRef(shut), focus = useRef<(() => void) | null>(null); if (was.current !== shut) { was.current = shut; focus.current = holdFocus(me.current); }
  useLayoutEffect(() => { focus.current?.(); focus.current = null; }, [shut]);
  return <SideCtx.Provider value={side}><div ref={me} style={{ minHeight: least }}>
    {!narrow ? <><div class={`sidebar${shut ? " shut" : ""}`}><div class="full" inert={shut}>{list}</div><div class="thin" inert={!shut}>{rail}</div></div>
        {shut && beside && <section class="card beside" aria-label="Comments on this board">{beside}</section>}<div class="view" style={{ marginLeft: left }}>{children}</div><SameOne left={left + 20} /></>
      : <><header class="bar" inert={slid}><Toggle />{bar.up && <button type="button" class="tap" aria-label={`Up to ${bar.up}`} title={`Up to ${bar.up} (Esc)`} onClick={bar.to}><Icon i="back" s={18} /></button>}<button type="button" class="where" onClick={() => side.set(false)}>{bar.where && <span>{bar.where}</span>}<strong>{bar.name}</strong></button>
          {bar.others && <Elsewhere others={bar.others} />}{bar.out && <button type="button" class={bar.out.last ? "go send" : "barsend"} aria-label={`Send ${count(bar.out.n, "comment")}`} title="Send your comments (⌘⏎)" onClick={bar.out.go}><span>Send {bar.out.n}</span></button>}{bar.next && <button type="button" class={`go${bar.next.calm ? " calm" : ""}`} onClick={bar.next.go}><span>{bar.next.fresh && <i class="blue" aria-hidden="true" />}{bar.next.text}</span>{bar.next.key && <Key>{bar.next.key}</Key>}<Key>Space</Key></button>}</header>
        <div class="view" inert={slid}>{over && <div class="upper">{over}</div>}{children}{under}</div>
        <div class={`over-all${slid ? " open" : ""}`} inert={!slid} onClick={e => { if (e.target === e.currentTarget) side.set(true); }}><div class="slide">{list}</div></div><SameOne left={12} /></>}
  </div></SideCtx.Provider>;
}

/** The next thing in these designs: what needs you, then what you didn't send, then what you haven't seen. */
function nextIn(all: Overview, go: App["go"]): Next {
  const ds = all.flatMap(p => p.designs.map(d => ({ d, ref: `${p.slug}/${d.slug}` }))), sum = (n: (d: Overview[number]["designs"][number]) => number) => ds.reduce((a, x) => a + n(x.d), 0), to = (x: (typeof ds)[number], board: string | null) => () => go({ ...HOME, ref: x.ref, board });
  const waits = ds.find(x => x.d.waiting), left = ds.find(x => x.d.unsent), open = ds.filter(x => !isDone(x.d) && x.d.unseen), first = open[0];
  if (waits) return { text: needs(sum(d => d.waiting)), calm: false, go: to(waits, waits.d.first || null) };
  // What you wrote and didn't send waits for you as well. It leads there; sending it is up to you.
  if (left) return { text: leftWith(sum(d => d.unsent)), calm: false, go: to(left, null) };
  const n = open.reduce((a, x) => a + x.d.unseen, 0), told = first && new Map(first.d.names.map(b => [b.slug, b.news])); return first ? { text: `${n} to look at`, calm: true, fresh: true, go: to(first, (first.d.look.length ? first.d.look : first.d.names.map(b => b.slug)).find(s => told!.get(s)) ?? null) } : null;
}

/** One project: every feature in it, also those that are done. */
function Project({ all, slug, fresh, go }: { all: Overview; slug: string; fresh: boolean; go: App["go"] }) {
  const size = useSize(), p = all.find(p => p.slug === slug), found = useMemo(() => { const f = p ? findIn([p], "") : []; return [...f.filter(f => !f.done), ...f.filter(f => f.done)]; }, [p]), [at, setAt] = useState<string | null>(null), side = useSide(size.narrow, "", false), edge = sideOf(side.shut, false); useGlide(edge, !size.narrow);
  const up = () => go({ ...HOME }), find = () => go({ ...HOME, find: true }), next = p ? nextIn([p], go) : null, { room, tall } = roomOf(size, edge);
  useLayoutEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") { e.preventDefault(); find(); return; }
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey || document.querySelector(".panel")) return; const button = (e.target as HTMLElement).closest?.("button, a");
      if (e.key === "Escape") up();
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (side.shut) side.show(); const i = found.findIndex(f => f.key === at), to = found[i < 0 ? 0 : Math.max(0, Math.min(found.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))]; if (to) setAt(to.key); }
      else if (e.key === "Enter" && !button) { const f = found.find(f => f.key === at); if (f) { e.preventDefault(); go({ ...HOME, ref: f.ref }); } }
      else if (e.key === " " && !button && next) { e.preventDefault(); next.go(); }
    };
    addEventListener("keydown", down); return () => removeEventListener("keydown", down);
  });
  if (!p) return <div class="empty"><h1>That project isn’t here</h1><p>It may be archived, or have another address.</p><button type="button" class="btn main" onClick={up}>See every design</button></div>;
  return <Frame {...{ side }} left={edge} rail={<Rail up="every design" to={up} find={find} next={next} />} bar={{ up: "every design", to: up, name: p.name, next }} list={<InProject {...{ p, found, at, up, find }} open={f => go({ ...HOME, ref: f.ref })} foot={<Foot next={next} />} />}>
    <OneProject {...{ p, fresh, room, tall }} open={(ref, board = null) => go({ ...HOME, ref, board })} /></Frame>;
}

/** Every design of every project. */
function Top({ all, fresh, route, go }: { all: Overview; fresh: boolean; route: Route; go: App["go"] }) {
  // What is done is one line for each project, unless you search.
  const size = useSize(), [q, setQ] = useState(""), found = useMemo(() => findIn(all, q).filter(f => q || !f.done), [all, q]), done = useMemo(() => all.flatMap(p => { const n = p.designs.filter(isDone).length; return n ? [{ slug: p.slug, name: p.name, n }] : []; }), [all]), project = (slug: string) => go({ ...HOME, project: slug }), [at, setAt] = useState<string | null>(null), [seeking, setSeeking] = useState(false);
  // Nobody is in a design here, so a line stands out only for the keyboard: where the arrows are, or what Enter opens while you search.
  const last = recall("last"), on = found.find(f => f.key === at)?.key ?? (q || seeking ? found[0]?.key : null) ?? null;
  const open = (f: Found) => go({ ...HOME, ref: f.ref, board: f.board }), next = nextIn(all, go);
  const side = useSide(size.narrow, "", route.find), edge = sideOf(side.shut, false); useGlide(edge, !size.narrow);
  const here = useRef(false);
  /** Opens the sidebar if it's closed. The field can only take the focus once that is drawn. */
  const seek = (text?: string) => { const focus = () => { const f = document.querySelector<HTMLInputElement>(".find input"); f?.focus(); if (text === undefined) f?.select(); }; if (!side.shut) return focus(); if (text) { setQ(q + text); setAt(null); } side.show(); if (!route.find) { here.current = true; go({ find: true }, true); } requestAnimationFrame(focus); };
  // Before the next key can come: Enter right after typing means what is marked now.
  useLayoutEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") { e.preventDefault(); seek(); return; }
      const field = typing(e), button = !field && (e.target as HTMLElement).closest?.("button, a"); if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing || document.querySelector(".panel")) return;
      // What is picked shows in the list only, so a closed one opens before anything happens to it.
      if (side.shut && (e.key === "ArrowDown" || e.key === "ArrowUp" || (e.key === "Enter" && !button))) { e.preventDefault(); seek(); }
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const i = found.findIndex(f => f.key === on), to = i < 0 ? found.find(f => f.ref === last) ?? found[0] : found[Math.max(0, Math.min(found.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))]; if (to) setAt(to.key); } // It starts where you were last.
      else if (e.key === "Enter" && !button) { const f = found.find(f => f.key === on); if (f) { e.preventDefault(); open(f); } }
      else if (e.key === "Escape") {
        if (q) setQ(""); else if (route.find && here.current) { here.current = false; go({ find: false }, true); } else if (route.archive) go({ ...HOME });
        else if (route.find) { if (last) go({ ...HOME, ref: last }); else go({ find: false }, true); }
        else setAt(null);
      }
      else if (e.key === " " && !field && !button && next) { e.preventDefault(); next.go(); }
      else if (!field && e.key !== "s" && /^[\p{L}\p{N}]$/u.test(e.key)) { if (side.shut) e.preventDefault(); seek(e.key); } // Just start typing. S is the sidebar's.
    };
    // The pointer takes over from the arrows.
    const point = (e: PointerEvent) => { if (!(e.target as Element).closest?.(".find")) setAt(null); };
    addEventListener("keydown", down); addEventListener("pointerdown", point); return () => { removeEventListener("keydown", down); removeEventListener("pointerdown", point); };
  });
  const up = route.archive ? () => go({ ...HOME }) : undefined, { room, tall } = roomOf(size, edge);
  return <Frame {...{ side }} left={edge} rail={<Rail up={up && "every design"} to={up} find={() => seek()} next={next} />} bar={{ up: up ? "every design" : "", to: up ?? (() => {}), name: up ? "Archive" : "Designs", next }}
    list={<Designs {...{ found, q, open, up, project, done }} at={on} seek={setSeeking} setQ={x => { setQ(x); setAt(null); }} finding={route.find} foot={<Foot next={next} />} />}>
    {route.archive && !q ? <Archive since={all} /> : <Home {...{ all, fresh, found, q, room, tall, project }} open={(ref, board = null) => go({ ...HOME, ref, board })} archive={() => go({ ...HOME, archive: true })} />}</Frame>;
}

function Design() {
  const { v, now, route, go, act, say, offerSend } = useContext(Ctx), size = useSize(), ref = route.ref!; useRedraw();
  const [before, setBefore] = useState(false), [side, setSide] = useState<1 | 2>(1), [hot, setHot] = useState<number | null>(null), [gone, setGone] = useState<number[]>([]), [named, setNamed] = useState<{ pick: number; name: string } | null>(null);
  const old = v.version !== v.open, list = useMemo(() => todos(v), [v]), parts = useMemo(() => partsOf(v.boards), [v]), order = useMemo(() => parts.flatMap(p => p.boards), [parts]);
  const active = route.board ? v.boards.find(b => b.slug === route.board) ?? null : null, part = !active && route.part ? parts.find(p => p.name === route.part && !p.single) ?? null : null;
  /** Every board at once, as they are now. */
  const overall = !active && !part && !old && !route.versions && v.boards.length > 0, /** What the talk is about: a board, or 0 for all of them. */ spot = old ? null : active ? active.id : overall ? 0 : null, wides = useMemo(() => wide(v), [v]), widely = v.boards.length > 0 && wides.some(c => c.state === "asked" || c.state === "done");
  const cs = useMemo(() => (spot === null ? [] : spot ? v.comments.filter(c => c.board_id === spot) : wides), [v, spot]), picks = active && !old ? v.variants.filter(x => x.board_id === active.id) : [], pick = picks[0] ?? null;
  const done = cs.filter(c => c.state === "done"), answered = active ? done.find(c => !c.built && c.before && c.before !== active.hash)?.before ?? null : null;
  const sidebar = useSide(size.narrow, urlOf(route), route.versions && !(size.narrow && route.version)), strip = size.strip;
  /** A group is there to be commented on as it is when all of it fits side by side in this window. Built pages are compared on their own page. */
  const near = roomOf(size, sideOf(sidebar.shut, false), size.near), fits = (p: { boards: { id: number; w: number; h: number }[] }) => !old && !size.narrow && abreast(p.boards, near.room, near.tall + size.near - strip) && !v.pages.some(x => x.image && p.boards.some(b => b.id === x.board_id));
  const live = part && fits(part) ? part : null, /** The boards that take comments right now. */ shown = old ? [] : active ? [active] : live?.boards ?? [], shownAt = shown.map(b => b.id).join(), air = active || live ? size.near : size.air;

  // What you're writing outlives a reload, a crash and a restart: see drafts.ts.
  const drafts = shown.flatMap(b => opened(ref, b.id) ?? []), draft = drafts.find(d => d.text.trim()) ?? drafts[0] ?? null, setDraft = (d: Draft) => writeDraft(ref, d);
  /** One you added, opened where it is. */
  const edit = draft ? null : v.comments.find(c => (c.state === "waiting" || c.state === "note") && !c.boards && shown.some(b => b.id === c.board_id) && unsent(c)?.mode === "edit") ?? null;
  const shut = () => { const d = draft && shutDraft(ref, draft.board), at = d && v.boards.find(b => b.id === d.board)?.slug; if (d && at) say("Not added. What you wrote is kept.", () => { reopen(ref, d); if (!live) showBoard(go, ref, at); }); };

  /* ---- your review ---- */
  const [adding, setAdding] = useState<Draft[]>([]), under_way = useRef(new Set<Promise<boolean>>()), sending = useRef(false), [picks_, repick] = useState(0), [whom, setWhom] = useState(false), [wanted, want] = useState<{ id: number } | null>(null);
  const review = useMemo(() => toSend(v), [v]), chosen_ = useMemo(() => pickedFor(ref), [ref, picks_]), choosePick = (to: number | null) => { pickFor(ref, to); repick(x => x + 1); };
  /** It joins the review. The box is free again at once; if that didn't work, the words are back in it. */
  const add = (d: Draft): Promise<boolean> => {
    const b = v.boards.find(b => b.id === d.board); if (!d.text.trim()) return Promise.resolve(false);
    if (!b) { reopen(ref, d); say("That board is gone. What you wrote is kept, and is there if the board comes back."); return Promise.resolve(false); } setAdding(a => [...a, d]);
    const does = (async () => {
      const ok = await act("comment", { board: `${ref}/${b.slug}`, el: d.el ?? undefined, rect: d.rect ?? undefined, text: d.text, trail: (!d.built && trailIn(d)) || undefined, built: d.built, to: null, send: false }); setAdding(a => a.filter(x => x !== d));
      if (!ok) { reopen(ref, d); return false; } store("commented", "yes");
      if (d.instead && now().variants.some(x => x.id === d.instead)) await act("choose", { id: d.instead, take: false, neither: true }, "Neither version is kept. Your comment is added.");
      return true;
    })();
    under_way.current.add(does); void does.finally(() => under_way.current.delete(does)); return does;
  };
  const addNow = () => { if (!draft?.text.trim()) return; sentDraft(ref, draft.board); void add(draft); };
  const save = async (c: Comment) => { const text = edited(c), u = unsent(c); writeEdit(c, null); if (text === null || (await act("draft", { id: c.id, text }))) return true; if (u) reopenEdit(c, u); return false; };
  const begun = (d: Draft) => {
    const was = draft; if (edit) void save(edit);
    // What you want instead of two versions decides something, so it isn't added on the way. "Neither" brings it back.
    if (was?.text.trim() && was.instead && !d.instead) { shutDraft(ref, was.board); say("What you want instead is kept. Neither brings it back."); beginDraft(ref, d); return; }
    if (was?.text.trim() && !was.instead && !(d.instead && sameThing(was, d))) { if (sameThing(was, d)) return; sentDraft(ref, was.board); void add(was); } else if (was && was.board !== d.board) sentDraft(ref, was.board);
    beginDraft(ref, d);
  };
  const saying = overall ? openWide(ref) : null;
  const addAll = async (): Promise<boolean> => {
    const w = openWide(ref); if (!w?.text.trim()) return true; const boards = v.boards.flatMap(b => (w.left.includes(b.slug) ? [] : b.slug)), c = v.comments.find(c => c.id === w.edit); if (!boards.length) { say("Pick the boards your comment is about first."); return false; } sentWide(ref);
    // Of one that you added before, only what is different is saved.
    const same = !!c && v.boards.every(b => boards.includes(b.slug) === c.boards!.some(x => x.id === b.id)), text = c && w.text.trim() === yourWords(c) ? undefined : w.text; if (c && same && text === undefined) return true;
    const does = act(w.edit === undefined ? "comment" : "draft", w.edit === undefined ? { design: ref, boards, text: w.text, to: null, send: false } : { id: w.edit, text, boards: same || c?.reply ? undefined : boards }); under_way.current.add(does); void does.finally(() => under_way.current.delete(does));
    if (await does) { store("commented", "yes"); return true; }
    if (!openWide(ref)) writeWide(ref, w); return false;
  };
  /** The words you are writing somewhere on this page count as well, because they go out with the rest. */
  const words = (draft?.text.trim() ? 1 : 0) + (saying?.text.trim() && saying.edit === undefined ? 1 : 0) + [...writings].filter(w => w.text.trim()).length, /** Those on some boards or all of them are in no box, so they are counted from the design. */ wideGoing = v.comments.filter((c: Comment) => c.going && c.boards), kept = review.length + adding.length + wideGoing.length, toGo = old ? 0 : kept + words;
  /** Adds whatever you are still writing. Then the design with all of it in there, or null when something couldn't be added. */
  const gather = async (): Promise<View | null> => {
    const on = draft, all = [on?.text.trim() ? (sentDraft(ref, on.board), add(on)) : true, edit ? save(edit) : true, overall ? addAll() : true, ...[...writings].map(w => !w.text.trim() || w.add()), ...under_way.current];
    if ((await Promise.all(all)).includes(false)) return null;
    // You may be in another design by now, and these still go out.
    const v = now(); return `${v.project.slug}/${v.design.slug}` === ref ? v : api<View>(`design?ref=${encodeURIComponent(ref)}`).catch(() => null);
  };
  const sendAll = async () => {
    if (sending.current || old) return; sending.current = true;
    try {
      const v = await gather(), cs = v ? toSend(v) : []; if (!v || !cs.length) return; const to = cs.map(c => aimOf(v, c, chosen_)), who = namesOf(v, to);
      if (to.includes(null)) { if (sidebar.shut) sidebar.show(); setWhom(true); say("No agent is here to get this. Your comments are kept."); return; }
      if (!(await act("send", { design: ref, to: cs.map((c, i) => [c.id, to[i]]) }, `Sent ${count(cs.length, "comment")} to ${who}.`))) return;
      choosePick(null); setWhom(false); commented(v.sessions.find(s => s.id === to[0])?.harness);
    } finally { sending.current = false; }
  };
  const openOne = (c: Comment) => {
    const at = v.boards.find(b => b.id === c.board_id)?.slug, here = c.boards ? overall : shown.some(b => b.id === c.board_id), go_ = () => { if (!here) go({ board: c.boards ? null : at, part: null, versions: false, version: null }); };
    if (c.going || c.fixed) { setHot(c.id); say(c.going ? "This is on its way. You can change it once it is there." : "Your Mac may have this already. You can change it once it’s there."); return; }
    if (c.state !== "waiting" && c.state !== "note") { want({ id: c.id }); setHot(c.id); if (!c.boards && live) go({ board: at, part: null }); else if (here) { if (hidden) reveal(); } else go_(); return; }
    // It is open already, so it stays as you changed it.
    if (here && (c.boards ? saying?.edit === c.id : edit?.id === c.id)) { document.querySelector<HTMLElement>(c.boards ? ".give textarea" : ".pop textarea")?.focus(); return; }
    if (draft?.text.trim() && !draft.instead) { sentDraft(ref, draft.board); void add(draft); } else if (draft) shutDraft(ref, draft.board);
    if (edit && edit.id !== c.id) void save(edit);
    if (c.boards) { if (overall) void addAll(); setPicked(null); beginWide(ref, { edit: c.id, text: yourWords(c), left: v.boards.flatMap(b => (c.boards!.some(x => x.id === b.id) ? [] : b.slug)) }); go_(); }
    else { if (unsent(c)?.mode !== "edit") writeEdit(c, "edit"); go_(); if (size.narrow) sidebar.set(true); }
  };
  // Leaving a board adds what you wrote there, like going on to something else on it does. What you want instead of two versions waits, because it decides something.
  const nowShown = useRef<number[]>([]); nowShown.current = shown.map(b => b.id); useEffect(() => () => { nowShown.current = []; }, []);
  const leaves = useRef((_: number[]) => {}); leaves.current = all => {
    // One that is still there, alone or among others now, wasn't left.
    const ids = all.filter(id => !nowShown.current.includes(id));
    for (const id of ids) { const d = opened(ref, id); if (d?.text.trim() && !d.instead) { sentDraft(ref, id); void add(d); } else leftBoard(ref, id); }
    for (const c of v.comments) if (ids.includes(c.board_id) && (c.state === "waiting" || c.state === "note") && unsent(c)?.mode === "edit") void save(c);
  };
  useEffect(() => { setBefore(false); setHot(null); setGone([]); const ids = shown.map(b => b.id); return () => leaves.current(ids); }, [shownAt]);
  useEffect(() => { setSide(1); }, [pick?.id]);
  // A board can be used as well as commented on. One that waits for you shows what it is about: the place you had clicked your way to.
  const first = pick ? undefined : inOrder(cs).find(c => c.state === "asked" || c.state === "done"), about = active ? first : undefined, start = draft ? draft.steps : about?.trail?.steps;
  // Where a board has a picture of its built page, both lie in the same place and one of them shows: what needs you is about one of the two, unless you say otherwise.
  const page = old ? null : pageOf(v, active), image = pictureOf(page), [chosen, choose] = useState<Face | "both" | null>(() => (draft?.built || edit?.built ? "built" : null)), one = chosen === "both" ? "built" : chosen, face: Face = active ? (image && !old ? one ?? faceOf(page, !!pick, about) : "design") : one ?? facesOf(v), real = face === "built";
  // What an agent changed by itself is said once it has stopped, and never beside what needs you, which says it already.
  const saw = useRef<Since | null>(null), on = (...states: string[]) => cs.some(c => states.includes(c.state)); saw.current = sinceOf(saw.current, old ? null : active, !!pick || done.length > 0 || needsYou(page));
  const since = active && saw.current && !saw.current.told && saw.current.hash !== active.hash && !on("asked", "sent", "working") && Date.now() - active.at > DRAWING ? saw.current : null, was = answered ?? since?.hash ?? null, [spots, point] = useState<Spots | null>(null), [sites, site] = useState<Sites | null>(null);
  const wasAll = useMemo(() => wideBefore(wides), [wides]), comparing = !!was || (overall && wasAll.size > 0); useEffect(() => { if (!comparing) setBefore(false); }, [comparing]);
  const sign = first?.id ?? (needsYou(page) ? `${page.state} ${page.image}` : pick ? "pick" : null);
  useLayoutEffect(() => { if (sign !== null && !draft) choose(null); }, [active?.id, sign]);
  // One that opens again is about the picture or the drawing, whichever it was begun on.
  useLayoutEffect(() => { const on = draft ?? edit; if (on && active && real !== !!on.built) choose(on.built ? "built" : "design"); }, [active?.id, !!draft, edit?.id]);
  /** Boards that are about to be handed over, by address. */
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null), building = !!picked && overall;
  useEffect(() => { if (picked && !building) setPicked(null); }, [building]);
  // What you are writing about all boards is kept like what you write about one.
  const giving = building || !!saying, ticked = useMemo(() => (saying ? new Set(v.boards.flatMap(b => (saying.left.includes(b.slug) ? [] : b.slug))) : picked), [saying, picked, v]);
  const sayAll = () => { setPicked(null); beginWide(ref); }, hush = () => { if (shutWide(ref)) say("Not added. What you wrote is kept.", () => { const w = saying!; if (w.edit === undefined) beginWide(ref); else writeWide(ref, { ...w, shut: false }); showBoard(go, ref, null); }); };
  const leavesAll = useRef(() => {}); leavesAll.current = () => { if (openWide(ref)?.text.trim()) void addAll(); else shutWide(ref); }; useEffect(() => (overall ? () => leavesAll.current() : undefined), [overall]);
  const use = useUse({ b: active, hash: pick && side === 2 ? pick.hash : active?.hash ?? "", first: start ?? [], mine: !!about || !!pick || needsYou(page), old: old || real, say, go: slug => { const to = v.boards.some(b => b.slug === slug); if (to) go({ board: slug, part: null, versions: false, version: null }); return to; } });
  useEffect(() => { if (about && !draft && !edit && !use.using && !use.resume && !sameSteps(about.trail?.steps ?? [], use.steps)) use.show(about.trail?.steps ?? []); }, [about?.id]);
  useEffect(() => { if (draft && !draft.built && (use.using || !sameSteps(draft.steps ?? [], use.steps))) use.show(draft.steps ?? []); }, [active?.id, !!draft]);
  useEffect(() => { if (active && edit && !edit.built && (use.using || !use.here(edit))) use.show(edit.trail?.steps ?? []); }, [edit?.id]);
  const over = () => { shut(); use.over(); }, begin = () => { if (edit) void save(edit); shut(); setBefore(false); choose("design"); use.use(); };
  const what = pick && named?.pick === pick.id ? named.name : null; // What both changed, known once it is drawn.
  useEffect(() => { if (active) window.scrollTo(0, 0); }, [active?.id]);
  // Having had it on screen for a second counts as having seen it.
  useEffect(() => {
    const now = shown.filter(b => b.seen < b.rev); if (!now.length) return; let t = 0;
    // A page behind other windows or tabs shows nothing to anyone.
    const look = () => { clearTimeout(t); if (document.visibilityState === "visible") t = window.setTimeout(() => { for (const b of now) void act("seen", { board: b.id, rev: b.rev }, undefined, () => true); }, 1000); };
    look(); document.addEventListener("visibilitychange", look); return () => { clearTimeout(t); document.removeEventListener("visibilitychange", look); };
  }, [shown.map(b => `${b.id} ${b.rev}`).join()]);

  const show = (slug: string) => go({ board: slug || null, part: null, versions: false, version: null });
  /** Boards you haven't seen yet, once the agent has stopped drawing them and isn't working on a comment there. */
  const picked_ = parts[0]?.kind === "first", fresh = old ? [] : order.filter(b => isUnseen(b) && Date.now() - b.at > DRAWING && !v.comments.some(c => c.board_id === b.id && (c.state === "sent" || c.state === "working")) && !wides.some(c => c.state !== "note" && c.state !== "waiting" && (c.state === "done" ? wasAll.has(b.id) : c.boards!.some(x => x.id === b.id))));
  const signOf = (slug: string) => v.needing.find(n => n.slug === slug)?.sign ?? "";
  const to = step({
    // An old version has nothing to decide, but the one that is open now can.
    ref: route.ref!, at: old ? null : active?.slug ?? (overall ? "" : null), order: after(["", ...order.map(b => b.slug)], live?.boards.at(-1)?.slug), far: v.elsewhere, passed, needing: old ? v.needing : [...(widely ? [""] : []), ...list.map(t => t.board.slug)].map(slug => ({ slug, sign: signOf(slug) })), fresh: fresh.filter(b => !live?.boards.includes(b)).map(b => ({ slug: b.slug, sign: `new ${b.rev}`, updated: b.seen > 0 })),
  });
  /** What the button says is what the next press does. Orange only when something else needs you and the open board doesn't. */
  const give = old || widely || list.length || fresh.length || toGo ? null : !may("build") ? null : offer(v), hand = give && { text: give.text, calm: true, key: "R", go: () => { hush(); choose(null); if (size.narrow) aside.set(true); setPicked(new Set(give.boards)); if (active || part || route.versions) go({ board: null, part: null, versions: false }); } };
  /** New boards of a group that fits side by side are looked at together. Then all of them are behind you. */
  const lead = (kind: string, slug: string) => { const p = kind === "new" && parts.find(p => !p.single && p.boards.some(b => b.slug === slug)); if (!p || p === live || !fits(p)) return show(slug); const all = new Map(passed); for (const b of fresh) if (p.boards.includes(b)) all.set(`${ref}/${b.slug}`, `new ${b.rev}`); passed = all; go({ board: null, part: p.name, versions: false, version: null }); };
  const next: Next = !("to" in to) ? hand : {
    text: to.kind === "need" ? needs(to.n, to.mine) : to.kind === "far" ? `Next: ${to.design}` : to.kind === "new" ? toSee(to.n, to.updated, picked_) : `${to.n} you skipped`,
    calm: to.mine || to.kind === "new" || to.kind === "again" || (to.kind === "far" && toGo > 0), fresh: to.kind === "new", go: () => { passed = to.passed; if (to.to.ref === route.ref) lead(to.kind, to.to.board); else go({ ...HOME, ...to.to }); },
  };
  const beyond = "to" in to ? to.beyond : null, others: Others = [...(beyond ? [{ where: beyond.designs > 1 ? `${beyond.designs} other designs` : beyond.design, what: needs(beyond.n), why: THERE, go: () => { passed = beyond.passed; go({ ...HOME, ...beyond.to }); } }] : []),
    ...(v.left.length ? [{ where: v.left.length > 1 ? `${v.left.length} other designs` : v.left[0]!.name, what: leftWith(v.left.reduce((a, l) => a + l.n, 0)), why: "Comments you wrote there and haven’t sent", go: () => go({ ...HOME, ref: v.left[0]!.ref }) }] : [])];
  /** It is the next thing to do once nothing is left to look at and nothing else here waits for an answer. */
  const out: Out = toGo > 0 ? { n: toGo, last: !("to" in to ? to.kind !== "far" : to.kind === "here"), all: v.boards.every(b => !b.by || b.seen >= b.rev), go: () => void sendAll() } : null;

  const neither = (from: Box | null) => { if (pick && active) choose("design"); if (!pick || !active) return;
    // What you were writing about the same thing is what you want instead. About something else, it is a comment of its own.
    const d: Draft = { board: active.id, el: from ? null : pick.el, rect: from ?? (pick.el ? null : { x: 0, y: 0, w: active.w, h: active.h }), name: pick.el ? what ?? "What both changed" : "The whole board", text: "", instead: pick.id }; begun(draft && (draft.instead || sameThing(draft, d)) ? { ...d, text: draft.text } : d); };
  const up = () => { if (active) go({ board: null }); else if (route.versions || old) go({ versions: false, version: null }); else if (route.part) go({ part: null }); else go({ ...HOME, project: v.project.slug }); };
  // An address from before the person moved a board leads to where it is now.
  const went = route.board && !active ? v.moved[route.board] : undefined; useEffect(() => { if (went) { const [p, d, b] = went.split("/"); go({ ...HOME, ref: `${p}/${d}`, board: b! }, true); } }, [went]);

  // The size: all of it, or as large as it was drawn. What you see of the thing you are writing about stays where it is, or else the middle of the window.
  const [actual, setSize] = useState(false), fixed = useRef<{ x: number; y: number; on: { x: number; y: number } } | null>(null), [placed, moved] = useState(0);
  const setActual = (a: boolean) => {
    const r = document.querySelector(".stage")?.getBoundingClientRect(), m = draft && document.querySelector(".stage > .mark:not(:has(button))")?.getBoundingClientRect(); if (!r || a === actual) return;
    const seen = m && m.bottom > 0 && m.top < innerHeight && m.right > 0 && m.left < innerWidth, on = seen ? { x: (Math.max(0, m.left) + Math.min(innerWidth, m.right)) / 2, y: (Math.max(0, m.top) + Math.min(innerHeight, m.bottom)) / 2 } : { x: innerWidth / 2, y: innerHeight / 2 };
    fixed.current = { x: (on.x - r.left) / r.width, y: (on.y - r.top) / r.height, on }; setSize(a);
  };
  // The page scrolls after everything on it was laid out, so the comment box has to find its place once more.
  useLayoutEffect(() => { const r = document.querySelector(".stage")?.getBoundingClientRect(), h = fixed.current; fixed.current = null; if (r && h) { window.scrollBy(r.left + h.x * r.width - h.on.x, r.top + h.y * r.height - h.on.y); moved(x => x + 1); } }, [actual]);
  const hint = !!active && !old && !real && !draft && !edit && !recall("commented") && !v.comments.length && !v.versions.some(x => x.asked.length);

  const pressed = useRef<{ at: number; back: () => void } | null>(null), pictures = !old && v.pages.some(p => p.image);
  /** B: what was there before the change, while that is what you see, and otherwise the design and the built page. */
  const flip = () => { if (comparing && !real) { setBefore(!before); return () => setBefore(before); } if (active ? !image : !pictures) return null; const other = real ? "design" : "built"; choose(other); return () => choose(chosen); };
  // Before the next key can come: with what the page showed a moment ago, a quick second press would do the wrong thing.
  useLayoutEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") { e.preventDefault(); go({ ...HOME, find: true }); return; }
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); if (toGo || (edit && kept)) void sendAll(); return; }
      if (giving) {
        if (e.key === "Escape" && !document.querySelector(".panel")) { if (saying) hush(); else setPicked(null); }
        else if (e.key === "Enter" && !typing(e) && !document.querySelector(".panel") && !(e.target as HTMLElement).closest?.("button")) { e.preventDefault(); document.querySelector<HTMLFormElement>(".give")?.requestSubmit(); }
        return;
      }
      if (e.key === "Escape" && !document.querySelector(".panel")) { if (use.using) use.stop(); else if (use.resume) begin(); else if (draft) shut(); else if (edit) { const c = edit, u = shutEdit(c); if (u) say("Not saved. What you wrote is kept.", () => writeEdit(c, "edit")); } else up(); return; }
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey || document.querySelector(".panel")) return;
      const button = (e.target as HTMLElement).closest?.("button, a");
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !draft && !edit) { const i = active ? order.indexOf(active) : live ? order.indexOf(e.key === "ArrowDown" ? live.boards[0]! : live.boards.at(-1)!) + (e.key === "ArrowDown" ? -1 : 1) : e.key === "ArrowDown" ? -1 : order.length, to = order[i + (e.key === "ArrowDown" ? 1 : -1)]; e.preventDefault(); if (to) go({ board: to.slug, part: null }); return; }
      if (e.repeat || draft || edit) return;
      if (active && !old && (e.key === "u" ? !use.using : e.key === "c" && use.using)) { e.preventDefault(); if (e.key === "u") begin(); else use.comment("pointer"); return; }
      if (e.key === "c" && several) { e.preventDefault(); sayAll(); return; }
      if (e.key === " " && !button) { e.preventDefault(); next?.go(); }
      else if (e.key === "r" && hand) { e.preventDefault(); hand.go(); }
      // Nothing is kept, answered or picked for comments you can't see: they show first, and so does a button that is out of view.
      else if (hidden && mine && ((e.key === "Enter" && !button) || /^[1-4]$/.test(e.key))) { e.preventDefault(); reveal(); }
      else if (e.key === "Enter" && !button) { const main = document.querySelector<HTMLElement>("[data-enter]"); if (main) { e.preventDefault(); if (!bring(main)) main.click(); } }
      else if (/^[1-4]$/.test(e.key)) {
        if (pick) { if (e.key === "1" || e.key === "2") setSide(Number(e.key) as 1 | 2); }
        else { const o = document.querySelector<HTMLElement>(`[data-answer="${e.key}"]`); if (o && !bring(o)) o.click(); }
      }
      else if (e.key === "0") setActual(!actual);
      else if (e.key === "b") { const back = flip(); pressed.current = back && { at: Date.now(), back }; }
    };
    // A tap on B switches, holding it only peeks.
    const lift = (e: KeyboardEvent) => { if (e.key === "b" && pressed.current) { if (Date.now() - pressed.current.at > 350) pressed.current.back(); pressed.current = null; } };
    addEventListener("keydown", down); addEventListener("keyup", lift); return () => { removeEventListener("keydown", down); removeEventListener("keyup", lift); };
  });

  // In a small window the list of versions opens by itself, and closes once you picked one.
  const loud = !quiet(cs, pick, page) || !!since, has = spot !== null && (loud || !!v.decided[spot]?.n), mine = active ? list.some(t => t.board.id === active.id) : overall && widely;
  // Beside the closed sidebar, what is said about a board shows by itself when it's your turn, and otherwise when you ask for it.
  const [said, setSaid] = useState<Turn | null>(null), [aim, setAim] = useState<number | null>(null), turn = useRef<Turn | null>(null);
  // Closing the sidebar while you write a reply takes it along.
  const aside: Side = { ...sidebar, set: shut => { if (shut && spot !== null && (cs.some(unsent) || (page && unsent(ofPage(page))))) setSaid({ board: spot, open: true }); sidebar.set(shut); } };
  const open = has && !size.narrow && aside.shut && (said && said.board === spot ? said.open : comes(turn.current, { board: spot, mine, busy: aim === spot || !!draft || !!edit }));
  turn.current = spot === null ? null : { board: spot, open: open || !aside.shut, beside: open };
  const hidden = has && (size.narrow ? !aside.shut : aside.shut && !open), reveal = () => (size.narrow ? aside.set(true) : setSaid({ board: spot!, open: true }));
  const left = sideOf(aside.shut, open); useGlide(left, !size.narrow);
  const { room, tall } = roomOf(size, left, air);
  const single = active && parts.find(p => p.boards.includes(active));
  const back = () => { if (use.steps.length) use.show([]); }, flips = (b: boolean) => { choose("design"); setBefore(b); };
  const talk = has ? <Talk key={spot} {...{ b: active, cs, pick, page, side, setSide, neither, hot, setHot }} under={size.narrow} before={before && !real} setBefore={flips} more={picks.length - 1} was={active ? !!answered : wasAll.size > 0} since={active && since && <Changed key={`since ${active.id}`} b={active} since={since} before={before && !real} setBefore={flips} {...{ point, back }} />} gone={new Set(gone)} here={use.here} bring={!active || use.using || draft || edit ? null : c => use.show(c.trail?.steps ?? [])} point={site} onName={name => pick && setNamed({ pick: pick.id, name })} /> : null;
  const only = out?.last ? null : to.kind === "here" ? "Only this one needs you" : !old && allBuilt(v) ? "Built. Nothing needs you" : !old ? heldBy(v) ?? (v.left.length ? "Nothing needs you here" : undefined) : undefined;
  const aims = [...review, ...wideGoing, ...[...adding, ...(draft?.text.trim() ? [draft] : [])].map(d => ({ to_session: null, board_id: d.board, boards: null, built: d.built ? {} as Comment["built"] : null })), ...(saying?.text.trim() && saying.edit === undefined ? [{ to_session: null, board_id: 0, boards: [], built: null }] : []), ...[...writings].flatMap(w => (w.text.trim() ? [{ to_session: w.to, board_id: active?.id ?? 0, boards: null, built: null }] : []))].map(c => aimOf(v, c, chosen_));
  // When Space leads to another design, building this one has a button of its own above it.
  const also = hand && next !== hand ? hand : null, sleeps = toGo ? waitLine(v, aims) : null, foot = <Foot next={next} others={others} out={out} note={sleeps && <p class="sleeps">{sleeps}</p>} also={(!old && stillToBuild(v) > 0 ? <Unbuilt /> : also && <button type="button" class="go calm" onClick={also.go}><span>{also.text}</span><Key>{also.key}</Key></button>)} nil={only} />;
  // In a small window what is said takes room from the board, but not while you are at it.
  const shares = useRef<{ board: number; is: "pick" | boolean } | null>(null), tight = active && aim === active.id && shares.current?.board === active.id ? shares.current.is : pick ? "pick" : loud; shares.current = active && { board: active.id, is: tight };
  const high = size.narrow ? (talk && tight === "pick" ? Math.max(tall * .3, tall - strip - choiceOf(size.vw)) : talk && tight ? tall * .72 : tall - strip) : tall + air - strip, pair = active && image && !old && !size.narrow ? pairOf(active, room, high) : 0, /** Both show, side by side, unless you want only one. */ both = pair > 0 && real && chosen !== "built",
    fit = both ? pair : active ? scaleOf(active, room, high, size.narrow && pick ? .4 : undefined) : 1, k = actual ? 1 : fit, beside = both ? active!.w * k + PAIR : 0, lone = active ? placeOf(active, k, room - beside, talk && size.narrow ? 0 : high) : { x: 0, y: 0 }, place = { x: lone.x + beside, y: lone.y };
  // Less may be said below than before, and a shorter page would scroll the board away under you.
  const least = size.narrow && active && aim === active.id && scrollY ? scrollY + innerHeight : undefined;
  const versions = route.versions || old, rail = <Rail up={active ? "All boards" : versions ? v.design.name : part ? "All boards" : v.project.name} to={up} find={() => go({ ...HOME, find: true })} version={versions ? `Version ${v.version}` : null} said={has ? { of: active ? "this board" : "all boards", open, mine, flip: () => setSaid({ board: spot!, open: !open }) } : null} crew others={others} out={out} send={also} next={next} nil={only ?? undefined} />;
  const several = overall && v.boards.length > 1, see = { face: giving ? "design" as const : face, picked: giving ? ticked : null, verb: saying ? "Comment on" : "Build", was: wasAll, before: before && overall && !real, flip: (slug: string) => saying ? !v.comments.find(c => c.id === saying.edit)?.reply && writeWide(ref, { ...saying, left: saying.left.includes(slug) ? saying.left.filter(s => s !== slug) : [...saying.left, slug] }) : setPicked(p => { const n = new Set(p); if (!n.delete(slug)) n.add(slug); return n; }) }, /** In a small window what is said about all boards comes before them, or many boards would push it out of sight. */ upper = overall && loud, under = (upper && size.narrow ? tall * .72 : tall) - (pictures || several ? strip - (size.narrow ? 0 : air) : 0);
  const look = !old && page && (image || page.state !== "out") ? { face, set: (f: Face | "both") => { if (f !== "design") setBefore(false); choose(f); }, can: !!image, keyed: !was || real, both: pair ? both : undefined, url: page.url, runs: runsOn(v, page),
    says: !image ? "No picture of the built page yet" : both ? (needsYou(page) && page.differs?.length ? "Point at a line in the list to see it in both" : `${Tap} the built page to comment`) : <><Says face={face} b={active!} page={page} small={size.narrow} />{real && !draft && !size.narrow && `. ${Tap} it to comment`}</> } : null;
  // While the Mac is away, sending is offered in the corner, which says what happens then.
  const asleep = way.useAsleep(), who = toGo ? namesOf(v, aims) : null, goes = useRef(sendAll), writing = !!draft || !!edit; goes.current = sendAll; useEffect(() => { offerSend(toGo ? { n: toGo, who, writing, send: () => void goes.current() } : null); return () => offerSend(null); }, [toGo, who, writing]);
  const mine_: Review = { aims, gather, n: toGo, kept, send: sendAll, open: openOne, on: edit?.id ?? saying?.edit ?? null, wanted, to: chosen_, pick: choosePick };
  return <LookCtx.Provider value={see}><ReviewCtx.Provider value={mine_}><Frame {...{ left, rail, least }} side={aside} over={size.narrow && upper ? talk : null} under={size.narrow && !upper ? talk : null} beside={open && overall ? <><div class="row"><Icon i="all" /><span class="n">All boards</span><StateAll /></div><div class="said">{talk}</div></> : open && active && single ? <><div class="row"><Shape w={active.w} h={active.h} /><span class="n"><Named b={active} p={single} /></span><State b={since ? changedOnly(active) : active} list={list} /></div><div class="said">{talk}</div></> : null}
    bar={active ? { up: "All boards", to: up, where: v.design.name, name: shortName(active), next, others, out: asleep ? null : out } : { up: route.versions ? v.design.name : v.project.name, to: up, name: route.versions ? "Versions" : part?.name ?? v.design.name, next, others, out: asleep ? null : out }}
    list={versions ? <Versions /> : <Boards {...{ parts, list, active, foot }} who={<>{!old && <Missing id={v.design.id} />}{toGo ? <Toward open={whom} set={setWhom} /> : <Crew />}</>} still={!!since} talk={size.narrow || aside.shut ? null : talk} tall={size.vh} />}>
    {active ? <><Board key={active.id} b={active} {...{ k, place, placed, room, cs, pick, was, before: before && !real, draft, setDraft, begin: begun, shut, edit, hot, setHot, onGone: setGone, use }} add={addNow} save={c => void save(c)} built={real && image ? { page: page! } : null} image={image} onAim={on => setAim(on ? active.id : null)} hash={pick && side === 2 ? pick.hash : active.hash} spots={real ? sites?.built ?? null : sites && !use.using && !use.steps.length && !before ? sites.design : since && !use.using && (before || !use.steps.length) ? spots?.[before ? "was" : "now"] ?? null : null} twin={both ? { spots: sites?.design ?? [], alone: () => choose("design") } : null} /><Strip {...{ fit, actual, setActual, hint, over, look }} use={old || real ? null : { ...use, use: begin }} left={leftOf(room, size.vw, air)} width={room} /></>
      : live ? <Abreast part={live} {...{ list, room, draft, setDraft, begin: begun, shut, add: addNow, edit, save: (c: Comment) => void save(c), hot, setHot, say, vw: size.vw }} tall={tall + air - strip} />
      : <>{part ? <Together {...{ part, list, room }} tall={under} /> : <All {...{ list, parts, room }} tall={under} />}{(pictures || several) && !giving && <Under look={pictures ? { face, set: choose, keyed: !comparing || real } : null} ask={several ? sayAll : null} left={leftOf(room, size.vw, air)} width={room} />}</>}
  </Frame>{building ? <Give close={() => setPicked(null)} /> : saying && <GiveAll close={hush} add={() => void addAll()} />}</ReviewCtx.Provider></LookCtx.Provider>;
}

/** The same round, starting after this one. */
const after = (all: string[], at: string | undefined) => { const i = at === undefined ? -1 : all.indexOf(at); return [...all.slice(i + 1), ...all.slice(0, i + 1)]; };

/** A newer build is running: says so quietly, and never reloads by itself. */
function Update() {
  const [out, set] = useState<string | null>(null), [later, hide] = useState<string | null>(null);
  useEffect(() => {
    if (RUNNING === "dev") return; let asked = Date.now();
    const ask = async () => { asked = Date.now(); try { const n = newerBuild(RUNNING, await way.newest()); if (n) set(n); } catch {} };
    const back = () => { if (document.visibilityState === "visible" && Date.now() - asked > ON_RETURN_AFTER) void ask(); }, t = setInterval(ask, EVERY);
    document.addEventListener("visibilitychange", back); addEventListener("focus", back); addEventListener("reconnected", ask); return () => { clearInterval(t); document.removeEventListener("visibilitychange", back); removeEventListener("focus", back); removeEventListener("reconnected", ask); };
  }, []);
  return out && out !== later ? <div class="slip"><p>A new version is out.</p><div class="does"><button type="button" class="btn main" onClick={() => location.reload()}>Refresh</button><button type="button" class="btn quiet" onClick={() => hide(out)}>Later</button></div></div> : null;
}
