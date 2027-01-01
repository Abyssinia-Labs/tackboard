/** The page on a phone: from the code on the Mac's screen, or a link in a chat, to the design. Then the same pages as on the Mac. */
import { came } from "./came";
import { type ComponentChildren, render } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { fromText, random, toText } from "../wire/bytes";
import { Guest, type Hello, type Line } from "../wire/guest";
import { type Card, type Code, codeFrom, codeKeys, deviceKeys, hashOf, pskOf } from "../wire/keys";
import { TALK } from "../wire/session";
import { Far, hashHere } from "./far";
import { ago, count, readRoute, when } from "./lib";
import { Icon } from "./parts";
import { type Kept, ask, forget, keepKey, kept, save } from "./passkey";
import { Root } from "./root";
import { type Unsent, goBy } from "./wire";

const PHONE = navigator.userAgent, IPAD = /Macintosh/.test(PHONE) && navigator.maxTouchPoints > 1, IOS = /iPhone|iPad|iPod/.test(PHONE) || IPAD, ON_A_MAC = /Macintosh/.test(PHONE) && !IPAD;
const NAME = IPAD || /iPad/.test(PHONE) ? "iPad" : /iPhone|iPod/.test(PHONE) ? "iPhone" : /Android/.test(PHONE) ? (/Mobile/.test(PHONE) ? "Android phone" : "Android tablet") : ON_A_MAC ? "Another Mac" : "Another computer";
const note = { get: (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string | null) => { try { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch {} } };

/** The link that couldn't open yet. Connecting happens in another tab, which the camera opens, and shortly after. */
const wanted = { keep: () => { try { if (readRoute(hashHere()).ref) localStorage.setItem("wanted", JSON.stringify([Date.now(), location.hash])); } catch {} }, take: (): string => { try { const [at, to] = JSON.parse(localStorage.getItem("wanted") ?? "[0,\"\"]") as [number, string]; localStorage.removeItem("wanted"); return Date.now() - at < 3_600_000 ? to : ""; } catch { return ""; } } };
/** The code leaves the address at once, so it is in no history and nobody copies it along. It lasts as long as this tab, in case the page is loaded again. */
function codeHere(): Code | null { const c = codeFrom(location.hash.slice(1)); if (c) { note.set("code", location.hash.slice(1)); history.replaceState(null, "", "/"); return c; } const had = note.get("code"); return had && !location.hash ? codeFrom(had) : null; }
/** The design in the address, in words. All that is known of it before the Mac has answered. */
const named = () => { const r = readRoute(hashHere()), last = r.board ?? r.ref?.split("/")[1]; return last ? last.replace(/-/g, " ").replace(/^./, c => c.toUpperCase()) : null; };

/* ---- what it looks like ---- */
const Page = ({ title, lead, children, end }: { title: string; lead: string; children?: ComponentChildren; end?: ComponentChildren }) => <main class="own ph">
  <div class="brand"><svg width="34" height="34" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7.3" fill="#131514" /><path d="M21.500 5.400a5.100 5.100 0 0 1 0 10.200h-3.900a1.200 1.200 0 0 1-1.200-1.200v-3.900a5.100 5.100 0 0 1 5.100-5.100z" fill="#ff6235" /><path d="M10.500 26.600a5.100 5.100 0 0 1 0-10.200h3.900a1.200 1.200 0 0 1 1.200 1.200v3.900a5.100 5.100 0 0 1-5.100 5.100z" fill="#f1f4f2" /></svg>Tackboard</div>
  <h1>{title}</h1><p class="lead">{lead}</p>{children}{end && <div class="base">{end}</div>}</main>;
const Big = ({ calm, off, does, children }: { calm?: boolean; off?: boolean; does: () => void; children: ComponentChildren }) => <button type="button" class={`big${calm ? " calm" : ""}`} disabled={off} onClick={does}>{children}</button>;
const Mac = ({ name, says }: { name: string; says: string }) => <div class="sheet"><div class="line2"><Icon i="monitor" s={22} /><div><b>{name}</b><span>{says}</span></div></div></div>;
const Steps = () => <div class="sheet steps">{["On the Mac, open Tackboard and its Settings", "Under Your other devices, connect a phone", "Point this phone’s camera at the code"].map((s, i) => <div class="line2" key={s}><i>{i + 1}</i><div>{s}</div></div>)}</div>;

const NotConnected = ({ over }: { over?: boolean }) => <Page title={over ? "This code has run out" : "This design is on a Mac"} lead={over ? "A code works once, for 5 minutes. Show a new one on the Mac, and point this phone at it." : "Connect this phone to it once, and every link opens here."}
  end={!over && <p class="fine"><b>Did someone send you this link?</b> Only phones connected to their Mac can open it. Ask them for a picture instead.</p>}><Steps /></Page>;
/** An app that shows pages in a browser of its own can't always get to the passkey. Safari can. Not every app lets a page open it, so there is the link itself, too. */
function Elsewhere() {
  const [did, set] = useState<boolean | null>(null), copy = () => void Promise.resolve().then(() => navigator.clipboard.writeText(location.href)).then(() => set(true), () => set(false));
  return <Page title={IOS ? "Open this in Safari" : "Open this in your browser"} lead={`This app can’t use the passkey you saved when you connected this phone.${IOS ? " Safari can." : " Your browser can."}`}
    end={<>{IOS && <a class="big" href={`x-safari-${location.href}`}>Open in Safari</a>}<Big calm={IOS} does={copy}>{did ? "Copied" : "Copy the link"}</Big><p class="fine" role="status">{did === false ? "This app doesn’t let a page copy. Look for “Open in Safari” in its menu." : IOS ? "If nothing opens, copy the link and paste it in Safari." : "Then paste it where you connected this phone."}</p></>} />;
}
const OnTheMac = ({ on }: { on: () => void }) => { const r = readRoute(hashHere()), at = r.ref ? `${r.ref}${r.board ? `/${r.board}` : ""}` : ""; return <Page title="This link is for a phone" lead="Is the design on this Mac? Then it opens in Tackboard itself."
  end={<><a class="big" href={`tackboard://open/${at}`}>Open in Tackboard</a><Big calm does={on}>It’s on another Mac</Big></>} />; };
const Updates = ({ mac }: { mac: string | null }) => <Page title={mac ? "Update Tackboard on your Mac" : "This page is out of date"} lead={mac ? `${mac} has an older version than this page needs. In its Settings, choose Check now.` : "A newer version is out. Nothing you wrote on your Mac is affected."} end={<Big does={() => location.reload()}>{mac ? "Try again" : "Refresh"}</Big>} />;

/** The Mac's name, and what is on it, from what it said to this code. */
function Connect({ code, had, done, out }: { code: Code; had: Kept | null; done: (k: Kept) => void; out: () => void }) {
  const [guest, set] = useState<Guest | null>(null), [hello, greet] = useState<Hello | null>(null), [line, turn] = useState<Line>("calling"), [busy, hold] = useState(false), [wrong, say] = useState<string | null>(null), [again, askAgain] = useState<{ id: BufferSource; card: Card } | null>(null);
  useEffect(() => { let g: Guest | null = null, on = true; void codeKeys(code).then(k => { if (on) set(g = new Guest(location.origin, { group: code.group, me: k.id, host: null, psk: k.psk, token: k.token }, { line: l => { turn(l); if (l === "out") out(); }, hello: greet })); }); const wake = () => { if (document.visibilityState === "visible") g?.wake(); }; document.addEventListener("visibilitychange", wake); return () => { on = false; g?.close(); document.removeEventListener("visibilitychange", wake); }; }, []);
  const join = async (card: Card, root: CryptoKey, pass: boolean) => {
    const keys = await deviceKeys(root), r = await guest!.ask("join", { id: card.me, name: NAME, hash: await hashOf(keys.token), was: had?.group === card.group ? had.me : undefined }, keys.psk), said = JSON.parse(new TextDecoder().decode(r.body)) as { host: string; key: string; error?: string }; if (r.ok !== 200) throw new Error(said.error);
    note.set("code", null); done({ ...card, host: said.host, root, key: fromText(said.key), name: hello!.name, pass });
  };
  const connect = async () => {
    if (busy || !guest?.host) return; hold(true); say(null);
    try {
      const card = again?.card ?? { group: code.group, me: toText(random(16)), host: guest.host }, got = again ? await ask(again.id) : await save(card, hello!.name);
      if (got === "no") say("The passkey wasn’t saved, so this phone isn’t connected yet. Try again when you’re ready.");
      // Nothing to get a key from here. This browser makes one and keeps it, and other apps lead here.
      else if (got === "never") await join(card, await crypto.subtle.importKey("raw", random(32), "HKDF", false, ["deriveBits"]), false);
      else if ("again" in got) askAgain({ id: got.again, card }); else await join(card, "root" in got ? got.root : got, true);
    } catch (e) { say(e instanceof TypeError ? "Your Mac isn’t answering. Is the code still on its screen?" : (e as Error).message); } finally { hold(false); }
  };
  if (line === "old") return <Updates mac={hello && hello.v < TALK ? hello.name : null} />;
  if (!hello) return line === "calling" ? null : <Page title={line === "offline" ? "Your phone isn’t online" : "Your Mac isn’t answering"} lead={line === "offline" ? "This goes on by itself once it is." : "Keep the code on its screen. This goes on by itself."} />;
  const n = hello.designs ?? 0; return <Page title="See your designs on this phone" lead="Open them, try them and send your comments, wherever you are."
    end={<><Big off={busy || line !== "open"} does={() => void connect()}>{again ? "Once more, to finish" : "Connect"}</Big><p class="fine" role={wrong ? "alert" : undefined}>{wrong ?? (again ? "The passkey is saved. Your phone asks for it once more, to get its key." : "Your phone asks to save a passkey. With it, links from chats and other apps open your designs, too.")}</p></>}>
    <Mac name={hello.name} says={n ? `${count(n, "design")}${hello.last ? `, the last one drawn ${ago(hello.last).replace(/^Y/, "y")}` : ""}` : "No designs yet"} /></Page>;
}

/** This app hasn't been here before, or this phone hasn't. Only the person can say which. */
function First({ done, not }: { done: (k: Kept) => void; not: () => void }) {
  const [busy, hold] = useState(false), [wrong, say] = useState<string | null>(null), [cant, never] = useState(false);
  const go = async () => { if (busy) return; hold(true); say(null); const got = await ask(); hold(false); if (got === "never") never(true); else if (got === "no" || !got.card) say("That didn’t open it. Try again, or connect this phone first."); else done({ ...got.card, root: got.root, key: null, name: "Your Mac", pass: true }); };
  if (cant) return <Elsewhere />;
  return <Page title="Is it you?" lead={`This app hasn’t opened Tackboard before. Say it’s you, and ${readRoute(hashHere()).ref ? "the design opens" : "your designs open"}.`} end={<><Big off={busy} does={() => void go()}>Continue</Big><Big calm does={not}>This phone isn’t connected yet</Big><p class="fine" role={wrong ? "alert" : undefined}>{wrong ?? "Continue uses the passkey you saved when you connected this phone. Each app asks once."}</p></>} />;
}

/* ---- the pages themselves ---- */
let far: Far, fresh = false;
const useFar = () => { const [, draw] = useState(0); useEffect(() => far.watch(() => draw(n => n + 1)), []); return far; };
/** While there is nothing to show: what it waits for. It says nothing for the moment that everything takes. */
function Nothing() {
  const f = useFar(), [slow, set] = useState(false), what = named(); useEffect(() => { const t = setTimeout(() => set(true), 900); return () => clearTimeout(t); }, []);
  if (!f.gone) return slow ? <Page title={what ?? "Your designs"} lead={`Coming from ${f.name}…`} /> : null;
  if (f.line === "offline") return <Page title="Your phone isn’t online" lead={`${what ? `“${what}” opens` : "Your designs open"} here by ${what ? "itself" : "themselves"} once it is.`} />;
  const at = f.since && when(f.since), today = at && /^\d/.test(at) && f.since! > new Date().setHours(0, 0, 0, 0); return <Page title={f.several ? "Your Macs aren’t answering" : `${f.name} isn’t answering`} lead={`${f.several ? "They’re" : "It’s"} probably asleep. ${what ? `“${what}” opens here by itself` : "Your designs open here by themselves"} as soon as ${f.several ? "one of them" : "the Mac"} is back.`} end={<p class="fine"><b>For next time:</b> in Tackboard’s settings, under Your other devices, you can keep a Mac awake while it’s plugged in.</p>}>
    <Mac name={at ? `Last seen ${today ? "today, " : ""}${today ? at : at.replace(/^Y/, "y")}` : f.name} says="Waiting for it to come back" /></Page>;
}
/** The note, and how tall it is, so that the page makes room for it instead of lying under it. `calm`: there is nothing to do about it. */
function Note({ calm, brief, children }: { calm?: boolean; brief?: boolean; children: ComponentChildren }) {
  const me = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { const root = document.documentElement.style, look = () => root.setProperty("--note", `${me.current!.offsetHeight}px`), o = new ResizeObserver(look); look(); o.observe(me.current!); return () => { o.disconnect(); root.removeProperty("--note"); }; }, []);
  return <div ref={me} class={`slip far${calm ? " calm" : ""}${brief ? " brief" : ""}`}>{children}</div>;
}
/** What is worth saying about the line, at the bottom of whatever is open. */
function Corner({ unsent: now }: { unsent: Unsent | null }) {
  // While you write, the note stays as it was: another one is taller or stands elsewhere, and the board would move under your finger.
  const held = useRef(now); if (!now?.writing) held.current = now; const unsent = held.current;
  const f = useFar(), [seen, see] = useState(!fresh), [sent, set] = useState(false); useEffect(() => { if (unsent) set(false); }, [!!unsent]); useEffect(() => { if (!f.gone) set(false); }, [f.gone]);
  if (!f.shown) return null;
  if (f.gone && f.line === "offline") return <Note calm><b>Your phone isn’t online</b><p>What you write is kept here until it is.</p></Note>;
  if (f.gone) return <Note calm={!unsent}><b>{f.several ? "Your Macs" : f.name} fell asleep</b><p>{unsent ? `You can send now. ${unsent.who ?? "Your agent"} gets your comments when ${f.several ? f.name : "the Mac"} wakes, also if you close this page.` : sent ? `Your comments are on their way. They get there when ${f.several ? f.name : "the Mac"} wakes, also if you close this page.` : "You can still look around here, and comment."}</p>{unsent && <button type="button" class="big send" onClick={() => { set(true); unsent.send(); }}>Send {count(unsent.n, "comment")}</button>}</Note>;
  return seen ? null : <Note brief><div><b>This phone is connected</b><p>{`It works while ${f.several ? "one of your Macs" : f.name} is awake.`}</p></div><button type="button" class="btn" onClick={() => { fresh = false; see(true); }}>Got it</button></Note>;
}

