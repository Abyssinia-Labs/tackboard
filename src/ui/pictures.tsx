/** Several boards at once, and the first page. */
import type { ComponentChildren } from "preact";
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { type Held, type Named as OneBoard, type OneDesign, SHAPE, WHY, acrossOf, changed, designsOf, flow, groupOf, highOf, hold, isDone, isOpen, needing, news, picks, rest, rowsOf, words } from "./home";
import { LookCtx, pageOf, pictureOf } from "./built";
import { CELL, TALLEST, fillAll, fitAll, phone, topOf } from "./layout";
import { type Board, type Overview, type Part, type Todo, Ctx, DRAWING, HOME, picture, projectAt, shortName, urlOf, when } from "./lib";
import { type Found, Fresh, Named, Need, Newer, State, leftWith, marks } from "./list";
import { MoreOf, OnTheirWay, MacsCtx, notHere } from "./macs";
import { Icon, Img, Pic } from "./parts";
import { may, way } from "./wire";

/** Where each view was scrolled to, so going into a board and back doesn't lose your place. */
const places = new Map<string, number>();
export function usePlace(key: string) {
  useLayoutEffect(() => { window.scrollTo(0, places.get(key) ?? 0); const f = () => { places.set(key, window.scrollY); }; addEventListener("scroll", f, { passive: true }); return () => removeEventListener("scroll", f); }, [key]);
}
type Props = { list: Todo[]; parts: Part[] };

/** `whole`: its group isn't written above it, so the name says it too. */
function Shot({ b, part, whole, list, w, h, cell, why, once }: { b: Board; part: Part; whole?: boolean; list: Todo[]; w?: number; h?: number; /** Its place is this wide, however narrow the picture. */ cell?: number; /** What to look at on it. */ why?: string | null; /** Its state is said above, once for all. */ once?: boolean }) {
  const { v, route, go } = useContext(Ctx), { face, picked, verb, flip, was, before } = useContext(LookCtx), to = { ...route, board: b.slug, part: null }, page = pageOf(v, b), image = v.version === v.open ? pictureOf(page) : null, built = !!image && face === "built" && !picked, on = !!picked?.has(b.slug);
  const drawn = picture(b, w && w > 1280 ? 2560 : w && w > 700 ? 1280 : 640), size: Record<string, string | number> = w ? { width: w, height: h! } : { aspectRatio: `${b.w} / ${b.h}`, width: `min(100%, ${Math.round(TALLEST * b.w / b.h)}px)` };
  /** How it was before an answer about all boards, in the same place. */
  const old = picked || v.version !== v.open ? undefined : was.get(b.id), full = { width: "100%", height: "100%" }, wide = w && w > 1280 ? 2560 : w && w > 700 ? 1280 : 640;
  const does = picked ? { role: "checkbox" as const, "aria-checked": on, "aria-label": `${verb} ${b.name.split(" · ").join(", ")}`, tabIndex: 0, onKeyDown: (e: KeyboardEvent) => { if (e.key === " ") { e.preventDefault(); e.stopPropagation(); flip(b.slug); } } } : { href: way.href(urlOf(to)) };
  return <a class={`pic${picked && !on ? " left" : ""}`} {...does} style={cell ? { width: cell } : w ? { width: Math.max(w, 120) } : undefined} onClick={e => { if (picked) { e.preventDefault(); return flip(b.slug); } if (e.metaKey || e.ctrlKey) return; e.preventDefault(); go(to); }}>
    <span class="line" style={(cell ? w! < cell - 60 : !w && TALLEST * b.w / b.h < CELL) ? { justifyContent: "flex-start" } : undefined}><em>{whole ? <Named b={b} p={part} /> : shortName(b, part)}</em>{picked ? <span class={`tick${on ? " on" : ""}`}>{on && <Icon i="check" s={14} />}</span> : !once && <State b={b} list={list} brief />}</span>{image || old ? <span class="shot both" style={size}><Pic src={drawn} alt="" style={full} />{old && <Img class={`face${before && !built ? " on" : ""}`} src={picture({ ...b, hash: old }, wide)} alt="" style={full} />}{image && /* As wide as the board and from its top, like on the board itself, also when the page is longer or shorter. */ <Img class={`face${built ? " on" : ""}`} src={image} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: page!.h! / page!.w! > b.h / b.w ? "cover" : "contain", objectPosition: "top" }} />}</span>
      : <Pic class="shot" src={drawn} alt="" width={b.w} height={b.h} style={size} />}{why && <span class="why">{why}</span>}</a>;
}

