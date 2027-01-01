/** The line breaks while two Macs are being connected. Wherever that happens, both come to the same result, and neither says that it is connected and then that it isn't. */
import { expect, test } from "bun:test";
import { Air, type Home, Homes } from "./pair";
import { SURE } from "../src/macs/macs";
import { until } from "./relay";

const on = (name: string, f: (h: Homes, a: Home, b: Home) => Promise<void>, ms = 60_000) => test.concurrent(name, async () => { const h = await Homes.up("Studio Mac", "MacBook Air"); try { await f(h, h.all[0]!, h.all[1]!); } finally { h.r.gate = null; await h.end(); } }, ms);
/** What is said at the place where they meet, in this order. */
const SAID = ["hello", "answer", "confirm", "join", "in", "saved", "done"] as const; type Word = (typeof SAID)[number];
/**
 * The line breaks at this word. `lost`: it never arrives. `with`: it arrives in the same moment as the end of the line does.
 * `first`: how many groups the relay had before the place where they meet. `then` happens right then.
 */
const breaks = (h: Homes, at: Word, how: "lost" | "with", { first = 0, then = () => {} }: { first?: number; then?: () => void } = {}) => {
  let n = 0, held: (() => void) | null = null; const it = { broke: false };
  h.r.gate = (x, to, group, go) => {
    if ([...h.r.groups.keys()][first] !== group) return false; if (typeof x === "string") { if (held && x.includes('"went"')) { const f = held; held = null; f(); } return false; }
    if (it.broke || SAID[n++] !== at) return false; it.broke = true; if (how === "with") held = go; const all = [...h.r.groups.get(group)!.sockets]; setImmediate(() => { for (const s of all) if (how === "lost" || s.data.line !== to) s.terminate(); }); then(); return true;
  }; return it;
};
/** Looks at both all the time, and says what each showed: how many Macs, and whether one was called connected or gone. */
const watch = (...all: Home[]) => { let go = true; const shown = all.map(() => [] as string[]), done = Promise.all(all.map(async (m, i) => { while (go) { const v = await m.macs().catch(() => null); if (v) { const s = `${v.macs.length} ${v.joined ? "connected" : "-"} ${v.left ? "gone" : "-"}`; if (shown[i]!.at(-1) !== s) shown[i]!.push(s); } await Bun.sleep(3); } })); return async () => { go = false; await done; return shown; }; };
/** Never connected and then not, and never "isn't connected any more". */
const steady = (shown: string[][]) => { for (const s of shown) { expect(s.join(), JSON.stringify(shown)).not.toContain("gone"); const first = s.findIndex(x => x[0] === "1"); if (first >= 0) expect(s.slice(first).every(x => x[0] === "1"), JSON.stringify(shown)).toBe(true); } };
const count = async (...all: Home[]) => (await Promise.all(all.map(m => m.macs()))).map(v => v.macs.length);
const type = (b: Home, code: string) => b.post("mac-type", { code }).then(() => "connected", e => String(e.message));

for (const [at, how] of [["saved", "with"], ["saved", "lost"], ["in", "with"], ["done", "with"], ["done", "lost"]] as const) on(`“${at}” ${how === "lost" ? "is lost" : "arrives together with the end of the line"}: both are connected`, async (h, a, b) => {
  await a.draw(); const code = await a.code(), it = breaks(h, at, how), look = watch(a, b); expect(await type(b, code)).toBe("connected"); expect(it.broke).toBe(true); await h.level(); expect(await b.html()).toContain("Sourdough"); steady(await look()); expect((await a.macs()).joined).toBe("MacBook Air"); expect((await a.macs()).code).toBeNull();
});
for (const [at, how] of [["confirm", "lost"], ["join", "with"], ["join", "lost"], ["in", "lost"]] as const) on(`“${at}” ${how === "lost" ? "is lost" : "arrives together with the end of the line"}: neither is connected, and the same code still works`, async (h, a, b) => {
  await a.draw(); const code = await a.code(), it = breaks(h, at, how), look = watch(a, b); expect(await type(b, code)).toBe("The line to your other Mac broke. Try it again."); expect(it.broke).toBe(true); expect(await count(a, b)).toEqual([0, 0]); const shown = await look(); steady(shown); expect(shown.flat().join()).not.toContain("connected");
  const again = watch(a, b); expect(await type(b, code)).toBe("connected"); await h.level(); steady(await again()); expect(await count(a, b)).toEqual([1, 1]);
});

