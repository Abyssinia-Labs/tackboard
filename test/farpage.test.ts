/** What the page on a phone does with words that are on their way, without a browser: the Mac is a line that answers when it is told to. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { NoAnswer } from "../src/wire/guest";

let Far: typeof import("../src/ui/far").Far; const had = new Map<string, unknown>(), g = globalThis as any;
beforeAll(async () => { for (const k of ["window", "sessionStorage", "location", "dispatchEvent"]) had.set(k, g[k]); const kept = new Map<string, string>(); g.sessionStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) }; g.window = { setTimeout }; g.location = { hash: "" }; g.dispatchEvent = () => true; ({ Far } = await import("../src/ui/far")); });
afterAll(() => { for (const [k, v] of had) if (v === undefined) delete g[k]; else g[k] = v; });
type Left = { id: string; b: any }; const REF = "loaf/order-page";
/** A phone whose Mac is away. `hold`: what is left at the relay isn't said to be there until `go`. */
const phone = () => { sessionStorage.removeItem("outbox"); const left: Left[] = [], o = { hold: false, broken: false, go: () => {} }, guest = { line: "asleep", leave: async (b: object, id: string) => { if (o.broken) throw new Error("No relay"); left.push({ id, b: JSON.parse(JSON.stringify(b)) }); if (o.hold) await new Promise<void>(ok => { o.go = ok; }); }, ask: async () => { throw new NoAnswer("Nobody"); } }, far = new Far(guest as any, "Studio"); far.turned("asleep" as any); far.gone = true; return { far, left, o, kept: () => sessionStorage.getItem("outbox"), open: () => far.turned("open") }; };
const add = async (p: ReturnType<typeof phone>, text: string) => { await p.far.api("comment", { board: `${REF}/basket`, text }); return (JSON.parse(p.kept()!).said as { id: number }[]).at(-1)!.id; };

