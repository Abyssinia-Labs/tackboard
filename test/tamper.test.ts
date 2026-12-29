/** A relay that listens, and one that does what it shouldn't. */
import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { random } from "../src/wire/bytes";
import { PATIENCE } from "../src/wire/guest";
import { Studio } from "./phone";
import { until } from "./relay";

let x: Studio; beforeAll(async () => { x = await Studio.up(); }); afterEach(() => x.clear()); afterAll(() => x.end());

test("a relay that listens learns no names, no designs and no words", async () => {
  const p = await x.connect(), at = x.at; await p.ask("design", { ref: at }); await p.ask("comment", { board: `${at}/basket`, el: "e1", text: "Zimtschnecke" }); await p.guest.leave({ at: Date.now(), ref: at, say: [{ board: `${at}/basket`, el: "e1", text: "Zimtschnecke" }], send: [], to: null });
  const all = x.r.found(); for (const x of ["Zimtschnecke", "order-page", "Order page", "Studio Mac", "iPhone", "sourdough", "overview", "basket"]) expect(all).not.toContain(x); expect(all.length).toBeGreaterThan(1000);
});
test("a relay that alters, repeats, drops or mixes up what it passes on only gets the line cut", async () => {
  const p = await x.connect(), at = x.at, n = async () => (await x.get(`design?ref=${at}`)).comments.length; let held: Uint8Array | null = null, on = 0;
  const flip = (b: Uint8Array) => { const x = b.slice(); x[x.length - 3]! ^= 1; return x; };
  for (const tamper of [(b: Uint8Array) => [flip(b)], (b: Uint8Array) => [b, b], () => [], (b: Uint8Array) => { if (held) { const h = held; held = null; return [b, h]; } held = b; return []; }, (b: Uint8Array) => [b.slice(0, 30)], () => [random(200)]]) {
    await until(() => p.guest.line === "open", 9000); const had = await n(); PATIENCE.answer = 250; PATIENCE.hello = 500; let k = 0; on = 1; x.r.tamper = b => (on && k++ < 4 ? tamper(b) : [b]);
    await p.ask("comment", { board: `${at}/basket`, el: "e1", text: "Once" }).catch(() => {}); on = 0; x.r.tamper = null; held = null; expect(await n() - had).toBeLessThan(2); await until(async () => p.guest.line === "open" && !!(await p.ask("overview").catch(() => null)), 9000);
  }
  PATIENCE.answer = 5000; PATIENCE.hello = 8000;
}, 60_000);
test("a relay that brings old mail again gets it taken once, and mail it made up not at all", async () => {
  const p = await x.connect(), at = x.at, n = async () => (await x.get(`design?ref=${at}`)).comments.length, had = await n(); let copy: Uint8Array | null = null; x.r.tamper = b => { if (b[1] === 2) copy = b.slice(); return [b]; };
  await p.guest.leave({ at: Date.now(), ref: at, say: [{ board: `${at}/basket`, el: "e1", text: "Only once" }], send: [], to: null }); await until(async () => (await n()) === had + 1); x.r.tamper = null;
  const mac = [...x.r.groups.get(p.me.group)!.sockets].find(x => x.data.tag?.lead)!; mac.send(copy!); const other = copy!.slice(); other[20]! ^= 1; mac.send(other); await p.guest.leave({ at: Date.now() - 40 * 864e5, ref: at, say: [{ board: `${at}/basket`, text: "Far too old" }], send: [], to: null }); mac.send(new Uint8Array(3)); mac.send("{}"); mac.send("not json"); mac.send(JSON.stringify({ t: "came", line: "x", device: 4 })); mac.send(JSON.stringify({ t: "welcome", lines: 5 }));
  expect((await p.ask("overview")).length).toBe(1); await Bun.sleep(100); expect(await n()).toBe(had + 1);
});
