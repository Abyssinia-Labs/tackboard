/** The line under the board: what you can do here until you have done it once, the board's size, and the keys. */
import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Face } from "./built";
import { Look } from "./hand";
import { TOUCH, Tap } from "./lib";
import { KEYS, POINT } from "./keys";
import { Icon, Key, Panel } from "./parts";
import type { Using } from "./use";

const percent = (k: number) => `${Math.round(k * 100)}%`;
export function Strip({ fit, actual, setActual, hint, use, over, left, width, look }: { /** For a board that is being built or was: which face shows, its picture, and where the real page is. */ look: { face: Face; set: (f: Face | "both") => void; can: boolean; keyed: boolean; both?: boolean; url: string | null; /** Its address only leads there on that Mac. */ runs: string | null; says: ComponentChildren } | null; /** The scale at which the board fits. */ fit: number; actual: boolean; setActual: (a: boolean) => void; hint: boolean; /** Null where a board can't be used: an old version. */ use: Using | null; over: () => void; left: number; width: number }) {
  return <div class="strip" style={{ left, width }}>
    {look && <Look {...look} />}
    {use && <><div class="seg do" role="group" aria-label={`What a ${Tap.toLowerCase()} does`}><button type="button" aria-pressed={use.using} title={`${Tap}s go to the design (U)`} onClick={use.use}>Use {!use.using && <Key>{use.resume ? "Esc" : "U"}</Key>}</button><button type="button" aria-pressed={!use.using} title={`${Tap}s start a comment (C)`} onClick={() => use.comment(null)}>Comment {use.using && <Key>C</Key>}</button></div>
      {use.dirty && <button type="button" class="again" aria-label="Start over" title="Start over" onClick={over}><Icon i="again" s={15} /> <em class="long">Start over</em></button>}</>}
    <p role="status" class={use?.warns ? "warns" : undefined}><span>{use?.says ?? look?.says ?? (hint && (/* Dragging scrolls there. */ TOUCH ? <>Tap <span>on the board </span>to comment</> : <>Click or drag <span>on the board </span>to comment</>))}</span></p>
    {look?.face === "built" && look.runs && <span class="runs">Runs on {look.runs}</span>}
    {look?.face === "built" && look.url && !look.runs && <a class="again" href={look.url} target="_blank" rel="noreferrer" aria-label="Open the page" title="Open the page"><span>Open the page</span> <Icon i="out" s={15} /></a>}
    <div class="seg" role="group" aria-label="Size of the board"><button type="button" aria-pressed={!actual} title="Fit the window (0)" onClick={() => setActual(false)}>Fit <span>{percent(fit)}</span></button><button type="button" aria-pressed={actual} title="Actual size (0)" onClick={() => setActual(true)}>100%</button></div>
    <button type="button" class="ask" data-opens aria-label="Show the keys" title="Show the keys (?)" onClick={() => dispatchEvent(new Event("keys"))}>?</button>
  </div>;
}

/** The keys, on any page. `?` opens and closes the list, and so does its button. */
export function Keys() {
  const [open, set] = useState(false);
  useEffect(() => {
    const flip = () => set(o => !o), key = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key === "k") return set(false); if (e.key !== "?" || e.metaKey || e.ctrlKey || e.repeat || (e.target as HTMLElement).matches?.("textarea, input, [contenteditable]") || document.querySelector(".panel:not(.keys)")) return; e.preventDefault(); flip(); };
    addEventListener("keydown", key); addEventListener("keys", flip); return () => { removeEventListener("keydown", key); removeEventListener("keys", flip); };
  }, []);
  // A click outside only closes the list; it doesn't start a comment on the board as well.
  return open ? <div class="away"><Panel label="Keys" cls="keys" close={() => set(false)}><h2>Keys</h2><dl>{[...POINT, ...KEYS].map(k => <div key={k.does}><dt>{k.keys.map(x => <Key key={x}>{x}</Key>)}</dt><dd>{k.does}</dd></div>)}</dl></Panel></div> : null;
}
