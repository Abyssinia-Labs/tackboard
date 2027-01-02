/** What is said about the open board, and what you can do about it now. It takes whatever width it is given. */
import type { ComponentChildren } from "preact";
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Store } from "../store";
import { GETS, type Board, type Box, type Comment, type Variant, Ctx, agentName, ago, api, boxOf, asleepOn, differs, elementName, fateOf, find, inPair, lookOf, macOf, makerOf, nameOf, reachIn, reachOf, reachable, seenIn, show, when, whoIs, within } from "./lib";
import { type Told, tell } from "../two";
import { type Page, turn } from "./built";
import { ReviewCtx, type Writing, drewLine, writings, yourWords, sendWord } from "./review";
import { Differences, type Sites } from "./differences";
import { wordsFor } from "../steps";
import { By, Dot, Icon, Key, Panel, Part, Pin } from "./parts";
import { may } from "./wire";
import { type Of, redraw, reopen, shut, type as typed, unsent, useUnsent, write as open } from "./unsent";

type Props = {
  /** Null for all of them: what was said about the whole design. */ b: Board | null; cs: Comment[]; pick: Variant | null; /** Its real page. */ page: Page | null; more: number; side: 1 | 2; setSide: (s: 1 | 2) => void; /** `from`: where it stands in the other version, when the board has no such element. */ neither: (from: Box | null) => void;
  /** In a small window: each part is a card of its own, under the board. */ under: boolean; /** What an agent changed by itself. */ since: ComponentChildren; was: boolean; before: boolean; setBefore: (b: boolean) => void;
  gone: Set<number>; hot: number | null; setHot: (n: number | null) => void; onName: (n: string) => void; /** Points at something on the design and on the built page. */ point: (s: Sites | null) => void;
  /** The board shows what this comment is about, and how to make it. */ here: (c: Comment) => boolean; bring: ((c: Comment) => void) | null;
};

const RANK: Record<string, number> = { asked: 0, done: 1, waiting: 2, working: 3, sent: 3, note: 4 };
export const inOrder = (cs: Comment[]) => [...cs].sort((a, b) => RANK[a.state]! - RANK[b.state]! || Number(a.same) - Number(b.same) || a.n - b.n);
/** Is there anything to show for this board? A board whose comments are all decided has only those. */
export const quiet = (cs: Comment[], pick: Variant | null, page: Page | null) => !cs.length && !pick && !turn(page);
/** A built page takes an answer, or a word on what is off, like a comment does. */
export const ofPage = (p: Page): Of => ({ id: -p.board_id, at: 0, state: p.state === "asked" ? "asked" : "done", msgs: [], edits: null });
/** Closes what you are writing. It is kept, and there again from the notice or the same button. */
function useShut(c: Of, b: Board | null) { const { route, go, say } = useContext(Ctx); return () => { const u = shut(c); if (u) say(`Not ${u.mode === "edit" ? "saved" : "sent"}. What you wrote is kept.`, () => { reopen(c, u); show(go, route.ref!, b?.slug ?? null); }); }; }
/** The one main button there is. Enter presses it. */
const lead = (on: boolean) => ({ class: `btn${on ? " main" : ""}`, "data-enter": on ? "" : undefined });

/** What a phone leaves to the Mac. */
const OnMac = ({ children }: { children: ComponentChildren }) => <p class="soft">{children} on your Mac.</p>;

