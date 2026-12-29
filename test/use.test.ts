/** Using a board and commenting on what was opened in it, in a real Chrome with real clicks and keys. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { browser, hasChrome } from "./browser";
import { Agent, Service } from "./helper";
import { menu, pay } from "./loaf";

let s: Service, a: Agent, b: Awaited<ReturnType<typeof browser>>;
beforeAll(async () => { if (!hasChrome) return; [s, b] = await Promise.all([Service.start(), browser()]); a = await new Agent(s.at).join(); await b.size(1440, 900); }, 30_000);
afterAll(async () => { await Promise.all([s?.end(), b?.end()]); });

const shots = process.env.TACKBOARD_SHOTS, shot = (n: string) => shots ? b.shot(join(shots, `${n}.png`)) : null;
let made = 0;
/** The page listens for keys once it was painted. */
const settled = () => b.js(`document.activeElement.blur(),new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(ok,50))))`);
/** A new design with both boards, open in the browser. */
async function start(board = "menu") {
  const name = `Order page ${++made}`, ref = `loaf/order-page-${made}`, dir = join(s.home, "work", "loaf"); mkdirSync(dir, { recursive: true }); await a.call("open", { dir, design: name });
  await write(ref, "Menu", menu()); await write(ref, "Pay", pay); await b.go(`${s.at}/${ref}/${board}`); await b.until(`!!document.querySelector(".stage iframe")`); await settled(); return ref;
}
const write = async (ref: string, name: string, html: string, base?: number) => { const r = await a.call("write", { design: ref, board: base ? name.toLowerCase() : name, html, width: 1000, height: 640, base }); if (r.error) throw new Error(r.text); };
const text = (sel: string) => b.js(`document.querySelector(${JSON.stringify(sel)})?.innerText??""`) as Promise<string>;
/** Until a click gets there: Chrome sends it to another process, which takes a frame or two after the page changed. */
const inUse = async () => { await b.until(`!!document.querySelector(".run.can")`); await b.js(`new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(ok,50))))`); };
/** Where something on the board is on the screen, measured on the plain drawing with `find` on what was opened. */
const at = async (x: number, y: number) => { const r = await b.js(`(r=>({x:r.x,y:r.y,k:r.width/1000}))(document.querySelector(".stage").getBoundingClientRect())`); return [r.x + x * r.k, r.y + y * r.k] as const; };
const click = async (x: number, y: number) => { await b.mouse(...await at(x, y)); await Bun.sleep(60); };
const ADD = [461, 137] as const, BASKET = [922, 54] as const, RYE = [459, 196] as const, SUM = [760, 168] as const, LINE = [750, 205] as const, PAY = [756, 235] as const, ABOUT = [64, 321] as const;
const held = `[...document.querySelectorAll('.stage iframe:not(.run)')].filter(f=>f.style.visibility==="visible").pop()?.contentDocument`;
const comment = async (ref: string) => (await (await fetch(`${s.at}/api/design?ref=${ref}`)).json() as any).comments[0];

test.if(hasChrome)("a board opens for commenting; in use, clicks go to the design, and C comments on what was opened", async () => {
  const ref = await start(); expect(await text(".strip .do")).toContain("Use"); expect(await b.js(`!document.querySelector(".run")`)).toBe(true);
  await b.key("u"); await inUse(); expect(await text(".strip p")).toBe("Clicks go to the design"); expect(await text(".again")).toBe("");
  for (let i = 0; i < 3; i++) await click(...ADD); await click(...BASKET); await b.until(`!!document.querySelector(".again")`); await shot("use");
  await b.move(...await at(...SUM)); await b.key("c"); await b.until(`!!document.querySelector(".pop")`);
  expect(await text(".pop .after")).toBe("After clicking Add three times, then Basket"); expect(await b.js(`${held}.getElementById("sum").innerText`)).toBe("3 × Country sourdough"); expect(await text(".pop .top")).toContain("3 × Country sourdough"); expect(await text(".strip p")).toBe("The board holds still while you comment"); await Bun.sleep(100); await shot("use-comment");
  // Back to using, where it was.
  await b.key("Escape"); await inUse(); expect(await b.js(`!document.querySelector(".pop")`)).toBe(true); await click(...ADD); await b.move(...await at(...SUM)); await b.key("c"); await b.until(`!!document.querySelector(".pop")`); expect(await text(".pop .after")).toContain("Add three times, then Basket, then Add");
  await b.type("Let me leave a note for the baker"); await b.key("Enter", 4); await b.until(`!document.querySelector(".pop")`); await b.until(`document.querySelector(".corner").innerText.includes("Sent 1 comment to")`); const c = await comment(ref); expect(c.trail.steps.map((x: any) => x.name)).toEqual(["Add", "Add", "Add", "Basket", "Add"]); expect(c.label).toContain("Nothing yet");
  const told = (await a.call("comments", {})).text; expect(told).toContain("After clicking Add three times, then Basket, then Add"); expect(told).toContain("canvas_look these steps");
  expect(b.errs).toEqual([]);
}, 40_000);

