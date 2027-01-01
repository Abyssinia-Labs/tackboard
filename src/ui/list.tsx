/** The sidebar. Open, it shows one level at a time: every design, the boards of one, or its versions. Closed, it keeps what you need to go on. */
import { appHere, copy as copyOut } from "./app";
import type { ComponentChildren } from "preact";
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { AROUND, tallOf } from "./layout";
import { Bell } from "./bell";
import { crewAt, madeOf, pageOf } from "./built";
import { isDone } from "./home";
import { type Board, type Comment, type Overview, type Part, type Todo, Ctx, HOME, ago, count, crewLine, crewOf, kindsOf, markOf, nameOf, newsOf, projectAt, wide, wideMark, shortName, urlOf, when } from "./lib";
import { More } from "./menu";
import { MacsCtx, staysHere } from "./macs";
import { ReviewCtx, asText, farOf, namesOf, sentLine, toSend } from "./review";
import { Agents, Line, inOrder } from "./talk";
import { By, Dot, Icon, Key, Panel, Shape } from "./parts";
import { may, way } from "./wire";
import { SideCtx, useInView } from "./side";

export const Need = ({ children }: { children: ComponentChildren }) => <b class="need"><Dot />{children}</b>;
/** Comments that wait for you to send them. */
export const leftWith = (n: number) => `${n} to send`;
export const needs = (n: number, more = false) => `${n} ${more ? "more " : ""}${n === 1 ? "needs" : "need"} you`;
/** Blue is what you haven't seen yet: a filled label for what you never opened, and a dot for what you know but has changed. Where there is no room for its word, pointing at the dot says it. */
export const Newer = ({ children, title }: { children: string; title?: string }) => <b class="newer" title={title}>{children}</b>;
export const Fresh = ({ children }: { children: string }) => <small class="fresh" title={children}><i aria-hidden="true" /><span>{children}</span></small>;
/** For several boards at once, a design or a group: what is new, and what needs you. One doesn't hide the other. Null when it is neither. */
/** `unsent`: comments you wrote there and didn't send. That is your turn too. */
export function marks(news: ReturnType<typeof newsOf>, waiting: number, unsent = 0) {
  const told = news && (news.is === "new" ? <Newer title={news.all === news.text ? undefined : news.all}>{news.text}</Newer> : <Fresh>{news.text}</Fresh>);
  return told || waiting > 0 || unsent > 0 ? <span class="marks">{told}{waiting > 0 && <Need>{waiting}</Need>}{unsent > 0 && <Need>{leftWith(unsent)}</Need>}</span> : null;
}

/** A line of the list. When it is the picked one and there is something to say about it, it opens into a card. `more` is a control of its own at the right end. `mark`: only the keyboard is there, the page isn't. */
export function Row({ icon, name, href, on, mark, head, inside, apart, past, right, more, onPick, children }: { icon?: ComponentChildren; name: string; href: string; on?: boolean; mark?: boolean; head?: boolean; inside?: boolean; apart?: boolean; /** Finished, so it steps back. */ past?: boolean; right?: ComponentChildren; more?: ComponentChildren; onPick: () => void; children?: ComponentChildren }) {
  const me = useRef<HTMLAnchorElement>(null);
  useInView(me, !!on, !!children);
  const a = <a ref={me} class={`row${inside && !children ? " in" : ""}${head ? " head" : ""}${apart && !more ? " apart" : ""}${past ? " past" : ""}${on ? " on" : ""}`} href={way.href(href)} aria-current={on ? (mark ? "true" : "page") : undefined} title={name.length > 48 ? name : undefined}
    onClick={e => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); onPick(); }}>{icon}<span class="n">{name}</span>{right}</a>, line = more ? <div class={`with${apart ? " apart" : ""}`}>{a}{more}</div> : a;
  return children ? <div class={`card${inside ? " in" : ""}`}>{line}<div class="said">{children}</div></div> : line;
}

/** Opens and closes the sidebar. It stays under the pointer, so a second click undoes the first. */
export function Toggle() {
  const side = useContext(SideCtx), what = side.shut ? "Open the sidebar" : "Close the sidebar";
  return <button type="button" class="tap toggle" aria-label={what} aria-expanded={!side.shut} title={`${what} (S)`} onMouseDown={e => e.preventDefault() /* What you are writing keeps the focus. */} onClick={() => side.set(!side.shut)}><Icon i="side" s={18} /></button>;
}
const Find = ({ find }: { find: () => void }) => <button type="button" class="tap" aria-label="Find anything" title="Find anything (⌘K)" onClick={find}><Icon i="find" s={18} /></button>;

