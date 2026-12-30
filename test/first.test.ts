/** Two Macs have just been connected, and neither has heard yet what the other one has. An agent that opens a design then isn't told that there is nothing. */
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import type { Line } from "../relay/group";
import { PATIENCE } from "../src/macs/early";
import { HEAD, KIND } from "../src/wire/relay";
import { Agent } from "./helper";
import { Air, BOARD, type Home, Homes } from "./pair";
import { until } from "./relay";

const macs = (name: string, names: string[], f: (h: Homes, ...all: Home[]) => Promise<void>, ms = 60_000) => test.concurrent(name, async () => { const h = await Homes.up(...names); try { await f(h, ...h.all); } finally { h.r.gate = null; await h.end(); } }, ms);
const two = (name: string, f: (h: Homes, a: Home, b: Home) => Promise<void>, ms?: number) => macs(name, ["Studio Mac", "MacBook Air"], (h, a, b) => f(h, a!, b!), ms), three = (name: string, f: (h: Homes, a: Home, b: Home, c: Home) => Promise<void>) => macs(name, ["Studio Mac", "MacBook Air", "Mac mini"], (h, a, b, c) => f(h, a!, b!, c!));
/** Looks into a Mac's data, without asking it. */
const data = <T>(m: Home, f: (db: Database) => T): T | null => { const db = new Database(`${m.s.home}/boards.db`, { readonly: true }); try { return f(db); } catch { return null; } finally { db.close(); } };
const kept = <T>(m: Home, key: string) => data(m, db => JSON.parse(db.query<{ value: string }, [string]>("select value from shared where key=?").get(key)?.value ?? "null") as T | null);
/** Both have greeted each other, and what is said to this Mac inside the locked line stands still, until it is let go. `from`: only once this is so. `place`: also where they meet, after so many messages. */
const hold = (h: Homes, m: Home, { from = () => true, place = Infinity }: { from?: () => boolean; place?: number } = {}) => {
  const held: { go: () => void; size: number; of: string }[] = [], since = Date.now(); let group: string | null = null, on = false, n = 0; const mine = (to: Line, g: string) => { group ??= kept<{ group: string }>(m, "group")?.group ?? null; return g === group ? to.tag?.device === kept<{ me: string }>(m, "group")?.me : null; };
  h.r.gate = (x, to, g, go) => { if (typeof x === "string" || (x[1] !== KIND.live && x[1] !== KIND.box)) return false; const of = x.slice(2, HEAD).join(); /* They greet each other anew, so what the old line still had is lost. */ if (x[1] === KIND.live && x[HEAD] !== 4) { if (to.tag?.device === kept<{ me: string }>(m, "group")?.me) held.splice(0, Infinity, ...held.filter(y => y.of !== of)); return false; } const it = mine(to, g); if (it === false || (it === null && (place === Infinity || g !== [...h.r.groups.keys()][0] || !side(to) || n++ < place)) || !(on ||= from())) return false; held.push({ go, size: x.length, of }); return true; };
  /** At the place where they meet: the one that shows the code is there first. */ const side = (to: Line) => ([...h.r.groups.values()][0]!.sockets.values().next().value?.data.line === to) === (m === h.all[0]);
  return Object.assign(() => { h.r.gate = null; for (const x of held.splice(0)) x.go(); }, { held, since });
};
const open = async (m: Home, design: string, more: object = {}, dir = m.dir): Promise<string> => (await m.a.call("open", { dir, design, ...more })).text;
const designs = async (m: Home): Promise<any[]> => (await m.get("overview")).flatMap((p: any) => p.designs);
type Hold = ReturnType<typeof hold>;
/** An agent asks, and has no answer yet. Only if this Mac is so busy that it took longer than another Mac is waited for, it may be told to ask again. */
const still = async (m: Home, go: Hold, design: string): Promise<() => Promise<string>> => { const it = { there: "" }, said = open(m, design).then(x => (it.there = x)); await Bun.sleep(1500); if (it.there) { expect(it.there).toContain("Not open yet"); expect(Date.now() - go.since).toBeGreaterThan(PATIENCE.asleep); return () => again(m, design); } return async () => { const x = await said; return x.startsWith("Not open yet") ? again(m, design) : x; }; };
const again = async (m: Home, design: string) => { let x = ""; await until(async () => !(x = await open(m, design)).startsWith("Not open yet"), 40_000); return x; };
/** It waits as long as nothing is said, starts nothing, and then opens what is there. */
const waits = async (m: Home, go: Hold, design = "Order page", has = "basket  Basket") => {
  const before = (await designs(m)).length; const said = still(m, go, design); await Bun.sleep(1500); expect(await designs(m)).toHaveLength(before); go(); expect(await (await said)()).toContain(has);
};
const large = () => { const b = new Uint8Array(45_000); crypto.getRandomValues(b); return BOARD.replace("Rye", Buffer.from(b).toString("base64")); };

