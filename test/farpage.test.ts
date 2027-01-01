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

test("what is changed while the words before it are on their way goes after them", async () => {
  for (const when of ["before the relay has it", "before the Mac shows it"]) { const p = phone(), id = await add(p, "Red"); p.o.hold = when.startsWith("before the relay"); p.open(); await Bun.sleep(20); await p.far.api("draft", { id, text: "Blue" }); p.o.hold = false; p.o.go(); await Bun.sleep(1700);
    expect(p.left.map(l => l.b.say[0].text), when).toEqual(["Red", "Blue"]); expect(new Set(p.left.map(l => l.b.say[0].once)).size).toBe(1); expect(p.left[0]!.id).not.toBe(p.left[1]!.id); expect(p.kept()).toBeNull(); }
}, 10_000);
test("what is on its way can't be thrown away or changed as if nobody had it", async () => {
  const p = phone(), id = await add(p, "Red"); p.o.hold = true; p.open(); await Bun.sleep(20); await expect(p.far.api("draft", { id, delete: true })).rejects.toThrow("on its way"); p.o.go(); await Bun.sleep(900); expect(p.kept()).toBeNull();
  // While it is sent, nothing is accepted that wouldn't go along.
  const q = phone(), two = await add(q, "Red"); q.o.hold = true; const sent = q.far.api("send", { design: REF, to: [[two, 9]] }); await Bun.sleep(5); await expect(q.far.api("draft", { id: two, text: "Blue" })).rejects.toThrow("on its way"); q.o.go(); await sent; expect(q.left.map(l => l.b.say[0].text)).toEqual(["Red"]);
}, 10_000);
test("words that couldn't be left stay on the phone, also when others go", async () => {
  const p = phone(), id = await add(p, "Red"); p.o.broken = true; p.open(); await Bun.sleep(20); await p.far.api("draft", { id, text: "Blue" }); const two = await add(p, "Green"); await expect(p.far.api("send", { design: REF, to: [[two, 9]] })).rejects.toThrow("No relay"); await p.far.api("draft", { id: two, text: "Grey" }); p.o.broken = false; await p.far.api("send", { design: REF, to: [[two, 9]] }); await Bun.sleep(1700);
  expect(p.left.flatMap(l => l.b.say.map((s: any) => s.text))).toContain("Grey"); const still = p.kept() ? JSON.parse(p.kept()!).said.map((s: any) => s.body.text) : [], went = p.left.flatMap(l => l.b.say.map((s: any) => s.text)); expect([...still, ...went]).toContain("Blue");
}, 10_000);
test("a draft that the Mac has is changed by what its boards are, not only by their addresses", async () => {
  const p = phone(), asked: any[] = []; (p.far as any).guest.ask = async (what: string, b: object) => { asked.push([what, b]); return { ok: 200, body: new TextEncoder().encode("{}") }; }; (p.far as any).views.set(`${REF} `, { boards: [{ id: 71, slug: "basket" }, { id: 72, slug: "map" }], comments: [{ id: 5, msgs: [] }] }); await p.far.api("draft", { id: 5, boards: ["map"] }); expect(asked).toEqual([["draft", { id: 5, boards: ["map"], on: [72] }]]);
});
test("what nobody knows to have arrived stays on the phone, also when the page is closed or others arrive", async () => {
  const p = phone(); await add(p, "Red"); p.o.hold = true; p.open(); await Bun.sleep(20); const kept = p.kept()!; expect(JSON.parse(kept).said).toHaveLength(1);
  // The page is loaded again before that is known.
  sessionStorage.setItem("outbox", kept); const left: any[] = [], far = new Far({ line: "asleep", leave: async (b: any, id: string) => { left.push({ id, b }); }, ask: async () => { throw new NoAnswer("Nobody"); } } as any, "Studio"); far.turned("asleep" as any); far.gone = true; far.turned("open"); await Bun.sleep(900); expect(left.map(l => l.b.say[0].text)).toEqual(["Red"]); expect(left[0].id).toBe(p.left[0]!.id); expect(p.kept()).toBeNull(); p.o.go();
  // Another one goes meanwhile, and then the first turns out not to have arrived.
  const q = phone(); await add(q, "Red"); let no = (_: Error) => {}; const leave = (q.far as any).guest.leave; (q.far as any).guest.leave = () => new Promise<void>((_, n) => { no = n; }); q.open(); await Bun.sleep(20); (q.far as any).guest.leave = leave; const two = await add(q, "Green"); await q.far.api("send", { design: REF, to: [[two, 9]] }); await Bun.sleep(900); no(new Error("No relay")); await Bun.sleep(20); expect(JSON.parse(q.kept()!).said.map((s: any) => s.body.text)).toEqual(["Red"]);
}, 10_000);
