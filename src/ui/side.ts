/** Whether the sidebar is open, and how the page moves when that changes. */
import { createContext } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { keep, recall } from "./keep";
import { glide, keepIn } from "./layout";

const KEPT = "sidebar", MS = 200, EASE = "cubic-bezier(.2, 0, 0, 1)";

export type Side = { shut: boolean; narrow: boolean; /** Yours: it is remembered. */ set: (shut: boolean) => void; /** Only for now. */ show: () => void };
export const SideCtx = createContext<Side>({ shut: false, narrow: false, set: () => {}, show: () => {} });

/**
 * Closed or open. Your choice is kept, except in a small window, where the list slides over and closes when you go somewhere.
 * `wanted`: what the page shows now lives in the list, such as finding something, so it opens for that without changing your choice.
 */
export function useSide(narrow: boolean, at: string, wanted: boolean): Side {
  const [kept, setKept] = useState(() => recall(KEPT) === "closed"), [now, set] = useState<boolean | null>(null);
  // Beside the page it stays as you put it, wherever you go meanwhile.
  useLayoutEffect(() => set(null), [narrow && at, narrow, wanted]);
  return { narrow, shut: now ?? (wanted ? false : narrow || kept), set: s => { set(s); if (!narrow) { setKept(s); keep(KEPT, s ? "closed" : "open"); } }, show: () => set(false) };
}

const WORDS = "h2, p, .archive, .blank, .to-archive", MOVES = ".view .stage, .view .pic, .view h2, .view .strip p, .view .turn, .view .rest, .view .to-archive, .view .archive, .view .blank", still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** A tile says how large it is by its picture: its own box can be wider. Words have no size here, so a heading is only moved. */
const measure = () => [...document.querySelectorAll<HTMLElement>(MOVES)].map(e => { const r = e.getBoundingClientRect(), p = e.querySelector(".shot")?.getBoundingClientRect() ?? r; return [e, { x: r.x, y: r.y, w: e.matches(WORDS) ? 0 : p.width, h: r.height }] as const; });

/**
 * When the room for boards changes, everything takes its new place at once and then glides there from where it was. The page is
 * laid out once instead of at every frame, and an open board is only moved and scaled, so it is never drawn again or blank.
 */
export function useGlide(left: number, on: boolean) {
  const was = useRef(left), from = useRef<ReturnType<typeof measure> | null>(null);
  // The page still shows the old layout here: this runs before anything is changed on it.
  if (was.current !== left) { was.current = left; from.current = on && !still() ? measure() : null; }
  useLayoutEffect(() => {
    const old = new Map(from.current ?? []); from.current = null; if (!old.size) return;
    for (const e of old.keys()) for (const a of e.getAnimations()) if (a.id === "glide") a.cancel();
    for (const [e, to] of measure()) {
      const f = old.get(e), t = f && glide(f, to, innerHeight); if (!t) continue;
      e.animate([{ transform: t, transformOrigin: "0 0" }, { transform: "none", transformOrigin: "0 0" }], { duration: MS, easing: EASE, id: "glide" });
    }
  }, [left]);
}

/**
 * What has the focus, before the sidebar opens or closes, and how to give it back after. A control in the comments goes on in the
 * comments, which are now in the other place. Any other in the half that went away goes on in the button that opens and closes it.
 */
export function holdFocus(root: HTMLElement | null): (() => void) | null {
  const e = document.activeElement as HTMLElement | null; if (!root || !e || !root.contains(e)) return null;
  const inside = (said: Element) => [...said.querySelectorAll<HTMLElement>("button, a, textarea, input")], here = (l: Iterable<HTMLElement>) => [...l].find(x => !x.closest("[inert]"));
  const said = e.closest(".said"), i = said ? inside(said).indexOf(e) : -1, field = e.matches("textarea, input"), at = field ? (e as HTMLInputElement).selectionStart : null;
  return () => {
    if (e.isConnected && !e.closest("[inert]")) return;
    const talk = i < 0 ? undefined : here(root.querySelectorAll<HTMLElement>(".said")), twin = talk && inside(talk)[i];
    if (twin && twin.tagName === e.tagName) { twin.focus({ preventScroll: true }); if (field) (twin as HTMLInputElement).setSelectionRange(at, at); }
    // From a field only the pointer opens or closes it, and a click leaves nothing focused.
    else if (field) e.blur(); else here(root.querySelectorAll<HTMLElement>(".toggle"))?.focus();
  };
}

const spanIn = (view: HTMLElement, e: Element) => { const r = e.getBoundingClientRect(); return { y: r.top - view.getBoundingClientRect().top + view.scrollTop, h: r.height }; };
/** You point at the sidebar, write in it, or have the focus in what is said there. It doesn't move by itself then. */
const at = (side: Element) => { const e = document.activeElement; return side.matches(":hover") || (!!e && side.contains(e) && (e.matches("textarea, input") || !!e.closest(".said"))); };
/** Keeps the open line of the list in view: when it opens, and when its card grows or the list gets less room. `card`: there is something to say about it. */
export function useInView(line: { current: HTMLElement | null }, on: boolean, card: boolean) {
  const was = useRef(false);
  useLayoutEffect(() => {
    const opens = on && !was.current; was.current = on; if (!on) return;
    const view = line.current!.closest<HTMLElement>(".rows"), me = line.current!.closest<HTMLElement>(".card") ?? line.current!; if (!view) return;
    const show = () => { const main = me.querySelector("[data-enter], .btn.main"); view.scrollTop = keepIn({ y: view.scrollTop, h: view.clientHeight }, spanIn(view, me), main && spanIn(view, main)); };
    if (opens || !at(view.closest(".list")!)) show();
    let tall = me.offsetHeight, room = view.clientHeight;
    const o = new ResizeObserver(() => { const less = me.offsetHeight > tall || view.clientHeight < room; tall = me.offsetHeight; room = view.clientHeight; if (less && !at(view.closest(".list")!)) show(); });
    o.observe(me); o.observe(view); return () => o.disconnect();
  }, [on, card]);
}

/** Brings a button into view, and says whether it had to: nothing is pressed for you that you can't see. */
export function bring(e: HTMLElement): boolean {
  const r = e.getBoundingClientRect(), under = e.closest(".under"), edge = (sel: string) => (under && document.querySelector(sel)?.getBoundingClientRect()) || null;
  let top = edge(".bar")?.bottom ?? 0, end = edge(".strip")?.top ?? innerHeight;
  for (let p = e.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY)) { const q = p.getBoundingClientRect(); top = Math.max(top, q.top); end = Math.min(end, q.bottom); }
  if (r.top >= top - 1 && r.bottom <= end + 1) return false;
  e.scrollIntoView({ block: "nearest" }); return Math.abs(e.getBoundingClientRect().top - r.top) > 1; // In a window too small for it, it is pressed all the same.
}