/** Every board, under the names the list gives them. Boards that belong to no part are shown together. */
export function All({ list, parts, room, tall }: Props & { room: number; tall: number }) {
  const { v, route, go } = useContext(Ctx); usePlace(`${route.ref} ${route.version ?? ""}`);
  if (!v.boards.length && v.archived && v.version === v.open) return <main class="blank"><h1>{v.archived === 1 ? "The only board is archived" : `All ${v.archived} boards are archived`}</h1><p>You can bring {v.archived === 1 ? "it" : "them"} back. New boards show up here as soon as an agent draws them.</p><button type="button" class="btn main" onClick={() => go({ ...HOME, archive: true })}>See the archive</button></main>;
  if (!v.boards.length) return <main class="blank"><h1>Nothing drawn yet</h1><p>The first board shows up here as soon as an agent draws it.</p></main>;
  if (parts[0]!.kind) return <Picked {...{ list, parts, room, tall }} />;
  // A handful of boards is shown as large as fits, not as a row of stamps.
  if (v.boards.length <= 6) return <Few whole boards={parts.flatMap(p => p.boards.map(b => ({ b, p })))} {...{ list, room, tall }} />;
  if (parts.every(p => p.single) || v.boards.length <= 12) return <Many whole groups={[{ name: null, boards: parts.flatMap(p => p.boards.map(b => ({ b, p }))) }]} {...{ list, room, tall }} />;
  const out: Group[] = [];
  for (const p of parts) { const last = out[out.length - 1]; if (!p.single) out.push({ name: p.name, boards: p.boards.map(b => ({ b, p })) }); else if (last && last.name === null) last.boards.push({ b: p.boards[0]!, p }); else out.push({ name: null, boards: [{ b: p.boards[0]!, p }] }); }
  return <Many groups={out} {...{ list, room, tall }} />;
}
/** The boards to look at first, large and with what to look at under each, and the others small. */
function Picked({ list, parts, room, tall }: Props & { room: number; tall: number }) {
  const { v, route, go } = useContext(Ctx), [first, others] = parts, { large, small } = groupOf(first!.boards.length, others?.boards.length ?? 0, room, tall);
  const built = v.boards.length > 1 && list.length === v.boards.length && v.boards.every(b => pageOf(v, b)?.state === "built"), gap = 32;
  const grid = (p: Part, n: number) => { const cell = Math.floor((room - gap * (n - 1)) / n), high = cell / SHAPE; return <section class={p.kind}><h2 class="sec"><a href={way.href(urlOf({ ...route, part: p.name }))} onClick={e => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); go({ part: p.name }); }}>{p.name}</a> <small>{p.boards.length}</small>{built && p.kind === "first" && <Need>All built</Need>}</h2>
    <div class="cells" style={{ gridTemplateColumns: `repeat(${n}, ${cell}px)`, columnGap: gap }}>{p.boards.map(b => { const k = Math.min(cell / b.w, high / b.h); return <Shot key={b.id} b={b} part={p} list={list} w={Math.floor(b.w * k)} h={Math.floor(b.h * k)} cell={cell} once={built} why={p.kind === "first" ? b.why : null} />; })}</div></section>; };
  return <main class="pics picked">{grid(first!, large)}{others && grid(others, small)}</main>;
}
type Group = { name: string | null; boards: { b: Board; p: Part }[] };
/** All of them on one screen, as large as that allows, or else small ones to scroll through. */
function Many({ groups, whole, list, room, tall }: { groups: Group[]; whole?: boolean; list: Todo[]; room: number; tall: number }) {
  const all = fillAll(groups.map(g => ({ named: !!g.name, boards: g.boards.map(x => x.b) })), room, tall);
  const shot = ({ b, p }: Group["boards"][number], k?: number) => <Shot key={b.id} b={b} part={p} whole={whole} list={list} w={k && Math.floor(b.w * k)} h={k && Math.floor(b.h * k)} />;
  return <main class="pics many">{groups.map((g, i) => <section key={g.name ?? `-${i}`}>{g.name && <h2>{g.name} <small>{g.boards.length}</small></h2>}
    {all ? all.rows[i]!.map(r => <div key={r[0]} class="side">{r.map(j => shot(g.boards[j]!, all.scale))}</div>) : <div class="grid">{g.boards.map(x => shot(x))}</div>}</section>)}</main>;
}
function Few({ boards, whole, list, room, tall }: { whole?: boolean; boards: { b: Board; p: Part }[]; list: Todo[]; room: number; tall: number }) {
  const { scale, rows } = fitAll(boards.map(x => x.b), room, tall);
  return <main class="pics">{rows.map(r => <div key={r[0]} class="side">{r.map(i => { const { b, p } = boards[i]!; return <Shot key={b.id} b={b} part={p} whole={whole} list={list} w={Math.floor(b.w * scale)} h={Math.floor(b.h * scale)} />; })}</div>)}</main>;
}
/** One part of the design, side by side. */
export function Together({ part, list, room, tall }: { part: Part; list: Todo[]; room: number; tall: number }) {
  const { route } = useContext(Ctx); usePlace(`${route.ref} ${part.name}`);
  return part.boards.length <= 12 ? <Few boards={part.boards.map(b => ({ b, p: part }))} {...{ list, room, tall }} /> : <Many groups={[{ name: null, boards: part.boards.map(b => ({ b, p: part })) }]} {...{ list, room, tall }} />;
}

