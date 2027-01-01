/**
 * Moving a board to another design, or back, is nothing a person says about a comment. So the same order of events is played twice, once
 * with boards that move and once without, and everything else has to be the same after every step: what the comment says and is
 * about, who has it and how far they are, what each agent was told, and whether its answer was taken.
 *
 * MOVES=<first>-<last> tries other orders. A failure names its order.
 */
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { UserError } from "../src/config";
import type { Comment, Design, Saying, Told } from "../src/store";
import { Mac, carry, looks, loose, meet, uses } from "./macs";

setDefaultTimeout(process.env.MOVES ? 900_000 : 120_000);
let macs: Mac[] = []; afterEach(() => { for (const m of macs) m.end(); macs = []; });
const dice = (seed: number) => { let s = seed * 2654435761 >>> 0; return (n: number) => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; }; };
const BOARDS = ["basket", "map", "pay"], some = (roll: (n: number) => number) => { const x = BOARDS.filter(() => roll(2)); return x.length ? x : [BOARDS[roll(3)]!]; };
type Step = { on: 0 | 1; does: string; text?: string; boards?: string[]; to?: 0 | 1; size?: number };
const MANY: [does: string, times: number][] = [["move", 7], ["tell", 5], ["meet", 2], ["hear", 4], ["take", 3], ["done", 2], ["ask", 1], ["work", 1], ["give", 2], ["send", 3], ["reply", 2], ["hold", 1], ["back", 1], ["undo", 2], ["words", 2], ["boards", 4], ["note", 1], ["delete", 1]], DOES = MANY.flatMap(([d, n]) => Array<string>(n).fill(d));

