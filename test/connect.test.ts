/** Connecting two Macs with a code, and letting one go: with real services and a relay between them. */
import { afterEach, expect, test } from "bun:test";
import { Homes, BOARD } from "./pair";
import { until } from "./relay";

let h: Homes; afterEach(async () => { await h.end(); });

test("a code connects two Macs, and then each has what the other had, and what changes", async () => {
  h = await Homes.up("Studio Mac", "MacBook Air"); const [a, b] = h.all as [any, any]; await a.draw(); await b.draw("Opening hours", "week"); await h.connect();
  expect((await a.macs()).macs).toMatchObject([{ name: "MacBook Air", here: true }]); expect((await b.macs()).macs).toMatchObject([{ name: "Studio Mac", here: true }]); expect(await b.html()).toContain("Sourdough"); expect(await a.html("loaf/opening-hours/week")).toContain("Sourdough");
  await a.a.call("edit", { board: "loaf/order-page/basket", base: 1, edits: [{ el: "e6", text: "Buy" }] }); await until(async () => (await b.html())?.includes("Buy"));
  // Only what the relay can't read goes through it.
  const seen = h.r.found(); for (const word of ["Sourdough", "Order page", "order-page", "Studio Mac", "MacBook", "basket", "Loaf"]) expect(seen).not.toContain(word);
}, 20_000);
test("a code works once, and a wrong one says so", async () => {
  h = await Homes.up("Studio Mac", "MacBook Air", "Mac mini"); const [a, b, c] = h.all as [any, any, any], code = await a.code();
  await expect(b.post("mac-type", { code: "K7QM 4XWD" })).rejects.toThrow("16 letters"); await expect(b.post("mac-type", { code: "K7QM 4XWD 9PRT 2HFN" })).rejects.toThrow("No Mac shows this code"); await expect(a.post("mac-type", { code })).rejects.toThrow("on this Mac");
  await b.post("mac-type", { code: code.toLowerCase().replaceAll(" ", "-") }); await expect(c.post("mac-type", { code })).rejects.toThrow("No Mac shows this code"); expect((await a.macs()).macs).toHaveLength(1); expect((await a.macs()).code).toBeNull();
}, 20_000);
test("what one changes while the other is away is there when it is back, even if the first is gone by then", async () => {
  h = await Homes.up("Studio Mac", "MacBook Air"); const [a, b] = h.all as [any, any]; await a.draw(); await h.connect(); await b.s.kill(15);
  await until(async () => !(await a.macs()).macs[0].here); await a.a.call("edit", { board: "loaf/order-page/basket", base: 1, edits: [{ el: "e6", text: "Buy" }] }); await a.draw("Order page", "pay", BOARD.replace("Rye", "Spelt")); await until(() => [...h.r.held.values()].some(n => n > 0)); await Bun.sleep(1200); await a.s.kill(15);
  await b.s.up(); await until(async () => (await b.html())?.includes("Buy") && (await b.html("loaf/order-page/pay"))?.includes("Spelt"), 5000); await until(() => [...h.r.held.values()].every(n => n < 2000));
  expect((await b.macs()).macs[0]).toMatchObject({ here: false, behind: false }); await a.s.up(); await h.level();
}, 20_000);
test("disconnected, both keep what they have, and nothing goes over any more", async () => {
  h = await Homes.up("Studio Mac", "MacBook Air"); const [a, b] = h.all as [any, any]; await a.draw(); await h.connect(); await a.post("mac-out", { id: (await a.macs()).macs[0].id }); await until(async () => !(await b.macs()).macs.length);
  expect((await b.macs()).left).toBe("Studio Mac"); expect(await b.html()).toContain("Sourdough"); await a.a.call("edit", { board: "loaf/order-page/basket", base: 1, edits: [{ el: "e6", text: "Buy" }] }); await Bun.sleep(600); expect(await b.html()).not.toContain("Buy"); await until(() => [...h.r.groups.values()].every(g => g.sockets.size === 0));
  // And connected again it goes on.
  await h.connect(); await until(async () => (await b.html())?.includes("Buy"));
}, 20_000);
test("a third Mac belongs to both", async () => {
  h = await Homes.up("Studio Mac", "MacBook Air", "Mac mini"); const [a, b, c] = h.all as [any, any, any]; await a.draw(); await h.connect(a, b); await h.connect(b, c); await until(async () => (await a.macs()).macs.length === 2, 3000); await h.level(); expect(await c.html()).toContain("Sourdough");
  await b.s.kill(15); await c.draw("Order page", "pay", BOARD.replace("Rye", "Spelt")); await until(async () => (await a.html("loaf/order-page/pay"))?.includes("Spelt"), 4000);
}, 25_000);
