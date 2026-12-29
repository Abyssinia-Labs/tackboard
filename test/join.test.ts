/** Two boards that were changed on two Macs, put together. */
import { expect, test } from "bun:test";
import { type Doc, type Edit, applyEdit, index, withIds } from "../src/html";
import { type Side, join, whole } from "../src/macs/join";

const WAS = withIds(`<main style="padding:20px"><h1>Loaf</h1><p>Fresh <b>bread</b> every day</p><ul><li>Sourdough</li><li>Rye</li><li>Baguette</li></ul><div><button>Order</button><span>Open until six</span></div></main>`, 1);
const id = (d: Doc, has: string) => d.nodes.filter(n => n.id && d.html.slice(n.start, n.end).includes(has)).at(-1)!.id!;
const el = (has: string) => id(WAS, has), side = (html: string, clock: number): Side => ({ html, clock, id: `r${clock}` });
/** What each did, on its own copy. The second is the later one. IDs of new elements come from different series. */
const both = (a: Edit[], b: Edit[]) => { const run = (es: Edit[], tail: string) => es.reduce((d, e) => applyEdit(d, e), { ...WAS, tail } as Doc).html, x = side(run(a, "-a"), 1), y = side(run(b, "-b"), 2), out = join(WAS.html, x, y); expect(join(WAS.html, y, x)).toEqual(out); return { ...out, x, y }; };
const has = (html: string, ...ts: string[]) => { for (const t of ts) expect(html).toContain(t); };

test("what each of them changed elsewhere is all there, and nothing is to be chosen", () => {
  const r = both([{ el: el("Loaf"), text: "Loaf bakery" }, { el: el("Order"), style: { color: "red" } }], [{ el: el("Rye"), text: "Dark rye" }, { el: el("Open"), remove: true }, { el: el("Baguette"), after: "<li>Brioche</li>" }]);
  expect(r.beside).toEqual([]); has(r.html, "Loaf bakery", "color:red", "Dark rye", "Brioche"); expect(r.html).not.toContain("Open until");
});
test("the same element: the later one is on the board, and the other can be taken instead", () => {
  const r = both([{ el: el("Order"), text: "Order bread" }, { el: el("Loaf"), text: "The Loaf" }], [{ el: el("Order"), text: "Buy" }]);
  has(r.html, "Buy", "The Loaf"); expect(r.html).not.toContain("Order bread"); expect(r.beside).toHaveLength(1); const [b] = r.beside; expect(b).toMatchObject({ el: el("Order"), of: "r1" }); has(b!.html, "Order bread", "The Loaf"); expect(b!.html).not.toContain("Buy");
  expect(applyEdit(index(r.html, 99), b!.edits![0]!).html).toBe(b!.html); // Taking it gives just that.
});
test("both added something in the same place, and both are there", () => {
  const r = both([{ el: el("Rye"), after: "<li>Spelt</li>" }], [{ el: el("Rye"), after: "<li>Brioche</li>" }]); expect(r.beside).toEqual([]); has(r.html, "Spelt", "Brioche"); expect(r.html.indexOf("Spelt")).toBeLessThan(r.html.indexOf("Brioche"));
});
test("one took out what the other changed: it stays, and taking it out can be chosen", () => {
  for (const flip of [false, true]) { const gone: Edit[] = [{ el: el("Rye"), remove: true }], on: Edit[] = [{ el: el("Rye"), text: "Dark rye" }], r = flip ? both(on, gone) : both(gone, on); has(r.html, "Dark rye"); expect(r.beside).toHaveLength(1); expect(r.beside[0]!.edits).toEqual([{ el: el("Rye"), remove: true }]); expect(r.beside[0]!.html).not.toContain("rye"); }
});
test("both drew the whole board anew: the whole board is the choice", () => {
  const r = both([{ el: el("Loaf"), html: "<h2>One</h2>" }], []); expect(r.beside).toEqual([]);
  const a = side(`<main data-id="e1"><p data-id="e2">Mine</p></main>`, 1), b = side(`<main data-id="e1"><p data-id="e2">Yours</p></main>`, 2); expect(whole(b, a)).toEqual({ html: b.html, beside: [{ el: null, html: a.html, edits: null, of: "r1" }] });
  // The same ID for two new things, as after one Mac was set up as a copy of the other.
  const c = side(WAS.html.replace("</main>", `<p data-id="e90">Mine</p></main>`), 1), d = side(WAS.html.replace("</main>", `<p data-id="e90">Yours</p></main>`), 2); expect(join(WAS.html, c, d)).toEqual(whole(c, d));
});
test("one moved what the other changed: neither is lost", () => {
  const rye = el("Rye"), moved = WAS.html.replace(/<li[^>]*>Rye<\/li>/, "").replace("</main>", `<p data-id="${rye}">Rye</p></main>`); for (const [x, y] of [[1, 2], [2, 1]] as const) { const a = side(moved, x), b = side(applyEdit(WAS, { el: rye, text: "Dark rye" }).html, y), r = join(WAS.html, a, b); has([r.html, ...r.beside.map(b => b.html)].join(), "Dark rye", `<p data-id="${rye}">`); }
});

