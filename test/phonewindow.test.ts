/** Phones in the window for your other devices and in Settings, in a real browser, with the Mac app played by the test. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { browser, hasChrome } from "./browser";
import { Phone, Studio } from "./phone";
import { until } from "./relay";

setDefaultTimeout(20_000);
let x: Studio, b: Awaited<ReturnType<typeof browser>>; const shots = process.env.TACKBOARD_SHOTS, shot = (n: string) => shots ? b.shot(join(shots, `${n}.png`)) : null;
/** What the page asks of the app around it. */
const APP = `document.documentElement?.classList.add("app");window.asked=[];window.webkit={messageHandlers:{tackboard:{postMessage:async m=>{asked.push(m);if(m.prefs)return{stay:true,others:false,blocked:false,notify:true,muted:false,updates:true}}}}};new MutationObserver((_,o)=>{if(document.documentElement){document.documentElement.classList.add("app");o.disconnect()}}).observe(document,{childList:true})`;
beforeAll(async () => { if (!hasChrome) return; [x, b] = await Promise.all([Studio.up(), browser()]); await b.cdp("Page.addScriptToEvaluateOnNewDocument", { source: APP }); }, 30_000);
afterAll(async () => { await Promise.all([x?.end(), b?.end()]); });
const says = (t: string) => b.until(`document.body.innerText.includes(${JSON.stringify(t)})`), press = async (name: string) => { await b.until(`!!(window.it=[...document.querySelectorAll("button")].find(e=>e.innerText.trim()===${JSON.stringify(name)}&&!e.disabled))`); await b.js("it.click()"); }, open = async (p: string, h: number) => { await b.size(640, h); await b.go(`${x.s.at}/-/${p}`); };
/** One phone is connected, whatever happened before. */
const one = async () => { if (!(await phones()).phones.length) await x.connect(); };
const asked = (what: string) => b.js(`asked.filter(m=>${JSON.stringify(what)} in m).map(m=>m[${JSON.stringify(what)}])`) as Promise<any[]>, phones = () => x.get("phones"), codeOn = `document.querySelector(".code path")?.getAttribute("d")`;

/** The page asks for a height each time it changes, so the first ones are from before it was all there. This waits for the last. */
const tall = (from: number, to: number) => b.until(`(t=>t>=${from}&&t<${to})(asked.filter(m=>"tall" in m).pop()?.tall)`);
test.skipIf(!hasChrome)("Settings offers to connect a phone, and asks the app for the window", async () => {
  await open("settings", 1002); await says("Open your designs on your phone"); await says("Stay ready"); await shot("settings"); await tall(883, 1003); await says("Use Tackboard on another Mac"); await press("Connect a phone"); expect(await asked("for")).toEqual(["phone"]); expect((await phones()).state).toBe("off");
});
test.skipIf(!hasChrome)("from Settings it shows a code at once, and a phone that uses it takes its place", async () => {
  await open("devices?for=phone", 480); await b.until(codeOn); await says("Point your phone’s camera here"); await shot("scan"); await tall(470, 490); const url = (await phones()).code.url; x.phones.push(await Phone.with(x.r.at, url));
  await says("Connected just now. Not yours? Disconnect it."); expect(await b.js(codeOn)).toBeUndefined(); await b.size(640, 344); await shot("connected-mac"); await tall(330, 360); expect(b.errs).toEqual([]);
});
test.skipIf(!hasChrome)("the switch keeps this Mac awake, and Settings says who is connected", async () => {
  await one(); await open("devices", 480); await says("Another device"); await b.js(`document.querySelector(".tog").click()`); await until(async () => (await phones()).awake); await b.until(`document.querySelector(".tog").ariaChecked==="true"`); await b.js(`document.querySelector(".tog").click()`); await until(async () => !(await phones()).awake); await open("settings", 1002); await says("Can open your designs. Here now"); await says("Show…"); await shot("settings-later");
});
test.skipIf(!hasChrome)("another code is only made when asked for, and Cancel or closing the window ends it", async () => {
  await one(); await open("devices", 480); await says("Another device"); expect((await phones()).code).toBeNull(); await press("Connect…"); await press("Connect a phone"); await b.until(codeOn); const first = (await phones()).code.url; await press("Cancel"); await says("Another device"); expect((await phones()).code).toBeNull();
  await press("Connect…"); await press("Connect a phone"); await b.until(codeOn); expect((await phones()).code.url).not.toBe(first); await b.js(`dispatchEvent(new Event("shut"))`); await until(async () => !(await phones()).code);
});
test.skipIf(!hasChrome)("Disconnect locks the phone out at once, and the next code waits until it is asked for", async () => {
  await one(); await open("devices", 480); const p = x.phones.at(-1)!; await says("Disconnect"); await press("Disconnect"); await until(() => p.guest.line === "out"); await says("Open your designs on your phone"); expect((await phones()).code).toBeNull(); await b.js(`dispatchEvent(new CustomEvent("shown",{detail:"phone"}))`); await b.until(codeOn); await press("Cancel"); await b.until(`asked.some(m=>m.close)`); expect((await phones()).code).toBeNull();
});
test.skipIf(!hasChrome)("when the relay can't be reached it says so, and shows the code once it can", async () => {
  await x.r.stop(); await open("devices?for=phone", 480); await b.until(`document.body.innerText.includes("Our server isn’t answering")`); expect(await b.js(codeOn)).toBeUndefined(); x.r.up(); await b.until(codeOn, 12_000); await says("Point your phone’s camera here");
}, 30_000);
test.skipIf(!hasChrome)("words from a phone that have no place here any more are shown until they are seen", async () => {
  await one(); await x.a.call("open", { dir: x.dir, design: "Stall" }); await x.a.call("write", { design: "loaf/stall", board: "front", name: "Front", width: 390, height: 600, html: "<h1>Stall</h1>" }); await b.size(1200, 760); await b.go(`${x.s.at}/${x.at}`); await b.until(`!!document.querySelector(".sidebar")`);
  await x.post("archive", { ref: "loaf/stall" }); const p = x.phones.at(-1)!; for (const text of ["Rounder buns, and <b>bigger</b>", "Darker"]) await p.guest.leave({ at: Date.now(), ref: "loaf/stall", say: [{ board: "loaf/stall/front", el: "e1", text }], send: [], to: null });
  await says("A comment from iPhone on Stall"); await says("(1 of 2)"); await says("That is archived, so no agent got it."); await says("Rounder buns, and <b>bigger</b>"); await shot("no-place"); await press("Delete"); await says("Darker"); expect(await b.js(`document.body.innerText.includes("Rounder")`)).toBe(false);
  await b.go(`${x.s.at}/${x.at}`); await says("Darker"); await press("Delete"); await b.until(`!document.querySelector(".lone-words")`); expect((await phones()).unplaced).toEqual([]); expect(b.errs).toEqual([]);
});
