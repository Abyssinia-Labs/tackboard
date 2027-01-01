/** Who gets a comment, taking a decision back, and whether anything changed. */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { applyEdit, index, takeBack, withIds, type Doc, type Edit } from "../src/html";
import { defaultTo, differs, fateOf, inPair, nameOf, reachLine, reachOf, reachable, type Look, type Who } from "../src/ui/lib";
import { Deliver } from "../src/deliver";
import { Store, type Board, type Design, type Session } from "../src/store";

let dir: string, s: Store, d: Design, b: Board, one: Session, two: Session;
const HTML = '<style>p{margin:0}</style><main data-id="m"><button data-id="a">A</button><button data-id="b">B</button><section data-id="s"><p data-id="p">Words</p></section></main>';
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "tackboard-decide-")); s = new Store(dir); d = await s.tx(() => s.design(s.project("/k", "Shop").id, "Checkout"));
  [one, two] = await s.tx(() => [s.session("claude", "one", "/k", "First"), s.session("codex", "two", "/k", "Second")]);
  await s.tx(() => s.write(d, { board: "pay", name: "Pay", html: HTML }, one.id)); b = s.resolve("shop/checkout/pay").board!;
});
afterEach(() => { s.close(); rmSync(dir, { recursive: true, force: true }); });
const again = () => { s.close(); s = new Store(dir); };
const html = () => s.head(b.id).doc.html, rev = () => s.head(b.id).rev, open = () => s.openVariants(d.id).map(({ slug, ...v }) => v);
const edit = (base: number, who: Session, ...edits: Edit[]) => s.tx(() => s.edit(d, b, { base, edits }, who.id));
const undo = (id?: number) => s.tx(() => s.undo(id === undefined ? { design: d.id } : { id }));
/** Both sessions change `el` from the same revision; the second one's version waits. */
const clash = async (el: string, x = "One", y = "Two") => { const r = rev(); await edit(r, one, { el, text: x }); return (await edit(r, two, { el, text: y })).variants[0]!; };
const choose = (id: number, take = true) => s.tx(() => s.choose(id, take));
const comment = (state: "note" | "waiting" = "waiting", to = one.id) => s.tx(() => s.comment(d, b, { el: "a", text: "Quieter", to, state }));
const now = (id: number) => s.get<any>("select * from comment where id=?", id)!;
const sent = async () => { const c = await comment(); await s.tx(() => s.send([c.id])); return c.id; };
const answer = (id: number, state: "done" | "question" | "working" = "done", text = "Done.") => s.tx(() => s.answer(now(id), one.id, { state, text }));
const same = (id: number) => s.view(d).comments.find(c => c.id === id)!.same;