/** What needs you comes first and has the only main button. The rest is folded up meanwhile. */
export function Talk(p: Props) {
  const { v, act } = useContext(Ctx), { b, cs, pick, page } = p, all = inOrder(cs), yours = all.filter(c => c.state === "asked" || c.state === "done"), changed = yours.filter(c => c.state === "done" && !c.same), rest = all.filter(c => !yours.includes(c));
  const together = changed.length > 1, busy = !!pick || yours.length > 0 || turn(page), first = pick ? null : yours[0], decided = v.decided[b?.id ?? 0]?.n ?? 0, compared = changed[0] ?? yours.find(c => c.state === "done"); const plain = (c: Comment) => c.state === "waiting" || c.state === "note", stuck = (c: Comment) => fateOf(c, v.sessions.find(s => s.id === c.to_session)).stuck;
  const look = p.was && <div class="seg" role="group" aria-label={b ? "Show the board" : "Show the boards"}><button type="button" aria-pressed={p.before} onClick={() => p.setBefore(true)}>Before <Key>B</Key></button><button type="button" aria-pressed={!p.before} onClick={() => p.setBefore(false)}>Now</button></div>;
  const said = (c: Comment) => <Said key={c.id} c={c} {...p} main={c === first && !(together && changed.includes(c))} keys={c === yours[0] && !pick} group={together && changed.includes(c)}>{!together && c === compared && look}</Said>;
  const two = pick && b && <Two key={pick.id} {...p} b={b} x={pick} />, other = <>
    {p.since}
    {yours.filter(c => c.state === "asked" || changed.includes(c)).map(said)}
    {together && (may("keep") ? <>{look}<div class="does"><button type="button" {...lead(first === changed[0])} onClick={() => act("keep", { ids: changed.map(c => c.id) }, `Kept ${changed.length === 2 ? "both" : `all ${changed.length}`} changes.`)}>{changed.length === 2 ? "Keep both" : `Keep all ${changed.length}`} {first === changed[0] && <Key>⏎</Key>}</button></div></> : look)}
    {yours.filter(c => c.state === "done" && c.same).map(said)}
    {b && turn(page) && <Real key={`${page.board_id} ${page.state}`} {...{ b, page }} point={p.point} main={!pick && !yours.length} keys={!pick && !yours.some(c => c.state === "asked")} />}
    {rest.map(c => (plain(c) ? <Line key={c.id} c={c} hot={p.setHot} /> : !busy && stuck(c) ? said(c) : <Folded key={c.id} c={c} {...p} />))}
    {decided > 0 && <Decided key={b?.id ?? 0} b={b} n={decided} />}
  </>;
  // The choice is a card of its own there, so that it can stay in sight while the board scrolls behind it.
  return !p.under ? <>{two}{other}</> : <>{two && <section class="card under choice"><div class="said">{two}</div></section>}{(!!p.since || cs.length > 0 || turn(page) || decided > 0) && <section class="card under"><div class="said">{other}</div></section>}</>;
}

