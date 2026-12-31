import { again } from "./came";
import type { ComponentChildren, JSX } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Board, Box } from "./lib";
import { hold } from "./hold";
import { shapeOf } from "./layout";
import type { Held } from "./use";
import { boxOf, find, picture } from "./lib";
import { way } from "./wire";

const PATHS: Record<string, JSX.Element> = {
  again: <><path d="M4 5v5h5" /><path d="M4.600 10A8 8 0 1 1 4 14" /></>, back: <path d="M14.500 5l-7 7 7 7" />, down: <path d="M6 9l6 6 6-6" />, next: <path d="M4.500 12h15M13 5.500l6.500 6.500-6.500 6.500" />, close: <path d="M6.500 6.500l11 11M17.500 6.500l-11 11" />, check: <path d="M5 12.500l4.500 4.500L19 7.500" />,
  monitor: <><rect x="3.500" y="4.500" width="17" height="11.500" rx="2.500" /><path d="M12 16v3.500M8.500 19.500h7" /></>, laptop: <><rect x="5" y="5" width="14" height="10" rx="2" /><path d="M2.500 19h19" /></>, phone: <><rect x="7" y="2.500" width="10" height="19" rx="2.500" /><path d="M11 18.500h2" /></>,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h8" /></>, find: <><circle cx="11" cy="11" r="6.500" /><path d="M16 16l4.500 4.500" /></>,
  side: <><rect x="3.500" y="4.500" width="17" height="15" rx="3" /><path d="M9.500 4.500v15" /></>, project: <path d="M3.500 17.500v-11a2 2 0 0 1 2-2h3.700l2.300 2.500h7a2 2 0 0 1 2 2v8.500a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />,
  design: <path d="M7 3.500v17M17 3.500v17M3.500 7h17M3.500 17h17" />, all: <><rect x="4" y="4" width="6.500" height="6.500" rx="1.500" /><rect x="13.500" y="4" width="6.500" height="6.500" rx="1.500" /><rect x="4" y="13.500" width="6.500" height="6.500" rx="1.500" /><rect x="13.500" y="13.500" width="6.500" height="6.500" rx="1.500" /></>,
  group: <><path d="M12 4l8.500 4.500L12 13 3.500 8.500z" /><path d="M4 14l8 4.500 8-4.500" /></>, versions: <><path d="M4 5v4.500h4.500" /><path d="M4.500 9.500a8 8 0 1 1-.5 4" /><path d="M12 8v4.500l3 2" /></>,
  talk: <path d="M6 4.500h12a2.500 2.500 0 0 1 2.500 2.500v7a2.500 2.500 0 0 1-2.500 2.500h-6L7 20.500v-4H6A2.500 2.500 0 0 1 3.500 14V7A2.500 2.500 0 0 1 6 4.500z" />,
  send: <path d="M12 19.500V5M6 11l6-6 6 6" />, right: <path d="M9 6l6 6-6 6" />,
  first: <><path d="M2.500 12s3.500-6.500 9.500-6.500 9.500 6.500 9.500 6.500-3.500 6.500-9.500 6.500-9.500-6.500-9.500-6.500z" /><circle cx="12" cy="12" r="2.800" /></>,
  app: <><path d="M20.500 11V7.500a3 3 0 0 0-3-3h-11a3 3 0 0 0-3 3v9a3 3 0 0 0 3 3H10" /><path d="M20 14.500v5.500h-5.500M20 20l-6.500-6.500" /></>,
  plus: <path d="M12 5v14M5 12h14" />, web: <><rect x="3.500" y="4.500" width="17" height="15" rx="3" /><path d="M3.500 9.500h17" /></>,
  out: <><path d="M8 6h10v10" /><path d="M18 6L6 18" /></>, agent: <><rect x="4.500" y="8.500" width="15" height="11" rx="3" /><path d="M12 8.500v-4M9.500 13v1.500M14.500 13v1.500" /></>, terminal: <path d="M5 6.500l5.500 5.500L5 17.500M12.500 18H19" />,
};
const Lines = ({ s, children }: { s: number; children: ComponentChildren }) => <svg class="icon" width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{children}</svg>;
export const Icon = ({ i, s = 16 }: { i: string; s?: number }) => <Lines s={s}>{PATHS[i]}</Lines>;
const MAKERS = {
  cursor: "M11.503.131 1.891 5.678a.84.84 0 0 0-.42.726v11.188c0 .3.162.575.42.724l9.609 5.55a1 1 0 0 0 .998 0l9.61-5.55a.84.84 0 0 0 .42-.724V6.404a.84.84 0 0 0-.42-.726L12.497.131a1.01 1.01 0 0 0-.996 0M2.657 6.338h18.55c.263 0 .43.287.297.515L12.23 22.918c-.062.107-.229.064-.229-.06V12.335a.59.59 0 0 0-.295-.51l-9.11-5.257c-.109-.063-.064-.23.061-.23",
  gemini: "M11.04 19.32Q12 21.51 12 24q0-2.49.93-4.68.96-2.19 2.58-3.81t3.81-2.55Q21.51 12 24 12q-2.49 0-4.68-.93a12.3 12.3 0 0 1-3.81-2.58 12.3 12.3 0 0 1-2.58-3.81Q12 2.49 12 0q0 2.49-.96 4.68-.93 2.19-2.55 3.81a12.3 12.3 0 0 1-3.81 2.58Q2.49 12 0 12q2.49 0 4.68.96 2.19.93 3.81 2.55t2.55 3.81",
  windsurf: "M23.55 5.067c-1.2038-.002-2.1806.973-2.1806 2.1765v4.8676c0 .972-.8035 1.7594-1.7597 1.7594-.568 0-1.1352-.286-1.4718-.7659l-4.9713-7.1003c-.4125-.5896-1.0837-.941-1.8103-.941-1.1334 0-2.1533.9635-2.1533 2.153v4.8957c0 .972-.7969 1.7594-1.7596 1.7594-.57 0-1.1363-.286-1.4728-.7658L.4076 5.1598C.2822 4.9798 0 5.0688 0 5.2882v4.2452c0 .2147.0656.4228.1884.599l5.4748 7.8183c.3234.462.8006.8052 1.3509.9298 1.3771.313 2.6446-.747 2.6446-2.0977v-4.893c0-.972.7875-1.7593 1.7596-1.7593h.003a1.798 1.798 0 0 1 1.4718.7658l4.9723 7.0994c.4135.5905 1.05.941 1.8093.941 1.1587 0 2.1515-.9645 2.1515-2.153v-4.8948c0-.972.7875-1.7594 1.7596-1.7594h.194a.22.22 0 0 0 .2204-.2202v-4.622a.22.22 0 0 0-.2203-.2203Z",
  "t3-code": "M5.178 18.412V7.824H1.003V5.364H12.373V7.824H8.198V18.412H5.178ZM17.592 18.636C16.684 18.636 15.783 18.518 14.889 18.282C13.994 18.033 13.236 17.685 12.615 17.238L13.789 14.927C14.286 15.287 14.864 15.573 15.522 15.784C16.181 15.995 16.846 16.101 17.517 16.101C18.275 16.101 18.872 15.952 19.307 15.654C19.742 15.355 19.959 14.945 19.959 14.423C19.959 13.926 19.766 13.535 19.381 13.249C18.996 12.963 18.375 12.82 17.517 12.82H16.138V10.826L19.773 6.706L20.108 7.787H13.267V5.364H22.401V7.321L18.785 11.441L17.256 10.565H18.132C19.735 10.565 20.947 10.925 21.767 11.646C22.587 12.367 22.997 13.292 22.997 14.423C22.997 15.157 22.805 15.846 22.419 16.492C22.034 17.126 21.444 17.642 20.649 18.04C19.853 18.437 18.834 18.636 17.592 18.636Z",
  claude: "M20.998 10.949H24v3.102h-3v3.028h-1.487V20H18v-2.921h-1.487V20H15v-2.921H9V20H7.488v-2.921H6V20H4.487v-2.921H3V14.05H0V10.95h3V5h17.998v5.949zM6 10.949h1.488V8.102H6v2.847zm10.51 0H18V8.102h-1.49v2.847z",
  codex: "M8.086.457a6.105 6.105 0 013.046-.415c1.333.153 2.521.72 3.564 1.7a.117.117 0 00.107.029c1.408-.346 2.762-.224 4.061.366l.063.03.154.076c1.357.703 2.33 1.77 2.918 3.198.278.679.418 1.388.421 2.126a5.655 5.655 0 01-.18 1.631.167.167 0 00.04.155 5.982 5.982 0 011.578 2.891c.385 1.901-.01 3.615-1.183 5.14l-.182.22a6.063 6.063 0 01-2.934 1.851.162.162 0 00-.108.102c-.255.736-.511 1.364-.987 1.992-1.199 1.582-2.962 2.462-4.948 2.451-1.583-.008-2.986-.587-4.21-1.736a.145.145 0 00-.14-.032c-.518.167-1.04.191-1.604.185a5.924 5.924 0 01-2.595-.622 6.058 6.058 0 01-2.146-1.781c-.203-.269-.404-.522-.551-.821a7.74 7.74 0 01-.495-1.283 6.11 6.11 0 01-.017-3.064.166.166 0 00.008-.074.115.115 0 00-.037-.064 5.958 5.958 0 01-1.38-2.202 5.196 5.196 0 01-.333-1.589 6.915 6.915 0 01.188-2.132c.45-1.484 1.309-2.648 2.577-3.493.282-.188.55-.334.802-.438.286-.12.573-.22.861-.304a.129.129 0 00.087-.087A6.016 6.016 0 015.635 2.31C6.315 1.464 7.132.846 8.086.457zm-.804 7.85a.848.848 0 00-1.473.842l1.694 2.965-1.688 2.848a.849.849 0 001.46.864l1.94-3.272a.849.849 0 00.007-.854l-1.94-3.393zm5.446 6.24a.849.849 0 000 1.695h4.848a.849.849 0 000-1.696h-4.848z",
};
/** An agent's own logo. It takes the colour of the text: orange and blue already mean something here. The strokes of T3 Code's 3 overlap, and even-odd would cut that out. */
export const Maker = ({ of, s = 26 }: { of: keyof typeof MAKERS; s?: number }) => <svg class="maker" width={s} height={s} viewBox="0 0 24 24" fill="currentColor" fill-rule={of === "t3-code" ? "nonzero" : "evenodd"} aria-hidden="true"><path d={MAKERS[of]} /></svg>;
/** Whose agents these are: their logos beside each other. One we have no logo of gets the plain icon. */
export const By = ({ of, s = 16 }: { of: string[]; s?: number }) => <span class="by">{(of.length ? of.slice(0, 3) : ["?"]).map(k => Object.hasOwn(MAKERS, k) ? <Maker key={k} of={k as keyof typeof MAKERS} s={s} /> : <Icon key={k} i={k === "terminal" ? k : "agent"} s={s} />)}</span>;
/** A board's icon is its own shape, so a phone looks like a phone. */
export const Shape = ({ w, h, s = 16 }: { w: number; h: number; s?: number }) => { const { x, y, open } = shapeOf({ w, h }), l = 12 - x / 2, t = 12 - y / 2; return <Lines s={s}>{open ? <path d={`M${l} ${t + y}V${t + 2}a2 2 0 0 1 2-2h${x - 4}a2 2 0 0 1 2 2V${t + y}`} /> : <rect x={l} y={t} width={x} height={y} rx="2" />}</Lines>; };
export const Key = ({ children }: { children: ComponentChildren }) => <kbd>{children}</kbd>;
export const Dot = () => <span class="dot" aria-hidden="true" />;
export const Pin = ({ n, on = true, at }: { n: number; on?: boolean; at?: { x: number; y: number } }) => <span class={`pin${on ? "" : " quiet"}`} style={at && { position: "absolute", left: at.x, top: at.y }}>{n}</span>;