describe("undoing a choice", () => {
  test("taking the other version and undoing it brings back the board and the open choice, exactly", async () => {
    const id = await clash("a"), was = html(), waited = open(); const r = await choose(id); expect(html()).toContain("Two"); expect(open()).toHaveLength(0);
    expect(await undo()).toMatchObject({ ref: "shop/checkout", board: "pay", kind: "choose" });
    expect(html()).toBe(was); expect(open()).toEqual(waited); expect(rev()).toBe(r.rev + 1); expect(s.boards(d.id)[0]!.session_id).toBe(one.id);
    await choose(id); expect(html()).toContain("Two"); // And it can be decided again.
  });
  test("keeping the board as it was and undoing it only opens the choice again", async () => { const id = await clash("a"), was = html(), r = rev(), waited = open(); await choose(id, false); await undo(); expect(open()).toEqual(waited); expect(html()).toBe(was); expect(rev()).toBe(r); });
  test("a whole board that was replaced comes back, its styles too", async () => {
    await edit(1, one, { el: "a", text: "One" }); const id = (await s.tx(() => s.write(d, { board: "pay", html: '<style>p{margin:9px}</style><main data-id="m"><h1>New</h1></main>', base: 1 }, two.id))).variants[0]!, was = html();
    await choose(id); expect(html()).toContain("<h1"); await undo(); expect(html()).toBe(was);
  });
  test("what an agent drew elsewhere since stays", async () => {
    const id = await clash("a"); await choose(id); await edit(rev(), two, { el: "b", text: "Later" }, { el: "m", append: "<i>more</i>" }, { el: "m", style: { color: "red" } });
    await undo(); expect(html()).toContain(">One<"); expect(html()).toContain(">Later<"); expect(html()).toContain("more</i>"); expect(html()).toContain("color:red"); expect(s.boards(d.id)[0]!.session_id).toBe(two.id); expect(open()).toHaveLength(1);
  });
  test("if an agent changed the same part since, it says so and changes nothing", async () => {
    const id = await clash("a"); await choose(id); await edit(rev(), one, { el: "a", text: "Three" }); const was = html(), r = rev();
    for (let i = 0; i < 2; i++) await expect(undo()).rejects.toThrow("The Three button was changed again since, so this can’t be undone");
    expect(html()).toBe(was); expect(rev()).toBe(r); expect(open()).toHaveLength(0); expect(s.get<any>("select state from variant where id=?", id).state).toBe("taken");
    await edit(rev(), one, { el: "a", remove: true }); await expect(undo()).rejects.toThrow("changed again");
  });
  test("a new look and new words of one button are the same part, but a box and what is in it are not", async () => {
    const style = async (el: string) => { const r = rev(); await edit(r, one, { el, style: { color: "red" } }); return (await edit(r, two, { el, style: { color: "blue" } })).variants[0]!; };
    await choose(await style("a")); await edit(rev(), one, { el: "a", text: "Other words" }); await expect(undo()).rejects.toThrow("changed again since");
    await choose(await style("s")); await edit(rev(), one, { el: "p", text: "New words" }); await undo(); expect(html()).toContain('<section style="color:red"'); expect(html()).toContain("New words");
  });
  test("an agent that read the board before the undo can't write over what came back", async () => { const id = await clash("a"), r = await choose(id); await undo(); expect((await edit(r.rev, two, { el: "a", text: "Late" })).applied).toBe(0); expect(html()).toContain(">One<"); });
  test("a board that was removed since says so", async () => { await choose(await clash("a")); await s.tx(() => s.removeBoard(d, b, one.id)); await expect(undo()).rejects.toThrow("Pay was removed"); });
  test("a new version in between doesn't matter, and the closed one keeps what was chosen", async () => { const id = await clash("a"), was = html(); await choose(id); const took = html(); await s.tx(() => s.closeVersion(d, "First")); await undo(); expect(html()).toBe(was); expect(s.blob(s.boards(d.id, 1)[0]!.hash)).toBe(took); });
});