const UNTOLD = tell(null, null);
/** Two agents changed the same thing. Each is shown close up here, named by what differs, and the picked one full size on the board. */
function Two({ b, x, side, setSide, neither, more, under, onName }: Props & { b: Board; x: Variant }) {
  const { v, act } = useContext(Ctx), pair = [x.other, x.by], at = pair.map(id => macOf(v, id)), apart = !!at[0] && !!at[1] && at[0] !== at[1], who = pair.map((id, i) => (apart ? `${agentName(v.sessions.find(s => s.id === id)!.harness)}, ${at[i]}` : inPair(v, id, pair))), same = x.by === x.other || who[0] === who[1], me = useRef<HTMLParagraphElement>(null);
  const [docs, setDocs] = useState<[Document | null, Document | null]>([null, null]), [{ els, told, from }, set] = useState<{ els: [string[], string[]]; /** Null until both are drawn. */ told: Told | null; from: Box | null }>({ els: x.el ? [[x.el], [x.el]] : [[], []], told: null, from: null });
  useEffect(() => {
    const [a, c] = docs; if (!a || !c) return;
    const els = differs(lookOf(a), lookOf(c), x.el), [m, n] = els, alone = m.length === 1 && n.length === 1 && m[0] === n[0], it = alone ? m[0]! : x.el, only = x.el && !find(a, x.el) ? find(c, x.el) : null; if (only) onName(elementName(only)); set({ els, from: only && within(boxOf(only), b), told: tell(seenIn(a, it, alone), seenIn(c, it, alone), { whole: it === null, same, apart }) });
  }, [docs, same, apart]);
  // In a small window the choice lies over the end of the board, so what differs may have to come out from under it.
  useEffect(() => {
    const card = me.current?.closest(".choice"), stage = document.querySelector(".stage")?.getBoundingClientRect(), doc = docs[side - 1], e = told && doc && els[side - 1]![0] ? find(doc, els[side - 1]![0]!) : null; if (!card || !stage || !e) return;
    const r = boxOf(e), k = stage.width / b.w, y = stage.top + r.y * k, h = r.h * k, top = 64, end = card.getBoundingClientRect().top - 8; if (y < top || y + h > end) window.scrollBy(0, y - Math.max(top, (top + end - h) / 2));
  }, [told, side]);
  const on = (i: 0 | 1) => (d: Document | null) => { setDocs(now => (i ? [now[0], d] : [d, now[1]])); const e = !i && x.el && find(d, x.el); if (e) onName(elementName(e)); };
  const t = told ?? UNTOLD, wait = told ? undefined : { visibility: "hidden" }, i = side - 1;
  return <>
    <p ref={me} style={wait}>{t.intro} Pick one to see it on the board.</p>
    <div class="two">{([1, 2] as const).map((n, i) => <button key={n} type="button" class="tile" aria-pressed={side === n} aria-label={`Show ${[t.titles[i], !same && `by ${who[i]}`].filter(Boolean).join(", ")} on the board`} onClick={() => setSide(n)}><Part b={b} hash={i ? x.hash : b.hash} els={els[i]!} most={under ? 120 : 150} onDoc={on(i as 0 | 1)} /><span><em style={wait}>{t.titles[i]}{!same && <small class={apart ? "at-mac" : undefined}>{who[i]}</small>}</em>{side === n && <small class="shows">On the board</small>}<Key>{n}</Key></span></button>)}</div>
    {!may("choose") ? <OnMac>Choose one</OnMac> : <div class="does"><button type="button" {...lead(true)} onClick={() => act("choose", { id: x.id, take: side === 2, said: told?.said[i] }, t.did[i])}><span style={wait}>{t.does[i]}</span> <Key>⏎</Key></button><button type="button" class="btn" onClick={() => neither(from)}>Neither</button></div>}
    {more > 0 && <p class="soft">{more} more to choose on this board</p>}
  </>;
}

/** One comment, as one line. Pressing it shows it where it is. What needs you says so; what you haven't sent says nothing, because the button below counts it. */
export function Line({ c, hot }: { c: Comment; hot?: (id: number | null) => void }) {
  const { v } = useContext(Ctx), { open, on } = useContext(ReviewCtx), mine = c.state === "done" || c.state === "asked", words = c.state === "waiting" || c.state === "note" ? unsent(c)?.text.trim() || yourWords(c) : yourWords(c);
  const lost = (c.state === "sent" || c.state === "working") && fateOf(c, v.sessions.find(s => s.id === c.to_session)).stuck, is = c.going ? "On its way" : c.state === "waiting" ? null : lost ? "Unread" : WORD[c.state];
  return <button type="button" class={`word${on === c.id ? " on" : ""}`} aria-current={on === c.id ? "true" : undefined} title={words.length > 30 ? words : undefined} onClick={() => open(c)} onPointerEnter={() => hot?.(c.id)} onPointerLeave={() => hot?.(null)}><Pin n={c.n} on={mine} /><span>{words}</span>{mine ? <b class="need"><Dot />{c.state === "asked" ? "Question" : c.same ? "No change" : "Changed"}</b> : is && <small class={c.going ? "soon" : undefined}>{is}</small>}</button>;
}

const WORD: Record<string, string> = { working: "Working", note: "Note", sent: "Sent" };
/** One line, until you open it. */
function Folded(p: Props & { c: Comment }) {
  const { v } = useContext(Ctx), { wanted } = useContext(ReviewCtx), { c } = p, [open, set] = useState(() => !!unsent(c)), stuck = fateOf(c, v.sessions.find(s => s.id === c.to_session)).stuck; useEffect(() => { if (wanted?.id === c.id) set(true); }, [wanted]);
  const top = <button type="button" class="word" aria-expanded={open} onClick={() => set(!open)}><Pin n={c.n} on={false} /><span>{yourWords(c)}</span><small>{stuck ? "Unread" : WORD[c.state]}</small></button>;
  return open ? <Said {...p} top={top} /> : <article class="folded" aria-label={`Comment ${c.n}`} onPointerEnter={() => p.setHot(c.id)} onPointerLeave={() => p.setHot(null)}>{top}</article>;
}

