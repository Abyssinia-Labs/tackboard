/** Going through designs with the keyboard, in a real Chrome: this design first, then others, and a first page that marks nothing by itself. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { browser, hasChrome } from "./browser";
import { Agent, Service } from "./helper";
import { menu, pay } from "./loaf";

let s: Service, a: Agent, b: Awaited<ReturnType<typeof browser>>, work: string;
beforeAll(async () => { if (!hasChrome) return; [s, b] = await Promise.all([Service.start(), browser()]); a = await new Agent(s.at).join(); await b.size(1440, 900);
  // The page is a little ahead, so what was just drawn counts as finished, not as being drawn.
  await b.cdp("Page.addScriptToEvaluateOnNewDocument", { source: "{const now=Date.now;Date.now=()=>now()+20000}" }); work = join(s.home, "work", "loaf"); mkdirSync(work, { recursive: true }); }, 30_000);
afterAll(async () => { await Promise.all([s?.end(), b?.end()]); });
const call = async (name: string, args: object) => { const r = await a.call(name, args); if (r.error) throw new Error(r.text); return r.text; }, api = (ref: string) => fetch(`${s.at}/api/design?ref=${ref}`).then(r => r.json()) as Promise<any>;
const post = async (p: string, body: object) => { const r = await fetch(`${s.at}/api/${p}`, { method: "POST", body: JSON.stringify(body) }); if (!r.ok) throw new Error(await r.text()); return r.json().catch(() => null); };
const text = async (sel: string) => (await b.js(`document.querySelector(${JSON.stringify(sel)})?.innerText??""`) as string).replace(/\s+/g, " ").trim(), says = (sel: string, t: string) => b.until(`(document.querySelector(${JSON.stringify(sel)})?.innerText??"").replace(/\\s+/g," ").includes(${JSON.stringify(t)})`);
const settled = () => b.js(`document.activeElement.blur(),new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(ok,60))))`), at = (path: string) => b.until(`location.pathname===${JSON.stringify(path)}`), press = async (k: string) => { await settled(); await b.key(k); };
const marked = () => b.js(`[...document.querySelectorAll(".row.on")].map(r=>r.innerText.trim().split("\\n")[0]+" "+r.getAttribute("aria-current")).join()`), gave = async () => { await b.until(`!!document.querySelector(".give")`); await b.key("Escape"); await b.until(`!document.querySelector(".give")`); };
const design = async (name: string, boards: string[]) => { await call("open", { dir: work, design: name }); const ref = `loaf/${name.toLowerCase().replace(/ /g, "-")}`; for (const x of boards) await call("write", { design: ref, board: x, html: x === "Menu" ? menu() : pay, width: 1000, height: 640 }); return ref; };
const seen = async (ref: string) => { for (const x of (await api(ref)).boards) await post("seen", { board: x.id, rev: x.rev }); };

test.if(hasChrome)("Space finishes a design before it leads to another one, and R hands it over whenever the button is there", async () => {
  const site = await design("Bakery site", ["Menu", "Pay"]), other = await design("Winter menu", ["Card"]); await seen(other);
  const to = (await api(other)).sessions[0].id, c = await post("comment", { board: `${other}/card`, rect: { x: 10, y: 10, w: 200, h: 80 }, text: "Quieter", to, send: true }); await call("answer", { comment: `${other}#c${c.n}`, state: "question", text: "How quiet?", options: ["A bit", "A lot"] });
  // What needs you elsewhere is said, but Space stays here.
  await b.go(`${s.at}/${site}`); await says(".foot .go", "2 new boards"); expect(await text(".others")).toBe("Winter menu 1 needs you"); expect(await b.js(`document.querySelector(".foot .go").classList.contains("calm")`)).toBe(true);
  for (const [i, x] of ["menu", "pay"].entries()) { await press(" "); await at(`/${site}/${x}`); await b.until(`fetch("/api/design?ref=${site}").then(r=>r.json()).then(d=>d.boards[${i}].seen>0)`); }
  // Then the button names the other design, and nothing says it twice. This one can be built with a key of its own.
  await says(".foot", "Next: Winter menu"); expect(await text(".others")).toBe(""); await b.until(`document.querySelector(".foot").innerText.replace(/\\s+/g," ").includes("Ready to build R")`);
  await press("r"); await gave(); expect(await b.js(`location.pathname`)).toBe(`/${site}`);
  // Also while a board is used, but not while something is typed there.
  await b.go(`${s.at}/${site}/menu`); await says(".foot", "Ready to build"); await press("u"); await b.until(`!!document.querySelector(".run.can")`); await Bun.sleep(150);
  const r = await b.js(`(r=>({x:r.x,y:r.y,k:r.width/1000}))(document.querySelector(".stage").getBoundingClientRect())`); await b.mouse(r.x + 110 * r.k, r.y + 262 * r.k); await b.key("r"); await Bun.sleep(150); expect(await b.js(`!document.querySelector(".give")`)).toBe(true);
  await b.mouse(r.x + 500 * r.k, r.y + 560 * r.k); await b.key("r"); await gave();
  // Skipped, the other design no longer takes Space's place in front, and the button stays.
  await b.go(`${s.at}/${site}`); await says(".foot", "Next: Winter menu"); await press(" "); await at(`/${other}/card`); await b.js(`history.back()`); await at(`/${site}`); await says(".foot", "1 you skipped"); expect(await text(".foot")).toContain("Ready to build R"); await press("r"); await gave();
  // With nothing else to do, Space and R both do it.
  await post("reply", { id: c.id, text: "A lot" }); await b.go(`${s.at}/${site}`); await b.until(`document.querySelectorAll(".foot .go").length===1`); expect(await text(".foot")).toBe("Ready to build R Space"); await press("r"); await gave(); await press(" "); await gave(); expect(b.errs).toEqual([]);
}, 90_000);
test.if(hasChrome)("the first page marks a design only for the keyboard or a search, and never as the open page", async () => {
  await b.go(`${s.at}/loaf/winter-menu`); await says(".title", "Winter menu"); await b.go(`${s.at}/`); await says(".rows", "Winter menu"); expect(await marked()).toBe("");
  await press("Enter"); await Bun.sleep(100); expect(await b.js(`location.pathname`)).toBe("/"); // Nothing is marked, so there is nothing to open.
  await press("ArrowDown"); await b.until(`!!document.querySelector(".row.on")`); expect(await marked()).toBe("Winter menu true"); await press("ArrowUp"); await b.until(`document.querySelector(".row.on")?.innerText.includes("Bakery site")`);
  await b.mouse(900, 860); await b.until(`!document.querySelector(".row.on")`); await press("ArrowDown"); await press("Escape"); await b.until(`!document.querySelector(".row.on")`);
  await press("w"); await b.until(`document.querySelector(".find input").value==="w"&&!!document.querySelector(".row.on")`); expect(await marked()).toBe("Winter menu true"); await b.key("Enter"); await at("/loaf/winter-menu"); expect(b.errs).toEqual([]);
}, 40_000);
