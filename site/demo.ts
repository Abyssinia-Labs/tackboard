/** What the page does: the demo, the copy buttons, the download, and which part you are at. */
import { PRICES, RYE } from "./loaf"; import "./play"; import "./parts";

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!, all = (s: string) => [...document.querySelectorAll<HTMLElement>(s)];
const make = (tag: string, cls = "", text = "") => { const e = document.createElement(tag); e.className = cls; e.textContent = text; if (e instanceof HTMLButtonElement) e.type = "button"; return e; };

/* ---- the demo: click something in the bakery, pick what you would say, and see it change ---- */
type Undo = () => void;
type Wish = [say: string, answer: string, change: () => Undo];
const pop = $("#pop"), demo = $(".demo"), title = $("#title"), adds = all("#try .add"), bagel = $("#p2");
const text = (e: Element, html: string): Undo => { const was = e.innerHTML; e.innerHTML = html; return () => { e.innerHTML = was; }; };
const style = (e: HTMLElement, k: "background" | "borderRadius" | "order", v: string): Undo => { const was = e.style[k]; e.style[k] = v; return () => { e.style[k] = was; }; };
const every = (list: Undo[]): Undo => () => list.forEach(f => f());
const ANY: Wish[] = [
  ["Put the price on it", "The price is on all three buttons now.", () => every(adds.map((b, i) => text(b, `Add · ${PRICES[i]}`)))],
  ["Make it green", "All three are green, so they still match.", () => every(adds.map(b => style(b, "background", "#1f7a4d")))],
  ["Less round", "The corners are smaller on every button.", () => every([...adds, $("#basket")].map(b => style(b, "borderRadius", "10px")))],
];
const WISHES: [HTMLElement, Wish[]][] = [
  [title, [["Shorter, on one line", "The headline fits on one line now.", () => text(title, "Baked at five")], ["Say that it sells out", "It says when the bread is gone, too.", () => text(title, "Baked at five, gone by noon")]]],
  ...adds.map((b): [HTMLElement, Wish[]] => [b, ANY]),
  [bagel, [["Swap it for the rye", "Rye it is. I kept the price.", () => every([text(bagel.querySelector("svg")!, RYE), text(bagel.querySelector("h2")!, "Dark rye"), text(bagel.querySelector("p")!, "Keeps for a week")])], ["Put it first", "The bagel comes first now.", () => style(bagel, "order", "-1")]]],
];
const tap = matchMedia("(hover: none)").matches ? "tap" : "click";
const HINTS = {
  idle: [`Try it: ${tap} the headline, a button or the bagel`, "Nothing leaves this page. The answers here are rehearsed."],
  ask: ["Pick what you would say", "In the app you write it in your own words."],
  done: ["That’s all there is to it", `${tap === "tap" ? "Tap" : "Click"} something else, or go on down the page.`],
} as const;
const hint = (k: keyof typeof HINTS) => { $("#hint").textContent = HINTS[k][0]; $("#more").textContent = HINTS[k][1]; };