/** A picture of a design, always the same shape: one board across it, or phones side by side. What doesn't fit fades out at the bottom. */
export function Tile({ boards }: { boards: { hash: string; w: number; h: number }[] }) {
  return <span class={`cover shot${boards.some(phone) ? " phones" : ""}`}>{boards.map((b, i) => { const top = topOf(b), hand = phone(b); return <Pic key={i} src={picture(b, 640)} alt="" class={hand ? (top.more ? "cut" : "") : b.w / b.h >= 1.2 ? "whole" : "cut"} style={hand && top.more ? { aspectRatio: `${top.w} / ${top.h}` } : undefined} />; })}</span>;
}
const Link = ({ href, cls, title, style, go, children }: { href: string; cls: string; title?: string; style?: Record<string, string | number>; go: () => void; children: ComponentChildren }) => <a class={cls} href={way.href(href)} title={title} style={style} onClick={e => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); go(); }}>{children}</a>;

/** "Just now" and "is drawing" stop being true by themselves. */
function useNow(ds: OneDesign[]) {
  const [, tick] = useState(0), last = Math.max(0, ...ds.flatMap(d => d.latest[0]?.at ?? [])), left = last + DRAWING - Date.now();
  useEffect(() => { const t = setTimeout(() => tick(x => x + 1), left > 0 ? left + 50 : 30_000); return () => clearTimeout(t); });
}

type Open = (ref: string, board?: string | null) => void;
/** One feature: what it is about, how it stands, and the boards to look at. */
function Feature({ d, pics, high, project, open }: { d: OneDesign; pics: OneBoard[]; /** Of every picture on the page. */ high: number; /** Said above its name, where there are several. */ project: boolean; open: Open }) {
  const needs = needing(d), told = news(d), todo = new Map(d.todo.map(t => [t.slug, t])), /** Then the words beside them say it for all. */ alike = pics.every(b => b.news === "new"), same = d.todo.length > 1 && d.todo.every(t => t.kind === d.todo[0]!.kind) && pics.every(b => todo.has(b.slug)), /** The design's own name isn't said again on each. */ prefix = `${d.name} · `, again = pics.every(b => b.name.startsWith(prefix)), more = rest(d, pics.map(b => b.slug));
  return <section class="feature"><div class="about-it">{project && <span class="of-it">{d.project}</span>}<h2><Link cls="title-link" href={`/${d.ref}`} go={() => open(d.ref)}>{d.name}</Link></h2>{d.about && <p>{d.about}</p>}
      <div class="now">{needs && <Need>{needs}</Need>}{d.unsent > 0 && <Need>{leftWith(d.unsent)}</Need>}{!needs && marks(told, 0)}<span>{changed(d)}</span><MoreOf id={d.id} /></div></div>
    <div><div class="strip-of">{pics.map(b => { const t = todo.get(b.slug), said = t && words(t), is = b.news; return <Link key={b.slug} cls="pic" href={`/${d.ref}/${b.slug}`} title={said || undefined} style={{ width: acrossOf(b, high), "--high": `${high}px` }} go={() => open(d.ref, b.slug)}><span class="line"><em>{shortName(again ? { name: b.name.slice(prefix.length) } : b)}</em>{t && same ? null : t ? <Need>{WHY[t.kind]}</Need> : is && !alike ? is === "new" ? <Newer>New</Newer> : <Fresh>Updated</Fresh> : null}</span><Tile boards={[b]} /></Link>; })}</div>
      {more && <Link cls="more-of" href={`/${d.ref}`} go={() => open(d.ref)}>{more}</Link>}</div></section>;
}
/** The features that are open, one under the other, or two beside each other in a very wide window. */
function Features({ ds, held, room, tall, project, open, children }: { ds: OneDesign[]; held: Held; room: number; tall: number; project: boolean; open: Open; children?: ComponentChildren }) {
  const rows = rowsOf(ds.map(d => held.shown.get(d.id)?.length ?? 0), room, tall, Math.max(0, ...ds.map(d => d.look.length)));
  const all = ds.map(d => (held.shown.get(d.id) ?? []).flatMap(s => d.names.find(b => b.slug === s) ?? [])), high = highOf(all, rows, room, tall);
  return <div class={`features${rows.two ? " two" : ""}${rows.above ? " above" : ""}${project ? "" : " alone"}`}>{ds.map((d, i) => <Feature key={d.id} {...{ d, high, project, open }} pics={flow(all[i]!, rows, room, high)} />)}{children}</div>;
}
/** Keeps everything where it was when the person came, for as long as they look. */
function useHeld(ds: OneDesign[], fresh: boolean): Held {
  useNow(ds); const held = useRef<Held | null>(null), [, back] = useState(0); held.current = hold(ds, held.current, fresh);
  useEffect(() => { const f = () => { if (document.visibilityState === "visible") { held.current = null; back(x => x + 1); } }; document.addEventListener("visibilitychange", f); return () => document.removeEventListener("visibilitychange", f); }, []);
  return held.current;
}
const placed = (ds: OneDesign[], held: Held) => { const at = new Map(held.order.map((id, i) => [id, i])); return ds.filter(isOpen).sort((a, b) => at.get(a.id)! - at.get(b.id)!); };

