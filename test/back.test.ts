/** Nothing you write is lost, and what you sent can be taken back: in the store, for the agent, and in a real Chrome. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Deliver } from "../src/deliver";
import { Store, type Design, type Session } from "../src/store";
import type { Draft } from "../src/ui/board";
import { offLine, stillToBuild } from "../src/ui/built";
import * as drafts from "../src/ui/drafts";
import { keep, recall } from "../src/ui/keep";
import type { Comment } from "../src/ui/lib";
import * as words from "../src/ui/unsent";
import { browser, hasChrome } from "./browser";
import { Agent, Service, png } from "./helper";
import { menu, pay } from "./loaf";

/* ---- what you are writing ---- */
describe("a comment you began", () => {
  const R = "loaf/order-page"; let board = 0; beforeEach(() => { board++; });
  const draft = (el: string | null, text = "", x: Partial<Draft> = {}): Draft => ({ board, el, rect: null, name: el ?? "Area", text, ...x }), area = (x: number, w = 100, text = "") => draft(null, text, { rect: { x, y: 0, w, h: 100 } });
  const now = (b = board) => drafts.opened(R, b);
  test("each board has its own, also after a reload", () => {
    drafts.begin(R, draft("a", "Bigger")); board++; drafts.begin(R, draft("b", "Bluer")); drafts.reloaded(); expect(now()!.text).toBe("Bluer"); expect(now(board - 1)!.text).toBe("Bigger"); expect(now(999)).toBeNull();
    drafts.sent(R, board); drafts.reloaded(); expect(now()).toBeNull(); expect(now(board - 1)!.text).toBe("Bigger");
  });
  test("closed, it comes back on the same thing and nowhere else, and an empty one just closes", () => {
    drafts.begin(R, draft("a", "Bigger", { steps: [] })); expect(drafts.shut(R, board)!.text).toBe("Bigger"); expect(now()).toBeNull(); drafts.reloaded(); expect(now()).toBeNull();
    drafts.begin(R, draft("b")); expect(now()!.text).toBe(""); expect(drafts.shut(R, board)).toBeNull(); drafts.begin(R, draft("a")); expect(now()).toMatchObject({ text: "Bigger" }); drafts.sent(R, board); drafts.begin(R, draft("a")); expect(now()!.text).toBe("");
  });
  test("what is written moves along to another thing, and what was put away there stays", () => {
    drafts.begin(R, draft("a", "First")); drafts.shut(R, board); drafts.begin(R, draft("b", "Second")); drafts.begin(R, draft("a", "Second")); expect(now()!.text).toBe("Second"); drafts.sent(R, board); drafts.begin(R, draft("a")); expect(now()!.text).toBe("First");
  });
  test("undo opens it again as it was, and puts away what was begun meanwhile", () => {
    drafts.begin(R, draft("a", "First", { steps: [] })); const d = drafts.shut(R, board)!; drafts.begin(R, draft("b", "Second")); drafts.reopen(R, d); expect(now()).toEqual(d); drafts.sent(R, board); drafts.begin(R, draft("a")); expect(now()!.text).toBe(""); drafts.begin(R, draft("b")); expect(now()!.text).toBe("Second");
  });
  test("nearly the same area is the same thing, and a page isn't its drawing", () => {
    expect(drafts.sameThing(area(0), area(10))).toBe(true); expect(drafts.sameThing(area(0), area(60))).toBe(false); expect(drafts.sameThing(area(0), area(0, 1000))).toBe(false); expect(drafts.sameThing(area(0), draft("a"))).toBe(false); expect(drafts.sameThing(area(0), { ...area(0), built: { name: "Loaf" } })).toBe(false); expect(drafts.sameThing(draft("a", "", { inside: "0" }), draft("a"))).toBe(false); expect(drafts.sameThing(draft("a"), { ...draft("a"), board: 999 })).toBe(false);
  });
  test("an empty box isn't there when you come back, and one with words is", () => { drafts.begin(R, draft("a")); drafts.left(R, board); expect(now()).toBeNull(); drafts.begin(R, draft("a", "Words")); drafts.left(R, board); expect(now()!.text).toBe("Words"); });
  test("the one that was kept before this, for the whole design, is still there", () => { const ref = "loaf/older"; keep(`draft ${ref}`, JSON.stringify(draft("a", "From before"))); expect(drafts.opened(ref, 999)).toBeNull(); expect(drafts.opened(ref, board)!.text).toBe("From before"); expect(recall(`draft ${ref}`)).toBeNull(); drafts.reloaded(); expect(drafts.opened(ref, board)!.text).toBe("From before"); });
  test("something else in its place is no draft", () => { keep(`draft ${R} ${board}`, "{"); expect(now()).toBeNull(); drafts.reloaded(); keep(`draft ${R} ${board}`, '[null, 3, {"text": 1}]'); expect(now()).toBeNull(); });
});
describe("a reply or an edit you began", () => {
  let id = 100; beforeEach(() => { id++; });
  const c = (state: string, edits: number | null = null, ...msgs: string[]) => ({ id, at: 5, state, edits, msgs: (msgs.length ? msgs : ["Make it blue"]).map(text => ({ who: "you", text, options: null })) }) as unknown as Comment;
  test("closed, it is there again from the same button and after a reload, but not open by itself", () => {
    words.write(c("done"), "reply"); words.type(c("done"), "Still dark"); expect(words.shut(c("done"))!.text).toBe("Still dark"); words.reloaded(); expect(words.unsent(c("done"))).toBeNull(); words.write(c("done"), "reply"); expect(words.unsent(c("done"))).toMatchObject({ text: "Still dark", fresh: true });
    words.reloaded(); expect(words.unsent(c("done"))).toMatchObject({ text: "Still dark", fresh: false }); words.write(c("done"), null); words.reloaded(); expect(words.unsent(c("done"))).toBeNull();
  });
  test("nothing written, or an edit that changes nothing, isn't kept", () => { words.write(c("asked"), "reply"); expect(words.shut(c("asked"))).toBeNull(); words.write(c("waiting", 0), "edit"); expect(words.shut(c("waiting", 0))).toBeNull(); });
  test("it stays while the agent goes on with the comment", () => { words.write(c("done"), "reply"); words.type(c("done"), "Still dark"); expect(words.unsent(c("working"))!.text).toBe("Still dark"); expect(words.unsent(c("kept"))).toBeNull(); expect(words.unsent(c("done"))!.text).toBe("Still dark"); });
  test("an edit that comes too late goes on as something added, unless nothing was changed", () => {
    words.write(c("sent", 0), "edit"); expect(words.unsent(c("sent"))).toBeNull(); words.type(c("sent", 0), "Make it green"); expect(words.unsent(c("sent"))).toMatchObject({ mode: "reply", late: true, text: "Make it green" });
  });
  test("a reply that is edited starts with the reply", () => { words.write(c("sent", 1, "Make it blue", "Darker"), "edit"); expect(words.unsent(c("sent", 1, "Make it blue", "Darker"))!.text).toBe("Darker"); });
  test("a new comment with the number of a deleted one starts empty", () => { words.write(c("waiting", 0), "edit"); words.type(c("waiting", 0), "Other"); expect(words.unsent({ ...c("waiting", 0), at: 6 })).toBeNull(); });
});

