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
import { Agent, Service } from "./helper";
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
    f.open(process.pid); process.env.TACKBOARD_T3 = "/nowhere/t3"; expect((await t3.look(THREAD)).is).toBe("failed"); expect((await t3.send(THREAD, "x")).is).toBe("refused");
  });
  test("only an agent that its server started itself is in the thread, and only a thread's name is taken for one", () => {
    const at = "Fri Jan  1 16:25:42 2027", me = `${process.pid} ${at}`, since = Date.parse(at); expect(t3.own(THREAD, me)).toEqual({ thread: THREAD, since }); expect(t3.own(THREAD, ` ${process.pid}  ${at}    `)).toEqual({ thread: THREAD, since }); expect(t3.own(THREAD, `${process.ppid} ${at}`)).toBeNull(); expect(t3.own(null, me)).toBeNull();
    for (const bad of ["--fresh-and-more", "-", "a b c d e f g h", "$(touch x)12345", "../../../../etc", "x".repeat(700), `${THREAD}\n--fresh`]) expect(t3.own(bad, me)).toBeNull(); const child = `thread:delegated-task:command%3Amcp%3A${THREAD}%3Adelegate-task%3A${OTHER}`; expect(t3.own(child, me)?.thread).toBe(child);
    for (const gone of [null, "", "  ", String(process.pid), `${process.pid} soon`]) expect(t3.own(THREAD, gone)).toBeUndefined(); // Nobody can say, so nothing changes.
    f.open(null); expect(t3.own(THREAD, me)).toBeUndefined(); f.open(process.pid); process.env.TACKBOARD_T3 = "/nowhere/t3"; expect(t3.own(THREAD, me)).toBeNull();
  });
  test("what is said goes in whole, and is never a part of the command", async () => { f.is(); const text = `--fresh\n"Quotes", $(touch ${f.at}/ran) and \`this\`\n${"long ".repeat(50_000)}end`; expect(await t3.send(THREAD, text)).toEqual({ is: "sent" }); expect(f.sent()).toBe(`== ${THREAD}\n${text}\n`); expect(existsSync(join(f.at, "ran"))).toBe(false); });
});

