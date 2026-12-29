/** Using a board: its own scripts run in a frame that is shut off from everything, and this is what goes back and forth. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Ask, Reached, Rect4, Snap, Tell } from "../inside";
import { sameSteps, stepsOf, type Step } from "../steps";
import { type Board as B, type Comment, Tap, shortName } from "./lib";
import { Key, Live } from "./parts";
import { way } from "./wire";

const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null), str = (x: unknown, most = 200) => (typeof x === "string" ? x.slice(0, most) : "");
const rects = (x: unknown): Rect4[] => (Array.isArray(x) ? x.slice(0, 80).flatMap(r => { const [x, y, w, h] = [num(r?.x), num(r?.y), num(r?.w), num(r?.h)]; return x === null || y === null || w === null || h === null ? [] : [{ x, y, w, h }]; }) : []);
/** What a frame says is read with care: a board's script can say it too. Nothing here decides anything for the person. */
export function heard(data: unknown): Tell | null {
  const m = (data as { tackboard?: Record<string, any> } | null)?.tackboard; if (typeof m !== "object" || m === null) return null;
  switch (m.is) {
    case "ready": case "unsealed": case "touched": return { is: m.is };
    case "left": return { is: "left", from: str(m.from) };
    case "steps": return { is: "steps", steps: stepsOf(m.steps) };
    case "reached": { const done = num(m.reached?.done), of = num(m.reached?.of), works = num(m.works); return done === null || of === null ? null : { is: "reached", reached: { done, of }, works: works ?? 0 }; }
    case "dead": { const x = num(m.x), y = num(m.y); return x === null || y === null ? null : { is: "dead", at: str(m.at, 400), name: str(m.name, 60), x, y, out: typeof m.out === "string" ? str(m.out, 80) : null, blank: m.blank === true, works: rects(m.works) }; }
    case "go": return typeof m.board === "string" && /^[a-z0-9][a-z0-9-]{0,99}$/.test(m.board) ? { is: "go", board: m.board } : null;
    case "key": return m.meta === true ? (m.key === "k" ? { is: "key", key: "k", meta: true } : null) : ["b", "c", "r", "u", "s", "0", "?", " ", "ArrowUp", "ArrowDown", "Escape"].includes(m.key) ? { is: "key", key: m.key, meta: false } : null;
    case "snap": {
      const s = m.snap, id = num(m.id), x = num(s?.at?.x), y = num(s?.at?.y); if (id === null || typeof s?.html !== "string" || s.html.length > 24e6) return null;
      return { is: "snap", id, snap: { html: s.html, steps: stepsOf(s.steps), at: x === null || y === null ? null : { x, y }, scroll: (Array.isArray(s.scroll) ? s.scroll : []).slice(0, 200).flatMap((r: any): Snap["scroll"] => (typeof r?.[0] === "string" && num(r[1]) !== null && num(r[2]) !== null ? [[r[0].slice(0, 400), r[1], r[2]]] : [])) } };
    }
    default: return null;
  }
}