/** An agent's link opens in the browser. This goes on at the same place in the app. */
function ToApp() {
  const [is, set] = useState(false); useEffect(() => { void appHere().then(set); }, []);
  return is ? <button type="button" class="tap" aria-label="Open in the Tackboard app" title="Open in the Tackboard app" onClick={() => location.assign(`tackboard://open${location.pathname}${location.search}`)}><Icon i="app" s={18} /></button> : null;
}

/** `more` is a control of its own after the title. */
export function Head({ up, to, title, right, more, find }: { up: string; to: () => void; title: string; right?: ComponentChildren; more?: ComponentChildren; find: () => void }) {
  return <><div class="up"><Toggle /><button type="button" class="back" title="Up a level (Esc)" onClick={to}><Icon i="back" s={16} /><span>{up}</span></button><ToApp /><Find find={find} /></div>
    <div class="title"><h1 class={title.length > 20 ? "long" : title.length > 9 ? "mid" : ""}>{title}</h1>{more}{right}</div></>;
}

export type Next = { text: string; calm: boolean; go: () => void; /** It leads to boards you haven't seen. */ fresh?: boolean; /** Its own key, which works wherever it is shown. */ key?: string } | null;
/** What needs you in other designs, while Space still has something in this one, and what you didn't send there. */
export type Others = { where: string; what: string; go: () => void; /** Why it is there. */ why: string }[];
/** What is ready to be sent. `last`: nothing is left to look at, so this is the next thing to do. */
export type Out = { n: number; last: boolean; /** You have seen every board as it is now. */ all: boolean; go: () => void } | null;
export const THERE = "Go there now. Space leads there when you are through with this design";
/** Always the same place, always the same key: the next thing that needs you. */
export function Foot({ next, others = [], out, also, note, nil = "Nothing needs you" }: { next: Next; /** Said above what sends it. */ note?: ComponentChildren; others?: Others; out?: Out; /** What else can be done here. */ also?: ComponentChildren; nil?: string | null }) {
  return <div class="foot">{others.map(o => <button key={o.what} type="button" class="others" title={o.why} onClick={o.go}><Icon i="design" /><span class="n">{o.where}</span><Need>{o.what}</Need></button>)}{also}
    {out && <>{out.last && out.all && <p class="seen-all">You’ve seen every board.</p>}{note}<button type="button" class={`go send${out.last ? "" : " out"}`} onClick={out.go}><span>Send {count(out.n, "comment")}</span><Key>⌘ ⏎</Key></button></>}
    {next ? <button type="button" class={`go${next.calm ? " calm" : ""}`} onClick={next.go}><span>{next.fresh && <i class="blue" aria-hidden="true" />}{next.text}</span>{next.key && <Key>{next.key}</Key>}<Key>Space</Key></button> : nil !== null && <p class="nil">{nil}</p>}</div>;
}

/** The same where there is only room for an icon. */
export const Elsewhere = ({ others }: { others: Others }) => <>{others.slice(0, 1).map(o => <button key={o.what} type="button" class="tap" aria-label={`${o.where}: ${o.what}`} title={`${o.where}: ${o.what}. ${o.why}`} onClick={o.go}><Icon i="design" s={18} /><Dot /></button>)}</>;

