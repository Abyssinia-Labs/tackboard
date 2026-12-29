/** One comment on all boards of a design: what an agent hears, what counts as changed, and one decision for all of it. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe as say, handover } from "../src/deliver";
import { type Design, type Session, Store } from "../src/store";
import { type Comment, markOf, wideBefore, wideMark } from "../src/ui/lib";
import { noticeOf } from "../src/ui/away";
import { step } from "../src/ui/next";
import { browser, hasChrome } from "./browser";
import { Agent, Service } from "./helper";
import { menu, pay } from "./loaf";

describe("in the store", () => {
  let dir: string, s: Store, d: Design, one: Session, two: Session;
  const html = (word: string) => `<main data-id="m"><p data-id="p">${word}</p></main>`, at = "loaf/order-page";
  const write = (board: string, word: string, base?: number) => s.tx(() => s.write(d, { board, name: board.replace(/^./, c => c.toUpperCase()), html: html(word), ...(base ? { base } : {}) }, one.id));
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "tackboard-whole-")); s = new Store(dir); d = await s.tx(() => s.design(s.project("/k", "Loaf").id, "Order page"));
    [one, two] = await s.tx(() => [s.session("claude", "one", "/k", "First"), s.session("codex", "two", "/k", "Second")]); for (const b of ["menu", "pay", "done"]) await write(b, "Old");
  });
  afterEach(() => { s.close(); rmSync(dir, { recursive: true, force: true }); });
  const now = (id: number) => s.get<any>("select * from comment where id=?", id)!, seen = (slug: string) => s.view(d).boards.find(b => b.slug === slug)!.seen, all = ["menu", "pay", "done"], shown = () => s.view(d).comments[0]!;
  const send = async (boards = all) => { const c = await s.tx(() => { const c = s.commentAll(d, boards, { text: "Rounder pictures", to: one.id, state: "waiting" }); s.send([c.id]); return c; }); return c.id; };
  const answer = (id: number, state: "done" | "question" | "working" = "done") => s.tx(() => s.answer(now(id), one.id, { state, text: state === "question" ? "All of them?" : "Rounder on Menu. Pay has none." }));
  const undo = () => s.tx(() => s.undo({ design: d.id }));

  test("the agent hears which boards it is about, which it isn't, and to answer once", async () => {
    const whole = say(s, now(await send())); expect(whole).toStartWith(`${at}#c1 on all 3 boards of ${at}.`); for (const b of all) expect(whole).toContain(`- ${at}/${b}, made at revision 1`); expect(whole).toContain("The person: Rounder pictures"); expect(whole).toContain("answer once for all of them"); expect(whole).not.toContain("isn't about");
    const some = say(s, now(await send(["pay", "menu"]))); expect(some).toStartWith(`${at}#c2 on 2 of the 3 boards`); expect(some.indexOf("/menu")).toBeLessThan(some.indexOf("/pay")); expect(some).toContain("It isn't about done, so leave that one alone."); expect(s.waitingFor(one.id).map(c => c.n)).toEqual([1, 2]);
  });
  test("it needs words and a board that is there", async () => {
    await expect(send([])).rejects.toThrow("Pick a board to comment on"); await expect(send(["menu", "gone"])).rejects.toThrow("The board gone isn’t there any more");
    await expect(s.tx(() => s.commentAll(d, all, { text: " ", state: "note" }))).rejects.toThrow("empty"); expect(s.comments(d.id)).toHaveLength(0);
  });
  test("it is one thing that needs you, before the boards, and not one for each board", async () => {
    const id = await send(); expect(s.yours()).toEqual([]); await answer(id, "question"); await write("menu", "New", 1);
    const c = await s.tx(() => s.comment(d, s.resolve(`${at}/pay`).board!, { el: "p", text: "Shorter", to: one.id, state: "waiting" })); await s.tx(() => s.send([c.id])); await s.tx(() => s.answer(now(c.id), one.id, { state: "question", text: "How short?" }));
    expect(s.yours()).toMatchObject([{ slug: "", name: "All boards", ref: at, who: "claude", kind: "asked", said: "All of them?" }, { slug: "pay", kind: "asked", said: "How short?" }]); const first = s.view(d); expect(first.needing.map(n => n.slug)).toEqual(["", "pay"]);
    const o = s.overview()[0]!.designs[0]!; expect(o).toMatchObject({ waiting: 2, first: "" }); expect(noticeOf([o.waits[0]!])).toMatchObject({ title: "Claude Code asks about Order page", body: "All of them?", ref: at, board: "" });
    await s.tx(() => s.reply(now(id), "Yes")); await answer(id); expect(s.yours()[0]).toMatchObject({ slug: "", kind: "done" }); expect(s.view(d).needing[0]!.sign).not.toBe(first.needing[0]!.sign);
  });
  test("each board says whether it changed, and how it was", async () => {
    const id = await send(["menu", "pay"]), was = Object.fromEntries(s.boards(d.id).map(b => [b.slug, b])); await write("menu", "New", 1); await write("done", "New", 1); expect((await answer(id)).same).toBe(false);
    const c = shown(); expect(c).toMatchObject({ state: "done", same: false, before: null, label: "2 of 3 boards", boards: [{ id: was.menu!.id, before: was.menu!.hash, changed: true }, { id: was.pay!.id, before: was.pay!.hash, changed: false }] });
    expect([...wideBefore([c] as Comment[])]).toEqual([[was.menu!.id, was.menu!.hash]]);
  });
  test("an answer without any change says so, and so does the second round", async () => {
    const id = await send(); expect((await answer(id)).same).toBe(true); expect(s.yours()[0]!.kind).toBe("same"); expect(shown().same).toBe(true);
    await write("menu", "New", 1); expect(shown().same).toBe(false); await s.tx(() => s.reply(now(id), "Rounder still")); expect((await answer(id)).same).toBe(true); expect(shown().boards![0]!.changed).toBe(true); // It is still not how it was at first.
  });
  test("keeping decides all of it: what was answered counts as seen, and undoing opens it again", async () => {
    const id = await send(["menu", "pay"]); await write("menu", "New", 1); await write("done", "New", 1); await answer(id); await write("pay", "Newer", 1);
    await s.tx(() => s.keepResult(now(id))); expect([seen("menu"), seen("pay"), seen("done")]).toEqual([2, 1, 0]); expect(s.yours()).toEqual([]); expect(s.view(d).decided[0]).toMatchObject({ n: 1 });
    expect(s.decided({ id: 0, design_id: d.id }).items).toMatchObject([{ kind: "comment", n: 1, text: "Rounder pictures", said: "Rounder on Menu. Pay has none." }]); expect(s.decided({ id: 0, design_id: d.id + 1 }).items).toEqual([]);
    expect(await undo()).toMatchObject({ ref: at, board: null, kind: "keep", n: 1 }); expect(now(id).state).toBe("done"); expect(s.yours()).toHaveLength(1);
  });
  test("a reply nobody read can be taken back, and then it is asked about the revisions from before", async () => {
    const id = await send(); await write("menu", "New", 1); await answer(id); const was = now(id).boards; await s.tx(() => s.reply(now(id), "More")); expect(now(id).boards).not.toBe(was); expect(now(id).state).toBe("sent");
    await s.tx(() => s.takeBack(now(id))); expect(now(id)).toMatchObject({ state: "done", boards: was }); expect(s.messages(id)).toHaveLength(2);
  });
  test("taking it back and deleting it can be undone", async () => {
    const id = await send(); await answer(id, "working"); await s.tx(() => s.takeBack(now(id))); expect(s.view(d).comments).toHaveLength(0); expect(await undo()).toMatchObject({ board: null, kind: "withdraw" }); expect(shown().boards).toHaveLength(3);
    const note = await s.tx(() => s.commentAll(d, ["pay"], { text: "Later", state: "note" })), was = now(note.id); await s.tx(() => s.editDraft(note, { delete: true })); expect(now(note.id)).toBeNull(); await undo(); expect(now(note.id)).toEqual(was);
  });
  test("it stays as long as one of its boards does, and waits while all of them are archived", async () => {
    const id = await send(["menu", "pay"]); await s.tx(() => s.putAway(`${at}/menu`, true)); expect(s.waitingFor(one.id)).toHaveLength(1); expect(say(s, now(id))).not.toContain("/menu"); expect(shown().boards).toHaveLength(1);
    await s.tx(() => s.putAway(`${at}/pay`, true)); expect(s.waitingFor(one.id)).toHaveLength(0); expect(s.view(d).comments).toHaveLength(0);
    const heard: number[] = []; s.onEvents(es => { for (const e of es) if (e.type === "comment") heard.push(e.id!); }); await s.tx(() => s.putAway(`${at}/pay`, false)); expect(heard).toEqual([id]); expect(s.waitingFor(one.id)).toHaveLength(1);
  });
  test("it goes to another agent, and to whoever builds the design once it is settled", async () => {
    const id = await send(); await s.tx(() => s.answer(now(id), one.id, { state: "working", text: "" })); await s.tx(() => s.giveTo(now(id), two.id)); expect(s.passedFrom(one.id)).toMatchObject([{ ref: `${at}#c1`, why: "given" }]); expect(s.waitingFor(two.id)).toHaveLength(1);
    await s.tx(() => s.answer(now(id), two.id, { state: "done", text: "Rounder." })); await s.tx(() => s.keepResult(now(id))); expect(s.brief(d).settled).toMatchObject([{ boards: ["menu", "pay", "done"], whole: true, said: ["The person: Rounder pictures", "Agent: Rounder."] }]);
    await s.tx(() => s.handOver(d, { boards: ["pay"], to: one.id, note: "" })); expect(handover(s, s.toBuild(one.id))).toContain("- menu, pay, done: The person: Rounder pictures Agent: Rounder.");
  });
  test("an older build can still write to the same file", async () => { s.close(); const db = new Database(join(dir, "boards.db")); db.run("insert into comment(design_id,n,version,board_id,label,rev,state,at,updated) values(1,9,1,1,'Area',1,'note',1,1)"); db.close(); s = new Store(dir); expect(shown()).toMatchObject({ n: 9, boards: null }); });
});

describe("on the page", () => {
  const c = (state: string, x: object = {}) => ({ id: 1, board_id: 0, state, same: false, boards: [{ id: 1, before: "a", changed: true }, { id: 2, before: "b", changed: false }], ...x }) as unknown as Comment, b = (id: number) => ({ id, by: 7, seen: 1, rev: 2, at: 0 }) as any;
  test("one mark for all boards: a question first, then what changed, then what is on its way", () => {
    expect(wideMark([])).toBeNull(); expect(wideMark([c("note")])).toBeNull(); expect(wideMark([c("sent"), c("done")])).toEqual({ is: "done" }); expect(wideMark([c("done"), c("asked")])).toEqual({ is: "asked" }); expect(wideMark([c("done", { same: true })])).toEqual({ is: "same" }); expect(wideMark([c("working")])).toEqual({ is: "sent" }); expect(wideMark([c("sent"), c("waiting")])).toEqual({ is: "held", n: 1 });
  });
  test("a board that such an answer changed says so quietly, instead of being new", () => { expect(markOf(b(1), [], [c("done")])).toEqual({ is: "changed" }); expect(markOf(b(2), [], [c("done")])).toEqual({ is: "updated" }); expect(markOf(b(1), [], [c("sent")])).toEqual({ is: "updated" }); });
  test("Space leads to all boards first, and on from there", () => {
    const all = { slug: "", sign: "c1" }, pay = { slug: "pay", sign: "c2" }, round = { ref: "l/o", order: ["", "menu", "pay"], fresh: [], far: [] };
    expect(step({ ...round, at: "menu", needing: [all], passed: new Map() })).toMatchObject({ kind: "need", n: 1, to: { ref: "l/o", board: "" } });
    const on = step({ ...round, at: "", needing: [all, pay], passed: new Map() }) as any; expect(on).toMatchObject({ kind: "need", n: 1, mine: true, to: { board: "pay" } }); expect(step({ ...round, at: "pay", needing: [all, pay], passed: on.passed })).toMatchObject({ kind: "again", to: { board: "" } });
    expect(step({ ...round, at: "", needing: [all], passed: new Map() })).toEqual({ kind: "here" });
  });
});

describe.if(hasChrome)("in Chrome", () => {
  let s: Service, b: Awaited<ReturnType<typeof browser>>, claude: Agent; const ref = "bakery/order-page";
  beforeAll(async () => { [s, b] = await Promise.all([Service.start(), browser()]); mkdirSync(join(s.home, "bakery")); claude = await new Agent(s.at).join(); await b.size(1440, 900); }, 30_000);
  afterAll(async () => { await Promise.all([b?.end(), s?.end()]); });
  const call = async (name: string, x: object) => { const r = await claude.call(name, x); if (r.error) throw new Error(r.text); return r.text; }, post = (p: string, x: object) => fetch(`${s.at}/api/${p}`, { method: "POST", body: JSON.stringify(x) }).then(async r => { if (!r.ok) throw new Error(await r.text()); });
  const view = async () => (await fetch(`${s.at}/api/design?ref=${ref}`)).json() as any, words = (sel: string) => `(document.querySelector(${JSON.stringify(sel)})?.innerText??"").replace(/\\s+/g," ").trim()`, text = (sel: string) => b.js(words(sel)), says = (sel: string, t: string) => b.until(`${words(sel)}.includes(${JSON.stringify(t)})`);
  const press = (label: string, inside = "body") => b.js(`[...document.querySelectorAll(${JSON.stringify(`${inside} button`)})].find(e=>e.innerText.trim().startsWith(${JSON.stringify(label)})).click()`), draw = (board: string, html: string, base?: number) => call("write", { design: ref, board, name: board.replace(/^./, c => c.toUpperCase()), html, width: 1000, height: 640, ...(base ? { base } : {}) });
  const later = () => { const db = new Database(join(s.home, "boards.db")); db.exec("pragma busy_timeout=2000; update rev set at=at-60000"); db.close(); };

  test("said once, answered once, compared all at once and decided once", async () => {
    await call("open", { dir: join(s.home, "bakery"), design: "Order page" }); await draw("menu", menu()); await draw("phone", menu()); await draw("pay", pay); for (const x of (await view()).boards) await post("seen", { board: x.id, rev: 1 }); later();
    await b.go(`${s.at}/${ref}`); await says(".strip", "Comment on all boards C"); await b.key("c"); await says(".give h2", "Comment on all 3 boards"); expect(await b.js(`document.activeElement.matches(".give textarea")`)).toBe(true); expect(await b.js(`!!document.querySelector(".strip")`)).toBe(false); expect(await b.js(`document.querySelector(".give .main").disabled`)).toBe(true);
    // What is written, and what is left out, outlives closing it and a reload.
    await b.type("Warmer paper"); await b.js(`document.querySelector('.pic[aria-label="Comment on Phone"]').click()`); await says(".give h2", "Comment on 2 boards"); await b.key("Escape"); await says(".corner", "Not added. What you wrote is kept."); await b.until(`!document.querySelector(".give")`); await press("Undo", ".corner"); await says(".give h2", "Comment on 2 boards");
    await b.go(`${s.at}/`); await b.go(`${s.at}/${ref}`); await says(".give h2", "Comment on 2 boards"); expect(await b.js(`document.querySelector(".give textarea").value`)).toBe("Warmer paper"); await b.key("Enter", 4); await b.until(`!document.querySelector(".give")`); await says('.card .row[aria-current="page"]', "Sent"); await b.js(`document.querySelector(".card .word").click()`); await says(".card", "On Menu and Pay"); await says(".card", "Warmer paper");
    expect(await call("comments", {})).toContain("on 2 of the 3 boards"); await draw("menu", menu().replace("#fbf7f0", "#fff1d6"), 1); expect(await call("answer", { comment: `${ref}#c1`, state: "done", text: "Menu is warmer. Pay stays." })).toContain("Changed since they asked: menu. Not changed: pay."); later();
    await says(".card", "Menu is warmer. Pay stays."); expect(await text('.card .row[aria-current="page"]')).toBe("All boards Changed"); expect(await text(`.row[href="/${ref}/menu"]`)).toBe("Menu Changed"); expect(await text(`.row[href="/${ref}/pay"]`)).toBe("Pay"); expect(await text(".foot")).toBe("Only this one needs you");
    // B shows every changed board as it was, and only those.
    const was = `[...document.querySelectorAll(".pic")].map(p=>p.querySelector(".face.on")?.naturalWidth>0).join()`; expect(await b.js(was)).toBe("false,false,false"); await b.key("b"); await b.until(`${was}==="true,false,false"`); expect(await b.js(`document.querySelector('.card .seg [aria-pressed="true"]').innerText.trim()`)).toContain("Before"); await b.key("b"); await b.until(`${was}==="false,false,false"`);
    // From a board Space leads back here, and one press keeps it.
    await b.js(`document.querySelector('.row[href="/${ref}/pay"]').click()`); await b.until(`location.pathname==="/${ref}/pay"`); await says(".foot", "1 needs you"); expect(await text('.with .row, .rows > .row')).toBe("All boards Changed"); await b.key(" "); await b.until(`location.pathname==="/${ref}"`);
    await b.until(`!!document.querySelector(".card [data-enter]")`); await b.key("Enter"); await says(".corner", "Kept the change from comment 1."); await says(".card", "Decided 1"); expect(await text(".rows .row")).toBe("All boards 3"); expect((await view()).boards.map((x: any) => x.seen)).toEqual([2, 1, 1]);
    await press("Decided", ".card"); await says(".decided", "Warmer paper"); await b.js(`document.querySelector('.row[href="/${ref}/pay"]').click()`); await b.until(`location.pathname==="/${ref}/pay"`); await b.key("z", 4); await b.until(`location.pathname==="/${ref}"`); await says(".card", "Menu is warmer."); expect(b.errs).toEqual([]);
  }, 30_000);
  test("beside the closed sidebar and in a small window it is said there too, and home leads to it", async () => {
    await b.key("s"); await says(".beside", "All boards Changed"); expect(await b.js(`document.querySelector(".rail .tap.gap").getAttribute("aria-label")`)).toBe("Comments on all boards, your turn"); await b.js(`new Promise(ok=>setTimeout(ok,300))`); await b.key("s"); await b.until(`!document.querySelector(".beside")`);
    await b.size(760, 900); await says(".card.under", "Menu is warmer."); await b.until(`document.documentElement.scrollWidth<=760`); await b.key("c"); await says(".give h2", "Comment on all 3 boards"); await b.key("Escape"); await b.until(`!document.querySelector(".give")`); await b.size(1440, 900);
    await b.go(`${s.at}/`); await says("h2", "Order page"); await says(".feature .now .need", "Changed"); await b.key(" "); await b.until(`location.pathname==="/${ref}"`); await says(".card", "Menu is warmer."); expect(b.errs).toEqual([]);
  }, 30_000);
});
