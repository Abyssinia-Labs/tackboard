/** Handing a design over and checking the built pages: what is offered when, and all of it in a real Chrome. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { type Page, allBuilt, barLine, builderOf, crewAt, faceOf, facesOf, madeOf, offer, toBuildIt } from "../src/ui/built";
import { type Board, type Comment, type View, type Who, markOf } from "../src/ui/lib";
import { browser, hasChrome } from "./browser";
import { Agent, Service, png } from "./helper";
import { menu, pay } from "./loaf";

const NOW = Date.now(), DAY = 864e5;
const board = (id: number, x: Partial<Board> = {}): Board => ({ id, slug: `b${id}`, name: `B${id}`, w: 1000, h: 640, look: null, rest: false, why: null, rev: 1, hash: "h", by: 7, at: NOW - DAY, seen: 1, since: null, ...x });
const page = (board_id: number, state: Page["state"], x: Partial<Page> = {}): Page => ({ board_id, build_id: 1, to_session: 7, state, rev: 1, talk: [], image: state === "built" || state === "kept" ? "p.png" : null, w: 1000, h: 640, url: null, built_rev: 1, built_at: NOW - DAY, differs: null, sample: false, handed_at: NOW, updated: NOW, now: true, ...x });
const who = (id: number, x: Partial<Who> = {}): Who => ({ id, harness: "claude", task: null, folder: null, ended: false, seen: NOW, now: false, failed: null, ...x }) as Who;
const view = (pages: Page[], x: Partial<View> = {}) => ({ boards: [board(1), board(2), board(3)], pages, comments: [], sessions: [who(7), who(8)], ...x }) as unknown as View;
const comment = (state: string, x: object = {}) => ({ id: 1, board_id: 1, state, to_session: 7, handed_at: NOW, ...x }) as Comment;

describe("what is offered to build", () => {
  const text = (v: View) => offer(v, NOW)?.text ?? null, kept = [page(1, "kept"), page(2, "kept"), page(3, "kept")];
  test("everything at first, then only what changed, then what was left out", () => {
    expect(offer(view([]), NOW)).toEqual({ text: "Ready to build", boards: ["b1", "b2", "b3"] }); expect(text(view([], { boards: [] }))).toBeNull(); expect(text(view(kept))).toBeNull();
    expect(offer(view([page(1, "kept", { now: false }), ...kept.slice(1)]), NOW)).toEqual({ text: "Build 1 change", boards: ["b1"] }); expect(text(view([page(1, "kept", { now: false }), page(2, "kept", { now: false }), kept[2]!]))).toBe("Build 2 changes");
    expect(offer(view([kept[0]!, kept[1]!, page(3, "out")]), NOW)).toEqual({ text: "Build 1 more", boards: ["b3"] }); expect(offer(view([page(1, "kept", { now: false }), kept[1]!, page(3, "out")]), NOW)!.boards).toEqual(["b1"]);
    expect(offer(view(kept.slice(0, 2)), NOW)).toEqual({ text: "Build 1 more", boards: ["b3"] });
  });
  test("not while something is drawn, changed, built or up to you", () => {
    for (const state of ["waiting", "asked", "done", "sent", "working"]) expect(text(view([], { comments: [comment(state)] }))).toBeNull(); expect(text(view([], { comments: [comment("note")] }))).toBe("Ready to build");
    expect(text(view([], { boards: [board(1, { at: NOW, seen: 0 })] }))).toBeNull(); for (const state of ["sent", "working", "asked", "built"] as const) expect(text(view([page(1, state)]))).toBeNull();
  });
  test("again when the agent that had it is gone, so another one can take it", () => {
    const v = view([page(1, "working"), page(2, "out"), page(3, "out")], { sessions: [who(7, { ended: true }), who(8)] }); expect(offer(v, NOW)?.boards).toEqual(["b1"]); expect(madeOf(v, v.pages[0]!, NOW)).toBe("unbuilt"); expect(crewAt(v, NOW)).toBeNull(); expect(toBuildIt(v)).toBe(8); expect(builderOf(v, v.pages[0]!, { by: 7 })).toBe(8);
  });
  test("it is all built once every page was checked as the design is now", () => { expect(allBuilt(view(kept))).toBe(true); expect(allBuilt(view([...kept.slice(0, 2), page(3, "built")]))).toBe(false); expect(allBuilt(view([...kept.slice(0, 2), page(3, "kept", { now: false })]))).toBe(false); expect(allBuilt(view([]))).toBe(false); expect(allBuilt(view([kept[0]!, kept[1]!, page(3, "out")]))).toBe(true); });
});
test("what the list says about a page, after what needs you", () => {
  const v = view([]), of = (state: Page["state"], x = {}) => madeOf(v, page(1, state, x), NOW);
  expect([of("sent", { handed_at: null }), of("sent"), of("working"), of("kept"), of("kept", { now: false }), of("out"), of("out", { now: false }), madeOf(v, null)]).toEqual(["sent", "building", "building", "made", "unbuilt", null, "unbuilt", null]);
  expect(markOf(board(1), [], [comment("sent")], NOW, "made")).toEqual({ is: "sent" }); expect(markOf(board(1, { seen: 0 }), [], [], NOW, "building")).toEqual({ is: "building" }); expect(markOf(board(1, { rev: 2 }), [], [], NOW, "unbuilt")).toEqual({ is: "updated" }); expect(markOf(board(1), [], [], NOW, "made")).toEqual({ is: "made" });
  expect(crewAt(view([page(1, "working"), page(2, "sent"), page(3, "asked")]), NOW)?.when).toBe("Building, 2 to go");
});
test("a board opens with what you are to look at", () => {
  const b = page(1, "built"), on = (built: boolean) => ({ built: built ? { image: "p.png", el: null } : null }) as Comment;
  expect([faceOf(null, false, undefined), faceOf(page(1, "asked"), false, undefined), faceOf(b, false, undefined), faceOf(b, true, undefined), faceOf(b, false, on(false)), faceOf(b, false, on(true)), faceOf(page(1, "kept", { now: false }), false, undefined)]).toEqual(["design", "design", "built", "design", "design", "built", "design"]);
  expect(facesOf(view([]))).toBe("design"); expect(facesOf(view([b]))).toBe("built"); expect(facesOf(view([page(1, "kept", { now: false })]))).toBe("design");
  expect(barLine(view([b]), "built")).toBe("1 of 3 is built. The others show the design"); expect(barLine(view([b]), "design")).toBe("Every board as it was drawn"); expect(barLine(view([page(1, "kept", { now: false })]), "design")).toBe("Every board as it is drawn now");
  expect(barLine(view([1, 2, 3].map(i => page(i, "kept", { built_at: Date.now() }))), "built")).toMatch(/^Every page as it was built, today at \d/);
});

let s: Service, a: Agent, b: Awaited<ReturnType<typeof browser>>, work: string, made = 0;
beforeAll(async () => { if (!hasChrome) return; [s, b] = await Promise.all([Service.start(), browser()]); a = await new Agent(s.at).join(); await b.size(1440, 900); work = join(s.home, "work", "loaf"); mkdirSync(work, { recursive: true }); await Bun.write(join(work, "one.png"), png(1000, 640)); await Bun.write(join(work, "two.png"), png(1000, 640, [40, 60, 80])); await Bun.write(join(work, "short.png"), png(1000, 320, [40, 60, 80])); }, 30_000);
afterAll(async () => { await Promise.all([s?.end(), b?.end()]); });
const call = async (name: string, args: object) => { const r = await a.call(name, args); if (r.error) throw new Error(r.text); return r.text; }, api = (ref: string) => fetch(`${s.at}/api/design?ref=${ref}`).then(r => r.json()) as Promise<any>;
const post = async (p: string, body: object) => { const r = await fetch(`${s.at}/api/${p}`, { method: "POST", body: JSON.stringify(body) }); if (!r.ok) throw new Error(await r.text()); return r.json().catch(() => null); };
const text = async (sel: string) => (await b.js(`document.querySelector(${JSON.stringify(sel)})?.innerText??""`) as string).replace(/\s+/g, " ").trim(), says = (sel: string, t: string) => b.until(`(document.querySelector(${JSON.stringify(sel)})?.innerText??"").replace(/\\s+/g," ").includes(${JSON.stringify(t)})`);
const settled = () => b.js(`document.activeElement.blur(),new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(ok,60))))`), pressed = (sel = ".look") => b.js(`document.querySelector(${JSON.stringify(sel)}+" [aria-pressed=true]")?.innerText.trim()`), row = (slug: string) => text(`.row[href$="/${slug}"]`);
/** Its box closes at once, and the comment is on its way for a moment longer. */
const arrived = async (ref: string) => { for (const end = Date.now() + 5000; (await api(ref)).comments[0]?.state !== "sent"; await Bun.sleep(10)) if (Date.now() > end) throw new Error("The comment never arrived."); };
/** A design with two boards that were looked at. */
async function start() {
  const ref = `loaf/order-page-${++made}`; await call("open", { dir: work, design: `Order page ${made}` }); await call("write", { design: ref, board: "Menu", html: menu(), width: 1000, height: 640 }); await call("write", { design: ref, board: "Pay", html: pay, width: 1000, height: 640 });
  for (const x of (await api(ref)).boards) await post("seen", { board: x.id, rev: x.rev }); await b.go(`${s.at}/${ref}`); await says(".foot", "Ready to build"); await settled(); return ref;
}
const built = (ref: string, board: string, picture = "one.png") => call("built", { board: `${ref}/${board}`, state: "built", text: "The rest follows the design.", picture: join(work, picture), address: "http://localhost:3000/menu" });