/** The closed sidebar: open it, find, go up, what is said about the open board, who is here, and the next one that needs you. */
export function Rail({ up, to, find, said, version, crew, others = [], out, send, next, nil }: { up?: string; to?: () => void; find: () => void; said?: { /** What it is said about. */ of: string; open: boolean; mine: boolean; flip: () => void } | null; version?: string | null; crew?: boolean; others?: Others; out?: Out; send?: { text: string; go: () => void; /** The key that does it. */ key?: string } | null; next: Next; /** Says why there is no next one, when it isn't that nothing needs you. */ nil?: string }) {
  const side = useContext(SideCtx), n = next && /^\d+/.exec(next.text)?.[0];
  return <nav class="rail" aria-label="Sidebar, closed"><Toggle /><Find find={find} />{up && to && <button type="button" class="tap" aria-label={`Up to ${up}`} title={`Up to ${up} (Esc)`} onClick={to}><Icon i="back" s={18} /></button>}
    {version && <button type="button" class="tap on" aria-label={`${version}. Show all versions`} title={version} onClick={side.show}><Icon i="versions" s={18} /></button>}
    {said && <button type="button" class={`tap gap${said.open ? " on" : ""}`} aria-expanded={said.open} aria-label={`Comments on ${said.of}${said.mine ? ", your turn" : ""}`} title={said.open ? "Put the comments away" : "Show the comments"} onClick={said.flip}><Icon i="talk" s={18} />{said.mine && <Dot />}</button>}
    <span class="grow" /><ToApp />{crew && <Crew small />}<Elsewhere others={others} />
    {out && <button type="button" class={`go send${out.last ? "" : " out"}`} aria-label={`Send ${count(out.n, "comment")}`} title={`Send ${count(out.n, "comment")} (⌘⏎)`} onClick={out.go}><Icon i="send" s={15} />{out.n > 99 ? "99+" : out.n}</button>}
    {send && <button type="button" class="tap" aria-label={send.text} title={send.key ? `${send.text} (${send.key})` : send.text} onClick={send.go}><Icon i="next" s={18} /></button>}
    {next ? <button type="button" class={`go${next.calm ? " calm" : ""}`} aria-label={next.text} title={`${next.text} (Space${next.key ? ` or ${next.key}` : ""})`} onClick={next.go}>{n ? (n.length > 2 ? "99+" : n) : <Icon i="next" s={18} />}{next.fresh && <i class="blue" aria-hidden="true" />}</button> : out?.last ? null : nil ? <span class="tap nil" role="img" aria-label={nil} title={nil} /> : <span class="tap nil" role="img" aria-label="Nothing needs you" title="Nothing needs you"><Icon i="check" s={18} /></span>}</nav>;
}

/** Which agents are on this design, here now or a while ago. Pressing it says what each is doing and whether a comment gets to it. */
export function Crew({ small }: { small?: boolean }) {
  const { v } = useContext(Ctx), [open, set] = useState(false), [at, tick] = useState(0), crew = useMemo(() => crewOf(v.sessions), [v, at]), line = crewAt(v) ?? sentLine(v) ?? crewLine(crew);
  // "Here now" and "5 min ago" go stale by themselves, without anything new from the service.
  useEffect(() => { const t = setInterval(() => tick(x => x + 1), 6e4); return () => clearInterval(t); }, []);
  if (!line) return null; const what = `${line.who}, ${line.when.replace(/^./, c => c.toLowerCase())}`;
  return <><button type="button" data-opens class={small ? "tap" : "crew"} aria-expanded={open} aria-label={`Agents: ${what}`} title={small ? what : undefined} onClick={() => set(!open)}><By of={line.kinds} s={small ? 18 : 16} />{!small && <><span class="n">{line.who}</span><small>{line.when}</small></>}</button>
    {open && <Panel label="Agents on this design" cls={`crew-all${small ? " small" : ""}`} close={() => set(false)}><h2>Agents on this design</h2><ul>{crew.map(m => <li key={m.id}><span class="of"><By of={[m.kind]} /><strong>{m.name}</strong><time>{m.here ? "Here now" : ago(m.seen)}</time></span>{m.task && <p>{m.task}</p>}<small>{m.reach}</small></li>)}</ul><Bell /></Panel>}</>;
}

/** Who gets your review. It takes the place of the line about the agents while there is something to send. */
export function Toward({ open, set }: { open: boolean; set: (open: boolean) => void }) {
  const { v, say } = useContext(Ctx), { n, to, pick, aims: ids, gather } = useContext(ReviewCtx), who = namesOf(v, ids), one = new Set(ids).size === 1 ? ids[0]! : null, line = who ?? "nobody yet", far = who && farOf(v, ids), full = far ? `${line}, on ${far}` : line;
  const copy = async () => { set(false); const all = await gather(); if (!all) return; await copyOut(asText(all, toSend(all))); say("Copied. Paste it into any chat with an agent. Your comments stay here."); };
  return <div class="toward"><button type="button" data-opens aria-expanded={open} aria-label={`Who gets this: ${full}`} title={full} onClick={() => set(!open)}><By of={kindsOf(v, ids)} /><span class="n">To <b>{line}</b>{far && ` · ${far}`}</span><Icon i="down" s={15} /></button>
    {open && <Agents to={one} cls="toward-who" title={`Who gets ${n === 1 ? "this comment" : `these ${n} comments`}`} close={() => set(false)} pick={id => { pick(id); set(false); }}>
      {to !== null && ids.includes(to) && <button type="button" class="who" onClick={() => { pick(null); set(false); }}><i /><span><strong>Whoever drew each board</strong></span></button>}
      {n > 0 && <><hr /><button type="button" class="who" onClick={() => void copy()}><i><Icon i="copy" s={17} /></i><span><strong>Copy as text</strong><small>For a chat that isn’t connected</small></span></button></>}
    </Agents>}</div>;
}