two("the Mac that types the code: an agent there waits until it knows what the other one has", async (h, a, b) => {
  await a.draw(); const go = hold(h, b); await b.post("mac-type", { code: await a.code() }); await waits(b, go); await h.level(); expect(await b.get("overview")).toHaveLength(1); expect(await designs(b)).toHaveLength(1);
});
two("an agent that asks for the list isn't told that there is nothing", async (h, a, b) => {
  await a.draw(); const go = hold(h, b); await b.post("mac-type", { code: await a.code() }); let there: string | null = null; const said = b.a.call("list", {}).then(x => (there = x.text)); await Bun.sleep(1500); expect(there).toBeNull(); go(); expect(await said).toContain("order-page");
});
two("at once after connecting, over a line as slow as a real one, with many projects", async (h, a, b) => {
  for (let i = 0; i < 25; i++) { const dir = a.repo(`shop${i}`); await open(a, "Order page", {}, dir); await a.a.call("write", { design: `shop${i}/order-page`, board: "basket", name: "Basket", width: 390, height: 600, html: BOARD.replace("Rye", "x".repeat(4000) + i) }); }
  const dir = b.repo("shop20"), code = await a.code(); h.r.gate = (x, _, __, go) => { if (typeof x === "string" || x[1] !== KIND.live) return false; setTimeout(go, 80); return true; }; await b.post("mac-type", { code }); expect(await open(b, "Order page", {}, dir)).toContain("basket  Basket"); await h.level(); expect(await b.get("overview")).toHaveLength(25); expect(await designs(b)).toHaveLength(25);
});
two("the Mac that shows the code: an agent there waits, too", async (h, a, b) => {
  await b.draw(); const go = hold(h, a); await b.post("mac-type", { code: await a.code() }); await waits(a, go); await h.level(); expect(await a.get("overview")).toHaveLength(1); expect(await designs(a)).toHaveLength(1);
});
for (const who of [0, 1] as const) two(`with six digits it is the same, on the ${who ? "one that was asked" : "one that asked"}`, async (h, a, b) => {
  const m = h.all[who]!, other = h.all[1 - who]!; await other.draw(); const air = new Air(h.all), near = async (x: Home) => (await x.macs()).near; try {
    let at: any; await until(async () => (at = (await near(a)).list[0]), 15_000); const go = hold(h, m); await a.post("near-ask", { id: at.id }); await until(async () => (await near(a)).step?.number && (await near(b)).step?.number, 15_000); await b.post("near-yes"); await until(async () => (await near(a)).step.they, 15_000); await a.post("near-yes"); await until(async () => (await m.macs()).macs.length, 15_000); await waits(m, go); await h.level(); expect(await designs(m)).toHaveLength(1);
  } finally { await air.end(); }
});
two("while the Mac that joins isn't sure yet that it is connected", async (h, a, b) => {
  await a.draw(); const code = await a.code(), go = hold(h, b, { place: 1 }), typed = b.post("mac-type", { code }); await until(() => kept(b, "unsure")); await waits(b, go); await typed; await h.level(); expect(await designs(b)).toHaveLength(1);
});
two("while the Mac that lets the other one in isn't sure yet", async (h, a, b) => {
  await b.draw(); const code = await a.code(), go = hold(h, a, { place: 1 }), typed = b.post("mac-type", { code }); await until(() => kept(a, "unsure")); await waits(a, go); await typed; await h.level(); expect(await designs(a)).toHaveLength(1);
});
three("a third Mac hears from the one that lets it in what the others have, also when they are away", async (h, a, b, c) => {
  for (let i = 0; i < 3; i++) await b.draw(`Design ${i}`, "basket", large()); await h.connect(a, b); await b.s.kill(15); await until(async () => !(await a.macs()).macs[0].here, 15_000); const go = hold(h, c); await c.post("mac-type", { code: await a.code() });
  // First nothing is said, and then what is coming, but not what is on it.
  const said = await still(c, go, "Design 2"), id = kept<{ me: string }>(c, "group")!.me, first = go.held.findIndex(x => x.size > 20_000), rest = go.held.splice(0), big = first < 0 ? [] : rest.splice(first).map(x => x.go); h.r.gate = (x, to, _, f) => { if (typeof x === "string" || to.tag?.device !== id || x[1] !== KIND.live) return false; if (x[HEAD] !== 4) { big.length = 0; return false; } if (x.length < 20_000 && !big.length) return false; big.push(f); return true; }; for (const x of rest) x.go(); await until(async () => (await c.macs()).coming.length === 3, 15_000);
  await Bun.sleep(1000); expect(await designs(c)).toEqual([]); h.r.gate = null; for (const f of big) f(); expect(await said()).toContain("basket  Basket"); expect(await designs(c)).toHaveLength(3); expect(await open(c, "Something new")).toContain("version 1"); // The one that is away was spoken for.
});
three("a Mac that was there before waits for what the new one has", async (h, a, b, c) => {
  await a.draw(); await h.connect(a, b); await c.draw("Pick-up times", "collect"); const go = hold(h, b, { from: () => (data(b, db => db.query<{ n: number }, []>("select count(*) n from mac").get()!.n) ?? 0) > 1 }); await c.post("mac-type", { code: await a.code() }); await until(async () => (await b.macs()).macs.length === 2, 15_000); await waits(b, go, "Pick-up times", "collect  Collect"); await h.level(); expect(await designs(b)).toHaveLength(2);
});
two("a Mac that was started again before it heard anything still knows that it hasn't", async (h, a, b) => {
  await a.draw(); const go = hold(h, b); await b.post("mac-type", { code: await a.code() }); await b.s.kill(9); await b.s.up(); b.a = await new Agent(b.s.at).join(); await waits(b, go); await h.level(); expect(await designs(b)).toHaveLength(1);
});
two("a Mac that was away hears it from the relay, also when the other one is away by then", async (h, a, b) => {
  await a.draw(); hold(h, b); await b.post("mac-type", { code: await a.code() }); await b.s.kill(9); h.r.gate = null; await a.left(); await a.s.kill(15); await b.s.up(); b.a = await new Agent(b.s.at).join(); const from = Date.now(); expect(await open(b, "Order page")).toContain("basket  Basket"); expect(await open(b, "Something new")).toContain("version 1"); expect(Date.now() - from).toBeLessThan(2 * PATIENCE.asleep);
});
two("another Mac that has nothing keeps nobody waiting", async (h, a, b) => {
  await a.draw(); const go = hold(h, a), code = await a.code(); await b.post("mac-type", { code }); const from = Date.now(); expect(await open(a, "Pick-up times")).toContain("version 1"); expect(Date.now() - from).toBeLessThan(PATIENCE.ms / 2); go(); await h.level(); const then = Date.now(); expect(await open(b, "Shopping")).toContain("version 1"); expect(await open(a, "What to bake")).toContain("version 1"); expect(Date.now() - then).toBeLessThan(PATIENCE.ms / 2);
});
two("the other Mac falls asleep before it said what it has: the agent hears that soon, and the person can go on without it", async (h, a, b) => {
  await a.draw(); await b.draw("Shopping"); const go = hold(h, b); await b.post("mac-type", { code: await a.code() }); process.kill(a.s.proc.pid, "SIGSTOP"); try {
    const from = Date.now(), said = await open(b, "Order page"); expect(Date.now() - from).toBeLessThan(25_000); expect(said).toContain("Not open yet"); expect(said).toContain("Studio Mac"); expect(said).toContain("without: true"); expect(await designs(b)).toHaveLength(1); expect((await b.a.call("list", {})).text).toContain("Studio Mac hasn’t said yet which designs it has");
    // Now that it is known, nobody waits for it again. What is here opens, and nothing is started anew.
    const then = Date.now(); expect(await open(b, "Shopping")).toContain("basket  Basket"); expect(await open(b, "Order page")).toContain("Not open yet"); expect(Date.now() - then).toBeLessThan(2 * PATIENCE.asleep); expect(await open(b, "Order page", { without: true })).toContain("version 1"); expect(await open(b, "Pick-up times")).toContain("version 1");
  } finally { process.kill(a.s.proc.pid, "SIGCONT"); } go(); await h.level(); expect(await b.get("overview")).toHaveLength(1);
}, 90_000);
two("the line breaks while as much is on its way as may be: the rest comes when it is back", async (h, a, b) => {
  for (let i = 0; i < 32; i++) await a.draw(`Design ${i}`, "basket", large()); let n = 0; h.r.gate = x => typeof x !== "string" && x[1] === KIND.live && x[HEAD] === 4 && ((x.length > 20_000 && ++n >= 6) || n >= 6); await b.post("mac-type", { code: await a.code() }); await until(() => n >= 6, 15_000); await Bun.sleep(1500); h.r.gate = null; h.r.cut(); await h.level(); expect(await designs(b)).toHaveLength(32);
});
two("a list too long for one message waits at the relay all the same", async (h, a, b) => {
  await a.draw(); await h.connect(); await b.s.kill(15); await until(async () => !(await a.macs()).macs[0].here, 15_000); await h.r.stop(); /* So all of it is left at once. */ const name = (i: number) => `Order page ${i} for the bakery`; for (let i = 0; i < 650; i += 10) await Promise.all(Array.from({ length: 10 }, (_, j) => a.a.call("open", { dir: a.dir, design: name(i + j) }).then(() => a.a.call("write", { design: `loaf/order-page-${i + j}-for-the-bakery`, board: "one", name: "One", width: 390, height: 600, html: BOARD })))); h.r.up(); await a.left(60_000); await b.s.up(); await h.level(); expect(await designs(b)).toHaveLength(651);
}, 120_000);
