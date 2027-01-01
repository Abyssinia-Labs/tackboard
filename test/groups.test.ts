/** One feature, one design: what an agent says about it, what the person changes, and what then stays. */
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store, type Design } from "../src/store";
import { Agent, Service } from "./helper";

let dir: string, s: Store, d: Design, me: number;
beforeEach(async () => { dir = mkdtempSync(join(tmpdir(), "tackboard-test-")); s = new Store(dir); d = await s.tx(() => s.design(s.project("/k", "loaf").id, "Order page")); me = (await s.tx(() => s.session("codex", "t1"))).id; });
afterEach(() => { s.close(); rmSync(dir, { recursive: true, force: true }); });
const HTML = '<main data-id="m"><p data-id="p">Hi</p></main>', D = "loaf/order-page", now = (x = d) => s.resolve(`loaf/${x.slug}`).design, top = (slug = d.slug) => s.overview()[0]!.designs.find(x => x.slug === slug)!;
const draw = (board: string, more: object = {}, design = d) => s.tx(() => s.write(design, { board, html: HTML, ...more }, me)), other = (name = "Gift cards") => s.tx(() => s.design(d.project_id, name));
const first = (...bs: string[]) => s.tx(() => s.lookFirst(d, bs.map(board => ({ board, why: `See ${board}` })))), look = (slug: string, on: boolean) => s.tx(() => s.look(d, s.resolve(`${D}/${slug}`).board!, on)), picked = () => top().look, move = (ref: string, to: { design?: string; name?: string }) => s.tx(() => s.move(ref, to));
const see = (design = d) => s.tx(() => { for (const b of s.boards(design.id)) s.markSeen(b.id, b.rev); }), say = (a: { name?: string; about?: string; done?: boolean }) => s.tx(() => s.introduce(now(), a));