/** Opens over the page, closes with Esc or a click outside, and gives the focus back. */
export function Panel({ label, cls, close, stay, fit, children }: { label: string; cls: string; close: () => void; /** A click elsewhere leaves it open. */ stay?: boolean; /** Opens upwards when there is more room above. */ fit?: boolean; children: ComponentChildren }) {
  const me = useRef<HTMLElement>(null), shut = useRef(close); shut.current = close;
  useLayoutEffect(() => {
    const was = document.activeElement as HTMLElement | null;
    if (fit) { const r = me.current!.getBoundingClientRect(); if (r.bottom > innerHeight - 90 && r.top - 40 > innerHeight - 90 - r.top) me.current!.classList.add("up"); }
    if (me.current!.closest(".beside")) me.current!.scrollIntoView({ block: "nearest" });
    if (!me.current!.contains(document.activeElement)) { const f = me.current!.querySelector<HTMLElement>("[data-first]"); const list = f?.closest<HTMLElement>(".these"); if (list) list.scrollTop = f!.offsetTop - list.offsetTop - 60; (f ?? me.current!).focus({ preventScroll: true }); }
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); shut.current(); } };
    const out = (e: PointerEvent) => { if (!stay && !me.current?.contains(e.target as Node) && !(e.target as Element).closest?.("[data-opens]")) shut.current(); };
    document.addEventListener("keydown", key, true); document.addEventListener("pointerdown", out, true);
    return () => { document.removeEventListener("keydown", key, true); document.removeEventListener("pointerdown", out, true);
      // Not when the focus has already gone somewhere else, such as to the find field.
      const on = document.activeElement; if (was?.isConnected && (!on || on === document.body || on.closest(".panel"))) was.focus?.({ preventScroll: true });
    };
  }, []);
  return <section ref={me} tabIndex={-1} class={`panel ${cls}`} aria-label={label}>{children}</section>;
}

