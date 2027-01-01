/** The window for your other devices: the Macs and phones that are connected, and the codes that connect one more. */
import type { ComponentChildren } from "preact";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Macs as Service } from "../macs/macs";
import { ask, inApp } from "./app";
import { ago, api } from "./lib";
import { Icon } from "./parts";
import { qr, shapeOf } from "./qr";
import { Copy, Line, Tog, saysWrong, useTall } from "./start";
import { way } from "./wire";

export type Phones = { go: string; name: string; state: "off" | "calling" | "on" | "lost" | "old"; awake: boolean; most: number; unplaced: { id: string; from: string; about: string; why: "archived" | "empty" | "gone" | "away" | "deleted" | "late"; text: string }[]; phones: { id: string; name: string; added: number; seen: number | null; here: boolean }[]; code: { url: string | null; until: number } | null };
export type Macs = ReturnType<Service["view"]>;
type Mac = Macs["macs"][number]; type Kind = "phone" | "mac";
/** As it is now, and whenever it changes. */
export function useDevices() {
  const [p, setP] = useState<Phones | null>(null), [m, setM] = useState<Macs | null>(null), [wrong, say] = useState<string | null>(null), [, tick] = useState(0);
  const look = useCallback(async () => { try { const [p, m] = await Promise.all([api<Phones>("phones"), api<Macs>("macs")]); setP(p); setM(m); } catch (e) { say(saysWrong(e)); } }, []);
  useEffect(() => { const t = setInterval(() => tick(n => n + 1), 30_000), off = way.hear({ change: () => void look(), up: () => say(null), down: () => say("Tackboard isn’t answering. Try again in a moment.") }); return () => { clearInterval(t); off(); }; }, []);
  /** False when it didn't work. The page says why. */
  const act = async (what: string, b: object = {}) => { say(null); try { const x = await api<Phones & Macs>(what, b); if ("macs" in x) setM(x); else setP(x); return true; } catch (e) { say(saysWrong(e)); return false; } };
  return { p, m, wrong, say, act };
}
/** When it was last here, as a sentence goes on. */
export const last = (x: { here: boolean; seen: number | null }) => (x.here ? "Here now" : x.seen ? `Last here ${ago(x.seen).replace(/^Y/, "y")}` : "Not here yet");
const JUST = 10 * 60_000, NEW = (at: number) => `Connected ${ago(at)}. Not yours? Disconnect it.`;
/** How it stands with another Mac. */
export function stands(x: Mac): string {
  if (Date.now() - x.added < JUST && !x.behind && !x.full) return NEW(x.added); if (x.here) return "The same boards. Here now";
  return `${last(x)}. ${x.behind ? "Its last changes are missing." : x.full ? "The rest goes there when both are awake." : "It catches up when it is back."}`;
}
const LOCKED = "Your designs stay on this Mac. On the way to your phone they pass through our server, locked. Only your Mac and your phone have the key.";
const keeps = (n: number) => `${n > 1 ? "All your Macs" : "Both Macs"} keep all your designs. Between them, changes pass through our server, locked. Only your devices have the key.`;
/** One thing to do, and what belongs to it under the card. */
const Card = ({ title, says, children, cls = "", beneath }: { title: string; says?: ComponentChildren; children?: ComponentChildren; cls?: string; beneath?: ComponentChildren }) => <main class={`own set one ${cls}`}><div class="wintitle">Your other devices</div><div class="sheet"><h1>{title}</h1>{says && <p class="say">{says}</p>}{children}</div>{beneath && <div class="beneath">{beneath}</div>}</main>;
const Wrong = ({ text }: { text: string | null }) => (text ? <p class="own fine wrong lone" role="alert">{text}</p> : null);

/** The code is there a moment after it was asked for. It says why when it isn't. */
function useSlow(on: unknown) { const [slow, late] = useState(false); useEffect(() => { late(false); const t = setTimeout(() => late(true), 4000); return () => clearTimeout(t); }, [on]); return slow; }
const FIVE = "Each one works once, for 5 minutes.", UPDATE = ["Update Tackboard first", "Our server needs a newer version than this one.", null] as const, SILENT = ["Our server isn’t answering", "Is this Mac online? The code shows here as soon as it is.", null] as const;

