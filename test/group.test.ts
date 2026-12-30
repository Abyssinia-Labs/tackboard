/** The relay by itself: who gets in, who reaches whom, what it keeps, and where it stops. */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { fromText, join, random, sha256, toText, utf8 } from "../src/wire/bytes";
import { CLOSED, KIND, LIMITS, credentials, frame } from "../src/wire/relay";
import { counted, standsFor } from "../relay/meter";
import { Plain, Relay, until } from "./relay";

let r: Relay, group = ""; beforeEach(() => { r = new Relay(); group = toText(random(16)); }); afterEach(() => r.stop());
const device = async () => { const id = toText(random(16)), key = toText(random(32)); return { id, key, hash: toText(await sha256(fromText(key)!)) }; }; type Device = Awaited<ReturnType<typeof device>>;
const enter = (d: Device, create = false) => Plain.in(r.at, group, credentials(d.id, d.key, create));
const live = (to: string, s: string) => frame(KIND.live, fromText(to)!, utf8(s)), mail = (to: string, s: string, id = random(16)) => frame(KIND.mail, fromText(to)!, join(id, utf8(s)));
const text = (b: Uint8Array | undefined, from = 18) => Buffer.from(b!.subarray(from)).toString();
/** A group with a Mac and two phones in it. */
const set = async () => { const mac = await device(), one = await device(), two = await device(), m = await enter(mac, true); m.say({ t: "members", all: [one, two].map(({ id, hash }) => ({ id, hash })) }); await until(() => r.of(group).db.query("select count(*) n from member").get() && (r.of(group).db.query("select count(*) n from member").get() as any).n === 3); return { mac, one, two, m }; };

