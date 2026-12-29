/** The Phones window: the code that connects one, and the ones that are connected. */
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { ask, inApp } from "./app";
import { ago, api } from "./lib";
import { Icon } from "./parts";
import { qr, shapeOf } from "./qr";
import { Line, Tog, saysWrong, useTall } from "./start";
import { way } from "./wire";

export type Phones = { go: string; name: string; state: "off" | "calling" | "on" | "lost" | "old"; awake: boolean; most: number; unplaced: { id: string; from: string; about: string; why: "archived" | "empty" | "gone"; text: string }[]; phones: { id: string; name: string; added: number; seen: number | null; here: boolean }[]; code: { url: string | null; until: number } | null };
/** As it is now, and whenever it changes. */
export function usePhones() {
  const [p, set] = useState<Phones | null>(null), [wrong, say] = useState<string | null>(null), [, tick] = useState(0);
  const look = useCallback(async () => { try { set(await api<Phones>("phones")); } catch (e) { say(saysWrong(e)); } }, []);
  useEffect(() => { const t = setInterval(() => tick(n => n + 1), 30_000), off = way.hear({ change: () => void look(), up: () => say(null), down: () => say("Tackboard isn’t answering. Try again in a moment.") }); return () => { clearInterval(t); off(); }; }, []);
  const act = async (what: string, b: object = {}) => { say(null); try { set(await api<Phones>(what, b)); } catch (e) { say(saysWrong(e)); } };
  return { p, wrong, act };
}
/** When it was last here, as a sentence goes on. */
export const last = (x: Phones["phones"][number]) => (x.here ? "Here now" : x.seen ? `Last here ${ago(x.seen).replace(/^Y/, "y")}` : "Not here yet");
const LOCKED = <p class="fine">Your designs stay on this Mac. On the way to your phone they pass through our server, locked. Only your Mac and your phone have the key.</p>;
const JUST = 10 * 60_000;