describe("undoing in general", () => {
  test("without saying which one, only a decision of the last hour is undone", async () => {
    const id = await clash("a"), was = html(), r = await choose(id), at = (min: number) => s.db.query("update decision set at=? where undone is null").run(Date.now() - min * 6e4);
    at(61); await expect(undo()).rejects.toThrow("under Decided"); expect(open()).toHaveLength(0); at(59); await undo(); expect(html()).toBe(was);
    const again = await choose(id); at(5 * 60); await undo(again.decision); expect(html()).toBe(was); expect(again.decision).not.toBe(r.decision);
  });
  test("a deleted comment is listed, and comes back from there when a later decision can't be undone", async () => {
    const c = await comment(); await s.tx(() => s.editDraft(now(c.id), { delete: true })); const id = await clash("a"); await choose(id); await edit(rev(), one, { el: "a", text: "Three" }); await expect(undo()).rejects.toThrow("changed again");
    const x = s.decided(b).items.find(i => i.kind === "deleted")!; expect(x).toMatchObject({ n: c.n, text: "Quieter" }); expect(s.view(d).decided[b.id]!.n).toBe(2);
    await undo(x.undo!); expect(s.comments(d.id).map(c => c.state)).toEqual(["waiting"]); expect(s.decided(b).items.map(i => i.kind)).toEqual(["choice"]); expect(s.view(d).decided[b.id]!.n).toBe(1);
  });
  test("two undos go back two decisions, the last one first, and then there is nothing left", async () => {
    const x = await clash("a"), first = html(); await choose(x); const y = await clash("b", "B1", "B2"), second = html(); await choose(y);
    await undo(); expect(html()).toBe(second); await undo(); expect(html()).toBe(first.replace(">B<", ">B1<")); expect(open().map(v => v.id)).toEqual([x, y]);
    await expect(undo()).rejects.toThrow("nothing to undo");
  });
  test("one decision can't be undone twice, but it can be decided and undone again", async () => { const id = await clash("a"), was = html(), r = await choose(id); await undo(r.decision); await expect(undo(r.decision)).rejects.toThrow("already undone"); await choose(id); await undo(); expect(html()).toBe(was); });
  test("it still works after a restart", async () => {
    const id = await clash("a"), was = html(), waited = open(); await choose(id); const c = await sent(); await answer(c); await s.tx(() => s.keepResult(now(c)));
    again(); await undo(); expect(now(c).state).toBe("done"); again(); await undo(); expect(html()).toBe(was); expect(open()).toEqual(waited);
  });
  test("comments kept together open together, and an agent may answer them again", async () => {
    const ids = [await sent(), await sent()]; for (const id of ids) await answer(id);
    await s.tx(() => s.keepResult(...ids.map(now))); await expect(answer(ids[0]!)).rejects.toThrow("closed for now"); expect(s.needing(d.id).length).toBe(0);
    expect(await undo()).toMatchObject({ kind: "keep", n: 2 }); expect(ids.map(i => now(i).state)).toEqual(["done", "done"]); await answer(ids[0]!);
  });
  test("a deleted comment comes back as it was, and its number in the file isn't given again", async () => {
    const c = await comment(), was = now(c.id), said = s.messages(c.id).map(m => m.text); const gone = await s.tx(() => s.editDraft(now(c.id), { delete: true })), other = await comment("note");
    expect(other.id).toBeGreaterThan(c.id); await undo(gone!.decision);
    const back = s.comments(d.id).find(x => x.n === was.n)!; expect({ ...back, id: 0 }).toEqual({ ...was, id: 0 }); expect(s.messages(back.id).map(m => m.text)).toEqual(said); expect(s.comments(d.id)).toHaveLength(2);
  });
  test("decisions of another design are left alone", async () => { const c = await comment("note"); await s.tx(() => s.editDraft(now(c.id), { delete: true })); const o = await s.tx(() => s.design(d.project_id, "Other")); await expect(s.tx(() => s.undo({ design: o.id }))).rejects.toThrow("nothing to undo"); });
});

describe("taking a change back on a board that moved on", () => {
  test("any few edits, with others made elsewhere before the undo, give the board without them", () => {
    let seed = 11; const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n; let put = 0, refused = 0;
    const change = (doc: Doc, tag: string): Doc => { const ids = [...doc.byId.keys()].filter(i => i !== "r"), el = ids[rnd(ids.length)]!; return applyEdit(doc, [{ el, style: { color: tag } }, { el, text: tag }, { el, after: `<b>${tag}</b>` }, { el, remove: true as const }, { el, html: `<div>${tag}</div>` }][rnd(5)]!); };
    for (let i = 0; i < 400; i++) {
      const was = withIds(`<div data-id="r">${Array.from({ length: 4 }, (_, k) => `<section>${k}<div><i>x</i> and <i>y</i></div><p>z</p></section>`).join("\n")}</div>`, 1);
      let became = was; for (let k = 0; k <= rnd(3); k++) became = change(became, `t${k}`);
      expect(takeBack(was, became, became)).toEqual({ html: was.html });
      const then = change(became, "later"), r = takeBack(was, became, then);
      if ("el" in r) { refused++; continue; } put++; index(r.html, 1); expect(r.html).toContain("later".repeat(then.html.includes("later") ? 1 : 0)); for (const t of ["t0", "t1", "t2"]) expect(r.html).not.toContain(t);
    }
    expect(put).toBeGreaterThan(100); expect(refused).toBeGreaterThan(20);
  });
});

