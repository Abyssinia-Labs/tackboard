/** Phones and the Mac apart: disconnected, asleep, or without the relay for a while. */
import { afterAll, afterEach, beforeAll, expect, setSystemTime, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Phones } from "../src/phones/phones";
import { Store } from "../src/store";
import { PATIENCE } from "../src/wire/guest";
import { Phone, Studio } from "./phone";
import { Relay, until } from "./relay";

let x: Studio; beforeAll(async () => { x = await Studio.up(); }); afterEach(() => x.clear()); afterAll(() => x.end());

test("disconnecting locks a phone out at once, and the last one ends the line", async () => {
  const one = await x.connect(), two = await x.connect({ name: "iPad" }), id = (await x.get("phones")).phones.find((p: any) => p.name === "iPhone").id; const late = one.ask("overview").then(() => "answered", () => "refused"); await x.post("phone-out", { id }); await until(() => one.guest.line === "out"); expect(["answered", "refused"]).toContain(await late);
  await expect(one.ask("overview")).rejects.toThrow(); one.open(); await until(() => one.guest.line === "out"); expect((await two.ask("overview")).length).toBe(1);
  await x.post("phone-out", { id: (await x.get("phones")).phones[0].id }); await until(() => two.guest.line === "out" && x.lines() === 0); expect((await x.get("phones")).state).toBe("off"); const calls = x.r.calls; await Bun.sleep(300); expect(x.r.calls).toBe(calls);
});
test("also when the relay can't be reached just then", async () => {
  const p = await x.connect(), id = (await x.get("phones")).phones[0].id, group = p.me.group; x.r.down = true; x.r.cut(); x.r.server.stop(true); await x.post("phone-out", { id }); await expect(p.ask("overview")).rejects.toThrow(); p.end(); x.r.up(); x.phones = [];
  const back = new Phone(x.r.at, p.me); x.phones.push(back); await until(() => back.guest.line !== "calling"); await expect(back.ask("overview")).rejects.toThrow(); // It may still be in the group there. The Mac no longer knows it.
  await until(() => !x.r.groups.get(group)?.db.query("select 1 from sqlite_master").get(), 12_000);
}, 15_000);
test("the same phone again takes its own place", async () => { const p = await x.connect(); await x.connect({ was: p.me.me }); expect((await x.get("phones")).phones).toHaveLength(1); await until(() => p.guest.line === "out"); });
test("a relay that lost everything gets the group back from the Mac", async () => { const p = await x.connect(); x.r.groups.clear(); for (const g of x.r.groups.values()) g.sockets.clear(); x.r.server.stop(true); x.r.up(); await until(async () => (await x.get("phones")).state === "on", 6000); p.end(); const back = new Phone(x.r.at, p.me); x.phones.push(back); await until(() => back.guest.line === "open", 6000); }, 15_000);

test("a sleeping Mac: the phone finds out, leaves its comments, and the agent has them once when it wakes", async () => {
  const p = await x.connect(), at = x.at, v = await p.ask("design", { ref: at }), to = v.sessions[0].id, open = await p.ask("comment", { board: `${at}/basket`, el: "e1", text: "Written before it slept" }); PATIENCE.answer = 300; PATIENCE.hello = 600;
  try {
    process.kill(x.s.proc.pid, "SIGSTOP"); await Bun.sleep(100); await expect(p.ask("overview")).rejects.toThrow("answering"); await until(() => p.guest.line === "away"); expect(p.guest.since).toBeWithin(Date.now() - 10_000, Date.now() + 1);
    await p.guest.leave({ at: Date.now(), ref: at, to, say: [{ board: `${at}/basket`, el: "e1", text: "Left while it slept" }, { board: `${at}/basket`, el: "e999", rect: { x: 1, y: 2, w: 30, h: 40 }, text: "About something that is gone" }, { board: `${at}/gone`, el: "e1", text: "On a board that is gone" }], send: [[open.id, to]] });
  } finally { process.kill(x.s.proc.pid, "SIGCONT"); PATIENCE.answer = 5000; PATIENCE.hello = 8000; }
  let said = ""; await until(async () => (said += (await x.a.call("comments", {})).text).includes("Left while it slept")); for (const x of ["Written before it slept", "Left while it slept", "About something that is gone", "On a board that is gone"]) expect(said.split(x)).toHaveLength(2);
  await until(() => p.guest.line === "open", 9000); await until(() => [...x.r.groups.values()].every(g => !g.db.query("select 1 from sqlite_master where name='mail'").get() || !g.db.query("select 1 from mail").get()));
}, 20_000);
test("a code is over after five minutes on the Mac's own clock, whatever the relay thinks", async () => {
  const home = mkdtempSync(join(tmpdir(), "tackboard-code-")), store = new Store(home), r = new Relay(), mac = new Phones({ store, ask: async () => { throw new Error(); }, name: () => "Studio Mac", watch: () => () => {}, changed() {} }, r.at);
  try {
    mac.start(); const url = async () => { await mac.invite(); let u: string | null = null; await until(() => (u = mac.view().code?.url ?? null)); return u!; }, late = await url();
    setSystemTime(Date.now() + 5 * 60_000 + 1000); r.ahead = -6 * 60_000; await expect(Promise.race([Phone.with(r.at, late), Bun.sleep(600).then(() => { throw new Error("no answer"); })])).rejects.toThrow("no answer"); expect(mac.book.any).toBe(false);
    r.ahead = 0; const p = await Phone.with(r.at, await url()); expect(mac.book.any).toBe(true); p.end();
  } finally { setSystemTime(); mac.stop(); await r.stop(); store.close(); rmSync(home, { recursive: true, force: true }); }
});
