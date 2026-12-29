/** Your review: comments are added first, then all of them go out together. In the store and for the agent; reviewing.test.ts does it with real clicks. */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { letter } from "../src/deliver";
import { Store, type Board, type Comment as Kept, type Design, type Session } from "../src/store";
import { abreast } from "../src/ui/layout";
import type { Comment, View } from "../src/ui/lib";
import { aimOf, asText, heldBy, namesOf, sentLine, toSend, yourWords } from "../src/ui/review";

describe("what goes out, and to whom", () => {
  const at = Date.now(), who = (id: number, x: object = {}) => ({ id, harness: id === 2 ? "codex" : "claude", task: `T${id}`, folder: null, ended: false, seen: at, now: true, failed: null, ...x });
  const view = (x: object = {}) => ({ version: 1, open: 1, project: { slug: "loaf" }, design: { slug: "order-page", name: "Order page" }, pages: [], sessions: [who(1), who(2)], boards: [{ id: 10, slug: "menu", rev: 2, by: 1 }, { id: 11, slug: "pay", rev: 1, by: 2 }], comments: [], progress: [], ...x }) as unknown as View;
  const c = (n: number, board_id: number, x: object = {}) => ({ id: n, n, board_id, state: "waiting", boards: null, built: null, to_session: null, el: "e4", rect: null, label: "Title", trail: null, reply: false, handed_at: null, msgs: [{ who: "you", text: `Words ${n}` }], ...x }) as unknown as Comment;
  test("in the order of the boards, what is about all of them first, and nothing that isn't there any more", () => {
    const v = view({ comments: [c(1, 11), c(2, 10), c(3, 0, { boards: [{ id: 10 }] }), c(4, 10, { state: "note" }), c(5, 99), c(6, 10, { state: "sent" }), c(7, 0, { boards: [] })] }); expect(toSend(v).map(x => x.n)).toEqual([3, 2, 1]); expect(toSend({ ...v, version: 2 } as View)).toEqual([]);
  });
  test("each goes to whoever drew its board, unless you picked somebody who is still here", () => {
    const v = view(); expect(aimOf(v, c(1, 10), null, at)).toBe(1); expect(aimOf(v, c(2, 11), null, at)).toBe(2); expect(aimOf(v, c(2, 11), 1, at)).toBe(1); expect(aimOf(v, c(1, 10, { to_session: 2 }), null, at)).toBe(2);
    const left = view({ sessions: [who(1), who(2, { ended: true })] }); expect(aimOf(left, c(2, 11, { to_session: 2 }), 2, at)).toBe(1); expect(aimOf(view({ sessions: [] }), c(1, 10), 1, at)).toBeNull();
    expect(namesOf(v, [1, 2, 1])).toBe("Claude Code and Codex"); expect(namesOf(v, [null])).toBeNull();
  });
  test("the line of the agent says how far it is", () => {
    const line = (comments: Comment[], done: number, of: number) => sentLine(view({ comments, progress: of ? [{ session: 1, done, of }] : [] }), at)?.when, x = (state: string, h: number | null = null) => c(1, 10, { state, to_session: 1, handed_at: h });
    expect(line([], 0, 0)).toBeUndefined(); expect(line([x("sent")], 0, 2)).toBe("Not read yet"); expect(line([x("sent", at)], 0, 2)).toBe("Reading"); expect(line([x("working", at)], 0, 2)).toBe("0 of 2 done"); expect(line([x("done", at)], 2, 5)).toBe("2 of 5 done"); expect(heldBy(view({ comments: [x("sent")], progress: [{ session: 1, done: 0, of: 1 }] }))).toBe("Claude Code has your comments");
  });
  test("as text it says which board, where on it, and your words", () => {
    const t = asText(view(), [c(1, 10), c(2, 11, { el: null, rect: { x: 1, y: 2, w: 30, h: 40 }, label: "Area" }), c(3, 0, { boards: [{ id: 10 }, { id: 11 }], label: "All boards" })]);
    expect(t).toBe("3 comments on Order page, Tackboard design loaf/order-page:\n1. Board menu, element e4 (Title), revision 2: Words 1\n2. Board pay, Area, the area x 1, y 2, 30×40, revision 1: Words 2\n3. All boards: Words 3");
    expect(yourWords(c(1, 10, { reply: true, msgs: [{ who: "you", text: "First" }, { who: "agent", text: "Done" }, { who: "you", text: "Not yet" }] }))).toBe("Not yet");
  });
  test("a group stands side by side only when all of it fits as it was drawn", () => {
    const g = [{ w: 1280, h: 800 }, { w: 390, h: 844 }, { w: 1280, h: 800 }]; expect(abreast(g, 3110, 1400)).toBe(true); expect(abreast(g, 3000, 1400)).toBe(false); expect(abreast(g, 3110, 800)).toBe(false); expect(abreast(g.slice(0, 1), 3110, 1400)).toBe(false);
  });
});