const WORD = { pick: "Two versions", asked: "Question", done: "Changed", same: "No change", built: "Built" } as const;
/** What the list and the overview say after a board's name. */
export function State({ b, list, brief, told }: { /** Its comments are listed under it, and say the rest. */ told?: "all" | "some"; b: Board; list: Todo[]; /** Beside its picture, which shows by itself how far it is. */ brief?: boolean }) {
  const { v } = useContext(Ctx), page = pageOf(v, b), m = v.version === v.open ? markOf(b, list, v.comments, Date.now(), madeOf(v, page)) : null; if (m && (told && (m.is === "held" || m.is === "sent") || (told === "all" && (m.is === "asked" || m.is === "done" || m.is === "same")))) return null;
  switch (m?.is) {
    case "pick": case "asked": case "done": case "same": case "built": return <Need>{WORD[m.is]}</Need>;
    case "drawing": return <small class="spare">Drawing</small>;
    case "held": return <small>{leftWith(m.n)}</small>;
    case "sent": return <small>Sent</small>;
    case "changed": return <small class="spare">Changed</small>;
    case "building": return brief ? null : <small>Building</small>;
    case "unbuilt": return brief ? page?.image ? <small>Changed since it was built</small> : null : <small>Not built yet</small>;
    case "made": return brief ? null : <small>Built</small>;
    case "updated": return <Fresh>Updated</Fresh>;
    case "new": return <Newer>New</Newer>;
    default: return null;
  }
}
/** The same for all boards at once: what you said about them together. */
export function StateAll() {
  const { v } = useContext(Ctx), m = wideMark(wide(v));
  return !m ? <small>{v.boards.length}</small> : m.is === "held" ? <small>{leftWith(m.n)}</small> : m.is === "sent" ? <small>Sent</small> : <Need>{WORD[m.is]}</Need>;
}
/** As if you hadn't seen how it is now. */
export const changedOnly = (b: Board): Board => ({ ...b, seen: Math.max(1, b.rev - 1) });
/** A board's name with the group it belongs to, for where the group isn't written above it. */
export const Named = ({ b, p }: { b: Board; p: Part }) => <>{!p.single && !p.kind && <span class="part-of">{p.name}, </span>}{shortName(b, p)}</>;

/** What to look at on a board, in the words of who drew it. */
export function Why({ b }: { b: Board }) { const { v } = useContext(Ctx); return b.look !== null && b.why ? <p><strong class="who">{nameOf(v, b.by)}</strong>{b.why}</p> : null; }

