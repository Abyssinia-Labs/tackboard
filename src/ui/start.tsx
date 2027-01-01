/** What the Mac app shows before there is a design, and its Settings: which agents there are, and how to connect them. */
import type { ComponentChildren } from "preact";
import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Known } from "../agents";
import { type Prefs, ask, copy, inApp } from "./app";
import { DevicesRows, useDevices } from "./devices";
import { api, count } from "./lib";
import { MacsCtx } from "./macs";
import { Icon, Key, Maker } from "./parts";

type Setup = { agents: Known[]; browser: boolean; address: string; designs: number; bytes: number; version: string; /** A link from an agent opens in the app. */ links: boolean };
const GET: Record<Known["id"], string> = { claude: "https://claude.com/claude-code", codex: "https://developers.openai.com/codex" }, FROM: Record<Known["id"], string> = { claude: "From Anthropic", codex: "From OpenAI" };
export const sizeOf = (bytes: number) => (bytes < 1e6 ? "less than 1 MB" : bytes < 1e9 ? `${Math.round(bytes / 1e6)} MB` : `${(bytes / 1e9).toFixed(1)} GB`);

/** It looks again when you come back, since an agent is installed or connected somewhere else. */
function useSetup() {
  const [s, set] = useState<Setup | null>(null), [busy, setBusy] = useState<string | null>(null), [wrong, setWrong] = useState<string | null>(null);
  const look = useCallback(async () => { try { set(await api<Setup>("setup")); } catch (e) { setWrong(saysWrong(e)); } }, []);
  useEffect(() => { void look(); addEventListener("focus", look); return () => removeEventListener("focus", look); }, []);
  /** Whatever happened, what is shown next is how it is. */
  const change = async (what: string, does: () => Promise<unknown>) => { setBusy(what); setWrong(null); try { await does(); } catch (e) { setWrong(saysWrong(e)); } await look(); setBusy(null); };
  return { s, look, busy, wrong, connect: (ids: Known["id"][]) => change(ids.join(), async () => { await api("connect", { agents: ids }); await ask({ connected: true }); }), leave: (id: Known["id"]) => change(id, () => api("disconnect", { agent: id })), links: (on: boolean) => change("links", () => api("links", { on })) };
}
export const saysWrong = (e: unknown) => (e instanceof TypeError ? "Tackboard isn’t answering. Try again in a moment." : (e as Error).message);

export const Line = ({ icon, name, says, more, children }: { icon?: ComponentChildren; name: string; says: ComponentChildren; /** Under that. */ more?: ComponentChildren; children?: ComponentChildren }) => <div class="line2">{icon}<div><b>{name}</b><span>{says}</span>{more}</div>{children}</div>;
export function Copy({ text, label, main }: { text: string; label: string; main?: boolean }) {
  const [did, set] = useState(0); useEffect(() => { if (!did) return; const t = setTimeout(() => set(0), 2500); return () => clearTimeout(t); }, [did]);
  return <button type="button" class={`btn${main ? " main" : ""}`} aria-live="polite" onClick={() => void copy(text).then(() => set(n => n + 1))}><Icon i={did ? "check" : "copy"} s={15} />{did ? "Copied" : label}</button>;
}
const Get = ({ from, what }: { from: string; what: string }) => <a class="btn" href={from} target="_blank" rel="noreferrer" aria-label={`Get ${what}`}><Icon i="out" s={15} />Get it</a>;
const Another = ({ address, gap }: { address: string; gap?: boolean }) => <Line icon={<>{gap && <i class="gap" />}<Icon i="plus" s={18} /></>} name="Another agent" says="Any that can use an MCP server"><Copy text={address} label="Copy the address" /></Line>;
/** The one thing to do on the page. Enter does it, too, unless something else has the focus. */
function Big({ children, off, does }: { children: ComponentChildren; off?: boolean; does: () => void }) {
  const now = useRef(does); now.current = does;
  useLayoutEffect(() => { if (off) return; const f = (e: KeyboardEvent) => { if (e.key !== "Enter" || e.repeat || e.metaKey || e.ctrlKey || (e.target as Element).closest?.("button, a")) return; e.preventDefault(); now.current(); }; addEventListener("keydown", f); return () => removeEventListener("keydown", f); }, [off]);
  return <button type="button" class="big" disabled={off} onClick={does}>{children} <Key>⏎</Key></button>;
}
const Browser = () => <><p class="also">Also missing</p><div class="sheet"><Line icon={<Icon i="web" s={18} />} name="Google Chrome" says="Agents use it to check what they drew. Edge, Brave and Chromium work too."><Get from="https://www.google.com/chrome/" what="Google Chrome" /></Line></div></>;