describe("whether anything changed", () => {
  test("an answer without an edit is told apart, and the agent hears it", async () => { const c = await sent(); expect(await answer(c)).toEqual({ same: true }); expect(same(c)).toBe(true); });
  test("an edit counts, before the answer or after it, and one that changes nothing doesn't", async () => {
    const c = await sent(); await edit(1, one, { el: "a", text: "A" }); expect(rev()).toBe(2); expect(await answer(c)).toEqual({ same: true });
    await edit(2, one, { el: "a", text: "Quiet" }); expect(same(c)).toBe(false); expect(await answer(c)).toEqual({ same: false });
  });
  test("after Not yet, only what changed since then counts", async () => { const c = await sent(); await edit(1, one, { el: "a", text: "Quiet" }); await answer(c); await s.tx(() => s.reply(now(c), "More")); expect(await answer(c)).toEqual({ same: true }); await edit(2, one, { el: "a", text: "Quieter" }); expect(same(c)).toBe(false); });
  test("a held comment counts from when it was sent", async () => { const c = await comment(); await edit(1, two, { el: "b", text: "Other" }); await s.tx(() => s.send([c.id])); expect(await answer(c.id)).toEqual({ same: true }); });
  test("a change that waits beside the board counts, and one from before the comment doesn't", async () => {
    await clash("b"); await Bun.sleep(3); const c = await sent(); expect(await answer(c)).toEqual({ same: true });
    await edit(1, one, { el: "b", text: "Mine" }); expect(same(c)).toBe(false);
  });
  test("a question isn't an answer without a change", async () => { const c = await sent(); expect(await answer(c, "question", "Which?")).toEqual({ same: false }); expect(same(c)).toBe(false); });
});

describe("what was decided", () => {
  test("comments and choices are listed with who and what, and leave the list when they are undone", async () => {
    const x = await clash("a"); await choose(x); const c = await sent(); await answer(c, "done", "It is quieter."); await s.tx(() => s.keepResult(now(c)));
    expect(s.view(d).decided[b.id]).toMatchObject({ n: 2 }); const { items, sessions } = s.decided(b);
    expect(items[0]).toMatchObject({ kind: "comment", text: "Quieter", said: "It is quieter.", by: one.id }); expect(items[1]).toMatchObject({ kind: "choice", said: "You kept “Two”, not “One”.", by: two.id, over: one.id }); expect(sessions.map(x => x.id).sort()).toEqual([one.id, two.id]);
    await undo(items[1]!.undo!); expect(s.view(d).decided[b.id]).toMatchObject({ n: 1 }); expect(s.decided(b).items).toHaveLength(1);
  });
  test("a choice is told in the words the page had for it, and otherwise in those of the HTML", async () => {
    const said = () => s.decided(b).items[0], x = await clash("a"); await s.tx(() => s.choose(x, true, false, "You kept the green one.")); expect(said()).toMatchObject({ said: "You kept the green one." }); again(); expect(said()).toMatchObject({ said: "You kept the green one." });
    await undo(); await choose(x, false); expect(said()).toMatchObject({ said: "You kept “One”, not “Two”.", by: one.id }); await undo(); await s.tx(() => s.choose(x, false, true)); expect(said()).toMatchObject({ said: "You wanted neither “One” nor “Two”.", neither: true });
  });
  test("decisions from before this was kept are listed, without an undo", async () => { const x = await clash("a"); await choose(x); s.close(); const db = new Database(join(dir, "boards.db")); db.run("delete from decision"); db.close(); s = new Store(dir); expect(s.decided(b).items).toMatchObject([{ kind: "choice", undo: null }]); });
});

test("a file from before opens unchanged, and comments in it still work", async () => {
  const c = await sent(); s.close();
  const db = new Database(join(dir, "boards.db")); db.exec("drop table decision; alter table comment drop column asked_rev"); const before = db.query("select * from comment").all(); db.close();
  s = new Store(dir); expect(s.all<any>("select * from comment").map(({ asked_rev, ...x }) => x)).toEqual(before as any); expect(html()).toBe(HTML);
  expect(await answer(c)).toEqual({ same: true }); await s.tx(() => s.keepResult(now(c))); await undo(); expect(now(c).state).toBe("done");
});

