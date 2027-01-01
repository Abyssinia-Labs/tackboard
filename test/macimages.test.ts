/** The images on boards, from one Mac to the other: they come after the boards, and one that was cut off goes on. */
import { expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { type Home, Homes } from "./pair";
import { browser, hasChrome } from "./browser";
import { until } from "./relay";

const PNG = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10);
/** An image file of this size, that isn't like any other. */
const image = (m: Home, name: string, size: number) => { const b = new Uint8Array(size); for (let i = 0; i < size; i += 65536) crypto.getRandomValues(b.subarray(i, i + 65536)); b.set(PNG); const at = `${m.s.home}/${name}`; writeFileSync(at, b); return { at, bytes: b, name: `${new Bun.CryptoHasher("sha256").update(b).digest("hex").slice(0, 40)}.png` }; };
const shows = (at: string) => `<main><h1>Loaf</h1><img src="${at}" alt="Bread"></main>`, here = (m: Home, name: string) => existsSync(`${m.s.home}/images/${name}`), same = (m: Home, i: { name: string; bytes: Uint8Array }) => Buffer.compare(readFileSync(`${m.s.home}/images/${i.name}`), i.bytes) === 0;
const two = (name: string, f: (h: Homes, a: Home, b: Home) => Promise<void>) => test.concurrent(name, async () => { const h = await Homes.up("Studio Mac", "MacBook Air"); try { await f(h, h.all[0]!, h.all[1]!); } finally { h.r.tamper = null; await h.end(); } }, 40_000);

two("small and large ones come, before and after connecting", async (h, a, b) => {
  const one = image(a, "bread.png", 40_000), two = image(a, "oven.png", 3_200_000); await a.draw("Order page", "basket", shows(one.at)); await h.connect(); await until(() => here(b, one.name)); expect(same(b, one)).toBe(true);
  await a.draw("Order page", "oven", shows(two.at)); await until(() => here(b, two.name), 6000); expect(same(b, two)).toBe(true); expect((await fetch(`${b.s.at}/image/${two.name}`)).status).toBe(200); expect(readdirSync(`${b.s.home}/images`).filter(n => n.endsWith(".far"))).toEqual([]);
});
two("one that was cut off goes on where it was", async (h, a, b) => {
  await a.draw(); await h.connect(); const big = image(a, "oven.png", 12_000_000); let through = 0; h.r.tamper = d => { through += d.length; return [d]; }; await a.draw("Order page", "oven", shows(big.at)); await until(() => through > 5_000_000, 8000); await b.s.kill(9); const had = readFileSync(`${b.s.home}/images/${big.name}.far`).length; expect(had).toBeGreaterThan(1_000_000); through = 0;
  await b.s.up(); await until(() => here(b, big.name), 15_000); expect(same(b, big)).toBe(true); expect(through).toBeLessThan(12_000_000 - had + 2_000_000);
});
two("a small one waits at the relay with its board, a large one comes when both are awake", async (h, a, b) => {
  await a.draw(); await h.connect(); await b.s.kill(15); await until(async () => !(await a.macs()).macs[0].here); const small = image(a, "bread.png", 300_000), large = image(a, "oven.png", 1_500_000); await a.draw("Order page", "bread", shows(small.at)); await a.draw("Order page", "oven", shows(large.at));
  await until(() => [...h.r.held.values()].some(n => n > 290_000), 5000); await a.s.kill(15); await b.s.up(); await until(() => here(b, small.name), 5000); expect(same(b, small)).toBe(true); expect(here(b, large.name)).toBe(false); expect(await b.html("loaf/order-page/oven")).toContain(large.name);
  expect((await fetch(`${b.s.at}/image/${large.name}`)).headers.get("cache-control")).toBe("no-store"); await a.s.up(); await until(() => here(b, large.name), 8000); expect(same(b, large)).toBe(true);
});
two("one that waits to go to the relay stays when its project is only for this Mac by then", async (h, a, b) => {
  await a.draw(); await h.connect(); await b.s.kill(15); await until(async () => !(await a.macs()).macs[0].here); const one = image(a, "bread.png", 300_000); let asked = 0; h.r.asked = async n => { if (n > 290_000 && !asked++) await a.post("only-here", { ref: "loaf", on: true }); };
  await a.draw("Order page", "bread", shows(one.at)); await until(() => asked > 0, 5000); await Bun.sleep(500); expect(Math.max(0, ...h.r.held.values())).toBeLessThan(290_000); h.r.asked = null; await b.s.up(); await until(async () => (await a.macs()).macs[0].here, 8000); await h.level(); await Bun.sleep(300); expect(here(b, one.name)).toBe(false); await a.post("only-here", { ref: "loaf", on: false }); await until(() => here(b, one.name), 6000); expect(same(b, one)).toBe(true);
});
two("one that changed on the way or isn't there is never shown", async (h, a, b) => {
  const one = image(a, "bread.png", 40_000), two = image(a, "oven.png", 50_000); await a.draw("Order page", "basket", shows(one.at)); await a.draw("Order page", "oven", shows(two.at)); writeFileSync(`${a.s.home}/images/${one.name}`, PNG); await h.connect(); await until(() => here(b, two.name)); await Bun.sleep(300); expect(here(b, one.name)).toBe(false); expect(await b.html()).toContain(one.name);
});
if (hasChrome) two("an open page draws a board again when its image comes, and its picture too", async (h, a, b) => {
  await a.draw(); await h.connect(); await b.s.kill(15); await until(async () => !(await a.macs()).macs[0].here); const at = `${a.s.home}/red.svg`; writeFileSync(at, `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="80" height="60" fill="red"/><!--${"x".repeat(1_200_000)}--></svg>`);
  await a.draw("Order page", "oven", shows(at)); await until(() => [...h.r.held.values()].some(n => n > 500)); await Bun.sleep(700); await a.s.kill(15); await b.s.up(); await until(async () => (await b.html("loaf/order-page/oven"))?.includes(".svg")); const c = await browser(); try {
    await c.size(1400, 900); await c.go(`${b.s.at}/loaf/order-page/oven`); const img = (n: string) => `[...document.querySelectorAll("iframe")].some(f=>{const i=f.contentDocument?.querySelector("img");return i&&i.complete&&${n}})`; await c.until(img("i.naturalWidth===0"));
    const pic = async () => (await fetch(`${b.s.at}/picture/${(await b.design()).boards.find((x: any) => x.slug === "oven").hash}-390x600@640.png`)).headers.get("cache-control"); expect(await pic()).toBe("no-store"); await a.s.up(); await c.until(img("i.naturalWidth===80"), 10_000); expect(await pic()).toContain("immutable");
  } finally { await c.end(); }
});