type SaidProps = Props & { c: Comment; /** It has the main button. */ main?: boolean; /** 1 to 4 answer it. */ keys?: boolean; /** One of several changes that can be kept together. */ group?: boolean; /** Instead of what you said first. */ top?: ComponentChildren; children?: ComponentChildren };
function Said({ b, c, here, bring, gone, hot, setHot, main = false, keys, group, top, children }: SaidProps) {
  const { v, act } = useContext(Ctx), [write, setWrite] = useUnsent(c), away = useShut(c, b), [menu, setMenu] = useState(false);
  const s = v.sessions.find(s => s.id === c.to_session), name = nameOf(v, c.to_session), rest = c.msgs.slice(1), last = rest[rest.length - 1], mine = c.state === "done" || c.state === "asked", enter = main && <Key>⏎</Key>;
  const by = (who: string) => { const id = Number(who.slice(1)); return v.sessions.some(s => s.id === id) ? nameOf(v, id) : name; };
  const had = (c.state === "sent" && (c.handed_at !== null || c.reply)) || c.state === "working"; // Then the first agent may be on it.
  const give = (words: string, calm: boolean) => <><button type="button" data-opens class={`btn${calm ? " quiet" : ""}`} aria-expanded={menu} onClick={() => setMenu(!menu)}>{words}</button>{menu && <Agents to={null} not={c.to_session} close={() => setMenu(false)} pick={to => { setMenu(false); if (to) void act("give", { id: c.id, to }, had ? `${nameOf(v, to)} has it now. ${name} is told to leave it.` : undefined); }} />}</>;
  const keep = (words: string) => may("keep") && <button type="button" {...(c.same ? { class: "btn" } : lead(main))} onClick={() => act("keep", { ids: [c.id] }, c.same ? `Comment ${c.n} is closed.` : `Kept the change from comment ${c.n}.`)}>{words} {!c.same && enter}</button>;
  /** A reply nobody read comes back into its field. Anything else goes, and an agent that has it is told. */
  const takeBack = async () => {
    const words = c.reply ? last : null, before = c.msgs[c.msgs.length - 2]; if (!(await act("take-back", { id: c.id }, words ? undefined : `Your comment is taken back.${c.edits === null ? ` ${name} is told to leave it.` : ""}`))) return;
    if (words && !before?.options?.includes(words.text)) open(c, "reply", words.text);
  }, take = <button type="button" class="btn quiet" onClick={() => void takeBack()}>{c.reply ? "Take back reply" : "Take back"}</button>;
  let now = null, does = null;
  switch (c.state) {
    case "sent": case "working": { const f = fateOf(c, s), unsure = v.unsure?.includes(c.id); now = unsure ? <p>Waiting to hear from your other Mac.</p> : <p><strong>{name}</strong> {f.says}</p>; does = <>{unsure && may("give-now") && <button type="button" class="btn" title="Your other Mac may have given it to an agent already" onClick={() => void act("give-now", { id: c.id })}>Give it now</button>}{!unsure && c.maybe && f.stuck && may("give") && <button type="button" class="btn" title={`If ${name} has it already, it gets it twice`} onClick={() => void act("give", { id: c.id, to: c.to_session, again: c.maybe })}>Send again</button>}{f.stuck && give("Choose another", false)}{c.edits !== null ? <button type="button" class="btn" onClick={() => setWrite("edit")}>Edit</button> : (!f.stuck || c.maybe) && <button type="button" class="btn" onClick={() => setWrite("reply")}>Add to it</button>}{take}{!f.stuck && c.state === "sent" && give("Give it to another", true)}</>; break; }
    case "asked": { const o = last?.options ?? []; does = <>{o.map((o, i) => <button key={o} type="button" data-answer={keys ? i + 1 : undefined} class={`btn${i || !main ? "" : " main"}`} onClick={async () => { if (await act("reply", { id: c.id, text: o })) setWrite(null); }}>{o} {keys && <Key>{i + 1}</Key>}</button>)}{o.length ? <button type="button" class="btn quiet" onClick={() => setWrite("reply")}>Say something else</button> : <button type="button" {...lead(main)} onClick={() => setWrite("reply")}>Answer {enter}</button>}{take}</>; break; }
    case "done":
      now = !c.same ? !may("keep") && <OnMac>You can keep it</OnMac> : <p class="soft">{c.boards ? "None of these boards has changed since you asked." : c.built ? "The picture of the page is the same as when you asked." : "Nothing on this board has changed since you asked."}</p>;
      does = c.same ? <><button type="button" {...lead(main)} onClick={() => setWrite("reply")}>Not yet {enter}</button>{keep("Fine as it is")}</> : <>{keep("Keep")}<button type="button" class={`btn${group ? " quiet" : ""}`} onClick={() => setWrite("reply")}>Not yet</button></>;
  }
  /** Which boards, when you left some out. */
  const on = c.boards && c.label !== "All boards" ? c.boards.flatMap(x => v.boards.find(b => b.id === x.id)?.name.split(" · ").join(", ") ?? []) : [];
  /** What is being edited shows in its field only. */
  const hidden = write === "edit" ? c.edits : null;
  return <article class={hot === c.id ? "hot" : ""} aria-label={`Comment ${c.n}`} onPointerEnter={() => setHot(c.id)} onPointerLeave={() => setHot(null)}>
    {hidden !== 0 && (top ?? <p class="you"><Pin n={c.n} on={mine} /><span>{c.msgs[0]!.text}</span></p>)}
    {on.length > 0 && <p class="soft" title={on.join("\n")}>On {on.length < 3 ? on.join(" and ") : c.label}</p>}
    {!!c.trail?.steps.length && (bring && !here(c) ? <button type="button" class="after" title="Show the board like this" onClick={() => bring(c)}>{wordsFor(c.trail.steps)}</button> : <p class="after">{wordsFor(c.trail.steps)}</p>)}
    {gone.has(c.id) && <p class="soft">{c.label} is no longer on this board.</p>}
    {rest.map((m, i) => (i + 1 === hidden ? null : m.who === "you" ? <p key={i} class="soft reply">{m.text}</p> : <p key={i}><strong class="who">{by(m.who)}</strong>{m.text.replace(/^./, c => c.toUpperCase())}</p>))}
    {now}{children}
    {write ? <Write c={c} to={c.to_session} mode={write} close={() => setWrite(null)} away={away} late={!!unsent(c)?.late && name} /> : does && <div class="does">{does}</div>}
  </article>;
}

