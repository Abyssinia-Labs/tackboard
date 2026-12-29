/**
 * How each part comes in, once: its words, then what it is about, as it happens in the app. The app's window goes through real
 * pictures of itself and ends on the one that is in the page anyway. With less motion, or without this file, that one is all there is.
 */
const still = matchMedia("(prefers-reduced-motion: reduce)").matches, dark = matchMedia("(prefers-color-scheme: dark)"), OUT = "cubic-bezier(.2,.8,.2,1)", BOTH = "cubic-bezier(.65,0,.25,1)";
const make = (cls: string, to: Element) => { const e = document.createElement("div"); e.className = cls; e.ariaHidden = "true"; to.append(e); return e; };
type Moves = { at: (e: Element, from: number, long: number, frames: Keyframe[], ease?: string) => void };
type Film = { box: HTMLElement; frames: HTMLImageElement[]; extra: (cls: string) => HTMLElement } & Moves;

/** A place in the app's window, which is 1040 wide in the pictures however large it stands here. */
const cq = (n: number) => `${(n / 10.4).toFixed(3)}cqw`, to = (x: number, y: number) => `translate(${cq(x)},${cq(y)})`, put = (e: HTMLElement, [x, y, w, h]: readonly number[]) => { e.style.cssText = `left:${cq(x!)};top:${cq(y!)};width:${cq(w!)};height:${cq(h!)}`; return e; };
const ARROW = '<svg viewBox="0 0 24 28"><path d="M3 2.200l17.500 13.300-7.700 1.100 4.300 7.700-3.700 1.900-4.200-7.800L3.900 23.600z" stroke-width="2" stroke-linejoin="round"/></svg>';
/** Your pointer goes from place to place and clicks at each. Between two clicks it takes its time, as you would. */
function hand(f: Film, start: [number, number], clicks: [at: number, x: number, y: number][], end: number) {
  const e = f.extra("hand"); e.innerHTML = ARROW; let [x, y] = start, was = clicks[0]![0] - .9; f.at(e, 0, was, [{ transform: to(x, y), opacity: 0 }, { transform: to(x, y), opacity: 0 }]); f.at(e, was, .2, [{ opacity: 0 }, { opacity: 1 }]);
  for (const [t, nx, ny] of clicks) {
    f.at(e, was, t - was - .08, [{ transform: to(x, y) }, { transform: to(nx, ny) }], BOTH); [x, y, was] = [nx, ny, t + .3]; f.at(e.firstElementChild!, t - .08, .24, [{ transform: "none" }, { transform: "scale(.78)" }, { transform: "none" }]);
    const ring = f.extra("ripple"); ring.style.left = cq(nx); ring.style.top = cq(ny); f.at(ring, 0, t, [{ opacity: 0 }, { opacity: 0 }]); f.at(ring, t, .5, [{ transform: "scale(.2)", opacity: .7 }, { transform: "scale(1)", opacity: 0 }], OUT);
  }
  f.at(e, end - .25, .25, [{ opacity: 1 }, { opacity: 0 }]);
}
/** Shows the next picture by taking the one above it away. */
const next = (f: Film, i: number, at: number, soft = .18) => f.at(f.frames[i]!, at, soft, [{ opacity: 1 }, { opacity: 0 }]);

