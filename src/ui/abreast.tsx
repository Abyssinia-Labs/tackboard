/** Boards that belong together, side by side as large as they were drawn. You can comment on every one of them, so a whole group is looked through at once. */
import { useContext, useEffect } from "preact/hooks";
import { Board, type Draft } from "./board";
import { BETWEEN, CAPTION, boardAir, leftOf } from "./layout";
import { type Board as B, type Comment, type Part, type Todo, Ctx, TOUCH, shortName, urlOf } from "./lib";
import { way } from "./wire";
import { State } from "./list";
import { sameSteps } from "../steps";
import { useUse } from "./use";

type Props = {
  part: Part; list: Todo[]; room: number; tall: number; vw: number; draft: Draft | null; setDraft: (d: Draft) => void; begin: (d: Draft) => void; shut: () => void; add: () => void;
  edit: Comment | null; save: (c: Comment) => void; hot: number | null; setHot: (n: number | null) => void; say: (t: string) => void;
};
export function Abreast(p: Props) {
  const { part, room, tall, vw } = p, wide = part.boards.reduce((a, b) => a + b.w, BETWEEN * (part.boards.length - 1)), high = Math.max(...part.boards.map(b => b.h)), at = p.draft?.board ?? p.edit?.board_id ?? part.boards[0]!.id;
  useEffect(() => window.scrollTo(0, 0), [part.name]);
  return <><div class="abreast" style={{ gap: BETWEEN, marginLeft: Math.floor((room - wide) / 2), marginTop: CAPTION + Math.floor((tall - CAPTION - high) / 2) }}>{part.boards.map(b => <One key={b.id} {...p} b={b} keys={b.id === at} />)}</div>
    <div class="strip" style={{ left: leftOf(room, vw, boardAir(innerWidth)), width: room }}><p role="status">{TOUCH ? "Tap on any of them" : "Click or drag on any of them"} to comment</p><button type="button" class="ask" data-opens aria-label="Show the keys" title="Show the keys (?)" onClick={() => dispatchEvent(new Event("keys"))}>?</button></div></>;
}

function One({ b, part, list, room, draft, edit, keys, say, ...rest }: Props & { b: B; keys: boolean }) {
  const { v, route, go } = useContext(Ctx), use = useUse({ b, hash: b.hash, first: [], mine: false, old: false, say, go: () => false }), cs = v.comments.filter(c => c.board_id === b.id), mine = draft?.board === b.id ? draft : null, change = edit?.board_id === b.id ? edit : null, steps = mine?.steps ?? change?.trail?.steps, to = { ...route, board: b.slug, part: null };
  // What is said about a place that its scripts lead to is shown there.
  useEffect(() => { if (steps && !sameSteps(steps, use.steps)) use.show(steps); }, [change?.id, !!mine]);
  return <div class="one"><Board b={b} k={1} place={{ x: 0, y: 0 }} placed={0} pick={null} hash={b.hash} was={null} before={false} draft={mine} edit={change} onGone={nothing} onAim={nothing} built={null} image={null} spots={null} twin={null} {...{ room, cs, use, keys }} {...rest} />
    <a class="cap" href={way.href(urlOf(to))} title="Open this board by itself" onClick={e => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); go(to); }}><b>{shortName(b, part)}</b><State b={b} list={list} told="all" /></a></div>;
}
const nothing = () => {};