test.if(hasChrome)("what a script made can be commented on, and the agent is told what it is", async () => {
  const ref = await start(); await b.key("u"); await inUse(); await click(...ADD); await click(...BASKET); await b.move(...await at(...LINE)); await b.key("c"); await b.until(`!!document.querySelector(".pop")`); expect(await text(".pop .top")).toContain("Loaf 1");
  await b.type("Show the price"); await b.key("Enter", 4); await b.until(`!document.querySelector(".pop")`); await b.until(`document.querySelector(".corner").innerText.includes("Sent 1 comment to")`); const c = await comment(ref); expect(c.trail.inside).toBe("0"); expect((await a.call("comments", {})).text).toContain("<li>Loaf 1</li>");
}, 30_000);

test.if(hasChrome)("a link opens another board with the switch still on, Back returns, and Start over goes to where you began", async () => {
  const ref = await start(); await b.key("u"); await inUse(); await click(...BASKET); await click(PAY[0], PAY[1] - 22); await b.until(`location.pathname.endsWith("/pay")`); await inUse();
  expect(await text(".strip p")).toBe("From Menu"); await shot("use-next"); await b.js(`document.querySelector(".again").click()`); await b.until(`location.pathname==="/${ref}/menu"`); await inUse(); await b.until(`!document.querySelector(".again")`);
  await click(...BASKET); await click(PAY[0], PAY[1] - 22); await b.until(`location.pathname.endsWith("/pay")`); await b.js(`history.back()`); await b.until(`location.pathname.endsWith("/menu")`);
}, 30_000);

test.if(hasChrome)("a click on something that does nothing says so, and C asks for it", async () => {
  await start(); await b.key("u"); await inUse(); await click(...RYE); await b.until(`!!document.querySelector(".dead")`); expect(await text(".dead")).toContain("Nothing happens here yet"); expect(await b.js(`document.querySelectorAll(".works").length`)).toBe(3); expect(await b.js(`!document.querySelector(".again")`)).toBe(true); await shot("use-nothing");
  await b.key("c"); await b.until(`!!document.querySelector(".pop")`); expect(await text(".pop .top")).toContain("Sold out"); expect(await b.js(`document.querySelector(".pop textarea").placeholder`)).toBe("What should happen?");
  // A link that leaves the design isn't followed.
  await b.key("Escape"); await inUse(); await click(...ABOUT); await b.until(`!!document.querySelector(".dead")`); expect(await text(".dead")).toBe("This leads to example.com, outside the design");
  // Esc stops using; the next one goes up.
  await b.key("Escape"); await b.until(`!document.querySelector(".run.can")`); expect(await b.js(`location.pathname.endsWith("/menu")`)).toBe(true); await Bun.sleep(150); await b.key("Escape"); await b.until(`!location.pathname.endsWith("/menu")`);
}, 30_000);

test.if(hasChrome)("a change shows where the comment was made, before and after, and says when a step no longer works", async () => {
  const ref = await start(); await b.key("u"); await inUse(); for (let i = 0; i < 2; i++) await click(...ADD); await click(...BASKET); await b.move(...await at(...SUM)); await b.key("c"); await b.until(`!!document.querySelector(".pop")`); await b.type("Add a note field"); await b.key("Enter", 4); await b.until(`!document.querySelector(".pop")`); await b.until(`document.querySelector(".corner").innerText.includes("Sent 1 comment to")`);
  const c = await comment(ref); await a.call("comments", {}); const read = (await a.call("read", { board: `${ref}/menu` })).text, id = /id="lines"[^>]*data-id="(e\d+)"|data-id="(e\d+)"[^>]*id="lines"/.exec(read)!; const r = await a.call("edit", { board: `${ref}/menu`, base: 1, edits: [{ el: id[1] ?? id[2], before: `<label id="note">Note for the baker <input></label>` }] }); if (r.error) throw new Error(r.text);
  const done = await a.call("answer", { comment: `${ref}#c${c.n}`, state: "done", text: "Added it." }); if (done.error) throw new Error(done.text);
  await b.go(`${s.at}/${ref}/menu`); await b.until(`${held}?.getElementById("note")&&!${held}.getElementById("panel").hidden`); expect(await b.js(`${held}.getElementById("sum").innerText`)).toBe("2 × Country sourdough"); await b.until(`!!document.querySelector(".mark.mine")`); expect(await text("article .after")).toBe("After clicking Add twice, then Basket"); await Bun.sleep(100); await shot("change");
  await settled(); await b.key("b"); await b.until(`(d=>d&&!d.getElementById("note")&&!d.getElementById("panel").hidden)([...document.querySelectorAll('.before iframe:not(.run)')].pop()?.contentDocument)`);
  await b.key("u"); await inUse(); expect(await b.js(`!document.querySelector(".before")`)).toBe(true); await b.key("Escape"); await b.until(`!document.querySelector(".run.can")`); // What was there before doesn't cover the board in use.
  await write(ref, "Menu", menu({ note: true, add: false }), 2); await b.until(`document.querySelector(".strip p").innerText.includes("only the first 0 of 3 steps still work")`);
}, 40_000);