/**
 * A picture that keeps showing the old one until the new one is here. Only near the screen, one at a time and never
 * more than one a second, so a board that an agent keeps changing shows its latest state instead of queueing every step.
 */
export function Pic({ src, ...rest }: { src: string; alt: string; class?: string; width?: number; height?: number; style?: Record<string, string | number> }) {
  const [shown, show] = useState<string | null>(null), me = useRef<HTMLImageElement>(null), want = useRef(src), next = useRef(() => {}); want.current = src;
  useEffect(() => {
    let near = false, busy = false, have = "", gone = false, timer = 0, misses = 0;
    const again = (ms: number) => { timer = window.setTimeout(() => { busy = false; go(); }, ms); };
    const go = () => {
      const url = want.current; if (!near || busy || gone || url === have) return; busy = true;
      const i = new Image(), not = () => { if (!gone) again(Math.min(30_000, 1000 * 2 ** misses++)); };
      i.onload = () => { if (gone) return; have = url; misses = 0; show(i.src); again(1000); };
      i.onerror = not; const at = way.picture(url); if (typeof at === "string") i.src = at; else at.then(at => { i.src = at; }, not);
    };
    next.current = go;
    const o = new IntersectionObserver(es => { near = es[es.length - 1]!.isIntersecting; go(); }, { rootMargin: "400px" }); o.observe(me.current!);
    return () => { gone = true; clearTimeout(timer); o.disconnect(); };
  }, []);
  useEffect(() => next.current(), [src]);
  return <img ref={me} src={shown ?? BLANK} {...rest} />;
}
/** One that shows as soon as it is there. */
export function Img({ src, ...rest }: { src: string; alt: string; class?: string; loading?: "lazy"; style?: Record<string, string | number> }) {
  const first = way.picture(src), [at, set] = useState<{ of: string; at: string } | null>(null);
  useEffect(() => { let on = true; if (typeof first !== "string") first.then(at => on && set({ of: src, at }), () => {}); return () => { on = false; }; }, [src]);
  return <img src={typeof first === "string" ? first : at?.of === src ? at.at : BLANK} {...rest} />;
}
const BLANK = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
/** A small picture of a board, in its own shape. */
export const Thumb = ({ b, h, alt = "" }: { b: { hash: string; w: number; h: number }; h: number; alt?: string }) =>
  <Pic src={picture(b, 640)} alt={alt} width={b.w} height={b.h} style={{ width: Math.round((h * b.w) / b.h), aspectRatio: `${b.w} / ${b.h}` }} />;