describe("who gets a comment", () => {
  const AT = 1e12, M = 6e4, H = 60 * M, D = 24 * H;
  const who = (id: number, away: number, x: Partial<Who> = {}): Who => ({ id, harness: "claude", task: `Task ${id}`, folder: "shop", ended: false, seen: AT - away, now: false, failed: null, ...x });
  const by = (id: number | null) => ({ by: id }), to = (sessions: Who[], drew: number | null = 1) => defaultTo({ sessions }, by(drew), AT);
  test("one rule says who can be reached", () => {
    for (const [s, is] of [[who(1, H, { now: true }), "now"], [who(1, 3 * D, { now: true }), "now"], [who(1, M), "soon"], [who(1, H), "later"], [who(1, 2 * D - 1), "later"], [who(1, 2 * D), "gone"], [who(1, 0, { ended: true, now: true }), "gone"], [who(1, H, { failed: "no" }), "failed"], [who(1, 2 * D, { failed: "no" }), "gone"], [who(1, H, { harness: "codex", now: true }), "now"], [who(1, 2 * D, { harness: "codex", now: true }), "gone"], [undefined, "gone"]] as const) expect(reachOf(s, AT)).toBe(is);
  });
  test("the menu holds only those, the nearest first, and the default is always one of them", () => {
    const all = [who(1, 2 * D), who(2, H), who(3, H, { now: true }), who(4, 0, { ended: true }), who(5, M), who(6, H, { failed: "no" }), who(7, 2 * H)]; expect(reachable({ sessions: all }, AT).map(s => s.id)).toEqual([3, 5, 2, 7, 6]);
    for (const drew of [null, 1, 2, 3, 4, 5, 6, 7, 99]) expect(reachable({ sessions: all }, AT).map(s => s.id)).toContain(to(all, drew)!);
  });
  test("it goes to whoever drew the board if they are here, else to one that gets it now", () => {
    const now = who(2, H, { now: true });
    expect(to([who(1, H, { now: true }), who(2, 0, { now: true })])).toBe(1); expect(to([who(1, M), now])).toBe(1); // Busy with your last comment, say.
    for (const drew of [who(1, H), who(1, 2 * D), who(1, 0, { ended: true }), who(1, H, { failed: "no" })]) expect(to([drew, now])).toBe(2);
    expect(to([who(1, 2 * H), who(2, H)])).toBe(1); expect(to([who(1, 2 * D), who(2, H)])).toBe(2); expect(to([who(1, 2 * D), who(2, 0, { ended: true })])).toBeNull(); expect(to([])).toBeNull();
  });
  test("the composer says so before you send when nobody can get it now", () => {
    const line = (sessions: Who[], to: number | null) => reachLine({ sessions }, to, AT), now = who(2, H, { now: true });
    expect(line([who(1, H), now], 2)).toBeNull(); expect(line([who(1, H)], 1)).toBe("No agent can get this right now. It sees this when it next looks."); expect(line([who(1, H), now], 1)).toBe("It sees this when it next looks.");
    expect(line([who(1, 2 * D), now], 1)).toContain("Choose who gets this"); expect(line([who(1, 0, { ended: true })], null)).toContain("No agent is here"); expect(line([now], null)).toBe("Only you see this.");
  });
  test("under a sent comment the same rule says whether it will be picked up", () => {
    const fate = (s: Who | undefined, state: "sent" | "working" = "sent", handed_at: number | null = null) => fateOf({ state, handed_at }, s, AT);
    for (const s of [who(1, 2 * D), who(1, 0, { ended: true }), undefined]) for (const state of ["sent", "working"] as const) for (const handed of [null, 1]) expect(fate(s, state, handed)).toMatchObject({ stuck: true, says: expect.stringContaining("Your comment is safe here.") });
    expect(fate(who(1, H, { now: true }))).toEqual({ stuck: false, says: "is getting this." }); expect(fate(who(1, H))).toEqual({ stuck: false, says: "sees this when it next looks." }); expect(fate(who(1, H), "sent", 1).says).toBe("has this."); expect(fate(who(1, H), "working").says).toBe("is on it."); expect(fate(who(1, H, { failed: "no" })).stuck).toBe(true);
  });
  test("two sessions of one agent never share a name", () => {
    const names = (...s: Who[]) => s.map(x => nameOf({ sessions: s }, x.id)), t = Date.now(), here = (id: number, x: Partial<Who> = {}) => who(id, 0, { seen: t, ...x });
    expect(names(here(1), here(2, { harness: "codex" }))).toEqual(["Claude Code", "Codex"]); expect(names(here(1), here(2))).toEqual(["Claude Code, Task 1", "Claude Code, Task 2"]);
    for (const x of [{ task: "Same" }, { task: null }]) for (const f of ["a", "shop", null]) { const n = names(here(1, x), here(2, { ...x, folder: f })); expect(new Set(n).size).toBe(2); }
    const old = [who(1, 0, { seen: 0 }), who(2, 0, { seen: 0 })]; expect(nameOf({ sessions: old }, 1)).toBe("Claude Code"); expect(nameOf({ sessions: old }, 1, [2])).toBe("Claude Code, Task 1");
  });
  test("two versions side by side are named by what tells those two apart", () => {
    const s = [who(1, 0, { harness: "codex", task: "Polish", folder: "a" }), who(2, 0, { task: "Card" }), who(3, 0, { harness: "codex", task: "Polish", folder: "b" }), who(4, 0, { task: "Other" })].map(x => ({ ...x, seen: Date.now() })), of = (...p: number[]) => p.map(id => inPair({ sessions: s }, id, p));
    expect(of(1, 2)).toEqual(["Codex", "Claude Code"]); expect(of(2, 4)).toEqual(["Claude Code, Card", "Claude Code, Other"]); expect(of(1, 3)).toEqual(["Codex, Polish, in a", "Codex, Polish, in b"]);
  });
});

