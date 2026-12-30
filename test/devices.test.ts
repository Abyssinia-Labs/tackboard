/** The window for your other devices with two real Macs, in a real browser. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { browser, hasChrome } from "./browser";
import { Air, type Home, Homes } from "./pair";
import { until } from "./relay";

setDefaultTimeout(25_000);
type B = Awaited<ReturnType<typeof browser>>; let h: Homes, a: Home, z: Home, b: B, c: B; const shots = process.env.TACKBOARD_SHOTS, shot = async (b: B, n: string) => { if (shots) for (const value of ["dark", "light"]) { await b.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value }] }); await b.shot(join(shots, `${n}${value === "dark" ? "-dark" : ""}.png`)); } };
const APP = `window.asked=[];window.webkit={messageHandlers:{tackboard:{postMessage:async m=>{asked.push(m);if(m.prefs)return{stay:true,others:false,blocked:false,notify:true,muted:false,updates:true}}}}};new MutationObserver((_,o)=>{if(document.documentElement){document.documentElement.classList.add("app");o.disconnect()}}).observe(document,{childList:true})`;
beforeAll(async () => { if (!hasChrome) return; [h, b, c] = await Promise.all([Homes.up("Studio Mac", "MacBook Air"), browser(), browser()]); [a, z] = h.all as [Home, Home]; await a.draw(); await Promise.all([b, c].map(x => x.cdp("Page.addScriptToEvaluateOnNewDocument", { source: APP }))); }, 40_000);
afterAll(async () => { await Promise.all([h?.end(), b?.end(), c?.end()]); });
const says = (b: B, t: string) => b.until(`document.body.innerText.includes(${JSON.stringify(t)})`), has = (b: B, t: string) => b.js(`document.body.innerText.includes(${JSON.stringify(t)})`), press = async (b: B, name: string) => { await b.until(`!!(window.it=[...document.querySelectorAll("button")].find(e=>e.innerText.trim()===${JSON.stringify(name)}&&!e.disabled))`); await b.js("it.click()"); };
const open = async (b: B, m: Home, p: string, tall = 480) => { await b.size(640, tall); await b.go(`${m.s.at}/-/${p}`); }, typing = (b: B) => b.until(`document.activeElement?.ariaLabel==="The code from your other Mac"`), tiles = (b: B) => b.js(`[...document.querySelectorAll(".fours b")].map(e=>e.innerText.trim()).join(" ")`);

test.skipIf(!hasChrome)("one Mac shows a code, the other takes it, and both say who is connected", async () => {
  await open(b, a, "settings", 920); await says(b, "Use Tackboard on another Mac"); await says(b, "Only on this Mac. 1 design"); await shot(b, "settings"); await press(b, "Connect a Mac"); expect(await b.js(`asked.filter(m=>m.show).map(m=>[m.show,m.for])`)).toEqual([["devices", "mac"]]);
  await open(b, a, "devices?for=mac", 424); await press(b, "Use a code"); await says(b, "Type this on your other Mac"); await b.until(`/^\\w{4}( \\w{4}){3}$/.test([...document.querySelectorAll(".fours b")].map(e=>e.innerText.trim()).join(" "))`); await shot(b, "code"); const code = await tiles(b); expect((await a.macs()).code.text).toBe(code);
  await open(c, z, "devices?for=mac", 424); await press(c, "Use a code"); await press(c, "Type a code"); await says(c, "Type the code from your other Mac"); await typing(c); await until(async () => !(await z.macs()).code);
  // Typed, in small letters, and one letter too many.
  await c.type(code.slice(0, 11).toLowerCase().replace(" ", "-")); expect(await tiles(c)).toBe(`${code.slice(0, 11)} `); expect(await c.js(`[...document.querySelectorAll(".fours b")].findIndex(e=>e.classList.contains("at"))`)).toBe(2); await c.size(640, 386); await shot(c, "type"); expect(await c.js(`[...document.querySelectorAll("button")].find(e=>e.innerText==="Connect").disabled`)).toBe(true);
  await c.type(`${code.slice(11)}9`); expect(await tiles(c)).toBe(code); await c.key("Enter");
  await says(c, "Connected just now. Not yours? Disconnect it."); await says(b, "Connected just now. Not yours? Disconnect it."); await says(c, "Studio Mac"); await says(b, "MacBook Air"); await says(b, "Both Macs keep all your designs."); expect((await a.macs()).joined).toBeNull(); await h.level();
  await open(b, a, "settings", 920); await says(b, "The same boards. Here now"); await says(b, "On this Mac and MacBook Air. 1 design"); await shot(b, "settings-later"); expect([...b.errs, ...c.errs]).toEqual([]);
}, 40_000);
test.skipIf(!hasChrome)("many designs show how far they are, on both", async () => {
  await z.s.kill(15); for (let i = 0; i < 4; i++) await a.draw(`Shelf ${i}`, "front", `<h1>Shelf ${i}</h1><p>${crypto.getRandomValues(new Uint8Array(90_000)).toHex()}</p>`); await open(b, a, "devices", 462); await says(b, "Another device");
  // Not all of it gets through at first, so there is something to see.
  let n = 0; h.r.tamper = f => (f.byteLength > 20_000 && ++n > 4 ? [] : [f]); await z.s.up(); await b.until(`/Sending your designs, \\d of \\d\\. Go on working\\./.test(document.body.innerText)`, 12_000); await shot(b, "sending"); h.r.tamper = null; await h.level(); await b.until(`!document.querySelector(".prog")`);
}, 40_000);
test.skipIf(!hasChrome)("a Mac that is away says when it was here, and one that is disconnected leaves both with what they have", async () => {
  await open(b, a, "devices", 462); await z.s.kill(15); await b.until(`!document.body.innerText.includes("Here now")`, 12_000); await z.s.up(); await h.level();
  await open(c, z, "devices", 462); await press(c, "Disconnect"); await says(b, "MacBook Air isn’t connected any more. The boards that are here stay"); await says(c, "Use Tackboard on another Mac"); await shot(b, "left"); expect((await z.design()).boards).toHaveLength(1);
  await b.js(`dispatchEvent(new Event("shut"))`); await b.until(`!document.body.innerText.includes("isn’t connected any more")`); expect([...b.errs, ...c.errs]).toEqual([]);
}, 40_000);
test.skipIf(!hasChrome)("a wrong code says so, and what was typed can be put right", async () => {
  await open(c, z, "devices?for=mac", 386); await press(c, "Use a code"); await press(c, "Type a code"); await typing(c); await c.type("AAAABBBBCCCCDDDD"); await press(c, "Connect"); await says(c, "No Mac shows this code. Look again, or show a new one there."); expect(await tiles(c)).toBe("AAAA BBBB CCCC DDDD"); await shot(c, "type-wrong"); await press(c, "Cancel"); await c.until(`asked.some(m=>m.close)`); expect(await has(c, "No Mac shows")).toBe(false);
}, 30_000);
/** These two come after the ones above, when both Macs are on their own again. */
test.skipIf(!hasChrome)("Macs on the same network show the same number, and both have to agree", async () => {
  await open(b, a, "devices?for=mac", 342); await says(b, "Looking for it"); await b.until(`asked.some(m=>m.near)`);
  const air = new Air([a, z]);
  try {
    await says(b, "On the same network, with Tackboard open"); await says(b, "MacBook Air"); await shot(b, "nearby"); await open(c, z, "devices", 410);
    await press(b, "Connect"); await says(b, "Now look at your MacBook Air"); await says(c, "Connect to Studio Mac?"); const num = (x: B) => x.js(`document.querySelector(".num")?.innerText.replace(/\\s+/g," ").trim()??""`), ready = (x: B) => x.until(`/^\\d{3}\\s+\\d{3}$/.test(document.querySelector(".num")?.innerText.trim()??"")`);
    await Promise.all([ready(b), ready(c)]); expect(await num(b)).toBe(await num(c)); expect(await b.js(`[...document.querySelectorAll("button")].some(e=>e.innerText.trim()==="Connect")`)).toBe(false); await b.size(640, 386); await shot(b, "compare"); await shot(c, "confirm");
    // A different number: nothing is connected, and it says so on the other Mac.
    await press(c, "It’s a different number"); await says(b, "MacBook Air isn’t connected"); await shot(b, "different"); await press(b, "Try again"); await says(b, "Which one is your other Mac?"); await press(b, "Connect"); await Promise.all([ready(b), ready(c)]);
    await press(c, "Connect"); await says(c, "Now choose Connect on Studio Mac"); await says(b, "MacBook Air agreed"); await says(b, `Does it show ${await num(b)}?`); await shot(b, "agreed"); expect((await z.macs()).macs).toEqual([]);
    await press(b, "Connect"); await says(b, "Connected just now. Not yours? Disconnect it."); await says(c, "Connected just now. Not yours? Disconnect it."); await h.level(); expect([...b.errs, ...c.errs]).toEqual([]);
  } finally { await air.end(); }
}, 40_000);
test.skipIf(!hasChrome)("the first-run page offers a Mac that has Tackboard already, and macOS saying no is explained", async () => {
  const g = await Homes.up("Studio Mac", "MacBook Air"), air = new Air(g.all);
  try {
    const n = g.all[1]!; await c.size(1040, 720); await c.go(`${n.s.at}/`); await says(c, "Studio Mac has Tackboard, too"); await says(c, "If it’s yours, bring your boards and comments here"); await c.until(`asked.some(m=>m.near)`); await Bun.sleep(400); await shot(c, "start");
    await c.js(`document.querySelector(".near-by button").click()`); await c.until(`asked.some(m=>m.show==="devices")`); await until(async () => (await n.macs()).near.step?.number, 15_000); await n.post("near-over");
    await air.end(); await n.post("near", { seen: [], blocked: true }); await open(c, n, "devices?for=mac", 342); await n.post("near", { seen: [], blocked: true }); await says(c, "Tackboard may not look for it"); await shot(c, "blocked"); await press(c, "Open Settings"); expect(await c.js(`asked.some(m=>m.show==="network")`)).toBe(true); expect(c.errs).toEqual([]);
  } finally { await air.end(); await g.end(); }
}, 40_000);