/** What the agent says about the real page, and what you can do about it. Saying what is off starts a comment. */
function Real({ b, page, point, main, keys }: { b: Board; page: Page; point: Props["point"]; main: boolean; keys: boolean }) {
  const { v, route, act } = useContext(Ctx), c = ofPage(page), [write, setWrite] = useUnsent(c), away = useShut(c, b), at = `${route.ref}/${b.slug}`, asked = page.state === "asked", o = page.talk[page.talk.length - 1]?.options ?? [], enter = main && <Key>⏎</Key>, lists = !asked && page.differs !== null, last = page.talk.findLastIndex(m => m.built);
  const send = (text: string) => (asked ? act("answer-page", { board: at, text }) : act("comment", { board: at, rect: { x: 0, y: 0, w: b.w, h: b.h }, text, to: null, send: false, built: { name: "The whole page" } }));
  return <article aria-label="The built page">
    {page.talk.map((m, i) => (lists && i === last ? <Differences key={i} {...{ b, page, point }} /> : !m.text ? null : m.who === "you" ? <p key={i} class="soft reply">{m.text}</p> : <p key={i}><strong class="who">{nameOf(v, Number(m.who.slice(1)))}</strong>{m.text.replace(/^./, c => c.toUpperCase())}</p>))}
    {lists && !!page.talk[last]?.text && <p>{page.talk[last]!.text}</p>}
    {!asked && page.sample && <p class="soft">The picture shows sample data, not your signed-in app.</p>}
    {!asked && !page.now && <p class="soft">The design has changed since it built this.</p>}
    {write ? <Write c={c} to={page.to_session} mode={write} close={() => setWrite(null)} away={away} send={send} joins={!asked} ask={asked ? "Your answer" : "What is off?"} />
      : asked && !may("answer-page") ? <OnMac>Answer it</OnMac> : asked ? <div class="does">{o.map((o, i) => <button key={o} type="button" data-answer={keys ? i + 1 : undefined} class={`btn${i || !main ? "" : " main"}`} onClick={async () => { if (await send(o)) setWrite(null); }}>{o} {keys && <Key>{i + 1}</Key>}</button>)}{o.length ? <button type="button" class="btn quiet" onClick={() => setWrite("reply")}>Say something else</button> : <button type="button" {...lead(main)} onClick={() => setWrite("reply")}>Answer {enter}</button>}</div>
      : <div class="does">{may("keep-page") && <button type="button" {...lead(main)} onClick={() => act("keep-page", { board: at }, "Kept the built page.")}>Keep {enter}</button>}<button type="button" class="btn" onClick={() => setWrite("reply")}>Not yet</button></div>}
  </article>;
}

