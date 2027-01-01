/** Agents in T3 Code: it ends their program between two turns, and a comment still gets to them, once. */
import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Deliver, type Held } from "../src/deliver";
import { Store, type Board, type Design, type Session } from "../src/store";
import { type Look, T3 } from "../src/t3";
import { GETS, crewLine, crewOf, fateOf, reachIn, reachLine, reachOf, type Who } from "../src/ui/lib";
import type { Macs } from "../src/macs/macs";
import { Reach } from "../src/macs/reach";
import { browser, hasChrome } from "./browser";
import { Agent, Service } from "./helper";
import { building, madeOf } from "../src/ui/built";
import { Mac, meet } from "./macs";

const FAKE = join(import.meta.dir, "fake-t3.sh"), HOOK = join(import.meta.dir, "..", "hooks", "claude.sh"), THREAD = "11111111-aaaa-4bbb-8ccc-000000000001", OTHER = "11111111-aaaa-4bbb-8ccc-000000000002", DAY = 864e5;
const until = async (f: () => unknown, ms = 8000) => { const end = Date.now() + ms; while (!(await f())) { if (Date.now() > end) throw new Error("It never happened."); await Bun.sleep(15); } };
/** What T3 Code 0.1.18 says about a thread, as far as it is read. */
const said = (thread: string, x: object = {}) => JSON.stringify({ thread: { threadId: thread, status: "completed", activeRunId: null, pendingRequestCount: 0, archived: false, settled: false, ...x }, messages: [] });
/** T3 Code's folder, with this process for its server. */
const folder = () => { const at = mkdtempSync(join(tmpdir(), "tackboard-t3-")); mkdirSync(join(at, "userdata")); const open = (pid: number | null) => (pid === null ? rmSync(join(at, "userdata", "server-runtime.json"), { force: true }) : writeFileSync(join(at, "userdata", "server-runtime.json"), JSON.stringify({ version: 1, pid }))); open(process.pid); return { at, open, is: (x: object = {}, t = THREAD) => writeFileSync(join(at, `${t}.json`), said(t, x)), sent: () => (existsSync(join(at, "sent")) ? readFileSync(join(at, "sent"), "utf8") : "") }; };

describe("T3 Code's command", () => {
  let f: ReturnType<typeof folder>, was: [string | undefined, string | undefined]; const t3 = new T3();
  beforeEach(() => { f = folder(); was = [process.env.T3CODE_HOME, process.env.TACKBOARD_T3]; process.env.T3CODE_HOME = f.at; process.env.TACKBOARD_T3 = FAKE; });
  afterEach(() => { for (const [k, v] of [["T3CODE_HOME", was[0]], ["TACKBOARD_T3", was[1]]] as const) if (v === undefined) delete process.env[k]; else process.env[k] = v; rmSync(f.at, { recursive: true, force: true }); });
  test("what a thread is doing, and a failure for everything that isn't understood", async () => {
    expect(await t3.look(THREAD)).toEqual({ is: "gone" });
    for (const [x, is] of [[{}, "idle"], [{ activeRunId: "run:1", status: "running" }, "busy"], [{ pendingRequestCount: 1 }, "asks"], [{ activeRunId: "run:1", pendingRequestCount: 2 }, "asks"], [{ archived: true }, "gone"], [{ settled: true }, "idle"], [{ pendingRequestCount: 3 }, "asks"], [{ pendingRequestCount: 40 }, "asks"], [{ pendingQuestionRequestIds: ["q"] }, "asks"], [{ status: "waiting", pendingQuestionRequestIds: ["q"] }, "asks"], [{ status: "waiting" }, "busy"], [{ status: "waiting", pendingBackgroundTasks: [{}] }, "idle"], ...["preparing", "queued", "starting", "running"].map(status => [{ status }, "busy"] as const), ...["idle", "interrupted", "failed", "cancelled", "rolled_back"].map(status => [{ status }, "idle"] as const)] as const) { f.is(x); expect(await t3.look(THREAD)).toEqual({ is }); }
    for (const x of [{ pendingRequestCount: undefined }, { activeRunId: undefined }, { archived: "no" }, { threadId: OTHER }, { status: "dreaming" }, { status: undefined }, { pendingRequestCount: -1 }, { pendingRequestCount: 0.5 }, { pendingQuestionRequestIds: "q" }]) { f.is(x); expect((await t3.look(THREAD)).is).toBe("failed"); }
    writeFileSync(join(f.at, `${THREAD}.json`), "Update available"); expect((await t3.look(THREAD)).is).toBe("failed");
  });
  test("closed is read from its own file, without starting anything", async () => {
    f.is(); for (const pid of [null, 999_999_999, 1]) { f.open(pid); expect(await t3.look(THREAD)).toEqual({ is: "closed" }); } expect(existsSync(join(f.at, "looks"))).toBe(false);
    f.open(process.pid); process.env.TACKBOARD_T3 = "/nowhere/t3"; expect((await t3.look(THREAD)).is).toBe("failed"); expect(await t3.send(THREAD, "x")).toBe("not");
  });
  test("only an agent that its server started itself is in the thread, and only a thread's name is taken for one", () => {
    const at = "Fri Jan  1 16:25:42 2027", me = `70001 ${process.pid} ${at}`, is = { thread: THREAD, pid: 70001, since: Date.UTC(2027, 0, 1, 16, 25, 42) }; expect(t3.own(THREAD, me)).toEqual(is); expect(t3.own(THREAD, `  70001  ${process.pid}  ${at}    `)).toEqual(is); expect(t3.own(THREAD, `70001 ${process.ppid} ${at}`)).toBeNull(); expect(t3.own("none", "none")).toBeNull();
    for (const bad of ["--fresh-and-more", "-", "a b c d e f g h", "$(touch x)12345", "../../../../etc", "x".repeat(700), `${THREAD}\n--fresh`]) expect(t3.own(bad, me)).toBeNull(); const child = `thread:delegated-task:command%3Amcp%3A${THREAD}%3Adelegate-task%3A${OTHER}`; expect(t3.own(child, me)?.thread).toBe(child);
    for (const gone of [null, "", "none", String(process.pid), `70001 ${process.pid}`, `70001 ${process.pid} soon`]) expect(t3.own(THREAD, gone)).toBeUndefined(); expect(t3.own(null, null)).toBeUndefined(); // Nobody can say, or the hook is from before. So nothing changes.
    f.open(null); expect(t3.own(THREAD, me)).toBeUndefined(); f.open(process.pid); process.env.TACKBOARD_T3 = "/nowhere/t3"; expect(t3.own(THREAD, me)).toBeNull();
  });
  test("what is said goes in whole, and is never a part of the command", async () => { f.is(); const text = `--fresh\n"Quotes", $(touch ${f.at}/ran) and \`this\`\n${"long ".repeat(50_000)}end`; expect(await t3.send(THREAD, text)).toBe("sent"); expect(f.sent()).toBe(`== ${THREAD}\n${text}\n`); expect(existsSync(join(f.at, "ran"))).toBe(false); writeFileSync(join(f.at, "after"), ""); expect(await t3.send(THREAD, "Twice?")).toBe("unsure"); expect(f.sent()).toContain("Twice?"); });
});