describe("who gets it, and when", () => {
  class Fake extends T3 { at: Look = { is: "idle" }; up = true; sent: string[] = []; looks = 0; why: "refused" | "unsure" | null = null; slow = 0; late = 0; override get open() { return this.up; } override async look() { this.looks++; const was = this.at; await Bun.sleep(this.late || 1); return this.up ? was : { is: "closed" as const }; } override async send(_: string, text: string) { if (this.slow) await Bun.sleep(this.slow); if (this.why === "refused") return { is: "refused" as const, why: "No." }; this.sent.push(text); return this.why ? { is: "unsure" as const, why: "No." } : { is: "sent" as const }; } }
  let dir: string, s: Store, d: Design, b: Board, one: Session, two: Session, t3: Fake, v: Deliver; const EVERY = 30, SOON = 1500, IN = (since = 1000, thread = THREAD) => ({ thread, since });
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "tackboard-t3-")); s = new Store(dir); d = await s.tx(() => s.design(s.project("/k", "Shop").id, "Checkout")); [one, two] = await s.tx(() => [s.session("claude", "one", "/k", "First"), s.session("claude", "two", "/k", "Second")]);
    await s.tx(() => s.write(d, { board: "pay", name: "Pay", html: '<button data-id="a">A</button>' }, one.id)); b = s.resolve("shop/checkout/pay").board!; t3 = new Fake(); v = new Deliver(s, "true", t3, EVERY, SOON); await v.inThread(one.id, IN());
  });
  afterEach(() => { v.stop(); s.close(); rmSync(dir, { recursive: true, force: true }); });
  const say = async (text = "Quieter", to = one.id) => { const c = await s.tx(() => s.comment(d, b, { el: "a", text, to, state: "waiting" })); await s.tx(() => s.send([c.id])); return c.id; };
  const now = (id: number) => s.get<any>("select * from comment where id=?", id)!, has = (id: number) => now(id).handed_at !== null, its = (x = one) => s.get<Session>("select * from session where id=?", x.id)!, who = (x = one): Who => ({ ...s.view(d).sessions.find(q => q.id === x.id)!, now: v.now(x), failed: v.failed.get(x.id) ?? null, ...v.by(x), mac: null });
  const calm = async (ms = 250) => { await Bun.sleep(ms); };

  test("between two turns it goes to the thread, also while its hook still waits, and only once", async () => {
    expect(await v.stopped(one.id)).toBe(true); expect(its().ended).toBeNull(); expect(reachOf(who())).toBe("now"); const c = await say(); await until(() => has(c)); expect(t3.sent).toHaveLength(1); expect(t3.sent[0]).toContain("Quieter"); await calm(); expect(t3.sent).toHaveLength(1);
    let heard: string | null | undefined; void v.wait(one.id, 60_000).then(x => (heard = x)); const e = await say("Louder"); await until(() => has(e)); expect(t3.sent).toHaveLength(2); expect(t3.sent[1]).not.toContain("Quieter"); expect(heard).toBeUndefined();
  });
  test("in the middle of a turn its hook has it, and without one it waits for the end", async () => {
    t3.at = { is: "busy" }; const heard = v.wait(one.id, 60_000), c = await say(); expect(await heard).toContain("Quieter"); expect(has(c)).toBe(true); expect(t3.sent).toEqual([]);
    const e = await say("Louder"); await until(() => v.by(one).held === "busy"); await calm(); expect(has(e)).toBe(false); expect(fateOf(now(e), who()).says).toContain("when it’s done"); expect(v.reminder(one.id)).toContain("A comment is waiting for you");
    t3.at = { is: "idle" }; await until(() => has(e)); expect(t3.sent).toHaveLength(1); expect(v.by(one).held).toBeNull();
  });
  test("nothing is ever sent while it waits for an answer, and the page says what it waits for", async () => {
    t3.at = { is: "asks" }; const c = await say(); await until(() => v.by(one).held === "asks"); await until(() => t3.looks > 3); expect(t3.sent).toEqual([]); expect(has(c)).toBe(false); expect(fateOf(now(c), who())).toEqual({ stuck: true, says: "gets this once you’ve answered it in T3 Code." }); expect(reachLine({ sessions: [who()] }, one.id)).toContain("waits for your answer"); expect(crewOf([who()])[0]!.reach).toBe("Waits for your answer in T3 Code");
    t3.at = { is: "idle" }; await until(() => has(c)); expect(t3.sent).toHaveLength(1);
  });
  test("with T3 Code closed the comment stays, and goes out once it is open again", async () => {
    t3.up = false; expect(v.now(one)).toBe(false); expect(reachOf(who())).toBe("failed"); const c = await say(); await calm(); expect(t3.sent).toEqual([]); expect(has(c)).toBe(false); expect(fateOf(now(c), who())).toEqual({ stuck: true, says: "gets this when T3 Code is open again." }); expect(crewLine(crewOf([{ ...who(), seen: Date.now() - 36e5 }]))!.when).toBe("T3 Code is closed");
    t3.up = true; await until(() => has(c)); expect(t3.sent).toHaveLength(1); expect(reachOf(who())).toBe("now");
  });
  test("a refusal shows as one and isn't tried again by itself, so nothing arrives twice", async () => {
    t3.why = "refused"; const c = await say(); await until(() => v.failed.has(one.id)); await calm(); expect(reachOf(who())).toBe("failed"); expect(has(c)).toBe(false); t3.why = null; await calm(); expect(t3.sent).toEqual([]); expect(v.reminder(one.id)).toContain("waiting for you");
    await v.inThread(one.id, IN()); expect(v.failed.has(one.id)).toBe(false); // It called, so it can be reached.
    v.failed.clear(); t3.at = { is: "failed", why: "Something else" }; await say("Louder"); await until(() => v.failed.get(one.id) === "Something else"); expect(t3.sent).toEqual([]);
  });
  test("an archived thread is closed", async () => { t3.at = { is: "gone" }; const c = await say(); await until(() => its().ended !== null); expect(s.threadOf(one.id)).toBeNull(); expect(reachOf(who())).toBe("gone"); expect(has(c)).toBe(false); expect(t3.sent).toEqual([]); });
  test("what its hook took just before its program was stopped goes out again, once. What it had for a while doesn't", async () => {
    t3.at = { is: "busy" }; const heard = v.wait(one.id, 60_000), c = await say(); await heard; expect(has(c)).toBe(true); t3.at = { is: "idle" }; await v.stopped(one.id); await until(() => t3.sent.length === 1); expect(t3.sent[0]).toContain("Quieter"); await until(() => has(c)); await v.stopped(one.id); await calm(); expect(t3.sent).toHaveLength(1);
    t3.at = { is: "busy" }; const again = v.wait(one.id, 60_000), e = await say("Louder"); await again; const real = Date.now; try { Date.now = () => real() + 60_000; t3.at = { is: "idle" }; await v.stopped(one.id); await calm(); } finally { Date.now = real; } expect(has(e)).toBe(true); expect(t3.sent).toHaveLength(1);
    t3.at = { is: "busy" }; const last = v.wait(one.id, 60_000), g = await say("Wider"); await last; await s.tx(() => s.answer(now(g), one.id, { state: "done", text: "Done." })); t3.at = { is: "idle" }; await v.stopped(one.id); await calm(); expect(now(g).state).toBe("done"); expect(t3.sent).toHaveLength(1); // It did read it.
  });
  test("a thread is its newest agent's, and one that is in none any more is as it always was", async () => {
    await v.inThread(two.id, IN(2000)); expect([s.threadOf(one.id), s.threadOf(two.id)]).toEqual([null, THREAD]); expect(its().ended).not.toBeNull(); expect(reachOf(who())).toBe("gone"); const c = await say("Quieter", two.id); await until(() => has(c)); expect(t3.sent).toHaveLength(1);
    await v.inThread(two.id, IN(2000, OTHER)); expect(s.threadOf(two.id)).toBe(OTHER); expect(s.all("select * from thread")).toHaveLength(1); await v.inThread(two.id, null); expect(s.threadOf(two.id)).toBeNull(); expect(await v.stopped(two.id)).toBe(false); const e = await say("Louder", two.id); await calm(); expect(has(e)).toBe(false); expect(t3.sent).toHaveLength(1);
  });
  test("a thread that nobody was in for two days isn't offered, and gets nothing by itself", async () => {
    const c = await (async () => { t3.up = false; const id = await say(); await until(() => v.by(one).held === "closed"); return id; })(), real = Date.now; try { Date.now = () => real() + 2 * DAY + 1; expect(reachOf(who())).toBe("gone"); t3.up = true; await calm(); } finally { Date.now = real; } expect(t3.sent).toEqual([]); expect(has(c)).toBe(false);
  });
  test("that it is to leave something isn't worth a turn of its own", async () => { const c = await say(); await until(() => has(c)); await s.tx(() => s.giveTo(now(c), two.id)); await calm(); expect(t3.sent).toHaveLength(1); expect(v.reminder(one.id)).toContain("gave "); });
  test("several comments at once are one message, and one that is changed while it goes out arrives too", async () => {
    const ids = await Promise.all(["One", "Two"].map(t => s.tx(() => s.comment(d, b, { el: "a", text: t, to: one.id, state: "waiting" })))); await s.tx(() => s.send(ids.map(c => c.id))); await until(() => has(ids[1]!.id)); expect(t3.sent).toHaveLength(1); expect(t3.sent[0]).toContain("2 comments");
    t3.slow = 150; const c = await say("Three"); await until(() => s.all("select * from going").length === 1); await s.tx(() => s.reply(now(c.valueOf()), "And four")); await until(() => has(c)); await calm(400); expect(t3.sent).toHaveLength(3); expect(t3.sent[1]).not.toContain("And four"); expect(t3.sent[2]).toContain("And four"); expect(s.all("select * from going")).toEqual([]);
  });
  test("what waits while the thread is asked is asked about again when another Mac took long to say so", async () => {
    let n = 0; v.may = async (cs, ps) => { if (!n++) { await Bun.sleep(3100); t3.at = { is: "asks" }; } return [cs, ps]; }; const c = await say(); await until(() => v.by(one).held === "asks"); expect(t3.sent).toEqual([]); expect(has(c)).toBe(false); t3.at = { is: "idle" }; await until(() => has(c)); expect(t3.sent).toHaveLength(1);
  });
  // What went wrong in a review before this was merged.
  test("while it asks, its hook isn't given anything either", async () => { t3.at = { is: "asks" }; let heard: string | null | undefined; void v.wait(one.id, 60_000).then(x => (heard = x)); const c = await say(); await until(() => t3.looks > 3); expect(heard).toBeUndefined(); expect(has(c)).toBe(false); t3.at = { is: "idle" }; await until(() => has(c)); expect(t3.sent).toHaveLength(1); });
  test("what a thread did a while ago isn't what it does now", async () => { t3.late = 3100; const c = await say(); await until(() => t3.looks === 1); t3.at = { is: "asks" }; await Bun.sleep(3200); expect(t3.sent).toEqual([]); expect(has(c)).toBe(false); t3.late = 0; await until(() => v.by(one).held === "asks"); expect(t3.sent).toEqual([]); }, 15_000);
  test("a thread that goes to a newer agent meanwhile gets nothing of the one before", async () => {
    t3.late = 200; const c = await say(); await until(() => t3.looks === 1); await v.inThread(two.id, IN(2000)); await calm(500); expect(t3.sent).toEqual([]); expect(has(c)).toBe(false); expect(s.all("select * from going")).toEqual([]);
  });
  test("a hook of an earlier program that comes late changes nothing, and one that waited for it leaves", async () => {
    let heard: string | null | undefined; void v.wait(one.id, 60_000).then(x => (heard = x)); await v.inThread(two.id, IN(2000)); await until(() => heard === null); await v.inThread(one.id, IN(1000)); expect([s.threadOf(one.id), s.threadOf(two.id)]).toEqual([null, THREAD]); expect(its(two).ended).toBeNull();
    t3.at = { is: "busy" }; const took = v.wait(two.id, 60_000), c = await say("Quieter", two.id); await took; expect(await v.stopped(two.id, IN(1500))).toBe(true); await calm(); expect(has(c)).toBe(true);
  });
  test("what T3 Code may have isn't sent again by itself, also after a restart, and its agent is told when it calls", async () => {
    t3.why = "unsure"; const c = await say(); await until(() => v.failed.has(one.id)); t3.why = null; expect(t3.sent).toHaveLength(1); const e = await say("Louder"); await until(() => has(e)); expect(t3.sent[1]).not.toContain("Quieter"); expect(has(c)).toBe(false);
    v.stop(); s.close(); s = new Store(dir); d = s.resolve("shop/checkout").design; v = new Deliver(s, "true", t3, EVERY, SOON); await calm(); expect(t3.sent).toHaveLength(2); expect(reachOf(who())).toBe("failed"); expect(v.reminder(one.id)).toContain("A comment is waiting for you");
    await v.inThread(one.id, IN(3000)); await s.tx(() => s.reply(now(c), "And bolder")); await until(() => has(c)); expect(t3.sent).toHaveLength(3); expect(t3.sent[2]).toContain("And bolder"); // Something new is said, so it goes out.
  });
  test("a crash while it is sent, or a disk that is full right after, sends nothing twice", async () => {
    t3.slow = 300; const c = await say(); await until(() => s.all("select * from going").length === 1); v.stop(); v = new Deliver(s, "true", t3, EVERY, SOON); const x = new Deliver(s, "true", t3, EVERY, SOON); await calm(600); x.stop(); expect(t3.sent).toHaveLength(1); void c;
    t3.slow = 0; const tx = s.tx.bind(s), e = await s.tx(() => s.comment(d, b, { el: "a", text: "Louder", to: one.id, state: "waiting" })); t3.slow = 200; await s.tx(() => s.send([e.id])); await until(() => s.all<any>("select * from going where id=?", e.id).length === 1); s.tx = (() => Promise.reject(new Error("The disk is full."))) as typeof s.tx; const n = t3.sent.length; await until(() => t3.sent.length > n && v.failed.has(one.id)); s.tx = tx; await calm(); expect(t3.sent.filter(x => x.includes("Louder"))).toHaveLength(1); expect(has(e.id)).toBe(false);
  });
  test("a hook that leaves while another Mac is asked, or while it is written down, had nothing", async () => {
    t3.at = { is: "busy" }; const stop = new AbortController(); let n = 0; v.may = async (cs, ps) => { if (!n++) stop.abort(); return [cs, ps]; }; const heard = v.wait(one.id, 60_000, stop.signal), c = await say(); expect(await heard).toBeNull(); await until(() => v.by(one).held === "busy"); expect(has(c)).toBe(false); t3.at = { is: "idle" }; await until(() => has(c)); expect(t3.sent).toHaveLength(1);
    t3.at = { is: "busy" }; const later = new AbortController(), tx = s.tx.bind(s), second = v.wait(one.id, 60_000, later.signal); await calm(50); const e = await s.tx(() => s.comment(d, b, { el: "a", text: "Louder", to: one.id, state: "waiting" })); await s.tx(() => s.send([e.id])); s.tx = (f => { later.abort(); s.tx = tx; return tx(f); }) as typeof s.tx; expect(await second).toBeNull(); await until(() => !has(e.id) && v.by(one).held === "busy"); t3.at = { is: "idle" }; await until(() => has(e.id)); expect(t3.sent).toHaveLength(2);
  });
  test("an agent that is killed right after its hook took something, without a word, gets it again", async () => {
    t3.at = { is: "busy" }; let up = true; const heard = v.wait(one.id, 60_000, undefined, undefined, () => up), c = await say(); await heard; expect(has(c)).toBe(true); up = false; t3.at = { is: "idle" }; await until(() => t3.sent.length === 1); await until(() => has(c)); await calm(SOON); expect(t3.sent).toHaveLength(1);
  });
  test("what was said since a hook took something isn't taken back with it", async () => {
    t3.at = { is: "busy" }; const heard = v.wait(one.id, 60_000), c = await say(); await heard; t3.at = { is: "idle" }; await s.tx(() => s.reply(now(c), "And bolder")); await until(() => t3.sent.length === 1); await until(() => has(c)); await v.stopped(one.id); await calm(); expect(t3.sent).toHaveLength(1);
  });
  test("that something was taken back never starts a turn, also when that is all that is left", async () => {
    const c = await say(); await until(() => has(c)); t3.late = 200; const e = await say("Louder"); await until(() => t3.looks === 2); await s.tx(() => { s.takeBack(now(c)); s.takeBack(now(e)); }); await calm(600); expect(t3.sent).toHaveLength(1); expect(v.reminder(one.id)).toContain("took back");
  });
  test("one that comes back after weeks can be reached from its first call on", async () => {
    await s.tx(() => s.run("update session set seen=? where id=?", Date.now() - 14 * DAY, one.id)); (s as any).seenAt.clear(); expect(reachOf(who())).toBe("gone"); const made = await s.tx(() => s.session("claude", null, "/k")); expect(await s.tx(() => s.bindSession(made.id, "one"))).toBe(one.id); expect(reachOf(who())).toBe("now");
  });
  test("a hook whose agent was killed gets nothing", async () => { const p = Bun.spawn(["sleep", "60"]), runs = () => { try { process.kill(p.pid, 0); return true; } catch { return false; } }, heard = v.wait(two.id, 60_000, undefined, undefined, runs); p.kill(9); await p.exited; const c = await say("Quieter", two.id); expect(await heard).toBeNull(); await calm(); expect(has(c)).toBe(false); });
  test("the page says where it goes, and doesn't say that somebody is there who isn't", () => {
    const w = (x: Partial<Who> = {}): Who => ({ id: 1, harness: "claude", task: null, folder: null, ended: false, seen: Date.now() - 36e5, now: true, failed: null, via: "t3", held: null, ...x }); const [m] = crewOf([w()]); expect(m).toMatchObject({ here: false, lost: false, reach: "Gets a comment in T3 Code" }); expect(crewLine([m!])!.when).toBe("1 h ago");
    expect(crewOf([w({ seen: Date.now() })])[0]!.here).toBe(true); expect(reachOf(w({ seen: Date.now() - 2 * DAY }))).toBe("gone"); for (const held of ["busy", "asks", null] satisfies (Held | null)[]) expect(reachOf(w({ held }))).toBe("now"); expect(crewOf([w({ via: null })])[0]).toMatchObject({ here: true, reach: "Gets a comment at once" });
    expect([w(), w({ held: "busy" }), w({ held: "asks" }), w({ held: "closed", now: false }), w({ via: null }), w({ failed: "No", now: false })].map(s => reachIn(s, reachOf(s), GETS))).toEqual(["Gets it in T3 Code", "Gets it in T3 Code", "Waits for your answer in T3 Code", "Gets it when T3 Code is open", "Gets it now", "Couldn’t be reached last time"]);
  });
});