export function Boards({ parts, list, active, still, foot, who, talk, tall }: { /** Who gets your review, or which agents are here. */ who: ComponentChildren; parts: Part[]; list: Todo[]; active: Board | null; /** What changed on the open board is being told, so its line goes on saying that it did. */ still: boolean; foot: ComponentChildren; talk: ComponentChildren; tall: number }) {
  const { v, route, go } = useContext(Ctx), roomy = tallOf([{ name: "All boards" }, ...parts.flatMap((p, i) => (p.single ? [{ name: p.name, apart: !!parts[i - 1] && !parts[i - 1]!.single }] : [{ name: p.name, apart: true }, ...p.boards.map(b => ({ name: shortName(b, p), inside: true }))]))]) <= tall - AROUND - (v.design.about ? 44 : 0) - (v.design.done ? 26 : 0);
  const to = (r: object) => ({ href: urlOf({ ...route, version: null, versions: false, part: null, board: null, ...r }), onPick: () => go({ version: null, versions: false, part: null, board: null, ...r }) });
  /** What you said about a board stands under its line, wherever you are: this list is the whole review. */
  const cs = v.version === v.open ? Map.groupBy(inOrder(v.comments), c => (c.boards ? 0 : c.board_id)) : new Map<number, Comment[]>(), under = (id: number) => (cs.has(id) ? <div class={`said-under${id ? "" : " top"}`}>{cs.get(id)!.map(c => <Line key={c.id} c={c} />)}</div> : null);
  const board = (b: Board, p: Part, apart = false) => { const on = b.id === active?.id; return <div key={b.id} class="one"><Row icon={<Shape w={b.w} h={b.h} />} name={shortName(b, p)} on={on} inside={!p.single} apart={apart} right={<State b={on && still ? changedOnly(b) : b} list={list} told={!cs.has(b.id) ? undefined : on && talk ? "some" : "all"} />} more={<More kind="board" at={`${route.ref}/${b.slug}`} name={b.name} first={v.version === v.open ? b.look !== null : undefined} groups={v.version === v.open ? v.groups : undefined} stays={!!v.mac} />} {...to({ board: b.slug })}>{on && (talk || (b.look !== null && b.why)) ? <><Why b={b} />{talk}</> : null}</Row>{!(on && talk) && under(b.id)}</div>; };
  // A long list keeps its groups closed, all but the one you are in.
  const opened = (p?: Part) => !!p && !p.single && (roomy || p.kind === "first" || route.part === p.name || p.boards.some(b => b.id === active?.id || cs.get(b.id)?.some(c => c.state === "waiting")));
  return <nav class="list" aria-label="Boards">
    <Head up={v.project.name} to={() => go({ ...HOME, project: v.project.slug })} title={v.design.name} find={() => go({ ...HOME, find: true })} more={<More kind="design" at={route.ref!} name={v.design.name} done={v.design.done !== null} />} right={<button type="button" class="ver" title="Every version of this design" onClick={() => go({ versions: true, board: null, part: null })}><Icon i="versions" s={16} />Version {v.version}</button>} />
    {v.design.about && <p class="sentence">{v.design.about}</p>}{v.design.done !== null && <p class="sentence is-done"><Icon i="check" s={15} />Done</p>}
    <div class="rows">
      {v.boards.length > 0 && <Row icon={<Icon i="all" />} name="All boards" right={<StateAll />} on={!active && !route.part} {...to({})}>{!active && !route.part ? talk : null}</Row>}{(active || route.part || !talk) && under(0)}
      {parts.map((p, i) => {
        if (p.single) return board(p.boards[0]!, p, opened(parts[i - 1]));
        const here = opened(p), are = here ? [] : p.boards.map(b => markOf(b, list, v.comments)?.is), n = are.filter(m => m && m in WORD).length, fresh = are.filter(m => m === "new").length, updated = are.filter(m => m === "updated").length;
        return [<Row key={p.name} icon={<Icon i={p.kind === "first" ? "first" : "group"} />} name={p.name} head apart={here || opened(parts[i - 1])} on={route.part === p.name} right={marks(newsOf(fresh, updated, p.boards.length), n) ?? <small>{p.boards.length}</small>} {...to({ part: p.name })} />, ...(here ? p.boards.map(b => board(b, p)) : [])];
      })}
    </div>{who}{foot}
  </nav>;
}