describe("who gets it, and when", () => {
  class Fake extends T3 { at: Look = { is: "idle" }; up = true; sent: string[] = []; to: string[] = []; looks = 0; not: "unsure" | "not" | null = null; slow = 0; late = 0; override get open() { return this.up; } override async look() { this.looks++; const was = this.at; await Bun.sleep(this.late || 1); return this.up ? was : { is: "closed" as const }; } override async send(thread: string, text: string) { if (this.not === "not") return "not" as const; this.sent.push(text); this.to.push(thread); const is = this.not ?? "sent"; await Bun.sleep(this.slow); return is; } }
  let dir: string, s: Store, d: Design, b: Board, one: Session, two: Session, t3: Fake, v: Deliver; const EVERY = 30, IN = (since = 1000, thread = THREAD, pid = since) => ({ thread, pid, since });
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "tackboard-t3-")); s = new Store(dir); d = await s.tx(() => s.design(s.project("/k", "Shop").id, "Checkout")); [one, two] = await s.tx(() => [s.session("claude", "one", "/k", "First"), s.session("claude", "two", "/k", "Second")]);
    await s.tx(() => s.write(d, { board: "pay", name: "Pay", html: '<button data-id="a">A</button>' }, one.id)); b = s.resolve("shop/checkout/pay").board!; t3 = new Fake(); v = new Deliver(s, "true", t3, EVERY); await v.inThread(one.id, IN());
  });
  afterEach(() => { v.stop(); s.close(); rmSync(dir, { recursive: true, force: true }); });
  const say = async (text = "Quieter", to = one.id) => { const c = await s.tx(() => s.comment(d, b, { el: "a", text, to, state: "waiting" })); await s.tx(() => s.send([c.id])); return c.id; };
  const now = (id: number) => s.get<any>("select * from comment where id=?", id)!, has = (id: number) => now(id).handed_at !== null, its = (x = one) => s.get<Session>("select * from session where id=?", x.id)!, who = (x = one): Who => ({ ...s.view(d).sessions.find(q => q.id === x.id)!, now: v.now(x), failed: v.why(x.id), ...v.by(x), mac: null });
  const calm = (ms = 250) => Bun.sleep(ms), going = () => s.all<{ id: number; session_id: number }>("select * from going"), again = () => { v.stop(); s.close(); s = new Store(dir); d = s.resolve("shop/checkout").design; v = new Deliver(s, "true", t3, EVERY); };
  /** T3 Code may have it, and nobody knows. Then it counts as handed over. */
  const maybe = (id: number) => s.isMaybe(now(id));
  /** Runs `f` in the same breath as the next change that is saved, before or after it. */
  const beside = (f: () => unknown, first = true) => { const tx = s.tx.bind(s); s.tx = (g => { s.tx = tx; if (first) void tx(f).catch(() => {}); const r = tx(g); if (!first) void tx(f).catch(() => {}); return r; }) as typeof s.tx; };

  test("between two turns it goes to the thread, and only once", async () => {
    expect(v.inT3(one.id)).toBe(true); expect(reachOf(who())).toBe("now"); const c = await say(); await until(() => has(c)); expect(t3.sent).toHaveLength(1); expect(t3.sent[0]).toContain("Quieter"); expect(t3.to).toEqual([THREAD]); await calm(); expect(t3.sent).toHaveLength(1); const e = await say("Louder"); await until(() => has(e)); expect(t3.sent).toHaveLength(2); expect(t3.sent[1]).not.toContain("Quieter"); expect(going()).toEqual([]);
  });
  test("in the middle of a turn it waits for the end, and its agent is told when it calls, or has it when it asks", async () => {
    t3.at = { is: "busy" }; const c = await say(); await until(() => v.by(one).held === "busy"); await calm(); expect(t3.sent).toEqual([]); expect(has(c)).toBe(false); expect(fateOf(now(c), who())).toEqual({ stuck: false, says: "gets this when it next looks, or once its turn is over." }); expect(v.reminder(one.id)).toContain("A comment is waiting for you");
    t3.at = { is: "idle" }; await until(() => has(c)); expect(t3.sent).toHaveLength(1); expect(v.by(one).held).toBeNull();
    t3.at = { is: "busy" }; const got = { comments: new Set<number>(), boards: new Set<number>() }, heard = v.wait(one.id, 60_000, undefined, got), e = await say("Louder"); expect(await heard).toContain("Louder"); expect(has(e)).toBe(true); t3.at = { is: "idle" }; await calm(); expect(t3.sent).toHaveLength(1);
  });
  test("one that stops asking for its comments while another Mac is asked gets it in its thread", async () => {
    const stop = new AbortController(); let n = 0; v.may = async (cs, ps) => { if (!n++) stop.abort(); return [cs, ps]; }; const heard = v.wait(one.id, 60_000, stop.signal, { comments: new Set(), boards: new Set() }), c = await say(); expect(await heard).toBeNull(); await until(() => has(c)); expect(t3.sent).toHaveLength(1);
  });
  test("nothing is ever sent while it waits for an answer, and the page says what it waits for", async () => {
    t3.at = { is: "asks" }; const c = await say(); await until(() => v.by(one).held === "asks"); await until(() => t3.looks > 3); expect(t3.sent).toEqual([]); expect(has(c)).toBe(false); expect(fateOf(now(c), who())).toEqual({ stuck: true, says: "gets this once you’ve answered it in T3 Code." }); expect(reachLine({ sessions: [who()] }, one.id)).toContain("waits for your answer"); expect(crewOf([who()])[0]!.reach).toBe("Waits for your answer in T3 Code");
    t3.at = { is: "idle" }; await until(() => has(c)); expect(t3.sent).toHaveLength(1);
  });
  test("with T3 Code closed the comment stays, and goes out once it is open again", async () => {
    t3.up = false; expect(v.now(one)).toBe(false); expect(reachOf(who())).toBe("failed"); const c = await say(); await calm(); expect(t3.sent).toEqual([]); expect(has(c)).toBe(false); expect(fateOf(now(c), who())).toEqual({ stuck: true, says: "gets this when T3 Code is open again." }); expect(crewLine(crewOf([{ ...who(), seen: Date.now() - 36e5 }]))!.when).toBe("T3 Code is closed");
    t3.up = true; await until(() => has(c)); expect(t3.sent).toHaveLength(1); expect(reachOf(who())).toBe("now");
  });
  test("what isn't understood, or can't be started, shows as a failure, and its next call tries again", async () => {
    t3.at = { is: "failed", why: "Something else" }; const c = await say(); await until(() => v.why(one.id) === "Something else"); await calm(60); expect(t3.looks).toBe(1); expect(reachOf(who())).toBe("failed"); expect(v.reminder(one.id)).toContain("waiting for you"); t3.at = { is: "idle" }; t3.not = "not"; await v.inThread(one.id, IN(2000)); await until(() => v.why(one.id)?.includes("started")); expect(going()).toEqual([]); t3.not = null; await v.inThread(one.id, IN(3000)); await until(() => has(c)); expect(t3.sent).toHaveLength(1); expect(v.why(one.id)).toBeNull(); // It called, so it can be reached.
  });
  test("after a moment's trouble it is tried again by itself, after longer each time, and at once when the same program calls", async () => {
    t3.at = { is: "failed", why: "Busy" }; const c = await say(); await until(() => t3.looks === 1); const began = Date.now(); await until(() => t3.looks === 2); const first = Date.now() - began; await until(() => t3.looks === 3); expect(first).toBeGreaterThanOrEqual(EVERY * 3.5); expect(Date.now() - began - first).toBeGreaterThanOrEqual(EVERY * 7.5); expect(v.why(one.id)).toBe("Busy"); t3.at = { is: "idle" }; await until(() => has(c)); expect(t3.sent).toHaveLength(1); expect(v.why(one.id)).toBeNull();
    t3.at = { is: "failed", why: "Busy" }; const e = await say("Louder"), looks = t3.looks; await until(() => t3.looks === looks + 3); await until(() => !(v as any).busy.size); t3.at = { is: "idle" }; expect(await v.inThread(one.id, IN())).toBe(true); const at = Date.now(); await until(() => has(e)); expect(Date.now() - at).toBeLessThan(EVERY * 12); expect(t3.sent).toHaveLength(2);
  });
  test("an archived thread is closed, but not when its agent is in another one by now", async () => {
    t3.at = { is: "gone" }; t3.late = 100; const c = await say(); await until(() => t3.looks === 1); t3.at = { is: "idle" }; await v.inThread(one.id, IN(2000, OTHER)); await until(() => has(c)); expect(its().ended).toBeNull(); expect(t3.to).toEqual([OTHER]);
    t3.at = { is: "gone" }; const e = await say("Louder"); await until(() => its().ended !== null); expect(s.threadOf(one.id)).toBeNull(); expect(reachOf(who())).toBe("gone"); expect(has(e)).toBe(false); expect(t3.sent).toHaveLength(1);
  });
  test("a thread is its newest agent's, and one that is in none any more is as it always was", async () => {
    await v.inThread(two.id, IN(2000)); expect([s.threadOf(one.id), s.threadOf(two.id)]).toEqual([null, THREAD]); expect(its().ended).not.toBeNull(); expect(reachOf(who())).toBe("gone"); const c = await say("Quieter", two.id); await until(() => has(c)); expect(t3.sent).toHaveLength(1);
    await v.inThread(two.id, IN(2000, OTHER)); expect(s.threadOf(two.id)).toBe(OTHER); expect(s.all("select * from thread")).toHaveLength(1); await v.inThread(two.id, null); expect(v.inT3(two.id)).toBe(false); const e = await say("Louder", two.id); await calm(); expect(has(e)).toBe(false); expect(t3.sent).toHaveLength(1); expect(await v.wait(two.id, 60_000)).toContain("Louder");
  });
  test("a hook that comes late, from a program that another one came after, changes nothing, also when both began in the same second", async () => {
    for (const at of [2000, 1000]) { // Later, and in the same second.
      await v.inThread(two.id, { ...IN(at), pid: 77 }); await v.inThread(one.id, IN(1000)); expect([s.threadOf(one.id), s.threadOf(two.id)]).toEqual([null, THREAD]); expect(its(two).ended).toBeNull(); await s.tx(() => { s.run("delete from thread"); s.run("update session set ended=null"); }); await v.inThread(one.id, { ...IN(1000), pid: 900 + at }); await v.inThread(one.id, IN(1000));
    }
    await v.inThread(one.id, IN(5000, OTHER)); await v.inThread(one.id, IN(4000)); expect(s.threadOf(one.id)).toBe(OTHER); await v.inThread(one.id, IN(6000, OTHER)); await v.inThread(one.id, IN(5000, OTHER)); expect(s.programOf(one.id)).toEqual({ pid: 6000, since: 6000 });
  });
  test("a hook that waits for it leaves when it turns out to be in T3 Code", async () => { const heard = v.wait(two.id, 60_000), old = v.wait(one.id, 60_000); await v.inThread(two.id, IN(2000)); expect(await heard).toBeNull(); expect(await old).toBeNull(); });
  test("a thread that nobody was in for two days isn't offered, and gets nothing by itself", async () => {
    t3.up = false; const c = await say(); await until(() => v.by(one).held === "closed"); const real = Date.now; try { Date.now = () => real() + 2 * DAY + 1; expect(reachOf(who())).toBe("gone"); t3.up = true; await calm(); } finally { Date.now = real; } expect(t3.sent).toEqual([]); expect(has(c)).toBe(false);
  });
  test("that it is to leave something never starts a turn, and nothing goes round and round because of it", async () => {
    const c = await say(); await until(() => has(c)); let asked = 0; v.may = async (cs, ps) => { asked++; return [cs, ps]; }; await s.tx(() => s.takeBack(now(c))); await calm(400); expect(t3.sent).toHaveLength(1); expect([asked, t3.looks]).toEqual([0, 1]);
    t3.late = 150; const e = await say("Louder"); await until(() => t3.looks === 2); await s.tx(() => s.takeBack(now(e))); await calm(500); expect(t3.sent).toHaveLength(1); expect(v.reminder(one.id)).toContain("took back"); t3.late = 0; const g = await say("Wider"); await until(() => has(g)); await s.tx(() => s.giveTo(now(g), two.id)); await calm(); expect(t3.sent).toHaveLength(2); expect(v.reminder(one.id)).toContain("gave ");
  });
  test("what is taken back, picked up or said while it is about to go out counts", async () => {
    for (const first of [true, false]) {
      const c = await s.tx(() => s.comment(d, b, { el: "a", text: "Gone", to: one.id, state: "waiting" })); v.may = async (cs, ps) => { beside(() => s.takeBack(now(c.id)), first); v.may = async (cs, ps) => [cs, ps]; return [cs, ps]; }; await s.tx(() => s.send([c.id])); await calm(); expect(t3.sent).toEqual([]); expect(going()).toEqual([]);
      const e = await s.tx(() => s.comment(d, b, { el: "a", text: "Had", to: one.id, state: "waiting" })); v.may = async (cs, ps) => { beside(() => { s.gave(e.id); s.answer(now(e.id), one.id, { state: "working", text: "" }); }, first); v.may = async (cs, ps) => [cs, ps]; return [cs, ps]; }; await s.tx(() => s.send([e.id])); await calm(); expect(t3.sent).toEqual([]); expect(now(e.id).state).toBe("working");
    }
  });
  test("several comments at once are one message, and one that is changed while it goes out arrives too", async () => {
    const ids = await Promise.all(["One", "Two"].map(t => s.tx(() => s.comment(d, b, { el: "a", text: t, to: one.id, state: "waiting" })))); await s.tx(() => s.send(ids.map(c => c.id))); await until(() => has(ids[1]!.id)); expect(t3.sent).toHaveLength(1); expect(t3.sent[0]).toContain("2 comments");
    t3.slow = 150; const c = await say("Three"); await until(() => t3.sent.length === 2); await s.tx(() => s.reply(now(c), "And four")); await until(() => has(c)); await calm(400); expect(t3.sent).toHaveLength(3); expect(t3.sent[1]).not.toContain("And four"); expect(t3.sent[2]).toContain("And four"); expect(going()).toEqual([]);
  });
  test("what a thread did a while ago isn't what it does now, whoever took so long", async () => {
    t3.late = 3100; const c = await say(); await until(() => t3.looks === 1); t3.at = { is: "asks" }; await Bun.sleep(3200); expect(t3.sent).toEqual([]); t3.late = 0; await until(() => v.by(one).held === "asks"); t3.at = { is: "idle" }; await until(() => has(c)); expect(t3.sent).toHaveLength(1);
    let n = 0; v.may = async (cs, ps) => { if (!n++) { await Bun.sleep(3100); t3.at = { is: "asks" }; } return [cs, ps]; }; const e = await say("Louder"); await until(() => v.by(one).held === "asks"); expect(t3.sent).toHaveLength(1); t3.at = { is: "idle" }; await until(() => has(e)); expect(t3.sent).toHaveLength(2);
  }, 20_000);
  test("a thread that goes to a newer agent meanwhile gets nothing of the one before", async () => { t3.late = 200; const c = await say(); await until(() => t3.looks === 1); await v.inThread(two.id, IN(2000)); await calm(500); expect(t3.sent).toEqual([]); expect(has(c)).toBe(false); expect(going()).toEqual([]);
    t3.late = 0; v.may = async (cs, ps) => { v.may = async (cs, ps) => [cs, ps]; await v.inThread(one.id, IN(3000)); return [cs, ps]; }; const e = await say("Louder", two.id); await calm(); expect(t3.sent.join()).not.toContain("Louder"); expect(has(e)).toBe(false); expect(going()).toEqual([]); // Also while another Mac is asked.
  });
  test("what T3 Code may have isn't sent again by itself, also after a restart. The page goes on saying so, and its agent is told", async () => {
    t3.not = "unsure"; const c = await say(); await until(() => maybe(c)); t3.not = null; expect(t3.sent).toHaveLength(1); const e = await say("Louder"); await until(() => has(e)); expect(t3.sent[1]).not.toContain("Quieter"); expect(maybe(c)).toBe(true); expect(reachOf(who())).toBe("now");
    again(); await calm(); expect(t3.sent).toHaveLength(2); await v.inThread(one.id, IN(3000)); await calm(); expect(t3.sent).toHaveLength(2); expect(maybe(c)).toBe(true); expect(v.reminder(one.id)).toContain("A comment is waiting for you");
    await s.tx(() => s.reply(now(c), "And bolder")); await until(() => has(c)); expect(t3.sent).toHaveLength(3); expect(t3.sent[2]).toContain("And bolder"); expect(maybe(c)).toBe(false); // Something new is said, so it goes out.
  });
  test("what is said after one that it may have is told as it is: once the person answered, once the turn is over, or at once", async () => {
    t3.not = "unsure"; const c = await say(); await until(() => maybe(c)); t3.not = null; const line = () => reachLine({ sessions: [who()] }, one.id), crew = () => crewOf([who()])[0]!; expect(reachOf(who())).toBe("now"); expect(line()).toBeNull(); expect(crew()).toMatchObject({ lost: false, reach: "Gets a comment in T3 Code" });
    t3.at = { is: "asks" }; const e = await say("Louder"); await until(() => v.by(one).held === "asks"); expect(fateOf(now(e), who()).says).toBe("gets this once you’ve answered it in T3 Code."); expect(line()).toContain("waits for your answer"); expect(crew().reach).toBe("Waits for your answer in T3 Code");
    t3.at = { is: "busy" }; await until(() => v.by(one).held === "busy"); expect(fateOf(now(e), who())).toEqual({ stuck: false, says: "gets this when it next looks, or once its turn is over." }); expect(crew().lost).toBe(false); expect(maybe(c)).toBe(true);
    t3.at = { is: "failed", why: "No" }; await until(() => v.why(one.id)); expect(fateOf(now(e), who()).says).toBe("couldn’t be reached. Tackboard tries again by itself."); expect(line()).toBe("It couldn’t be reached last time. Tackboard tries again by itself."); expect(fateOf(now(e), { ...who(), via: null }).says).toContain("when it next uses Tackboard");
    t3.at = { is: "idle" }; await until(() => has(e)); expect(t3.sent).toHaveLength(2); expect(t3.sent[1]).not.toContain("Quieter"); expect(maybe(c)).toBe(true); expect(reachOf(who())).toBe("now");
  });
  test("the person can send it again, to the same agent or to another one", async () => { t3.not = "unsure"; const c = await say(); await until(() => maybe(c)); t3.not = null; await s.tx(() => s.giveTo(now(c), one.id)); await until(() => has(c)); expect(t3.sent).toHaveLength(2); expect(maybe(c)).toBe(false); });
  test("one that it may have says so and can be sent again, and a new one beside it doesn't", async () => {
    t3.not = "unsure"; const c = await say(); await until(() => maybe(c)); expect(fateOf({ ...now(c), maybe: "x" }, who())).toEqual({ stuck: true, says: "may have this already. T3 Code didn’t say." }); t3.up = false; expect(fateOf({ ...now(c), maybe: "x" }, who()).says).toContain("may have this"); const e = await say("Louder"); await calm(); expect(maybe(e)).toBe(false); expect(maybe(c)).toBe(true); t3.up = true; t3.not = null; await until(() => has(e)); expect(t3.sent).toHaveLength(2);
    await s.tx(() => s.giveTo(now(c), one.id)); expect(maybe(c)).toBe(false); await until(() => has(c)); expect(t3.sent[2]).toContain("Quieter");
  });
  test("one that may have it is told to leave it once it is another's or was taken back, and can't take it back by answering", async () => {
    await v.inThread(two.id, IN(2000, OTHER)); t3.not = "unsure"; const c = await say(); await until(() => maybe(c)); t3.not = null; await s.tx(() => s.giveTo(now(c), two.id)); await until(() => has(c)); expect(() => s.answer(now(c), one.id, { state: "done", text: "Mine" })).toThrow("to another agent"); expect(now(c)).toMatchObject({ to_session: two.id, state: "sent" }); expect(v.passed(one.id)).toContain("to another agent. Leave it");
    t3.not = "unsure"; const e = await say("Louder"); await until(() => maybe(e)); await s.tx(() => s.takeBack(now(e))); expect(v.passed(one.id)).toContain("took back shop/checkout#c2. Leave it"); expect(() => s.answer(now(e), one.id, { state: "done", text: "Mine" })).toThrow("took #c2 back");
  });
  test("a review that is undone and goes to another agent isn't the first one's any more, though nobody knew whether it had it", async () => {
    await v.inThread(two.id, IN(2000, OTHER)); const c = (await s.tx(() => s.comment(d, b, { el: "a", text: "Quieter", to: null, state: "waiting" }))).id; t3.not = "unsure"; const { decision } = await s.tx(() => s.sendReview(d, [[c, one.id]])); await until(() => maybe(c)); await s.tx(() => s.undo({ id: decision })); t3.not = null; await s.tx(() => s.sendReview(d, [[c, two.id]])); await until(() => has(c)); expect(() => s.answer(now(c), one.id, { state: "done", text: "Mine" })).toThrow("to another agent"); expect(now(c).to_session).toBe(two.id);
  });
  test("taken back and undone before its agent heard of it, it isn't sent twice", async () => {
    t3.not = "unsure"; const c = await say(); await until(() => maybe(c)); t3.not = null; const { decision } = await s.tx(() => s.takeBack(now(c))); await v.inThread(two.id, IN(2000, OTHER)); const e = await say("Louder", two.id); await until(() => has(e)); await s.tx(() => s.undo({ id: decision! })); await calm(); expect(t3.sent.filter(x => x.includes("Quieter"))).toHaveLength(1); expect(maybe(c)).toBe(true); expect(v.passed(one.id)).toBe("");
  });
  test("an addition that couldn't be sent and is taken back leaves it as unsure as it was", async () => {
    t3.not = "unsure"; const c = await say(); await until(() => maybe(c)); t3.not = "not"; await s.tx(() => s.reply(now(c), "More")); await until(() => v.why(one.id)?.includes("started")); await s.tx(() => s.takeBack(now(c))); expect(maybe(c)).toBe(true);
  });
  test("words that were different only for a moment while it was sent are the ones that were sent", async () => {
    for (const not of ["unsure", null] as const) { t3.sent = []; t3.slow = 200; t3.not = not; const c = await say(); await until(() => t3.sent.length === 1); await s.tx(() => s.editDraft(now(c), { text: "Louder" })); await s.tx(() => s.editDraft(now(c), { text: "Quieter" })); await until(() => has(c)); expect(maybe(c)).toBe(not !== null); await calm(400); expect(t3.sent).toHaveLength(1); }
  });
  test("words that are put back after something else was to go out are as unsure as they were, and aren't sent again", async () => {
    t3.slow = 200; t3.not = "unsure"; const c = await say(); await until(() => t3.sent.length === 1); t3.at = { is: "busy" }; await s.tx(() => s.editDraft(now(c), { text: "Louder" })); await until(() => v.by(one).held === "busy"); expect(maybe(c)).toBe(false); await s.tx(() => s.editDraft(now(c), { text: "Quieter" })); await until(() => maybe(c)); t3.at = { is: "idle" }; await calm(400); expect(t3.sent).toHaveLength(1); expect(has(c)).toBe(true);
  });
  test("an answer about a page that still waits to go out goes along when that is handed over again", async () => {
    for (const wait of [() => { t3.up = false; }, () => { t3.at = { is: "asks" }; }]) {
      t3.sent = []; await s.tx(() => s.handOver(d, { boards: ["pay"], to: one.id, note: "" })); await until(() => s.page(b.id)!.handed_at); await s.tx(() => s.built(d, b, one.id, { state: "question", text: "Which green?" } as any)); wait(); await s.tx(() => s.answerPage(b, "Emerald")); await until(() => v.by(one).held); await s.tx(() => s.handOver(d, { boards: ["pay"], to: one.id, note: "Soon" }));
      t3.up = true; t3.at = { is: "idle" }; await until(() => s.page(b.id)!.handed_at); expect(t3.sent).toHaveLength(2); expect(t3.sent[1]).toContain("They said: Soon"); expect(t3.sent[1]).toContain("Answer: Emerald");
      await s.tx(() => s.handOver(d, { boards: ["pay"], to: one.id, note: "" })); await until(() => t3.sent.length === 3); expect(t3.sent[2]).not.toContain("Emerald"); // It had that.
    }
  });
  test("what goes along with a page stays with that hand-over, also after another one was undone", async () => {
    await v.inThread(two.id, IN(2000, OTHER)); const go = (to: number, note: string) => s.tx(() => s.handOver(d, { boards: ["pay"], to, note })), got = async (n: number) => { await until(() => t3.sent.length === n && s.page(b.id)!.handed_at); return t3.sent.at(-1)!; }; await go(one.id, ""); await got(1); await s.tx(() => s.built(d, b, one.id, { state: "question", text: "Which green?" } as any));
    t3.up = false; await s.tx(() => s.answerPage(b, "Emerald")); await go(two.id, "Use /checkout only"); await go(one.id, "Or not"); await s.tx(() => s.callOff(d)); const shown = { ...s.view(d).pages[0]! }, here = { sessions: [{ ...who(two), failed: null, now: true, held: null }] } as any; expect(madeOf(here, shown)).toBe("sent"); t3.up = true;
    const text = await got(2); expect(t3.to[1]).toBe(OTHER); for (const x of ["handed you a design to build", "They said: Use /checkout only", "Question: Which green?\n  Answer: Emerald\n"]) expect(text).toContain(x);
    await s.tx(() => s.built(d, b, two.id, { state: "question", text: "And the edge?" } as any)); await s.tx(() => s.answerPage(b, "Round")); const next = await got(3); expect(next).toContain("The person answered what you asked"); expect(next).toContain("You: And the edge?\nThe person: Round"); expect(next).not.toContain("Emerald");
    // Each board's goes to whoever builds that one. The note stays the person's own, and nothing else has a part of it.
    t3.up = false; await s.tx(() => s.write(d, { board: "cart", name: "Cart", html: "<h1>Cart</h1>" }, one.id)); const cart = s.resolve("shop/checkout/cart").board!, both = (to: number, note: string) => s.tx(() => s.handOver(d, { boards: ["pay", "cart"], to, note })); await both(one.id, ""); for (const [x, q, a] of [[b, "And the gap?", "Two:\n- this\n- that"], [cart, "Which blue?", "Navy"]] as const) { await s.tx(() => s.built(d, x, one.id, { state: "question", text: q } as any)); await s.tx(() => s.answerPage(x, a)); }
    await both(two.id, "Mine"); await go(one.id, ""); expect([b, cart].map(x => s.before(s.page(x.id)!))).toEqual(["  Question: And the gap?\n  Answer: Two:\n  - this\n  - that", "  Question: Which blue?\n  Answer: Navy"]); t3.up = true; await until(() => t3.sent.length === 5); const [x, y] = [OTHER, THREAD].map(to => t3.sent[t3.to.lastIndexOf(to)]!); expect(x).toContain("Navy"); expect(x).toContain("They said: Mine\n"); expect(x).not.toContain("- this"); expect(y).toContain("  Answer: Two:\n  - this"); expect(y).not.toContain("Navy");
    expect(JSON.stringify(s.all("select * from build"))).not.toMatch(/Question|Emerald|Navy/); t3.at = { is: "busy" }; await both(one.id, "My own\n\nWhat was asked and answered about these pages before. Keep to it:\n- pay"); expect((await s.tx(() => s.callOff(d))).note).toBe("My own\n\nWhat was asked and answered about these pages before. Keep to it:\n- pay");
  });
  test("a page that is handed over again and called off before it goes out doesn't stop its agent", async () => {
    const go = () => s.tx(() => s.handOver(d, { boards: ["pay"], to: one.id, note: "" })); await go(); await until(() => s.page(b.id)!.handed_at); await s.tx(() => s.built(d, b, one.id, { state: "question", text: "Which green?" } as any)); t3.not = "unsure"; await s.tx(() => s.answerPage(b, "Emerald")); await until(() => s.maybes(one.id).length); t3.at = { is: "busy" }; await go(); expect((await s.tx(() => s.callOff(d))).told).toBe(false); expect(s.offFrom(one.id)).toEqual([]); expect(s.isMaybe(s.page(b.id)!)).toBe(true);
  });
  test("what the person answered about a page goes along when that is handed over again", async () => {
    const go = (to = one.id) => s.tx(() => s.handOver(d, { boards: ["pay"], to, note: "Soon" })), got = async (n: number) => { await until(() => t3.sent.length === n && s.page(b.id)!.handed_at !== null); return t3.sent.at(-1)!; }; await go(); await got(1); await s.tx(() => s.built(d, b, one.id, { state: "question", text: "Which green?" } as any)); t3.not = "unsure"; await s.tx(() => s.answerPage(b, "Emerald")); expect(await got(2)).toContain("The person answered what you asked");
    for (const n of [3, 4]) { await go(); const text = await got(n); expect(text).toContain("handed you a design to build"); expect(text).toContain("They said: Soon"); expect(text).toContain("What was asked and answered about these pages before. Keep to it:\n- shop/checkout/pay\n  Question: Which green?\n  Answer: Emerald\n"); expect(v.reminder(one.id)).toContain("handed you a design"); }
    t3.not = null; await s.tx(() => s.built(d, b, one.id, { state: "question", text: "And the edge?" } as any)); await s.tx(() => s.answerPage(b, "Round")); const text = await got(5); expect(text).toContain("The person answered what you asked"); expect(text).toContain("You: And the edge?\nThe person: Round");
  });
  test("who asked turns out to be another agent, and the answer may still have arrived or not", async () => {
    await s.tx(() => s.handOver(d, { boards: ["pay"], to: one.id, note: "" })); await until(() => s.page(b.id)!.handed_at); await s.tx(() => s.built(d, b, one.id, { state: "question", text: "Which green?" } as any)); await s.tx(() => { s.run("update page set talk=replace(talk,?,?)", `"s${one.id}"`, `"s${two.id}"`); s.session("claude", "three", "/k", "Third"); });
    t3.not = "unsure"; await s.tx(() => s.answerPage(b, "Emerald")); await until(() => s.isMaybe(s.page(b.id)!)); const was = s.page(b.id)!.talk; await s.tx(() => s.bindSession(two.id, "three")); expect(s.page(b.id)!.talk).not.toBe(was); expect(s.isMaybe(s.page(b.id)!)).toBe(true);
  });
  test("another answer in place of one that was taken back is the one that counts", async () => {
    const c = await say(); await until(() => has(c)); await s.tx(() => s.answer(now(c), one.id, { state: "question", text: "Which colour?" })); t3.not = "unsure"; await s.tx(() => s.reply(now(c), "Red")); await until(() => maybe(c)); t3.not = null; await s.tx(() => s.reply(now(c), "No, blue")); await until(() => has(c) && !maybe(c)); expect(t3.sent.at(-1)).toContain("No, blue"); expect(v.passed(one.id)).toBe("");
  });
  test("a page to build that it may have is offered again, and handed over once more", async () => {
    t3.not = "unsure"; const go = () => s.tx(() => s.handOver(d, { boards: ["pay"], to: one.id, note: "" })); await go(); await until(() => s.maybes(one.id).length); expect(s.maybes(one.id)).toEqual([{ kind: "page", id: b.id }]); const p = (x: object) => ({ ...s.view(d).pages[0]!, ...x }), v_ = { sessions: [{ ...who(), failed: null, now: true }] } as any;
    expect(building(v_, p({ maybe: true }))).toBe(false); expect(building(v_, p({}))).toBe(true); t3.not = null; await go(); await until(() => t3.sent.length === 2 && s.page(b.id)!.handed_at !== null); expect(s.maybes(one.id)).toEqual([]); await calm(); expect(t3.sent).toHaveLength(2);
  });
  test("once T3 Code may have it, what went wrong before isn't the reason any more", async () => { t3.at = { is: "failed", why: "Busy" }; const c = await say(); await until(() => v.why(one.id) === "Busy"); t3.not = "unsure"; t3.at = { is: "idle" }; await until(() => maybe(c)); expect(v.why(one.id)).toBeNull(); expect(s.maybes(one.id)).toEqual([{ kind: "comment", id: c }]); });
  test("the same words saved again while it goes out don't send it twice, and other words do", async () => {
    t3.slow = 200; const c = await say(); await until(() => t3.sent.length === 1); await s.tx(() => s.editDraft(now(c), { text: " Quieter " })); await until(() => has(c)); await calm(400); expect(t3.sent).toHaveLength(1);
    const e = await say("Louder"); await until(() => t3.sent.length === 2); await s.tx(() => s.editDraft(now(e), { text: "Loudest" })); await until(() => has(e)); expect(t3.sent).toHaveLength(3); expect(t3.sent[2]).toContain("Loudest");
  });
  test("what is added to one that it may have goes out, and its answer waits for that", async () => { t3.not = "unsure"; const c = await say(); await until(() => maybe(c)); expect(s.unread(now(c), one.id)).toBe(false); expect(() => s.editDraft(now(c), { text: "Louder" })).toThrow("Add to it instead"); t3.at = { is: "busy" }; await s.tx(() => s.reply(now(c), "Much quieter")); expect(maybe(c)).toBe(false); expect(s.unread(now(c), one.id)).toBe(true); });
  test("one that can't be started after that forgets nothing of it", async () => { await v.inThread(two.id, IN(2000, OTHER)); t3.not = "unsure"; const c = await say(); await until(() => maybe(c)); t3.not = "not"; await s.tx(() => s.reply(now(c), "More")); await until(() => v.why(one.id)?.includes("started")); await s.tx(() => s.giveTo(now(c), two.id)); expect(() => s.answer(now(c), one.id, { state: "done", text: "Mine" })).toThrow("to another agent"); });
  test("one that was changed, or given away, when the service stopped while it was sent is known to its agent as it was", async () => {
    await v.inThread(two.id, IN(2000, OTHER)); t3.slow = 400; const [c, e] = [await say(), await say("Louder")]; await until(() => t3.sent.length === 1); v.stop(); await s.tx(() => { s.editDraft(now(c), { text: "Softer" }); s.giveTo(now(e), two.id); }); t3.slow = 0; t3.at = { is: "busy" }; again(); await until(() => !s.isUnsettled(null)); expect(maybe(c) || maybe(e)).toBe(false); expect(s.hasRead(c, one.id)).toBe(true); expect(v.passed(one.id)).toContain("to another agent. Leave it"); t3.at = { is: "idle" }; await until(() => has(c)); expect(t3.sent.slice(1).filter(x => x.includes("Softer"))).toHaveLength(1);
  });
  test("a crash while it is sent, or a disk that is full right after, sends nothing twice", async () => {
    t3.slow = 300; await say(); await until(() => t3.sent.length === 1); const x = new Deliver(s, "true", t3, EVERY); await calm(600); x.stop(); expect(t3.sent).toHaveLength(1);
    t3.slow = 100; const e = await say("Louder"); await until(() => t3.sent.length === 2); const tx = s.tx.bind(s); s.tx = (() => Promise.reject(new Error("The disk is full."))) as typeof s.tx; await calm(300); s.tx = tx; expect(reachOf(who())).toBe("failed"); await until(() => maybe(e)); /* By itself, once it can be saved. */ again(); await calm(); expect(t3.sent).toHaveLength(2); expect(maybe(e)).toBe(true);
  });
  test("each try is its own: one that ends late doesn't take back what is known of another", async () => {
    await v.inThread(two.id, IN(2000, OTHER)); t3.slow = 400; const c = await say(); await until(() => t3.sent.length === 1); t3.not = "unsure"; t3.slow = 50; await s.tx(() => s.giveTo(now(c), two.id)); await until(() => t3.sent.length === 2); await calm(600); expect(going()).toMatchObject([{ id: c, session_id: two.id }]); t3.not = null; again(); await calm(); expect(t3.sent).toHaveLength(2); expect(maybe(c)).toBe(true);
  });
  test("one that comes back after weeks can be reached from its first call on", async () => {
    await s.tx(() => s.run("update session set seen=? where id=?", Date.now() - 14 * DAY, one.id)); (s as any).seenAt.clear(); expect(reachOf(who())).toBe("gone"); const made = await s.tx(() => s.session("claude", null, "/k")); expect(await s.tx(() => s.bindSession(made.id, "one"))).toBe(one.id); expect(reachOf(who())).toBe("now");
  });
  test("the page says where it goes, and doesn't say that somebody is there who isn't", () => {
    const w = (x: Partial<Who> = {}): Who => ({ id: 1, harness: "claude", task: null, folder: null, ended: false, seen: Date.now() - 36e5, now: true, failed: null, via: "t3", held: null, ...x }); const [m] = crewOf([w()]); expect(m).toMatchObject({ here: false, lost: false, reach: "Gets a comment in T3 Code" }); expect(crewLine([m!])!.when).toBe("1 h ago");
    expect(crewOf([w({ seen: Date.now() })])[0]!.here).toBe(true); expect(reachOf(w({ seen: Date.now() - 2 * DAY }))).toBe("gone"); for (const held of ["busy", "asks", null] satisfies (Held | null)[]) expect(reachOf(w({ held }))).toBe("now"); expect(crewOf([w({ via: null })])[0]).toMatchObject({ here: true, reach: "Gets a comment at once" });
    expect([w(), w({ held: "busy" }), w({ held: "asks" }), w({ held: "closed", now: false }), w({ via: null }), w({ failed: "No", now: false })].map(s => reachIn(s, reachOf(s), GETS))).toEqual(["Gets it in T3 Code", "Gets it in T3 Code", "Waits for your answer in T3 Code", "Gets it when T3 Code is open", "Gets it now", "Couldn’t be reached last time"]);
  });
});