/** Asks the frame to hold still. Null when it doesn't answer, because a script keeps it busy. */
export type Asks = () => Promise<Snap | null>;
type RunProps = { hash: string; w: number; h: number; scale: number; name: string; /** What to do again before it is shown. */ steps: Step[]; /** It can be clicked. */ using: boolean; show: boolean; asks: { current: Asks | null }; on: (m: Tell, hash: string) => void; /** It went somewhere else, which shows as an empty page. */ left: () => void };
/** The frame. When the board changes, the new one is brought to the same place behind the old one, and then takes over. */
export function Run({ hash, w, h, scale, name, steps, using, show, asks, on, left }: RunProps) {
  const [up, set] = useState<string | null>(null), frames = useRef(new Map<string, HTMLIFrameElement>()), loads = useRef(new Map<string, number>()), now = useRef({ steps, on, left, up, hash }); now.current = { steps, on, left, up, hash };
  const list = up && up !== hash ? [up, hash] : [hash], n = useRef(0), waits = useRef(new Map<number, (s: Snap) => void>()), say = (x: string, m: Ask) => frames.current.get(x)?.contentWindow?.postMessage(m, "*");
  /** Known from what the frame says on its way out, or from a second load. Whichever comes first counts, once. */
  const went = (x: string) => { if (loads.current.get(x) === -1) return; loads.current.set(x, -1); now.current.left(); };
  // Before the first of them can have loaded: each says only once that it is ready.
  useLayoutEffect(() => {
    const hear = (e: MessageEvent) => {
      const x = [...frames.current].find(([, f]) => f.contentWindow === e.source)?.[0], m = heard(e.data), c = now.current; if (m?.is === "left" && (x || !e.source) && frames.current.has(m.from)) return went(m.from); if (!x || !m) return;
      if (m.is === "ready") say(x, { ask: "begin", steps: c.steps });
      else if (m.is === "snap") { waits.current.get(m.id)?.(m.snap); waits.current.delete(m.id); }
      else if (m.is === "unsealed") { if (x === c.hash) c.on(m, x); }
      else if (m.is === "reached") { if (x !== c.hash) return; now.current.up = x; set(x); c.on(m, x); }
      else if (x === c.up) c.on(m, x);
    };
    addEventListener("message", hear); return () => removeEventListener("message", hear);
  }, []);
  asks.current = () => { const x = now.current.up; if (!x) return Promise.resolve(null); const id = ++n.current; return new Promise<Snap | null>(ok => { const t = setTimeout(() => { waits.current.delete(id); ok(null); }, 2500); waits.current.set(id, s => { clearTimeout(t); ok(s); }); say(x, { ask: "snap", id }); }); };
  useEffect(() => () => { asks.current = null; }, []);
  useEffect(() => { if (using && up) frames.current.get(up)?.focus({ preventScroll: true }); }, [using, up]);
  return <>{list.map(x => { const top = x === up; return <iframe key={x} ref={f => { if (f) frames.current.set(x, f); else { frames.current.delete(x); loads.current.delete(x); } }} class={`run${show && top ? " on" : ""}${using && top ? " can" : ""}`} src={way.use.at(x)} sandbox="allow-scripts allow-forms" title={`${name}, in use`} inert={!(using && top)} aria-hidden={!(using && top)} scrolling="no"
    onLoad={() => { const k = loads.current.get(x) ?? 0; if (k > 0) went(x); else if (!k) { loads.current.set(x, 1); void way.use.fill?.(frames.current.get(x)!.contentWindow!, x).catch(() => {}); } }} style={{ width: w, height: h, transform: `scale(${scale})` }} />; })}</>;
}
/** An earlier board, brought to the same place: what was there before the change. */
export function Past({ hash, steps, name, w, h, scale }: { hash: string; steps: Step[]; name: string; w: number; h: number; scale: number }) {
  const asks = useRef<Asks | null>(null), [held, set] = useState<Held | null>(null);
  return <><Live hash={hash} held={held} w={w} h={h} scale={scale} onDoc={() => {}} />{!held && <Run {...{ hash, steps, name, w, h, scale, asks }} using={false} show={false} left={() => {}} on={m => { if (m.is === "reached") void asks.current?.().then(s => s && set({ hash, snap: s, n: ++counted })); }} />}</>;
}

/** A board held where a script had taken it. */
export type Held = { hash: string; snap: Snap; n: number };
export type Dead = Extract<Tell, { is: "dead" }>;
/** What to start a comment on once the board holds still: where the pointer was, or what was clicked and did nothing. */
export type Aim = { x: number; y: number } | { at: string };
type At = { board: number; run: number; steps: Step[]; held: Held | null; reached: Reached | null; works: number | null; shut: boolean };
type From = { name: string; start: string };
let counted = 0;

/**
 * Where the open board is: as it was drawn, or somewhere its scripts took it. `using` stays on from board to board.
 * What was done is kept as steps, so the same place can be found again on a board that has changed since.
 */