type Past = ReturnType<Store["decided"]>;
/** What was decided on this board before, out of the way until you ask. */
function Decided({ b, n }: { b: Board | null; n: number }) {
  const { v, undo } = useContext(Ctx), [open, set] = useState(false), [past, setPast] = useState<Past | null>(null), at = `${v.project.slug}/${v.design.slug}${b ? `/${b.slug}` : ""}`;
  useEffect(() => { if (!open) return; let on = true; api<Past>(`decided?of=${encodeURIComponent(at)}`).then(p => on && setPast(p), () => {}); return () => { on = false; }; }, [open, at, v.decided[b?.id ?? 0]?.moves]);
  const all = { sessions: [...v.sessions, ...(past?.sessions ?? []).filter(s => !v.sessions.some(o => o.id === s.id)).map(s => ({ ...s, now: false, failed: null }))] };
  return <section class="decided" aria-label="Decided before">
    <button type="button" class="fold" aria-expanded={open} onClick={() => set(!open)}><span>Decided</span><small>{n}</small><Icon i="down" s={15} /></button>
    {open && past?.items.map(i => { const pair = i.kind === "choice" ? [i.by, i.over] : [], [by, over] = pair.map(id => inPair(all, id, pair)); return <article key={i.key}>
      {i.kind === "comment" ? <><p class="you"><Pin n={i.n} on={false} /><span>{i.text}</span></p>{i.back && <p class="soft">You took this back.</p>}{i.said && !i.back && <p><strong class="who">{nameOf(all, i.by)}</strong>{i.said.replace(/^./, c => c.toUpperCase())}</p>}</>
        : i.kind === "deleted" ? <><p class="you"><Pin n={i.n} on={false} /><span>{i.text}</span></p><p class="soft">You deleted this before anyone got it.</p></>
        : i.kind === "page" ? <p>You kept the built page.</p>
        : <><p>{i.said}</p>{by !== over && !i.neither && <p class="soft">By {by}</p>}</>}
      <div class="does"><small>{when(i.at)}</small>{i.undo !== null && (may("keep") || i.kind === "deleted" || (i.kind === "comment" && i.back)) && <button type="button" class="btn quiet" onClick={() => undo(i.undo!)}>{i.with > 1 ? `Undo all ${i.with}` : "Undo"}</button>}</div>
    </article>; })}
  </section>;
}

