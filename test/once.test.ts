/** A comment goes to one agent, once, on whichever Mac it works. With two real services, one of them asleep or without the relay. */
import { expect, test } from "bun:test";
import { Agent } from "./helper";
import { type Home, Homes } from "./pair";
import { until } from "./relay";

const two = (name: string, f: (h: Homes, a: Home, b: Home) => Promise<void>) => test.concurrent(name, async () => { const h = await Homes.up("Studio Mac", "MacBook Air"); try { await h.all[0]!.draw(); await h.connect(); await f(h, h.all[0]!, h.all[1]!); } finally { h.r.tamper = null; await h.end(); } }, 60_000);
/** What an agent gets when it waits, or "". */
const waits = (x: Agent, s = 5) => x.call("comments", { wait_seconds: s }).then(r => (/No comments/.test(r.text) ? "" : r.text));
const joins = async (m: Home, task: string) => { const x = await new Agent(m.s.at).join(); await x.call("open", { dir: m.dir, design: "Order page", task }); return x; };
const agent = async (m: Home, task: string): Promise<any> => { let s: any; await until(async () => (s = (await m.design()).sessions.find((s: any) => s.task === task))); return s; };
const write = async (m: Home, text: string, task: string) => { await m.post("comment", { board: "loaf/order-page/basket", el: "e2", text, to: (await agent(m, task)).id }); return one(m, text); };
const one = async (m: Home, text: string): Promise<any> => { let c: any; await until(async () => (c = (await m.design()).comments.find((c: any) => c.msgs[0].text === text))); return c; };
const send = async (m: Home, text: string, task: string) => { const c = await write(m, text, task); await m.post("send", { ids: [c.id] }); return c; };

two("written on one Mac, it goes to the agent on the other, and both see the answer", async (h, a, b) => {
  const x = await joins(a, "Shop"), got = waits(x); await until(async () => (await agent(b, "Shop")).now); expect((await agent(b, "Shop")).mac).toEqual({ name: "Studio Mac", on: true, ours: true });
  await send(b, "Rounder", "Shop"); expect(await got).toContain("The person, on MacBook Air: Rounder"); await until(async () => (await one(b, "Rounder")).handed_at !== null); await x.call("answer", { comment: "loaf/order-page#c1", state: "done", text: "Round now" }); await until(async () => (await one(b, "Rounder")).state === "done"); expect((await one(b, "Rounder")).msgs.at(-1).text).toBe("Round now");
});
two("one for an agent here goes out at once, also without the relay", async (h, a) => {
  await h.r.stop(); await until(async () => (await a.macs()).state !== "on"); const x = await joins(a, "Shop"), got = waits(x), at = Date.now(); await until(async () => (await agent(a, "Shop")).now); await send(a, "Rounder", "Shop"); expect(await got).toContain("Rounder"); expect(Date.now() - at).toBeLessThan(1500); h.r.up();
});
two("asleep, its comment waits, and once it is given to an agent here the other never gets it", async (h, a, b) => {
  const x = await joins(a, "Shop"), y = await joins(b, "Here"); await agent(b, "Shop"); await h.level(); await a.s.kill(15); await until(async () => !(await b.macs()).macs[0].here); const c = await send(b, "Rounder", "Shop"); expect((await agent(b, "Shop")).mac.on).toBe(false);
  const got = waits(y); await b.post("give", { id: c.id, to: (await agent(b, "Here")).id }); expect(await got).toContain("Rounder"); await a.s.up(); expect(await waits(x, 2)).toBe(""); await h.level(); expect(await waits(x, 0)).toBe("");
});
two("given away while the other Mac is without the relay, it asks before it hands it over", async (h, a, b) => {
  const x = await joins(a, "Shop"), y = await joins(b, "Here"); await agent(a, "Here"); await agent(b, "Shop"); const c = await send(a, "Rounder", "Shop"); await one(b, "Rounder"); await until(async () => (await one(b, "Rounder")).state === "sent"); await h.level();
  // The Studio Mac loses the relay, and doesn't hear what the other one does.
  await a.s.kill(15); await b.post("give", { id: (await one(b, "Rounder")).id, to: (await agent(b, "Here")).id }); expect(await waits(y)).toContain("Rounder"); await h.r.stop(); await a.s.up(); expect(await waits(x, 1)).toBe(""); expect((await a.design()).unsure).toEqual([c.id]);
  // The person can say that it goes there all the same. Then both have it, and the first one is told to leave it.
  const again = waits(x); await a.post("give-now", { id: c.id }); expect(await again).toContain("Rounder"); expect((await a.design()).unsure).toEqual([]); h.r.up(); await h.level(); await until(async () => (await one(a, "Rounder")).to_session === (await one(a, "Rounder")).to_session); const told = `${(await x.call("comments", {})).text} ${(await y.call("comments", {})).text}`; expect(told).toContain("to another agent. Leave it");
});
two("two agents ask at the same moment, and one gets it", async (h, a, b) => {
  for (let i = 0; i < 4; i++) {
    const x = await joins(a, `Shop ${i}`), y = await joins(b, `Here ${i}`); await agent(b, `Shop ${i}`); await agent(a, `Here ${i}`); const c = await send(a, `Rounder ${i}`, `Shop ${i}`); await until(async () => (await one(b, `Rounder ${i}`)).state === "sent"); await h.level();
    const to = (await agent(b, `Here ${i}`)).id, id = (await one(b, `Rounder ${i}`)).id, [first] = await Promise.all([waits(x, 2), b.post("give", { id, to })]), second = await waits(y, 2); void c;
    // It is with one of them. If the agent that had it first got it, it was told to leave it when the person gave it away.
    const left = (await x.call("comments", {})).text; expect(second).toContain(`Rounder ${i}`); if (first) expect(left + first).toContain("Leave it"); await h.level(); expect((await one(a, `Rounder ${i}`)).to_session).toBe((await agent(a, `Here ${i}`)).id);
  }
});
two("a comment that was taken back on one Mac stops the agent on the other", async (h, a, b) => {
  const x = await joins(a, "Shop"); await agent(b, "Shop"); const got = waits(x); await send(b, "Rounder", "Shop"); expect(await got).toContain("Rounder"); await until(async () => (await one(b, "Rounder")).handed_at !== null); await b.post("take-back", { id: (await one(b, "Rounder")).id }); await until(async () => /took back/.test((await x.call("comments", {})).text), 3000);
  // And what was decided on the other Mac isn't what this one takes back.
  await expect(a.post("undo", { design: "loaf/order-page" })).rejects.toThrow("nothing to undo"); expect((await a.design()).comments).toEqual([]);
});