/** What happened after each step, without where the boards are. With moves, `plan` is also cut to what can be done without them. */
async function play(first: string[], plan: Step[], moves: boolean): Promise<{ trace: string[]; plan: Step[] }> {
  const a = new Mac("Studio"), b = new Mac("Air"), ms = [a, b] as const; macs.push(a, b); const trace: string[] = [], done: Step[] = [], undone = new Map<Mac, number[]>([[a, []], [b, []]]), taking = new Map<Mac, { cs: Told[]; said: Saying }>();
  const d = await a.design("Order page"); await a.repo(); await b.repo(); for (const x of BOARDS) await a.write(d, x, `<main><h1>${x}</h1></main>`); await a.design("Other"); const agents = [(await a.agent("one")).id, (await b.agent("two")).id]; await a.begin(); await b.begin(); await a.tx(s => s.commentAll(d, first, { text: "Red", state: "waiting" })); await meet(a, b);
  const task = (m: Mac, id: number | null) => (id === null ? "nobody" : m.store.get<{ task: string }>("select task from session where id=?", id)!.task), at = (m: Mac, x: string) => m.store.get<{ d: string }>("select d.slug d from board b join design d on d.id=b.design_id where b.slug=? and exists (select 1 from rev where board_id=b.id and hash is not null) order by b.id limit 1", x)!.d;
  const its = (m: Mac) => m.store.get<Comment>("select * from comment"), about = (m: Mac, c: Comment) => (JSON.parse(c.boards!) as { id: number; answer: number | null }[]).map(x => m.store.get<{ slug: string }>("select slug from board where id=?", x.id)!.slug).sort().join("+");
  const is = (m: Mac) => { const c = its(m); return c ? `${c.state}${c.handed_at !== null ? " read" : ""}${c.withdrawn !== null ? " withdrawn" : ""} ${task(m, c.to_session)} [${m.store.messages(c.id).map(x => `${x.who === "you" ? "" : "- "}${x.text}`).join(" / ")}] about ${about(m, c)}; leaves: ${m.store.passedFrom(agents[ms.indexOf(m)]!).length}` : "none"; };
  const tells = (m: Mac, cs: Told[]) => trace.push(`${m.name}'s agent is told ${cs.map(c => `${m.store.messages(c.id).map(x => x.text).join(" / ")} about ${about(m, c)}`).join("; ")}`);
  for (const x of plan) {
    const m = ms[x.on], other = ms[1 - x.on]!, c = its(m), by = agents[x.on]!; if (x.does === "move") { if (!moves) continue; const from = at(m, x.boards![0]!); await m.tx(s => s.move(`loaf/${from}/${x.boards![0]}`, { design: `loaf/${from === "other" ? "order-page" : "other"}` })); done.push(x); continue; }
    // What isn't on the screen can't be picked there.
    if (moves && x.does === "boards" && c && m.store.boards(c.design_id).length < BOARDS.length) continue; done.push(x); let what = x.does;
    try {
      if (what === "tell") await carry(m, other, x.size); else if (what === "meet") await meet(a, b); else if (!c) what = "nothing";
      else if (what === "hear") { const cs = m.store.waitingFor(by).filter(c => c.handed_at === null); if (cs.length) { tells(m, cs); await m.tx(s => s.handed(cs)); } }
      else if (what === "take") { const t = taking.get(m); if (t) { taking.delete(m); await m.tx(s => s.handed(t.cs, t.said)); } else { const cs = m.store.waitingFor(by).filter(c => c.handed_at === null); if (cs.length) { tells(m, cs); taking.set(m, { cs, said: m.store.saying(cs) }); } } }
      else if (what === "done" || what === "ask" || what === "work") { if (!m.store.hasRead(c.id, by)) what = "nothing"; else { const ref = `loaf/${m.store.get<Design>("select * from design where id=?", c.design_id)!.slug}#c${c.n}`, said = await uses(m, by, "answer", { comment: ref, state: what === "done" ? "done" : what === "ask" ? "question" : "working", text: x.text }); if (said.includes("wasn't saved yet")) { what += ", and hears more first"; tells(m, [{ ...its(m)!, last: 0 }]); } } }
      else if (what === "give") await m.tx(s => s.giveTo(c, s.get<{ id: number }>("select id from session where task=?", `Task ${x.to ? "two" : "one"}`)!.id));
      else if (what === "send") await m.tx(s => s.sendReview(s.get<Design>("select * from design where id=?", c.design_id)!, [[c.id, by]])).then(r => undone.get(m)!.push(r.decision));
      else if (what === "reply" || what === "hold") await m.tx(s => s.reply(c, x.text!, what === "hold"));
      else if (what === "back") await m.tx(s => s.takeBack(c)).then(r => r.decision !== undefined && undone.get(m)!.push(r.decision));
      else if (what === "undo") { const id = undone.get(m)!.pop(); if (id === undefined) what = "nothing"; else await m.tx(s => s.undo({ id })); }
      else await m.tx(s => s.editDraft(c, what === "words" ? { text: x.text! } : what === "boards" ? { boards: x.boards! } : what === "note" ? { note: c.state !== "note" } : { delete: true })).then(r => { if (r) undone.get(m)!.push(r.decision); });
    } catch (e) { if (!(e instanceof UserError)) throw e; what += `: no, ${e.message.replace(/#c\d+/g, "it")}`; }
    trace.push(`${m.name} ${what}${x.text && ["words", "reply", "hold", "done", "ask"].includes(x.does) ? ` "${x.text}"` : ""}${x.does === "boards" ? ` ${x.boards}` : ""}: ${is(m)}`);
  }
  await meet(a, b); trace.push(`at the end: ${is(a)}`); if (is(a).split(";")[0] !== is(b).split(";")[0]) throw new Error(`They differ: ${is(a)}, and ${is(b)}`); if (moves) { expect(looks(b)).toEqual(looks(a)); for (const m of ms) expect(loose(m)).toEqual({ waits: [], dirty: [], temporary: [], comments: [] }); }
  for (let i = 0; i < 4; i++) { for (const m of ms) { const cs = m.store.waitingFor(agents[ms.indexOf(m)]!).filter(c => c.handed_at === null); if (cs.length) { tells(m, cs); await m.tx(s => s.handed(cs)); } } await meet(a, b); } trace.push(`once all have asked: ${is(a)}`);
  for (const m of macs.splice(0)) m.end(); return { trace, plan: done };
}
async function life(seed: number) {
  const roll = dice(seed), real = Date.now; let now = 0; const first = some(roll), plan = Array.from({ length: 6 + roll(20) }, (_, i): Step => { const does = DOES[roll(DOES.length)]!, one = roll(2) as 0 | 1; return { on: one, does, text: roll(5) ? `w${i}` : "Red", boards: does === "move" ? [BOARDS[roll(3)]!] : some(roll), to: roll(2) as 0 | 1, size: roll(2) ? 1 : 1e9 }; });
  try {
    now = 1_800_000_000_000; Date.now = () => (now += 7); const with_ = await play(first, plan, true); now = 1_800_000_000_000; const without = await play(first, with_.plan, false);
    for (let i = 0; i < Math.max(with_.trace.length, without.trace.length); i++) if (with_.trace[i] !== without.trace[i]) throw new Error(`With moves: ${with_.trace[i]}\nWithout:    ${without.trace[i]}\nBefore that:\n  ${without.trace.slice(0, i).join("\n  ")}`);
  } catch (e) { throw new Error(`Order ${seed}, about ${first}: ${e instanceof Error ? e.message : e}\nThe plan: ${plan.map(x => `${x.on ? "Air" : "Studio"} ${x.does}${x.does === "move" ? ` ${x.boards}` : ""}`).join(", ")}`); } finally { Date.now = real; for (const m of macs.splice(0)) m.end(); }
}

const [from, to] = (process.env.MOVES ?? "1-120").split("-").map(Number) as [number, number];
test("with boards that move to another design and back, a comment goes just as it would without", async () => {
  const wrong: string[] = []; for (let seed = from; seed <= to; seed++) try { await life(seed); } catch (e) { wrong.push((e as Error).message); } if (wrong.length) throw new Error(`${wrong.length} of ${to - from + 1} orders went wrong. The shortest:\n${wrong.sort((a, b) => a.length - b.length).slice(0, 3).join("\n\n")}`);
});
