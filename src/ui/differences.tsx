/** What isn't as it was drawn on a built page: the agent's own list, and what comparing the two pictures adds to it. */
import { useContext, useEffect, useMemo, useState } from "preact/hooks";
import { type Page, differLine, pictureOf } from "./built";
import { type Line, type Unsaid, besides, compare, said } from "./compare";
import { type Board, type Box, Ctx, nameOf } from "./lib";
import { Live } from "./parts";

/** Where to point: on the design, and on the built page. */
export type Sites = { design: Box[]; built: Box[] };
const MOST = 6;

export function Differences({ b, page, point }: { b: Board; page: Page; point: (s: Sites | null) => void }) {
  const { v } = useContext(Ctx), who = nameOf(v, page.to_session), image = pictureOf(page)!, [doc, setDoc] = useState<Document | null>(null), [laid, lay] = useState(0), [found, setFound] = useState<Unsaid | undefined>(undefined), [on, setOn] = useState<number | null>(null), [all, showAll] = useState(false);
  // A design that has changed since isn't what the page was built from.
  useEffect(() => { setFound(undefined); if (!doc) return; let here = true; void doc.fonts.ready.then(() => here && lay(n => n + 1)); if (page.now) compare(doc, b, image).then(f => here && setFound(f), () => {}); return () => { here = false; }; }, [doc, image, page.now]);
  useEffect(() => () => point(null), []);
  const own = useMemo(() => said(doc, page.differs ?? []), [doc, laid, page.differs]), more = useMemo(() => (found ? besides(own, found) : []), [own, found]);
  const lines: (Line & { own: boolean })[] = [...own.map(l => ({ ...l, own: true })), ...more.map(l => ({ ...l, own: false }))], shown = all || more.length <= MOST + 1 ? lines : lines.slice(0, own.length + MOST);
  const at = (i: number | null) => { const l = i === null ? null : lines[i]; setOn(i); point(l ? { design: l.design ? [l.design] : [], built: l.built ? [l.built] : [] } : null); };
  const show = (i: number) => { at(i); setTimeout(() => document.querySelector(".stage > .mark.none.hot")?.scrollIntoView({ block: "nearest" }), 60); };
  const words = (l: Line & { own: boolean }) => <>{l.what}{l.own ? l.why && <small>{l.why}</small> : <small>{who} didn’t mention this</small>}</>;
  return <>
    <p><strong class="who">{who}</strong>built this page{page.sample ? "" : " in your app"}. {differLine(own.length, found === undefined ? undefined : found === null ? null : more.length)}</p>
    {shown.length > 0 && <ul class="diffs">{shown.map((l, i) => <li key={i}>{l.design || l.built ? <button type="button" class={on === i ? "on" : ""} onPointerEnter={() => at(i)} onPointerLeave={() => at(null)} onFocus={() => at(i)} onBlur={e => { if (!e.currentTarget.matches(":hover")) at(null); }} onClick={() => show(i)}>{words(l)}</button> : <div>{words(l)}</div>}</li>)}
      {lines.length > shown.length && <li><button type="button" class="rest" onClick={() => showAll(true)}>{lines.length - shown.length} more</button></li>}</ul>}
    {found === null && <p class="soft">The page is laid out too differently from the design to compare them place by place.</p>}
    <div class="behind" aria-hidden="true"><Live hash={b.hash} w={b.w} h={b.h} scale={1} onDoc={setDoc} /></div>
  </>;
}
