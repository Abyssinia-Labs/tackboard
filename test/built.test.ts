/** From a design to the real page: handing boards over, what the agent gets and says, and what the person decides. */
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sizeOf } from "../src/images";
import { Store, type Design } from "../src/store";
import { Agent, Service, png } from "./helper";
import { menu, pay } from "./loaf";

/* ---- what is kept ---- */
let dir: string, s: Store, d: Design, me: number, other: number; const PIC = { image: `${"a".repeat(40)}.png`, w: 400, h: 300 }, PIC2 = { ...PIC, image: `${"b".repeat(40)}.png` };
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "tackboard-built-")); s = new Store(dir); const p = await s.tx(() => s.project("/work/loaf", "loaf")); d = await s.tx(() => s.design(p.id, "Order page"));
  [me, other] = await s.tx(() => [s.session("claude", "one").id, s.session("codex", "two").id]); for (const b of ["Menu", "Pay", "Basket"]) await draw(b);
});
afterEach(() => { s.close(); rmSync(dir, { recursive: true, force: true }); });
const draw = (board: string, html = "<main><h1>Loaf</h1></main>", base?: number) => s.tx(() => s.write(d, { board, html, w: 400, h: 300, base }, me)), B = (slug: string) => s.boards(d.id).find(b => b.slug === slug)!;
const give = (...boards: string[]) => s.tx(() => s.handOver(d, { boards, to: me, note: "It goes in the shop." })), page = (slug: string) => s.view(d).pages.find(p => p.board_id === B(slug).id);
const show = (slug: string, picture = PIC, rev?: number) => s.tx(() => s.built(d, B(slug), me, { state: "built", text: "Follows the design.", picture, url: "http://localhost:3000/menu", rev })), keep = (slug: string) => s.tx(() => s.keepPage(d, B(slug))), kinds = () => s.yours().map(y => `${y.slug} ${y.kind}`);
const off = (slug: string, text = "Too small") => s.tx(() => { const c = s.comment(d, B(slug), { rect: { x: 10, y: 20, w: 100, h: 30 }, text, to: me, state: "waiting", built: { name: "Loaf", el: "e2" } }); s.send([c.id]); return c; }), again = (id: number) => s.get<any>("select * from comment where id=?", id);