test("two versions of a board are told apart by the elements that differ, not by all they sit in", () => {
  const look = (...e: [string, string, string | null][]): Look => new Map(e.map(([id, own, up]) => [id, { own, up }])), was = look(["m", "main", null], ["s", "section", "m"], ["a", "A", "s"], ["b", "B", "m"]);
  expect(differs(was, look(["m", "main", null], ["s", "section", "m"], ["a", "A2", "s"], ["b", "B", "m"]), null)).toEqual([["a"], ["a"]]);
  expect(differs(was, look(["m", "main", null], ["s", "section", "m"], ["b", "B2", "m"]), "s")).toEqual([["a"], ["s"]]); // The change to b is somebody else's.
  expect(differs(was, look(["m", "main", null], ["b", "B", "m"]), null)).toEqual([["s"], ["m"]]); expect(differs(was, was, "a")).toEqual([["a"], ["a"]]); expect(differs(was, was, null)).toEqual([[], []]);
});

describe("asking once and answering a question", () => {
  const reply = (id: number, text: string) => s.tx(() => s.reply(now(id), text));
  test("a change made before the question still counts after it is answered", async () => {
    const id = await sent(); await edit(1, one, { el: "a", text: "Blue" }); await answer(id, "question", "Like this?"); await reply(id, "Yes"); await answer(id); expect(same(id)).toBe(false);
  });
  test("so does a version that waits beside the board", async () => {
    const id = await sent(); await Bun.sleep(3); await clash("b"); s.db.query("update comment set asked_rev=?").run(rev()); await answer(id, "question", "Which one?"); await Bun.sleep(3); await reply(id, "Yours"); await answer(id); expect(same(id)).toBe(false);
  });
  test("\"Not yet\" asks for something new", async () => { const id = await sent(); await edit(1, one, { el: "a", text: "Blue" }); await answer(id); await reply(id, "Bluer"); await answer(id); expect(same(id)).toBe(true); });
  test("a question that nothing was done about stays without a change", async () => { const id = await sent(); await answer(id, "question", "Which blue?"); await reply(id, "Dark"); await answer(id); expect(same(id)).toBe(true); });
});

