/** Macs that find each other on the same network. The test is the network: it tells each what the others announce, as the Mac app does. */
import { expect, test } from "bun:test";
import { placeOf } from "../src/macs/code";
import { Meeting } from "../src/macs/meeting";
import { numberOf } from "../src/macs/near";
import { random, toText, utf8 } from "../src/wire/bytes";
import { type Head, TALK } from "../src/wire/session";
import { Air, type Home, Homes } from "./pair";
import { hashOf } from "../src/wire/keys";
import { credentials } from "../src/wire/relay";
import { Plain, Relay, until } from "./relay";

const near = async (h: Home) => (await h.macs()).near, on = (name: string, f: (a: Home, b: Home, air: Air, h: Homes) => Promise<void>, names = ["Studio Mac", "MacBook Air"]) => test.concurrent(name, async () => { const h = await Homes.up(...names), air = new Air(h.all); try { await f(h.all[0]!, h.all[1]!, air, h); } finally { await air.end(); await h.end(); } }, 40_000);
/** The first asks the second, until both show a number. */
const ask = async (a: Home, b: Home, name = "MacBook Air") => { let at: any; await until(async () => (at = (await near(a)).list.find((x: any) => x.name === name)), 15_000); await a.post("near-ask", { id: at.id }); await until(async () => (await near(a)).step?.number && (await near(b)).step?.number, 15_000); return [(await near(a)).step, (await near(b)).step]; };

