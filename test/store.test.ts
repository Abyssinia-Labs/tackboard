import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { projectOf } from "../src/git";
import { Store, type Design } from "../src/store";

let dir: string, s: Store, d: Design;
beforeEach(async () => { dir = mkdtempSync(join(tmpdir(), "tackboard-test-")); s = new Store(dir); d = await s.tx(() => s.design(s.project("/k", "Loaf").id, "Onboarding")); });
afterEach(() => { s.close(); rmSync(dir, { recursive: true, force: true }); });
const HTML = '<main data-id="m"><button data-id="a">A</button><button data-id="b">B</button></main>';
const board = async (html = HTML) => { await s.tx(() => s.write(d, { board: "First run", html }, null)); return s.resolve("loaf/onboarding/first-run").board!; };
const edit = (base: number, ...edits: any[]) => s.tx(() => s.edit(d, s.boards(d.id)[0]!, { base, edits }, null));
const html = () => s.head(s.boards(d.id)[0]!.id).doc.html;

test("two agents, two elements, one base: both land", async () => {
  await board(); const r = await Promise.all([edit(1, { el: "a", text: "A2" }), edit(1, { el: "b", text: "B2" })]);
  expect(r.map(x => x.applied)).toEqual([1, 1]); expect(html()).toContain(">A2<"); expect(html()).toContain(">B2<");
});
test("two agents, one element: the first stays, the second is kept beside it", async () => {
  await board(); await edit(1, { el: "a", text: "First" }); const r = await edit(1, { el: "a", text: "Second" });
  expect(r).toMatchObject({ applied: 0, rev: 2 }); expect(html()).toContain("First");
  const v = s.openVariants(d.id); expect(v).toHaveLength(1); expect(s.blob(v[0]!.hash)).toContain("Second");
  await edit(2, { el: "b", text: "Meanwhile" }); await s.tx(() => s.choose(v[0]!.id, true));
  expect(html()).toContain("Second"); expect(html()).toContain("Meanwhile"); expect(s.openVariants(d.id)).toHaveLength(0);
});
test("replacing a parent can't wipe out a newer change inside it, or bring back what was removed", async () => {
  await board(); await edit(1, { el: "a", text: "New" });
  expect((await edit(1, { el: "m", html: "<main>Mine</main>" })).applied).toBe(0);
  await edit(2, { el: "b", remove: true });
  expect((await edit(2, { el: "m", text: "x" })).applied).toBe(0); expect(html()).toContain("New");
});
test("an edit to a removed element is kept, not lost", async () => {
  await board(); await edit(1, { el: "b", remove: true }); const r = await edit(1, { el: "b", text: "Still here" });
  expect(r.applied).toBe(0); expect(s.blob(s.openVariants(d.id)[0]!.hash)).toContain("Still here");
});
test("several edits in one call build on each other", async () => { await board(); const r = await edit(1, { el: "a", text: "1" }, { el: "a", style: { color: "red" } }, { el: "m", append: "<p>end</p>" }); expect(r).toMatchObject({ applied: 3, rev: 2 }); });
test("replacing a whole board needs its revision", async () => {
  await board(); await expect(s.tx(() => s.write(d, { board: "first-run", html: "<p>x</p>" }, null))).rejects.toThrow("already exists");
  await edit(1, { el: "a", text: "New" }); expect((await s.tx(() => s.write(d, { board: "first-run", html: "<p>x</p>", base: 1 }, null))).applied).toBe(0); expect(html()).toContain("New");
});
test("a retry isn't done twice, even after a restart", async () => {
  await board(); const go = () => s.tx(() => s.edit(d, s.boards(d.id)[0]!, { base: 1, edits: [{ el: "m", append: "<i>x</i>" }], op: "k1" }, null));
  await go(); s.close(); s = new Store(dir); expect(await go()).toMatchObject({ replay: true, rev: 2 }); expect(html().match(/<i /g)).toHaveLength(1);
});
test("one bad change doesn't harm the others saved with it", async () => {
  await board(); const r = await Promise.allSettled([edit(1, { el: "a", text: "Good" }), edit(1, { el: "b", text: "x" }, { el: "nope", text: "x" }), edit(1, { el: "b", text: "Also" })]);
  expect(r.map(x => x.status)).toEqual(["fulfilled", "rejected", "fulfilled"]); expect(html()).toContain("Good"); expect(html()).toContain("Also");
  const now = html(), b = s.boards(d.id)[0]!; s.close(); s = new Store(dir); expect(s.head(b.id).doc.html).toBe(now);
});
test("versions: close, go back, and nothing in between is lost", async () => {
  await board(); await s.tx(() => s.closeVersion(d, "First pass")); await edit(1, { el: "a", text: "Two" }); await s.tx(() => s.write(d, { board: "extra", html: "<p>e</p>" }, null));
  expect(await s.tx(() => s.goOnFrom(d, 1))).toBe(3); expect(html()).toBe(HTML); expect(s.boards(d.id).map(b => b.slug)).toEqual(["first-run"]);
  const two = s.boards(d.id, 2); expect(two.map(b => b.slug)).toEqual(["first-run", "extra"]); expect(s.blob(two[0]!.hash)).toContain("Two");
});
test("a comment goes round: sent, asked, answered, done, kept", async () => {
  const b = await board(), me = await s.tx(() => s.session("codex", "t1"));
  const c = await s.tx(() => s.comment(d, b, { el: "a", text: "Make it blue", to: me.id, state: "waiting" })); expect(c.label).toBe("A button");
  const now = () => s.resolve("loaf/onboarding#c1").comment!;
  await expect(s.tx(() => s.answer(now(), me.id, { state: "done", text: "x" }))).rejects.toThrow("hasn't been sent");
  await s.tx(() => s.send([c.id])); expect(s.waitingFor(me.id)).toHaveLength(1);
  await s.tx(() => s.answer(now(), me.id, { state: "question", text: "Which blue?", options: ["Theme", "Brighter"] })); await s.tx(() => s.reply(now(), "Theme"));
  await s.tx(() => s.answer(now(), me.id, { state: "done", text: "Blue now." })); await s.tx(() => s.keepResult(now()));
  expect(now().state).toBe("kept"); expect(s.messages(c.id).map(m => m.text)).toEqual(["Make it blue", "Which blue?", "Theme", "Blue now."]);
});
test("a session found by its hook takes over what its connection did", async () => {
  const b = await board(), old = await s.tx(() => s.session("claude", "real")), conn = await s.tx(() => { const x = s.session("claude", null); s.addMcp("m1", x.id, "claude-code"); return x; });
  await s.tx(() => { s.comment(d, b, { el: "a", text: "Hi", to: conn.id, state: "waiting" }); return s.bindSession(conn.id, "real"); });
  expect(s.mcp("m1")!.session_id).toBe(old.id); expect(s.comments(d.id)[0]!.to_session).toBe(old.id);
});
test("worktrees and subfolders are one project", async () => {
  const g = (...a: string[]) => Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: join(dir, "repo") });
  await Bun.write(join(dir, "repo/web/a"), "a"); g("init", "-q"); g("add", "."); g("commit", "-qm", "a"); g("worktree", "add", "-q", "../other", "-b", "o");
  const [a, b, c] = await Promise.all([projectOf(join(dir, "repo")), projectOf(join(dir, "other")), projectOf(join(dir, "repo/web"))]);
  expect(a.name).toBe("repo"); expect(b.key).toBe(a.key); expect(c.key).toBe(a.key);
}, 30_000);
test("a repository only takes over its own folder's project, and only while it has none", async () => {
  const plain = await s.tx(() => s.project("/w/shop", "shop")), other = await s.tx(() => s.project("/w/shop/web", "web"));
  const repo = await s.tx(() => s.project("/w/shop/.git", "shop", "/w/shop")); expect(repo).toMatchObject({ id: plain.id, slug: "shop", key: "/w/shop/.git" });
  expect((await s.tx(() => s.project("/w/shop/.git", "shop", "/w/shop"))).id).toBe(plain.id); expect((await s.tx(() => s.project("/w/shop/web", "web"))).id).toBe(other.id);
  const apart = await s.tx(() => s.project("/w/shop", "shop")); expect(apart.id).not.toBe(plain.id); expect((await s.tx(() => s.project("/w/shop/.git", "shop", "/w/shop"))).id).toBe(plain.id);
});
test("what needs you leaves out removed boards, and its sign changes when there is something new to look at", async () => {
  const b = await board(), me = await s.tx(() => s.session("codex", "t1")), need = () => s.needing(d.id), first = () => s.overview()[0]!.designs[0]!; expect(need()).toEqual([]);
  const c = await s.tx(() => { const c = s.comment(d, b, { el: "a", text: "Blue", to: me.id, state: "waiting" }); s.send([c.id]); return c; }), say = (state: "done" | "question") => s.tx(() => s.answer(s.comments(d.id).find(x => x.id === c.id)!, me.id, { state, text: state }));
  expect(need()).toEqual([]); await say("done"); const was = need(); expect(was.map(x => x.slug)).toEqual(["first-run"]); expect(first()).toMatchObject({ waiting: 1, first: "first-run" });
  await say("question"); expect(need()).toHaveLength(1); expect(need()[0]!.sign).not.toBe(was[0]!.sign);
  await s.tx(() => s.removeBoard(d, b, null)); expect(need()).toEqual([]); expect(first()).toMatchObject({ waiting: 0, first: null });
});