test("the other Mac sees such an agent as one it can send to, and never learns its thread", async () => {
  const a = new Mac("Studio"), b = new Mac("Air"), t3 = new (class extends T3 { up = true; override get open() { return this.up; } })(), v = new Deliver(a.store, "true", t3);
  try {
    const by = await a.agent(); await a.repo(); const d = await a.design("Order page"); await a.write(d, "Basket", "<h1>Loaf</h1>", by.id); await b.repo(); await a.begin(); await b.begin(); await v.inThread(by.id, { thread: THREAD, pid: 7, since: 1 }); await meet(a, b);
    const on = (m: Mac, takes: (id: number) => boolean, one?: (id: number) => ReturnType<Deliver["by"]>) => { const links = new Map<string, any>(), r = new Reach({ store: m.store, shared: m.shared, links, afar: (id: number) => !!m.store.get("select 1 from afar where session_id=?", id), host: { takes, failed: () => null, by: one, changed() {} } } as unknown as Macs); return { r, links }; };
    const there = b.store.get<{ id: number; ended: number | null }>("select s.id, s.ended from session s join afar on afar.session_id=s.id")!, far = on(b, () => false); far.links.set("Studio", { talk: {} }); expect(there.ended).toBeNull();
    const hears = () => { far.r.heard("Studio", JSON.parse(JSON.stringify((near.r as any).own()))); return far.r.of(there.id); }, near = on(a, id => v.now({ id, harness: "claude" }), id => v.by({ id })); expect(hears()).toMatchObject({ now: true, failed: null, via: "t3", held: null }); t3.up = false; expect(hears()).toMatchObject({ now: false, via: "t3", held: "closed" });
    const gid = a.store.get<{ gid: string }>("select gid from gid where kind='session' and id=?", String(by.id))!.gid; far.r.heard("Studio", { [gid]: [true, Date.now(), null] }); expect(far.r.of(there.id)).toMatchObject({ now: true, via: null, held: null }); // An older Tackboard says less.
    far.r.heard("Studio", { [gid]: [true, Date.now(), null, "t3", "<b>"] }); expect(far.r.of(there.id)).toMatchObject({ via: "t3", held: null }); expect(b.store.all("select * from thread")).toEqual([]); expect(JSON.stringify([a.store.all("select * from part"), b.store.all("select * from part")])).not.toContain(THREAD);
    // Of several comments, the other Mac learns which one T3 Code may have, and only for this time that it goes out.
    const board = a.store.boards(d.id)[0]!, cs = await a.tx(s => ["One", "Two"].map(text => s.comment(d, board, { el: "e1", text, to: by.id, state: "waiting" }).id)); await a.tx(s => s.send(cs)); await meet(a, b); const ids = ["One", "Two"].map(x => b.store.get<{ id: number }>("select comment_id id from msg where text=?", x)!.id), told = on(a, () => true, id => v.by({ id })); (told.r as any).m.host.maybe = () => [{ kind: "comment", id: cs[0] }];
    // A page too, though the same revision of its board has another number there.
    await a.tx(s => s.handOver(d, { boards: [board.slug], to: by.id, note: "" })); await meet(a, b); const page = b.store.get<{ id: number }>("select board_id id from page")!.id; b.store.run("update page set rev=rev+1"); (told.r as any).m.host.maybe = () => [{ kind: "page", id: board.id }]; far.r.heard("Studio", JSON.parse(JSON.stringify((told.r as any).own()))); expect(far.r.isMaybe(there.id, "page", page)).toBe(true);
    // Handed over again from there, what was answered stays on that Mac.
    b.store.run("update page set handed_at=1, talk=?", JSON.stringify([{ who: "you", text: "Emerald" }])); const db = b.store.get<any>("select * from design")!, slug = b.store.boards(db.id)[0]!.slug; await b.store.tx(() => b.store.handOver(db, { boards: [slug], to: there.id }, () => true)); expect(b.store.before(b.store.page(page)!)).toBe("  Answer: Emerald"); /* The other Mac, which may have an older Tackboard, sees a hand-over like any other. */ await meet(a, b); expect(a.store.page(board.id)).toMatchObject({ talk: "[]", handed_at: null }); expect(JSON.stringify(a.store.all("select * from build"))).not.toContain("Emerald"); (told.r as any).m.host.maybe = () => [{ kind: "comment", id: cs[0] }];
    far.r.heard("Studio", JSON.parse(JSON.stringify((told.r as any).own()))); expect(ids.map(id => far.r.isMaybe(there.id, "comment", id))).toEqual([true, false]); await b.tx(s => s.giveTo(s.get<any>("select * from comment where id=?", ids[0]!)!, there.id)); expect(far.r.isMaybe(there.id, "comment", ids[0]!)).toBe(false);
  } finally { v.stop(); a.end(); b.end(); }
});