describe("giving a comment to another agent", () => {
  const give = (id: number, to: Session) => s.tx(() => s.giveTo(now(id), to.id)), by = (who: Session, id: number) => s.tx(() => s.answer(now(id), who.id, { state: "done", text: "Mine." }));
  /** A Codex that takes this long to take a message. */
  const slow = async (sec: number) => { const f = join(dir, "slow.sh"); await Bun.write(f, `#!/bin/sh\necho x >> "${dir}/told"\nsleep ${sec}\n`); chmodSync(f, 0o755); return f; }, told = async () => (await Bun.file(join(dir, "told")).text().catch(() => "")).split("x").length - 1;
  const until = async (f: () => unknown) => { for (const end = Date.now() + 5000; !(await f()); ) { if (Date.now() > end) throw new Error("It never happened."); await Bun.sleep(10); } };
  test("the first one is told once, on its next call, and can't answer it any more", async () => {
    const v = new Deliver(s, "true"), id = await sent(); await answer(id, "working", ""); await give(id, two); const said = v.reminder(one.id); expect(said).toContain("gave shop/checkout#c1 to another agent"); await Bun.sleep(20); expect(v.reminder(one.id)).toBe("");
    await expect(by(one, id)).rejects.toThrow("to another agent"); expect(now(id)).toMatchObject({ to_session: two.id }); await by(two, id); expect(now(id).state).toBe("done"); v.stop();
  });
  test("one that never heard of it isn't bothered, and one that gets it back can answer", async () => {
    const v = new Deliver(s, "true"), id = await sent(); await give(id, two); expect(v.reminder(one.id)).toBe(""); await answer(id, "working", ""); // Not its own, but it may help.
    await give(id, two); await give(id, one); await by(one, id); expect(now(id).state).toBe("done"); v.stop();
  });
  test("one that is waiting is told at once", async () => { const v = new Deliver(s, "true"), id = await sent(); await answer(id, "working", ""); const heard = v.wait(one.id, 3000); await give(id, two); expect(await heard).toContain("Leave it to that one"); v.stop(); });
  test("given away while Codex is still being told: the new one gets it, and Codex hears that it went", async () => {
    const c = await comment("waiting", two.id), v = new Deliver(s, await slow(.4)), heard = new Promise<void>(ok => (v.onReach = () => ok())); await s.tx(() => s.send([c.id])); await until(told); await give(c.id, one); await heard;
    expect(now(c.id)).toMatchObject({ to_session: one.id, state: "sent", handed_at: null }); expect(await v.wait(one.id, 2000)).toContain("Quieter"); expect(v.reminder(two.id)).toContain("to another agent"); v.stop();
  });
  test("a reply while Codex is still being told is sent too", async () => {
    const c = await comment("waiting", two.id), v = new Deliver(s, await slow(.3)); await s.tx(() => s.send([c.id])); await until(told); await s.tx(() => s.reply(now(c.id), "And rounder")); await until(async () => (await told()) === 2 && now(c.id).handed_at); expect(await told()).toBe(2); v.stop();
  });
  test("the page hears when something starts to wait and when it left, not when one waiter follows another", async () => {
    const v = new Deliver(s, "true"), heard: [number, boolean][] = []; v.onReach = id => heard.push([id, v.now(one)]); void v.wait(one.id, 60_000); expect(heard).toEqual([[one.id, true]]);
    for (let i = 0; i < 20; i++) void v.wait(one.id, 60_000); const stop = new AbortController(); void v.wait(one.id, 60_000, stop.signal); stop.abort(); await Bun.sleep(50); void v.wait(one.id, 60_000, stop.signal); const last = new AbortController(); void v.wait(one.id, 60_000, last.signal);
    await Bun.sleep(1700); expect(heard).toHaveLength(1); expect(v.now(one)).toBe(true); last.abort(); await until(() => heard.length === 2); expect(heard[1]).toEqual([one.id, false]);
    void v.wait(two.id, 60_000); expect(heard).toHaveLength(2); expect(v.now(two)).toBe(true); v.stop(); // Codex gets it either way.
  });
});

