/** What moves on the page: the picture at the top, and each part once you get to it. Whoever asked their computer for less motion sees how it all ends. */
import { ACTS } from "./scene";

const still = matchMedia("(prefers-reduced-motion: reduce)"), LONG = 17.6, END = 15.6;
const scene = document.querySelector<HTMLElement>("#scene")!, q = <T extends Element = HTMLElement>(s: string) => scene.querySelector<T>(s)!, qs = (s: string) => [...scene.querySelectorAll<HTMLElement>(s)];
type Key = [at: number, to: Keyframe, ease?: string];
const OUT = "cubic-bezier(.2,.8,.2,1)", BOTH = "cubic-bezier(.65,0,.25,1)", SPRING = "cubic-bezier(.3,1.55,.5,1)", FALL = "cubic-bezier(.5,0,.9,.6)";

let all: Animation[] = [], now = 0, wants = !still.matches, seen = false;
/** One thing from the first second to the last. All of them share one clock, so the picture can stop, or go anywhere. */
const track = (e: Element, keys: Key[]) => { const first = keys[0]!, last = keys.at(-1)!, frames = [...(first[0] > 0 ? [[0, first[1], "linear"] as Key] : []), ...keys, ...(last[0] < LONG ? [[LONG, last[1]] as Key] : [])]; all.push(e.animate(frames.map(([at, to, ease]) => ({ ...to, offset: at / LONG, easing: ease ?? "linear" })), { duration: LONG * 1e3, iterations: Infinity })); };
const hold = (e: Element, from: number, to: number, soft = .22) => track(e, [[from, { opacity: 0 }], [from + soft, { opacity: 1 }], ...(to < LONG ? [[to - soft, { opacity: 1 }], [to, { opacity: 0 }]] as Key[] : [])]);
const typed = (e: Element, from: number, to: number, n: number) => track(e, [[from, { clipPath: "inset(-4px 100% -8px 0)" }, `steps(${n})`], [to, { clipPath: "inset(-4px 0% -8px 0)" }]]);