function Scan({ p, making, again, shut }: { p: Phones; making: boolean; again: () => void; shut: () => void }) {
  const url = p.code?.url ?? null, shape = useMemo(() => { const m = url ? qr(url) : null; return m && { d: shapeOf(m), n: m.length + 2 }; }, [url]), [slow, late] = useState(false);
  useEffect(() => { late(false); const t = setTimeout(() => late(true), 4000); return () => clearTimeout(t); }, [p.code?.until, !!url]);
  const [title, says, fine] = !p.code && !making ? ["This code has run out", "Each one works once, for 5 minutes.", null] : p.state === "old" ? ["Update Tackboard first", "Our server needs a newer version than this one.", null]
    : url || !slow ? ["Point your phone’s camera here", "Open the link it shows, then tap Connect.", "This code works once, for 5 minutes."] : ["Our server isn’t answering", "Is this Mac online? The code shows here as soon as it is.", null];
  return <main class="own set scan"><div class="wintitle">Phones</div><div class="sheet"><div class="code">{shape && <svg viewBox={`0 0 ${shape.n} ${shape.n}`} role="img" aria-label="The code for your phone" shape-rendering="crispEdges"><path d={shape.d} /></svg>}</div>
    <div role="status"><p class="what">{title}</p><p>{says}</p>{!p.code && !making ? <button type="button" class="btn main" onClick={again}>Show a new code</button> : fine && <p class="fine">{fine}</p>}</div></div>
    <div class="beneath">{LOCKED}<button type="button" class="btn" onClick={shut}>{p.code || making ? "Cancel" : "Close"}</button></div></main>;
}
export function PhonesPage() {
  const { p, wrong, act } = usePhones(), [scan, set] = useState(false), [making, make] = useState(false), began = useRef(false), had = useRef<number | null>(null), now = useRef(p); now.current = p;
  const begin = () => { had.current = now.current!.phones.length; set(true); make(true); void act("phone-code").then(() => make(false)); }, stop = () => { set(false); if (now.current?.code) void act("phone-code-over"); };
  // With no phone yet there is only one thing to do here. The window is put away and not closed, so it can come back to this.
  useEffect(() => { if (p && !began.current) { began.current = true; if (!p.phones.length) begin(); } }, [p]);
  useEffect(() => { const shown = () => { if (now.current && !now.current.phones.length && !now.current.code) begin(); }; addEventListener("shown", shown); addEventListener("shut", stop); return () => { removeEventListener("shown", shown); removeEventListener("shut", stop); }; }, []);
  // One more than before: the code was used.
  useEffect(() => { if (p && scan && !p.code && had.current !== null && p.phones.length > had.current) { had.current = null; set(false); } }, [p]);
  useTall([!!p, scan]); if (!p) return wrong ? <main class="own set"><p class="fine wrong" role="alert">{wrong}</p></main> : null;
  const shut = () => { stop(); if (!p.phones.length) { if (inApp) void ask({ close: true }); else history.back(); } };
  if (!began.current && !p.phones.length) return null;
  if (scan) return <><Scan p={p} making={making} again={begin} shut={shut} />{wrong && <p class="own fine wrong lone" role="alert">{wrong}</p>}</>;
  return <main class="own set"><div class="wintitle">Phones</div><div class="sheet">
    {p.phones.map(x => <Line key={x.id} icon={<Icon i="phone" s={26} />} name={x.name} says={Date.now() - x.added < JUST ? `Connected ${ago(x.added)}. Not yours? Disconnect it.` : last(x)}><button type="button" class="btn" aria-label={`Disconnect ${x.name}`} onClick={() => void act("phone-out", { id: x.id })}>Disconnect</button></Line>)}
    {p.phones.length < p.most ? <Line icon={<Icon i={p.phones.length ? "plus" : "phone"} s={26} />} name={p.phones.length ? "Another phone" : "Open your designs on your phone"} says={p.phones.length ? "Or a tablet" : "From anywhere, while this Mac is awake"}><button type="button" class="btn" onClick={begin}>Connect</button></Line> : <Line icon={<Icon i="plus" s={26} />} name="Another phone" says={`${p.most} are connected, and that is the most. Disconnect one first.`} />}</div>
    <div class="sheet"><Line name="Keep this Mac awake while it’s plugged in" says="So your phone can reach it. The screen still turns off."><Tog name="Keep this Mac awake while it’s plugged in" on={p.awake} set={on => void act("keep-awake", { on })} /></Line></div>
    {(p.state === "lost" || p.state === "old") && <p class="fine wrong" role="status">{p.state === "old" ? "Your phones can’t reach this Mac until you update Tackboard." : "Our server isn’t answering, so your phones can’t reach this Mac right now. It keeps trying."}</p>}{wrong && <p class="fine wrong" role="alert">{wrong}</p>}{LOCKED}</main>;
}
/** The same in Settings, in a line. */
export function PhonesRow() {
  const { p, wrong } = usePhones(); if (!p) return null; const all = p.phones, lately = [...all].sort((a, b) => Number(b.here) - Number(a.here) || (b.seen ?? 0) - (a.seen ?? 0))[0], open = () => { if (inApp) void ask({ show: "phones" }); else location.assign("/-/phones"); };
  return <><h2>Phones</h2><div class="sheet">{lately ? <Line icon={<Icon i="phone" s={26} />} name={all.length > 1 ? `${all.length} phones` : lately.name} says={`Can open your designs. ${last(lately)}`}><button type="button" class="btn" onClick={open}>Phones…</button></Line>
    : <Line icon={<Icon i="phone" s={26} />} name="Open your designs on your phone" says="From anywhere, while this Mac is awake"><button type="button" class="btn main" onClick={open}>Connect a phone</button></Line>}</div>{wrong && <p class="fine wrong" role="alert">{wrong}</p>}</>;
}