test("an agent says what a design is about, and names it better, until the person did", async () => {
  await draw("one"); expect(await say({ name: "Order in one go", about: " Pick  everything first. " })).toEqual([]); expect(top()).toMatchObject({ slug: "order-page", name: "Order in one go", about: "Pick everything first." });
  // Both names lead to it, so nobody starts a second one.
  expect((await other("Order in one go")).id).toBe(d.id); expect((await other("Order page")).id).toBe(d.id);
  await s.tx(() => s.rename(D, "Ordering")); expect((await say({ name: "Redesign" }))[0]).toContain("The person named it “Ordering”"); expect(top().name).toBe("Ordering");
  const g = await other(); await expect(s.tx(() => s.introduce(g, { name: "ordering" }))).rejects.toThrow("already a design called “Ordering”"); await expect(say({ about: "x".repeat(141) })).rejects.toThrow("too long");
});
test("only the boards to look at first count as new, and one that you opened still says when it changed", async () => {
  for (const b of ["one", "two", "three", "dark"]) await draw(b); expect(top()).toMatchObject({ unopened: 4, unseen: 4, look: [] });
  await first("two", "one"); expect(top()).toMatchObject({ unopened: 2, unseen: 2, look: ["two", "one"] }); expect(top().names.map(b => [b.slug, b.news])).toEqual([["one", "new"], ["two", "new"], ["three", null], ["dark", null]]);
  await see(); await draw("dark", { base: 1, html: HTML.replace("Hi", "Ho") }); expect(top()).toMatchObject({ unopened: 0, unseen: 1 });
  expect(s.view(d).boards.map(b => [b.slug, b.look, b.why])).toEqual([["one", 2, "See one"], ["two", 1, "See two"], ["three", null, null], ["dark", null, null]]);
});
test("what the person puts first, or doesn't, stays when the agent picks again", async () => {
  for (const b of ["one", "two", "three", "dark"]) await draw(b); await first("one", "two"); await look("dark", true); await look("one", false); expect(picked()).toEqual(["two", "dark"]);
  const told = await first("three", "one"); expect(picked()).toEqual(["three", "dark"]); expect(told.join(" ")).toContain("put one under other sizes and states"); expect(told.join(" ")).toContain("wants to look at dark first");
  await look("one", true); expect(picked()).toEqual(["three", "dark", "one"]); expect(s.view(d).boards[0]!.why).toBe("See one");
  await expect(first("one", "one")).rejects.toThrow("once"); await expect(first("nope")).rejects.toThrow('no board "nope"'); expect(await first()).toHaveLength(2);
});
test("a finished design opens again when it is drawn on, and once the person opened it, it takes new work to finish it", async () => {
  await draw("one"); await say({ done: true }); expect(top().done).toBeNumber(); await draw("two"); expect(top().done).toBeNull();
  await say({ done: true }); await draw("one", { base: 1, html: HTML.replace("Hi", "Ho") }); expect(top().done).toBeNull();
  await say({ done: true }); await Bun.sleep(3); await s.tx(() => s.finish(now(), false)); expect((await say({ done: true }))[0]).toContain("opened it again"); expect(top().done).toBeNull();
  await Bun.sleep(3); await draw("three"); expect(await say({ done: true })).toEqual([]); expect(top().done).toBeNumber();
  // Doing nothing to it keeps it as it is, also when somebody only says what it is about.
  await say({ about: "Ordering." }); expect(top().done).toBeNumber();
});
test("what an agent hasn't said is known, and only asked for when it matters", async () => {
  await draw("one"); expect(s.missing(d.id)).toEqual(["about"]); await say({ about: "Order." }); expect(s.missing(d.id)).toEqual([]);
  for (const b of ["two", "three", "four", "five"]) await draw(b); expect(s.missing(d.id)).toEqual([]); await draw("six"); expect(s.missing(d.id)).toEqual(["first"]); await first("six"); expect(s.missing(d.id)).toEqual([]);
});
test("a moved board takes along what was said and decided, and its old address and comments lead to it", async () => {
  const g = await other(); await draw("card", {}, g); for (const b of ["one", "two"]) await draw(b); await first("one"); const one = s.resolve(`${D}/one`).board!;
  const c = await s.tx(() => { const c = s.comment(d, one, { el: "p", text: "Shorter", to: me, state: "waiting" }); s.comment(g, s.resolve("loaf/gift-cards/card").board!, { el: "p", text: "Hm", to: me, state: "waiting" }); s.send([c.id]); return c; });
  const all = await s.tx(() => s.commentAll(d, [`${D}/one`, `${D}/two`].map(x => x.split("/").pop()!), { text: "Warmer", to: me, state: "waiting" }));
  expect(await move(`${D}/one`, { design: "loaf/gift-cards" })).toEqual({ ref: "loaf/gift-cards/one", design: "Gift cards" });
  expect([s.boards(d.id).map(b => b.slug), s.boards(g.id).map(b => b.slug), picked()]).toEqual([["two"], ["card", "one"], []]);
  expect(s.resolve(`${D}/one`)).toMatchObject({ design: { id: g.id }, board: { id: one.id } }); const at = s.resolve(`${D}#c${c.n}`); expect(at).toMatchObject({ design: { id: g.id }, comment: { id: c.id, n: 2 } }); expect(s.resolve("loaf/gift-cards#c2").comment!.id).toBe(c.id);
  expect(s.view(d).comments.map(x => [x.id, x.boards!.length])).toEqual([[all.id, 1]]); expect(s.view(d).moved).toEqual({ one: "loaf/gift-cards/one" }); expect(s.view(now(g)).comments).toHaveLength(2);
  // An agent can go on with what it holds, and isn't left drawing the same board twice.
  await s.tx(() => s.answer(at.comment!, me, { state: "done", text: "Shorter." })); expect(s.yours().map(y => y.ref)).toEqual(["loaf/gift-cards"]); await expect(draw("one", { base: 1 })).rejects.toThrow("loaf/gift-cards/one now, at revision 1");
  // And back, as if nothing had happened.
  expect((await move("loaf/gift-cards/one", { design: D })).ref).toBe(`${D}/one`); expect(s.boards(d.id).map(b => b.slug)).toEqual(["one", "two"]); expect(picked()).toEqual(["one"]); expect(s.resolve(`${D}#c${c.n}`).comment!.id).toBe(c.id); expect(s.resolve(`${D}#c${c.n}`).comment!.n).toBe(c.n); expect(s.resolve("loaf/gift-cards#c2").design.id).toBe(d.id); expect(s.view(d).moved).toEqual({});
});
test("versions that were closed keep a moved board as it was, there and back", async () => {
  const g = await other(); await draw("card", {}, g); for (const b of ["one", "two"]) await draw(b); await s.tx(() => s.closeVersion(d, "First")); await draw("one", { base: 1, html: HTML.replace("Hi", "Ho") }); const was = s.boards(d.id, 1).map(b => [b.slug, b.hash]);
  await move(`${D}/one`, { design: "loaf/gift-cards" }); expect(s.boards(d.id, 1).map(b => [b.slug, b.hash])).toEqual(was); expect(s.boards(d.id).map(b => b.slug)).toEqual(["two"]); expect(s.boards(g.id).map(b => [b.slug, b.rev])).toEqual([["card", 1], ["one", 2]]);
  await s.tx(() => s.closeVersion(now(g), "Theirs")); await s.tx(() => s.closeVersion(d, "Second")); expect(s.boards(d.id, 2).map(b => b.slug)).toEqual(["two"]);
  await move(`${D}/one`, { design: D }); expect(s.boards(d.id, 1).map(b => [b.slug, b.hash])).toEqual(was); expect(s.boards(d.id, 2).map(b => b.slug)).toEqual(["two"]); expect(s.boards(d.id).map(b => [b.slug, b.rev])).toEqual([["one", 2], ["two", 1]]); expect(s.boards(g.id, 1).map(b => b.slug)).toEqual(["card", "one"]);
  expect(s.get("select 1 from board where slug=''")).toBeNull(); await draw("one", { base: 2, html: HTML }); expect(s.head(s.resolve(`${D}/one`).board!.id).rev).toBe(3);
});
test("what was drawn on the board that stayed for a closed version isn't lost when the moved one comes back", async () => {
  const g = await other(); await draw("card", {}, g); await draw("two"); await s.tx(() => s.closeVersion(d, "Without")); await draw("one"); await s.tx(() => s.closeVersion(d, "With")); await move(`${D}/one`, { design: "loaf/gift-cards" }); await s.tx(() => s.goOnFrom(d, 2));
  // Another agent goes on with each of them.
  const by = (await s.tx(() => s.session("claude", "t2"))).id, drawn = (x: Design, text: string) => s.tx(() => s.write(x, { board: "one", html: HTML.replace("Hi", text), base: s.head(s.resolve(`loaf/${x.slug}/one`).board!.id).rev }, by)); await drawn(d, "Here"); const n = s.openVersion(d.id), has = () => s.boards(d.id, n).map(b => b.hash).sort(), was = has(); expect(was).toHaveLength(2);
  await s.tx(() => s.closeVersion(d, "Drawn on")); await s.tx(() => s.goOnFrom(d, 1)); for (const t of ["Gift", "Gifts", "Given"]) await drawn(g, t); await move("loaf/gift-cards/one", { design: D }); expect(has()).toEqual(was);
});
test("a new group is made for a board, and what can't be done says why", async () => {
  for (const b of ["one", "two"]) await draw(b); const r = await move(`${D}/one`, { name: "Order page two" }); expect(r).toEqual({ ref: "loaf/order-page-two/one", design: "Order page two" });
  await expect(move(`${D}/two`, { name: "order page" })).rejects.toThrow("already a group"); await expect(move(`${D}/two`, { name: " " })).rejects.toThrow("name"); await expect(move(D, { name: "x" })).rejects.toThrow("which board");
  const apart = await s.tx(() => s.design(s.project("/z", "Mill").id, "Flour")); await expect(move(`${D}/two`, { design: "mill/flour" })).rejects.toThrow("same project"); expect(apart.id).toBeNumber();
  await s.tx(() => s.rename(`${D}/two`, "One")); await expect(move(`${D}/two`, { design: "loaf/order-page-two" })).rejects.toThrow("already has a board called “One”");
  // The name was the person's, so an agent can't change it.
  expect((await s.tx(() => s.introduce(s.resolve("loaf/order-page-two").design, { name: "Other" })))[0]).toContain("The person named it");
  await s.tx(() => s.handOver(d, { boards: ["two"], to: me, note: "" })); await s.tx(() => s.rename(`${D}/two`, "Two")); await expect(move(`${D}/two`, { design: "loaf/order-page-two" })).rejects.toThrow("building");
});