/* ---- what is kept, and what the agent hears ---- */
describe("taking back what was sent", () => {
  let dir: string, s: Store, d: Design, one: Session, two: Session, codex: Session; const PIC = { image: `${"a".repeat(40)}.png`, w: 400, h: 300 };
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "tackboard-back-")); s = new Store(dir); d = await s.tx(() => s.design(s.project("/work/loaf", "loaf").id, "Order page")); [one, two, codex] = await s.tx(() => [s.session("claude", "one"), s.session("claude", "two"), s.session("codex", "three")]);
    for (const b of ["Menu", "Pay", "Basket"]) await draw(b);
  });
  let runs: Deliver[] = []; const deliver = (cmd = "true") => { const v = new Deliver(s, cmd); runs.push(v); return v; };
  afterEach(() => { for (const v of runs) v.stop(); runs = []; s.close(); rmSync(dir, { recursive: true, force: true }); });
  const draw = (board: string, html = "<main><h1>Loaf</h1></main>", base?: number) => s.tx(() => s.write(d, { board, html, w: 400, h: 300, base }, one.id)), B = (slug: string) => s.boards(d.id).find(b => b.slug === slug)!;
  const now = (id: number) => s.get<any>("select * from comment where id=?", id)!, seen = (id: number) => s.view(d).comments.find(c => c.id === id), said = (id: number) => s.messages(id).map(m => m.text);
  const send = async (to = one.id) => { const c = await s.tx(() => { const c = s.comment(d, B("menu"), { el: "e2", text: "Bigger", to, state: "waiting" }); s.send([c.id]); return c; }); return c.id; };
  const fetch_ = (id: number) => s.tx(() => { const c = s.waitingFor(now(id).to_session).find(c => c.id === id)!; s.handed([c]); }), answer = (id: number, state: "done" | "question" | "working" = "done", who = one) => s.tx(() => s.answer(now(id), who.id, { state, text: state === "working" ? "" : "Done." }));
  const back = (id: number) => s.tx(() => s.takeBack(now(id))), undo = (id?: number) => s.tx(() => s.undo(id === undefined ? { design: d.id } : { id })), reply = (id: number, text: string) => s.tx(() => s.reply(now(id), text)), edit = (id: number, text: string) => s.tx(() => s.editDraft(now(id), { text }));

  test("until an agent has it, a comment can be edited, and the agent gets only the new words", async () => {
    const id = await send(); expect(seen(id)).toMatchObject({ edits: 0, reply: false }); await edit(id, "Smaller"); const [c] = s.waitingFor(one.id); expect(said(c!.id)).toEqual(["Smaller"]); await expect(edit(id, " ")).rejects.toThrow("empty");
    await expect(s.tx(() => s.editDraft(now(id), { delete: true }))).rejects.toThrow("Take it back"); await fetch_(id); expect(seen(id)!.edits).toBeNull(); await expect(edit(id, "Late")).rejects.toThrow("Add to it instead"); expect(said(id)).toEqual(["Smaller"]);
  });
  test("taken back before anyone had it, no agent hears of it, and undo sends it out again", async () => {
    const id = await send(), v = deliver(), { decision } = await back(id); expect(s.waitingFor(one.id)).toEqual([]); expect(seen(id)).toBeUndefined(); expect(v.reminder(one.id)).toBe(""); expect(s.decided(B("menu")).items).toMatchObject([{ kind: "comment", back: true, text: "Bigger", undo: decision }]); expect(s.view(d).decided[B("menu").id]!.n).toBe(1);
    await expect(answer(id)).rejects.toThrow("took #c1 back"); await expect(back(id)).rejects.toThrow("already"); await expect(edit(id, "x")).rejects.toThrow("took that comment back"); await expect(reply(id, "x")).rejects.toThrow("took that comment back");
    expect(await undo()).toMatchObject({ kind: "withdraw", board: "menu", again: true }); expect(s.waitingFor(one.id)).toHaveLength(1); expect(s.decided(B("menu")).items).toEqual([]); await answer(id); expect(now(id).state).toBe("done");
  });
  test("an agent that has it is told once to leave it, and it goes out again when that is undone", async () => {
    const v = deliver(), id = await send(); await answer(id, "working"); const { decision } = await back(id), told = v.reminder(one.id); expect(told).toContain("The person took back loaf/order-page#c1. Leave it"); expect(told).not.toContain("another agent"); await Bun.sleep(20); expect(v.reminder(one.id)).toBe("");
    expect(await undo(decision)).toMatchObject({ again: true }); expect(now(id)).toMatchObject({ state: "sent", handed_at: null, withdrawn: null }); await answer(id);
  });
  test("undone before the agent heard, it never notices", async () => { const v = deliver(), id = await send(); await answer(id, "working"); await back(id); expect(await undo()).toMatchObject({ again: false }); expect(now(id).state).toBe("working"); expect(v.reminder(one.id)).toBe(""); });
  test("a question can be dropped, and is open again after undo", async () => { const id = await send(); await answer(id, "question"); await back(id); expect(s.yours()).toEqual([]); await undo(); expect(now(id).state).toBe("asked"); expect(s.yours()).toHaveLength(1); });
  test("a reply nobody read is taken back by itself, and the comment is as it was", async () => {
    const id = await send(); await answer(id); const was = now(id); await draw("menu", "<main><h1>New</h1></main>", 1); await reply(id, "Bigger still"); expect(seen(id)).toMatchObject({ state: "sent", edits: 2, reply: true }); await edit(id, "Much bigger"); expect(said(id)).toEqual(["Bigger", "Done.", "Much bigger"]);
    expect(await back(id)).toEqual({}); expect({ ...now(id), updated: 0 }).toEqual({ ...was, updated: 0 }); expect(said(id)).toEqual(["Bigger", "Done."]); expect(seen(id)!.same).toBe(false);
    await expect(back(id)).rejects.toThrow("finished"); await reply(id, "Again"); await fetch_(id); await back(id); expect(now(id).withdrawn).not.toBeNull(); // Read, so all of it goes.
  });
  test("what is added goes to the agent, one step back at a time", async () => {
    const id = await send(); await answer(id, "working"); await reply(id, "And bluer"); await reply(id, "And rounder"); expect(s.waitingFor(one.id)).toHaveLength(1); await back(id); expect(said(id)).toEqual(["Bigger", "And bluer"]); expect(now(id).state).toBe("sent"); await back(id); expect(now(id)).toMatchObject({ state: "working", undo_to: null }); await back(id); expect(now(id).state).toBe("kept");
  });
  test("given to another agent, it is the whole comment that can be taken back, and both hear it", async () => {
    const v = deliver(), id = await send(); await answer(id, "question"); await reply(id, "Blue"); await s.tx(() => s.giveTo(now(id), two.id)); expect(seen(id)).toMatchObject({ reply: false, edits: 2 }); await fetch_(id); await back(id); for (const x of [one, two]) expect(v.reminder(x.id)).toContain("took back loaf/order-page#c1");
  });
  test("what was taken back isn't settled, for a builder or in a version", async () => { const id = await send(); await answer(id, "working"); await back(id); expect(s.brief(d).settled).toEqual([]); expect(s.view(d).versions[0]!.asked).toEqual([]); });
  test("a built page is to be checked again when the remark about it is taken back", async () => {
    await s.tx(() => s.handOver(d, { boards: ["menu"], to: one.id })); await s.tx(() => s.built(d, B("menu"), one.id, { state: "built", text: "Here.", picture: PIC })); const at = () => s.page(B("menu").id)!.state, off = () => s.tx(() => { const c = s.comment(d, B("menu"), { rect: { x: 0, y: 0, w: 9, h: 9 }, text: "Off", to: one.id, state: "waiting", built: { name: "Loaf" } }); s.send([c.id]); return c.id; });
    const a = await off(); expect(at()).toBe("kept"); const b = await off(); await back(a); expect(at()).toBe("kept"); await back(b); expect(at()).toBe("built"); await undo(); expect(at()).toBe("kept");
  });

  /* A Codex that takes a while to take a message. */
  const slow = async (sec: number) => { const f = join(dir, "slow.sh"); await Bun.write(f, `#!/bin/sh\necho "$5" >> "${dir}/told"\nsleep ${sec}\n`); chmodSync(f, 0o755); return f; }, heard = () => Bun.file(join(dir, "told")).text().catch(() => ""), until = async (f: () => unknown) => { for (const end = Date.now() + 5000; !(await f()); ) { if (Date.now() > end) throw new Error("It never happened."); await Bun.sleep(10); } };
  test("Codex gets a message that it is to stop, and one that waits is told at once", async () => {
    const v = deliver(await slow(0)), id = await send(codex.id); await until(() => now(id).handed_at); await back(id); await until(async () => (await heard()).includes("took back loaf/order-page#c1")); await until(() => !s.passedFrom(codex.id).length); expect(v.reminder(codex.id)).toBe("");
    const other = await send(); await answer(other, "working"); const wait = v.wait(one.id, 3000); await back(other); expect(await wait).toContain("took back loaf/order-page#c2");
  });
  test("taken back while it is on its way to Codex, it hears that right after", async () => {
    const v = deliver(await slow(.3)), id = await send(codex.id); await until(async () => (await heard()).includes("Bigger")); await back(id); await until(async () => (await heard()).includes("took back loaf/order-page#c1"));
    const b = await send(codex.id); await until(() => now(b).handed_at); await answer(b, "done", codex); await reply(b, "More red"); await until(async () => (await heard()).includes("More red")); await back(b); await until(() => s.passedFrom(codex.id).length); expect(v.reminder(codex.id)).toContain("took back the last thing they said about loaf/order-page#c2"); expect(now(b).state).toBe("done");
  });

  const give = (boards: string[], to = one.id, note = "") => s.tx(() => s.handOver(d, { boards, to, note })), off = () => s.tx(() => s.callOff(d)), pages = () => s.view(d).pages.map(p => [s.get<any>("select slug from board where id=?", p.board_id).slug, p.state]).sort(), show = (slug: string, who = one) => s.tx(() => s.built(d, B(slug), who.id, { state: "built", text: "Here.", picture: PIC }));
  test("a hand-over is undone as if it never was", async () => {
    const v = deliver(), was = pages(), { decision } = await give(["menu", "pay"], one.id, "At /menu"); expect(pages()).toHaveLength(3); expect(await undo(decision)).toMatchObject({ kind: "build", board: null, off: { boards: 2, stays: 0, told: false, note: "At /menu" } }); expect(pages()).toEqual(was); expect(s.toBuild(one.id)).toEqual([]); expect(v.reminder(one.id)).toBe("");
    await expect(undo(decision)).rejects.toThrow("already undone"); await expect(off()).rejects.toThrow("already"); await show("menu"); // It never heard of the build, so this is one it was asked for in a chat.
  });
  test("once an agent has begun it is told to stop, a page it still sends is refused, and what is built stays", async () => {
    const v = deliver(); await give(["menu", "pay"]); await s.tx(() => s.gotPages(s.toBuild(one.id), true)); await show("menu"); expect(await off()).toMatchObject({ boards: 1, stays: 1, told: true }); expect(pages()).toEqual([["basket", "out"], ["menu", "built"]]);
    const told = v.reminder(one.id); expect(told).toContain("took back loaf/order-page/pay, which you were given to build. Stop building it"); expect(told).not.toContain("/menu"); await expect(show("pay")).rejects.toThrow("took Pay back before it was built"); expect(pages()).toHaveLength(2); await show("pay", two);
    await draw("pay", "<main><h1>Other</h1></main>", 1); await give(["pay"]); await show("pay"); // Handed over again, it may.
  });
  test("a board that was built before is as it was then", async () => {
    await give(["menu"]); await show("menu"); await s.tx(() => s.keepPage(d, B("menu"))); await draw("menu", "<main><h1>New</h1></main>", 1); const was = { ...s.page(B("menu").id)!, updated: 0 }; await give(["menu"], two.id); await s.tx(() => s.gotPages(s.toBuild(two.id), true)); await s.tx(() => s.built(d, B("menu"), two.id, { state: "question", text: "Where?" })); expect(s.yours()).toHaveLength(1);
    await off(); expect({ ...s.page(B("menu").id)!, updated: 0 }).toEqual({ ...was, undo_to: null }); expect(s.yours()).toEqual([]); expect(s.view(d).pages.find(p => p.board_id === B("menu").id)!.now).toBe(false);
  });
  test("when all of it is built there is nothing to take back, and a stray key doesn't stop a build", async () => { const { decision } = await give(["menu"]); await expect(undo()).rejects.toThrow("nothing to undo"); expect(pages()).toContainEqual(["menu", "sent"]); await show("menu"); await expect(undo(decision)).rejects.toThrow("built or taken back already"); });
  test("taken back while it is on its way to Codex, it is told to stop", async () => { deliver(await slow(.3)); await give(["menu"], codex.id); await until(async () => (await heard()).includes("handed you a design")); await off(); await until(async () => (await heard()).includes("Stop building it")); await expect(show("menu", codex)).rejects.toThrow("took Menu back"); });
  test("designs saved before this open, and what was handed over then can be taken back", async () => {
    await give(["menu"]); const id = await send(); s.db.exec("drop table called_off; alter table page drop column undo_to; alter table comment drop column undo_to; alter table comment drop column withdrawn"); s.close(); s = new Store(dir); expect((s.db.query("pragma user_version").get() as any).user_version).toBe(1);
    expect(seen(id)).toMatchObject({ edits: 0, reply: false }); await off(); expect(pages()).toEqual([]); await answer(id, "working"); await back(id); expect(seen(id)).toBeUndefined();
  });
  test("a session that is found again under another number is still told to stop", async () => { const x = await s.tx(() => s.session("claude", null)); await give(["menu"], x.id); await s.tx(() => s.gotPages(s.toBuild(x.id), true)); await off(); await s.tx(() => s.bindSession(x.id, "one")); expect(s.offFrom(one.id)).toHaveLength(1); });
});
test("what is said after a build is taken back", () => {
  expect(offLine({ boards: 1, told: false, stays: 0 })).toBe("1 board is taken back."); expect(offLine({ boards: 3, told: true, stays: 2 })).toBe("3 boards are taken back. The agent is told to stop. What is built stays.");
  const p = (state: string, build_id: number | null = 1) => ({ state, build_id }) as any; expect(stillToBuild({ pages: [p("sent"), p("working"), p("asked"), p("asked", null), p("built"), p("kept"), p("out", null)] })).toBe(3);
});

