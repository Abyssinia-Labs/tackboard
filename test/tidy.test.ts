/** Renaming and archiving: what the person does, and what an agent then hears. */
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NameTaken } from "../src/config";
import { Store, type Design } from "../src/store";
import { type Passed, step } from "../src/ui/next";
import { Agent, Service } from "./helper";

let dir: string, s: Store, d: Design;
beforeEach(async () => { dir = mkdtempSync(join(tmpdir(), "tackboard-test-")); s = new Store(dir); d = await s.tx(() => s.design(s.project("/k", "loaf").id, "Order page")); });
afterEach(() => { s.close(); rmSync(dir, { recursive: true, force: true }); });
const HTML = '<main data-id="m"><p data-id="p">Hi</p></main>', D = "loaf/order-page";
const draw = (board: string, more: object = {}, design = d) => s.tx(() => s.write(design, { board, html: HTML, ...more }, null));
const rename = (ref: string, name: string) => s.tx(() => s.rename(ref, name)), away = (ref: string) => s.tx(() => s.putAway(ref, true)), back = (ref: string) => s.tx(() => s.putAway(ref, false));
const slugs = () => s.boards(d.id).map(b => b.slug), top = () => s.overview().flatMap(p => p.designs);

test("a new name changes no address, and agents find it by either name", async () => {
  await draw("Home"); await rename("loaf", "Loaf bakery"); await rename(D, "Checkout"); await rename(`${D}/home`, "Start");
  const r = s.resolve(`${D}/home`); expect([r.project.name, r.design.name, r.board!.name]).toEqual(["Loaf bakery", "Checkout", "Start"]);
  for (const n of ["Checkout", "checkout", "Order page"]) expect((await s.tx(() => s.design(d.project_id, n))).id).toBe(d.id);
  expect((await s.tx(() => s.project("/k", "loaf"))).name).toBe("Loaf bakery");
  expect((await draw("Start", { base: 1 })).board).toBe("home"); expect(slugs()).toEqual(["home"]);
});
test("a name the person gave isn't changed by an agent that redraws the board", async () => {
  await draw("Home", { name: "Home" }); await draw("home", { name: "Home page", base: 1 }); expect(s.boards(d.id)[0]!.name).toBe("Home page");
  await rename(`${D}/home`, "Start"); await draw("home", { name: "Home page", base: 2 }); expect(s.boards(d.id)[0]!.name).toBe("Start");
});
test("a name can't be empty, too long or taken", async () => {
  await draw("One"); await draw("Two");
  for (const [n, says] of [["  ", "Give it a name"], ["x".repeat(81), "too long"], ["two", "already a board"]] as const) await expect(rename(`${D}/one`, n)).rejects.toThrow(says);
  await rename(`${D}/one`, " ቤት   ዳቦ "); expect(s.boards(d.id)[0]!.name).toBe("ቤት ዳቦ"); await expect(rename("loaf/nope", "x")).rejects.toThrow('no design "nope"'); await expect(rename("nope", "x")).rejects.toThrow('no project "nope"');
});
test("an archived board, design or project is in no list, and comes back as it was", async () => {
  await draw("One"); await draw("Two"); await draw("Three");
  await away(`${D}/two`); expect(slugs()).toEqual(["one", "three"]); expect(top()[0]).toMatchObject({ boards: 2, names: [{ slug: "one" }, { slug: "three" }] }); expect(s.view(d)).toMatchObject({ archived: 1 });
  await back(`${D}/two`); expect(slugs()).toEqual(["one", "two", "three"]);
  await away(D); expect(top()).toHaveLength(0); expect(s.projects()).toHaveLength(1); await back(D); expect(top()).toHaveLength(1);
  await away("loaf"); expect(s.overview()).toHaveLength(0); await back("loaf"); expect(slugs()).toEqual(["one", "two", "three"]);
});
test("nobody draws on what is archived, and the answer says what to do", async () => {
  await draw("One"); await draw("Two"); const one = s.resolve(`${D}/one`).board!, says = /archived the \w+ .*nothing was saved.*bring it back at http:\/\/\S+\/\?archive/;
  await away(`${D}/one`); await expect(draw("one", { base: 1 })).rejects.toThrow(says); await expect(draw("One")).rejects.toThrow(says);
  await expect(s.tx(() => s.edit(d, one, { base: 1, edits: [{ el: "p", text: "x" }] }, null))).rejects.toThrow(says); await expect(s.tx(() => s.removeBoard(d, one, null))).rejects.toThrow(says);
  expect((await draw("Two", { base: 1 })).applied).toBe(1); await away("loaf"); await expect(draw("Three")).rejects.toThrow("the project Loaf"); await expect(s.tx(() => s.order(d, ["two"]))).rejects.toThrow(says);
});
test("a question on an archived board waits with it, and is your turn again when it is back", async () => {
  await draw("One"); const me = await s.tx(() => s.session("codex", "t1")), b = s.resolve(`${D}/one`).board!, other = await s.tx(() => s.design(d.project_id, "Other")); await draw("x", {}, other);
  const c = await s.tx(() => s.comment(d, b, { el: "p", text: "Bluer", to: me.id, state: "waiting" })); await s.tx(() => s.send([c.id]));
  await s.tx(() => s.answer(s.resolve(`${D}#c1`).comment!, me.id, { state: "question", text: "Which blue?", options: ["Sky"] }));
  expect(top()[0]).toMatchObject({ waiting: 1, first: "one", todo: [{ slug: "one", kind: "asked", said: "Which blue?" }] }); expect(s.view(other).elsewhere).toMatchObject([{ ref: D, needing: [{ slug: "one" }] }]);
  for (const ref of [`${D}/one`, D, "loaf"]) { await away(ref); expect(s.yours()).toHaveLength(0); expect(s.needing(d.id)).toHaveLength(0); expect(s.view(other).elsewhere).toHaveLength(0); await back(ref); expect(s.yours()).toHaveLength(1); }
  await away(`${D}/one`); expect(s.view(d).comments).toHaveLength(0); await back(`${D}/one`); expect(s.view(d).comments).toHaveLength(1);
});
test("Space goes past what is archived, and finds what was skipped once it is back", async () => {
  const me = await s.tx(() => s.session("codex", "t1")), cake = await s.tx(() => s.design(s.project("/c", "cake").id, "Menu")), pie = await s.tx(() => s.design(s.project("/p", "pie").id, "Menu"));
  for (const [x, ref, board] of [[d, D, "one"], [d, D, "two"], [cake, "cake/menu", "three"], [pie, "pie/menu", "four"]] as const) {
    await draw(board, {}, x); const c = await s.tx(() => { const c = s.comment(x, s.resolve(`${ref}/${board}`).board!, { el: "p", text: "Bluer", to: me.id, state: "waiting" }); s.send([c.id]); return c; });
    await s.tx(() => s.answer(s.comments(x.id).find(y => y.id === c.id)!, me.id, { state: "done", text: "Done." }));
  }
  let passed: Passed = new Map(), at = "one", x = d, ref = D;
  const look = () => { const v = s.view(x); return step({ ref, at, order: v.boards.map(b => b.slug), needing: v.needing, fresh: [], far: v.elsewhere, passed }); };
  const says = () => { const n = look(); return "to" in n ? `${n.kind} ${n.n} ${n.to.ref}/${n.to.board}` : n.kind; }, press = () => { const n = look(); if (!("to" in n)) throw new Error("Nowhere to go."); passed = n.passed; ref = n.to.ref; at = n.to.board; x = s.resolve(ref).design; };
  expect(says()).toBe(`need 1 ${D}/two`); await away(`${D}/two`); expect(says()).toBe("far 1 cake/menu/three"); // The next board, the next design, the next project.
  await away("cake/menu"); expect(says()).toBe("far 1 pie/menu/four"); await back("cake/menu"); await away("cake"); expect(says()).toBe("far 1 pie/menu/four"); await away("pie"); expect(says()).toBe("here");
  for (const r of [`${D}/two`, "cake", "pie"]) await back(r); press(); press(); expect(says()).toBe("far 1 pie/menu/four"); press(); expect(says()).toBe(`again 3 ${D}/one`);
  await away(`${D}/one`); expect(says()).toBe(`again 2 ${D}/two`); await away(D); expect(says()).toBe("again 1 cake/menu/three"); await away("cake"); expect(says()).toBe("here"); // What was skipped.
  await back("cake"); await back(D); expect(says()).toBe(`again 2 ${D}/two`); await back(`${D}/one`); expect(says()).toBe(`again 3 ${D}/one`);
});
test("a comment on its way to an agent waits while its board is archived, and goes out after", async () => {
  await draw("One"); const me = await s.tx(() => s.session("claude", "x")), c = await s.tx(() => s.comment(d, s.resolve(`${D}/one`).board!, { el: "p", text: "Bluer", to: me.id, state: "waiting" })); await s.tx(() => s.send([c.id]));
  for (const ref of [`${D}/one`, D, "loaf"]) {
    await away(ref); expect(s.waitingFor(me.id)).toHaveLength(0); const heard: number[] = [], off = s.onEvents(es => { for (const e of es) if (e.type === "comment") heard.push(e.id!); });
    await back(ref); off(); expect(heard).toEqual([c.id]); expect(s.waitingFor(me.id)).toHaveLength(1);
  }
});
test("the only board of a design can go, and the design stays", async () => {
  await draw("One"); await away(`${D}/one`); expect(top()[0]).toMatchObject({ boards: 0, waiting: 0, first: null, latest: [] }); expect(s.view(d)).toMatchObject({ boards: [], archived: 1 });
});
test("what took an archived one's name keeps it, and the archived one comes back under a new name", async () => {
  await draw("One"); await draw("Two"); await away(`${D}/one`); await draw("One again"); await rename(`${D}/one-again`, "One");
  await expect(back(`${D}/one`)).rejects.toBeInstanceOf(NameTaken); await expect(s.tx(() => s.putAway(`${D}/one`, false, "Two"))).rejects.toThrow("already a board"); expect(slugs()).toEqual(["two", "one-again"]);
  await s.tx(() => s.putAway(`${D}/one`, false, "First one")); expect(s.boards(d.id).map(b => [b.slug, b.name])).toEqual([["one", "First one"], ["two", "Two"], ["one-again", "One"]]);
  expect((await draw("One", { base: 1 })).board).toBe("one-again"); expect((await draw("First one", { base: 1 })).board).toBe("one");
});
test("two that agents gave one name come back without a question, because their addresses tell them apart", async () => {
  await draw("a", { name: "Home" }); await draw("b", { name: "Home" }); await away(`${D}/a`); await back(`${D}/a`); expect(slugs()).toEqual(["a", "b"]);
});
test("a name means the one that is there, before one that is archived", async () => {
  const p = d.project_id, made = await s.tx(() => s.design(p, "Pay new")), open = (n: string) => s.tx(() => s.design(p, n).slug);
  await rename(D, "Checkout"); await away(D); expect(await open("Checkout")).toBe("order-page"); // Nothing else has the name, so the agent hears that it is archived.
  await rename("loaf/pay-new", "Checkout"); expect(await open("Checkout")).toBe("pay-new"); await expect(back(D)).rejects.toBeInstanceOf(NameTaken);
  await draw("home", {}, made); await draw("home-2", {}, made); await away("loaf/pay-new/home"); await rename("loaf/pay-new/home-2", "Home");
  expect((await draw("Home", { base: 1 }, made)).board).toBe("home-2");
  await expect(draw("home", { base: 1 }, made)).rejects.toThrow("the board home (loaf/pay-new/home)"); // The address of the archived one, with its revision: never drawn over the other.
});
test("closed versions keep an archived board, and going back to one brings it back", async () => {
  await draw("One"); await draw("Two"); await s.tx(() => s.closeVersion(d, "First")); await away(`${D}/two`);
  expect(s.boards(d.id, 1).map(b => b.slug)).toEqual(["one", "two"]); expect(s.boards(d.id, 2).map(b => b.slug)).toEqual(["one"]);
  await s.tx(() => s.goOnFrom(d, 1)); expect(slugs()).toEqual(["one", "two"]); expect(s.archive()).toHaveLength(0);
});
test("a closed version has what was in it when it closed, also after something is brought back", async () => {
  await draw("Keep"); await draw("Gone"); await away(`${D}/gone`); await s.tx(() => s.closeVersion(d, "First")); const at = (n: number) => s.boards(d.id, n).map(b => b.slug);
  expect(at(1)).toEqual(["keep"]); await back(`${D}/gone`); expect(at(1)).toEqual(["keep"]); expect(at(2)).toEqual(["keep", "gone"]);
  await s.tx(() => s.closeVersion(d, "Second")); await away(`${D}/gone`); expect([at(1), at(2), at(3)]).toEqual([["keep"], ["keep", "gone"], ["keep"]]);
  await s.tx(() => s.goOnFrom(d, 1)); expect([at(3), at(4)]).toEqual([["keep"], ["keep"]]); expect(s.archive()).toHaveLength(1); await s.tx(() => s.goOnFrom(d, 2)); expect(slugs()).toEqual(["keep", "gone"]);
});
test("going back to a version lets a waiting comment go, and won't leave two boards with one name", async () => {
  await draw("One"); await draw("Two"); const me = await s.tx(() => s.session("claude", "x")), c = await s.tx(() => s.comment(d, s.resolve(`${D}/one`).board!, { el: "p", text: "Bluer", to: me.id, state: "waiting" })); await s.tx(() => s.send([c.id]));
  await s.tx(() => s.closeVersion(d, "First")); await away(`${D}/one`); await rename(`${D}/two`, "One"); await expect(s.tx(() => s.goOnFrom(d, 1))).rejects.toThrow("Bring it back from the archive under a new name first"); expect(s.openVersion(d.id)).toBe(2);
  await rename(`${D}/two`, "Two"); const heard: number[] = [], off = s.onEvents(es => { for (const e of es) if (e.type === "comment") heard.push(e.id!); });
  await s.tx(() => s.goOnFrom(d, 1)); off(); expect(heard).toEqual([c.id]); expect(s.waitingFor(me.id)).toHaveLength(1);
});
test("two versions of an archived board aren't a choice that waits", async () => {
  await draw("One"); const b = s.resolve(`${D}/one`).board!; for (const text of ["1", "2"]) await s.tx(() => s.edit(d, b, { base: 1, edits: [{ el: "p", text }] }, null));
  expect(s.openVariants(d.id)).toHaveLength(1); await away(`${D}/one`); expect(s.openVariants(d.id)).toHaveLength(0); await back(`${D}/one`); expect(s.openVariants(d.id)).toHaveLength(1);
});
test("the archive names what was put away, not everything in it", async () => {
  await draw("One"); await draw("Two"); await away(`${D}/one`); expect(s.archive()).toMatchObject([{ kind: "board", ref: `${D}/one`, name: "One", inside: "Order page" }]);
  await away(D); expect(s.archive()).toMatchObject([{ kind: "design", ref: D, inside: "Loaf", holds: 1 }]); await away("loaf"); expect(s.archive()).toMatchObject([{ kind: "project", ref: "loaf", holds: 0 }]);
  await back("loaf"); await back(D); expect(s.archive().map(x => x.ref)).toEqual([`${D}/one`]); expect(s.archive()[0]!.cover!.hash).toHaveLength(40);
});
test("the overview knows what changed last, by whom, and what you haven't seen", async () => {
  const me = await s.tx(() => s.session("codex", "t1")), by = (board: string, base?: number) => s.tx(() => s.write(d, { board, html: `<p>${Math.random()}</p>`, base }, me.id));
  await by("one"); await Bun.sleep(2); await by("two"); expect(top()[0]).toMatchObject({ unseen: 2, unopened: 2, latest: [{ slug: "two", by: "codex" }, { slug: "one" }], names: [{ slug: "one", news: "new" }, { slug: "two", news: "new" }] });
  await s.tx(() => { for (const b of s.boards(d.id)) s.markSeen(b.id, b.rev); }); expect(top()[0]).toMatchObject({ unseen: 0 }); await Bun.sleep(2); await by("one", 1); expect(top()[0]).toMatchObject({ unseen: 1, unopened: 0 }); expect(top()[0]).toMatchObject({ latest: [{ slug: "one" }, { slug: "two" }], names: [{ slug: "one", news: "updated" }, { slug: "two", news: null }] });
});
test("designs saved before this open unchanged, and an older copy can still open them after", async () => {
  await draw("One"); const file = s.db.filename; s.db.exec("drop table tidy; drop index comment_yours"); s.close(); s = new Store(dir); expect(s.db.filename).toBe(file); expect(slugs()).toEqual(["one"]);
  expect((s.db.query("pragma user_version").get() as any).user_version).toBe(1);
});