export function useUse({ b, hash, first, mine, old, go, say }: { b: B | null; hash: string; /** Where to start: at the comment that needs you. */ first: Step[]; mine: boolean; old: boolean; go: (slug: string) => boolean; say: (t: string) => void }) {
  const fresh = (steps: Step[] = []): At => ({ board: b?.id ?? 0, run: ++counted, steps, held: null, reached: null, works: null, shut: false }), link = useRef<From | null>(null);
  const [using, setUsing] = useState(false), [kept, put] = useState<At>(() => fresh(first)), [dead, setDead] = useState<Dead | null>(null), [aim, setAim] = useState<Aim | null>(null), [resume, setResume] = useState(false), [from, setFrom] = useState<From | null>(null), asks = useRef<Asks | null>(null);
  // Another board starts afresh, already in the render that first shows it.
  const id = b?.id ?? 0, last = useRef(kept), at = kept.board === id ? kept : last.current.board === id ? last.current : fresh(link.current ? [] : first); last.current = at;
  const live = useRef({ at, using, b, hash }); live.current = { at, using, b, hash };
  const set = useCallback((f: (a: At) => At) => { const now = live.current.at.board; put(k => f(k.board === now ? k : live.current.at)); }, []);
  useLayoutEffect(() => { put(at); setDead(null); setAim(null); setResume(false); setFrom(link.current); if (mine && !link.current) setUsing(false); link.current = null; }, [id]);

  const start = (steps: Step[] = []) => { setDead(null); setAim(null); setResume(false); set(() => fresh(steps)); };
  const over = () => { start(); if (from) { setFrom(null); go(from.start); } };
  /** From using to commenting. The board stays where it is, and what you pointed at is what the comment is about. */
  const comment = (what: "pointer" | null, back = true) => {
    if (!live.current.using) return; const run = live.current.at.run, was = live.current.at.works !== null, on = what && (dead && !dead.out && !dead.blank ? { at: dead.at } : what); setDead(null);
    void (asks.current?.() ?? Promise.resolve(null)).then(s => {
      if (live.current.at.run !== run) return;
      if (s) set(a => ({ ...a, steps: s.steps, reached: null, held: { hash: live.current.hash, snap: s, n: ++counted } })); else { if (was) say("This board stopped answering. Here it is as it was drawn."); start(); }
      setUsing(false); setResume(!!s && back); setAim(s && on ? (on === "pointer" ? s.at : on) : null);
      (document.activeElement as HTMLElement | null)?.blur?.(); window.focus(); // The keys are Tackboard's again.
    });
  };
  const on = (m: Tell, hash: string) => {
    const now = live.current;
    if (m.is === "steps") { if (now.using) { setDead(null); set(a => ({ ...a, steps: m.steps })); } }
    else if (m.is === "touched") setDead(null);
    else if (m.is === "unsealed") set(a => ({ ...a, shut: true }));
    else if (m.is === "reached") { set(a => ({ ...a, reached: m.reached, works: m.works })); if (!now.using) void asks.current?.().then(s => s && !live.current.using && live.current.at.run === now.at.run && set(a => ({ ...a, held: { hash, snap: s, n: ++counted } }))); }
    else if (!now.using) return;
    else if (m.is === "key" && m.key === "Escape") key(m);
    // The rest follows something the person did in there a moment ago, or it is a script by itself.
    else if (navigator.userActivation?.isActive === false) return;
    else if (m.is === "dead") setDead(m);
    else if (m.is === "go") {
      const b = now.b!; if (m.board === b.slug) return over();
      link.current = { name: shortName(b), start: from?.start ?? b.slug }; if (!go(m.board)) { link.current = null; say(`This leads to a board called “${m.board}”, which isn’t in this design.`); }
    } else if (m.is === "key" && m.key !== "u") key(m);
  };
  const key = (m: Extract<Tell, { is: "key" }>) => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: m.key, metaKey: m.meta, bubbles: true, cancelable: true }));
  const held = at.held && (at.held.hash === hash || at.steps.length) ? at.held : null, on_ = using && !!b && !old, r = at.reached, short = r && r.done < r.of;
  const says = old || !b ? null : short ? `The board has changed: only the first ${r.done} of ${r.of} steps still work` : on_ ? (at.shut ? "This browser can’t shut the board off, so its scripts don’t run" : from ? `From ${from.name}` : at.works === 0 ? "Nothing on this board reacts yet" : `${Tap}s go to the design`) : resume ? "The board holds still while you comment" : null;
  return {
    using: on_, steps: at.steps, held, run: at.run, dead, aim, aimed: () => setAim(null), asks, on, over, comment, resume, says, warns: !!says && (!!short || (on_ && (!!at.shut || (!from && at.works === 0)))),
    use: () => { setAim(null); setResume(false); setUsing(true); set(a => ({ ...a, reached: null })); }, /** Out of using, and not to come back to it with Esc. */ stop: () => comment(null, false),
    /** The frame is there to be used, or to find the place something was said about. */
    runs: !!b && !old && (using || resume || at.steps.length > 0), dirty: at.steps.length > 0 || (on_ && !!from),
    /** The board on screen is where the steps lead, not on its way there. */
    settled: !at.steps.length || (!!held && held.hash === hash), here: (c: Comment) => sameSteps(c.trail?.steps ?? [], at.steps),
    show: (steps: Step[]) => { setUsing(false); start(steps); },
    /** Its script went for another address. It gets no second try by itself. */
    left: () => { say("This board’s script tried to open another page, so Tackboard stopped it."); setUsing(false); start(); },
  };
}
export type Using = ReturnType<typeof useUse>;

/** What a click that did nothing gets: what does work, for a moment, and a way to ask for it. */
export function Nothing({ dead, k, w, h, ask }: { dead: Dead; k: number; w: number; h: number; ask: () => void }) {
  const [gone, set] = useState(false), me = useRef<HTMLDivElement>(null), [at, put] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => { set(false); const t = setTimeout(() => set(true), 6000); return () => clearTimeout(t); }, [dead]);
  useLayoutEffect(() => { const e = me.current; if (!e) return; const r = { w: e.offsetWidth, h: e.offsetHeight }, x = Math.max(6, Math.min(w - r.w - 6, dead.x * k - r.w / 2)), under = dead.y * k + 30; put({ x, y: under + r.h > h - 6 ? dead.y * k - r.h - 16 : under }); }, [dead, k]);
  return <>{dead.works.map((r, i) => <i key={`${dead.x} ${dead.y} ${i}`} class="works" aria-hidden="true" style={{ left: r.x * k - 3, top: r.y * k - 3, width: r.w * k + 6, height: r.h * k + 6 }} />)}
    {!dead.blank && !gone && <div ref={me} class="dead" role="status" style={{ left: at?.x ?? 0, top: at?.y ?? 0, opacity: at ? "1" : "0" }}><span>{dead.out ? `This leads to ${dead.out}, outside the design` : "Nothing happens here yet"}</span>{!dead.out && <button type="button" class="btn" onClick={ask}>Ask for it <Key>C</Key></button>}</div>}</>;
}