test("a group is only made when somebody means to, and only who is in it gets in", async () => {
  const a = await device(), other = await device();
  expect((await enter(a)).closed).toBe(CLOSED.ended); expect(r.of(group).db.query("select count(*) n from sqlite_master").get()).toEqual({ n: 0 }); // Asking leaves nothing behind.
  const m = await enter(a, true); expect(m.closed).toBeNull();
  expect((await enter(other)).closed).toBe(CLOSED.out); expect((await enter(other, true)).closed).toBe(CLOSED.out); expect((await enter({ ...a, key: other.key })).closed).toBe(CLOSED.out);
  for (const p of [["tackboard.9", "in.x.y"], ["tackboard.1", "in.x.y"], ["tackboard.1", `in.${a.id}`], ["tackboard.1", `in.${a.id}.${a.key}`, "more"]]) expect([CLOSED.old, CLOSED.bad]).toContain((await Plain.in(r.at, group, p)).closed as never);
});
test("phones reach the Mac and it reaches them, but they never reach each other", async () => {
  const { one, two, m } = await set(), a = await enter(one), b = await enter(two); await until(() => m.heard("came").length === 2);
  expect(a.said[0]).toMatchObject({ t: "welcome", v: 1, lines: [{ line: m.line }], away: {} }); expect(JSON.stringify(a.said)).not.toContain(two.id); expect(JSON.stringify(b.said)).not.toContain(one.id);
  a.ws.send(live(m.line, "hello")); await until(() => m.got.length); expect(toText(m.got[0]!.subarray(2, 18))).toBe(a.line); expect(text(m.got[0])).toBe("hello");
  m.ws.send(live(b.line, "you")); await until(() => b.got.length); expect(text(b.got[0])).toBe("you");
  a.ws.send(live(b.line, "psst")); a.ws.send(mail(two.id, "psst")); await until(() => a.heard("full").length); expect(b.got).toHaveLength(1);
  a.ws.send(JSON.stringify({ t: "members", all: [] })); await until(() => a.closed !== null); expect(a.closed).toBe(CLOSED.bad); expect(b.closed).toBeNull(); // Only who leads says who is in.
});
test("whoever is taken out is out at once, and can't come back", async () => {
  const { one, two, m } = await set(), a = await enter(one), b = await enter(two), more = await enter(one); a.ws.send(mail((r.of(group).db.query("select id from member where lead=1").get() as any).id, "later")); await until(() => m.got.length);
  m.say({ t: "members", all: [{ id: two.id, hash: two.hash }] }); await until(() => a.closed !== null && more.closed !== null); expect([a.closed, more.closed]).toEqual([CLOSED.out, CLOSED.out]); expect(b.closed).toBeNull();
  expect((await enter(one)).closed).toBe(CLOSED.out); expect(r.of(group).db.query("select count(*) n from mail").get()).toEqual({ n: 0 }); // What they left is gone too.
  m.say({ t: "end" }); await until(() => b.closed !== null && m.closed !== null); expect(b.closed).toBe(CLOSED.ended); expect((await enter(two)).closed).toBe(CLOSED.ended);
});
test("a code lets somebody in for as long as it runs, and leaves nothing here", async () => {
  const { one, mac, m } = await set(), code = await device(); m.say({ t: "members", all: [{ id: one.id, hash: one.hash }, { id: code.id, hash: code.hash, ms: 300_000 }] }); await until(async () => r.of(group).db.query("select 1 from member where id=?").get(code.id));
  const c = await enter(code); expect(c.closed).toBeNull(); c.ws.send(mail(mac.id, "x")); await until(() => c.heard("full").length);
  await r.later(299_000); expect(c.closed).toBeNull(); await r.later(2000); await until(() => c.closed !== null); expect(c.closed).toBe(CLOSED.out); expect((await enter(code)).closed).toBe(CLOSED.out);
  m.say({ t: "members", all: [{ id: one.id, hash: one.hash }, { id: code.id, hash: code.hash, ms: 9e9 }] }); await until(async () => r.of(group).db.query("select 1 from member where id=?").get(code.id)); await r.later(LIMITS.inviteMs + 1); expect((await enter(code)).closed).toBe(CLOSED.out); // Nobody can ask for longer.
});
test("mail waits for the Mac, once each, and is gone when it has it", async () => {
  const { mac, one, m } = await set(); await m.end(); const a = await enter(one); expect(a.said[0].lines).toEqual([]); expect(a.said[0].away[mac.id]).toBeWithin(Date.now() - 5000, Date.now() + 1);
  const id = random(16); a.ws.send(mail(mac.id, "one", id)); a.ws.send(mail(mac.id, "one", id)); a.ws.send(mail(mac.id, "two")); await until(() => a.heard("kept").length === 3); await a.end();
  const back = await enter(mac); await until(() => back.got.length === 2); expect(back.got.map(g => text(g, 34))).toEqual(["one", "two"]); expect(toText(back.got[0]!.subarray(2, 18))).toBe(one.id);
  back.say({ t: "got", ids: [toText(id)] }); await until(() => (r.of(group).db.query("select count(*) n from mail").get() as any).n === 1); await back.end();
  const again = await enter(mac); await until(() => again.got.length === 1); expect(text(again.got[0], 34)).toBe("two");
  await r.later((LIMITS.mailDays + 1) * 864e5); expect(r.of(group).db.query("select count(*) n from mail").get()).toEqual({ n: 0 });
});
test("it says when it is full, and closes a line that sends too much", async () => {
  const { mac, one, two, m } = await set(); await m.end(); const a = await enter(one), b = await enter(two);
  a.ws.send(mail(mac.id, "x".repeat(LIMITS.mail))); await until(() => a.heard("full").length); for (let i = 0; i < LIMITS.mails + 5; i++) a.ws.send(mail(mac.id, `${i}`)); await until(() => a.heard("full").length === 6); expect(a.heard("kept")).toHaveLength(LIMITS.mails);
  b.ws.send(new Uint8Array(LIMITS.frame + 1)); await until(() => b.closed !== null); expect(b.closed).toBe(CLOSED.much);
  for (let i = 0; i < LIMITS.burst; i++) a.ws.send(mail(mac.id, "again")); await until(() => a.closed !== null); expect(a.closed).toBe(CLOSED.much);
});
test("a device has only so many lines, a Mac only one, and a group only so many devices", async () => {
  const { mac, one, m } = await set(), all: Plain[] = []; for (let i = 0; i < LIMITS.linesEach + 1; i++) all.push(await enter(one)); await until(() => all[0]!.closed !== null); expect(all.map(p => p.closed)).toEqual([CLOSED.much, ...Array(LIMITS.linesEach).fill(null)]);
  const next = await enter(mac); await until(() => m.closed !== null); expect(m.closed).toBe(CLOSED.much); const many = await Promise.all(Array.from({ length: LIMITS.devices + 2 }, device)); next.say({ t: "members", all: many.map(({ id, hash }) => ({ id, hash })) }); await until(() => next.closed !== null); expect(next.closed).toBe(CLOSED.bad);
});
test("a Mac that fell asleep with its line open counts as away, and a group nobody leads any more is forgotten", async () => {
  const { mac, one } = await set(), a = await enter(one); expect(a.said[0].lines).toHaveLength(1); await a.end(); await r.later(120_000); const b = await enter(one); expect(b.said[0].lines).toEqual([]); expect(Object.keys(b.said[0].away)).toEqual([mac.id]);
  await r.later((LIMITS.idleDays + 1) * 864e5); await until(() => b.closed !== null); expect((await enter(mac)).closed).toBe(CLOSED.ended);
});
test("the Worker lets no other website in, nor a page without an address", async () => {
  const { default: worker } = await import("../relay/worker"), ok = { limit: async () => ({ success: true }) }, env = { CALLS: ok, MAKES: ok, METERS: null!, GROUPS: { idFromName: (n: string) => n, get: () => ({ fetch: async () => new Response("in") }) } };
  const ask = async (origin: string | null, path = "/g/AAAAAAAAAAAAAAAAAAAAAA", upgrade = "websocket") => (await worker.fetch(new Request(`https://go.example${path}`, { headers: { host: "go.example", upgrade, ...(origin === null ? {} : { origin }) } }), env)).status;
  for (const o of ["https://evil.example", "null", "", "https://go.example.evil.example", "nonsense"]) expect([o, await ask(o)]).toEqual([o, 403]);
  expect(await ask("https://go.example")).toBe(200); expect(await ask(null)).toBe(200); expect(await ask(null, "/g/short")).toBe(404); expect(await ask(null, "/other")).toBe(404); expect(await ask(null, undefined, "no")).toBe(426);
});
test("an address counts as itself, and an IPv6 one with everything that one connection has around it", async () => {
  for (const [said, is] of [
    ["192.0.2.1", "192.0.2.1"], ["::ffff:192.0.2.1", "192.0.2.1"], ["::FFFF:c000:0201", "192.0.2.1"], ["0:0:0:0:0:ffff:192.0.2.1", "192.0.2.1"], ["0000:0000:0000:0000:0000:ffff:c000:201", "192.0.2.1"],
    ["2001:db8:1:2:3:4:5:6", "2001:db8:1:2::/64"], ["2001:0DB8:0001:0002::1", "2001:db8:1:2::/64"], ["2001:db8:1:2::", "2001:db8:1:2::/64"], ["2001:db8::1", "2001:db8:0:0::/64"], ["2001:db8:0:0:ffff:ffff:ffff:ffff", "2001:db8:0:0::/64"], ["2001:db8:0:1::1", "2001:db8:0:1::/64"], ["2001:db8::2:0:0:0:1", "2001:db8:0:2::/64"], ["2001:db8:1:2:3:4:192.0.2.1", "2001:db8:1:2::/64"], ["::1", "0:0:0:0::/64"], ["::", "0:0:0:0::/64"],
    ["local", "local"], ["", ""], ["1:2:3", "1:2:3"], ["1::2::3", "1::2::3"], ["1:2:3:4:5:6:7:8:9", "1:2:3:4:5:6:7:8:9"], ["1:2:3:4::5:6:7:8", "1:2:3:4::5:6:7:8"], ["2001:db8::12345", "2001:db8::12345"], ["::ffff:300.0.2.1", "::ffff:300.0.2.1"],
  ] as const) expect([said, counted(said)]).toEqual([said, is]);
  const one = await standsFor("a", "2001:db8:1:2::1"); expect(await standsFor("a", "2001:0db8:1:2:ffff::9")).toBe(one); expect(await standsFor("a", "2001:db8:1:3::1")).not.toBe(one); expect(await standsFor("a", "::ffff:192.0.2.1")).toBe(await standsFor("a", "192.0.2.1"));
});
test("the Worker counts calls and new groups that way", async () => {
  const { default: worker } = await import("../relay/worker"), calls: string[] = [], makes: string[] = [], to = (all: string[]) => ({ limit: async ({ key }: { key: string }) => { all.push(key); return { success: true }; } }), env = { CALLS: to(calls), MAKES: to(makes), METERS: null!, GROUPS: { idFromName: (n: string) => n, get: () => ({ fetch: async () => new Response("in") }) } };
  for (const ip of ["2001:db8:1:2::1", "2001:db8:1:2:9:9:9:9", "::ffff:192.0.2.1", "192.0.2.1"]) await worker.fetch(new Request("https://go.example/g/AAAAAAAAAAAAAAAAAAAAAA", { headers: { host: "go.example", upgrade: "websocket", "sec-websocket-protocol": "tackboard, new.x", "cf-connecting-ip": ip } }), env);
  const want = ["2001:db8:1:2::/64", "2001:db8:1:2::/64", "192.0.2.1", "192.0.2.1"]; expect(calls).toEqual(want); expect(makes).toEqual(want);
});