/* ---- with the service ---- */
let x: Service, work: string;
beforeAll(async () => { x = await Service.start(); work = join(x.home, "work", "loaf"); mkdirSync(work, { recursive: true }); });
afterAll(() => x.end());
test("an agent in the middle of drawing hears that its design was archived", async () => {
  const a = await new Agent(x.at).join(), post = (p: string, body: object) => fetch(`${x.at}/api/${p}`, { method: "POST", body: JSON.stringify(body) }), get = (p: string) => fetch(`${x.at}/api/${p}`);
  await a.call("open", { dir: work, design: "Order page" }); await a.call("write", { design: D, board: "home", html: HTML });
  expect((await post("archive", { ref: D })).ok).toBe(true);
  for (const [tool, args] of [["edit", { board: `${D}/home`, base: 1, edits: [{ el: "p", text: "x" }] }], ["write", { design: D, board: "more", html: HTML }], ["open", { dir: work, design: "Order page" }]] as const) expect(await a.call(tool, args)).toMatchObject({ error: true, text: expect.stringContaining("The person archived the design Order page") });
  expect((await a.call("list", {})).text).not.toContain(D); expect((await a.call("read", { board: `${D}/home` })).text).toContain("so it can't be changed");
  const gone = await get(`design?ref=${D}`); expect(gone.status).toBe(410); expect(await gone.json()).toMatchObject({ archived: { kind: "design", ref: D } }); expect(await get("archive").then(r => r.json())).toMatchObject([{ ref: D, holds: 1 }]);
  expect((await post("bring-back", { ref: D })).ok).toBe(true); expect((await a.call("edit", { board: `${D}/home`, base: 1, edits: [{ el: "p", text: "x" }] })).text).toContain("revision 2");
  await post("rename", { ref: D, name: "Checkout" }); expect((await a.call("list", {})).text).toContain(`${D} “Checkout”`); expect((await a.call("open", { dir: work, design: "Checkout" })).text).toMatch(/^loaf\/order-page, version 1\..*“Checkout”/);
  await a.call("write", { design: D, board: "other", html: HTML }); await post("archive", { ref: `${D}/other` }); await post("rename", { ref: `${D}/home`, name: "Other" });
  const taken = await post("bring-back", { ref: `${D}/other` }); expect([taken.status, ((await taken.json()) as any).taken]).toEqual([400, true]); expect((await post("bring-back", { ref: `${D}/other`, name: "Second" })).ok).toBe(true); await post("archive", { ref: `${D}/other` });
  await post("archive", { ref: `${D}/home` }); expect((await a.call("open", { dir: work, design: "Checkout" })).text).toContain("archived 2 other boards here"); expect((await post("rename", { ref: D, name: " " })).status).toBe(400);
}, 15_000);