function Scan({ p, making, again, shut }: { p: Phones; making: boolean; again: () => void; shut: () => void }) {
  const url = p.code?.url ?? null, shape = useMemo(() => { const m = url ? qr(url) : null; return m && { d: shapeOf(m), n: m.length + 2 }; }, [url]), slow = useSlow(`${p.code?.until} ${!!url}`), over = !p.code && !making;
  const [title, says, fine] = over ? ["This code has run out", FIVE, null] : p.state === "old" ? UPDATE : url || !slow ? ["Point your phone’s camera here", "Open the link it shows, then tap Connect.", "This code works once, for 5 minutes."] : SILENT;
  return <main class="own set scan"><div class="wintitle">Your other devices</div><div class="sheet"><div class="code">{shape && <svg viewBox={`0 0 ${shape.n} ${shape.n}`} role="img" aria-label="The code for your phone" shape-rendering="crispEdges"><path d={shape.d} /></svg>}</div>
    <div role="status"><p class="what">{title}</p><p>{says}</p>{over ? <button type="button" class="btn main" onClick={again}>Show a new code</button> : fine && <p class="fine">{fine}</p>}</div></div>
    <div class="beneath"><p class="fine">{LOCKED}</p><button type="button" class="btn" onClick={shut}>{over ? "Close" : "Cancel"}</button></div></main>;
}
/** The code for another Mac. */
function Show({ m, making, again, type, shut }: { m: Macs; making: boolean; again: () => void; type: () => void; shut: () => void }) {
  const text = m.code?.text ?? null, slow = useSlow(`${m.code?.until} ${!!text}`), over = !m.code && !making;
  const [title, says, fine] = over ? ["This code has run out", FIVE, null] : text || !slow ? ["Type this on your other Mac", "There, open Settings and choose Connect a Mac, Use a code, then Type a code.", "It works once, for 5 minutes."] : SILENT;
  return <Card {...{ title, says }} beneath={<><p class="fine">Does the other Mac show a code already? Then type that one here.</p><button type="button" class="btn" onClick={type}>Type a code</button><button type="button" class="btn" onClick={shut}>{over ? "Close" : "Cancel"}</button></>}>
    {over ? <button type="button" class="btn main" onClick={again}>Show a new code</button> : <><div class="fours" role="img" aria-label={text ? `The code: ${text}` : "The code isn’t here yet"}>{[0, 1, 2, 3].map(i => <b key={i}>{text?.split(" ")[i]}</b>)}</div><div class="end"><p class="fine">{fine}</p>{text && <Copy text={text} label="Copy the code" />}</div></>}</Card>;
}
/** Four boxes over one field, so a code can be pasted, and typed without a thought about the boxes. */
function Type({ act, shut, wrong, calm }: { act: (code: string) => Promise<unknown>; shut: () => void; wrong: string | null; calm: () => void }) {
  const [text, set] = useState(""), [busy, hold] = useState(false), [focus, on] = useState(false), field = useRef<HTMLInputElement>(null), ready = text.length === 16 && !busy, at = Math.min(3, Math.floor(text.length / 4)); useEffect(() => { if (!busy) field.current?.focus(); }, [busy]);
  const send = async () => { if (!ready) return; hold(true); await act(text); hold(false); };
  return <Card title="Type the code from your other Mac" says="It is on the Mac you have been using. You can paste it, too." beneath={<p class="fine">Designs that are on this Mac already stay, and go to the other one as well.</p>}>
    <form onSubmit={e => { e.preventDefault(); void send(); }}><div class="fours type"><input ref={field} aria-label="The code from your other Mac" autocomplete="off" autocapitalize="characters" spellcheck={false} value={text} disabled={busy} onFocus={() => on(true)} onBlur={() => on(false)}
      onInput={e => { const t = e.currentTarget.value.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 16); e.currentTarget.value = t; set(t); if (wrong) calm(); }} onSelect={e => { const f = e.currentTarget; if (f.selectionStart === f.selectionEnd && f.selectionEnd !== f.value.length) f.setSelectionRange(f.value.length, f.value.length); }} />
      {[0, 1, 2, 3].map(i => <b key={i} aria-hidden="true" class={focus && !busy && i === at ? "at" : ""}>{text.slice(i * 4, i * 4 + 4)}</b>)}</div>
    <div class="end"><p class={wrong ? "fine wrong" : "fine"} role="status">{busy ? "Looking for your other Mac" : wrong}</p><button type="button" class="btn" onClick={shut}>Cancel</button><button class="btn main" disabled={!ready}>{busy ? "Connecting…" : "Connect"}</button></div></form></Card>;
}

