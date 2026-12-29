/** What agents changed on a board by themselves since you last looked. There is nothing to decide, so it has no main button. */
import { useContext, useEffect, useState } from "preact/hooks";
import { type Change, type Since, changesOf, factsOf } from "./changes";
import { type Board, type Box, Ctx, ago, boxOf, count, find, nameOf } from "./lib";
import { Key, Live } from "./parts";

/** Where to point, on the board as it is and as it was. */
export type Spots = { now: Box[]; was: Box[] };
const MOST = 6;

export function Changed({ b, since, before, setBefore, point, back }: { b: Board; since: Since; before: boolean; setBefore: (b: boolean) => void; point: (s: Spots | null) => void; /** Shows the board as it was drawn, when it was used meanwhile. */ back: () => void }) {
  const { v } = useContext(Ctx), [docs, setDocs] = useState<{ was?: Document | null; now?: Document | null }>({}), [found, setFound] = useState<Change[] | null | undefined>(undefined), [all, showAll] = useState(false), [on, setOn] = useState<number | null>(null);
  useEffect(() => { const { was, now } = docs; if (!was || !now) return; let here = true; void Promise.all([was.fonts.ready, now.fonts.ready]).then(() => here && setFound(changesOf(factsOf(was), factsOf(now)))); return () => { here = false; }; }, [docs]);
  useEffect(() => () => point(null), []);
  const boxes = (d: Document | null | undefined, ids: string[]) => ids.map(id => find(d ?? null, id)).filter(e => !!e).map(boxOf).filter(r => r.w > 0 && r.h > 0);
  const at = (i: number | null) => { const c = i === null ? null : found?.[i]; setOn(i); point(c ? { now: boxes(docs.now, c.now), was: boxes(docs.was, c.was) } : null); };
  const show = (c: Change, i: number) => { back(); if (c.gone) setBefore(true); at(i); setTimeout(() => document.querySelector(".mark.none.hot")?.scrollIntoView({ block: "nearest" }), 60); };
  const who = [...new Set(since.by.map(id => nameOf(v, id)))], shown = found && (all || found.length <= MOST + 1 ? found : found.slice(0, MOST));
  return <article aria-label="Changed since you last looked">
    <p><strong class="who">{who.length > 1 ? `${who.slice(0, -1).join(", ")} and ${who[who.length - 1]}` : who[0] ?? "An agent"}</strong>{found === null ? "drew this anew" : found?.length ? `changed ${count(found.length, "thing")} here` : "changed this"} since you last looked, {ago(b.at)}.</p>
    {!!shown?.length && <ul class="diffs">{shown.map((c, i) => <li key={i}><button type="button" class={on === i ? "on" : ""} onPointerEnter={() => at(i)} onPointerLeave={() => at(null)} onFocus={() => at(i)} onBlur={e => { if (!e.currentTarget.matches(":hover")) at(null); }} onClick={() => show(c, i)}>{c.what}<small>{c.then}</small></button></li>)}
      {found!.length > shown.length && <li><button type="button" class="rest" onClick={() => showAll(true)}>{found!.length - shown.length} more</button></li>}</ul>}
    <div class="seg" role="group" aria-label="Show the board"><button type="button" aria-pressed={before} onClick={() => setBefore(true)}>Before <Key>B</Key></button><button type="button" aria-pressed={!before} onClick={() => setBefore(false)}>Now</button></div>
    <div class="behind" aria-hidden="true"><Live hash={since.hash} w={b.w} h={b.h} scale={1} onDoc={was => setDocs(d => ({ ...d, was }))} /><Live hash={b.hash} w={b.w} h={b.h} scale={1} onDoc={now => setDocs(d => ({ ...d, now }))} /></div>
  </article>;
}
