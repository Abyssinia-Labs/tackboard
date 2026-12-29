/** Features on the page: which screens to look at, one project, what is done, and boards that move. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { browser, hasChrome } from "./browser";
import { Agent, Service } from "./helper";
import { pay } from "./loaf";

let s: Service, b: Awaited<ReturnType<typeof browser>>, claude: Agent;
const call = async (name: string, x: object) => { const r = await claude.call(name, x); if (r.error) throw new Error(r.text); return r.text; }, slug = (n: string) => n.toLowerCase().replace(/[^a-z]+/g, "-"), dir = () => join(s.home, "bakery");
const draw = async (design: string, about: string, boards: string[], first: string[] = []) => {
  await call("open", { dir: dir(), design, about }); const d = `bakery/${slug(design)}`; for (const n of boards) await call("write", { design: d, board: slug(n), name: n, html: pay, width: 1000, height: 640 });
  if (first.length) await call("order", { design: d, first: first.map(n => ({ board: slug(n), why: `Look at ${n}.` })) });
};
const O = "bakery/order-page", all = (sel: string) => b.js(`[...document.querySelectorAll(${JSON.stringify(sel)})].map(e=>e.innerText.replace(/\\s+/g," ").trim())`), text = (sel: string) => `(document.querySelector(${JSON.stringify(sel)})?.innerText??"").replace(/\\s+/g," ").trim()`, at = (path: string) => b.until(`location.pathname===${JSON.stringify(path)}`), click = (sel: string) => b.until(`(e=>{e?.click();return !!e})(document.querySelector(${JSON.stringify(sel)}))`);
/** One of the things in the menu of a board or a design. */
const choose = async (row: string, ...items: string[]) => { await click(`${row} .dots`); for (const i of items) await b.until(`(e=>{e?.click();return !!e})([...document.querySelectorAll(".menu [role=menuitem]")].find(e=>e.innerText.trim()===${JSON.stringify(i)}))`); };
const board = (ref: string) => `.with:has(> [href="/${ref}"])`, api = (ref: string) => fetch(`${s.at}/api/design?ref=${ref}`).then(r => r.json()) as Promise<any>;
beforeAll(async () => {
  if (!hasChrome) return; [s, b] = await Promise.all([Service.start(), browser()]); mkdirSync(dir()); claude = await new Agent(s.at).join(); await b.size(1440, 900);
  await draw("Old menu", "What we had.", ["Menu"]); await call("open", { dir: dir(), design: "bakery/old-menu", done: true }); await draw("Gift cards", "A card for any amount.", ["Card"]);
  await draw("Order page", "Pick bread, then pay.", ["Phone", "Dark", "Pick", "Pay", "Refused"], ["Pick", "Pay"]);
}, 40_000);
afterAll(async () => { await Promise.all([b?.end(), s?.end()]); });