/** A small random generator, so a failure can be run again. */
const dice = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
test("whatever both do, it comes out the same on both Macs and no word is lost", () => {
  let clean = 0, chosen = 0, all = 0; const ROUNDS = 6000;
  for (let seed = 0; seed < ROUNDS; seed++) {
    const roll = dice(seed), pick = <T>(xs: T[]) => xs[Math.floor(roll() * xs.length)]!; let n = 0;
    const run = (tail: string, steps: number) => { let d: Doc = { ...WAS, tail } as Doc; for (let k = 0; k < steps; k++) { const w = `${tail}w${seed}x${n++}`, at = pick(d.nodes.filter(x => x.id)).id!, e = pick<() => Edit>([() => ({ el: at, text: w }), () => ({ el: at, style: { "--x": w } }), () => ({ el: at, attrs: { title: w } }), () => ({ el: at, remove: true }), () => ({ el: at, after: `<div>${w}</div>` }), () => ({ el: at, before: `<div>${w}</div>` }), () => ({ el: at, append: `<span>${w}</span>` }), () => ({ el: at, html: `<div><i>${w}</i></div>` })])(); try { const next = applyEdit(d, e); if (next.nodes.length) d = next; } catch {} } return d.html; };
    const a = side(run("-a", 1 + Math.floor(roll() * 4)), 1 + Math.floor(roll() * 3)), b = side(run("-b", 1 + Math.floor(roll() * 4)), 2), one = join(WAS.html, { ...a, id: "ra" }, { ...b, id: "rb" }), two = join(WAS.html, { ...b, id: "rb" }, { ...a, id: "ra" });
    const why = `seed ${seed}`; expect(two, why).toEqual(one); const everything = [one.html, ...one.beside.map(x => x.html)].join("\n");
    for (const h of [a.html, b.html]) for (const w of h.match(/-[ab]w\d+x\d+/g) ?? []) if (!everything.includes(w)) throw new Error(`${why}: ${w} is lost`);
    for (const x of [one.html, ...one.beside.map(x => x.html)]) if (withIds(x, 1).html !== x) throw new Error(`${why}: not a board`);
    // What one of them took out only comes back as a part of a choice.
    if (!one.beside.length) for (const w of ["Loaf", "Fresh", "Sourdough", "Rye", "Baguette", "Order", "Open until"]) if ((!a.html.includes(w) || !b.html.includes(w)) && one.html.includes(w)) throw new Error(`${why}: ${w} came back`);
    all++; if (!one.beside.length) clean++; else if (one.beside.every(x => x.el)) chosen++;
  }
  console.log(`of ${all}: ${clean} without a choice, ${chosen} with one about a part, ${all - clean - chosen} about the whole board`); expect(clean).toBeGreaterThan(ROUNDS / 3); expect(all - clean - chosen).toBeLessThan(ROUNDS / 3);
}, 30_000);