/* ---- as an agent meets it ---- */

let x: Service, a: Agent, work: string;
beforeAll(async () => { x = await Service.start(); work = join(x.home, "work", "loaf"); mkdirSync(work, { recursive: true }); a = await new Agent(x.at).join(); });
afterAll(async () => { await x.end(); });
const post = (path: string, body: object) => fetch(`${x.at}/api/${path}`, { method: "POST", body: JSON.stringify(body) }).then(r => r.json()) as Promise<any>, call = async (tool: string, args: object) => { const r = await a.call(tool, args); if (r.error) throw new Error(r.text); return r.text; };
test("an agent hears which groups there are, what is missing, and what the person changed", async () => {
  const none = await call("open", { dir: work, design: "A better way to order" }); expect(none).not.toContain("already"); expect(none).not.toContain("can't tell"); const A = "loaf/a-better-way-to-order";
  expect(await call("write", { design: A, board: "try", html: HTML })).toContain("canvas_open with design and about"); await call("open", { dir: work, design: "A better way to order", about: "Pick everything first, then pay once." });
  expect(await call("write", { design: A, board: "pay", html: HTML })).not.toContain("can't tell"); for (const b of ["dark", "small", "empty"]) await call("write", { design: A, board: b, html: HTML }); expect(await call("write", { design: A, board: "sent", html: HTML })).toContain("canvas_order with first");
  expect(await call("order", { design: A, first: [{ board: "try", why: "Press U and order." }, { board: "pay", why: "One payment." }] })).toContain("looks at these first: try, pay."); expect((await a.call("order", { design: A, first: "123456".split("").map(board => ({ board, why: "x" })) })).error).toBe(true); expect((await a.call("order", { design: A })).error).toBe(true);
  // Starting another shows the ones that are there, with their sentence.
  const next = await call("open", { dir: work, design: "Ordering v2" }); expect(next).toContain("This one is new"); expect(next).toContain(`${A}  “A better way to order”: Pick everything first, then pay once.`); expect(await call("list", {})).toContain("Pick everything first, then pay once.");
  expect(await call("open", { dir: work, design: A })).toContain("to look at first"); expect(await call("open", { dir: work, design: A, done: true })).toContain("It is done.");
  await call("open", { dir: work, design: "Gift cards" }); await call("write", { design: "loaf/gift-cards", board: "card", html: HTML }); expect(await post("move", { ref: `${A}/dark`, to: "loaf/gift-cards" })).toMatchObject({ ref: "loaf/gift-cards/dark" });
  expect(await call("edit", { board: `${A}/dark`, base: 1, edits: [{ el: "p", text: "Ho" }] })).toContain("Saved. loaf/gift-cards/dark is at revision 2. The person moved it"); expect((await a.call("write", { design: A, board: "dark", html: HTML })).text).toContain("The person moved dark to Gift cards"); expect(await call("read", { board: `${A}/dark` })).toContain("Ho");
  await post("look", { ref: `${A}/try`, first: false }); expect(await call("order", { design: A, first: [{ board: "try", why: "x" }, { board: "sent", why: "y" }] })).toContain("stays there"); await post("finish", { ref: A, done: false }); expect(await call("open", { dir: work, design: A, done: true })).toContain("stays open");
});
