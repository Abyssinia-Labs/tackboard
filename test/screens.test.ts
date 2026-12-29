import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type OneDesign, acrossOf, designsOf, drawing, flow, groupOf, highOf, hold, isDone, isOpen, news, picks, rest, rowsOf, wideOf } from "../src/ui/home";
import { byProject, findIn } from "../src/ui/list";
import { fillAll, fitAll, placeBeside, scaleOf } from "../src/ui/layout";
import { type Board, type View, FIRST, HOME, REST, count, defaultTo, isUnseen, nameOf, newsOf, partsOf, projectAt, readRoute, shortName, toSee, todos, urlOf } from "../src/ui/lib";
import { newerBuild } from "../src/ui/version";
import { Agent, Service } from "./helper";

let s: Service, repo: string, a: Agent, b: Agent; const D = () => `${ref}`; let ref = "";
const post = async (p: string, body: object) => { const r = await fetch(`${s.at}/api/${p}`, { method: "POST", body: JSON.stringify(body) }); return { ok: r.ok, body: await r.json() as any }; };
const view = (version?: number) => fetch(`${s.at}/api/design?ref=${ref}${version ? `&version=${version}` : ""}`).then(r => r.json()) as Promise<View>;
const board = `<main data-id="m"><button data-id="go">Import</button><p data-id="p">Hello</p></main>`;
beforeAll(async () => {
  s = await Service.start({ TACKBOARD_CODEX: join(import.meta.dir, "fake-codex.sh"), FAKE_CODEX_LOG: join(tmpdir(), "tackboard-unused.log") }); repo = mkdtempSync(join(tmpdir(), "tackboard-repo-")); Bun.spawnSync(["git", "init", "-q", repo]);
  a = await new Agent(s.at, "claude-code").join(); b = await new Agent(s.at, "Cursor").join();
  ref = /^(\S+),/.exec((await a.call("open", { dir: repo, design: "First run", task: "Card" })).text)![1]!; await b.call("open", { dir: repo, design: "First run", task: "Phone" });
  await a.call("write", { design: ref, board: "main", name: "Main", html: board, width: 800, height: 600 });
}, 30_000);
afterAll(async () => { await s.end(); rmSync(repo, { recursive: true, force: true }); });