/**
 * A board you can point at. It is a frame without scripts, so its elements can be found and nothing in it runs.
 * When it changes, the new one loads behind the old one, so it never flashes.
 */
export function Live({ hash, held, w, h, scale, onDoc }: { hash: string; /** Where its scripts had taken it, instead of how it was drawn. */ held?: Held | null; w: number; h: number; scale: number; onDoc: (d: Document | null, held: number) => void }) {
  const want = held ? `${held.hash} ${held.n}` : `${hash}${again(hash)}`, [shown, show] = useState<string | null>(null), frames = useRef(new Map<string, HTMLIFrameElement>()), now = useRef(want); now.current = want;
  const list = shown && shown !== want ? [shown, want] : [want];
  useEffect(() => () => onDoc(null, 0), []);
  return <>{list.map(x => <iframe key={x} ref={f => { if (f) frames.current.set(x, f); else frames.current.delete(x); }} src={way.board.at(x.split(/[ ?]/)[0]!) + again(x.split(/[ ?]/)[0]!)} sandbox="allow-same-origin" tabIndex={-1} title="" aria-hidden="true" scrolling="no"
    onLoad={async () => { const doc = frames.current.get(x)?.contentDocument ?? null; if (doc) await way.board.fill?.(doc, x.split(/[ ?]/)[0]!); if (held && x === want && doc) await hold(doc, held.snap); if (x === now.current) { show(x); onDoc(doc, held?.n ?? 0); } }} style={{ width: w, height: h, transform: `scale(${scale})`, visibility: x === shown ? "visible" : "hidden" }} />)}</>;
}