/* ---- with the service, as an agent and as the person ---- */
let s: Service, a: Agent, b: Awaited<ReturnType<typeof browser>>, work: string, made = 0;
beforeAll(async () => { s = await Service.start(); if (hasChrome) { b = await browser(); await b.size(1440, 900); } a = await new Agent(s.at).join(); work = join(s.home, "work", "loaf"); mkdirSync(work, { recursive: true }); await Bun.write(join(work, "one.png"), png(1000, 640)); }, 30_000);
afterAll(async () => { await Promise.all([s?.end(), b?.end()]); });
const call = async (name: string, args: object) => { const r = await a.call(name, args); if (r.error) throw new Error(r.text); return r.text; }, api = (ref: string) => fetch(`${s.at}/api/design?ref=${ref}`).then(r => r.json()) as Promise<any>;
const post = async (p: string, body: object) => { const r = await fetch(`${s.at}/api/${p}`, { method: "POST", body: JSON.stringify(body) }); if (!r.ok) throw new Error(await r.text()); return r.json().catch(() => null) as any; };
const design = async () => { const ref = `loaf/order-page-${++made}`; await call("open", { dir: work, design: `Order page ${made}` }); for (const [board, html] of [["Menu", menu()], ["Pay", pay]] as const) await call("write", { design: ref, board, html, width: 1000, height: 640 }); for (const x of (await api(ref)).boards) await post("seen", { board: x.id, rev: x.rev }); return ref; };
const comment = async (ref: string, text = "Bigger") => { const id = (await api(ref)).sessions[0].id; return (await post("comment", { board: `${ref}/menu`, el: "e4", text, to: id, send: true })).id as number; };
const built = (ref: string, board: string) => a.call("built", { board: `${ref}/${board}`, state: "built", text: "Follows it.", picture: join(work, "one.png") });
test("an agent that answers what was taken back gets a sentence, and one that missed an addition gets it first", async () => {
  const ref = await design(), id = await comment(ref); await call("comments", {}); await post("reply", { id, text: "And rounder" }); const late = await call("answer", { comment: `${ref}#c1`, state: "done", text: "Bigger now." }); for (const w of ["wasn't saved yet", "The person: Bigger\nThe person: And rounder", "canvas_answer again"]) expect(late).toContain(w); expect((await api(ref)).comments[0]).toMatchObject({ state: "working", msgs: [{}, {}] });
  await post("take-back", { id }); const r = await a.call("answer", { comment: `${ref}#c1`, state: "done", text: "Both done." }); expect(r).toMatchObject({ error: true, text: expect.stringContaining("The person took #c1 back, so leave it.") }); expect(await call("comments", {})).toContain(`took back ${ref}#c1`);
  const to = (await api(ref)).sessions[0].id; await post("build", { design: ref, boards: ["menu", "pay"], to }); expect(await call("comments", {})).toContain("handed you a design"); await post("stop-build", { design: ref }); expect(await built(ref, "menu")).toMatchObject({ error: true, text: expect.stringContaining("took Menu back before it was built") }); expect(await call("read", { board: `${ref}/menu` })).toContain("Stop building them"); expect((await api(ref)).pages).toEqual([]);
}, 20_000);