export function Versions({ foot }: { foot?: ComponentChildren }) {
  const { v, route, go, act, say } = useContext(Ctx), ref = route.ref!, [form, open] = useState<"close" | "export" | null>(null), [text, set] = useState("");
  const field = useRef<HTMLInputElement>(null); useLayoutEffect(() => { field.current?.focus(); field.current?.select(); }, [form]);
  const start = (f: "close" | "export") => { set(f === "close" ? "" : `${v.project.root}/design/${v.design.slug}`); open(f); };
  const goOn = async () => { const from = v.version; if (await act("go-on", { design: ref, from })) { say(`Version ${v.open + 1} starts from version ${from}. Version ${v.open} is kept.`); go({ version: null, versions: false, board: null }); } };
  const done = async () => {
    if (!text.trim()) return;
    if (form === "close") { if (await act("close-version", { design: ref, name: text })) { say(`Version ${v.open} is closed. Version ${v.open + 1} starts from it.`); open(null); } }
    else if (await act("export", { design: `${ref}/v${v.version}`, dir: text })) { say(`Saved ${count(v.boards.length, "board")} to ${text}.`); open(null); }
  };
  return <nav class="list" aria-label="Versions">
    <Head up={v.design.name} to={() => go({ versions: false, version: null, board: null })} title="Versions" find={() => go({ ...HOME, find: true })} />
    <div class="rows">{v.versions.map(x => { const now = x.n === v.open, on = x.n === v.version, to = { ...route, board: null, part: null, versions: true, version: now ? null : x.n };
      return <Row key={x.n} icon={<Icon i="versions" />} name={x.name ? `${x.n}. ${x.name}` : `Version ${x.n}`} on={on} right={<small>{now ? "Open now" : when(x.closed_at!)}</small>} href={urlOf(to)} onPick={() => go(to)}>
        {on && (!now || x.asked.length > 0 || x.from_n) ? <>
          {x.from_n && <p class="soft">Went on from version {x.from_n}</p>}
          {x.asked.length > 0 && <><p class="soft">What you asked for</p>{x.asked.map(t => <p key={t}>{t}</p>)}</>}
          {!now && !x.asked.length && <p class="soft">{count(v.boards.length, "board")}, {count(x.changes, "change")}</p>}
          {!now && may("go-on") && <button type="button" class="btn main" onClick={goOn}>Go on from here</button>}</> : null}
      </Row>; })}</div>
    <div class="foot">{form ? <form class="form" onSubmit={e => { e.preventDefault(); void done(); }} onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); open(null); } }}>
        <label>{form === "close" ? `A name for version ${v.open}` : "Save as HTML files in"}<input ref={field} value={text} placeholder={form === "close" ? "One blue button" : ""} onInput={e => set(e.currentTarget.value)} /></label>
        <div class="does"><button class="btn main" disabled={!text.trim()}>{form === "close" ? "Close it" : "Export"} <Key>⏎</Key></button><button type="button" class="btn quiet" onClick={() => open(null)}>Cancel</button></div></form>
      /* A phone only looks at them. */ : !may("close-version") ? foot : <div class="form">{v.version === v.open && <><button type="button" class="btn card-btn" onClick={() => start("close")}>Close version {v.open}…</button><p>Keeps every board as it is now, so you can come back to it. Version {v.open + 1} goes on from here, and nothing is lost.</p></>}<button type="button" class="btn card-btn" onClick={() => start("export")}>Export {v.version === v.open ? "" : `version ${v.version} `}to the repo…</button><p>Saves every board as an HTML file in the project’s folder.</p></div>}{foot}</div>
  </nav>;
}

/* ---- every design ---- */

export type Found = { key: string; ref: string; board: string | null; name: string; project: string; waiting: number; /** Comments you wrote there and didn't send. */ unsent: number; news: ReturnType<typeof newsOf>; boards: number; first: string | null; cover: { hash: string; w: number; h: number } | null; /** Nothing is left to do on it. */ done: boolean };
/** Every design by project, or what matches the words: designs first, then boards. */
export function findIn(all: Overview, q: string): Found[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean), hit = (s: string) => words.every(w => s.toLowerCase().includes(w));
  const designs = all.flatMap(p => p.designs.filter(d => !words.length || hit(`${p.name} ${d.name}`)).map((d): Found => ({ key: `${d.id}`, ref: `${p.slug}/${d.slug}`, board: null, name: d.name, project: p.name, waiting: d.waiting, unsent: d.unsent, news: newsOf(d.unopened, d.unseen - d.unopened, d.boards), boards: d.boards, first: d.first, cover: d.cover ?? null, done: isDone(d) })));
  if (!words.length) return designs;
  return [...designs, ...all.flatMap(p => p.designs.flatMap(d => d.names.filter(b => hit(`${p.name} ${d.name} ${b.name}`) && !hit(`${p.name} ${d.name}`)).map((b): Found => ({ key: `${d.id}/${b.slug}`, ref: `${p.slug}/${d.slug}`, board: b.slug, name: b.name.split(" · ").join(", "), project: d.name, waiting: 0, unsent: 0, news: null, boards: 0, first: null, cover: { hash: b.hash, w: b.w, h: b.h }, done: false })))).slice(0, 40)];
}