describe("sent together", () => {
  let dir: string, s: Store, d: Design, b: Board[], one: Session, two: Session; const HTML = '<main data-id="m"><h1 data-id="a">A</h1><p data-id="p">Words</p></main>';
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "tackboard-review-")); s = new Store(dir); d = await s.tx(() => s.design(s.project("/l", "Loaf").id, "Order page")); [one, two] = await s.tx(() => [s.session("claude", "one", "/l", "First"), s.session("codex", "two", "/l", "Second")]);
    for (const x of ["menu", "pay", "help", "new"]) await s.tx(() => s.write(d, { board: x, name: x, html: HTML }, one.id)); b = ["menu", "pay", "help", "new"].map(x => s.resolve(`loaf/order-page/${x}`).board!); await s.tx(() => { for (const x of b.slice(0, 3)) s.markSeen(x.id, 1); });
  });
  afterEach(() => { s.close(); rmSync(dir, { recursive: true, force: true }); });
  const add = (on: Board, text = "Bigger") => s.tx(() => s.comment(d, on, { el: "a", text, to: null, state: "waiting" })), now = (id: number) => s.get<any>("select * from comment where id=?", id)! as Kept, send = (...x: [number, number][]) => s.tx(() => s.sendReview(d, x)), undo = () => s.tx(() => s.undo({ design: d.id }));
  test("one message, which names the boards you saw and said nothing about, and no others", async () => {
    const c = await add(b[0]!), c2 = await add(b[0]!, "Rounder"); expect(s.unsent()).toMatchObject([{ ref: "loaf/order-page", n: 2 }]); const { n } = await send([c.id, one.id], [c2.id, one.id]); expect(n).toBe(2); expect(s.unsent()).toEqual([]);
    const t = letter(s, [now(c.id), now(c2.id)]); expect(t).toStartWith("2 comments from Tackboard"); expect(t).toContain("They have also seen loaf/order-page/pay, loaf/order-page/help, and said nothing about them."); expect(t).toContain("That isn't approval"); expect(t).not.toContain("order-page/new");
  });
  test("a board you noted something on, or that changed since, isn't one of them", async () => {
    await s.tx(() => s.comment(d, b[1]!, { el: "a", text: "Ask Sam", to: null, state: "note" })); const c = await add(b[0]!); await send([c.id, one.id]); expect(s.quietAt([now(c.id)])).toEqual(["loaf/order-page/help"]);
    await s.tx(() => s.write(d, { board: "help", name: "help", html: HTML.replace("Words", "Other"), base: 1 }, one.id)); expect(s.quietAt([now(c.id)])).toEqual([]); expect(letter(s, [now(c.id)])).not.toContain("also seen");
  });
  test("each to its own agent; taken back as one, and an agent that has it hears so", async () => {
    const c = await add(b[0]!), c2 = await add(b[1]!), { decision } = await send([c.id, one.id], [c2.id, two.id]); expect([now(c.id).to_session, now(c2.id).to_session]).toEqual([one.id, two.id]); s.get("update comment set handed_at=? where id=? returning id", Date.now(), c.id); const r = await s.tx(() => s.undo({ id: decision })); expect(r).toMatchObject({ kind: "send", n: 2, stays: 0, told: true }); expect([now(c.id).state, now(c2.id).state]).toEqual(["waiting", "waiting"]);
  });
  test("what has an answer already stays when the rest is taken back", async () => {
    const c = await add(b[0]!), c2 = await add(b[1]!), { decision } = await send([c.id, one.id], [c2.id, one.id]); await s.tx(() => s.answer(now(c.id), one.id, { state: "done", text: "Bigger now." })); expect(await s.tx(() => s.undo({ id: decision }))).toMatchObject({ n: 1, stays: 1 }); expect([now(c.id).state, now(c2.id).state]).toEqual(["done", "waiting"]);
  });
  test("a stray ⌘ Z doesn't take a review back, and nothing goes out twice or to nobody", async () => {
    const c = await add(b[0]!); await expect(send([c.id, 99])).rejects.toThrow("Choose who gets this first"); expect(now(c.id).state).toBe("waiting"); await send([c.id, one.id]); await expect(send([c.id, one.id])).rejects.toThrow("sent already"); await expect(undo()).rejects.toThrow(); expect(now(c.id).state).toBe("sent");
  });
  test("not yet waits with the rest, an answer to a question doesn't, and throwing it away brings the change back", async () => {
    const c = await add(b[0]!); await send([c.id, one.id]); await s.tx(() => s.answer(now(c.id), one.id, { state: "done", text: "Bigger now." })); await s.tx(() => s.reply(now(c.id), "Still small", true)); expect(now(c.id).state).toBe("waiting"); await s.tx(() => s.editDraft(now(c.id), { delete: true })); expect(now(c.id).state).toBe("done");
    await s.tx(() => s.reply(now(c.id), "Still small", true)); await send([c.id, one.id]); expect(letter(s, [now(c.id)])).toContain("The person: Still small"); await s.tx(() => s.answer(now(c.id), one.id, { state: "question", text: "How big?" })); await s.tx(() => s.reply(now(c.id), "60", true)); expect(now(c.id).state).toBe("sent");
  });
  test("said twice, what is still wrong is there once and still waits; about all boards it stays about the same ones", async () => {
    const c = await s.tx(() => s.commentAll(d, ["menu", "pay"], { text: "Warmer", to: null, state: "waiting" })); await send([c.id, one.id]); await s.tx(() => s.answer(now(c.id), one.id, { state: "done", text: "Warmer now." })); const on = now(c.id).boards;
    await s.tx(() => s.reply(now(c.id), "Still cold", true)); await s.tx(() => s.reply(now(c.id), "Still cold", true)); expect(now(c.id).state).toBe("waiting"); expect(s.messages(c.id).map(m => m.text)).toEqual(["Warmer", "Warmer now.", "Still cold"]);
    await expect(s.tx(() => s.editDraft(now(c.id), { boards: ["pay"] }))).rejects.toThrow("stays about the same boards"); await s.tx(() => s.editDraft(now(c.id), { text: "Still too cold" })); expect(now(c.id).boards).toBe(on); expect(s.messages(c.id).map(m => m.text)).toEqual(["Warmer", "Warmer now.", "Still too cold"]);
  });
  test("comments held before this are part of it, in a file that didn't know reviews", async () => {
    const c = await s.tx(() => s.comment(d, b[0]!, { el: "a", text: "Held long ago", to: one.id, state: "waiting" })); s.close(); const old = new Database(join(dir, "boards.db")); old.run("alter table comment drop column review"); old.close(); s = new Store(dir); expect(s.get<any>("pragma user_version")).toEqual({ user_version: 1 }); expect(s.unsent()).toMatchObject([{ n: 1 }]); await send([c.id, one.id]); expect(now(c.id).state).toBe("sent");
  });
});
