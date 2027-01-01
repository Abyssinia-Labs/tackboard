/** What a phone writes while its Mac is away. */
import { expect, test } from "bun:test";
import type { Overview, View } from "../src/ui/lib";
import { MOST_BOARDS } from "../src/phones/list";
import { Outbox, fits } from "../src/ui/outbox";

const REF = "loaf/order-page", board = (id: number, slug: string) => ({ id, slug, name: slug, rev: 2, hash: `h${id}` });
const view = (o = {}) => ({ design: { id: 7 }, version: 1, open: 1, boards: [board(1, "phone"), board(2, "desktop")], comments: [{ id: 5, n: 1, state: "waiting", to_session: null, edits: 0, msgs: [{ who: "you", text: "Bigger" }] }], ...o }) as unknown as View;
const box = (had: string | null = null) => { let n = 0; const o = { kept: had, box: null as unknown as Outbox }; o.box = new Outbox(() => `id${++n}`, s => { o.kept = s; }, had); return o; };

test("a comment shows on its board at once, after the ones that are there, and can be changed or taken back", () => {
  const { box: b } = box(), s = b.add({ board: `${REF}/phone`, el: "e3", rect: { x: 1, y: 2, w: 3, h: 4 }, text: "Rye first" }), c = () => b.on(view(), REF).comments;
  expect(c().map(c => [c.id, c.n, c.board_id, c.el, c.state, c.msgs[0]!.text])).toEqual([[5, 1, undefined, undefined, "waiting", "Bigger"], [-1, 2, 1, "e3", "waiting", "Rye first"]] as never);
  expect(b.change({ id: s.id, text: "Rye last", note: true })).toBe(true); expect(c()[1]).toMatchObject({ state: "note", msgs: [{ text: "Rye last" }] });
  expect(b.on(view(), "loaf/basket").comments).toHaveLength(1); expect(b.on(view({ version: 1, open: 2 }), REF).comments).toHaveLength(1);
  expect(b.change({ id: s.id, delete: true })).toBe(true); expect(c()).toHaveLength(1); expect(b.empty).toBe(true); expect(b.change({ id: s.id, text: "x" })).toBe(false);
});
test("a comment on several boards, or on all of them, says so", () => {
  const { box: b } = box(); b.add({ design: REF, boards: ["phone", "desktop"], text: "Warmer" }); b.add({ design: REF, boards: ["desktop"], text: "Wider" });
  expect(b.on(view(), REF).comments.slice(1).map(c => [c.board_id, c.label, c.boards?.map(b => b.id)])).toEqual([[0, "All boards", [1, 2]], [0, "1 boards", [2]]] as never);
});
test("sent, it stays the same parcel until it is taken, and shows as sent", () => {
  const { box: b } = box(), s = b.add({ board: `${REF}/phone`, text: "Rye first" }), to: [number, number][] = [[5, 9], [s.id, 9]], p = b.parcel(REF, to);
  expect(p.b).toMatchObject({ ref: REF, send: [[5, 9]], say: [{ board: `${REF}/phone`, text: "Rye first", once: s.once, to: 9 }] }); expect(b.parcel(REF, to).id).toBe(p.id);
  b.sent(to); expect(b.on(view(), REF).comments.map(c => [c.state, c.to_session])).toEqual([["sent", 9], ["sent", 9]]); expect(b.left().size).toBe(0); expect(b.change({ id: s.id, text: "x" })).toBe(false);
  b.over(); expect(b.on(view(), REF).comments).toHaveLength(1);
});
test("loading the page again keeps it, and what is over is forgotten", () => {
  const a = box(); a.box.add({ board: `${REF}/phone`, text: "Rye first" }); const again = box(a.kept); expect(again.box.on(view(), REF).comments[1]!.msgs[0]!.text).toBe("Rye first");
  expect(again.box.add({ board: `${REF}/phone`, text: "And buns" }).id).toBe(-2); again.box.over(s => s.id === -1); expect(again.box.on(view(), REF).comments).toHaveLength(2); again.box.over(); expect(again.kept).toBeNull(); expect(() => box("{")).not.toThrow();
});
test("what was never sent goes as it is, and the list counts it", () => {
  const { box: b } = box(); b.add({ board: `${REF}/phone`, text: "Rye first" }); b.add({ board: `${REF}/phone`, text: "For me", note: true }); const p = b.unsent(b.left().get(REF)!);
  expect(p.b.say.map(s => [s.text, s.note, s.to])).toEqual([["Rye first", undefined, null], ["For me", true, null]]); expect(p.b.send).toEqual([]);
  const all = [{ slug: "loaf", designs: [{ slug: "order-page", unsent: 1 }, { slug: "basket", unsent: 0 }] }] as unknown as Overview; expect(b.onAll(all)[0]!.designs.map(d => d.unsent)).toEqual([2, 0]);
});
test("one the Mac was asked to take shows as on its way, isn't sent twice, and can't be changed meanwhile", () => {
  const { box: b } = box(), s = b.add({ board: `${REF}/phone`, text: " Rye first " }, "a", { going: "asked", had: [] }), c = (v = view()) => b.on(v, REF).comments.slice(1) as { id: number; going?: boolean }[];
  expect(c()).toMatchObject([{ id: -1, going: true }]); expect(b.left().size).toBe(0); expect(b.change({ id: s.id, text: "x" })).toBe(false); b.went(s, false); expect(c()).toMatchObject([{ id: -1, going: false }]); expect(b.left().get(REF)).toHaveLength(1); b.went(s, true); expect(b.taken(REF)).toEqual([s]); expect(b.left().size).toBe(0); b.drop(b.taken(REF)); expect(b.empty).toBe(true);
});
test("once the Mac shows it, it is there once, whether its answer came or not", () => {
  const mac = (...more: object[]) => view({ comments: [...view().comments, ...more] }), real = (id: number, text: string, board_id = 1) => ({ id, n: id, board_id, state: "waiting", to_session: null, msgs: [{ who: "you", text }] }), { box: b } = box(), ids = (v: View) => b.on(v, REF).comments.map(c => c.id);
  const s = b.add({ board: `${REF}/phone`, text: "Rye first" }, "a", { going: "asked", had: [6] }); expect(ids(mac(real(6, "Rye first")))).toEqual([5, 6, -1]); expect(ids(mac(real(6, "Rye first"), real(7, "Rye first")))).toEqual([5, 6, 7]); expect(ids(mac(real(7, "Rye first", 2)))).toEqual([5, 7, -1]);
  b.add({ board: `${REF}/phone`, text: "Rye first" }, "b", { going: "asked", had: [6] }); expect(ids(mac(real(7, "Rye first")))).toEqual([5, 7, -2]); expect(ids(mac(real(7, "Rye first"), real(8, "Rye first")))).toEqual([5, 7, 8]);
  b.went(s, false); b.sent([[s.id, 9]]); expect(b.on(mac(real(7, "Rye first")), REF).comments[1]).toMatchObject({ id: 7, state: "sent", to_session: 9 });
});
test("after loading the page again nobody waits for that answer, so it goes with the rest", () => { const a = box(); a.box.add({ board: `${REF}/phone`, text: "Rye first" }, "a", { going: "asked", had: [] }); expect(box(a.kept).box.left().get(REF)).toHaveLength(1); });

test("a comment about more boards than a Mac takes is refused before it goes", () => { const of = (n: number) => ({ design: "a/b", boards: Array.from({ length: n }, (_, i) => `b${i}`), on: Array.from({ length: n }, (_, i) => i), text: "Red" }); expect(fits(of(MOST_BOARDS))).toBe(true); expect(fits(of(MOST_BOARDS + 1))).toBe(false); });