test.concurrent("a third Mac hears of a new one only once that is sure", async () => {
  const h = await Homes.up("Studio Mac", "MacBook Air", "Mac mini"), [a, b, c] = h.all as [Home, Home, Home]; try {
    await a.draw(); await h.connect(a, c); const first = h.r.groups.size, code = await a.code(); await until(() => h.r.groups.size > first, 15_000); const it = breaks(h, "in", "lost", { first }), look = watch(a, c); expect(await type(b, code)).toBe("The line to your other Mac broke. Try it again."); expect(it.broke).toBe(true); expect(await count(a, b, c)).toEqual([1, 0, 1]);
    expect(await type(b, code)).toBe("connected"); await until(async () => (await count(a, b, c)).join() === "2,2,2", 15_000); await h.level(); expect(await b.html()).toContain("Sourdough"); for (const s of await look()) { expect(s.join()).not.toContain("gone"); expect(s.map(x => x[0])).toEqual([...s.map(x => x[0]!)].sort()); }
  } finally { h.r.gate = null; await h.end(); }
}, 60_000);
test.concurrent("a Mac that stops for good before it says “saved” is taken back, and nobody hears of it", async () => {
  const h = await Homes.up("Studio Mac", "MacBook Air"), [a, b] = h.all as [Home, Home]; try {
    await a.draw(); const code = await a.code(); let killed: Promise<unknown> = Promise.resolve(); const it = breaks(h, "saved", "lost", { then: () => { killed = b.s.kill(9); } }), look = watch(a, b); expect(await type(b, code)).not.toBe("connected"); expect(it.broke).toBe(true); await killed;
    // For as long as it isn't sure it isn't shown, and nothing is left for it at the relay.
    expect(await count(a)).toEqual([0]); await Bun.sleep(SURE.lets + 1000); expect(await count(a)).toEqual([0]); expect((await a.macs()).state).toBe("off"); expect([...h.r.held.values()].every(n => n === 0)).toBe(true);
    // It comes back and had saved it. The other one has taken it back, so it lets go, too.
    await b.s.up(); expect(await count(b)).toEqual([0]); await until(async () => (await b.macs()).state === "off", 40_000); const shown = await look(); steady(shown); expect(shown.flat().join()).not.toContain("connected"); expect(await b.get("overview")).toEqual([]);
    await h.connect(); expect(await count(a, b)).toEqual([1, 1]); expect(await b.html()).toContain("Sourdough");
  } finally { h.r.gate = null; await h.end(); }
}, 100_000);
for (const [who, at] of [["the one that joins", "saved"], ["the one that joins", "done"], ["the one that shows the code", "saved"], ["the one that shows the code", "done"]] as const) on(`${who} stops at “${at}” and is started again: both are connected`, async (h, a, b) => {
  await a.draw(); const m = who === "the one that joins" ? b : a, code = await a.code(); let killed: Promise<unknown> = Promise.resolve(); const it = breaks(h, at, "lost", { then: () => { killed = m.s.kill(9); } }), look = watch(a, b), typed = type(b, code); await until(() => it.broke, 15_000); await killed; await m.s.up(); await h.level(); expect(await b.html()).toContain("Sourdough"); steady(await look()); if (m === a) expect(await typed).toBe("connected"); else await typed;
});
on("a Mac that lets another in and then says nothing: the other one doesn't wait for ever, and they connect when it is back", async (h, a, b) => {
  await a.draw(); const code = await a.code(), it = breaks(h, "done", "lost", { then: () => process.kill(a.s.proc.pid, "SIGSTOP") }), look = watch(b), from = Date.now(); try { expect(await type(b, code)).toBe("Studio Mac doesn’t answer. If it’s back soon, the two connect by themselves."); expect(Date.now() - from).toBeLessThan(SURE.joins + 10_000); expect(await count(b)).toEqual([0]); } finally { process.kill(a.s.proc.pid, "SIGCONT"); }
  expect(it.broke).toBe(true); await until(async () => (await count(a, b)).join() === "1,1", 40_000); await h.level(); expect(await b.html()).toContain("Sourdough"); expect((await b.macs()).joined).toBe("Studio Mac"); steady(await look());
}, 100_000);