/** Macs on the same network. */
function Nearby({ m, ask: pick, code, shut }: { m: Macs; ask: (id: string) => void; code: () => void; shut: () => void }) {
  const { list, blocked } = m.near;
  return <Card title="Which one is your other Mac?" beneath={<><p class="fine">{keeps(m.macs.length)}</p><button type="button" class="btn" onClick={shut}>Cancel</button></>}><div class="found">
    {list.map((x, i) => <Line key={x.id} icon={<Icon i="laptop" s={26} />} name={x.name} says="On the same network, with Tackboard open"><button type="button" class={`btn${i ? "" : " main"}`} aria-label={`Connect ${x.name}`} onClick={() => pick(x.id)}>Connect</button></Line>)}
    {!list.length && (blocked ? <Line icon={<Icon i="laptop" s={26} />} name="Tackboard may not look for it" says="Allow it in System Settings, under Local Network."><button type="button" class="btn" onClick={() => void ask({ show: "network" })}>Open Settings</button></Line> : <Line icon={<Icon i="laptop" s={26} />} name="Looking for it" says="Tackboard has to be open there, with Connect a Mac chosen once." />)}
    <Line icon={<Icon i="plus" s={26} />} name="It isn’t in the list" says="Open Tackboard on it. If it is somewhere else, use a code."><button type="button" class="btn" onClick={code}>Use a code</button></Line></div></Card>;
}
/** The same number on both screens. This Mac asked, or it was asked. */
function Compare({ s, act, code, again, wrong }: { s: NonNullable<Macs["near"]["step"]>; act: (what: string) => void; code: () => void; again: () => void; wrong: string | null }) {
  const slow = useSlow(!!s.number), [a, b] = s.number?.split(" ") ?? [], number = <div class="num" role="img" aria-label={s.number ? `The number: ${s.number}` : "The number isn’t here yet"}><span>{a}</span><span>{b}</span></div>, own = s.side === "host";
  if (s.wrong) return <Card title={`${s.name} isn’t connected`} says={s.wrong}><div class="end"><span class="grow" /><button type="button" class="btn" onClick={code}>Use a code</button><button type="button" class="btn main" onClick={again}>Try again</button></div></Card>;
  const end = (says: string, off: string, no: string, go: boolean) => <div class="end"><p class={wrong ? "fine wrong" : "fine"} role="status">{wrong ?? says}</p>{!s.me && <button type="button" class="btn" onClick={() => act(no)}>{off}</button>}{go && !s.me && <button type="button" class="btn main" onClick={() => act("near-yes")}>Connect</button>}</div>;
  if (!own) return <Card title={`Connect to ${s.name}?`} says={`Your boards, comments and agents’ work will be on both Macs. ${s.name} has to show this number.`}>{number}{end(s.me ? `Now choose Connect on ${s.name}` : "", "It’s a different number", "near-no", !!s.number)}</Card>;
  if (s.they) return <Card title={`${s.name} agreed`} says={`Does it show ${s.number}?`}>{number}{end(s.me ? "Connecting…" : "", "It’s a different number", "near-no", true)}</Card>;
  return <Card title={`Now look at your ${s.name}`} says="It shows this number, too. If it is the same, choose Connect there.">{number}{end(slow && !s.number ? `${s.name} doesn’t answer yet. Is Tackboard open there?` : `Waiting for ${s.name}`, "Cancel", "near-over", false)}</Card>;
}