test("what is handed over waits for its agent, and what was left out is only offered once it changes", async () => {
  await give("menu", "pay"); expect(s.toBuild(me).map(p => p.board_id)).toEqual([B("menu").id, B("pay").id]); expect(s.toBuild(other)).toEqual([]);
  expect(page("menu")).toMatchObject({ state: "sent", rev: 1, image: null, now: true }); expect(page("basket")).toMatchObject({ state: "out", now: true }); expect(kinds()).toEqual([]);
  await draw("basket", "<main><h1>New</h1></main>", 1); expect(page("basket")).toMatchObject({ state: "out", now: false });
  await expect(give("menu", "nope")).rejects.toThrow("isn’t there any more"); await expect(give()).rejects.toThrow("at least one"); await expect(s.tx(() => s.handOver(d, { boards: ["menu"], to: 99 }))).rejects.toThrow("Choose who");
});
test("a built page needs you until you keep it, and that can be undone", async () => {
  await give("menu"); await show("menu"); expect(kinds()).toEqual(["menu built"]); expect(s.yours()[0]!.said).toBe("Follows the design."); expect(page("menu")).toMatchObject({ state: "built", image: PIC.image, url: "http://localhost:3000/menu", built_rev: 1, now: true, talk: [{ who: `s${me}` }] });
  const { decision } = await keep("menu"); expect(kinds()).toEqual([]); expect(page("menu")!.state).toBe("kept"); expect(s.view(d).decided[B("menu").id]!.n).toBe(1); expect(s.decided(B("menu")).items).toMatchObject([{ kind: "page", undo: decision }]);
  await expect(keep("menu")).rejects.toThrow("no built page"); expect(await s.tx(() => s.undo({ id: decision }))).toMatchObject({ board: "menu", kind: "keep", n: 0 }); expect(kinds()).toEqual(["menu built"]); expect(s.view(d).decided[B("menu").id]!.n).toBe(0);
  const { decision: two } = await keep("menu"); await show("menu", PIC2); await expect(s.tx(() => s.undo({ id: two }))).rejects.toThrow("went on since");
});
test("in a finished design a built page doesn't need you any more, and everything else still does", async () => {
  await give("menu"); await show("menu"); await give("pay"); await show("pay"); const done = (is: boolean) => s.tx(() => s.finish(d, is)); await done(true); expect(kinds()).toEqual([]); expect(s.overview().flatMap(p => p.designs).map(x => [x.waiting, x.waits.length])).toEqual([[0, 0]]);
  // It is still there to be kept, and that is as it was once the design goes on.
  expect(page("menu")!.state).toBe("built"); const { decision } = await keep("menu"); await s.tx(() => s.undo({ id: decision })); await done(false); expect(kinds()).toEqual(["menu built", "pay built"]);
  await give("basket"); await s.tx(() => s.gotPages(s.toBuild(me), true)); await s.tx(() => s.built(d, B("basket"), me, { state: "question", text: "Who is signed in?", options: ["Nobody"] })); const c = await off("menu"); await s.tx(() => s.answer(again(c.id), me, { state: "done", text: "Larger now.", picture: PIC2 }));
  await done(true); expect(kinds().sort()).toEqual(["basket asked", "menu done"]);
  // Handed to an agent, it isn't finished any more, so what is built then does need you.
  await give("pay"); expect(s.view(d).design.done).toBeNull(); await show("pay"); expect(kinds()).toContain("pay built");
});
test("a board that changes after it was built says so, and is itself again when the change is taken back", async () => {
  await give("menu"); await show("menu"); await keep("menu"); await draw("menu", "<main><h1>Warm</h1></main>", 1); expect(page("menu")).toMatchObject({ state: "kept", now: false, image: PIC.image });
  await draw("menu", s.blob(s.hashAt(B("menu").id, 1)!), 2); expect(page("menu")!.now).toBe(true);
  await draw("menu", "<main><h1>Hot</h1></main>", 3); await give("menu"); expect(page("menu")).toMatchObject({ state: "sent", rev: 4, image: PIC.image, talk: [] }); await show("menu", PIC2); expect(page("menu")).toMatchObject({ built_rev: 4, now: true });
  // It says itself what it built from, when that isn't what it was given.
  expect(await show("menu", PIC, 3)).toEqual({ rev: 3, now: false }); await expect(show("menu", PIC, 9)).rejects.toThrow("1 to 4");
});
test("a question about a page is answered, and goes back to the same agent", async () => {
  await give("menu"); const [p] = s.toBuild(me); await s.tx(() => s.gotPages([p!], true)); expect(page("menu")!.state).toBe("working"); expect(s.toBuild(me)).toEqual([]);
  await s.tx(() => s.built(d, B("menu"), me, { state: "question", text: "Who is signed in?", options: ["Nobody"] })); expect(kinds()).toEqual(["menu asked"]);
  await s.tx(() => s.answerPage(B("menu"), "Nobody")); expect(kinds()).toEqual([]); expect(s.toBuild(me).map(p => JSON.parse(p.talk).length)).toEqual([2]); await expect(s.tx(() => s.answerPage(B("menu"), "Again"))).rejects.toThrow("already answered");
  await s.tx(() => s.built(d, B("menu"), me, { state: "left_out", text: "Left out." })); expect(page("menu")).toMatchObject({ state: "out", now: true });
});
test("a comment on a built page settles the check, and only a new picture counts as a change", async () => {
  await expect(off("menu")).rejects.toThrow("no picture"); await give("menu"); await show("menu"); const c = await off("menu"); expect(kinds()).toEqual([]); expect(page("menu")!.state).toBe("kept"); expect(s.view(d).comments[0]).toMatchObject({ label: "Loaf", built: { image: PIC.image, el: "e2" } });
  const say = (picture?: typeof PIC) => s.tx(() => s.answer(again(c.id), me, { state: "done", text: "Larger now.", picture })); expect(await say()).toEqual({ same: true }); expect(await say(PIC2)).toEqual({ same: false }); expect(page("menu")!.image).toBe(PIC2.image); expect(kinds()).toEqual(["menu done"]); expect(s.view(d).comments[0]!.same).toBe(false);
  await s.tx(() => s.reply(again(c.id), "Still too small")); expect(JSON.parse(again(c.id).built).image).toBe(PIC2.image); expect(await say(PIC2)).toEqual({ same: true }); await s.tx(() => s.keepResult(again(c.id))); expect(kinds()).toEqual([]);
  const plain = await s.tx(() => { const c = s.comment(d, B("pay"), { el: "e2", text: "Bigger", to: me, state: "waiting" }); s.send([c.id]); return c; }); await expect(s.tx(() => s.answer(again(plain.id), me, { state: "done", text: "x", picture: PIC }))).rejects.toThrow("about the design");
});
test("designs saved before this open unchanged, and its session can be found again under another number", async () => {
  s.db.exec("drop table page; drop table build; alter table comment drop column built"); s.close(); s = new Store(dir); expect(s.view(d).pages).toEqual([]); await give("menu");
  const s2 = await s.tx(() => s.session("claude", null).id); await s.tx(() => s.handOver(d, { boards: ["pay"], to: s2 })); await s.tx(() => s.bindSession(s2, "one")); expect(s.toBuild(me)).toHaveLength(2);
});
test("how large a picture is, from its first bytes", () => {
  expect(sizeOf(png(37, 21))).toEqual({ w: 37, h: 21 }); expect(sizeOf(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xc2, 0, 11, 8, 1, 44, 1, 144, 3, 0, 0]))).toEqual({ w: 400, h: 300 }); expect(sizeOf(new TextEncoder().encode("<svg width='9' height='9'></svg>"))).toBeNull(); expect(sizeOf(png(9, 9).subarray(0, 12))).toBeNull();
});