function Open({ k, out }: { k: Kept; out: () => void }) {
  const [ready, set] = useState(false), [old, tell] = useState<Hello | null | undefined>();
  useEffect(() => {
    let on = true, g: Guest | null = null; const wake = () => { if (document.visibilityState === "visible") g?.wake(); }, back = () => g?.wake();
    void Promise.all([deviceKeys(k.root), pskOf(k.root, k.gen ?? 0)]).then(([{ token }, psk]) => {
      if (!on) return; let f: Far | null = null;
      g = new Guest(location.origin, { group: k.group, me: k.me, host: k.last ?? k.host, token, psk, keys: { gen: k.gen ?? 0, of: n => pskOf(k.root, n) } }, {
        line: l => { f?.turned(l); if (l === "out") { on = false; void forget(k).then(out); } else if (l === "old") tell(g!.hello); },
        hello: h => { f?.greeted(h); void keepKey((k = { ...k, name: h.name, key: g!.mailKey, last: g!.host ?? undefined })); }, gen: gen => void keepKey((k = { ...k, gen })), events: es => { came(es); f?.changed(); }, reload: () => f?.changed(),
      }, k.key);
      far = f = new Far(g, k.name); f.Nothing = Nothing; f.Corner = Corner; goBy(f); set(true);
    });
    document.addEventListener("visibilitychange", wake); addEventListener("online", back); addEventListener("pageshow", back); return () => { on = false; g?.close(); document.removeEventListener("visibilitychange", wake); removeEventListener("online", back); removeEventListener("pageshow", back); };
  }, []);
  return old !== undefined ? <Updates mac={old && old.v < TALK ? old.name : null} /> : ready ? <Root /> : null;
}

function Phone({ first, code: had }: { first: Kept | null; code: Code | null }) {
  const [k, set] = useState(first), [code, setCode] = useState(had), [not, say] = useState<"not" | "over" | null>(null), [here, go] = useState(!ON_A_MAC);
  // A code that is opened in a tab where Tackboard is open already.
  useEffect(() => { const f = () => { if (codeFrom(location.hash.slice(1))) { codeHere(); location.reload(); } }; addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  const keep = (k: Kept) => { void keepKey(k); set(k); };
  if (code) return <Connect code={code} had={k} done={k => { fresh = true; const to = wanted.take(); if (to) history.replaceState(null, "", `/${to}`); keep(k); setCode(null); }} out={() => { note.set("code", null); setCode(null); if (!k) say("over"); }} />;
  if (k) return <Open key={k.me} k={k} out={() => { set(null); wanted.keep(); say("not"); }} />;
  if (not) return <NotConnected over={not === "over"} />;
  return !here ? <OnTheMac on={() => go(true)} /> : <First done={keep} not={() => { wanted.keep(); say("not"); }} />;
}
const code = codeHere(); void kept().then(k => render(<Phone first={k} code={code} />, document.getElementById("app")!));