on("both show the same number, both people agree, and then it goes like with a code", async (a, b, air, h) => {
  await a.draw(); const [x, y] = await ask(a, b); expect(x).toMatchObject({ side: "host", name: "MacBook Air", they: false, wrong: null }); expect(y).toMatchObject({ side: "guest", name: "Studio Mac" }); expect(x.number).toMatch(/^\d{3} \d{3}$/); expect(y.number).toBe(x.number); expect(air.said.get(b)!.asked).toBe(true);
  // The one that asks can't go first, and nothing is connected before both have said it.
  await a.post("near-yes"); expect((await near(a)).step.me).toBe(false); await b.post("near-yes"); await until(async () => (await near(a)).step.they); expect((await b.macs()).macs).toEqual([]); expect(await b.get("overview")).toEqual([]);
  await a.post("near-yes"); await h.level(); expect(await b.html()).toContain("Sourdough"); expect((await a.macs()).joined).toBe("MacBook Air"); await until(async () => !(await near(a)).step && !(await near(b)).step); await until(async () => !(await near(a)).list.length && !(await near(b)).list.length); // They aren't offered to each other again.
});
on("a different number connects nothing, and after three of them it rests", async (a, b) => {
  for (let i = 0; i < 3; i++) { await ask(a, b); await b.post("near-no"); await until(async () => (await near(a)).step?.wrong); expect((await near(a)).step.wrong).toBe("Somebody said on MacBook Air that it is a different number. Try it again, or use a code."); expect((await near(b)).step).toBeNull(); await a.post("near-over"); }
  await until(async () => (await near(b)).list.length); await expect(b.post("near-ask", { id: (await near(b)).list[0].id })).rejects.toThrow("That went wrong several times. Use a code, or try it again in ten minutes."); expect((await a.macs()).macs).toEqual([]);
  // A code works all the same.
  await b.post("mac-type", { code: await a.code() }); expect((await b.macs()).macs).toHaveLength(1);
});
on("whoever stops takes the question away on the other Mac, and it can be asked again", async (a, b) => {
  await ask(a, b); await a.post("near-over"); await until(async () => !(await near(b)).step); await Bun.sleep(150); expect((await near(b)).step).toBeNull(); const [x, y] = await ask(a, b); expect(x.number).toBe(y.number);
  await a.s.kill(9); await until(async () => !(await near(b)).step, 15_000);
});
on("two that ask each other at the same moment get one number", async (a, b) => {
  await until(async () => (await near(a)).list.length && (await near(b)).list.length, 15_000); const [x, y] = await Promise.all([near(a), near(b)]); await Promise.all([a.post("near-ask", { id: x.list[0].id }), b.post("near-ask", { id: y.list[0].id })]); await until(async () => (await near(a)).step?.number && (await near(b)).step?.number, 15_000); const [p, q] = [(await near(a)).step, (await near(b)).step]; expect(p.number).toBe(q.number); expect([p.side, q.side].sort()).toEqual(["guest", "host"]);
});
on("a third Mac joins the two that are connected", async (a, b, _, h) => {
  const c = h.all[2]!; await a.draw(); await h.connect(a, b); await ask(c, a, "Studio Mac"); await a.post("near-yes"); await until(async () => (await near(c)).step.they); await c.post("near-yes"); await until(async () => (await b.macs()).macs.length === 2 && (await c.macs()).macs.length === 2, 15_000); await h.level(); expect(await c.html()).toContain("Rye");
}, ["Studio Mac", "MacBook Air", "Kitchen Mac"]);
on("somebody else on the network learns its name and nothing more, and can't change its key once it has seen the other", async (a, b, air, h) => {
  await a.draw(); await until(() => air.said.get(b)); expect(Object.keys(air.said.get(a)!).sort()).toEqual(["asked", "id", "name", "to"]);
  // It speaks as the Mac that asks: first it says what its key is bound to, and then it shows another one.
  const me = toText(random(16)), to = air.said.get(a)!.id, place = await placeOf(utf8(`${me} ${to}`), "near"), heard: Head[] = []; const key = random(65); key[0] = 4;
  const m: Meeting = new Meeting(h.r.at, place, "host", 60_000, { v: TALK, app: "9.9.9", name: "Stranger" }, { changed() {}, lost() {}, open: x => { heard.push(x); m.say({ bound: toText(random(32)) }); }, take: x => { heard.push(x); if (x.key) m.say({ key: toText(key), salt: toText(random(32)) }); } }); await until(() => m.ready, 15_000);
  air.more = [{ id: me, name: "Stranger", to }]; await until(() => heard.length >= 2, 15_000); expect(Object.keys(heard[0]!).sort()).toEqual(["app", "name", "v"]); expect(Object.keys(heard[1]!).sort()).toEqual(["key", "salt"]); await until(async () => !(await near(a)).step); expect((await a.macs()).macs).toEqual([]); m.end();
});
test("whoever comes a moment before the relay knows of it isn't told that there is no such place", async () => {
  const r = new Relay(), place = await placeOf(random(32), "near"), lost: string[] = [], host = await Plain.in(r.at, place.group, credentials(place.host.id, toText(place.host.token), true)), m = new Meeting(r.at, place, "guest", 60_000, { v: TALK, app: "9.9.9", name: "MacBook Air" }, { changed() {}, lost: why => { lost.push(why); }, open() {}, take() {} });
  try { const calls = r.calls; await until(() => r.calls > calls); await Bun.sleep(200); expect(m.ready).toBe(false); expect(lost).toEqual([]); host.say({ t: "members", all: [{ id: place.guest.id, hash: await hashOf(place.guest.token), ms: 60_000 }] }); await until(() => m.ready); expect(lost).toEqual([]); } finally { m.end(); await r.stop(); }
  // Where there really is nobody, it says so at once.
  const s = new Relay(), said: string[] = [], n = new Meeting(s.at, place, "guest", 60_000, { v: TALK, app: "9.9.9", name: "MacBook Air" }, { changed() {}, lost: why => { said.push(why); }, open() {}, take() {} }); try { await until(() => said.length, 1000); expect(said[0]).toBe("nobody"); } finally { n.end(); await s.stop(); }
}, 30_000);
test("a call that fails once is tried again, and only then it says that the server can't be reached", async () => {
  const r = new Relay(), place = await placeOf(random(32), "near"), lost: string[] = []; await r.stop(); const from = Date.now(), m = new Meeting(r.at, place, "guest", 60_000, { v: TALK, app: "9.9.9", name: "MacBook Air" }, { changed() {}, lost: why => { lost.push(why); }, open() {}, take() {} });
  try { await Bun.sleep(300); r.up(); const host = await Plain.in(r.at, place.group, credentials(place.host.id, toText(place.host.token), true)); host.say({ t: "members", all: [{ id: place.guest.id, hash: await hashOf(place.guest.token), ms: 60_000 }] }); await until(() => m.ready); expect(lost).toEqual([]); } finally { m.end(); await r.stop(); }
  const n = new Meeting(r.at, place, "guest", 60_000, { v: TALK, app: "9.9.9", name: "MacBook Air" }, { changed() {}, lost: why => { lost.push(why); }, open() {}, take() {} }); try { await until(() => lost.length, 15_000); expect(lost[0]).toBe("offline"); expect(Date.now() - from).toBeGreaterThan(4000); } finally { n.end(); }
}, 40_000);
test("the number comes from all that both said", async () => {
  const one = () => ({ key: random(65), salt: random(32), name: "Studio Mac" }), a = one(), b = one(), n = await numberOf(a, b); expect(n).toMatch(/^\d{6}$/); expect(await numberOf(a, b)).toBe(n);
  const all = await Promise.all([numberOf(b, a), numberOf({ ...a, name: "Studio" }, b), numberOf(a, { ...b, salt: random(32) }), numberOf({ ...a, key: random(65) }, b)]); expect(new Set([n, ...all]).size).toBe(5);
  const many = await Promise.all(Array.from({ length: 3000 }, () => numberOf(one(), one()))); expect(new Set(many).size).toBeGreaterThan(2980); expect(many.every(n => n.length === 6)).toBe(true);
});