/** On the first-run page: a Mac on this network has Tackboard already, so its boards can come here. macOS asks once whether Tackboard may look. */
function Others() {
  const x = useContext(MacsCtx), near = x?.m.near, [wrong, say] = useState<string | null>(null); useEffect(() => { void ask({ near: true }); }, []); if (!near || x!.m.macs.length) return null;
  const connect = (id: string) => { say(null); void api("near-ask", { id }).then(() => ask({ show: "devices", for: "" }), e => say(saysWrong(e))); };
  return <>{near.list.length > 0 && <div class="sheet near-by">{near.list.slice(0, 3).map(o => <Line key={o.id} icon={<Icon i="laptop" s={26} />} name={`${o.name} has Tackboard, too`} says="If it’s yours, bring your boards and comments here"><button type="button" class="btn" aria-label={`Connect ${o.name}`} onClick={() => connect(o.id)}>Connect</button></Line>)}</div>}{wrong && <p class="fine wrong" role="alert">{wrong}</p>}</>;
}

const WISH = "Design a settings page for my app on Tackboard";
/** Which of the three it is follows from how this Mac is now, so nothing has to be remembered. */
export function Start() {
  const { s, look, busy, wrong, connect } = useSetup(), [off, setOff] = useState<Known["id"][]>([]); if (!s) return null;
  const here = s.agents.filter(a => a.found), on = s.agents.filter(a => a.connected), pick = here.filter(a => !off.includes(a.id)), fault = wrong && <p class="fine wrong" role="alert">{wrong}</p>;
  if (on.length) return <main class="own start"><h1>Now ask for a design</h1><p>Say it where you talk to your agent. The design shows up here by itself, while it is being drawn.</p>
    <div class="sheet"><div class="wish"><q>{WISH}</q><Copy text={WISH} label="Copy" main /></div></div>
    <div class="sheet">{[...on, ...here.filter(a => !a.connected)].map(a => <Line key={a.id} icon={<Maker of={a.id} />} name={a.name} says={a.connected ? "Connected" : "Found, but not connected"}>{!a.connected && <button type="button" class="btn" disabled={!!busy} onClick={() => void connect([a.id])}>Connect</button>}</Line>)}</div>
    {!s.browser && <Browser />}{fault}<p class="fine">Was an agent already running? Start it again first. It only finds Tackboard when it starts.</p><Others /></main>;
  if (!here.length) return <main class="own start"><h1>First, get an agent</h1><p>A coding agent does the drawing. Neither Claude Code nor Codex was found on this Mac.</p>
    <div class="sheet">{s.agents.map(a => <Line key={a.id} icon={<Maker of={a.id} />} name={a.name} says={FROM[a.id]}><Get from={GET[a.id]} what={a.name} /></Line>)}<Another address={s.address} /></div>
    {!s.browser && <Browser />}<Big does={() => void look()}>Look again</Big>{fault}<Others /></main>;
  return <main class="own start"><h1>Which agents draw for you?</h1><p>Tackboard shows what your coding agents design, and brings them your comments. Connect the ones you use.</p>
    <div class="sheet">{here.map(a => { const is = pick.includes(a); return <button key={a.id} type="button" class="line2" role="checkbox" aria-checked={is} disabled={!!busy} onClick={() => setOff(is ? [...off, a.id] : off.filter(x => x !== a.id))}><i class={`box${is ? "" : " no"}`}>{is && <Icon i="check" s={15} />}</i><Maker of={a.id} /><div><b>{a.name}</b><span>Found on this Mac</span></div></button>; })}<Another address={s.address} gap /></div>
    {!s.browser && <Browser />}<Big off={!pick.length || !!busy} does={() => void connect(pick.map(a => a.id))}>{busy ? "Connecting…" : pick.length > 1 ? "Connect both" : pick[0] ? `Connect ${pick[0].name}` : "Pick an agent"}</Big>{fault}
    <p class="fine">This adds Tackboard to {pick.length > 1 ? "their" : "its"} settings and leaves the rest as it is. You can disconnect {pick.length > 1 ? "them" : "it"} later.</p><Others /></main>;
}