/** Only the part of a board that matters, as large as it fits, with a ring around each element in `els`. */
export function Part({ b, hash, els, most, onDoc }: { b: Board; hash: string; els: string[]; /** The tallest it may get. */ most: number; onDoc: (d: Document | null) => void }) {
  const me = useRef<HTMLDivElement>(null), [width, measure] = useState(0), [doc, setDoc] = useState<Document | null>(null), [at, set] = useState<{ r: Box; rings: Box[] } | null>(null);
  useLayoutEffect(() => { const f = () => measure(me.current!.clientWidth), o = new ResizeObserver(f); f(); o.observe(me.current!); return () => o.disconnect(); }, []);
  useEffect(() => {
    const es = els.map(id => find(doc, id)).filter(e => !!e), e = es[0]; if (!e) return set(null);
    const boxes = es.map(boxOf).filter(r => r.w > 0 && r.h > 0), size = (r: Box) => r.w * r.h, holds = (o: Box, r: Box) => o.x <= r.x && o.y <= r.y && o.x + o.w >= r.x + r.w && o.y + o.h >= r.y + r.h;
    // A button and the words in it are one difference: one ring, not one inside the other.
    const rings = boxes.filter((r, i) => !boxes.some((o, j) => holds(o, r) && (size(o) > size(r) ? size(o) < size(r) * 8 : size(o) === size(r) && j < i))), x0 = Math.min(...rings.map(r => r.x)), y0 = Math.min(...rings.map(r => r.y)); if (!rings.length) return set(null);
    // A lone button says little by itself, so show the group it belongs to: the nearest one of some size that isn't the whole page.
    let q: Box = { x: x0, y: y0, w: Math.max(...rings.map(r => r.x + r.w)) - x0, h: Math.max(...rings.map(r => r.y + r.h)) - y0 }, found = false;
    for (let p: Element | null = e; p; p = p.parentElement) {
      const r = boxOf(p); if (r.w >= b.w * .8 && b.w > 600) break;
      if (es.some(x => !p!.contains(x))) continue;
      // Once there is a group, one just around it still counts: it usually adds the title.
      if (found ? r.h <= q.h * 1.35 : r.w >= b.w * .35 && r.h >= b.h * .2) { q = r; found = true; } else if (found) break;
    }
    const w = Math.min(b.w, Math.max(q.w + 24, b.w / 3)), h = Math.min(b.h, Math.max(q.h + 24, w * .4)), x = Math.max(0, Math.min(b.w - w, q.x + q.w / 2 - w / 2)), y = Math.max(0, Math.min(b.h - h, q.y + q.h / 2 - h / 2));
    set({ r: { x, y, w, h }, rings });
  }, [doc, els.join(" "), b.w, b.h]);
  const all = at?.r ?? { x: 0, y: 0, w: b.w, h: b.h }, k = width / all.w || 1, r = { ...all, h: Math.min(all.h, most / k) };
  // Too tall to show whole, as in a wide tile: show the stretch with the difference, not the top.
  if (at && r.h < all.h) { const top = Math.min(...at.rings.map(o => o.y)), end = Math.max(...at.rings.map(o => o.y + o.h)); r.y = Math.max(all.y, Math.min(all.y + all.h - r.h, top - Math.max(12, (r.h - (end - top)) / 2))); }
  return <div ref={me} class="part" aria-hidden="true" style={{ height: r.h * k }}>{width > 0 && <>
    <div style={{ transform: `translate(${-r.x * k}px, ${-r.y * k}px)` }}><Live hash={hash} w={b.w} h={b.h} scale={k} onDoc={async d => { await d?.fonts.ready; setDoc(d); onDoc(d); }} /></div>
    {at?.rings.map((o, i) => <i key={i} style={{ left: (o.x - r.x) * k - 4, top: (o.y - r.y) * k - 4, width: o.w * k + 8, height: o.h * k + 8 }} />)}</>}
  </div>;
}