/* ---- with six digits ---- */

const near = async (m: Home) => (await m.macs()).near;
/** Both show a number, and the one that was asked has agreed. */
const digits = async (a: Home, b: Home) => { let at: any; await until(async () => (at = (await near(a)).list.find((x: any) => x.name === b.name)), 15_000); await a.post("near-ask", { id: at.id }); await until(async () => (await near(a)).step?.number && (await near(b)).step?.number, 15_000); };
for (const [at, how, both] of [["join", "with", 0], ["in", "lost", 0], ["in", "with", 1], ["saved", "with", 1], ["saved", "lost", 1], ["done", "with", 1], ["done", "lost", 1]] as const) on(`with six digits, “${at}” ${how === "lost" ? "is lost" : "arrives together with the end of the line"}: ${both ? "both are" : "neither is"} connected`, async (h, a, b) => {
  await a.draw(); const air = new Air(h.all); try {
    await digits(a, b); await b.post("near-yes"); await until(async () => (await near(a)).step.they, 15_000); const it = breaks(h, at, how, { first: h.r.groups.size }), look = watch(a, b); await a.post("near-yes"); expect(it.broke).toBe(true);
    if (both) { await h.level(); await until(async () => !(await near(a)).step && !(await near(b)).step, 15_000); expect(await b.html()).toContain("Sourdough"); steady(await look()); return; }
    // Both say that it didn't work.
    await until(async () => (await near(a)).step?.wrong && (await near(b)).step?.wrong, 15_000); expect(await count(a, b)).toEqual([0, 0]); const shown = await look(); steady(shown); expect(shown.flat().join()).not.toContain("connected"); expect((await near(a)).step.wrong).toBe("The line to your other Mac broke. Try it again."); expect((await near(b)).step.wrong).toBe("The line to your other Mac broke. Try it again.");
  } finally { await air.end(); }
});
for (const [who, word] of [["b", "the first person's word"], ["a", "the second person's word"]] as const) on(`with six digits, the line ends together with ${word}`, async (h, a, b) => {
  await a.draw(); const air = new Air(h.all); try {
    await digits(a, b); const place = [...h.r.groups.keys()][0]!; if (who === "a") { await b.post("near-yes"); await until(async () => (await near(a)).step.they, 15_000); } let held: (() => void) | null = null, broke = false; const look = watch(a, b);
    h.r.gate = (x, to, group, go) => { if (group !== place) return false; if (typeof x === "string") { if (held && x.includes('"went"')) { const f = held; held = null; f(); } return false; } if (broke) return false; broke = true; held = go; const all = [...h.r.groups.get(group)!.sockets]; setImmediate(() => { for (const s of all) if (s.data.line !== to) s.terminate(); }); return true; };
    await (who === "b" ? b : a).post("near-yes"); await until(() => broke, 15_000);
    // The second one's word is the last at this place, so after it they go on at the next. The first one's isn't: nobody can answer it any more.
    if (who === "a") { await h.level(); expect(await b.html()).toContain("Sourdough"); } else { await until(async () => (await near(b)).step?.wrong && (await near(a)).step?.wrong, 15_000); expect(await count(a, b)).toEqual([0, 0]); } steady(await look());
  } finally { await air.end(); }
});
