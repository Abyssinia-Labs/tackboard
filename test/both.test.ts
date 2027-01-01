/** Phones and more than one Mac: whichever is awake answers, and a phone can't tell the difference. */
import { expect, test } from "bun:test";
import { random, toText } from "../src/wire/bytes";
import { PATIENCE } from "../src/wire/guest";
import { Agent } from "./helper";
import { type Home, Homes } from "./pair";
import { Phone } from "./phone";
import { until } from "./relay";

const two = (name: string, f: (h: Homes, a: Home, b: Home) => Promise<void>) => test.concurrent(name, async () => { const h = await Homes.up("Studio Mac", "MacBook Air"); try { await f(h, h.all[0]!, h.all[1]!); } finally { await h.end(); } }, 60_000);
const phone = async (h: Homes, m: Home, name = "iPhone") => { await m.post("phone-code"); let url = ""; await until(async () => (url = (await m.get("phones")).code?.url ?? ""), 5000); return Phone.with(h.r.at, url, { name }); };
const phones = async (m: Home): Promise<string[]> => (await m.get("phones")).phones.map((p: any) => p.name).sort();
const talks = (p: Phone, m: Home) => until(() => p.guest.line === "open" && p.hello?.name === m.name, 6000);
/** The same as from the other Mac, apart from what each of them counts for itself. */
/** What is the same on both Macs. When something last changed is each one's own. */
const plain = (d: any) => { const { seq: _, unsure: __, ...x } = d; return JSON.parse(JSON.stringify(x, (k, v) => (["mac", "now", "failed", "seen", "sign", "folder", "progress", "handed_at", "updated"].includes(k) ? undefined : v))); };
const joins = async (m: Home, task: string) => { const x = await new Agent(m.s.at).join(); await x.call("open", { dir: m.dir, design: "Order page", task }); return x; };
const REF = "loaf/order-page", BASKET = `${REF}/basket`;