test("the other Mac sees such an agent as one it can send to, and never learns its thread", async () => {
  const a = new Mac("Studio"), b = new Mac("Air"), t3 = new (class extends T3 { up = true; override get open() { return this.up; } })(), v = new Deliver(a.store, "true", t3);
  try {
    const by = await a.agent(); await a.repo(); const d = await a.design("Order page"); await a.write(d, "Basket", "<h1>Loaf</h1>", by.id); await b.repo(); await a.begin(); await b.begin(); await v.inThread(by.id, { thread: THREAD, since: 1 }); await v.stopped(by.id); await meet(a, b);
    const on = (m: Mac, takes: (id: number) => boolean, one?: (id: number) => ReturnType<Deliver["by"]>) => { const links = new Map<string, any>(), r = new Reach({ store: m.store, shared: m.shared, links, afar: (id: number) => !!m.store.get("select 1 from afar where session_id=?", id), host: { takes, failed: () => null, by: one, changed() {} } } as unknown as Macs); return { r, links }; };
    const there = b.store.get<{ id: number; ended: number | null }>("select s.id, s.ended from session s join afar on afar.session_id=s.id")!, far = on(b, () => false); far.links.set("Studio", { talk: {} }); expect(there.ended).toBeNull();
    const hears = () => { far.r.heard("Studio", JSON.parse(JSON.stringify((near.r as any).own()))); return far.r.of(there.id); }, near = on(a, id => v.now({ id, harness: "claude" }), id => v.by({ id })); expect(hears()).toMatchObject({ now: true, failed: null, via: "t3", held: null }); t3.up = false; expect(hears()).toMatchObject({ now: false, via: "t3", held: "closed" });
    const gid = a.store.get<{ gid: string }>("select gid from gid where kind='session' and id=?", String(by.id))!.gid; far.r.heard("Studio", { [gid]: [true, Date.now(), null] }); expect(far.r.of(there.id)).toMatchObject({ now: true, via: null, held: null }); // An older Tackboard says less.
    far.r.heard("Studio", { [gid]: [true, Date.now(), null, "t3", "<b>"] }); expect(far.r.of(there.id)).toMatchObject({ via: "t3", held: null }); expect(b.store.all("select * from thread")).toEqual([]); expect(JSON.stringify([a.store.all("select * from part"), b.store.all("select * from part")])).not.toContain(THREAD);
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
  const claude = () => { const p = Bun.spawn(["sleep", "600"], { stdin: "ignore", stdout: "ignore", stderr: "ignore" }); kids.push(p); return p; };

  test("T3 Code ends its program, a comment goes to the thread, and the next program answers as the same agent", async () => {
    const { a, out, id } = await start(), p = claude(); kids.push(hook(p.pid, { tool_response: [{ type: "text", text: out.text }] })); await until(async () => (await one(id))?.via === "t3");
    const end = hook(p.pid, { hook_event_name: "SessionEnd", reason: "other" }); await end.exited; p.kill(9); await p.exited; await fetch(`${s.at}/mcp`, { method: "DELETE", headers: { "mcp-session-id": a.sid } }); expect(await one(id)).toMatchObject({ ended: false, now: true, via: "t3" });
    const n = await say("Rounder", id); await until(() => f.sent().includes("Rounder")); expect(f.sent()).toStartWith(`== ${THREAD}\nA comment from Tackboard`); await until(async () => (await view()).comments[0].handed_at !== null);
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
    const { out, id } = await start(), p = claude(), other = await new Agent(s.at).join(), said = (await other.call("read", { board: "loaf/menu/first" })).text, theirs = Number(/session s(\d+) /.exec(said)![1]); kids.push(hook(p.pid, { tool_response: [{ type: "text", text: out.text }] })); await until(async () => (await one(id))?.via === "t3"); expect(known(theirs)).toBe(true);
    for (const words of [`[tackboard session s${theirs}]`, `[tackboard session s${theirs} 0123456789ab]`]) { const h = hook(p.pid, { tool_name: "mcp__tackboard__canvas_read", tool_response: [{ type: "text", text: `<p>${words}</p>` }] }); kids.push(h); await Bun.sleep(300); } expect(known(theirs)).toBe(true); expect((await one(id)).via).toBe("t3");
  }, 20_000);
  test("a connection joins only once nothing of it is under way", async () => {
    const { a, out, id } = await start(), p = claude(); await hook(p.pid, { hook_event_name: "SessionEnd", reason: "other" }).exited; kids.push(hook(p.pid, { tool_response: [{ type: "text", text: out.text }] })); await until(async () => (await one(id))?.via === "t3");
    const next = await new Agent(s.at).join(), read = await next.call("read", { board: "loaf/menu/first" }), theirs = Number(/session s(\d+) /.exec(read.text)![1]), waits = next.call("comments", { wait_seconds: 2 }); await Bun.sleep(150); kids.push(hook(p.pid, { tool_name: "mcp__tackboard__canvas_read", tool_response: [{ type: "text", text: read.text }] })); await Bun.sleep(700); expect(known(theirs)).toBe(true); expect((await waits).text).toContain("No comments"); await until(() => !known(theirs)); expect((await one(id)).via).toBe("t3"); void a;
  }, 20_000);
  test("an agent that is killed while its hook lives on loses nothing, and a hook that can't say who started it changes nothing", async () => {
    const { out, id } = await start(), p = claude(); kids.push(hook(p.pid, { tool_response: [{ type: "text", text: out.text }] })); await until(async () => (await one(id))?.via === "t3"); p.kill(9); await p.exited; f.is({ status: "running", activeRunId: "run:1" });
    await say("Rounder", id); await until(async () => (await one(id)).held === "busy"); expect((await view()).comments[0].handed_at).toBeNull(); kids.push(hook(p.pid, { tool_name: "mcp__tackboard__canvas_read" })); await Bun.sleep(300); expect((await one(id)).via).toBe("t3"); f.is(); await until(() => f.sent().includes("Rounder"), 15_000);
  }, 30_000);
  test("a service that is killed while it sends doesn't send it again", async () => {
    const { out, id } = await start(), p = claude(); kids.push(hook(p.pid, { tool_response: [{ type: "text", text: out.text }] })); await until(async () => (await one(id))?.via === "t3"); writeFileSync(join(f.at, "slow"), ""); await say("Rounder", id); await until(() => f.sent().includes("Rounder")); await s.kill(9); await s.up(); await Bun.sleep(1500);
    expect(f.sent().split("Rounder")).toHaveLength(2); expect(await one(id)).toMatchObject({ via: "t3", now: false }); expect(JSON.stringify((await one(id)).failed)).not.toContain(THREAD);
  }, 30_000);
});
