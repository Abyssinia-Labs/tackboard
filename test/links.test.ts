/** Links from agents, and how they get from the browser to the Mac app. The app and macOS's `open` are played by the test. */
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { browser, hasChrome } from "./browser";
import { Agent, Service } from "./helper";

setDefaultTimeout(20_000);
let s: Service, page = "", app = ""; const shots = process.env.TACKBOARD_SHOTS;
const CLICK = { "sec-fetch-site": "none", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };
const get = (path: string, headers: Record<string, string> = CLICK) => fetch(`${s.at}${path}`, { headers, redirect: "manual" });
const opened = () => { const f = join(s.home, "opened"); const was = existsSync(f) ? readFileSync(f, "utf8").trim().split("\n") : []; rmSync(f, { force: true }); return was; };
const links = (on: boolean) => fetch(`${s.at}/api/links`, { method: "POST", body: JSON.stringify({ on }) });
const install = () => { mkdirSync(join(app, "Contents"), { recursive: true }); writeFileSync(join(app, "Contents", "Info.plist"), '<?xml version="1.0"?><plist version="1.0"><dict><key>TackboardScheme</key><string>tackboard-test</string></dict></plist>'); writeFileSync(join(s.home, "app"), app); };
beforeAll(async () => {
  s = await Service.start(); await s.kill(15); const fake = join(s.home, "open.sh"); writeFileSync(fake, `#!/bin/sh\n[ -e "${s.home}/broken" ] && exit 1\necho "$@" >> "${s.home}/opened"\n`); chmodSync(fake, 0o755);
  const home = s.home; s = new Service(home, s.port, { TACKBOARD_OPEN: fake }); await s.up(); page = `http://tackboard.localhost:${s.port}`; app = join(home, "Tackboard Test.app"); install();
});
afterAll(() => s?.end());

test("an agent gets a link for the app while the app is here, and a plain one otherwise", async () => {
  const dir = join(s.home, "work", "loaf"); mkdirSync(dir, { recursive: true }); const a = await new Agent(s.at).join(), said = async () => (await a.call("open", { dir, design: "Links" })).text;
  expect(await said()).toContain(` ${page}/-/open/loaf/links\n`); rmSync(app, { recursive: true }); expect(await said()).toContain(` ${page}/loaf/links\n`);
  expect((await get("/-/open/loaf/links")).headers.get("location")).toBe("/loaf/links"); expect(opened()).toEqual([]); install();
});
test("a click in another program opens the place in the app, by the app's own scheme", async () => {
  for (const [path, at] of [["/loaf/links", "/loaf/links"], ["/loaf/links/basket", "/loaf/links/basket"], ["/loaf/links/", "/loaf/links"], ["", ""], ["/?archive", "?archive"]] as const) {
    const r = await get(`/-/open${path}`); expect(r.status).toBe(200); expect(r.headers.get("cache-control")).toBe("no-store"); expect(opened()).toEqual([`-a ${app} tackboard-test://open${at}`]);
  }
});
test("nothing else opens the app", async () => {
  for (const h of [{}, { ...CLICK, "sec-fetch-site": "same-origin" }, { ...CLICK, "sec-fetch-dest": "iframe" }, { ...CLICK, "sec-fetch-mode": "cors" }, { ...CLICK, "sec-purpose": "prefetch;prerender" }]) { const r = await get("/-/open/loaf/links", h); expect(r.status).toBe(302); expect(r.headers.get("location")).toBe("/loaf/links"); }
  expect((await get("/-/open/loaf/links", { ...CLICK, "sec-fetch-site": "cross-site" })).status).toBe(403); expect((await get("/-/open/loaf/links", { ...CLICK, host: "evil.example" })).status).toBe(403);
  for (const p of ["/-/open/-/settings", "/-/open//evil.example", "/-/open/a/b/c/d", "/-/open/%2e%2e"]) await get(p); await get("/loaf/links"); expect(opened()).toEqual([]);
});
test("links stay in the browser when Settings says so, after a restart too, and when the app can't be opened", async () => {
  await links(false); await s.kill(15); await s.up(); expect((await (await fetch(`${s.at}/api/setup`)).json() as any).links).toBe(false); expect((await get("/-/open/loaf/links")).headers.get("location")).toBe("/loaf/links"); expect(opened()).toEqual([]);
  await links(true); expect((await get("/-/open/loaf/links")).status).toBe(200); expect(opened()).toHaveLength(1);
  writeFileSync(join(s.home, "broken"), ""); expect((await get("/-/open/loaf/links")).status).toBe(302); rmSync(join(s.home, "broken"));
});
test.skipIf(!hasChrome)("the tab says where it went, and can stay in the browser without opening the app again", async () => {
  const b = await browser();
  try {
    await b.size(1100, 720); await b.cdp("Page.navigate", { url: `${page}/-/open/loaf/links` }); await b.until(`document.body.innerText.includes("Opened in the Tackboard app")`); await b.until(`location.pathname==="/loaf/links"`); expect(opened()).toHaveLength(1);
    if (shots) await b.shot(join(shots, "opened.png")); await b.js(`document.querySelector(".big").click()`); await b.until(`!!document.querySelector(".rail")`); expect(await b.js("location.pathname")).toBe("/loaf/links"); expect(opened()).toEqual([]); expect(b.errs).toEqual([]);
  } finally { await b.end(); }
});
test.skipIf(!hasChrome)("the switch in Settings turns it off and on", async () => {
  const b = await browser(), tog = `document.querySelector('[aria-label="Open links in this app"]')`;
  try {
    await b.cdp("Page.addScriptToEvaluateOnNewDocument", { source: `window.webkit={messageHandlers:{tackboard:{postMessage:async m=>m.prefs?{stay:true,others:false,blocked:false,notify:true,muted:false,updates:true}:null}}};new MutationObserver((_,o)=>{if(document.documentElement){document.documentElement.classList.add("app");o.disconnect()}}).observe(document,{childList:true})` });
    await b.size(640, 1002); await b.go(`${page}/-/settings`); await b.until(`${tog}?.ariaChecked==="true"`); if (shots) await b.shot(join(shots, "settings-links.png"));
    await b.js(`${tog}.click()`); await b.until(`${tog}.ariaChecked==="false"`); expect((await get("/-/open/loaf/links")).status).toBe(302); await b.js(`${tog}.click()`); await b.until(`${tog}.ariaChecked==="true"`); expect(b.errs).toEqual([]);
  } finally { await b.end(); }
});