two("whichever Mac is awake answers, with the same numbers for everything", async (h, a, b) => {
  // The other Mac has counted some things for itself already.
  await b.draw("Its own", "one"); await b.draw("Its own", "two"); await b.post("comment", { board: "loaf/its-own/one", el: "e2", text: "Mine" }); await b.a.call("open", { dir: b.repo("other"), design: "Else" });
  await a.draw(); const p = await phone(h, a); expect((await p.ask("design", { ref: REF })).comments).toEqual([]); await h.connect(); await until(async () => (await phones(b)).length === 1, 5000);
  const x = await joins(a, "Shop"); await a.post("comment", { board: BASKET, el: "e2", text: "Rounder", to: (await a.design()).sessions.find((s: any) => s.task === "Shop").id }); await a.post("send", { ids: [(await a.design()).comments[0].id] }); expect((await x.call("comments", {})).text).toContain("Rounder"); await x.call("answer", { comment: `${REF}#c1`, state: "asked", text: "How round?" });
  await a.a.call("write", { design: REF, board: "basket", base: 1, name: "Basket", width: 390, height: 600, html: (await a.html())!.replace("Rye", "Spelt") }); await h.level(); await talks(p, a);
  const from = plain(await p.ask("design", { ref: REF })), all = await p.ask("overview"), made = await p.ask("decided", { of: BASKET }), one = (await a.design()).comments[0]; expect(from.comments[0].id).toBeGreaterThan(2 ** 48); expect(one.id).toBeLessThan(100);
  await a.s.kill(15); await talks(p, b); const now = plain(await p.ask("design", { ref: REF })); expect(now).toEqual(from); expect((await p.ask("overview")).map((x: any) => x.designs.map((d: any) => d.id))).toEqual(all.map((x: any) => x.designs.map((d: any) => d.id))); expect(await p.ask("decided", { of: BASKET })).toEqual(made);
  // What is said now is about the same comment.
  await p.ask("reply", { id: now.comments[0].id, text: "Very round" }); expect((await b.design()).comments[0].msgs.at(-1).text).toBe("Very round"); expect((await b.get("design?ref=loaf/its-own")).comments[0].msgs).toHaveLength(1); const s = await p.ask("comment", { board: BASKET, el: "e4", text: "Bigger", once: toText(random(16)), to: now.sessions.find((s: any) => s.task === "Shop").id }); expect((await b.design()).comments.find((c: any) => c.n === s.n)).toMatchObject({ to_session: (await b.design()).sessions.find((s: any) => s.task === "Shop").id }); p.end();
});
two("both had phones before, and each phone opens designs from either Mac", async (h, a, b) => {
  await a.draw(); const p = await phone(h, a, "Hers"), q = await phone(h, b, "His"); await h.connect(); await until(async () => (await phones(a)).length === 2 && (await phones(b)).length === 2, 6000); await until(async () => [...h.r.groups.values()].filter(g => g.sockets.size >= 3).length === 2, 6000);
  await a.s.kill(15); await talks(p, b); await talks(q, b); expect((await q.ask("overview"))[0].name).toBe("Loaf"); await a.s.up(); await until(async () => (await b.macs()).macs[0].here, 8000); await b.s.kill(15); await talks(p, a); await talks(q, a); expect((await q.ask("design", { ref: REF })).boards).toHaveLength(1); p.end(); q.end();
});
two("a Mac that fell asleep with the line open is left for the other one", async (h, a, b) => {
  await a.draw(); const p = await phone(h, a); await h.connect(); await until(async () => (await phones(b)).length === 1, 5000); await talks(p, a); process.kill(a.s.proc.pid, "SIGSTOP");
  const at = Date.now(); void p.ask("overview").catch(() => {}); await until(() => p.guest.line === "open" && p.hello?.name === b.name, 2 * PATIENCE.answer + 4000); expect(Date.now() - at).toBeLessThan(2 * PATIENCE.answer + 3000); expect((await p.ask("overview"))[0].name).toBe("Loaf"); process.kill(a.s.proc.pid, "SIGCONT"); p.end();
});
two("a comment that both Macs were given is there once, and goes to one agent", async (h, a, b) => {
  await a.draw(); const p = await phone(h, a); await h.connect(); await until(async () => (await phones(b)).length === 1, 5000); const x = await joins(a, "Shop"), y = await joins(b, "Here"); await until(async () => (await a.design()).sessions.some((s: any) => s.task === "Here") && (await b.design()).sessions.some((s: any) => s.task === "Shop")); await h.level(); await talks(p, a);
  const who = Object.fromEntries((await p.ask("design", { ref: REF })).sessions.map((s: any) => [s.task, s.id])), say = { board: BASKET, el: "e2", text: "Rounder" }, once = toText(random(16)); await b.s.kill(9); await until(async () => !(await a.macs()).macs[0].here, 10_000);
  // One Mac hands it to its agent and falls asleep before anybody hears. The phone gives it to the other one, for an agent there.
  const c = await p.ask("comment", { ...say, once, to: who.Shop }); await p.ask("send", { design: REF, to: [[c.id, who.Shop]] }); expect((await x.call("comments", { wait_seconds: 5 })).text).toContain("Rounder"); await a.s.kill(9); await b.s.up(); await talks(p, b);
  const y2 = await joins(b, "Here"); void y; await p.guest.leave({ at: Date.now(), ref: REF, to: null, say: [{ ...say, once, to: who.Here }], send: [] }); expect((await y2.call("comments", { wait_seconds: 3 })).text).not.toContain("Rounder"); await a.s.up(); await h.level();
  for (const m of [a, b]) { const cs = (await m.design()).comments; expect(cs).toHaveLength(1); expect(cs[0].msgs).toHaveLength(1); expect(cs[0].state).toBe("working"); } expect((await y2.call("comments", { wait_seconds: 1 })).text).not.toContain("Rounder"); p.end();
});
two("a phone that is disconnected on one Mac is disconnected on both", async (h, a, b) => {
  await a.draw(); const p = await phone(h, a), q = await phone(h, a, "iPad"); await h.connect(); await until(async () => (await phones(b)).length === 2, 5000); await a.s.kill(15); await talks(p, b);
  const id = (await b.get("phones")).phones.find((x: any) => x.name === "iPhone").id; await b.post("phone-out", { id }); await until(() => p.guest.line === "out", 5000); expect(await phones(b)).toEqual(["iPad"]); await a.s.up(); await until(async () => (await phones(a)).join() === "iPad", 8000); await until(() => q.guest.line === "open", 6000); q.end(); p.end();
});
two("a Mac that is disconnected loses the phones, and they get new keys by themselves", async (h, a, b) => {
  await a.draw(); const p = await phone(h, a), q = await phone(h, b, "iPad"); await h.connect(); await until(async () => (await phones(a)).length === 2 && (await phones(b)).length === 2, 6000); await h.level(); const [other] = (await a.macs()).macs;
  await a.post("mac-out", { id: other.id }); await until(async () => !(await b.macs()).macs.length && !(await phones(b)).length, 6000); expect(await phones(a)).toEqual(["iPad", "iPhone"]);
  for (const x of [p, q]) { await talks(x, a); await until(() => x.gen === 1, 6000); expect((await x.ask("overview"))[0].name).toBe("Loaf"); }
  // A browser that only has the passkey knows nothing of the new key, and one that has the new key doesn't take the old one any more.
  const again = new Phone(h.r.at, q.me); await until(() => again.guest.line === "open", 6000); expect(again.gen).toBe(1); again.end(); q.end();
  // What it leaves for the night is locked with the new key.
  await a.s.kill(15); await until(() => p.guest.line === "away", 6000); await p.guest.leave({ at: Date.now(), ref: REF, to: null, say: [{ board: BASKET, el: "e2", text: "Good night", once: toText(random(16)), to: null }], send: [] }); await a.s.up(); await until(async () => (await a.design()).comments.some((c: any) => c.msgs[0].text === "Good night"), 6000); p.end();
});
two("what a phone left for one Mac arrives, and is on both", async (h, a, b) => {
  await a.draw(); const p = await phone(h, a); await h.connect(); await until(async () => (await phones(b)).length === 1, 5000); await joins(b, "Here"); await until(async () => (await a.design()).sessions.some((s: any) => s.task === "Here")); await talks(p, a); const to = (await p.ask("design", { ref: REF })).sessions.find((s: any) => s.task === "Here").id;
  await b.s.kill(15); await a.s.kill(15); await until(() => p.guest.line === "away", 6000); await p.guest.leave({ at: Date.now(), ref: REF, to: null, say: [{ board: BASKET, el: "e2", text: "Rounder", once: toText(random(16)), to }], send: [] }); p.end(); await b.s.up(); await a.s.up(); await h.level();
  for (const m of [a, b]) { await until(async () => (await m.design()).comments.length === 1, 6000); const d = await m.design(); expect(d.comments[0].state).toBe("sent"); expect(d.sessions.find((s: any) => s.id === d.comments[0].to_session).task).toBe("Here"); }
});
two("what a phone wrote about a board that only the sleeping Mac has waits on the other one, and is there by itself once that wakes up", async (h, a, b) => {
  await a.draw(); const p = await phone(h, a); await h.connect(); await until(async () => (await phones(b)).length === 1, 5000); await h.level(); await b.s.kill(15); await a.a.call("write", { design: REF, board: "map", name: "Map", width: 390, height: 600, html: "<main><h1>Map</h1></main>" });
  await talks(p, a); const on = (await p.ask("design", { ref: REF })).boards.find((x: any) => x.slug === "map").id; await a.s.kill(15); await b.s.up(); /* What it leaves is for the Mac it spoke to last. */ await talks(p, b); await b.s.kill(15); await until(() => p.guest.line === "away", 6000);
  await p.guest.leave({ at: Date.now(), ref: REF, to: null, say: [{ board: `${REF}/map`, on, el: "e2", text: "Wider", once: toText(random(16)), to: null }], send: [] }); await b.s.up(); await until(async () => (await b.get("phones")).unplaced.length === 1, 8000); expect((await b.design()).comments).toEqual([]);
  await a.s.up(); for (const m of [b, a]) await until(async () => (await m.design()).comments[0]?.msgs[0].text === "Wider", 8000); expect((await b.get("phones")).unplaced).toEqual([]); expect((await b.design()).comments).toHaveLength(1); p.end();
});