test("only a different, well-formed build id is newer", () => {
  expect(newerBuild("abc1234-m1x2y3", { build: "def5678-m1x2zz" })).toBe("def5678-m1x2zz");
  for (const x of [{ build: "abc1234-m1x2y3" }, { build: "dev" }, { build: "" }, { build: "<html>" }, { build: 7 }, {}, null, "def5678-m1x2zz", undefined]) expect(newerBuild("abc1234-m1x2y3", x)).toBeNull();
});
test("a comment waits, can be changed, and is sent when you say so", async () => {
  const c = await post("comment", { board: `${D()}/main`, el: "go", text: "Blue, please", to: (await view()).sessions.find(x => x.harness === "claude")!.id }); expect(c.ok).toBe(true);
  let v = await view(); expect(v.comments[0]!.state).toBe("waiting"); expect(todos(v)).toHaveLength(0);
  expect((await a.call("comments", {})).text).not.toContain("Blue, please");
  await post("draft", { id: c.body.id, text: "Blue, and larger" }); await post("send", { ids: [c.body.id] });
  expect((await a.call("comments", {})).text).toContain("Blue, and larger");
  v = await view(); expect(v.comments[0]!.state).toBe("working");
});
test("a finished comment is your turn, shows what was there before, and is gone once kept", async () => {
  const was = (await view()).boards[0]!.hash;
  await a.call("edit", { board: `${D()}/main`, base: 1, edits: [{ el: "go", text: "Import notes" }] }); await a.call("answer", { comment: `${D()}#c1`, state: "done", text: "made it so." });
  const v = await view(), t = todos(v); expect(t.map(x => x.kind)).toEqual(["done"]); expect(t[0]!.comments[0]!.before).toBe(was); expect(v.boards[0]!.hash).not.toBe(was);
  await post("keep", { ids: [v.comments[0]!.id] }); expect(todos(await view())).toHaveLength(0);
});
test("two versions of one thing are your turn; the choice counts as seen", async () => {
  const rev = (await view()).boards[0]!.rev;
  await a.call("edit", { board: `${D()}/main`, base: rev, edits: [{ el: "go", text: "One" }] }); await b.call("edit", { board: `${D()}/main`, base: rev, edits: [{ el: "go", text: "Two" }] });
  let v = await view(); const t = todos(v); expect(t[0]!.kind).toBe("pick"); const x = t[0]!.variants[0]!;
  expect(nameOf(v, x.other)).toBe("Claude Code"); expect(nameOf(v, x.by)).toBe("Cursor");
  expect((await post("choose", { id: x.id, take: true })).ok).toBe(true); expect((await post("choose", { id: x.id, take: true })).ok).toBe(false);
  v = await view(); expect(todos(v)).toHaveLength(0); expect(v.boards[0]!.seen).toBe(v.boards[0]!.rev);
  expect(await fetch(`${s.at}/render/${v.boards[0]!.hash}`).then(r => r.text())).toContain("Two");
});
test("a closed version keeps its boards, and you can go on from it", async () => {
  await post("close-version", { design: D(), name: "First pass" }); const old = (await view(1)).boards[0]!.hash, rev = (await view()).boards[0]!.rev;
  await a.call("edit", { board: `${D()}/main`, base: rev, edits: [{ el: "p", text: "Changed later" }] });
  expect((await view(1)).boards[0]!.hash).toBe(old); expect((await view()).boards[0]!.hash).not.toBe(old); expect(todos(await view(1))).toHaveLength(0);
  await post("go-on", { design: D(), from: 1 }); const v = await view(); expect(v.boards[0]!.hash).toBe(old); expect(v.open).toBe(3);
});
test("a comment goes to whoever drew the board, and an unknown design says so", async () => {
  const v = await view(); expect(defaultTo(v, { ...v.boards[0]!, by: v.sessions.find(x => x.harness === "cursor")!.id })).toBe(v.sessions.find(x => x.harness === "cursor")!.id);
  const r = await fetch(`${s.at}/api/design?ref=nope/nothing`); expect(r.ok).toBe(false); expect((await r.json() as any).error.length).toBeGreaterThan(10);
});
test("a page left open hears about changes, and a picture is ready before anyone asks", async () => {
  const r = await fetch(`${s.at}/events`), read = r.body!.getReader(); await read.read();
  await a.call("write", { design: ref, board: "next", name: "Next", html: board, width: 400, height: 300 });
  let got = ""; while (!got.includes("board")) got += new TextDecoder().decode((await read.read()).value); await read.cancel();
  const at = Date.now(); while ((await s.health()).pictures.drawn < 1) { if (Date.now() - at > 15_000) throw new Error("No picture was drawn ahead."); await Bun.sleep(200); }
}, 20_000);
test("the top level knows where to go first", async () => {
  const rev = (await view()).boards[0]!.rev; await a.call("edit", { board: `${D()}/main`, base: rev, edits: [{ el: "go", text: "A" }] }); await b.call("edit", { board: `${D()}/main`, base: rev, edits: [{ el: "go", text: "B" }] });
  const o = await fetch(`${s.at}/api/overview`).then(r => r.json()) as any, d = o[0].designs[0]; expect(d.waiting).toBe(1); expect(d.first).toBe("main"); expect(d.names[0].hash).toHaveLength(40);
});