/* ---- with the service, as an agent and as the page ---- */
let x: Service, work: string; const D = "loaf/order-page";
beforeAll(async () => { x = await Service.start(); work = join(x.home, "work", "loaf"); mkdirSync(work, { recursive: true }); await Bun.write(join(work, "menu.png"), png(800, 600)); await Bun.write(join(work, "new.png"), png(800, 600, [20, 20, 20])); await Bun.write(join(work, "tall.png"), png(400, 900)); await Bun.write(join(work, "notes.txt"), "no"); });
afterAll(() => x.end());
const post = async (p: string, body: object) => { const r = await fetch(`${x.at}/api/${p}`, { method: "POST", body: JSON.stringify(body) }), j = await r.json() as any; if (!r.ok) throw new Error(j.error); return j; }, view = () => fetch(`${x.at}/api/design?ref=${D}`).then(r => r.json()) as Promise<any>;
test("an agent hears what to build, shows it, and gets what is off with both pictures", async () => {
  const a = await new Agent(x.at, "Cursor").join(), id = Number(/session s(\d+)/.exec((await a.call("open", { dir: work, design: "Order page" })).text)![1]);
  for (const [board, html] of [["Menu", menu()], ["Pay", "<h1>Payment</h1>"]] as const) await a.call("write", { design: D, board, html, width: 400, height: 300 });
  const c = await post("comment", { board: `${D}/menu`, el: "e2", text: "A shorter title", to: id, send: true }); await a.call("comments", {}); await a.call("answer", { comment: `${D}#c1`, state: "done", text: "It says Loaf." }); await post("keep", { ids: [c.id] });
  expect(await fetch(`${x.at}/api/brief?ref=${D}`).then(r => r.json())).toMatchObject({ acts: ["menu"], settled: [{ boards: ["menu"], n: 1 }] });
  const wait = fetch(`${x.at}/hook/wait?session=${id}`).then(r => r.text()); await Bun.sleep(100); await post("build", { design: D, boards: ["menu", "pay"], to: id, note: "The menu goes at /menu." }); const got = await wait;
  for (const w of ["handed you a design to build", `${D}/menu  Menu, 400×300, revision 1`, "They said: The menu goes at /menu.", "react when they are used: menu.", "A shorter title Agent: It says Loaf.", "canvas_built"]) expect(got).toContain(w);
  // Told once is enough, but it isn't lost until it was fetched.
  expect((await view()).pages[0]).toMatchObject({ state: "sent", handed_at: expect.any(Number) }); expect((await a.call("comments", {})).text).toContain("handed you a design"); expect((await a.call("comments", {})).text).toContain("No comments"); expect((await view()).pages[0].state).toBe("working");
  for (const [args, says] of [[{ state: "built" }, "Give a picture"], [{ state: "built", picture: join(work, "notes.txt") }, "isn't a picture"], [{ state: "built", picture: "menu.png" }, "full path"], [{ state: "built", picture: join(work, "menu.png"), address: "javascript:alert(1)" }, "web address"], [{ state: "built", picture: join(work, "menu.png"), address: "file:///etc/hosts" }, "web address"], [{ state: "question", picture: join(work, "menu.png") }, "goes with state built"]] as const) expect(await a.call("built", { board: `${D}/menu`, text: "x", ...args })).toMatchObject({ error: true, text: expect.stringContaining(says) });
  expect((await a.call("built", { board: `${D}/menu`, state: "built", text: "Follows it.", picture: join(work, "tall.png") })).text).toContain("don't line up");
  const ok = (await a.call("built", { board: `${D}/menu`, state: "built", text: "Follows it.", picture: join(work, "menu.png"), address: "http://localhost:3000/menu" })).text; expect(ok).toContain("beside revision 1"); expect(ok).not.toContain("line up");
  const p = (await view()).pages[0], pic = await fetch(`${x.at}/image/${p.image}`); expect(p).toMatchObject({ w: 800, h: 600, url: "http://localhost:3000/menu" }); expect(pic.headers.get("content-type")).toBe("image/png");
  await post("comment", { board: `${D}/menu`, rect: { x: 10, y: 20, w: 100, h: 30 }, text: "Make this like the design", to: id, send: true, built: { name: "Loaf", el: "e2" } });
  const said = (await a.call("comments", {})).text; for (const w of [`${D}#c2 on the built page of board ${D}/menu`, "x 10, y 20, 100×30", "the design has element e2 (Loaf)", join(x.home, "images", p.image), "http://localhost:3000/menu", 'canvas_look with board', "call canvas_answer with it as picture"]) expect(said).toContain(w); expect(said).not.toContain("canvas_edit, then");
  expect((await a.call("answer", { comment: `${D}#c2`, state: "done", text: "Done.", picture: join(work, "menu.png") })).text).toContain("the same picture as before"); expect((await a.call("answer", { comment: `${D}#c2`, state: "done", text: "Done.", picture: join(work, "new.png") })).text).toBe("The person will see it as done."); expect((await view()).pages[0].image).not.toBe(p.image);
  await a.call("built", { board: `${D}/pay`, state: "question", text: "Who is signed in?", options: ["Nobody"] }); await post("answer-page", { board: `${D}/pay`, text: "Nobody" }); expect((await a.call("read", { board: `${D}/pay` })).text).toContain("answered your question"); expect((await a.call("comments", {})).text).toContain("You: Who is signed in?\nThe person: Nobody");
}, 20_000);
test("a page that was built because of a chat shows up too", async () => {
  const a = await new Agent(x.at, "Cursor").join(); await a.call("open", { dir: work, design: "Side door" }); await a.call("write", { design: "loaf/side-door", board: "Pay", html: pay, width: 400, height: 300 });
  expect((await a.call("built", { board: "loaf/side-door/pay", state: "built", text: "Follows it.", picture: join(work, "menu.png") })).error).toBe(false); expect(await fetch(`${x.at}/api/design?ref=loaf/side-door`).then(r => r.json())).toMatchObject({ pages: [{ state: "built", now: true }], needing: [{ slug: "pay" }] });
});