/** The first page: one row for each feature, what needs you first and then what changed last. What is done is one line, and leads to its project. */
export function Home({ all, fresh, found, q, room, tall, open, project, archive }: { all: Overview; /** Asked for since the person came back here. */ fresh: boolean; found: Found[]; q: string; room: number; tall: number; open: Open; project: (slug: string) => void; archive: () => void }) {
  usePlace("designs"); const macs = useContext(MacsCtx), ds = useMemo(() => designsOf(all), [all]), held = useHeld(ds, fresh);
  if (q) return <main class="pics covers"><div class="grid">{found.map(f => <Link key={f.key} cls="pic" href={`/${f.ref}${f.board ? `/${f.board}` : ""}`} go={() => open(f.ref, f.board)}><span class="line"><em>{f.name}</em>{marks(f.news, f.waiting, f.unsent)}</span><Tile boards={f.cover ? [f.cover] : []} /><span class="line about"><small>{f.project}</small></span></Link>)}</div></main>;
  const now = placed(ds, held), done = all.map(p => ({ ...p, n: p.designs.filter(isDone).length })).filter(p => p.n);
  return <main class="home">{now.length > 0 ? <Features {...{ held, room, open }} ds={now} tall={tall - 90} project /> : <h1 class="all-done">{notHere(macs?.m).length ? "Your designs are on their way" : ds.every(isDone) ? "Everything is done" : "Nothing drawn yet"}</h1>}<OnTheirWay /><div class="ends">
    {done.map(p => <Link key={p.slug} cls="done-line" href={projectAt(p.slug)} go={() => project(p.slug)}><Icon i="check" />{p.n} done in {p.name}<Icon i="right" s={15} /></Link>)}{may("archive") && <Link cls="to-archive" href="/?archive" go={archive}>Archive</Link>}</div></main>;
}
/** One project: what is open in it, and what is done. */
export function OneProject({ p, fresh, room, tall, open }: { p: Overview[number]; fresh: boolean; room: number; tall: number; open: Open }) {
  usePlace(`project ${p.slug}`); const ds = useMemo(() => designsOf([p]), [p]), held = useHeld(ds, fresh), now = placed(ds, held), done = ds.filter(isDone).sort((a, b) => b.done! - a.done!), n = Math.max(2, Math.min(8, Math.floor((room + 32) / 280)));
  return <main class="home">{now.length > 0 && <Features {...{ held, room, open }} ds={now} tall={done.length ? tall * .62 : tall} project={false} />}<OnTheirWay project={p.name} />
    {done.length > 0 && <section class={now.length ? "done-ones after" : "done-ones"}><h2 class="sec">Done <small>{done.length}</small></h2><div class="tiles" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>{done.map(d => <Link key={d.id} cls="pic tile2" href={`/${d.ref}`} go={() => open(d.ref)}><span class="line"><em>{d.name}</em></span><Tile boards={picks(d).slice(0, 1)} /><span class="told">{d.about && <span>{d.about}</span>}<small>{day(d.done!)}</small></span></Link>)}</div></section>}
    {!now.length && !done.length && <><h1 class="all-done">Nothing here yet</h1><p class="soft">The first design shows up here as soon as an agent draws one.</p></>}</main>;
}
const day = (at: number) => { const d = when(at); return /\d:\d/.test(d) ? "Today" : d; };