const shots = process.env.TACKBOARD_SHOTS, shot = (n: string) => (shots ? b.shot(join(shots, `${n}.png`)) : null);
const flat = (sel: string) => `(document.querySelector(${JSON.stringify(sel)})?.innerText??"").replace(/\\s+/g," ").trim()`, text = (sel: string) => b.js(flat(sel)) as Promise<string>, says = (sel: string, t: string) => b.until(`${flat(sel)}.includes(${JSON.stringify(t)})`), gone = (sel: string) => b.until(`!document.querySelector(${JSON.stringify(sel)})`), there = (sel: string) => b.until(`!!document.querySelector(${JSON.stringify(sel)})`);
const settled = () => b.js(`document.activeElement.blur(),new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(ok,60))))`), press = async (label: string, within = ".said") => { await b.until(`[...document.querySelectorAll(${JSON.stringify(`${within} button`)})].some(x=>x.innerText.trim().startsWith(${JSON.stringify(label)}))`); await b.js(`[...document.querySelectorAll(${JSON.stringify(`${within} button`)})].find(x=>x.innerText.trim().startsWith(${JSON.stringify(label)})).click()`); };
const open = async (ref: string, board = "") => { await b.go(`${s.at}/${ref}${board && `/${board}`}`); await b.until(board ? `!!document.querySelector(".stage iframe")?.contentDocument?.querySelector("[data-id]")` : `!!document.querySelector(".pic")`); await settled(); }, row = (slug: string) => b.js(`document.querySelector('.row[href$="/${slug}"]').click()`);
const point = async (x: number, y: number) => { const r = await b.js(`(r=>({x:r.x,y:r.y,k:r.width/1000}))(document.querySelector(".stage").getBoundingClientRect())`); await b.mouse(r.x + x * r.k, r.y + y * r.k); await there(".pop"); }, field = `document.querySelector(".pop textarea")?.value`;
const RYE = [459, 196] as const, LOAF = [60, 54] as const;