/** Where the arrows go is read off the picture itself, so it holds in every size of it. */
function make() {
  for (const a of all) a.cancel(); all = [];
  const box = scene.getBoundingClientRect(), k = box.width / scene.offsetWidth, spot = (e: Element, x: number, y: number): [number, number] => { const r = e.getBoundingClientRect(); return [(r.left + r.width * x - box.left) / k, (r.top + r.height * y - box.top) / k]; };
  const small = scene.offsetWidth < 900, [ex, ey] = spot(q(".l-desk .one"), 1, .98), one = [ex + 5, ey] as const, two = spot(q(".l-desk .swap"), small ? .5 : .9, small ? 0 : .1), send = spot(q(".sends"), .62, .6);
  for (const [s, [x, y]] of [["a", one], ["b", two]] as const) { const e = q(`.spot-${s}`); e.style.left = `${x}px`; e.style.top = `${y}px`; }
  const go = (e: Element, path: [at: number, to: readonly [number, number], ease?: string][]) => track(e, path.map(([at, [x, y], ease]) => [at, { transform: `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)` }, ease ?? BOTH]));
  // They ask.
  hold(q(".asks"), .25, 6.4); typed(q(".asks .typed"), .5, 1.9, 40);
  // Both draw at once, each on a board of its own.
  const draw = (id: string, at: number) => {
    const paper = q(`.s-${id} .paper`);
    track(paper.firstElementChild!, [[at, { clipPath: "inset(0 0 100% 0)", opacity: 1 }, BOTH], [at + .75, { clipPath: "inset(0 0 0% 0)", opacity: 1 }], [LONG - .6, { clipPath: "inset(0 0 0% 0)", opacity: 1 }], [LONG - .1, { clipPath: "inset(0 0 0% 0)", opacity: 0 }]]);
    [...paper.querySelectorAll("header>*")].forEach((e, i) => track(e, [[at + .5 + i * .1, { opacity: 0, transform: "translateY(10px)" }, OUT], [at + .85 + i * .1, { opacity: 1, transform: "none" }]]));
    if (id !== "desk") track(paper.querySelector("h1")!, [[at + .75, { clipPath: "inset(-10% 100% -20% 0)" }, BOTH], [at + 1.5, { clipPath: "inset(-10% -5% -20% 0)" }]]);
    [...paper.querySelectorAll("article")].forEach((e, i) => { if (!e.matches(".swap")) track(e, [[at + 1.35 + i * .2, { opacity: 0, transform: "translateY(46px)" }, OUT], [at + 1.95 + i * .2, { opacity: 1, transform: "none" }]]); track(e.querySelector("svg")!, [[at + 1.6 + i * .2, { transform: "scale(0) rotate(-24deg)" }, SPRING], [at + 2.15 + i * .2, { transform: "none" }]]); });
  };
  draw("desk", 2.4); draw("hand", 2.9); draw("dark", 4.4);
  const wipe = "inset(-10% 100% -20% 0)", full = "inset(-10% -5% -20% 0)";
  track(q(".s-desk .one"), [[3.1, { clipPath: wipe }, BOTH], [3.55, { clipPath: full }]]); track(q(".s-desk .two"), [[3.5, { clipPath: wipe }, BOTH], [3.95, { clipPath: full }], [11.5, { clipPath: full }, BOTH], [11.85, { clipPath: wipe }]]);
  const desk = q(".s-desk .loaf"), at = (x: number, y: number) => spot(desk, x, y), phone = q(".s-hand .loaf"), on = (x: number, y: number) => spot(phone, x, y), home = small ? at(.12, 1.01) : at(.74, .97), dark = (x: number, y: number) => (small ? home : spot(q(".s-dark .dusk"), x, y));
  go(q(".claude"), [[1.9, spot(q(".asks"), .3, .2)], [2.5, at(.05, .1)], [3.1, at(.05, .22)], [3.55, at(.44, .24)], [3.65, at(.05, .34)], [4, at(.42, .36)], [4.25, at(.2, .62)], [4.6, at(.76, .66)], [5, dark(.55, .12)], [5.9, dark(.8, .3)], [6.5, home], [10.6, home], [11.3, spot(q(".l-desk .two"), .96, .75)], [11.85, spot(q(".l-desk .two"), .04, .75)], [12.45, spot(q(".l-desk .two"), .04, .9)], [13.05, spot(q(".swap"), .3, .5)], [14.4, spot(q(".swap"), .3, .5)], [15, home]]);
  go(q(".codex"), [[2.3, [scene.offsetWidth * .98, scene.offsetHeight * .98]], [2.95, on(.1, .08)], [3.6, on(.12, .2)], [4.1, on(.75, .24)], [4.6, on(.4, .46)], [5, on(.4, .66)], [5.4, on(.4, .86)], [6, on(.12, .94)]]);
  hold(q(".claude"), 1.9, LONG - .4); hold(q(".codex"), 2.35, 7.2);
  // You point, twice, and send both.
  const mine: [number, readonly [number, number]][] = [[6.3, [scene.offsetWidth * .62, scene.offsetHeight * 1.02]], [7, one], [8.35, one], [8.95, two], [9.75, two], [10.25, send], [10.75, send], [11.5, [scene.offsetWidth * .3, scene.offsetHeight * 1.08]]]; go(q(".me"), mine); hold(q(".me"), 6.3, 11.5);
  track(q(".me .arrow"), [7.12, 9.07, 10.35].flatMap((t): Key[] => [[t - .1, { scale: "1" }], [t, { scale: ".8" }], [t + .14, { scale: "1" }]]));
  const tack = (e: Element, t: number, from: 1 | -1) => {
    track(e.querySelector("b")!, [[t - .02, { opacity: 0, transform: `translate(${from * 58}px,-150px) scale(2) rotate(${from * 16}deg)` }, FALL], [t + .06, { opacity: 1, transform: `translate(${from * 44}px,-112px) scale(1.75) rotate(${from * 12}deg)` }, FALL], [t + .3, { opacity: 1, transform: "none" }], [t + .36, { opacity: 1, transform: "scale(1.09,.9)" }, OUT], [t + .62, { opacity: 1, transform: "none" }], [LONG - .55, { opacity: 1, transform: "none" }, "ease-in"], [LONG - .15, { opacity: 0, transform: `translate(${from * 20}px,-50px) scale(1.25)` }]]);
    track(e.querySelector("i")!, [[t, { opacity: 0, transform: `translate(${from * 90}px,70px) scale(1.8)` }, FALL], [t + .3, { opacity: .5, transform: "translate(3px,6px)" }], [LONG - .55, { opacity: .5, transform: "translate(3px,6px)" }], [LONG - .2, { opacity: 0, transform: "translate(20px,34px) scale(1.2)" }]]);
  };
  tack(q(".spot-a .you"), 7.12, 1); tack(q(".spot-b .you"), 9.07, 1); tack(q(".spot-a .agent"), 12.1, -1); tack(q(".spot-b .agent"), 13.95, -1);
  // The board gives a little under each of them.
  track(q(".s-desk .paper"), [7.42, 9.37, 12.4, 14.25].flatMap((t): Key[] => [[t - .01, { transform: "none" }, OUT], [t + .07, { transform: "translateY(4px) rotate(.18deg)" }, SPRING], [t + .4, { transform: "none" }]]));
  for (const [s, t, done, n] of [["a", 7.4, 12.45, 16], ["b", 9.3, 14.3, 11]] as const) {
    track(q(`.spot-${s} .talk`), [[t, { opacity: 0, transform: "scale(.7)" }, SPRING], [t + .25, { opacity: 1, transform: "none" }], [LONG - .55, { opacity: 1, transform: "none" }], [LONG - .25, { opacity: 0, transform: "scale(.9)" }]]); typed(q(`.spot-${s} .typed`), t + .2, t + (s === "a" ? .85 : .55), n);
    const a = q(`.spot-${s} .answer`), tall = a.scrollHeight; track(a, [[done, { height: "0px", opacity: 0 }, OUT], [done + .3, { height: `${tall}px`, opacity: 1 }]]);
  }
  hold(q(".sends"), 7.8, 10.75); track(q(".sends"), [[10.3, { transform: "none" }], [10.38, { transform: "scale(.95)" }], [10.5, { transform: "none" }]]);
  // It changes both, and says so.
  hold(q(".does"), 10.75, LONG - .3); hold(q(".n0"), 10.75, 12.4, .12); hold(q(".n1"), 12.4, 14.2, .12); hold(q(".n2"), 14.2, LONG, .12);
  const lift = q(".l-desk section"), up = q(".l-desk .two").offsetHeight; track(lift, [[11.85, { transform: "none" }, BOTH], [12.3, { transform: `translateY(-${up}px)` }]]);
  const swap = q(".swap"), face = "perspective(1400px) rotateY"; track(swap, [[3.75, { opacity: 0, transform: `translateY(46px) ${face}(0deg)` }, OUT], [4.35, { opacity: 1, transform: `translateY(0) ${face}(0deg)` }], [13.2, { opacity: 1, transform: `translateY(0) ${face}(0deg)` }, "ease-in"], [13.5, { opacity: 1, transform: `translateY(0) ${face}(90deg)` }], [13.5, { opacity: 1, transform: `translateY(0) ${face}(-90deg)` }, OUT], [13.9, { opacity: 1, transform: `translateY(0) ${face}(0deg)` }]]);
  for (const e of qs(".swap .was")) track(e, [[13.49, { opacity: 1 }], [13.5, { opacity: 0 }]]); for (const e of qs(".swap .now")) track(e, [[13.49, { opacity: 0 }], [13.5, { opacity: 1 }]]);
  seek(now);
}

