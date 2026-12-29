/** What you haven't seen is blue: a label on what you never opened, a dot on what changed, in the list and above the pictures. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { browser, hasChrome } from "./browser";
import { Agent, Service } from "./helper";
import { menu, pay } from "./loaf";

let s: Service, b: Awaited<ReturnType<typeof browser>>, claude: Agent;
beforeAll(async () => { if (!hasChrome) return; [s, b] = await Promise.all([Service.start(), browser()]); mkdirSync(join(s.home, "bakery")); claude = await new Agent(s.at).join(); await b.size(1440, 900); }, 30_000);
afterAll(async () => { await Promise.all([b?.end(), s?.end()]); });
const call = async (name: string, x: object) => { const r = await claude.call(name, x); if (r.error) throw new Error(r.text); return r.text; }, post = (p: string, x: object) => fetch(`${s.at}/api/${p}`, { method: "POST", body: JSON.stringify(x) }).then(async r => { if (!r.ok) throw new Error(await r.text()); });
const view = async (ref: string) => (await fetch(`${s.at}/api/design?ref=${ref}`)).json() as any, open = (design: string) => call("open", { dir: join(s.home, "bakery"), design });
const draw = (ref: string, name: string, html: string, width = 1000, base?: number) => call("write", { design: ref, board: name.toLowerCase(), name, html, width, height: 640, ...(base ? { base } : {}) });
/** As if everything had been drawn a while ago, so nobody is drawing. */
const later = () => { const db = new Database(join(s.home, "boards.db")); db.exec("pragma busy_timeout=2000; update rev set at=at-60000"); db.close(); };
const line = (sel: string) => `(document.querySelector(${JSON.stringify(sel)})?.innerText??"").replace(/\\s+/g," ").trim()`, row = (href: string) => line(`.row[href="/${href}"]`), pic = (href: string) => line(`.pic[href="/${href}"] .line`);
/** The colour of the mark, as the page has it in this theme. */
const blue = (sel: string) => b.js(`(c=>{const p=document.createElement("i");p.style.background="var(--new)";document.body.append(p);const n=getComputedStyle(p).backgroundColor;p.remove();return c===n})(getComputedStyle(document.querySelector(${JSON.stringify(sel)})).backgroundColor)`);

test.if(hasChrome)("a new design, new boards and changed ones are blue wherever they are listed, until you open them", async () => {
  const ref = "bakery/order-page"; await open("Order page"); await draw(ref, "Menu", menu()); await draw(ref, "Phone", menu(), 200); await draw(ref, "Pay", pay); for (const x of (await view(ref)).boards) await post("seen", { board: x.id, rev: 1 });
  await draw(ref, "Phone", menu().replace("Loaf", "Warm"), 200, 1); await draw(ref, "Menu", menu().replace("Loaf", "Warm"), 1000, 1); await draw(ref, "Basket", pay);
  // A question on the design doesn't hide that something is new on it.
  await post("comment", { board: `${ref}/pay`, rect: { x: 0, y: 0, w: 90, h: 60 }, text: "Shorter", to: (await view(ref)).sessions[0].id, send: true }); await call("comments", {}); await call("answer", { comment: `${ref}#c1`, state: "question", text: "For everyone?" });
  await open("Gift cards"); await draw("bakery/gift-cards", "Card", pay); later();

  // Each design shows its boards. The pictures are as wide as they should be, and each says what it is.
  await b.go(`${s.at}/`); await b.until(`document.querySelectorAll(".pic").length===5`); expect(await b.js(row(ref))).toBe("Order page 1 new 1"); expect(await b.js(row("bakery/gift-cards"))).toBe("Gift cards New"); expect(await b.js(`document.querySelector('.row[href="/${ref}"] .newer').title`)).toBe("1 new, 2 updated");
  expect(await b.js(line(`.feature:has(h2 [href="/bakery/gift-cards"]) .now`))).toStartWith("New"); expect(await b.js(pic("bakery/gift-cards/card"))).toBe("Card"); expect(await b.js(pic(`${ref}/basket`))).toEndWith("New"); expect(await b.js(`document.querySelector('.pic[href="/${ref}/menu"] img').getBoundingClientRect().width>100`)).toBe(true);
  for (const d of ["Hours", "Ovens"]) { await open(d); await draw(`bakery/${d.toLowerCase()}`, "One", pay); } later(); await b.until(`document.querySelectorAll(".feature").length===4`);
  for (const value of ["light", "dark"]) { await b.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value }] }); expect(await blue(".list .newer")).toBe(true); expect(await blue(".feature .newer")).toBe(true); } await b.cdp("Emulation.setEmulatedMedia", { features: [] });

  await b.go(`${s.at}/${ref}`); await b.until(`document.querySelectorAll(".pic").length===4`); expect([await b.js(row(`${ref}/basket`)), await b.js(row(`${ref}/menu`)), await b.js(pic(`${ref}/basket`)), await b.js(pic(`${ref}/menu`))]).toEqual(["Basket New", "Menu Updated", "Basket New", "Menu Updated"]);
  // No room for the word above a narrow picture: the dot is there, and pointing at it says the word.
  expect(await b.js(`(f=>[f.title,f.querySelector("span").getBoundingClientRect().width<=1,f.querySelector("i").getBoundingClientRect().width])(document.querySelector('.pic[href="/${ref}/phone"] .fresh'))`)).toEqual(["Updated", true, 9]);

  // Opening a new board takes the label away. One that changed goes on saying so while the page tells what.
  await b.js(`document.querySelector('.row[href="/${ref}/basket"]').click()`); await b.until(`${row(`${ref}/basket`)}==="Basket"`); await b.js(`document.querySelector('.row[href="/${ref}/menu"]').click()`); await b.until(`document.querySelectorAll(".diffs li").length>0`);
  await b.until(`fetch("/api/design?ref=${ref}").then(r=>r.json()).then(d=>d.boards.find(x=>x.slug==="menu").seen===2)`); await Bun.sleep(150); expect(await b.js(row(`${ref}/menu`))).toBe("Menu Updated"); await b.js(`document.querySelector('.row[href="/${ref}/pay"]').click()`); await b.until(`${row(`${ref}/menu`)}==="Menu"`); expect(b.errs).toEqual([]);
}, 40_000);