/** A window that can't be resized is as tall as what is in it. */
export const useTall = (when: unknown[]) => useLayoutEffect(() => { const e = document.querySelector<HTMLElement>(".own.set"); if (!inApp || !e) return; const o = new ResizeObserver(() => void ask({ tall: Math.ceil(e.getBoundingClientRect().bottom + scrollY) })); o.observe(e); return () => o.disconnect(); }, when);
export const Tog = ({ on, name, set }: { on: boolean; name: string; set: (on: boolean) => void }) => <button type="button" class="tog" role="switch" aria-checked={on} aria-label={name} onClick={() => set(!on)} />;
export function Settings() {
  const { s, busy, wrong, connect, leave, links } = useSetup(), [p, set] = useState<Prefs | null>(null), d = useDevices(), others = d.m?.macs ?? [];
  const prefs = async (x: Partial<Prefs> = {}) => set(await ask<Prefs>({ prefs: x }));
  useEffect(() => { void prefs(); const f = () => void prefs(); addEventListener("focus", f); return () => removeEventListener("focus", f); }, []);
  useTall([!!s && !!p]); if (!s || !p) return null;
  return <main class="own set"><div class="wintitle">Settings</div>
    <h2>Agents</h2><div class="sheet">{s.agents.map(a => <Line key={a.id} icon={<Maker of={a.id} />} name={a.name} says={a.connected ? "Connected" : a.found ? "Found, but not connected" : "Not on this Mac"}>
      {a.connected ? <button type="button" class="btn" disabled={!!busy} onClick={() => void leave(a.id)}>Disconnect</button> : a.found ? <button type="button" class="btn main" disabled={!!busy} onClick={() => void connect([a.id])}>Connect</button> : <Get from={GET[a.id]} what={a.name} />}</Line>)}<Another address={s.address} /></div>
    {wrong && <p class="fine wrong" role="alert">{wrong}</p>}
    <DevicesRows {...d} />
    <h2>While Tackboard is closed</h2><div class="sheet">
      {p.others ? <Line name="Stay ready for my agents" says="Something else on this Mac already runs Tackboard, and decides when." />
        : <Line name="Stay ready for my agents" says={p.blocked ? "macOS blocks this. Allow Tackboard under Login Items." : "They can keep drawing after you quit. It also starts when you log in."}>{p.blocked ? <button type="button" class="btn" onClick={() => void ask({ show: "login" })}>Open Login Items</button> : <Tog name="Stay ready for my agents" on={p.stay} set={stay => void prefs({ stay })} />}</Line>}
      <Line name="Tell me when an agent needs me" says={p.muted ? "macOS blocks this. Allow notifications from Tackboard." : "With a notification, and a number on the Dock icon"}>{p.muted ? <button type="button" class="btn" onClick={() => void ask({ show: "notifications" })}>Open Notifications</button> : <Tog name="Tell me when an agent needs me" on={p.notify} set={notify => void prefs({ notify })} />}</Line></div>
    <h2>This app</h2><div class="sheet"><Line name="Open links in this app" says="When you click a link from an agent. Otherwise it opens in your browser."><Tog name="Open links in this app" on={s.links} set={on => void links(on)} /></Line><Line name="Your designs" says={`${!others.length ? "Only on this Mac" : others.length > 1 ? "On all your Macs" : `On this Mac and ${others[0]!.name}`}. ${count(s.designs, "design")}, ${sizeOf(s.bytes)}`}><button type="button" class="btn" onClick={() => void ask({ show: "folder" })}>Show in Finder</button></Line>{p.updates == null ? <Line name={`Version ${s.version}`} says="This copy doesn’t look for new versions." />
        : <><Line name={`Version ${s.version}`} says="You are asked before a new one is installed."><button type="button" class="btn" onClick={() => void ask({ show: "update" })}>Check now</button></Line>
          <Line name="Look for new versions" says="Once a day, on GitHub"><Tog name="Look for new versions" on={p.updates} set={updates => void prefs({ updates })} /></Line></>}</div></main>;
}