describe("deciding and archiving", () => {
  const D = "shop/checkout", away = (ref: string) => s.tx(() => s.putAway(ref, true)), back = (ref: string) => s.tx(() => s.putAway(ref, false)), kinds = () => s.decided(b).items.map(i => i.kind);
  for (const [what, ref] of [["board Pay", `${D}/pay`], ["design Checkout", D], ["project Shop", "shop"]] as const) test(`nothing on an archived ${what.split(" ")[0]} is undone until it is back`, async () => {
    const id = await clash("a"), was = html(), waited = open(), r = await choose(id), took = html(), at = rev(), c = await comment(); await s.tx(() => s.editDraft(now(c.id), { delete: true })); const c2 = await sent(); await answer(c2); await s.tx(() => s.keepResult(now(c2))); const list = s.decided(b);
    await away(ref); for (const which of [undefined, r.decision]) await expect(undo(which)).rejects.toThrow(`The ${what} is archived. Bring it back first`); expect(html()).toBe(took); expect(rev()).toBe(at); expect(now(c2).state).toBe("kept"); expect(s.comments(d.id)).toHaveLength(1);
    await back(ref); expect(s.decided(b)).toEqual(list); expect(kinds().sort()).toEqual(["choice", "comment", "deleted"]); expect(s.view(d).decided[b.id]!.n).toBe(3);
    await undo(); await undo(); await undo(); expect(html()).toBe(was); expect(open()).toEqual(waited); expect(kinds()).toEqual([]); expect(now(c2).state).toBe("done");
  });
  test("an archived board doesn't keep the others of its design from being undone under Decided", async () => {
    const id = await clash("a"), was = html(), r = await choose(id); await s.tx(() => s.write(d, { board: "old", html: HTML }, one.id)); const o = s.resolve(`${D}/old`).board!, x = await s.tx(() => s.comment(d, o, { el: "a", text: "Never mind", to: null, state: "note" })); await s.tx(() => s.editDraft(now(x.id), { delete: true }));
    await away(`${D}/old`); await expect(undo()).rejects.toThrow("The board old is archived"); await undo(r.decision); expect(html()).toBe(was);
  });
  test("going on from an earlier version after an undo gives that version, and what was decided before it can't come over it", async () => {
    const id = await clash("a"), before = html(), r = await choose(id), took = html(); await s.tx(() => s.closeVersion(d, "First")); await undo(r.decision); expect(html()).toBe(before);
    await s.tx(() => s.goOnFrom(d, 1)); expect(html()).toBe(took); await expect(undo(r.decision)).rejects.toThrow("already undone"); expect(open()).toHaveLength(1);
    const next = await choose(id); expect(html()).toBe(took); await undo(next.decision); expect(html()).toBe(took); expect(open()).toHaveLength(1);
  });
  test("going on from an earlier version brings an archived board back, with what was decided on it", async () => {
    const id = await clash("a"), was = html(); await choose(id); await s.tx(() => s.write(d, { board: "other", html: HTML }, one.id)); await s.tx(() => s.closeVersion(d, "First")); await away(`${D}/pay`); await s.tx(() => s.goOnFrom(d, 1));
    expect(kinds()).toEqual(["choice"]); await undo(); expect(html()).toBe(was); expect(open()).toHaveLength(1);
  });
  test("a comment given to another agent while its board is archived waits, and reaches the new one when the board is back", async () => {
    const v = new Deliver(s, "true"), three = await s.tx(() => s.session("claude", "three", "/k", "Third")), id = await sent(); await answer(id, "working", ""); await away(`${D}/pay`); await s.tx(() => s.giveTo(now(id), three.id));
    expect(v.reminder(one.id)).toContain("to another agent"); expect(v.reminder(three.id)).toBe(""); await expect(answer(id)).rejects.toThrow("to another agent"); const heard = v.wait(three.id, 5000); await Bun.sleep(150); expect(now(id)).toMatchObject({ state: "sent", handed_at: null, to_session: three.id });
    await back(`${D}/pay`); expect(await heard).toContain("Quieter"); v.stop();
  });
  test("the first page tells a change from an answer without one, as the board's own page does", async () => {
    const kind = () => s.overview()[0]!.designs[0]!.todo[0]?.kind, id = await sent(); await answer(id); expect(kind()).toBe("same"); expect(same(id)).toBe(true); await edit(rev(), one, { el: "a", text: "Blue" }); expect(kind()).toBe("done"); expect(same(id)).toBe(false);
    const x = await sent(); await answer(x, "question", "Which?"); expect(kind()).toBe("asked"); await clash("b"); expect(kind()).toBe("pick");
  });
});