test.if(hasChrome)("the first page says what each feature is about and shows what to look at, and what is done is one line", async () => {
  await b.go(`${s.at}/`); await b.until(`document.querySelectorAll(".feature").length===2`); expect(await all(".feature h2")).toEqual(["Order page", "Gift cards"]); expect(await b.js(text(".about-it p"))).toBe("Pick bread, then pay.");
  expect(await all(".feature:first-child .pic em")).toEqual(["Pick", "Pay"]); expect(await b.js(text(".feature .more-of"))).toBe("3 more boards"); expect(await b.js(text(`.row[href="/${O}"]`))).toBe("Order page 2 new"); expect(await all(".done-line")).toEqual(["1 done in Bakery"]);
  await click(".done-line"); await at("/bakery"); await b.until(`document.querySelectorAll(".tile2").length===1`); expect(await all(".feature h2")).toEqual(["Order page", "Gift cards"]); expect(await b.js(text(".tile2 .told"))).toBe("What we had. Today"); expect(await b.js(text(".list h1"))).toBe("Bakery");
  await b.key("Escape"); await at("/"); expect(b.errs).toEqual([]);
}, 30_000);
test.if(hasChrome)("a feature shows the screens to look at first, and Space leads through those", async () => {
  await b.go(`${s.at}/${O}`); await b.until(`document.querySelectorAll(".picked .pic").length===5`); expect(await all(".sec")).toEqual(["Look at first 2", "Other sizes and states 3"]); expect(await all(".picked .first .why")).toEqual(["Look at Pick.", "Look at Pay."]); expect(await b.js(text(".sentence"))).toBe("Pick bread, then pay.");
  expect(await b.js(`document.querySelector(".first .pic img").width>document.querySelector(".rest .pic img").width*2`)).toBe(true);
  // While it is drawn, nothing is said about it. Once that is a while ago, it is two to look at, however many there are.
  const db = new Database(join(s.home, "boards.db")); db.exec("pragma busy_timeout=2000; update rev set at=at-60000"); db.close(); await b.go(`${s.at}/${O}`); await b.until(`${text(".foot .go")}.startsWith("2 to look at")`); await b.key(" "); await at(`/${O}/pick`); await b.until(`${text(".card.in")}.endsWith("Claude Code Look at Pick.")`); await b.until(`${text(".foot .go")}.startsWith("1 to look at")`); await b.key(" "); await at(`/${O}/pay`);
  await b.until(`!${text(".foot")}.includes("to look at")`); await b.key("Escape"); await at(`/${O}`); await b.key("Escape"); await at("/bakery"); expect(b.errs).toEqual([]);
}, 60_000);
test.if(hasChrome)("the person puts a board first, moves one to another feature and back, and marks one done", async () => {
  await b.go(`${s.at}/${O}`); await choose(board(`${O}/refused`), "Look at this first"); await b.until(`document.querySelectorAll(".picked .first .pic").length===3`); await choose(board(`${O}/refused`), "Not one to look at first"); await b.until(`document.querySelectorAll(".picked .first .pic").length===2`);
  await choose(board(`${O}/dark`), "Move to another group", "Gift cards"); await b.until(`document.querySelectorAll(".picked .pic").length===4`); expect(await b.js(`document.querySelector(".slip")?.innerText??""`)).toContain("Dark is in Gift cards now."); expect((await api("bakery/gift-cards")).boards).toHaveLength(2);
  // The old address leads to where it is.
  await b.cdp("Page.navigate", { url: `${s.at}/${O}/dark` }); await at("/bakery/gift-cards/dark"); await b.go(`${s.at}/${O}`);
  await choose(board(`${O}/phone`), "Move to another group", "A new group…"); await b.until(`document.activeElement?.matches(".menu input")`); await b.type("On a phone"); await b.key("Enter"); await b.until(`${text(".slip")}.includes("Phone is in On a phone now.")`); expect((await api("bakery/on-a-phone")).boards.map((b: any) => b.name)).toEqual(["Phone"]);
  await b.key("z", 4); await b.until(`!!document.querySelector('.row[href="/${O}/phone"]')`); expect((await api(O)).boards.map((b: any) => b.slug)).toEqual(["phone", "pick", "pay", "refused"]);
  await choose(".title", "Mark as done"); await b.until(`!!document.querySelector(".is-done")`); await b.go(`${s.at}/`); await b.until(`${text(".done-line")}==="2 done in Bakery"`); await b.go(`${s.at}/${O}`); await choose(".title", "Open it again"); await b.until(`!document.querySelector(".is-done")`); expect((await api(O)).design.done).toBeNull(); expect(b.errs).toEqual([]);
}, 60_000);
test.if(hasChrome)("the list of groups stays in the window, and the arrow keys go through it", async () => {
  await b.size(1200, 430); try {
    await b.go(`${s.at}/${O}`); await choose(board(`${O}/pick`)); await b.until(`document.activeElement?.matches(".menu [role=menuitem]")`); for (let i = 0; i < 5 && !(await b.js(`document.activeElement.matches("[aria-haspopup]")`)); i++) await b.key("ArrowDown");
    await b.key("ArrowRight"); await b.until(`document.activeElement?.closest(".fly")`); expect(await b.js(`[".menu",".fly"].every(s=>{const r=document.querySelector(s).getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&r.right<=innerWidth})`)).toBe(true);
    await b.key("ArrowLeft"); await b.until(`!document.querySelector(".fly")&&document.activeElement.matches("[aria-haspopup]")`); await b.key("Escape"); await b.until(`!document.querySelector(".menu")`);
  } finally { await b.size(1440, 900); } expect(b.errs).toEqual([]);
}, 30_000);
test.if(hasChrome)("pages have air around them in every window, and what comes up stays clear of the line at the bottom", async () => {
  try {
    for (const [w, h, left, air] of [[1440, 900, 288, 40], [2200, 1300, 288, 72], [820, 900, 0, 28], [390, 844, 0, 18]] as const) for (const [path, page] of [["", ".home"], [`/${O}`, ".pics"]] as const) {
      await b.size(w, h); await b.go(`${s.at}${path || "/"}`); await b.until(`!!document.querySelector("${page} .pic")`); const is = await b.js(`(r=>[r.left,innerWidth-r.right,document.documentElement.scrollWidth-innerWidth])(document.querySelector("${page}").getBoundingClientRect())`); expect([w, page, ...is]).toEqual([w, page, left + air, air, 0]);
      expect(await b.js(`Math.max(...[...document.querySelectorAll("${page} .pic")].map(e=>e.getBoundingClientRect().right))<=innerWidth-${air}+4`)).toBe(true);
    }
    for (const [w, h] of [[1440, 900], [390, 844], [360, 780]] as const) {
      await b.size(w, h); await b.go(`${s.at}/${O}`); await b.until(`!!document.querySelector(".strip")`); await b.js(`(e=>{e.className="slip";e.textContent="Moved.";document.querySelector(".corner").append(e)})(document.createElement("div"))`); expect(await b.js(`document.querySelector(".corner").getBoundingClientRect().bottom<=document.querySelector(".strip").getBoundingClientRect().top`)).toBe(true);
      expect(await b.js(`[...document.querySelectorAll(".strip > :not(p)")].every(e=>e.getBoundingClientRect().right<=document.querySelector(".strip").getBoundingClientRect().right+.5)`)).toBe(true);
    }
  } finally { await b.size(1440, 900); } expect(b.errs).toEqual([]);
}, 40_000);
test.if(hasChrome)("a picture never repeats the name of its design, and never loses its own", async () => {
  await draw("Till", "Where you pay.", ["Till · Phone", "Till · Dark"]); await draw("Basket", "What you picked.", ["Basket"]);
  await b.go(`${s.at}/`); const names = (d: string) => all(`.feature:has([href="/bakery/${d}"]) .pic em`); await b.until(`document.querySelectorAll('.pic[href^="/bakery/till/"],.pic[href^="/bakery/basket/"]').length===3`); expect(await names("till")).toEqual(["Phone", "Dark"]); expect(await names("basket")).toEqual(["Basket"]); expect(b.errs).toEqual([]);
}, 40_000);
test.if(hasChrome)("the sidebar shows whose agent it is by its logo, open and closed, and in the list of agents", async () => {
  const other = await new Agent(s.at, "codex-mcp-client").join(); await other.call("open", { dir: dir(), design: "bakery/order-page" }); const logos = (sel: string) => b.js(`document.querySelectorAll(${JSON.stringify(sel + " svg.maker")}).length`);
  await b.go(`${s.at}/${O}`); await b.until(`!!document.querySelector(".crew .n")`); await b.until(`document.querySelectorAll(".crew svg.maker").length===2`); expect(await b.js(text(".crew .n"))).toBe("Codex, Claude Code"); await click(".crew"); await b.until(`!!document.querySelector(".crew-all")`); expect(await logos(".crew-all")).toBe(2);
  await b.key("Escape"); await b.key("s"); await b.until(`document.querySelectorAll(".rail svg.maker").length===2`); await b.key("s"); expect(b.errs).toEqual([]);
}, 30_000);