/** Under their projects. Two folders can have the same name, so it goes by address. */
export const byProject = (found: Found[]) => [...Map.groupBy(found.filter(f => !f.board), f => f.ref.split("/")[0]!)].map(([slug, designs]) => ({ slug, name: designs[0]!.project, designs }));

/** One design in a list. */
const Line1 = ({ f, on, inside, open }: { f: Found; on: boolean; inside?: boolean; open: (f: Found) => void }) => <Row icon={f.board && f.cover ? <Shape {...f.cover} /> : <Icon i="design" />} name={f.name} inside={inside} past={f.done} right={marks(f.done ? null : f.news, f.waiting, f.unsent) ?? <small>{f.board ? f.project : f.done && inside ? "Done" : f.boards}</small>} more={!f.board && <More kind="design" at={f.ref} name={f.name} done={f.done} />} on={on} mark href={`/${f.ref}${f.board ? `/${f.board}` : ""}`} onPick={() => open(f)} />;

/** One project: what is open in it, then what is done. */
export function InProject({ p, found, at, open, up, find, foot }: { p: Overview[number]; found: Found[]; at: string | null; open: (f: Found) => void; up: () => void; find: () => void; foot: ComponentChildren }) {
  const macs = useContext(MacsCtx), done = found.filter(f => f.done), line = (f: Found) => <Line1 key={f.key} f={f} on={f.key === at} open={open} />;
  return <nav class="list" aria-label={`Designs in ${p.name}`}><Head up="Designs" to={up} title={p.name} find={find} more={<More kind="project" at={p.slug} name={p.name} only={staysHere(macs?.m, p)} />} />
    <div class="rows">{found.filter(f => !f.done).map(line)}{done.length > 0 && <p class="row head apart"><Icon i="check" /><span class="n">Done</span><small>{done.length}</small></p>}{done.map(line)}</div>{foot}</nav>;
}

export function Designs({ found, q, setQ, at, seek, open, project, done, foot, finding, up }: { /** Opens the page of a project. */ project: (slug: string) => void; /** How much is done in each project, for those that have any. */ done: { slug: string; name: string; n: number }[]; found: Found[]; q: string; setQ: (q: string) => void; /** Where the arrow keys are, or what Enter opens. */ at: string | null; /** The field has the focus, or lost it. */ seek: (on: boolean) => void; open: (f: Found) => void; foot: ComponentChildren; finding: boolean; /** Back to every design, from the archive. */ up?: () => void }) {
  const field = useRef<HTMLInputElement>(null); useEffect(() => { if (finding) field.current?.focus(); }, [finding]);
  const boards = found.filter(f => f.board);
  const row = (f: Found) => <Line1 key={f.key} f={f} on={f.key === at} inside open={open} />, groups = byProject(found);
  // While you search, what is done is among what was found. Otherwise it is one line, also in a project where nothing else is left.
  const projects = q ? groups : [...groups, ...done.filter(d => !groups.some(g => g.slug === d.slug)).map(d => ({ ...d, designs: [] as Found[] }))];
  return <nav class="list" aria-label="Designs"><div class="up first"><Toggle />{up ? <button type="button" class="back" title="Up a level (Esc)" onClick={up}><Icon i="back" s={16} /><span>Designs</span></button> : <h1>Designs</h1>}<ToApp /></div>
    <label class="find"><Icon i="find" s={17} /><input ref={field} aria-label="Find a project, design or board" placeholder="Find anything" value={q} onInput={e => setQ(e.currentTarget.value)} onFocus={() => seek(true)} onBlur={() => seek(false)} /><Key>⌘ K</Key></label>
    <div class="rows">
      {projects.map(p => { const past = q ? undefined : done.find(d => d.slug === p.slug), to = { href: projectAt(p.slug), onPick: () => project(p.slug) }; return [<Row key={p.slug} icon={<Icon i="project" />} name={p.name} head apart more={<More kind="project" at={p.slug} name={p.name} />} {...to} />, ...p.designs.map(row), past && <Row key={`${p.slug} done`} icon={<Icon i="check" />} name="Done" inside past right={<small>{past.n}</small>} {...to} />]; })}
      {boards.length > 0 && <p class="row head apart"><Icon i="find" /><span class="n">Boards</span></p>}{boards.map(row)}
      {!found.length && q && <p class="row"><small>Nothing is called that.</small></p>}
    </div>{foot}</nav>;
}
