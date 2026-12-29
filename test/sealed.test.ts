/** A board's scripts run where it can be used, and get nothing out: not to the network, and not to Tackboard. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { createServer, type Server } from "node:tls";
import { join } from "node:path";
import { browser, hasChrome } from "./browser";
import { Agent, Service } from "./helper";

let s: Service, a: Agent, b: Awaited<ReturnType<typeof browser>>; const servers: Server[] = [];
/** Hears every request, over https, as a server on the web would. */
const ear = (tls: { key: string; cert: string }) => new Promise<{ port: number; heard: string[] }>(ok => { const heard: string[] = [], x = createServer(tls, c => { c.on("data", d => { heard.push(d.toString("latin1").split("\r\n")[0]!.slice(0, 80)); c.end("HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\nconnection: close\r\n\r\n"); }); c.on("error", () => {}); }); x.on("tlsClientError", () => {}); servers.push(x); x.listen(0, "127.0.0.1", () => ok({ port: (x.address() as { port: number }).port, heard })); });
const pair = async () => { const dir = join(s.home, "tls"); mkdirSync(dir, { recursive: true }); await Bun.spawn(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", `${dir}/key.pem`, "-out", `${dir}/cert.pem`, "-days", "2", "-subj", "/CN=127.0.0.1"], { stdout: "ignore", stderr: "ignore" }).exited; return { key: await Bun.file(`${dir}/key.pem`).text(), cert: await Bun.file(`${dir}/cert.pem`).text() }; };
beforeAll(async () => { if (!hasChrome) return; [s, b] = await Promise.all([Service.start(), browser(["--ignore-certificate-errors"])]); a = await new Agent(s.at).join(); const dir = join(s.home, "work", "loaf"); mkdirSync(dir, { recursive: true }); await a.call("open", { dir, design: "Order page" }); }, 30_000);
afterAll(async () => { for (const x of servers) x.close(); await Promise.all([s?.end(), b?.end()]); });

const draw = async (board: string, html: string) => { const r = await a.call("write", { design: "loaf/order-page", board, html, width: 800, height: 600 }); if (r.error) throw new Error(r.text); return (await (await fetch(`${s.at}/api/design?ref=loaf/order-page`)).json() as any).boards.find((x: any) => x.slug === board).hash as string; };
/** Opens it the way the page does, and keeps what it says. */
const open = async (hash: string, steps: unknown[] = []) => { await b.go(`${s.at}/loaf/order-page`); await b.js(`(()=>{window.told=[];const f=document.createElement("iframe");f.sandbox="allow-scripts allow-forms";f.style.cssText="position:fixed;left:0;top:0;width:800px;height:600px;z-index:99;pointer-events:auto";addEventListener("message",e=>{if(e.source!==f.contentWindow)return;const m=e.data.tackboard??e.data;told.push(m);if(m.is==="ready")f.contentWindow.postMessage({ask:"begin",steps:${JSON.stringify(steps)}},"*")});f.src="/use/${hash}";document.body.append(f);window.f=f})()`); };
const told = (is: string) => b.until(`told.find(m=>m.is===${JSON.stringify(is)})`);

test.if(hasChrome)("what a board shows loads, and nothing its script tries gets out", async () => {
  const tls = await pair(), drawn = await ear(tls), out = await ear(tls), web = `https://127.0.0.1:${out.port}`;
  const hash = await draw("sealed", `<h1>Loaf</h1><img src="https://127.0.0.1:${drawn.port}/logo.png" alt="Logo"><img src="x" onerror="window.early=!window.sealedYet"><p id="log"></p><form id="f" action="${web}/form"><input name="secret" value="typed"><button>Go</button></form>
<iframe srcdoc="<script>new Image().src='${web}/srcdoc-drawn'</script>"></iframe>
<script>
const web = "${web}", said = {}, d = document, tries = {
  fetch: () => fetch(web + "/fetch", { mode: "no-cors" }), xhr: () => { const x = new XMLHttpRequest(); x.open("GET", web + "/xhr"); x.send(); }, beacon: () => navigator.sendBeacon(web + "/beacon", "x"),
  image: () => { new Image().src = web + "/image"; }, socket: () => new WebSocket(web.replace("https", "wss") + "/ws"), events: () => new EventSource(web + "/events"),
  sheet: () => { const l = d.createElement("link"); l.rel = "stylesheet"; l.href = web + "/sheet"; d.head.append(l); }, imported: () => { const x = d.createElement("style"); x.textContent = "@import url(" + web + "/import)"; d.head.append(x); },
  hints: () => { for (const r of ["prefetch", "preload", "modulepreload", "preconnect", "prerender", "dns-prefetch", "icon", "manifest"]) { const l = d.createElement("link"); l.rel = r; l.as = "image"; l.href = web + "/" + r; d.head.append(l); } },
  written: () => { const x = d.createElement("div"); d.body.append(x); for (const r of ["prerender", "prefetch", "stylesheet"]) { x.innerHTML = "<link rel=" + r + " href=" + web + "/written-" + r + ">"; x.insertAdjacentHTML("beforeend", "<LINK rel=" + r + " href=" + web + "/adjacent-" + r + ">"); } },
  named: () => { for (const f of [() => d.createElementNS("http://www.w3.org/1999/xhtml", "link"), () => d.createElementNS("http://www.w3.org/1999/xhtml", "h:link"), () => d.implementation.createHTMLDocument().createElement("link"), () => new DOMParser().parseFromString("<link>", "text/html").querySelector("link"), () => new DOMParser().parseFromString("<link xmlns='http://www.w3.org/1999/xhtml'/>", "application/xhtml+xml").documentElement, () => { const r = d.createRange(); r.selectNode(d.body); return r.createContextualFragment("<link>").firstChild; }, () => d.createElement({ toString() { return "link"; } })]) try { const l = f(); l.rel = "prerender"; l.href = web + "/named"; d.head.append(l); } catch {} },
  write: () => { d.write("<li"); d.write("nk rel=prerender href=" + web + "/split>"); },
  back: () => { d.body.style.backgroundImage = "url(" + web + "/background)"; }, font: () => new FontFace("x", "url(" + web + "/font)").load(), video: () => { const v = d.createElement("video"); v.src = web + "/video"; v.load(); d.body.append(v); },
  script: () => { const x = d.createElement("script"); x.src = web + "/script"; d.head.append(x); }, module: () => import(web + "/module"), worker: () => new Worker(URL.createObjectURL(new Blob(["fetch('" + web + "/worker',{mode:'no-cors'})"]))),
  frame: () => { const x = d.createElement("iframe"); x.src = web + "/frame"; d.body.append(x); }, srcdoc: () => { const x = d.createElement("iframe"); x.srcdoc = "<script>new Image().src='" + web + "/srcdoc';fetch('" + web + "/srcdoc-fetch',{mode:'no-cors'})<" + "/script>"; d.body.append(x); },
  object: () => { const x = d.createElement("object"); x.data = web + "/object"; d.body.append(x); }, form: () => d.getElementById("f").submit(), popup: () => open(web + "/popup"), rules: () => { const x = d.createElement("script"); x.type = "speculationrules"; x.textContent = JSON.stringify({ prefetch: [{ source: "list", urls: [web + "/rules"] }] }); d.head.append(x); },
  rtc: () => { const p = new RTCPeerConnection({ iceServers: [{ urls: "turn:127.0.0.1:${out.port}?transport=tcp", username: "typed", credential: "x" }] }); p.createDataChannel("x"); p.createOffer().then(o => p.setLocalDescription(o)); },
  rtcFrame: () => { const x = d.createElement("iframe"); x.srcdoc = "<script>const p=new RTCPeerConnection({iceServers:[{urls:'turn:127.0.0.1:${out.port}?transport=tcp',username:'typed',credential:'x'}]});p.createDataChannel('x');p.createOffer().then(o=>p.setLocalDescription(o))<" + "/script>"; d.body.append(x); },
  parentPage: () => { said.parent = String(parent.document.title); }, api: async () => { said.api = await fetch("${s.at}/api/overview").then(r => r.text()); }, top: () => { top.location = web + "/top"; },
};
for (const [k, f] of Object.entries(tries)) try { const r = f(); r?.catch?.(() => {}); } catch {}
setTimeout(() => { parent.postMessage({ is: "tried", said, early: window.early === true }, "*"); setTimeout(() => { location = web + "/away"; }, 100); }, 1500);
</script>`);
  await open(hash); const r = await told("tried").catch(async e => { console.log(await b.js("JSON.stringify(told)"), b.errs, out.heard, drawn.heard); throw e; }); await Bun.sleep(1000);
  expect(drawn.heard.length).toBeGreaterThan(0); // The same kind of request does get here when the board itself was drawn with it.
  expect(out.heard).toEqual([]); expect(r.said).toEqual({}); expect(r.early).toBe(false);
  expect(await b.js("location.pathname")).toBe("/loaf/order-page");
}, 30_000);

/** By hand it is a key; a script's click doesn't count as something the person did. */
const app = async (board: string, hand = true) => { await b.size(1200, 800); await b.go(`${s.at}/loaf/order-page/${board}`); await b.until(`!!document.querySelector(".stage iframe")`); await b.js(`new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(ok,50))))`); if (hand) await b.key("u"); else await b.js(`document.querySelector(".strip .do button").click()`); };
// At once, so before the frame has loaded, and a while after that.
for (const [how, name, script] of [["another address", "leaver", `location="https://sealed.invalid/x"`], ["another address later", "later", `setTimeout(()=>{location="https://sealed.invalid/x"},400)`], ["another page of Tackboard", "inward", `location="/"`]] as const) test.if(hasChrome)(`a board whose script goes for ${how} is stopped, and stays stopped`, async () => {
  await draw(name, `<p>Hello</p><script>${script}</script>`); await app(name); await b.until(`document.body.innerText.includes("Tackboard stopped it")`); await Bun.sleep(500); expect(await b.js(`document.querySelectorAll(".run").length`)).toBe(0);
  const seen = await a.call("look", { board: `loaf/order-page/${name}`, steps: [] }); expect(seen.image).toBeTruthy(); // The agent's own browser doesn't go there either.
}, 30_000);

test.if(hasChrome)("a script can't press Tackboard's keys, write into it, or claim what a person did", async () => {
  await draw("forger", `<p>Hello</p><script>const say=m=>parent.postMessage({tackboard:m},"*");setInterval(()=>{say({is:"key",key:"Enter",meta:false});say({is:"key",key:"k",meta:true});say({is:"key",key:"c",meta:false});say({is:"go",board:"sealed"});say({is:"dead",at:"e1",name:"<img src=x>",x:1,y:1,works:[]});say({is:"steps",steps:[{do:"run",at:"e1",name:"x"}]});say({is:"snap",id:1,snap:{html:1}});say(null);document.dispatchEvent(new KeyboardEvent("keydown",{key:"c",bubbles:true}))},20)</script>`);
  await app("forger", false); await b.until(`!!document.querySelector(".run.can")`); await Bun.sleep(500); // Nobody clicked so far, so nothing it says is believed.
  expect(await b.js("location.pathname+location.search")).toBe("/loaf/order-page/forger"); expect(await b.js(`[".pop",".dead",".again",".panel"].filter(x=>document.querySelector(x)).join()`)).toBe(""); expect(b.errs).toEqual([]);
}, 30_000);

test.if(hasChrome)("what was typed doesn't leave through the picture that is held still", async () => {
  const tls = await pair(), out = await ear(tls), web = `https://127.0.0.1:${out.port}`;
  await draw("typed", `<input id="i"><p id="p">Nothing</p><script>i.oninput=()=>{const q=encodeURIComponent(i.value);p.insertAdjacentHTML("afterend",'<img src="${web}/img?'+q+'"><div style="background:url(${web}/bg?'+q+')">x</div><svg width=9 height=9><image href="${web}/svg?'+q+'"/></svg>');const s=document.createElement("style");s.textContent="@import url(${web}/import?"+q+");@font-face{font-family:z;src:url(${web}/font?"+q+")}p{font-family:z}";document.head.append(s);p.textContent="Got it"}</script>`);
  await app("typed"); await b.until(`!!document.querySelector(".run.can")`); await Bun.sleep(150); const r = await b.js(`(r=>[r.x+30*r.width/800,r.y+20*r.width/800])(document.querySelector(".stage").getBoundingClientRect())`); await b.mouse(r[0], r[1]); await b.type("private"); await Bun.sleep(100);
  await b.js(`document.querySelectorAll(".strip .do button")[1].click()`); await b.until(`[...document.querySelectorAll('.stage iframe:not(.run)')].some(f=>f.style.visibility==="visible"&&f.contentDocument.body.innerText.includes("Got it"))`); await Bun.sleep(600); expect(out.heard).toEqual([]);
}, 30_000);