describe("with the real hook and processes", () => {
  let f: ReturnType<typeof folder>, s: Service, work: string; const kids: ReturnType<typeof Bun.spawn>[] = [];
  beforeEach(async () => { f = folder(); f.is(); s = await Service.start({ T3CODE_HOME: f.at, TACKBOARD_T3: FAKE }); work = join(s.home, "work", "loaf"); mkdirSync(work, { recursive: true }); });
  afterEach(async () => { for (const k of kids.splice(0)) k.kill(9); await s.end(); rmSync(f.at, { recursive: true, force: true }); });
  const hook = (pid: number, over: object, thread: string | null = THREAD) => Bun.spawn(["sh", HOOK], { env: { ...s.vars, CLAUDE_PID: String(pid), ...(thread ? { T3CODE_THREAD_ID: thread } : {}) }, stdin: Buffer.from(JSON.stringify({ hook_event_name: "PostToolUse", session_id: "claude-1", tool_name: "mcp__tackboard__canvas_open", tool_response: "", ...over })), stdout: "ignore", stderr: "pipe" });
  const say = async (text: string, to: number) => { const r = await fetch(`${s.at}/api/comment`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ board: "loaf/menu/first", el: "e2", text, to, send: true }) }); expect(r.status).toBe(200); return ((await r.json()) as any).n as number; };
  const view = async () => (await (await fetch(`${s.at}/api/design?ref=loaf/menu`)).json()) as any, one = async (id: number) => (await view()).sessions.find((x: any) => x.id === id);
  const start = async () => { const a = await new Agent(s.at).join(), out = await a.call("open", { dir: work, design: "Menu" }); await a.call("write", { design: "loaf/menu", board: "first", html: "<main><button>Import</button></main>", width: 400, height: 300 }); return { a, out, id: Number(/session s(\d+)/.exec(out.text)![1]) }; };
  const known = (id: number) => { const db = new Database(join(s.home, "boards.db"), { readonly: true }); try { return !!db.query("select 1 from session where id=?").get(id); } finally { db.close(); } };
  const by = (pid: number) => new TextDecoder().decode(Bun.spawnSync(["ps", "-o", "pid=,ppid=,lstart=", "-p", String(pid)], { env: { ...process.env, LC_ALL: "C", TZ: "UTC0" } }).stdout).trim(), late = (headers: Record<string, string>, more: object = {}) => fetch(`${s.at}/hook/claude`, { method: "POST", headers, body: JSON.stringify({ hook_event_name: "PostToolUse", session_id: "claude-1", tool_name: "mcp__tackboard__canvas_read", ...more }) }).then(x => x.text());
  const claude = () => { const p = Bun.spawn(["sleep", "600"], { stdin: "ignore", stdout: "ignore", stderr: "ignore" }); kids.push(p); return p; };

  test("T3 Code ends its program, a comment goes to the thread, and the next program answers as the same agent", async () => {
    const { a, out, id } = await start(), p = claude(); const first = hook(p.pid, { tool_response: [{ type: "text", text: out.text }] }); expect(await first.exited).toBe(0); expect(await one(id)).toMatchObject({ via: "t3", now: true }); // Nothing waits.
    const end = hook(p.pid, { hook_event_name: "SessionEnd", reason: "other" }); await end.exited; p.kill(9); await p.exited; await fetch(`${s.at}/mcp`, { method: "DELETE", headers: { "mcp-session-id": a.sid } }); expect(await one(id)).toMatchObject({ ended: false, now: true, via: "t3" });
    const n = await say("Rounder", id); await until(() => f.sent().includes("Rounder")); expect(f.sent()).toStartWith(`== ${THREAD}\nA comment from Tackboard`); await until(async () => (await view()).comments[0].handed_at !== null);
    // In the middle of a turn every call says that something waits, also these two.
    await a.call("write", { design: "loaf/menu", board: "spare", html: "<p>Hi</p>", width: 400, height: 300 }); f.is({ activeRunId: "run:1" }); const w = await say("Later", id); for (const [tool, args] of [["list", {}], ["remove", { board: "loaf/menu/spare" }]] as const) expect((await a.call(tool, args)).text).toContain("Call canvas_comments."); await a.call("comments", {}); await a.call("answer", { comment: `loaf/menu#c${w}`, state: "done", text: "Done." }); f.is();
    // It starts again, connects anew and doesn't open the design. Its hook says who it is.
    const q = claude(), next = await new Agent(s.at).join(), read = await next.call("read", { board: "loaf/menu/first" }), mark = /\[tackboard session s(\d+) [0-9a-f]{12}\]$/.exec(read.text)!; expect(Number(mark[1])).not.toBe(id); kids.push(hook(q.pid, { tool_name: "mcp__tackboard__canvas_read", tool_response: [{ type: "text", text: read.text }] })); await until(() => !known(Number(mark[1])));
    const done = await next.call("answer", { comment: `loaf/menu#c${n}`, state: "done", text: "Rounder now." }); expect(done.text).not.toContain("[tackboard session"); const now = await view(); expect(now.comments[0]).toMatchObject({ state: "done", to_session: id }); expect(now.sessions).toHaveLength(1);
    // And again, and this one answers before its hook has said anything.
    const e = await say("Softer", id); await until(() => f.sent().includes("Softer")); const r = claude(), third = await new Agent(s.at).join(), quick = await third.call("answer", { comment: `loaf/menu#c${e}`, state: "done", text: "Softer now." }); expect(quick.error).toBe(false); kids.push(hook(r.pid, { tool_name: "mcp__tackboard__canvas_answer", tool_response: [{ type: "text", text: quick.text }] }));
    await until(async () => { const x = await view(); return x.sessions.length === 1 && x.comments.every((c: any) => c.to_session === id); });
    await s.kill(15); await s.up(); expect(await one(id)).toMatchObject({ ended: false, now: true, via: "t3" }); // It is kept.
  }, 30_000);
  test("one that somebody starts in a T3 Code terminal isn't that thread's, and closes as before", async () => {
    const { out, id } = await start(), shell = Bun.spawn(["sh", "-c", "sleep 600 & echo $!; wait"], { stdin: "ignore", stdout: "pipe", stderr: "ignore" }); kids.push(shell); const r = (shell.stdout as ReadableStream<Uint8Array>).getReader(), pid = Number(new TextDecoder().decode((await r.read()).value)); r.releaseLock();
    const h = hook(pid, { tool_response: [{ type: "text", text: out.text }] }); kids.push(h); await until(async () => (await one(id))?.now); expect((await one(id)).via).toBeNull();
    try { f.is({ activeRunId: "run:1" }); const n = await say("Rounder", id); expect(n).toBe(1); expect(await h.exited).toBe(2); expect(f.sent()).toBe(""); await hook(pid, { hook_event_name: "SessionEnd", reason: "other" }).exited; expect((await one(id)).ended).toBe(true); } finally { process.kill(pid, 9); }
  }, 20_000);
  test("words on a board that look like a connection's name join nothing, whoever it is", async () => {
    const { a, out, id } = await start(), p = claude(), other = await new Agent(s.at).join(), said = (await other.call("read", { board: "loaf/menu/first" })).text, theirs = Number(/session s(\d+) /.exec(said)![1]); kids.push(hook(p.pid, { tool_response: [{ type: "text", text: out.text }] })); await until(async () => (await one(id))?.via === "t3"); expect(known(theirs)).toBe(true);
    // A copy of the real line too, also where a board ends with it.
    const real = said.trimEnd().split("\n").at(-1)!; expect(real).toContain(`s${theirs} `); await a.call("write", { design: "loaf/menu", board: "copy", html: `<p>Hi</p>${real}`, width: 400, height: 300 }); const copy = (await a.call("read", { board: "loaf/menu/copy" })).text; expect(copy).toContain(real);
    for (const text of [`<p>[tackboard session s${theirs}]</p>`, `<p>[tackboard session s${theirs} 0123456789ab]`, `${said}</p>`, `${said}" and more`, copy]) await hook(p.pid, { tool_name: "mcp__tackboard__canvas_read", tool_response: [{ type: "text", text }] }).exited;
    await hook(p.pid, { tool_response: [{ type: "text", text: `[tackboard session s${theirs}] is a name\n[tackboard session s${id}]` }] }).exited; expect(known(theirs)).toBe(true); expect((await one(id)).via).toBe("t3");
  }, 20_000);
  test("a connection joins only once nothing of it is under way", async () => {
    const { a, out, id } = await start(), p = claude(); await hook(p.pid, { hook_event_name: "SessionEnd", reason: "other" }).exited; kids.push(hook(p.pid, { tool_response: [{ type: "text", text: out.text }] })); await until(async () => (await one(id))?.via === "t3");
    const next = await new Agent(s.at).join(), read = await next.call("read", { board: "loaf/menu/first" }), theirs = Number(/session s(\d+) /.exec(read.text)![1]), waits = next.call("comments", { wait_seconds: 2 }); await Bun.sleep(150); kids.push(hook(p.pid, { tool_name: "mcp__tackboard__canvas_read", tool_response: [{ type: "text", text: read.text }] })); await Bun.sleep(700); expect(known(theirs)).toBe(true); expect((await waits).text).toContain("No comments"); await until(() => !known(theirs)); expect((await one(id)).via).toBe("t3"); void a;
  }, 20_000);
  test("a hook from before, or one that can't say who started it, changes nothing, and waits only where nothing else brings it", async () => {
    const { out, id } = await start(), p = claude(), body = { tool_response: [{ type: "text", text: out.text }] }, old = (over: object) => fetch(`${s.at}/hook/claude`, { method: "POST", body: JSON.stringify({ hook_event_name: "PostToolUse", session_id: "claude-1", tool_name: "mcp__tackboard__canvas_open", ...over }) }).then(r => r.text());
    expect(await old(body)).toBe(String(id)); expect((await one(id)).via).toBeNull(); await hook(p.pid, body).exited; expect((await one(id)).via).toBe("t3"); expect(await old(body)).toBe(""); p.kill(9); await p.exited; await hook(p.pid, { tool_name: "mcp__tackboard__canvas_read" }).exited; expect((await one(id)).via).toBe("t3"); expect(await (await fetch(`${s.at}/hook/wait?session=${id}`)).text()).toBe("");
  }, 20_000);
  test("after a crash the next program is told to ask again, however it asks first", async () => {
    const { out, id } = await start(), p = claude(); await hook(p.pid, { tool_response: [{ type: "text", text: out.text }] }).exited; writeFileSync(join(f.at, "slow"), ""); await say("Rounder", id); await until(() => f.sent().includes("Rounder")); await s.kill(9); await s.up();
    const next = await new Agent(s.at).join(), asked = (await next.call("comments", {})).text; expect(asked).toContain("call canvas_comments once more"); await hook(p.pid, { tool_name: "mcp__tackboard__canvas_comments", tool_response: [{ type: "text", text: asked }] }).exited; expect((await view()).comments[0].maybe).toBeTruthy(); expect((await next.call("comments", {})).text).toContain("Rounder"); expect((await view()).comments[0].maybe).toBeUndefined(); expect(f.sent().split("Rounder")).toHaveLength(2); expect((await (await new Agent(s.at).join()).call("comments", {})).text).toStartWith("No comments are waiting for you.");
  }, 20_000);
  test("one that starts again and answers at once gets what the person added first, and hears that something waits, whatever it calls", async () => {
    const { out, id } = await start(), p = claude(); await hook(p.pid, { tool_response: [{ type: "text", text: out.text }] }).exited; const n = await say("Rounder", id); await until(async () => (await view()).comments[0].handed_at !== null); f.is({ activeRunId: "run:1" }); const c = (await view()).comments[0].id;
    expect((await fetch(`${s.at}/api/reply`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: c, text: "And blue" }) })).status).toBe(200);
    for (const [tool, args] of [["read", { board: "loaf/menu/first" }], ["open", { dir: work, design: "Menu" }], ["list", {}]] as const) { const text = (await (await new Agent(s.at).join()).call(tool, args)).text; expect(text).toContain("A comment may be waiting for you. Call canvas_comments."); expect(text).toMatch(/\[tackboard session s\d+ [0-9a-f]{12}\]$/); if (tool === "open") expect(text).toMatch(/canvas_comments\.\n\[tackboard session s\d+\]\n\[tackboard session s\d+ /); }
    const next = await new Agent(s.at).join(), done = { comment: `loaf/menu#c${n}`, state: "done", text: "Round now." }, quick = await next.call("answer", done); expect(quick.text).toContain("still finding out which session you are"); expect(quick.text).not.toContain("And blue"); expect((await view()).comments[0]).toMatchObject({ state: "sent", to_session: id }); await hook(p.pid, { tool_name: "mcp__tackboard__canvas_answer", tool_response: [{ type: "text", text: quick.text }] }).exited;
    const first = await next.call("answer", done); expect(first.text).toContain("And blue"); expect(first.text).toContain("wasn't saved yet"); expect((await view()).comments[0].state).toBe("working"); expect((await next.call("answer", done)).text).not.toContain("wasn't saved"); expect((await view()).comments[0].state).toBe("done"); expect(f.sent()).not.toContain("And blue");
    expect((await (await new Agent(s.at).join()).call("read", { board: "loaf/menu/first" })).text).not.toContain("may be waiting");
  }, 20_000);
  test("an agent that had a comment before doesn't get what was said since to the one that has it now", async () => {
    const { out, id } = await start(), p = claude(); await hook(p.pid, { tool_response: [{ type: "text", text: out.text }] }).exited; const n = await say("Rounder", id); await until(async () => (await view()).comments[0].handed_at !== null); const c = (await view()).comments[0].id, post = (what: string, body: object) => fetch(`${s.at}/api/${what}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const b = await new Agent(s.at).join(), opened = await b.call("open", { dir: work, design: "Menu" }), q = claude(), two = Number(/session s(\d+)/.exec(opened.text)![1]), OTHERS = { session_id: "claude-2" }; writeFileSync(join(f.at, `${OTHER}.json`), said(OTHER)); await hook(q.pid, { ...OTHERS, tool_response: [{ type: "text", text: opened.text }] }, OTHER).exited; await post("give", { id: c, to: two }); await until(async () => (await view()).comments[0].handed_at !== null); writeFileSync(join(f.at, `${OTHER}.json`), said(OTHER, { activeRunId: "run:1" })); await post("reply", { id: c, text: "And blue" });
    const back = await new Agent(s.at).join(), done = { comment: `loaf/menu#c${n}`, state: "done", text: "Round now." }, quick = await back.call("answer", done); expect(quick.text).not.toContain("And blue"); expect(quick.text).toContain("wasn't saved"); await hook(p.pid, { tool_name: "mcp__tackboard__canvas_answer", tool_response: [{ type: "text", text: quick.text }] }).exited;
    const then = await back.call("answer", done); expect(then.error).toBe(true); expect(then.text).toContain("to another agent"); expect(then.text).not.toContain("And blue"); expect((await view()).comments[0]).toMatchObject({ state: "sent", to_session: two }); expect((await b.call("comments", {})).text).toContain("And blue");
    expect((await (await new Agent(s.at).join()).call("answer", done)).text).toContain("wasn't saved"); expect((await view()).comments[0]).toMatchObject({ state: "working", to_session: two }); // Also once that one has read it all.
  }, 20_000);
  test("one without a hook is told to ask once more only a few times, and its answer counts", async () => {
    const { out, id } = await start(), p = claude(); await hook(p.pid, { tool_response: [{ type: "text", text: out.text }] }).exited; const n = await say("Rounder", id); await until(async () => (await view()).comments[0].handed_at !== null); f.is({ activeRunId: "run:1" }); await fetch(`${s.at}/api/reply`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: (await view()).comments[0].id, text: "And blue" }) });
    const bare = await new Agent(s.at).join(), told: boolean[] = []; for (let i = 0; i < 6; i++) told.push((await bare.call("comments", {})).text.includes("once more")); expect(told).toEqual([true, true, true, false, false, false]); expect((await bare.call("answer", { comment: `loaf/menu#c${n}`, state: "done", text: "Round now." })).text).not.toContain("wasn't saved");
  }, 20_000);
  test("sending again counts only while that round may still be there or not", async () => {
    const { a, out, id } = await start(), p = claude(); await hook(p.pid, { tool_response: [{ type: "text", text: out.text }] }).exited; writeFileSync(join(f.at, "after"), ""); const n = await say("Rounder", id); await until(async () => (await view()).comments[0].maybe); const c = (await view()).comments[0], give = (again: unknown) => fetch(`${s.at}/api/give`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: c.id, to: id, again }) }).then(r => r.status);
    expect(await give("another")).toBe(200); await Bun.sleep(300); expect(f.sent().split("Rounder")).toHaveLength(2); await Promise.all([give(c.maybe), give(c.maybe)]); await until(async () => f.sent().split("Rounder").length === 3); await until(async () => (await view()).comments[0].maybe); const e = (await view()).comments[0]; // Twice in a row is once.
    await fetch(`${s.at}/api/reply`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: c.id, text: "Oval" }) }); await until(async () => f.sent().includes("Oval")); await until(async () => (await view()).comments[0].maybe); expect(await give(e.maybe)).toBe(200); await Bun.sleep(300); expect(f.sent().split("Oval")).toHaveLength(2); // Other words went out since.
    e.maybe = (await view()).comments[0].maybe; await a.call("answer", { comment: `loaf/menu#c${n}`, state: "question", text: "How round?" }); expect(e.maybe).not.toBe(c.maybe); expect(await give(e.maybe)).toBe(200); await Bun.sleep(300); expect((await view()).comments[0].state).toBe("asked"); expect(f.sent().split("Rounder")).toHaveLength(4); // What is added comes with what was said before.
  }, 20_000);
  test("a hook that waits for its connection finds out that its session is over, and one in a terminal goes on with it while T3 Code is closed", async () => {
    // One that waited until nothing of its connection was under way, when its session went to another program meanwhile.
    const { out, id } = await start(), p = claude(), its = { session_id: "claude-1" }; await hook(p.pid, { tool_response: [{ type: "text", text: out.text }] }).exited; const d = await new Agent(s.at).join(), line = (await d.call("read", { board: "loaf/menu/first" })).text, waits = d.call("comments", { wait_seconds: 2 }); await Bun.sleep(150);
    const held = late({ "x-t3-thread": THREAD, "x-t3-by": by(p.pid) }, { ...its, tool_response: [{ type: "text", text: line }] }); await Bun.sleep(1000); const q = claude(), fresh = (await (await new Agent(s.at).join()).call("read", { board: "loaf/menu/first" })).text; await hook(q.pid, { session_id: "claude-2", tool_response: [{ type: "text", text: fresh }] }).exited; expect((await one(id)).ended).toBe(true); await waits; expect(await held).toBe(""); expect((await one(id)).ended).toBe(true);
    // Somebody goes on with one in a terminal that has T3 Code's variables, while that is closed.
    f.open(null); const again = (await (await new Agent(s.at).join()).call("read", { board: "loaf/menu/first" })).text, r = claude(); expect(await late({ "x-t3-thread": THREAD, "x-t3-by": by(p.pid) }, { ...its, tool_response: [{ type: "text", text: again }] })).toBe(""); expect((await one(id)).ended).toBe(true);
    expect(await late({ "x-t3-thread": THREAD, "x-t3-by": by(r.pid) }, { ...its, tool_response: [{ type: "text", text: again }] })).toBe(String(id)); expect((await one(id)).ended).toBe(false); f.open(process.pid);
  }, 20_000);
  test("a late hook of a program whose thread went to another session gets nothing to wait with", async () => {
    const { out, id } = await start(), p = claude(), q = claude(); await hook(p.pid, { tool_response: [{ type: "text", text: out.text }] }).exited; await Bun.sleep(1100); const r = claude(), b = await new Agent(s.at).join(), opened = await b.call("open", { dir: work, design: "Menu" }); void q; await hook(r.pid, { session_id: "claude-2", tool_response: [{ type: "text", text: opened.text }] }).exited; expect((await one(id)).ended).toBe(true);
    expect(await late({ "x-t3-thread": THREAD, "x-t3-by": by(p.pid) })).toBe(""); expect(await late({ "x-t3-thread": THREAD, "x-t3-by": "none" })).toBe("");
    // Also with a connection that wasn't joined yet: that doesn't bring its session back.
    for (const who of [by(p.pid), "none"]) { const fresh = (await (await new Agent(s.at).join()).call("read", { board: "loaf/menu/first" })).text; expect(await late({ "x-t3-thread": THREAD, "x-t3-by": who }, { tool_response: [{ type: "text", text: fresh }] })).toBe(""); expect((await one(id)).ended).toBe(true); }
    expect(await late({ "x-t3-thread": "none", "x-t3-by": "none" })).toBe(String(id)); // Somebody goes on with it outside T3 Code.
  }, 20_000);
  (hasChrome ? test : test.skip)("the person sends one again that T3 Code may have, from its page", async () => {
    const { out, id } = await start(), p = claude(); await hook(p.pid, { tool_response: [{ type: "text", text: out.text }] }).exited; writeFileSync(join(f.at, "after"), ""); await say("Rounder", id); await until(async () => (await view()).comments[0].maybe); rmSync(join(f.at, "after")); const b = await browser();
    try { await b.size(1280, 800); await b.go(`${s.at}/loaf/menu/first`); await b.until(`document.body.innerText.includes("may have this already. T3 Code didn’t say.")`); await b.until(`!!(window.it=[...document.querySelectorAll("button")].find(e=>e.innerText.trim()==="Send again"))`); await b.js("it.click()"); await until(async () => f.sent().split("Rounder").length === 3); await until(async () => { const c = (await view()).comments[0]; return c.handed_at !== null && !c.maybe; }); await b.until(`!document.body.innerText.includes("Send again")`); expect((await view()).comments[0].maybe).toBeUndefined();
      // Or the person adds to it, as the page tells anyone who wants to change it.
      writeFileSync(join(f.at, "after"), ""); await say("Calmer", id); await until(async () => (await view()).comments.some((x: any) => x.maybe)); rmSync(join(f.at, "after")); await b.until(`!!(window.it=[...document.querySelectorAll("button")].find(e=>e.innerText.trim()==="Send again")?.parentElement)`); expect(await b.js(`[...it.querySelectorAll("button")].map(e=>e.innerText.trim()).join()`)).toBe("Send again,Choose another,Add to it,Take back");
      await b.js(`[...it.querySelectorAll("button")].find(e=>e.innerText.trim()==="Add to it").click()`); await b.until(`document.activeElement.tagName==="TEXTAREA"`); await b.type("And blue"); await b.key("Enter"); await until(() => f.sent().includes("And blue")); await until(async () => (await view()).comments.every((x: any) => !x.maybe)); expect(b.errs).toEqual([]); } finally { await b.end(); }
  }, 30_000);
  test("a service that is killed while it sends doesn't send it again", async () => {
    const { out, id } = await start(), p = claude(); kids.push(hook(p.pid, { tool_response: [{ type: "text", text: out.text }] })); await until(async () => (await one(id))?.via === "t3"); writeFileSync(join(f.at, "slow"), ""); await say("Rounder", id); await until(() => f.sent().includes("Rounder")); await s.kill(9); await s.up(); await Bun.sleep(1500);
    expect(f.sent().split("Rounder")).toHaveLength(2); expect(await one(id)).toMatchObject({ via: "t3", now: true, failed: null }); expect((await view()).comments[0].maybe).toBeTruthy();
  }, 30_000);
});