/* ---- its clock, and the list under it ---- */
const acts = [...document.querySelectorAll<HTMLButtonElement>(".acts [data-act]")], pause = document.querySelector<HTMLButtonElement>("#pause")!;
const time = () => (Number(all[0]?.currentTime ?? 0) / 1e3) % LONG;
const mark = () => { const t = time(), on = ACTS.findLastIndex(([, at]) => t >= at - .01); acts.forEach((b, i) => { if (i === on) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current"); const [, from] = ACTS[i]!, to = ACTS[i + 1]?.[1] ?? LONG; b.style.setProperty("--done", String(Math.max(0, Math.min(1, (t - from) / (to - from))).toFixed(3))); }); };
function seek(t: number) { now = t; for (const a of all) a.currentTime = t * 1e3; mark(); }
let frame = 0; const tick = () => { mark(); frame = requestAnimationFrame(tick); };
function run() { const go = wants && seen; cancelAnimationFrame(frame); for (const a of all) if (go) a.play(); else a.pause(); if (go) tick(); else { now = time(); mark(); } pause.setAttribute("aria-label", wants ? "Pause" : "Play"); pause.dataset.is = wants ? "on" : "off"; }
pause.onclick = () => { wants = !wants; run(); };
acts.forEach((b, i) => { b.onclick = () => { seek(still.matches ? [1.95, 6.1, 10.2, END][i]! : ACTS[i]![1]); run(); }; });
now = still.matches ? END : 0; void document.fonts.ready.then(() => { make(); run(); new IntersectionObserver(([e]) => { seen = e!.isIntersecting; run(); }, { threshold: .15 }).observe(scene); });
let late = 0, was = innerWidth; addEventListener("resize", () => { if (innerWidth === was) return; was = innerWidth; clearTimeout(late); late = window.setTimeout(() => { now = time(); make(); run(); }, 120); });
still.addEventListener("change", () => { wants = !still.matches; if (still.matches) seek(END); run(); });
/** The boards lie at different depths, so they shift a little against each other as the pointer goes over them. */
if (!still.matches && matchMedia("(hover: hover)").matches) scene.parentElement!.addEventListener("pointermove", e => { const r = scene.getBoundingClientRect(); scene.style.setProperty("--px", ((e.clientX - r.left) / r.width * 2 - 1).toFixed(3)); scene.style.setProperty("--py", ((e.clientY - r.top) / r.height * 2 - 1).toFixed(3)); });