const Choose = ({ kind, begin }: { kind: Kind; begin: (k: Kind) => void }) => (kind === "phone" ? <Line icon={<Icon i="phone" s={26} />} name="Open your designs on your phone" says="From anywhere, while a Mac of yours is awake"><button type="button" class="btn" onClick={() => begin("phone")}>Connect a phone</button></Line> : <Line icon={<Icon i="laptop" s={26} />} name="Use Tackboard on another Mac" says="The same boards, for you and your agents"><button type="button" class="btn" onClick={() => begin("mac")}>Connect a Mac</button></Line>);
const TOLD = { sending: "Sending your designs", getting: "Getting its designs" };
function MacLine({ x, out }: { x: Mac; out: () => void }) {
  const now = x.sending ? "sending" : x.getting && x.here ? "getting" : null, n = now && x[now]!;
  return <Line icon={<Icon i="laptop" s={26} />} name={x.name} says={stands(x)} more={now && n && <><div class="prog" role="progressbar" aria-label={TOLD[now]} aria-valuemin={0} aria-valuemax={n.of} aria-valuenow={n.done}><i style={{ width: `${Math.max(4, Math.round((n.done / n.of) * 100))}%` }} /></div><span>{TOLD[now]}, {n.done} of {n.of}. Go on working.</span></>}><button type="button" class="btn" aria-label={`Disconnect ${x.name}`} onClick={out}>Disconnect</button></Line>;
}
type View = "list" | "scan" | "near" | "show" | "type";
export function DevicesPage() {
  const { p, m, wrong, say, act } = useDevices(), [view, set] = useState<View>("list"), [making, make] = useState(false), [more, open] = useState(false), began = useRef(false), had = useRef<number | null>(null), now = useRef({ p, m, view }), asked = useRef<{ over: string; made: Promise<unknown> } | null>(null); now.current = { p, m, view };
  /** In the app, Macs on the same network come first. A browser can't look for them. */
  const begin = (k: Kind) => { if (k === "mac" && inApp) { say(null); set("near"); void ask({ near: true }); } else code(k); };
  const code = (k: Kind) => { say(null); had.current = k === "phone" ? now.current.p!.phones.length : null; set(k === "phone" ? "scan" : "show"); make(true); const made = act(k === "phone" ? "phone-code" : "mac-code").then(() => make(false)); asked.current = { over: k === "phone" ? "phone-code-over" : "mac-over", made }; };
  /** The code is no good any more, also when it was still being made. */
  const drop = () => { const a = asked.current; asked.current = null; if (a) void a.made.then(() => act(a.over)); };
  /** Back to what is connected. */
  const stop = () => { const { m } = now.current; set("list"); open(false); say(null); drop(); if (m?.near.step) void act(m.near.step.side === "guest" && m.near.step.number ? "near-no" : "near-over"); if (m?.joined || m?.left) void act("mac-seen"); };
  // Settings says what to connect. The window is put away and not closed, so it can come back to another one.
  useEffect(() => { if (!p || !m || began.current) return; began.current = true; const k = new URLSearchParams(location.search).get("for"); if (k === "phone" || k === "mac") begin(k); }, [p, m]);
  useEffect(() => { const shown = (e: Event) => { const k = (e as CustomEvent<Kind | "" | undefined>).detail; if (now.current.p && k && now.current.view === "list" && !now.current.m?.near.step) begin(k); }; addEventListener("shown", shown); addEventListener("shut", stop); return () => { removeEventListener("shown", shown); removeEventListener("shut", stop); }; }, []);
  // One more than before: the code was used.
  useEffect(() => { if (p && view === "scan" && !p.code && had.current !== null && p.phones.length > had.current) { had.current = null; set("list"); open(false); } }, [p]);
  useEffect(() => { if (m?.joined && !m.near.step) { if (view !== "scan") set("list"); open(false); void act("mac-seen"); } }, [m]);
  useTall([!!p && !!m, view, !!m?.near.step]); if (!p || !m) return wrong ? <main class="own set"><p class="fine wrong" role="alert">{wrong}</p></main> : null;
  const none = !p.phones.length && !m.macs.length, shut = () => { stop(); if (none) { if (inApp) void ask({ close: true }); else history.back(); } };
  const step = m.near.step; if (step) return <Compare s={step} act={what => void act(what)} code={() => { void act("near-over"); code("mac"); }} again={() => { void act("near-over"); begin("mac"); }} wrong={wrong} />;
  if (view === "near") return <><Nearby m={m} ask={id => void act("near-ask", { id })} code={() => code("mac")} shut={shut} /><Wrong text={wrong} /></>;
  if (view === "scan") return <><Scan p={p} making={making} again={() => begin("phone")} shut={shut} /><Wrong text={wrong} /></>;
  if (view === "show") return <><Show m={m} making={making} again={() => begin("mac")} type={() => { drop(); set("type"); }} shut={shut} /><Wrong text={wrong} /></>;
  if (view === "type") return <Type act={code => act("mac-type", { code })} shut={shut} wrong={wrong} calm={() => say(null)} />;
  const room = { phone: p.phones.length < p.most, mac: m.macs.length < m.most }, lost = m.macs.length ? m.state === "lost" : p.state === "lost", old = p.state === "old" || m.state === "old";
  return <main class="own set"><div class="wintitle">Your other devices</div><div class="sheet">
    {m.macs.map(x => <MacLine key={x.id} x={x} out={() => void act("mac-out", { id: x.id })} />)}
    {p.phones.map(x => <Line key={x.id} icon={<Icon i="phone" s={26} />} name={x.name} says={Date.now() - x.added < JUST ? NEW(x.added) : `Can open your designs. ${last(x)}`}><button type="button" class="btn" aria-label={`Disconnect ${x.name}`} onClick={() => void act("phone-out", { id: x.id })}>Disconnect</button></Line>)}
    {none || more ? <>{room.phone && <Choose kind="phone" begin={begin} />}{room.mac && <Choose kind="mac" begin={begin} />}</> : room.phone || room.mac ? <Line icon={<Icon i="plus" s={26} />} name="Another device" says={room.mac && room.phone ? "A Mac, a phone or a tablet" : room.mac ? "A Mac" : "A phone or a tablet"}><button type="button" class="btn" onClick={() => open(true)}>Connect…</button></Line> : <Line icon={<Icon i="plus" s={26} />} name="Another device" says="No more fit. Disconnect one first." />}</div>
    {(p.phones.length > 0 || !m.macs.length) && <div class="sheet"><Line name="Keep this Mac awake while it’s plugged in" says={m.macs.length ? "So your phone can reach it. Two Macs don’t need this." : "So your phone can reach it. The screen still turns off."}><Tog name="Keep this Mac awake while it’s plugged in" on={p.awake} set={on => void act("keep-awake", { on })} /></Line></div>}
    {m.left && <p class="fine wrong" role="status">{m.left} isn’t connected any more. The boards that are here stay, and nothing new comes from it.</p>}
    {m.old && !old && <p class="fine wrong" role="status">Another Mac has a newer Tackboard. Update this one to see everything from there.</p>}
    {(lost || old) && <p class="fine wrong" role="status">{old ? "Your other devices can’t reach this Mac until you update Tackboard." : m.macs.length ? "Our server isn’t answering. What changes here goes to your other Mac as soon as it does." : "Our server isn’t answering, so your phones can’t reach this Mac right now. It keeps trying."}</p>}{wrong && <p class="fine wrong" role="alert">{wrong}</p>}<p class="fine">{none || m.macs.length ? keeps(m.macs.length) : LOCKED}</p></main>;
}
/** Opens the window, to connect something or only to look. */
const show = (what: Kind | "") => { if (inApp) void ask({ show: "devices", for: what }); else location.assign(`/-/devices${what ? `?for=${what}` : ""}`); };
/** The same in Settings, in a line for each kind. */
export function DevicesRows({ p, m, wrong }: Pick<ReturnType<typeof useDevices>, "p" | "m" | "wrong">) {
  if (!p || !m) return null; const recent = <T extends { here: boolean; seen: number | null }>(all: T[]) => [...all].sort((a, b) => Number(b.here) - Number(a.here) || (b.seen ?? 0) - (a.seen ?? 0))[0], phone = recent(p.phones), mac = recent(m.macs), see = (what: string) => <button type="button" class="btn" aria-label={`Show ${what}`} onClick={() => show("")}>Show…</button>;
  return <><h2>Your other devices</h2><div class="sheet">
    {phone ? <Line icon={<Icon i="phone" s={26} />} name={p.phones.length > 1 ? `${p.phones.length} phones` : phone.name} says={`Can open your designs. ${last(phone)}`}>{see("your phones")}</Line> : <Choose kind="phone" begin={show} />}
    {mac ? <Line icon={<Icon i="laptop" s={26} />} name={m.macs.length > 1 ? `${m.macs.length} other Macs` : mac.name} says={`The same boards. ${mac.behind && !mac.here ? "Its last changes are missing." : last(mac)}`}>{see("your other Macs")}</Line> : <Choose kind="mac" begin={show} />}</div>{wrong && <p class="fine wrong" role="alert">{wrong}</p>}</>;
}