function Write({ c, mode, close, away, late, send, ask, to, joins = mode === "reply" && c.state === "done" }: { /** It waits for the rest of your review. An answer to a question doesn't: the agent waits for that. */ joins?: boolean; c: Of; /** Who it is said to. */ to: number | null; mode: "reply" | "edit"; /** It was sent. */ close: () => void; /** Not sent, and kept. */ away: () => void; /** Who got the comment while it was being edited. */ late?: string | false; /** Instead of replying to a comment. */ send?: (text: string) => Promise<boolean>; ask?: string }) {
  const { act } = useContext(Ctx), { n, kept, send: sendAll } = useContext(ReviewCtx), [u] = useState(() => unsent(c)), [text, set] = useState(u?.text ?? ""), field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => { if (!u?.fresh) return; u.fresh = false; const e = field.current!; e.focus({ preventScroll: true }); e.setSelectionRange(e.value.length, e.value.length); }, []);
  // Pressed twice, it is still said once.
  const doing = useRef<Promise<boolean> | null>(null), done = (text: string) => { if (!text.trim()) return Promise.resolve(false); return (doing.current ??= (async () => { if (!(await (send ? send(text) : act(mode === "edit" ? "draft" : "reply", { id: c.id, text, hold: joins })))) { doing.current = null; return false; } close(); return true; })()); };
  // What you write here goes out with the rest too, so the page has to know of it.
  const me = useRef<Writing>({ text, to, add: async () => false }); me.current.to = to; me.current.text = text; me.current.add = () => done(me.current.text);
  useLayoutEffect(() => { if (!joins) return; const w = me.current; writings.add(w); redraw(); return () => { writings.delete(w); redraw(); }; }, [joins]);
  const change = (t: string) => { const was = !!text.trim(); set(t); typed(c, t); me.current.text = t; if (joins && was !== !!t.trim()) redraw(); };
  return <form class="form" onSubmit={e => { e.preventDefault(); void done(text); }}>
    {late && <p class="soft">{late} has your comment now. This is sent as something you add.</p>}
    <textarea ref={field} rows={3} aria-label={mode === "edit" && !c.edits ? "Your comment" : "Your reply"} placeholder={ask ?? (c.state === "done" ? "What’s still wrong?" : c.state === "asked" ? "Your answer" : "What else?")} value={text} onInput={e => change(e.currentTarget.value)}
      onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.isComposing) { e.preventDefault(); void done(text); } if (e.key === "Escape") { e.stopPropagation(); away(); } }} />
    <div class="does"><button class="btn main" disabled={!text.trim()}>{mode === "edit" ? "Save" : joins ? "Add" : "Send"} <Key>⏎</Key></button>{joins && <button type="button" class="btn quiet" disabled={!n} onClick={() => void sendAll()}>{sendWord({ n, kept })} <Key>⌘ ⏎</Key></button>}<button type="button" class="btn quiet" onClick={away}>Cancel</button></div></form>;
}

export function Agents({ to, not, close, pick, title, children, cls = "" }: { to: number | null; not?: number | null; close: () => void; pick: (id: number) => void; /** Said above them. */ title?: string; /** What else can be done with it. */ children?: ComponentChildren; cls?: string }) {
  const { v } = useContext(Ctx), live = reachable(v).filter(s => s.id !== not), ids = live.map(s => s.id), at = (s: (typeof live)[number]) => (macOf(v, s.id) ? `, on ${macOf(v, s.id)}` : "");
  return <Panel label="Who gets this" cls={`agents ${cls}`} fit={!title} close={close}>{title && <h2>{title}</h2>}
    <div class="these">{live.map(s => { const r = reachOf(s), which = whoIs(v, s.id, ids).which ?? s.task, drew = title && drewLine(v, s.id); return <button key={s.id} type="button" class="who" aria-pressed={s.id === to} data-first={s.id === to ? "" : undefined} onClick={() => pick(s.id)}><i>{s.id === to && <Icon i="check" s={17} />}</i><span><span class="of"><By of={[makerOf(s.harness)]} /><strong>{agentName(s.harness)}</strong>{r !== "now" && <time>{ago(s.seen)}</time>}</span>{(drew || which) && <span class="which">{drew || which}</span>}<small>{asleepOn(s) ? `Waits until ${asleepOn(s)} is awake` : `${reachIn(s, r, GETS)}${at(s)}`}</small></span></button>; })}</div>
    {!live.length && <p>{not ? "No other agent is here to get this." : "No agent is here to get this."}</p>}{children}
  </Panel>;
}
