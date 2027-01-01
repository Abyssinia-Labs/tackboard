/** The phone's page in a real Chrome: from the code on the Mac to the design, over a relay that sees nothing. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { go } from "../src/go";
import { browser, hasChrome } from "./browser";
import { png } from "./helper";
import { menu } from "./loaf";
import { Studio } from "./phone";
import { Relay, until } from "./relay";

setDefaultTimeout(20_000);
const files = mkdtempSync(join(tmpdir(), "tackboard-go-")), shots = process.env.TACKBOARD_SHOTS; let x: Studio, b: Awaited<ReturnType<typeof browser>>, at = "", version: string | null = null;
/** As Cloudflare serves them, with the rules that were made for them. */
function serve(path: string): Response | null {
  const f = join(files, path.endsWith("/") ? `${path}index.html` : path); if (path === "/api/version" && version) return Response.json({ build: version }); if (path === "/_headers" || !existsSync(f)) return null; const h = new Headers({ "content-type": path.endsWith("/") ? "text/html" : path.endsWith(".js") ? "text/javascript" : "text/css" });
  for (const part of readFileSync(join(files, "_headers"), "utf8").split(/\n(?=\S)/)) { const [at, ...rules] = part.trim().split("\n"); if (at === path || (at!.endsWith("*") && path.startsWith(at!.slice(0, -1)))) for (const r of rules) h.append(r.trim().split(": ")[0]!, r.trim().split(": ").slice(1).join(": ")); } return new Response(readFileSync(f), { headers: h });
}
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1";
let device = ""; const passkeys = async (hasPrf: boolean) => { if (device) await b.cdp("WebAuthn.removeVirtualAuthenticator", { authenticatorId: device }); device = (await b.cdp("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true, hasPrf, isUserVerified: true, automaticPresenceSimulation: true } })).authenticatorId; };
beforeAll(async () => {
  if (!hasChrome) return; await go(files); const r = new Relay(0, serve); at = r.at.replace("127.0.0.1", "go.localhost"); [x, b] = await Promise.all([Studio.up({ TACKBOARD_GO: at }, r), browser()]); await b.size(390, 760); await b.cdp("Emulation.setUserAgentOverride", { userAgent: IPHONE }); await b.cdp("WebAuthn.enable"); await passkeys(true);
  await Bun.write(join(x.dir, "bread.png"), png(40, 30)); for (const [board, html] of [["menu", menu()], ["photo", `<h1>Bread</h1><img src="${x.dir}/bread.png"><script>document.body.innerHTML="no"</script>`]] as const) await x.a.call("write", { design: x.at, board, name: board === "menu" ? "Menu" : "Photo", width: 390, height: 600, html });
}, 30_000);
afterAll(async () => { await Promise.all([x?.end(), b?.end()]); rmSync(files, { recursive: true, force: true }); });

const shot = (n: string) => shots ? b.shot(join(shots, `${n}.png`)) : null, says = (t: string) => b.until(`document.body.innerText.includes(${JSON.stringify(t)})`), fresh = async (url: string) => { await b.cdp("Page.navigate", { url: "about:blank" }); await b.cdp("Page.navigate", { url }); };
const press = async (name: string) => { const r = await b.until(`(e=>{if(!e||e.disabled)return null;e.scrollIntoView({block:"nearest"});const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})([...document.querySelectorAll("button,a")].find(e=>e.innerText.trim().startsWith(${JSON.stringify(name)})))`); await b.js("new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)))"); await b.mouse(r.x, r.y); };
const forgets = async () => { await b.cdp("Storage.clearDataForOrigin", { origin: at, storageTypes: "all" }); }, comments = async () => (await x.get(`design?ref=${x.at}`)).comments as { id: number; state: string; msgs: { text: string }[] }[];
const connect = async () => { await fresh(await x.code()); await press("Connect"); await says("This phone is connected"); }, drawn = `[...document.querySelectorAll(".stage iframe:not(.run)")].filter(f=>f.style.visibility==="visible").pop()?.contentDocument`;
/** Writes on what is at the top of the open board. */
const write = async (text: string) => { const r = await b.until(`(r=>r&&{x:r.x+40,y:r.y+40})(document.querySelector(".stage")?.getBoundingClientRect())`); await b.until(`!!${drawn}`); await b.mouse(r.x, r.y); await b.until(`!!document.querySelector(".pop textarea")`); await b.type(text); await press("Add"); await b.until(`!document.querySelector(".pop")`); };

test.skipIf(!hasChrome)("a code connects this phone, and the code is in no address and no history", async () => {
  await fresh(await x.code()); await says("Studio Mac"); expect(await b.js("document.body.innerText")).toContain("1 design, the last one drawn just now"); expect(await b.js("location.href")).toBe(`${at}/`); await shot("on-the-phone"); await press("Connect"); await says("This phone is connected"); await shot("connected"); await says("Order page");
  expect((await x.get("phones")).phones).toMatchObject([{ here: true }]); await press("Got it"); expect(b.errs).toEqual([]);
}, 20_000);
test.skipIf(!hasChrome)("a link that opens in the browser you connected goes straight to the design, and asks nothing", async () => {
  // Everything the page asks and says from its first moment on.
  const { identifier } = await b.cdp("Page.addScriptToEvaluateOnNewDocument", { source: `window.asked=0;window.told="";for(const k of ["get","create"]){const f=CredentialsContainer.prototype[k];CredentialsContainer.prototype[k]=function(...a){window.asked++;return f.apply(this,a)}}new MutationObserver(()=>{window.told+=document.body?.innerText??""}).observe(document,{childList:true,subtree:true})` });
  await fresh(`${at}/#${x.at}/photo`); await b.until(`${drawn}?.body.innerText.includes("Bread")`); expect(await b.js("window.asked")).toBe(0); const told = await b.js("window.told"); expect(told).toContain("Photo"); for (const no of ["Is it you?", "This phone isn’t connected yet", "Connect this phone"]) expect(told).not.toContain(no);
  await b.cdp("Page.removeScriptToEvaluateOnNewDocument", { identifier });
}, 20_000);
test.skipIf(!hasChrome)("boards show as they do on the Mac: with their pictures, and without their scripts", async () => {
  await fresh(`${at}/#${x.at}/photo`); await b.until(`${drawn}?.querySelector("img")?.naturalWidth===40`); expect(await b.js(`${drawn}.body.innerText`)).toContain("Bread"); expect(await b.js(`${drawn}.querySelector("img").src`)).toStartWith("blob:");
  // Not even a script that is put in later runs there, and nothing is asked of anybody but the relay.
  expect(await b.js(`(d=>{const s=d.createElement("script");s.textContent="parent.ran=1";d.body.append(s);return window.ran??null})(${drawn})`)).toBeNull(); await shot("board");
});
test.skipIf(!hasChrome)("what is drawn on the Mac changes in front of you", async () => {
  await fresh(`${at}/#${x.at}/basket`); await b.until(`${drawn}?.body.innerText.includes("Order sourdough")`); await x.a.call("write", { design: x.at, board: "basket", name: "Basket", width: 390, height: 600, html: "<h1>Order rye</h1>", base: 1 }); await b.until(`${drawn}?.body.innerText.includes("Order rye")`);
});
test.skipIf(!hasChrome)("a board can be used, in a frame that belongs to nobody", async () => {
  await fresh(`${at}/#${x.at}/menu`); await press("Use"); await b.until(`!!document.querySelector(".run.can")`); const k = await b.js(`(r=>({x:r.x,y:r.y,k:r.width/390}))(document.querySelector(".stage").getBoundingClientRect())`), said = `new Promise(ok=>{const f=e=>{if(e.source===document.querySelector(".run").contentWindow){removeEventListener("message",f);ok(e.origin)}};addEventListener("message",f);setTimeout(()=>ok("silent"),3000)})`, from = b.js(said);
  await Bun.sleep(100); await b.mouse(k.x + 325 * k.k, k.y + 137 * k.k); expect(await from).toBe("null"); await says("Start over"); expect(await b.js(`(()=>{try{return document.querySelector(".run").contentDocument}catch{return null}})()`)).toBeNull(); await shot("use");
});
/** What stands in the line under a board: what sticks out of it or is cut off, and what it says that can be seen. */
const strip = `(()=>{const s=document.querySelector(".strip"),p=s.querySelector("p"),t=p.firstElementChild??p,box=e=>e.getBoundingClientRect(),seen=!!t.textContent&&box(t).width>0&&box(t).top<box(p).bottom-4;return{out:[...s.querySelectorAll(":scope>:not(p),button")].filter(e=>box(e).width&&(box(e).left<0||box(e).right>box(s).right+.5||box(e).right>innerWidth||e.scrollWidth>e.clientWidth+1)).map(e=>e.innerText||e.ariaLabel),cut:seen&&(box(t).right>box(p).right+.5||box(p).right>innerWidth),says:seen?t.innerText:null,keys:!!box(s.querySelector(".ask")).width}})()`;
test.skipIf(!hasChrome)("the line under a board fits on every phone, whole, and speaks of tapping", async () => {
  const thumb = async (width: number, height: number, touch: boolean) => { await b.cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: touch }); await b.cdp("Emulation.setTouchEmulationEnabled", { enabled: touch }); };
  /** Presses "Add" on the board until it reacts: its frame listens a moment after it is there. */
  const uses = async () => { for (let i = 0; i < 40 && !(await b.js(`!!document.querySelector(".strip .again")`)); i++) { const k = await b.js(`(r=>({x:r.x,y:r.y,k:r.width/390}))(document.querySelector(".stage").getBoundingClientRect())`); await b.mouse(k.x + 325 * k.k, k.y + 137 * k.k); await Bun.sleep(100); } await b.until(`!!document.querySelector(".strip .again")`); };
  await x.a.call("open", { dir: x.dir, design: "Stall" }); await x.a.call("write", { design: "loaf/stall", board: "front", name: "Front", width: 390, height: 600, html: menu() }); await Bun.write(join(x.dir, "front.png"), png(390, 600)); await x.a.call("built", { board: "loaf/stall/front", state: "built", picture: join(x.dir, "front.png"), text: "Follows the design." });
  try {
    for (const [w, touch] of [[390, true], [360, true], [390, false], [360, false]] as const) {
      const fits = async (what: string) => { const { says: _, ...l } = await b.js(strip); expect([w, touch, what, l]).toEqual([w, touch, what, { out: [], cut: false, keys: false }]); if (touch) { await shot(`strip-${w}-${what}`); expect(await b.js(`document.querySelector(".strip p").innerText`)).not.toMatch(/click/i); } };
      await thumb(w, 760, touch); await fresh(`${at}/#${x.at}/menu`); await b.until(`!!${drawn}`); await fits("comment"); if (touch) expect(await b.js(`document.querySelector(".strip p").innerText`)).toMatch(/^(Tap to comment)?$/);
      await press("Use"); await b.until(`!!document.querySelector(".run.can")`); await fits("use"); await uses(); await fits("used");
      await fresh(`${at}/#${x.at}/basket`); await b.until(`!!${drawn}`); await press("Use"); await b.until(`document.querySelector(".strip p.warns")?.innerText==="Nothing on this board reacts yet"`); await fits("nothing"); expect((await b.js(strip)).says).toBe("Nothing on this board reacts yet");
      await fresh(`${at}/#loaf/stall/front`); await b.until(`!!document.querySelector(".strip .look")`); await fits("built"); await press("Design"); await b.until(`!!${drawn}`); await shot(`strip-${w}-designed`); await fits("design");
      await press("Use"); await b.until(`!!document.querySelector(".run.can")`); await uses(); await fits("both");
    }
  } finally { await thumb(390, 760, false); await x.post("archive", { ref: "loaf/stall" }); }
}, 60_000);
test.skipIf(!hasChrome)("a comment goes to the agent as if it was written on the Mac", async () => {
  await fresh(`${at}/#${x.at}/basket`); await write("Rye first"); expect((await comments()).map(c => [c.state, c.msgs[0]!.text])).toEqual([["waiting", "Rye first"]]); await press("Send 1"); await until(async () => (await comments())[0]!.state === "sent"); expect((await x.a.call("comments", {})).text).toContain("Rye first");
}, 20_000);
test.skipIf(!hasChrome)("what a phone may not do isn't offered", async () => {
  await fresh(`${at}/#${x.at}`); await says("Order page"); await b.until(`!!document.querySelector("iframe,img")`); const all = await b.js(`[...document.querySelectorAll("button,a")].map(e=>e.innerText+" "+(e.ariaLabel??"")).join("|")`) as string; for (const no of ["Archive", "Rename", "Settings", "Export", "Keep", "Merged", "Build"]) expect(all).not.toContain(no);
});
test.skipIf(!hasChrome)("another app on the phone asks once for the passkey, and opens the design from the link", async () => {
  await b.cdp("Page.navigate", { url: "about:blank" }); await forgets(); await fresh(`${at}/#${x.at}/photo`); await says("and the design opens"); await shot("first-time"); await press("This phone isn’t connected yet"); await says("Connect this phone to it once"); await shot("not-connected"); await fresh(`${at}/#${x.at}/photo`); await press("Continue"); await b.until(`${drawn}?.body.innerText.includes("Bread")`);
  expect((await x.get("phones")).phones).toHaveLength(1);
}, 20_000);
/** What the note about the Mac lies over: the board, what is said about it, or the line at the bottom. */
const apart = `(()=>{const n=document.querySelector(".slip.far").getBoundingClientRect();return[...document.querySelectorAll(".stage,.under,.bar")].filter(e=>{const r=e.getBoundingClientRect();return r.height&&r.top<n.bottom&&r.bottom>n.top&&r.left<n.right&&r.right>n.left}).map(e=>e.className)})()`;
test.skipIf(!hasChrome)("while the Mac is asleep you can write and send, and it gets there once", async () => {
  await fresh(`${at}/#${x.at}/basket`); await b.until(`!!${drawn}`); const had = (await comments()).length; process.kill(x.s.proc.pid, "SIGSTOP");
  try { await x.r.later(80_000); x.r.cut(); await says("Studio Mac fell asleep"); await shot("asleep-quiet"); expect(await b.js(apart)).toEqual([]); const top = () => b.js(`document.querySelector(".stage").getBoundingClientRect().top`), before = await top(), spot = await b.until(`(r=>r&&{x:r.x+40,y:r.y+40})(document.querySelector(".stage")?.getBoundingClientRect())`);
    // The board stays where it is while you write.
    await b.mouse(spot.x, spot.y); await b.until(`!!document.querySelector(".pop textarea")`); await b.type("Buns, too"); await b.until(`!document.querySelector(".pop .main").disabled`); expect(await top()).toBe(before); await press("Add"); await b.until(`!document.querySelector(".pop")`); await says("Send 1 comment"); await shot("asleep-later");
    // That one lies over the board, and the page can be scrolled out from under it.
    await b.js("scrollTo(0,1e6)"); await b.js("new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)))"); expect(await b.js(apart)).toEqual([]); await shot("asleep-scrolled"); await b.js("scrollTo(0,0)"); await press("Send 1 comment"); await says("Your comments are on their way"); } finally { process.kill(x.s.proc.pid, "SIGCONT"); }
  await until(async () => (await comments()).length > had, 9000); await b.until(`!document.body.innerText.includes("fell asleep")`); const got = (await comments()).slice(had); expect(got.map(c => [c.state, c.msgs[0]!.text])).toEqual([["sent", "Buns, too"]]); await Bun.sleep(900); expect(await comments()).toHaveLength(had + 1);
}, 30_000);
test.skipIf(!hasChrome)("what is too long to send is refused in words while the Mac is asleep too, and stays where it was written", async () => {
  await fresh(`${at}/#${x.at}/basket`); await b.until(`!!${drawn}`); const had = (await comments()).length; process.kill(x.s.proc.pid, "SIGSTOP");
  try { await x.r.later(80_000); x.r.cut(); await says("Studio Mac fell asleep"); const spot = await b.until(`(r=>r&&{x:r.x+40,y:r.y+40})(document.querySelector(".stage")?.getBoundingClientRect())`); await b.mouse(spot.x, spot.y); await b.until(`!!document.querySelector(".pop textarea")`);
    const puts = (text: string) => b.js(`(t=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(t,${text});t.dispatchEvent(new Event("input",{bubbles:true}))})(document.querySelector(".pop textarea"))`); await puts(`"Buns ".repeat(30000)`); await press("Add"); await says("That is too long to send"); await shot("asleep-too-long"); expect(await b.js(`document.querySelector(".pop textarea").value.length`)).toBe(150_000); await puts(`""`); await b.js(`document.querySelector(".pop [aria-label^=Close]").click()`); await b.until(`!document.querySelector(".pop")`);
  } finally { process.kill(x.s.proc.pid, "SIGCONT"); } await b.until(`!document.body.innerText.includes("fell asleep")`, 12_000); expect(await comments()).toHaveLength(had);
}, 30_000);
/** Notes from now on how often these words stand under the board, each time the page is different: [when, how often, "On its way"]. */
const counts = (text: string) => b.js(`(()=>{const t=${JSON.stringify(text)},look=()=>{const w=[...document.querySelectorAll(".under .word")].filter(e=>e.innerText.includes(t)),now=[w.length,w.some(e=>e.innerText.includes("On its way"))],l=seen.at(-1);if(!l||l[1]!==now[0]||l[2]!==now[1])seen.push([Math.round(performance.now()-t0),...now])},t0=performance.now();window.seen=[];window.watching?.disconnect();window.watching=new MutationObserver(look);watching.observe(document.body,{childList:true,subtree:true,characterData:true});look()})()`), counted = () => b.js("seen") as Promise<[number, number, boolean][]>;
const word = (text: string) => `[...document.querySelectorAll(".under .word")].find(e=>e.innerText.includes(${JSON.stringify(text)}))`;
test.skipIf(!hasChrome)("a comment shows at once while nobody knows yet that the Mac fell asleep, and it is there only once when the Mac is quick to wake", async () => {
  await fresh(`${at}/#${x.at}/basket`); await b.until(`!!${drawn}`); await Bun.sleep(600); const had = (await comments()).length; await counts("Seeds on top"); process.kill(x.s.proc.pid, "SIGSTOP");
  try { await write("Seeds on top"); await b.until(`!!${word("Seeds on top")}`, 700); await Bun.sleep(1000); await shot("on-its-way"); expect(await b.js(`${word("Seeds on top")}.innerText`)).toContain("On its way"); await says("Send 1"); expect(await b.js(`document.body.innerText.includes("Send 2")`)).toBe(false); expect(await b.js(`document.body.innerText.includes("fell asleep")`)).toBe(false); } finally { process.kill(x.s.proc.pid, "SIGCONT"); }
  await b.until(`!!${word("Seeds on top")}&&!${word("Seeds on top")}.innerText.includes("On its way")`); await Bun.sleep(1200); expect((await counted()).map(c => c.slice(1))).toEqual([[0, false], [1, true], [1, false]]); expect((await comments()).slice(had).map(c => [c.state, c.msgs[0]!.text])).toEqual([["waiting", "Seeds on top"]]);
}, 30_000);
test.skipIf(!hasChrome)("it stays there once when the Mac sleeps on, is sent, and wakes", async () => {
  await fresh(`${at}/#${x.at}/basket`); await b.until(`!!${drawn}`); await Bun.sleep(600); const had = (await comments()).length; await counts("Salt, too"); process.kill(x.s.proc.pid, "SIGSTOP");
  try { await write("Salt, too"); await b.until(`!!${word("Salt, too")}`, 700); await b.until(`document.body.innerText.includes("fell asleep")`, 16_000); await b.until(`!${word("Salt, too")}.innerText.includes("On its way")`); await press("Send 2 comments"); await says("Your comments are on their way"); } finally { process.kill(x.s.proc.pid, "SIGCONT"); }
  await b.until(`!document.body.innerText.includes("fell asleep")`, 12_000); await Bun.sleep(2500); expect((await counted()).filter(c => c[1] > 1)).toEqual([]); expect(await b.js(`!!${word("Salt, too")}`)).toBe(true); expect((await comments()).slice(had - 1).map(c => [c.state, c.msgs[0]!.text])).toEqual([["sent", "Seeds on top"], ["sent", "Salt, too"]]);
}, 45_000);
test.skipIf(!hasChrome)("a link that is opened while the Mac is away waits for it", async () => {
  await x.s.kill(15); await fresh(`${at}/#${x.at}/photo`); await says("Studio Mac isn’t answering"); await says("Last seen today"); await shot("asleep"); await x.s.up(); await b.until(`${drawn}?.body.innerText.includes("Bread")`, 20_000);
}, 40_000);
test.skipIf(!hasChrome)("an open page says that a newer one is out, and leaves it to you", async () => {
  await b.js("window.same=1"); version = "abc1234-zzzzzzzz"; await b.js(`dispatchEvent(new Event("reconnected"))`); await says("A new version is out."); expect(await b.js("window.same")).toBe(1); await press("Later"); await b.until(`!document.body.innerText.includes("A new version")`); version = null;
});
test.skipIf(!hasChrome)("disconnected on the Mac, the phone is out at once and has no key any more", async () => {
  await x.post("phone-out", { id: (await x.get("phones")).phones[0].id }); await says("Connect this phone to it once"); expect(await b.js(`new Promise(ok=>{const o=indexedDB.open("tackboard",1);o.onsuccess=()=>{const r=o.result.transaction("key").objectStore("key").count();r.onsuccess=()=>ok(r.result)}})`)).toBe(0);
});
test.skipIf(!hasChrome)("a phone link that is opened on a Mac offers to open the design there", async () => {
  await b.cdp("Emulation.setUserAgentOverride", { userAgent: IPHONE.replace(/\(.*?\)/, "(Macintosh; Intel Mac OS X 10_15_7)") }); await fresh(`${at}/#${x.at}/photo`); await says("This link is for a phone"); expect(await b.js(`document.querySelector("a.big").href`)).toBe(`tackboard://open/${x.at}/photo`); await press("It’s on another Mac"); await says("Is it you?"); await b.cdp("Emulation.setUserAgentOverride", { userAgent: IPHONE });
});
test.skipIf(!hasChrome)("a code works once, and a used one says so", async () => {
  const url = await x.code(); await fresh(url); await press("Connect"); await says("This phone is connected"); await b.cdp("Page.navigate", { url: "about:blank" }); await forgets(); await fresh(url); await says("This code has run out"); await shot("run-out");
}, 20_000);
test.skipIf(!hasChrome)("without a key from a passkey, this browser makes its own, and the link that waited opens", async () => {
  await passkeys(false); await b.cdp("Page.navigate", { url: "about:blank" }); await forgets(); await fresh(`${at}/#${x.at}/photo`); await press("This phone isn’t connected yet"); await says("Connect this phone to it once"); await connect(); await b.until(`${drawn}?.body.innerText.includes("Bread")`);
  await b.cdp("Page.reload"); await b.until(`${drawn}?.body.innerText.includes("Bread")`);
}, 20_000);
test.skipIf(!hasChrome)("nothing that was drawn, written or named went through the relay in the open", () => { const all = x.r.found(); for (const w of ["Rye first", "Buns, too", "sourdough", "order-page", "Order page", "Studio Mac", "Bread"]) expect(all).not.toContain(w); });