test.if(hasChrome)("fields, ticks, a modal and a picture from this Mac hold still as they were, and come back after a reload", async () => {
  const ref = await start(), logo = join(s.home, "logo.png"); await Bun.write(logo, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));
  await write(ref, "Form", `<style>body{margin:0;font:16px system-ui}label,select,input{position:absolute;left:20px}</style><img src="${logo}" width="20" height="20" alt="Logo" style="position:absolute;right:20px;top:20px"><input id="who" aria-label="Your name" style="top:20px;width:200px;height:30px"><label style="top:70px"><input type="checkbox" id="gift" style="position:static"> A gift</label><button id="ask" style="position:absolute;left:20px;top:110px;width:100px;height:30px">Order</button><dialog id="sure" style="width:300px;height:160px"><p id="q"></p><button id="yes">Yes</button></dialog><script>ask.onclick=()=>{q.textContent="Order for "+who.value+(gift.checked?", as a gift":"")+"?";sure.showModal()}</script>`);
  await b.go(`${s.at}/${ref}/form`); await b.until(`!!document.querySelector(".stage iframe")`); await settled(); await b.key("u"); await inUse(); await click(100, 35); await b.type("Robin"); await click(60, 80); await click(70, 125); await b.move(...await at(410, 265)); await b.key("c"); await b.until(`!!document.querySelector(".pop")`);
  const look = `(d=>d?.getElementById("sure")?.open&&[d.getElementById("who").value,d.getElementById("gift").checked,d.getElementById("q").innerText,d.querySelector("img").naturalWidth,Math.round(d.getElementById("sure").getBoundingClientRect().x)].join("|"))(${held})`, was = await b.until(look); expect(was).toMatch(/^Robin\|true\|Order for Robin, as a gift\?\|1\|3\d\d$/); expect(await text(".pop .top")).toContain("Order for Robin");
  await b.type("Say what it costs"); await b.until(`Object.values(localStorage).some(x=>x.includes("Say what it costs"))`); await shot("modal"); await b.go(`${s.at}/${ref}/form`); expect(await b.until(look)).toBe(was); await b.until(`!!document.querySelector(".pop")`); expect(await b.js(`document.querySelector(".pop textarea").value`)).toBe("Say what it costs");
  await b.until(`!!document.querySelector(".mark.mine")`); expect(b.errs).toEqual([]);
}, 30_000);

test("an agent can use its own board, and hears what went wrong", async () => {
  const x = s ?? await Service.start(), ag = a ?? await new Agent(x.at).join(), dir = join(x.home, "work", "loaf"); mkdirSync(dir, { recursive: true }); await ag.call("open", { dir, design: "Tried" });
  const html = `<button data-id="b1" id="b">Open</button><input data-id="f1"><p data-id="p1" hidden>Hello</p><div hidden data-id="s1"><script>const p=document.querySelector("p");b.onclick=()=>{p.hidden=false};document.querySelector("input").oninput=e=>{p.textContent=e.target.value};setTimeout(()=>nope(),0);fetch("https://example.com").catch(()=>{})</script></div>`;
  await ag.call("write", { design: "loaf/tried", board: "one", html, width: 400, height: 300 }); const look = (steps: unknown[], el?: string) => ag.call("look", { board: "loaf/tried/one", steps, el });
  if (!hasChrome) return;
  const [ok, short, bad, two] = await Promise.all([look([{ click: "b1" }, { type: "f1", text: "Robin" }], "p1"), look([{ click: "p1" }, { click: "b1" }]), look([{ press: "b1" }]), look([{ click: "b1", type: "f1" }])]);
  expect(ok.text).toContain("All 2 steps worked."); expect(ok.text).toContain("nope is not defined"); expect(ok.text).toContain("Blocked, since a board has no network while it is used: https://example.com"); expect(ok.image).toBeTruthy(); expect(ok.error).toBe(false);
  expect(short.text).toContain("It stopped after 0 of 2 steps: p1 isn't there or can't be seen then."); expect(bad.error).toBe(true); expect(two.text).toContain("isn't one Tackboard knows");
}, 30_000);
