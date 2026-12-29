/** What is said while the person isn't looking: the count on the tab, and one notification for what is new. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { type Waits, freshOf, iconOf, keyOf, noticeOf, tell, titleOf } from "../src/ui/away";
import { browser, hasChrome } from "./browser";
import { Agent, Service } from "./helper";

const w = (x: Partial<Waits> = {}): Waits => ({ ref: "bakery/order", design: "Order page", slug: "pay", name: "Pay · Desktop", kind: "asked", said: "Which one do you want?", who: "claude", sign: "c1 asked 2", ...x });
test("the tab says how many need you", () => {
  expect(titleOf(0, "Order page, Loaf")).toBe("Order page, Loaf"); expect(titleOf(2, "Order page, Loaf")).toBe("(2) Order page, Loaf");
  const icon = "data:image/svg+xml,%3Csvg%3E%3C/svg%3E"; expect(iconOf(icon, false)).toBe(icon); expect(iconOf(icon, true)).toMatch(/^data:image\/svg\+xml,%3Csvg%3E%3Ccircle .*ff6235.*%3C\/svg%3E$/);
});
test("a notification says which agent, which board and its own words, and several are one", () => {
  expect(noticeOf([])).toBeNull(); expect(noticeOf([w()])).toEqual({ ref: "bakery/order", board: "pay", title: "Claude Code asks about Pay, Desktop", body: "Which one do you want?" });
  expect((["done", "same", "pick", "built"] as const).map(kind => noticeOf([w({ kind })])!.title)).toEqual(["Pay, Desktop is changed", "Claude Code answered about Pay, Desktop", "Two versions of Pay, Desktop", "Pay, Desktop is built"]);
  expect(noticeOf([w({ kind: "pick", said: null })])!.body).toBe("Two agents changed the same part. Choose one."); expect(noticeOf([w({ said: null, who: null })])).toMatchObject({ title: "An agent asks about Pay, Desktop", body: "Order page" });
  expect(noticeOf([w(), w({ slug: "menu", name: "Menu" })])).toEqual({ ref: "bakery/order", board: "pay", title: "2 boards need you", body: "Pay, Desktop; Menu" }); expect(noticeOf([w(), w({ ref: "bakery/till", design: "Till" })])!.body).toBe("Order page, Till");
});
test("each thing is told once, and the same board again when there is something new on it", () => {
  const told = tell([], [w()]); expect(told).toEqual([keyOf(w())]); expect(freshOf([w()], told)).toEqual([]); expect(freshOf([w({ sign: "c1 asked 4" }), w({ slug: "menu" })], told)).toHaveLength(2);
  expect(tell(told, [w()])).toEqual(told); expect(tell(told, [])).toEqual(told); expect(tell(Array.from({ length: 400 }, (_, i) => `x${i}`), [w()])).toHaveLength(300);
});

let s: Service, b: Awaited<ReturnType<typeof browser>>, claude: Agent, work = "";
beforeAll(async () => {
  if (!hasChrome) return; [s, b] = await Promise.all([Service.start(), browser()]); work = join(s.home, "bakery"); mkdirSync(work); claude = await new Agent(s.at).join(); await b.size(1440, 900);
  // The real one needs a person to allow it, and shows outside of the page.
  await b.cdp("Page.addScriptToEvaluateOnNewDocument", { source: `window.away=false;Object.defineProperty(document,"visibilityState",{get:()=>window.away?"hidden":"visible"});window.sent=[];window.asked=0;window.Notification=class{constructor(t,o){this.title=t;this.body=o.body;window.sent.push(this)}close(){this.closed=true}static get permission(){return localStorage.may??"default"}static async requestPermission(){window.asked++;if(Notification.permission==="default")localStorage.may=window.answer??"granted";return Notification.permission}}` });
}, 30_000);
afterAll(async () => { await b?.end(); await s?.end(); });
const call = async (name: string, x: object) => { const r = await claude.call(name, x); if (r.error) throw new Error(r.text); return r.text; }, ref = "bakery/order-page";
const post = async (p: string, x: object) => { const r = await fetch(`${s.at}/api/${p}`, { method: "POST", body: JSON.stringify(x) }); if (!r.ok) throw new Error(await r.text()); return r.json().catch(() => null); };
const away = (is: boolean) => b.js(`window.away=${is};document.dispatchEvent(new Event("visibilitychange"))`), sent = () => b.js(`window.sent.map(n=>n.title)`), press = (t: string) => b.js(`[...document.querySelectorAll("button")].find(x=>x.innerText.trim().startsWith(${JSON.stringify(t)})).click()`);

test.if(hasChrome)("after the first comment you are asked once, and are told when an agent needs you and you are elsewhere", async () => {
  await call("open", { dir: work, design: "Order page" }); for (const x of ["Menu", "Pay"]) await call("write", { design: ref, board: x.toLowerCase(), name: x, width: 1000, height: 600, html: `<main><h1>${x}</h1></main>` });
  await b.go(`${s.at}/${ref}/menu`); await b.until(`document.title==="Order page, Bakery"||document.title==="Order page, bakery"`); await Bun.sleep(300); expect(await b.js(`window.asked`)).toBe(0); expect(await b.js(`document.querySelector(".corner").innerText`)).toBe("");
  await b.until(`!!document.querySelector(".stage>iframe")?.contentDocument?.querySelector("h1")`); await b.key("c"); await b.until(`!!document.querySelector(".pop textarea")`); await b.js(`document.querySelector(".pop textarea").focus()`); await b.type("Bigger"); await b.key("Enter"); await b.until(`!document.querySelector(".pop")`); await Bun.sleep(200); expect(await b.js(`document.querySelector(".corner").innerText`)).toBe(""); await b.key("Enter", 4);
  await b.until(`document.querySelector(".corner").innerText.includes("Want a notification when Claude Code has done this, or needs you?")`); await press("Notify me"); await b.until(`document.querySelector(".corner").innerText.includes("You’ll get a notification")`); expect(await b.js(`window.asked`)).toBe(1);
  // While you look, the tab counts and nothing else is said. What you saw isn't told later either.
  await call("comments", {}); await call("write", { design: ref, board: "menu", html: "<main><h1 style='font-size:60px'>Menu</h1></main>", base: 1 }); await call("answer", { comment: `${ref}#c1`, state: "done", text: "The title is bigger now." });
  await b.until(`document.title.startsWith("(1) Order page")`); expect(await b.js(`document.querySelector('link[rel="icon"]').href.includes("circle")`)).toBe(true); await away(true); await Bun.sleep(1900); expect(await sent()).toEqual([]);
  // A question comes while you are away. A new board stays quiet.
  const id = (await (await fetch(`${s.at}/api/design?ref=${ref}`)).json() as any).sessions[0].id; await post("comment", { board: `${ref}/pay`, rect: { x: 0, y: 0, w: 50, h: 50 }, text: "Skip the name", to: id, send: true }); await call("comments", {}); await call("write", { design: ref, board: "thanks", html: "<p>Thanks</p>" });
  await call("answer", { comment: `${ref}#c2`, state: "question", text: "For everyone?", options: ["Yes", "No"] }); await b.until(`window.sent.length===1`); expect(await b.js(`[window.sent[0].title,window.sent[0].body]`)).toEqual(["Claude Code asks about Pay", "For everyone?"]); expect(await b.js(`document.title`)).toStartWith("(2) ");
  await b.js(`window.sent[0].onclick()`); await b.until(`location.pathname==="/${ref}/pay"`); await away(false); await Bun.sleep(100); await away(true); await Bun.sleep(1800); expect(await sent()).toHaveLength(1);
  // The switch is with the agents, and off is off.
  await away(false); await b.js(`document.querySelector(".crew").click()`); await b.until(`document.querySelector(".switch")?.getAttribute("aria-checked")==="true"`); await b.js(`document.querySelector(".switch").click()`); await b.until(`document.querySelector(".switch").getAttribute("aria-checked")==="false"`); await b.key("Escape");
  await away(true); await post("reply", { id: (await (await fetch(`${s.at}/api/design?ref=${ref}`)).json() as any).comments.find((c: any) => c.n === 2).id, text: "Yes" }); await call("comments", {}); await call("answer", { comment: `${ref}#c2`, state: "done", text: "Skipped." }); await Bun.sleep(1900); expect(await sent()).toHaveLength(1);
  // On the first page the tab counts too.
  await away(false); await b.go(`${s.at}/`); await b.until(`document.title==="(2) Tackboard"`); expect(b.errs).toEqual([]);
}, 60_000);