const FILMS: Record<string, (f: Film) => number> = {
  // The sentence is typed, and then the boards come one after the other.
  look(f) {
    const said = f.box.closest(".part")!.querySelector(".asked span")!; f.at(said, 0, 1.3, [{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0% 0 0)" }], "steps(48)");
    f.at(put(f.extra("ground"), [320, 30, 700, 440]), 1.4, .8, [{ clipPath: "inset(0 0 0 0)" }, { clipPath: "inset(100% 0 0 0)" }], BOTH); next(f, 0, 2.7); next(f, 1, 3.7); return 4.2;
  },
  // Three comments, and then the button that sends them.
  send(f) { hand(f, [900, 660], [[1.1, 775, 192], [2.2, 752, 456], [3.3, 986, 299], [4.6, 150, 684]], 5.4); next(f, 0, 1.12); next(f, 1, 2.22); next(f, 2, 3.32); return 5.5; },
  // The real page is drawn over the design, and what came out different lights up.
  built(f) {
    const [from, end] = [312, 1040], line = f.extra("sweep"); f.at(f.frames[0]!, .7, 1.5, [{ clipPath: `inset(0 0 0 ${cq(from)})` }, { clipPath: `inset(0 0 0 ${cq(end)})` }], BOTH); line.style.height = "100%"; f.at(line, 0, .7, [{ opacity: 0 }, { opacity: 0 }]); f.at(line, .7, .1, [{ opacity: 0 }, { opacity: 1 }]); f.at(line, .7, 1.5, [{ transform: `translateX(${cq(from)})` }, { transform: `translateX(${cq(end)})` }], BOTH); f.at(line, 2.1, .1, [{ opacity: 1 }, { opacity: 0 }]);
    [[935, 141, 58, 32], [486, 450, 50, 32], [578, 450, 44, 32]].forEach((r, i) => { const e = put(f.extra("differs"), r); f.at(e, 0, 2.3 + i * .35, [{ opacity: 0 }, { opacity: 0 }]); f.at(e, 2.3 + i * .35, 1.5, [{ opacity: 0, transform: "scale(1.6)" }, { opacity: 1, transform: "none", offset: .2 }, { opacity: 1, offset: .75 }, { opacity: 0 }], OUT); }); return 4.7;
  },
  // You look at one of the two, and then go back to the other.
  pick(f) { hand(f, [620, 640], [[1.1, 145, 440], [3, 145, 280]], 3.7); f.at(f.frames[0]!, 0, 1.12, [{ opacity: 0 }, { opacity: 0 }]); f.at(f.frames[0]!, 1.12, .18, [{ opacity: 0 }, { opacity: 1 }]); next(f, 0, 3.02); return 3.8; },
};

const parts = [...document.querySelectorAll<HTMLElement>(".part, #try")];
/** Everything about one part: what it needs before you see it, and what it does when you do. */
function part(e: HTMLElement) {
  const boxes = [...e.querySelectorAll<HTMLElement>(".film")], words = e.querySelectorAll(".say > *:not(.asked)"), asked = e.querySelector(".asked"), body = e.querySelector<HTMLElement>(".crop, .facts, .demo")!, extras: HTMLElement[] = [], running: Animation[] = []; let ready: Promise<unknown> = Promise.resolve(), films: { box: HTMLElement; frames: HTMLImageElement[] }[] = [], state = 0;
  const at: Moves["at"] = (x, from, long, keys, ease = "linear") => { running.push(x.animate(keys, { delay: from * 1e3, duration: Math.max(1, long * 1e3), easing: ease, fill: "forwards" })); };
  const done = () => { state = 3; for (const a of running) a.cancel(); for (const x of [...films.flatMap(f => f.frames), ...extras]) x.remove(); e.classList.remove("waits", "waits-more"); };
  const rise = (x: Element, from: number, long: number, delay: number) => x.animate([{ opacity: 0, transform: `translateY(${from}px)` }, { opacity: 1, transform: "none" }], { duration: long, delay, easing: OUT, fill: "backwards" }), cover = () => { for (const f of films) if (!f.frames[0]?.isConnected) f.box.append(...f.frames); };
  return {
    /** Fetches the pictures, and puts the first of them over the last one. The one shown first lies on top. A phone shows several places of the same window, and each of them moves. */
    near() {
      if (state) return; state = 1; if (!boxes.length) return;
      films = boxes.filter(b => b.offsetWidth).map(box => ({ box, frames: box.dataset[dark.matches ? "dark" : "light"]!.split(" ").map((src, i) => { const p = new Image(); p.className = "win frame"; p.alt = ""; p.style.zIndex = String(9 - i); if (box.dataset.film === "pick") p.style.opacity = "0"; p.src = src; return p; }) }));
      ready = Promise.all(films.flatMap(({ box, frames }) => { const base = box.querySelector("img")!; base.loading = "eager"; return [base, ...frames].map(p => p.decode()); })).then(() => { if (state === 1) cover(); });
    },
    async play() {
      if (state > 1) return; this.near(); state = 2;
      // The words don't wait for the pictures, which can take a while on a phone.
      words.forEach((w, i) => rise(w, 18, 600, i * 90)); if (boxes.length) e.classList.add("waits-more"); e.classList.remove("waits"); const missing = await Promise.race([ready.then(() => false, () => true), new Promise<boolean>(r => setTimeout(r, 2500, true))]); if (state !== 2) return; if (!missing) cover(); e.classList.remove("waits-more");
      if (!boxes.length) { if (body.matches(".facts")) [...body.children].forEach((r, i) => rise(r, 20, 550, 200 + i * 95)); rise(body, 26, 700, 80); if (e.id === "try") invite(e); state = 3; return; }
      if (asked) rise(asked, 18, 600, 0); rise(body, 34, 750, 140); if (missing) return done();
      const long = Math.max(...films.map(({ box, frames }) => FILMS[box.dataset.film!]!({ box, frames, at, extra: cls => { const x = make(cls, box); extras.push(x); return x; } }))); setTimeout(done, long * 1e3 + 60);
    },
    done,
  };
}
/** What can be clicked in the bakery lights up once, one after the other. */
const invite = (e: HTMLElement) => ["#title", "#add1", "#p2"].forEach((s, i) => { const x = e.querySelector(s)!, ink = "#131514"; x.animate([{ outline: `3px solid ${ink}00`, outlineOffset: "14px" }, { outline: `3px solid ${ink}`, outlineOffset: "4px", offset: .3 }, { outline: `3px solid ${ink}`, outlineOffset: "4px", offset: .65 }, { outline: `3px solid ${ink}00`, outlineOffset: "4px" }], { duration: 1100, delay: 800 + i * 420, easing: OUT }); });

if (!still) {
  const all = new Map<Element, ReturnType<typeof part>>(parts.map(e => [e, part(e)]));
  // What you can see already stays as it is.
  for (const e of parts) if (e.getBoundingClientRect().top > innerHeight * .8) e.classList.add("waits"); else all.get(e)!.done();
  const near = new IntersectionObserver(l => { for (const x of l) if (x.isIntersecting) { all.get(x.target)!.near(); near.unobserve(x.target); } }, { rootMargin: "100% 0px" });
  const seen = new IntersectionObserver(l => { for (const x of l) { const p = all.get(x.target)!; if (x.isIntersecting) { void p.play(); seen.unobserve(x.target); } else if (x.boundingClientRect.bottom < 0) { p.done(); seen.unobserve(x.target); } } }, { rootMargin: "0px 0px -28% 0px" });
  for (const e of parts) { near.observe(e); seen.observe(e); }
  addEventListener("beforeprint", () => { for (const p of all.values()) p.done(); });
}