test.if(hasChrome)("a comment you began is there after a reload, after Esc and after Undo, and leaving the board adds it", async () => {
  const ref = await design(); await open(ref, "menu"); await point(...RYE); await b.type("Say when it is back"); await settled(); await shot("back-draft");
  await b.js("location.reload()"); await b.until(`${field}==="Say when it is back"`); await b.key("Escape"); await gone(".pop"); await says(".corner", "Not added. What you wrote is kept."); await shot("back-kept"); await settled(); await b.key("z", 4); await b.until(`${field}==="Say when it is back"`);
  // The button in the box does the same. Something else starts empty, and the same thing goes on with it.
  await b.js(`document.querySelector('.pop [aria-label=Close]').click()`); await gone(".pop"); await point(...LOAF); expect(await b.js(field)).toBe(""); await b.key("Escape"); await gone(".pop"); await b.js("location.reload()"); await b.until(`!!document.querySelector(".stage iframe")?.contentDocument?.querySelector("[data-id]")`); await settled(); expect(await b.js(`!document.querySelector(".pop")`)).toBe(true); await point(...RYE); expect(await b.js(field)).toBe("Say when it is back");
  // From another board, Undo leads back to it.
  await b.key("Escape"); await gone(".pop"); await row("pay"); await b.until(`location.pathname.endsWith("/pay")`); await press("Undo", ".corner"); await b.until(`location.pathname.endsWith("/menu")&&${field}==="Say when it is back"`); expect((await api(ref)).comments).toEqual([]);
  // Leaving with words in the box adds them, like going on to something else on the board does. Nothing goes to the agent.
  await settled(); await row("pay"); await gone(".pop"); await says(".said-under", "Say when it is back"); expect((await api(ref)).comments).toMatchObject([{ state: "waiting", msgs: [{ text: "Say when it is back" }] }]); await row("menu"); await b.until(`location.pathname.endsWith("/menu")`); await b.until(`!!document.querySelector(".stage iframe")?.contentDocument?.querySelector("[data-id]")`); await settled(); await point(...RYE); expect(await b.js(field)).toBe(""); expect(b.errs).toEqual([]);
}, 40_000);
test.if(hasChrome)("using the board, or neither of two versions, keeps what you were writing", async () => {
  const ref = await design(); await open(ref, "menu"); await point(...RYE); await b.type("Keep me"); await settled(); await press("Use", ".strip"); await there(".run.can"); await says(".corner", "What you wrote is kept"); await press("Undo", ".corner"); await b.until(`${field}==="Keep me"&&!document.querySelector(".run.can")`); await settled();
  // Two agents change the basket from the same drawing. What you were writing about something else is added, and what you want instead starts empty. Closing that keeps it too.
  const other = await new Agent(s.at, "codex", "two").join(); for (const [who, text] of [[a, "Basket"], [other, "Your basket"]] as const) await who.call("edit", { board: `${ref}/menu`, base: 1, edits: [{ el: "e4", text }] });
  await says(".sidebar", "at the same time"); await press("Neither"); await b.until(`${field}===""&&document.querySelector(".pop").innerText.includes("Basket")`); await b.type("One word"); await b.key("Escape"); await gone(".pop"); await says(".corner", "What you wrote is kept"); await press("Neither"); await b.until(`${field}==="One word"`);
  await b.key("Enter"); await says(".corner", "Neither version is kept. Your comment is added."); await gone(".pop"); const now = await api(ref); expect(now.comments).toMatchObject([{ el: "e10", msgs: [{ text: "Keep me" }] }, { el: "e4", msgs: [{ text: "One word" }] }]); expect(now.variants).toEqual([]); expect(b.errs).toEqual([]);
}, 30_000);
test.if(hasChrome)("neither of two versions, when the board is the one without it, is a comment on where it was", async () => {
  const ref = await design(), other = await new Agent(s.at, "codex", "three").join(); await other.call("edit", { board: `${ref}/menu`, base: 1, edits: [{ el: "e4", remove: true }] }); await call("edit", { board: `${ref}/menu`, base: 1, edits: [{ el: "e4", text: "Your basket" }] });
  await open(ref, "menu"); await says(".sidebar", "the other removed it"); await press("Neither"); await there(".pop"); await there(".stage > .mark"); await b.type("A smaller one"); await b.key("Enter"); await says(".corner", "Neither version is kept. Your comment is added."); await gone(".pop");
  const now = await api(ref); expect(now.variants).toEqual([]); expect(now.comments).toMatchObject([{ el: null, rect: { w: expect.any(Number) }, msgs: [{ text: "A smaller one" }] }]); expect(b.errs).toEqual([]);
}, 20_000);
test.if(hasChrome)("a sent comment is edited, added to, taken back and undone, where it is", async () => {
  const ref = await design(), line = () => b.js(`document.querySelector(".said .word").click()`); await comment(ref); await open(ref, "menu"); await says(".said", "Sent"); await line(); await says(".said", "Take back"); expect(await text(".said")).toContain("Edit"); await shot("back-sent"); await press("Edit"); await b.until(`document.activeElement.value==="Bigger"`); await b.type(" and blue"); await b.key("Enter"); await says(".said", "Bigger and blue"); await gone(".said textarea");
  // An edit that is still open when the agent fetches the comment goes on as an addition.
  await press("Edit"); await b.until(`document.activeElement.matches(".said textarea")`); await b.type(", please"); expect(await call("comments", {})).toContain("The person: Bigger and blue"); await says(".said", "Claude Code has your comment now. This is sent as something you add."); await b.key("Escape"); await says(".corner", "Not sent. What you wrote is kept."); await b.js("location.reload()"); await says(".said", "Working"); await line(); await says(".said", "is on it"); await shot("back-working"); await press("Add to it"); await b.until(`document.activeElement.value==="Bigger and blue, please"`); await b.js(`document.activeElement.select()`); await b.type("Rounder too"); await b.key("Enter"); await says(".said", "Take back reply"); await shot("back-reply");
  await press("Take back reply"); await b.until(`document.activeElement.value==="Rounder too"`); await says(".said", "is on it"); expect((await api(ref)).comments[0].msgs).toHaveLength(1); await press("Cancel"); await gone(".said textarea");
  await press("Take back"); await says(".corner", "Your comment is taken back. Claude Code is told to leave it."); await shot("back-taken"); expect((await api(ref)).comments).toEqual([]); await press("Decided"); await says(".decided", "You took this back."); await settled(); await b.key("z", 4); await says(".corner", "Your comment is back."); await says(".said", "Working"); expect(b.errs).toEqual([]);
}, 40_000);
test.if(hasChrome)("a reply you began outlives a reload", async () => {
  const ref = await design(); await comment(ref); await call("comments", {}); await call("answer", { comment: `${ref}#c1`, state: "done", text: "Bigger now." }); await open(ref, "menu"); await press("Not yet"); await b.until(`document.activeElement.matches(".said textarea")`); await b.type("Still small"); await b.js("location.reload()"); await b.until(`document.querySelector(".said textarea")?.value==="Still small"`); expect(await b.js(`!document.activeElement.matches("textarea")`)).toBe(true); await press("Cancel"); await says(".corner", "Not sent. What you wrote is kept."); await press("Undo", ".corner"); await b.until(`document.activeElement.value==="Still small"`); expect(b.errs).toEqual([]);
}, 30_000);
test.if(hasChrome)("a hand-over is undone from its notice, and later from where it was sent, note and all", async () => {
  const ref = await design(); await open(ref); await says(".foot", "Ready to build"); await press("Ready to build", ".foot"); await there(".give"); await b.type("It goes at /menu"); await b.key("Enter"); await says(".corner", "Sent 2 boards to Claude Code."); await says(".foot", "2 boards still to build"); await shot("back-build"); await settled(); await b.key("z", 4); await says(".corner", "2 boards are taken back."); await says(".foot", "Ready to build"); expect((await api(ref)).pages).toEqual([]);
  await press("Ready to build", ".foot"); await there(".give"); expect(await b.js(`document.querySelector(".give textarea").value`)).toBe("It goes at /menu"); await b.key("Enter"); await gone(".give"); await call("comments", {}); expect((await built(ref, "menu")).error).toBe(false); await says(".foot", "1 board still to build"); await press("Take back", ".foot"); await says(".corner", "1 board is taken back. The agent is told to stop. What is built stays."); await gone(".unbuilt"); expect((await api(ref)).pages.map((p: any) => p.state)).toEqual(["built"]); await shot("back-stopped");
  await b.size(760, 900); await b.until(`document.documentElement.scrollWidth<=760`); await b.size(1440, 900); expect(b.errs).toEqual([]);
}, 40_000);
