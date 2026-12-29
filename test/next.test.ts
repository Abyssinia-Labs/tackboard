/** Where Space goes. */
import { expect, test } from "bun:test";
import { type Far, type Passed, type Stop, step } from "../src/ui/next";

type Design = { order: string[]; needing: Stop[]; fresh: Stop[] };
/** Presses Space again and again without deciding anything, in a small world of designs. Looking at a new board makes it seen. */
function walk(world: Record<string, Design>, ref: string, at: string | null, presses: number, passed: Passed = new Map(), each?: (n: number) => void) {
  const went: string[] = [];
  for (let n = 0; n < presses; n++) {
    each?.(n); const d = world[ref]!, far: Far[] = Object.entries(world).filter(([r, x]) => r !== ref && x.needing.length).map(([r, x]) => ({ ref: r, design: r, needing: x.needing }));
    const s = step({ ref, at, order: d.order, needing: d.needing, fresh: d.fresh, far, passed }); if (!("to" in s)) { went.push(s.kind); break; }
    ref = s.to.ref; at = s.to.board; passed = s.passed; went.push(`${s.kind} ${s.n} ${ref}/${at}`); const o = world[ref]!; o.fresh = o.fresh.filter(f => f.slug !== at);
  }
  return went;
}
const stops = (...slugs: string[]) => slugs.map(slug => ({ slug, sign: "1" })), order = ["a", "b", "c", "d", "e"];
test("Space goes through all that needs you once, in the list's order, then new boards, then what you skipped", () => {
  expect(walk({ p: { order, needing: stops("b", "d"), fresh: stops("a", "e") } }, "p", null, 7)).toEqual(["need 2 p/b", "need 1 p/d", "new 2 p/e", "new 1 p/a", "again 2 p/b", "again 1 p/d", "again 1 p/b"]);
});
test("from the middle of the list Space goes on from there, and round", () => {
  expect(walk({ p: { order, needing: stops("a", "c", "e"), fresh: [] } }, "p", "c", 3)).toEqual(["need 2 p/e", "need 1 p/a", "again 2 p/c"]);
});
test("this design is finished first, its new boards too, and the design you left doesn't come straight back", () => {
  const world = { p: { order, needing: stops("a", "b"), fresh: stops("c") }, q: { order, needing: stops("d"), fresh: stops("e") }, r: { order, needing: stops("b"), fresh: [] } };
  expect(walk(world, "p", null, 10)).toEqual(["need 2 p/a", "need 1 p/b", "new 1 p/c", "far 1 q/d", "new 1 q/e", "far 1 r/b", "again 3 p/a", "again 3 p/b", "again 3 q/d", "again 3 r/b"]);
});
test("what an agent changed after you skipped it needs you again right away", () => {
  const w = { p: { order, needing: stops("a", "b", "c"), fresh: [] as Stop[] } };
  expect(walk(w, "p", "a", 3, new Map(), n => { if (n === 2) w.p.needing = [{ slug: "a", sign: "2" }, ...stops("b", "c")]; })).toEqual(["need 2 p/b", "need 1 p/c", "need 1 p/a"]);
});
test("with nowhere to go, Space says whether the open board still needs you", () => {
  expect(walk({ p: { order, needing: stops("a"), fresh: [] } }, "p", "a", 1)).toEqual(["here"]); expect(walk({ p: { order, needing: [], fresh: [] } }, "p", "a", 1)).toEqual(["none"]);
  expect(step({ ref: "p", at: "a", order, needing: stops("a", "b"), fresh: [], far: [], passed: new Map() })).toMatchObject({ kind: "need", n: 1, mine: true });
});
test("what changed in a design you left behind needs you again too, on the board where it changed", () => {
  const w = { p: { order, needing: stops("a", "b"), fresh: [] as Stop[] }, q: { order, needing: stops("d", "e"), fresh: [] } };
  expect(walk(w, "p", "a", 4, new Map(), n => { if (n === 3) w.p.needing = [...stops("a"), { slug: "b", sign: "2" }]; })).toEqual(["need 1 p/b", "far 2 q/d", "need 1 q/e", "far 1 p/b"]);
});
test("two designs with something you skipped don't keep Space from the new boards", () => {
  expect(walk({ q: { order, needing: stops("d"), fresh: stops("e") }, p: { order, needing: stops("a"), fresh: [] } }, "q", "d", 3)).toEqual(["new 1 q/e", "far 1 p/a", "again 1 q/d"]);
});
test("nor does a board that the service lists and the page doesn't show", () => {
  const q = { order, needing: stops("d"), fresh: stops("e") }, went: string[] = []; let ref = "q", at: string | null = "d", passed: Passed = new Map();
  for (let n = 0; n < 3; n++) {
    const s = step(ref === "q" ? { ref, at, ...q, far: [{ ref: "p", design: "P", needing: stops("gone") }], passed } : { ref, at: null, order, needing: [], fresh: [], far: [{ ref: "q", design: "Q", needing: q.needing }], passed });
    if (!("to" in s)) break; ref = s.to.ref; at = s.to.board; passed = s.passed; went.push(`${s.kind} ${ref}/${at}`);
  }
  expect(went).toEqual(["new q/e", "far p/gone", "again q/d"]);
});
test("a question in another design waits until 26 new boards here are behind you, and says so meanwhile", () => {
  const many = Array.from({ length: 26 }, (_, i) => `n${i}`), went = walk({ p: { order: many, needing: [], fresh: stops(...many) }, q: { order, needing: stops("a"), fresh: [] } }, "p", null, 27);
  expect(went.slice(0, 2)).toEqual(["new 26 p/n0", "new 25 p/n1"]); expect(went.slice(-2)).toEqual(["new 1 p/n25", "far 1 q/a"]);
});
test("what needs you elsewhere is counted while there is something here, without what you skipped, and leads there", () => {
  const far: Far[] = [{ ref: "q", design: "Q", needing: stops("a", "b") }, { ref: "r", design: "R", needing: stops("c") }], at = { ref: "p", at: "a", order, needing: stops("a"), fresh: [{ slug: "b", sign: "1", updated: true }, ...stops("c")] };
  const s = step({ ...at, far, passed: new Map() }); expect(s).toMatchObject({ kind: "new", n: 2, updated: 1, mine: true, beyond: { n: 3, designs: 2, design: "Q", to: { ref: "q", board: "a" } } });
  const beyond = "to" in s ? s.beyond! : null!; expect([...beyond.passed.keys()]).toEqual(["p/a", "q/a"]); expect(step({ ...at, far, passed: beyond.passed })).toMatchObject({ beyond: { n: 2, to: { ref: "q", board: "b" } } });
  expect(step({ ...at, far: [], passed: new Map() })).toMatchObject({ beyond: null });
  // Once Space leads there itself, it isn't said twice.
  expect(step({ ...at, fresh: [], far, passed: new Map() })).toMatchObject({ kind: "far", design: "Q", beyond: null });
});