test.if(hasChrome)("a design is handed over, checked, corrected and kept, and only its change is offered after that", async () => {
  const ref = await start(); expect(await b.js(`getComputedStyle(document.querySelector(".foot .go")).backgroundColor`)).toBe("rgba(0, 0, 0, 0)");
  await b.key(" "); await says(".give h2", "Build all 2 boards"); await says(".goes", "how the boards behave"); expect(await b.js(`document.activeElement.matches(".give textarea")`)).toBe(true);
  // A click leaves a board out, and keys that mean something elsewhere are only text here.
  await b.js(`document.querySelectorAll(".pic")[1].click()`); await says(".give h2", "Build 1 board"); expect(await b.js(`[...document.querySelectorAll(".pic")].map(p=>p.getAttribute("aria-checked")).join()`)).toBe("true,false"); await b.js(`document.querySelectorAll(".pic")[1].click()`); await says(".give h2", "all 2");
  await b.js(`document.querySelector(".give textarea").focus()`); await b.type("It goes at /menu. Skip b, u and s"); await b.key("Escape"); await b.until(`!document.querySelector(".give")`); await settled(); await b.key(" "); await b.until(`!!document.querySelector(".give")`); expect(await b.js(`document.querySelector(".give textarea").value`)).toContain("Skip b"); await b.key("Enter"); await b.until(`!document.querySelector(".give")`);
  await b.until(`document.querySelector('.row[href$="/menu"]').innerText.includes("Sent")`); expect(await call("comments", {})).toContain("They said: It goes at /menu."); await says(".crew", "Building, 2 to go"); await built(ref, "menu"); await call("built", { board: `${ref}/pay`, state: "question", text: "Who is signed in?", options: ["Nobody", "A made-up customer"] });
  await says(".foot", "2 need you"); expect(await text(".strip p")).toBe("1 of 2 is built. The others show the design"); await b.until(`[...document.querySelectorAll(".pic")].map(p=>!!p.querySelector(".face.on")?.naturalWidth).join()==="true,false"`);
  await settled(); await b.key(" "); await says(".card", "The rest follows the design."); expect(await pressed()).toBe("Built page"); expect(await b.js(`document.querySelector(".strip a").href`)).toBe("http://localhost:3000/menu"); expect(await b.js(`!document.querySelector(".strip .do")`)).toBe(true); await b.until(`!!document.querySelector(".real.on img")?.naturalWidth`);
  // B swaps them in the same place, and holding it only peeks.
  const where = `JSON.stringify((r=>[r.x,r.y,r.width])(document.querySelector(".stage").getBoundingClientRect()))`, stood = await b.js(where); await b.key("b"); await b.until(`!document.querySelector(".real.on")`); expect(await pressed()).toBe("Design"); expect(await b.js(where)).toBe(stood); expect(await text(".strip .do")).toContain("Use"); await b.key("b"); await b.until(`!!document.querySelector(".real.on")`);
  await b.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "b", code: "KeyB", windowsVirtualKeyCode: 66, text: "b" }); await b.until(`!document.querySelector(".real.on")`); await Bun.sleep(400); await b.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "b", code: "KeyB", windowsVirtualKeyCode: 66 }); await b.until(`!!document.querySelector(".real.on")`);
  // Saying what is off, on what the design has there.
  const r = await b.js(`(r=>({x:r.x,y:r.y,k:r.width/1000}))(document.querySelector(".stage").getBoundingClientRect())`); await b.mouse(r.x + 922 * r.k, r.y + 54 * r.k); await b.until(`!!document.querySelector(".pop")`); expect(await text(".pop .top")).toContain("Basket"); await b.js(`document.querySelector(".quick").click()`); await b.until(`document.querySelector(".pop textarea").value==="Make this like the design"&&document.activeElement.matches(".pop textarea")`); await b.key("Enter", 4); await b.until(`!document.querySelector(".pop")`);
  await arrived(ref);
  const c = (await api(ref)).comments[0]; expect(c).toMatchObject({ n: 1, el: null, built: { el: expect.any(String) } }); expect(c.label).toContain("Basket"); await says(".foot", "1 needs you"); expect(await call("comments", {})).toContain("on the built page of board"); await call("answer", { comment: `${ref}#c1`, state: "done", text: "Round now.", picture: join(work, "two.png") });
  await says(".card", "Round now."); expect(await row("menu")).toContain("Changed"); expect(await pressed()).toBe("Built page"); expect(await b.js(`document.querySelectorAll(".stage>.mark").length`)).toBe(1); expect(await b.js(`!document.querySelector('.card .seg')`)).toBe(true); await settled(); await b.key("Enter"); await b.until(`document.querySelector('.row[href$="/menu"]').innerText.includes("Built")`);
  // The page that couldn't be shown: a question, with the design meanwhile.
  await settled(); await b.key(" "); await says(".card", "Who is signed in?"); expect(await pressed()).toBe("Design"); expect(await b.js(`document.querySelectorAll(".look button")[1].disabled`)).toBe(true); expect(await text(".strip p")).toBe("No picture of the built page yet"); await settled(); await b.key("2"); await b.until(`document.querySelector('.row[href$="/pay"]').innerText.includes("Building")`); expect(await call("comments", {})).toContain("The person: A made-up customer");
  await built(ref, "pay", "short.png"); await says(".card", "The rest follows"); await settled(); await b.key("Enter"); await says(".foot", "Built. Nothing needs you"); await says(".corner", "Kept the built page."); await b.key("z", 4); await says(".foot", "Only this one needs you"); await says(".corner", "The built page is open again."); await settled(); await b.key("Enter"); await says(".foot", "Built. Nothing needs you");
  await b.key("Escape"); await says(".strip p", "Every page as it was built, today"); await call("write", { design: ref, board: "pay", html: pay.replace("4.50", "5.50"), base: 1 }); await b.until(`document.querySelector('.row[href$="/pay"]').innerText.match(/Drawing|Updated/)`);
  await b.js(`document.querySelector('.row[href$="/pay"]').click()`); await says(".foot", "Build 1 change"); expect(await row("pay")).toContain("Not built yet"); expect(await pressed()).toBe("Design"); await settled(); await b.key(" "); await says(".give h2", "Build 1 board"); expect(await b.js(`[...document.querySelectorAll(".pic")].map(p=>p.getAttribute("aria-checked")).join()`)).toBe("false,true"); await b.key("Escape"); await b.until(`!document.querySelector(".give")`); expect(await text('.pic[href$="/pay"] .line')).toContain("Changed since it was built"); expect(b.errs).toEqual([]);
}, 60_000);
test.if(hasChrome)("not yet, said in the card, is about the whole page; and using the board leads back to its design", async () => {
  const ref = await start(); const id = (await api(ref)).sessions[0].id; await post("build", { design: ref, boards: ["menu"], to: id }); await call("comments", {}); await built(ref, "menu"); await b.go(`${s.at}/${ref}/menu`); await says(".card", "The rest follows"); await settled();
  await b.key("u"); await b.until(`!!document.querySelector(".run.can")`); expect(await pressed()).toBe("Design"); await b.key("b"); await b.until(`!!document.querySelector(".real.on")&&!document.querySelector(".run.can")`);
  await b.js(`[...document.querySelectorAll(".card .btn")].find(x=>x.innerText.trim()==="Not yet").click()`); await b.until(`document.activeElement.matches(".card textarea")`); await b.type("The margins are too tight"); await b.key("Enter", 4); await b.until(`!document.querySelector(".card textarea")`);
  await arrived(ref); expect((await api(ref)).comments[0]).toMatchObject({ label: "The whole page", rect: { x: 0, y: 0, w: 1000, h: 640 }, state: "sent" }); expect(await call("comments", {})).toContain("the whole page.");
  await b.size(760, 900); await b.until(`!!document.querySelector(".bar")`); await b.until(`document.querySelector(".strip .look")!==null`); await b.until(`document.documentElement.scrollWidth<=760`); await b.size(1440, 900); expect(b.errs).toEqual([]);
}, 40_000);