/* ---- without a service ---- */
const named = (...names: string[]) => names.map((name, id) => ({ id, name, slug: `b${id}`, w: 1200, h: 800, look: null }) as unknown as Board);
test("boards are listed by the first words of their names, and a single one keeps its place", () => {
  const p = partsOf(named("First run · Hareg", "Invite people", "First run · Phone · dark", "Two done · Hareg"));
  expect(p.map(x => [x.name, x.boards.length, x.single])).toEqual([["First run", 2, false], ["Invite people", 1, true], ["Two done, Hareg", 1, true]]);
  expect(p[0]!.boards.map(b => shortName(b, p[0]))).toEqual(["Hareg", "Phone, dark"]); expect(shortName(p[2]!.boards[0]!, p[2])).toBe("Two done, Hareg");
});
test("every place has an address that leads back to it", () => {
  for (const r of [HOME, { ...HOME, find: true }, { ...HOME, archive: true }, { ...HOME, ref: "p/d" }, { ...HOME, ref: "p/d", board: "b" }, { ...HOME, ref: "p/d", part: "First run & more" }, { ...HOME, ref: "p/d", versions: true }, { ...HOME, ref: "p/d", board: "b", versions: true, version: 2 }]) { const u = new URL(urlOf(r), "http://x"); expect(readRoute(u)).toEqual(r); }
});
test("a board is shown whole, and a long page as wide as fits", () => {
  expect(scaleOf({ w: 1200, h: 800 }, 1136, 768)).toBeCloseTo(1136 / 1200); expect(scaleOf({ w: 390, h: 844 }, 1136, 768)).toBeCloseTo(768 / 844);
  expect(scaleOf({ w: 1440, h: 4200 }, 1136, 768)).toBeCloseTo(1136 / 1440); expect(scaleOf({ w: 200, h: 100 }, 1136, 768)).toBe(1.25);
});
test("boards side by side all fit on one screen", () => {
  for (const n of [1, 2, 3, 5, 9, 12]) { const bs = Array.from({ length: n }, (_, i) => (i % 3 === 2 ? { w: 390, h: 844 } : { w: 1440, h: 900 })), { scale, rows } = fitAll(bs, 1136, 768);
    expect(rows.flat()).toHaveLength(n); for (const r of rows) expect(r.reduce((a, i) => a + bs[i]!.w * scale, 24 * (r.length - 1))).toBeLessThanOrEqual(1136.5); expect(rows.reduce((a, r) => a + 26 + Math.max(...r.map(i => bs[i]!.h * scale)), 24 * (rows.length - 1))).toBeLessThanOrEqual(768.5); }
});
test("many boards fill a wide window, all on one screen, and a small one gets pictures to scroll through", () => {
  const D = { w: 1440, h: 900 }, P = { w: 390, h: 844 }, of = (...b: { w: number; h: number }[]) => [{ named: false, boards: b }], n = (k: number) => Array(k).fill(D);
  // Eleven boards on an ultra-wide screen: three rows that use the height, not one row of stamps.
  const wide = fillAll(of(...n(11)), 3120, 1330)!; expect(wide.rows[0]!.length).toBe(3); expect(wide.scale * D.w).toBeGreaterThan(600);
  for (const groups of [of(...n(11)), of(...n(6), P, P, P), [{ named: true, boards: [...n(3), P] }, { named: true, boards: n(9) }, { named: false, boards: [P, P] }]]) for (const [w, h] of [[3120, 1330], [2200, 1100], [1120, 820]] as const) {
    const all = fillAll(groups, w, h); if (!all) { expect(w).toBe(1120); continue; }
    expect(all.rows.map((r, i) => r.flat().length === groups[i]!.boards.length)).toEqual(groups.map(() => true)); let tall = -14;
    all.rows.forEach((rows, i) => { if (groups[i]!.named) tall += 24; for (const r of rows) { const bs = r.map(j => groups[i]!.boards[j]!); expect(bs.reduce((a, b) => a + Math.max(120, Math.floor(b.w * all.scale)), 24 * (bs.length - 1))).toBeLessThanOrEqual(w); tall += 26 + 14 + Math.max(...bs.map(b => b.h)) * all.scale; } }); expect(tall).toBeLessThanOrEqual(h);
  }
  expect(fillAll(of(...n(40)), 1120, 820)).toBeNull();
});
test("what you write never covers what it is about, while there is room anywhere else", () => {
  const room = { x: 4, y: 8, right: 1132, bottom: 776 }, size = { w: 324, h: 140 }, hits = (a: any, b: any) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  for (const at of [{ x: 960, y: 350, w: 80, h: 30 }, { x: 10, y: 10, w: 40, h: 20 }, { x: 1000, y: 720, w: 100, h: 40 }, { x: 0, y: 0, w: 260, h: 768 }, { x: 600, y: 0, w: 530, h: 768 }]) { const p = placeBeside(at, size, room); expect(hits({ ...p, ...size }, at)).toBe(false); expect(p.x).toBeGreaterThanOrEqual(4); expect(p.x + size.w).toBeLessThanOrEqual(1132); expect(p.y).toBeGreaterThanOrEqual(8); expect(p.y + size.h).toBeLessThanOrEqual(776); }
  const whole = placeBeside({ x: 0, y: 0, w: 1136, h: 768 }, size, room); expect(whole).toEqual({ x: 808, y: 636 });
});
/** A design for the first page: "Home" or "Home phone", the last one drawn last. */
const design = (id: number, at: number, names: string[], more: Partial<OneDesign> = {}): OneDesign => {
  const bs = names.map(n => ({ slug: n, name: n, hash: "h", ...(n.includes("phone") ? { w: 390, h: 844 } : { w: 1440, h: 900 }), news: null }));
  return { id, slug: `d${id}`, ref: `p/d${id}`, project: "P", name: `D${id}`, about: null, done: null, look: [], boards: bs.length, waiting: 0, unsent: 0, first: null, at, cover: bs[0]!, names: bs, todo: [], waits: [], unseen: 0, unopened: 0, latest: bs.map((b, i) => ({ slug: b.slug, at: at - (bs.length - 1 - i), by: "codex" })).reverse().slice(0, 8), ...more };
};
test("the first page has what needs you first, then what changed last, and nothing moves while agents draw", () => {
  const a = design(1, 100, ["one"]), b = design(2, 200, ["one", "two"]), h = hold([a, b], null); expect(h.order).toEqual([2, 1]); expect(h.shown.get(2)).toEqual(["one", "two"]); expect(hold([{ ...a, waiting: 1 }, b], null).order).toEqual([1, 2]); expect(hold([{ ...a, unsent: 1 }, b], null).order).toEqual([1, 2]);
  const later = design(1, 900, ["more", "one"]), again = hold([later, b], h); expect(again.order).toEqual([2, 1]); expect(again.shown.get(1)).toEqual(["one", "more"]);
  expect(hold([later, b, design(3, 950, ["x"])], again).order).toEqual([3, 2, 1]); expect(hold([design(1, 950, ["more"])], again).order).toEqual([1]); expect(hold([design(1, 950, ["more"])], again).shown.get(1)).toEqual(["more"]); expect(hold([later, b], null).order).toEqual([1, 2]);
  // What somebody picks is shown at once, as it was picked.
  expect(hold([design(1, 950, ["one", "more"], { look: ["more"] }), b], again).shown.get(1)).toEqual(["more"]);
});
test("coming back, the order is held from the first answer after that, not from what was known before", () => {
  const a = design(1, 100, ["one"]), b = design(2, 200, ["one"]), old = hold([a, b], null, false); expect(old.order).toEqual([2, 1]);
  const now = hold([design(1, 300, ["one"]), b], old, true); expect(now.order).toEqual([1, 2]); expect(hold([design(1, 300, ["one"]), design(2, 400, ["one"])], now, true).order).toEqual([1, 2]);
});
test("two projects with one name have a heading each", () => {
  const p = (slug: string, id: number) => ({ slug, name: "App", designs: [{ ...design(id, id, ["a"]), slug: `d${id}` }] }), all = [p("app", 1), p("app-2", 2)] as any;
  expect(byProject(findIn(all, "")).map(p => [p.slug, p.name, p.designs.map(d => d.ref)])).toEqual([["app", "App", ["app/d1"]], ["app-2", "App", ["app-2/d2"]]]);
});
test("a row shows what waits, then what was picked, or else what you haven't seen, and says what is left out", () => {
  const names = ["a", "b", "c", "d", "e"], d = design(1, 9, names), slugs = (x: OneDesign) => picks(x).map(b => b.slug), todo = [{ slug: "d", kind: "asked" as const, said: "?" }]; expect(slugs(d)).toEqual(names);
  expect(slugs({ ...d, todo })).toEqual(["d", "a", "b", "c", "e"]); expect(slugs({ ...d, names: d.names.map(b => (b.slug === "c" ? { ...b, news: "updated" as const } : b)) })).toEqual(["c", "a", "b", "d", "e"]);
  const two = { ...d, look: ["c", "a"] }; expect(slugs(two)).toEqual(["c", "a"]); expect(slugs({ ...two, todo })).toEqual(["d", "c", "a"]);
  expect([rest(d, names), rest(d, ["a", "b"]), rest(two, ["c", "a"]), rest(two, ["c"]), rest(two, ["c", "a", "b", "d"]), rest({ ...two, look: names }, ["a"])]).toEqual([null, "3 more boards", "3 more boards", "4 more boards", "1 more board", "4 more boards"]);
});
test("a feature that is done is out of the way, unless something in it waits for you", () => {
  const d = { done: 5, waiting: 0, unsent: 0 }; expect([isDone(d), isDone({ ...d, waiting: 1 }), isDone({ ...d, unsent: 1 }), isDone({ ...d, done: null })]).toEqual([true, false, false, false]);
  // One that nothing is drawn in yet has no row either.
  const o = { ...d, done: null, boards: 2 }; expect([isOpen(o), isOpen({ ...o, boards: 0 }), isOpen({ ...o, boards: 0, unsent: 1 }), isOpen({ ...o, done: 5 }), isOpen({ ...o, done: 5, waiting: 1 })]).toEqual([true, false, true, false, true]);
});
test("few features are shown large, many get a line each, and a very wide window has two beside each other", () => {
  expect(rowsOf([3], 1072, 782)).toEqual({ two: false, above: false, n: 2, lines: 4 }); expect(rowsOf([5, 3, 3, 8, 4], 1072, 782)).toEqual({ two: false, above: false, n: 3, lines: 1 });
  expect(rowsOf([5, 3, 3, 8, 4], 3008, 1228, 5)).toMatchObject({ two: true, above: true, n: 5, lines: 1 }); expect(rowsOf([5], 3008, 1228, 5).two).toBe(false);
  expect(rowsOf([5, 3, 4], 712, 830)).toMatchObject({ above: true, n: 3 }); expect(rowsOf([5, 3, 4], 354, 780).n).toBeLessThanOrEqual(2); expect(rowsOf([], 1072, 782).lines).toBeGreaterThan(0);
});
test("pictures are all one height, fill the row as far as the screen allows, and none is cut off at its end", () => {
  const desk = { w: 1440, h: 900 }, hand = { w: 390, h: 844 }, sets = [[desk, hand, desk, desk, hand], [hand, hand, hand], [desk, desk], [desk, desk, desk, desk, desk, desk, desk, desk, desk]];
  for (const [room, tall] of [[1072, 782], [3008, 1228], [712, 830], [354, 780], [860, 600]] as const) for (const some of [sets, sets.slice(0, 1), sets.slice(1, 3)]) {
    const rows = rowsOf(some.map(x => x.length), room, tall), high = highOf(some, rows, room, tall), wide = wideOf(rows, room); expect(high).toBeGreaterThan(60);
    for (const all of some) {
      const shown = flow(all, rows, room, high); expect(shown.length).toBeGreaterThan(0); expect(shown.length).toBeLessThanOrEqual(8); expect(shown).toEqual(all.slice(0, shown.length));
      let lines = 1, x = 0; for (const b of shown) { const w = acrossOf(b, high); if (x && x + w > wide) { lines++; x = 0; } x += w + 24; expect(x - 24).toBeLessThanOrEqual(wide); } expect(lines).toBeLessThanOrEqual(rows.lines);
    }
  }
  // A phone keeps its shape, and enough room for its name.
  expect(acrossOf(hand, 400)).toBe(185); expect(acrossOf(hand, 150)).toBe(112); expect(acrossOf(desk, 200)).toBe(320);
});
test("the screens to look at first are as large as leaves the others on the page too", () => {
  expect(groupOf(5, 7, 1072, 782)).toEqual({ large: 3, small: 6 }); expect(groupOf(5, 7, 3008, 1228)).toEqual({ large: 5, small: 7 }); expect(groupOf(1, 0, 1072, 782).large).toBe(1); expect(groupOf(5, 7, 354, 700)).toEqual({ large: 1, small: 2 });
});
test("the boards of a design are in two parts once somebody said which to look at first", () => {
  const board = (name: string, look: number | null = null) => ({ name, look }) as Board, plain = [board("Pay · Phone"), board("Pay · Dark"), board("Done")]; expect(partsOf(plain).map(p => [p.name, p.boards.length, p.kind])).toEqual([["Pay", 2, undefined], ["Done", 1, undefined]]);
  const [first, others, ...none] = partsOf([board("Pay · Phone"), board("Pay", 2), board("Pick", 1)]); expect(first!.boards.map(b => b.name)).toEqual(["Pick", "Pay"]); expect([first!.name, others!.name, none.length]).toEqual([FIRST, REST, 0]); expect(shortName(others!.boards[0]!, others)).toBe("Pay, Phone"); expect(partsOf([board("Pay", 1)])).toHaveLength(1);
  const u = { by: 1, seen: 0, rev: 2, rest: true }; expect([isUnseen(u), isUnseen({ ...u, seen: 1 }), isUnseen({ ...u, rest: false }), isUnseen({ ...u, seen: 2 })]).toEqual([false, true, true, false]);
});
test("a project has an address of its own, whatever its name is", () => {
  const read = (s: string) => readRoute(new URL(s, "http://x") as any).project; for (const p of ["loaf", "api", "mcp", "health", "events", "hooks"]) expect(read(projectAt(p))).toBe(p); expect([read("/"), read("/loaf/pay")]).toEqual([null, null]); expect(projectAt("loaf")).toBe("/loaf"); expect(projectAt("api")).toBe("/?project=api");
});
test("the first page says who is drawing and what you haven't seen", () => {
  const now = Date.now(), d = design(1, now, ["a", "b"]); expect(drawing(d, now)).toBe("Codex is drawing"); expect(drawing(d, now + 20_000)).toBeNull();
  expect(drawing({ ...d, latest: [{ slug: "a", at: now, by: "codex" }, { slug: "b", at: now, by: "claude" }] }, now)).toBe("Codex and Claude Code are drawing"); expect(drawing({ ...d, latest: [{ slug: "a", at: now, by: null }] }, now)).toBeNull();
  const seen = (...n: ("new" | "updated" | null)[]) => news({ ...d, unseen: n.filter(x => x).length, unopened: n.filter(x => x === "new").length, latest: n.map((x, i) => ({ slug: `${i}`, at: 1, by: "codex" })) })?.text; expect([seen(null, null), seen("new", "new"), seen("updated", null), seen("new", "updated")]).toEqual([undefined, "New", "1 updated", "1 new"]);
  const many = design(1, now, Array.from({ length: 20 }, (_, i) => `b${i}`), { todo: [{ slug: "b0", kind: "asked", said: "?" }] }); expect(picks(many)).toHaveLength(20); expect(designsOf([{ slug: "p", name: "P", designs: [many] }])[0]!.ref).toBe("p/d1");
});
test("what you haven't seen of several boards is one mark, and new ones come first", () => {
  expect([newsOf(3, 0, 3)?.text, newsOf(2, 1, 5)?.text, newsOf(0, 2, 5)?.text, newsOf(0, 0, 5)]).toEqual(["New", "2 new", "2 updated", null]); expect(newsOf(2, 1, 5)).toMatchObject({ is: "new", all: "2 new, 1 updated" }); expect(newsOf(1, 0, 1)?.is).toBe("new"); expect(newsOf(0, 1, 1)?.is).toBe("updated");
});
test("new boards and updated ones have the same words everywhere", () => {
  expect([toSee(1, 0), toSee(26, 0), toSee(2, 2), toSee(5, 1), toSee(5, 0, true)]).toEqual(["1 new board", "26 new boards", "2 updated boards", "5 new or updated", "5 to look at"]);
});
test("words for counts", () => { expect([count(1, "board"), count(3, "board")]).toEqual(["1 board", "3 boards"]); });