let on: HTMLElement | null = null, count = 0, timer = 0, keys = false;
addEventListener("keydown", () => { keys = true; }, true); addEventListener("pointerdown", () => { keys = false; }, true);
function close() { clearTimeout(timer); pop.hidden = true; on?.classList.remove("ringed"); on = null; }
/** In one column the bakery is higher than what you see of it, and a phone's own bar lies over the bottom. So the page moves instead of the answers covering what you tapped. */
const narrow = matchMedia("(max-width: 999px)");
function reveal() { const r = pop.getBoundingClientRect(), low = innerHeight - 90, by = r.bottom > low ? Math.min(r.bottom - low, r.top - 8) : r.top < 8 ? r.top - 60 : 0; if (by) scrollBy({ top: by }); }
/** Under what you clicked, or above it when there is no room, and never outside the demo. */
function place() {
  const r = on!.getBoundingClientRect(), d = demo.getBoundingClientRect(), h = pop.offsetHeight; let y = r.bottom - d.top + 12;
  if (y + h > d.height + 60 || (!narrow.matches && r.bottom + 12 + h > innerHeight)) y = r.top - d.top - h - 12;
  if (y < 0 || (!narrow.matches && d.top + y < 0)) y = Math.max(8, r.top - d.top + 24);
  pop.style.left = `${Math.max(0, Math.min(r.left - d.left, d.width - pop.offsetWidth))}px`; pop.style.top = `${y}px`; if (narrow.matches) reveal();
}
const said = (words: string) => { const p = make("p", "q"); p.append(make("span", "pin quiet", String(count)), words); return p; };
function ask(e: HTMLElement, wishes: Wish[]) {
  close(); on = e; e.classList.add("ringed"); count++;
  const opts = make("div", "opts"); for (const w of wishes) { const b = make("button", "", w[0]); b.onclick = () => answer(w); opts.append(b); }
  pop.replaceChildren(said("What should change here?"), opts); pop.hidden = false; hint("ask"); place(); if (keys) (opts.firstChild as HTMLElement).focus({ preventScroll: true });
}
function answer([words, reply, change]: Wish) {
  const who = make("p", "who"), told = make("span", "", "Working on it…"), from = on!; who.append(make("b", "", "Claude Code"), told); pop.replaceChildren(said(words), who); place(); if (keys) { pop.tabIndex = -1; pop.focus({ preventScroll: true }); }
  timer = window.setTimeout(() => {
    const undo = change(), row = make("div", "row"), keep = make("button", "go", "Keep it"), back = make("button", "", "Undo"), end = () => { close(); if (keys) from.focus({ preventScroll: true }); };
    told.textContent = reply; keep.onclick = end; back.onclick = () => { undo(); end(); hint("idle"); }; row.append(keep, back); pop.append(row); hint("done"); place(); if (keys) keep.focus({ preventScroll: true });
  }, 900);
}
for (const [e, wishes] of WISHES) {
  e.dataset.hit = "";
  e.addEventListener("click", v => { v.stopPropagation(); ask(e, wishes); });
  if (e instanceof HTMLButtonElement) continue;
  // The bagel holds a button of its own, so it is a group that you can reach, and its words say what it is.
  e.tabIndex = 0; if (e === title) e.setAttribute("aria-label", `${title.textContent}. Press Enter to comment on it.`); else { e.setAttribute("role", "group"); e.setAttribute("aria-label", "Sesame bagel. Press Enter to comment on it."); }
  e.addEventListener("keydown", v => { if (v.target === e && (v.key === "Enter" || v.key === " ")) { v.preventDefault(); ask(e, wishes); } });
}
pop.addEventListener("click", e => e.stopPropagation());
const leave = () => { if (!pop.hidden) { close(); hint("idle"); } };
document.addEventListener("click", leave); document.addEventListener("keydown", e => { if (e.key === "Escape" && on) { const was = on; leave(); was.focus({ preventScroll: true }); } });
addEventListener("resize", () => { if (on) place(); }); hint("idle");

/* ---- copying, and getting it to a Mac ---- */
const CHECK = '<svg class="icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.500 4.500L19 7.500"/></svg>';
const write = async (words: string) => { try { await navigator.clipboard.writeText(words); return true; } catch { return false; } };
for (const b of all("[data-copy]")) { const was = b.innerHTML, label = b.getAttribute("aria-label")!; b.onclick = async () => { if (!(await write(b.dataset.copy!))) return; b.innerHTML = CHECK; b.classList.add("did"); b.setAttribute("aria-label", "Copied"); setTimeout(() => { b.innerHTML = was; b.classList.remove("did"); b.setAttribute("aria-label", label); }, 2500); }; }
const here = () => location.href.replace(/#.*$/, "");
/** The words on the button say how it went, and come back after a while. */
const tell = (b: HTMLElement, words: string) => { const s = b.querySelector("span")!, was = s.dataset.was ??= s.textContent!; s.textContent = words; setTimeout(() => { s.textContent = was; }, 4000); };
const link = async (b: HTMLElement) => tell(b, (await write(here())) ? "Copied. Open it on your Mac" : here());
for (const b of all('[data-do="link"]')) b.onclick = () => link(b);
for (const b of all('[data-do="send"]')) b.onclick = async () => { if (!navigator.share) return link(b); try { await navigator.share({ title: "Tackboard", url: here() }); } catch (e) { if ((e as Error).name !== "AbortError") await link(b); } };

/* ---- the download ---- */
// The link itself fetches the file. This only shows what comes next.
for (const b of all('[data-do="get"]')) b.addEventListener("click", () => {
  // What comes next is at the top. In one column, the button at the end is far below it.
  if (b.closest(".end")) scrollTo({ top: 0, behavior: "instant" });
  leave(); $(".end").hidden = true; $(".pitch").hidden = true; $(".got").hidden = false; $("#see").hidden = true; const first = $(".first"); first.hidden = false; $("#see").removeAttribute("id"); first.id = "see"; $(".got h1").focus({ preventScroll: true });
});

/* ---- which part you are at ---- */
const nav = [...document.querySelectorAll<HTMLAnchorElement>('.nav a[href^="#"]')];
const mark = () => {
  let at = nav[0]!; for (const a of nav) if (document.getElementById(a.hash.slice(1))!.getBoundingClientRect().top < innerHeight * .45) at = a;
  if (scrollY > 0 && scrollY + innerHeight >= document.documentElement.scrollHeight - 4) at = nav.at(-1)!;
  for (const a of nav) { a.classList.toggle("on", a === at); if (a === at) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current"); }
};
addEventListener("scroll", mark, { passive: true }); addEventListener("resize", mark); mark();
