/** Takes the site's pictures of the app: `bun run site:pics`. It fills a Tackboard of its own with a made-up bakery, so nothing of yours is in them. */
import { mkdirSync } from "node:fs"; import { join } from "node:path"; import { Agent, Service } from "../test/helper"; import { browser } from "../test/browser"; import { page, pay } from "./loaf";

const none = join(import.meta.dir, "../out/none"), s = await Service.start({ TACKBOARD_CODEX: "/usr/bin/true", TACKBOARD_CLAUDE: "/usr/bin/true", CLAUDE_CONFIG_DIR: none, CODEX_HOME: none }), b = await browser(), dir = join(s.home, "loaf"); mkdirSync(dir);
const size = (at: typeof b, width: number, height: number) => at.cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: false });
const post = async (what: string, x: object) => { const r = await fetch(`${s.at}/api/${what}`, { method: "POST", body: JSON.stringify(x) }); if (!r.ok) throw new Error(`${what}: ${await r.text()}`); };
const say = async (a: Agent, tool: string, x: object) => { const r = await a.call(tool, x); if (r.error) throw new Error(`${tool}: ${r.text.slice(0, 400)}`); return r.text; };
const draw = (a: Agent, design: string, board: string, name: string, html: string, width = 1280, height = 760) => say(a, "write", { design, board, name, html, width, height });
const view = async (ref: string) => (await (await fetch(`${s.at}/api/design?ref=${ref}`)).json()) as { sessions: { id: string }[]; boards: { id: number; rev: number }[] };
const el = (html: string, id: string) => new RegExp(`<[a-z0-9]+[^>]*id="${id}"[^>]*>`).exec(html)![0].match(/data-id="([^"]+)"/)![1]!;
// As it looks in the app's window, which leaves room for the Mac's own buttons.
const APP = `new MutationObserver((_,o)=>{if(document.documentElement){document.documentElement.classList.add("app");o.disconnect()}}).observe(document,{childList:true})`; await b.cdp("Page.addScriptToEvaluateOnNewDocument", { source: APP });
const lights = `(()=>{const d=document.createElement("div");d.style.cssText="position:fixed;z-index:99;left:19px;top:19px;display:flex;gap:9px";for(const c of["#ff5f57","#febc2e","#28c840"]){const i=document.createElement("i");i.style.cssText="width:14px;height:14px;border-radius:50%;background:"+c;d.append(i)}document.body.append(d)})()`;
/** Light and dark at once, as soon as the page says this and its pictures are there. Quality 100 keeps every colour, so the app's grey is the page's own. */
const night = await browser(); await night.cdp("Page.addScriptToEvaluateOnNewDocument", { source: APP });
async function both(name: string, ref: string, says: string, key?: string) {
  await Promise.all(([["light", b], ["dark", night]] as const).map(async ([value, at]) => {
    await size(at, 1040, 720); await at.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value }] }); await at.go(`${s.at}/${ref}`); await at.until(`document.body.innerText.includes(${JSON.stringify(says)})&&[...document.images].every(i=>i.complete)`); await Bun.sleep(1200); if (key) { await at.key(key); await Bun.sleep(600); } await at.js(lights); await Bun.sleep(150);
    await Bun.write(join(import.meta.dir, "pics", `${name}-${value}.webp`), Buffer.from((await at.cdp("Page.captureScreenshot", { format: "webp", quality: 100 })).data, "base64")); console.log(name, value);
  }));
}
/** Looked at, so none of them says that it is new. */
const look = async (ref: string) => { for (const x of (await view(ref)).boards) await post("seen", { board: x.id, rev: x.rev }); };
try {
  const claude = await new Agent(s.at, "claude-code").join(), codex = await new Agent(s.at, "codex-mcp-client", "site-codex").join();
  await both("first", "", "Connect both");
  await say(claude, "open", { dir, design: "Order page", about: "Order bread before you leave the house." }); await say(codex, "open", { dir, design: "Pick-up times", about: "Say when you come, and it’s still warm." });
  const O = "loaf/order-page", G = "loaf/pick-up-times", F = "loaf/shop-front", K = "loaf/basket";
  // Between the pictures the page shows are those that lead up to them.
  await draw(claude, O, "shop", "Shop · Desktop", page()); await both("look-1", O, "Shop"); await draw(claude, O, "shop-phone", "Shop · Phone", page({ phone: true }), 390, 844); await both("look-2", O, "Phone"); await draw(claude, O, "shop-dark", "Shop · Dark", page({ dark: true })); await draw(codex, G, "pay", "Collect · Desktop", pay()); await draw(codex, G, "pay-dark", "Collect · Dark", pay({ dark: true }));
  await both("look", O, "Shop");
  // Three comments, written and not sent yet.
  const to = (await view(O)).sessions[0]!.id; let html = await say(claude, "read", { board: `${O}/shop` }), n = 0; await look(O); await both("send-0", `${O}/shop`, "Desktop");
  for (const [id, text] of [["title", "Shorter, so it fits on one line"], ["add1", "Say the price on the button"], ["p2", "Swap this one for the rye"]] as const) { await post("comment", { board: `${O}/shop`, el: el(html, id), text, to }); if (++n < 3) await both(`send-${n}`, `${O}/shop`, "Send"); }
  await both("send", `${O}/shop`, "Send");
  // Built, with square buttons and without one of the prices. The agent only mentions two of three differences.
  await post("archive", { ref: O }); await say(claude, "open", { dir, design: "Shop front", about: "The first page people see." }); await draw(claude, F, "shop", "Shop · Desktop", page()); html = await say(claude, "read", { board: `${F}/shop` });
  const real = join(s.home, "real.png"), app = await browser(["--force-device-scale-factor=2"]); await Bun.write(join(s.home, "real.html"), `<!doctype html>${page({ built: true })}`); await size(app, 1280, 760); await app.cdp("Page.navigate", { url: `file://${join(s.home, "real.html")}` }); await app.until(`document.readyState==="complete"&&document.querySelector("#title")&&document.fonts.status==="loaded"`); await Bun.sleep(900); await Bun.write(real, Buffer.from((await app.cdp("Page.captureScreenshot", { format: "png" })).data, "base64")); await app.end();
  await post("build", { design: F, boards: ["shop"], to: (await view(F)).sessions[0]!.id }); await say(claude, "comments", {});
  await say(claude, "built", { board: `${F}/shop`, state: "built", picture: real, address: "http://localhost:3000/shop", differs: [{ what: "The buttons have square corners", why: "The app’s own button has them.", el: el(html, "add0") }, { what: "The baguette has no price", why: "It isn’t in the shop’s data yet.", el: el(html, "p1") }] });
  await both("built", `${F}/shop`, "Three things differ"); await both("built-0", `${F}/shop`, "Three things differ", "b");
  // Two agents, one button.
  await say(claude, "open", { dir, design: "Basket" }); await say(codex, "open", { dir, design: "Basket" }); await draw(claude, K, "shop", "Shop · Desktop", page()); const button = el(await say(claude, "read", { board: `${K}/shop` }), "add0");
  for (const [a, text] of [[claude, "Add · 6.40"], [codex, "Keep me one"]] as const) await say(a, "edit", { board: `${K}/shop`, base: 1, edits: [{ el: button, text }] });
  await both("pick", `${K}/shop`, "Keep"); await both("pick-2", `${K}/shop`, "Keep", "2");
} finally { await b.end(); await night.end(); await s.end(); }