test("once it may be on the Mac, a comment can't be changed or thrown away here, and can be sent", async () => {
  const p = phone(), id = await add(p, "Red"); await p.far.api("draft", { id, text: "Redder" }); p.o.hold = true; p.open(); await Bun.sleep(20); for (const o of [{ text: "Blue" }, { note: true }, { delete: true }]) await expect(p.far.api("draft", { id, ...o })).rejects.toThrow("Studio may have this already"); p.o.hold = false; p.o.go(); await Bun.sleep(900); expect(p.left.map(l => l.b.say[0].text)).toEqual(["Redder"]); expect(p.kept()).toBeNull();
  // While it is sent, nothing is accepted that wouldn't go along.
  const q = phone(), two = await add(q, "Red"); q.o.hold = true; const sent = q.far.api("send", { design: REF, to: [[two, 9]] }); await Bun.sleep(5); await expect(q.far.api("draft", { id: two, text: "Blue" })).rejects.toThrow("may have this already"); q.o.go(); await sent; expect(q.left.map(l => l.b.say[0].text)).toEqual(["Red"]);
}, 10_000);
test("when nobody knows whether it was sent, it is the same the next time", async () => {
  const p = phone(), id = await add(p, "Red"), { leave } = (p.far as any).guest; (p.far as any).guest.leave = async (b: object, no: string) => { await leave(b, no); throw new NoAnswer("Nobody"); }; await expect(p.far.api("send", { design: REF, to: [[id, 9]] })).rejects.toThrow("Nobody"); await expect(p.far.api("draft", { id, text: "Blue" })).rejects.toThrow("may have this already");
  (p.far as any).guest.leave = leave; await p.far.api("send", { design: REF, to: [[id, 9]] }); expect(p.left).toHaveLength(2); expect(p.left[1]!.id).toBe(p.left[0]!.id); expect(p.left[1]!.b.say).toEqual(p.left[0]!.b.say);
  // The same after the page was loaded again while the Mac was asked.
  const q = phone(); q.far.gone = false; (q.far as any).guest.ask = () => new Promise(() => {}); void q.far.api("comment", { board: `${REF}/basket`, text: "Red" }); await Bun.sleep(20); const far = new Far({ line: "asleep" } as any, "Studio"); expect(JSON.parse(q.kept()!).said).toHaveLength(1); await expect(far.api("draft", { id: -1, text: "Blue" })).rejects.toThrow("may have this already");
}, 10_000);
test("words that couldn't be left stay on the phone, also when others go", async () => {
  const p = phone(); await add(p, "Red"); p.o.broken = true; p.open(); await Bun.sleep(20); const two = await add(p, "Green"); await expect(p.far.api("send", { design: REF, to: [[two, 9]] })).rejects.toThrow("No relay"); p.o.broken = false; await p.far.api("send", { design: REF, to: [[two, 9]] }); await Bun.sleep(1700);
  const still = p.kept() ? JSON.parse(p.kept()!).said.map((s: any) => s.body.text) : [], went = p.left.flatMap(l => l.b.say.map((s: any) => s.text)); expect(went).toContain("Green"); expect([...still, ...went]).toContain("Red");
}, 10_000);
test("which boards a comment is about can't be changed on a phone, whether the Mac has it or not, and nothing is asked of the Mac", async () => {
  const p = phone(), asked: any[] = []; (p.far as any).guest.ask = async (what: string, b: object) => { asked.push([what, b]); return { ok: 200, body: new TextEncoder().encode("{}") }; }; (p.far as any).views.set(`${REF} `, { boards: [{ id: 71, slug: "basket" }, { id: 72, slug: "map" }], comments: [{ id: 5, msgs: [] }] });
  await p.far.api("comment", { design: REF, boards: ["basket"], text: "Red" }); const id = JSON.parse(p.kept()!).said[0].id; for (const x of [5, id]) await expect(p.far.api("draft", { id: x, text: "Blue", boards: ["map"] })).rejects.toThrow("delete it and write it again"); expect(asked).toEqual([]); expect(JSON.parse(p.kept()!).said[0]).toMatchObject({ body: { text: "Red", boards: ["basket"] } });
  await p.far.api("draft", { id, text: "Blue" }); expect(JSON.parse(p.kept()!).said[0]).toMatchObject({ body: { text: "Blue", boards: ["basket"], on: [71] } });
});
test("what nobody knows to have arrived stays on the phone, also when the page is closed or others arrive", async () => {
  const p = phone(); await add(p, "Red"); p.o.hold = true; p.open(); await Bun.sleep(20); const kept = p.kept()!; expect(JSON.parse(kept).said).toHaveLength(1);
  // The page is loaded again before that is known.
  sessionStorage.setItem("outbox", kept); const left: any[] = [], far = new Far({ line: "asleep", leave: async (b: any, id: string) => { left.push({ id, b }); }, ask: async () => { throw new NoAnswer("Nobody"); } } as any, "Studio"); far.turned("asleep" as any); far.gone = true; far.turned("open"); await Bun.sleep(900); expect(left.map(l => l.b.say[0].text)).toEqual(["Red"]); expect(left[0].id).toBe(p.left[0]!.id); expect(p.kept()).toBeNull(); p.o.go();
  // Another one goes meanwhile, and then the first turns out not to have arrived.
  const q = phone(); await add(q, "Red"); let no = (_: Error) => {}; const leave = (q.far as any).guest.leave; (q.far as any).guest.leave = () => new Promise<void>((_, n) => { no = n; }); q.open(); await Bun.sleep(20); (q.far as any).guest.leave = leave; const two = await add(q, "Green"); await q.far.api("send", { design: REF, to: [[two, 9]] }); await Bun.sleep(900); no(new Error("No relay")); await Bun.sleep(20); expect(JSON.parse(q.kept()!).said.map((s: any) => s.body.text)).toEqual(["Red"]);
}, 10_000);
test("long comments go in as many pieces as the relay takes, and one that never fits is said at once", async () => {
  const long = (c: string) => c.repeat(18_000), all = ["a", "b", "c", "d"].map(long), p = phone(), size = (l: Left) => Buffer.byteLength(JSON.stringify(l.b)); for (const t of all) await add(p, t); p.open(); await Bun.sleep(900); expect(p.left.flatMap(l => l.b.say.map((s: any) => s.text))).toEqual(all); for (const l of p.left) expect(size(l)).toBeLessThan(62 * 1024); expect(p.left.length).toBeGreaterThan(1); expect(p.kept()).toBeNull();
  const q = phone(), ids: number[] = []; for (const t of all) ids.push(await add(q, t)); await q.far.api("send", { design: REF, to: ids.map(id => [id, 9]) }); expect(q.left.flatMap(l => l.b.say.map((s: any) => s.text))).toEqual(all); for (const l of q.left) expect(size(l)).toBeLessThan(62 * 1024);
  const r = phone(); await add(r, "\u5b57".repeat(19_000)); await expect(r.far.api("comment", { board: `${REF}/basket`, text: "\u{1f600}".repeat(20_000) })).rejects.toThrow("too long"); expect(JSON.parse(r.kept()!).said).toHaveLength(1);
}, 10_000);
test("a comment that the Mac wouldn't take is refused here, also when a draft grows to that", async () => {
  const p = phone(), most = "a".repeat(20_000); await add(p, most); await expect(p.far.api("comment", { board: `${REF}/basket`, text: `${most}b` })).rejects.toThrow("too long"); const id = await add(p, "Red"); await expect(p.far.api("draft", { id, text: `${most}b` })).rejects.toThrow("too long"); await p.far.api("draft", { id, text: "Blue" }); p.open(); await Bun.sleep(900); expect(p.left.flatMap(l => l.b.say.map((s: any) => s.text))).toEqual([most, "Blue"]);
}, 10_000);
test("while one piece is being left, what is in the next can still be thrown away, and isn't left then", async () => {
  const p = phone(), ids: number[] = []; for (const c of "abcd") ids.push(await add(p, c.repeat(18_000))); p.o.hold = true; p.open(); await Bun.sleep(20); expect(p.left).toHaveLength(1); await p.far.api("draft", { id: ids[3], delete: true }); p.o.hold = false; p.o.go(); await Bun.sleep(900); expect(p.left.flatMap(l => l.b.say.map((s: any) => s.text[0]))).toEqual(["a", "b", "c"]); expect(p.kept()).toBeNull();
}, 10_000);
test("what is sent while it is being left anyway goes to its agent, all of it", async () => {
  const p = phone(), ids: number[] = []; for (const c of "abcd") ids.push(await add(p, c.repeat(18_000))); const { leave } = (p.far as any).guest, go: { sent: boolean; ok: () => void }[] = []; (p.far as any).guest.leave = async (b: any, no: string) => { await leave(b, no); await new Promise<void>(ok => go.push({ sent: b.say[0]?.to === 9, ok })); };
  // All that goes along by itself has arrived, and is cleared away here, before the first of what is sent has.
  p.open(); await Bun.sleep(20); const sent = p.far.api("send", { design: REF, to: ids.map(id => [id, 9]) }); for (let i = 0; i < 10; i++) { await Bun.sleep(10); for (const g of go.splice(0)) g.sent ? go.push(g) : g.ok(); } await Bun.sleep(900); for (let i = 0; i < 10; i++) { await Bun.sleep(10); for (const g of go.splice(0)) g.ok(); } await sent; for (const c of "abcd") expect(p.left.flatMap(l => l.b.say).some((s: any) => s.text[0] === c && s.to === 9), c).toBe(true);
}, 10_000);
test("a comment about more boards than the relay takes in one piece is refused, and what was written before still goes", async () => {
  const p = phone(), slug = (i: number) => `a-board-with-quite-a-long-name-that-goes-on-for-a-while-${i}`.padEnd(90, "x"); (p.far as any).views.set(`${REF} `, { boards: Array.from({ length: 100 }, (_, i) => ({ id: i, slug: slug(i) })), comments: [] });
  await p.far.api("comment", { design: REF, boards: [slug(0)], text: "字".repeat(19_000) }); await expect(p.far.api("comment", { design: REF, boards: Array.from({ length: 100 }, (_, i) => slug(i)), text: "字".repeat(19_000) })).rejects.toThrow("too long"); await p.far.api("comment", { design: REF, boards: [slug(0)], text: "Short" });
  p.open(); await Bun.sleep(900); expect(p.left.flatMap(l => l.b.say.map((s: any) => [s.text.length, s.boards]))).toEqual([[19_000, [slug(0)]], [5, [slug(0)]]]);
}, 10_000);
test("what was never offered to a Mac can be changed again when the sending broke off before it", async () => {
  const p = phone(), ids: number[] = []; for (const c of "abcd") ids.push(await add(p, c.repeat(18_000))); p.o.broken = true; await expect(p.far.api("send", { design: REF, to: ids.map(id => [id, 9]) })).rejects.toThrow("No relay"); await expect(p.far.api("draft", { id: ids[0], text: "Other" })).rejects.toThrow("may have this"); await p.far.api("draft", { id: ids[3], text: "Other" }); expect(JSON.parse(p.kept()!).said.map((s: any) => s.body.text.slice(0, 5))).toEqual(["aaaaa", "bbbbb", "ccccc", "Other"]);
}, 10_000);
