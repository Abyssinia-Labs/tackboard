import { describe, expect, test } from "bun:test";
import { applyEdit, nameOf, outline, parse, withIds } from "../src/html";

const doc = (h: string) => withIds(h, 1);
describe("finding elements", () => {
  test("IDs are added once and stay", () => {
    const a = doc("<main><p>One<p>Two</main>");
    expect(a.html).toBe('<main data-id="e1"><p data-id="e2">One<p data-id="e3">Two</main>');
    expect(withIds(a.html, a.next).html).toBe(a.html);
  });
  test("a pasted copy gets its own ID, and removed IDs aren't used again", () => {
    let a = doc('<ul><li data-id="x">A</li><li data-id="x">B</li></ul>');
    expect([...a.byId.keys()].sort()).toEqual(["e1", "e2", "x"].sort());
    a = applyEdit(a, { el: "e2", remove: true }); a = applyEdit(a, { el: "x", after: "<li>C</li>" });
    expect(a.html).toContain('<li data-id="e3">C</li>');
  });
  test("text that only looks like a tag is left alone", () => {
    const h = `<div title="a > b <i>">1 < 2<!-- <b> --><style>a>b{content:"</div>"}</style></div>`;
    expect(parse(h).map(n => n.tag)).toEqual(["div", "style"]);
  });
  for (const [bad, why] of [["<div><p>x</div></p>", "closes nothing"], ["<div><span>x</div>", "isn't closed"], ["<p><div>x</div></p>", "inside a <p>"], ["<a href=x><a>y</a></a>", "inside another"], ["<table><div>x</div></table>", "can't sit directly"], ["<div", "cut off"], ["<div a='x>y</div>", "never closed"], ["<section>x", "never closed"]] as const)
    test(`refuses ${bad}`, () => expect(() => doc(bad)).toThrow(why));
});
describe("changing elements", () => {
  const base = doc('<div style="color:red;background:url(data:a;b)"><button>Import</button><br><b>x</b></div>');
  test("text is text, not HTML", () => expect(applyEdit(base, { el: "e2", text: "<Go> & $& stop" }).html).toContain(">&lt;Go&gt; &amp; $&amp; stop</button>"));
  test("styles merge", () => expect(applyEdit(base, { el: "e1", style: { color: null, fontSize: "12px", "--x": "1" } }).html).toContain('style="background:url(data:a;b);font-size:12px;--x:1"'));
  test("quotes can't break out of an attribute", () => { const d = applyEdit(base, { el: "e2", attrs: { title: '"><script>' } }); expect(parse(d.html).some(n => n.tag === "script")).toBe(false); });
  test("a replacement keeps the ID", () => expect(applyEdit(base, { el: "e2", html: "<a href=x>Import</a>" }).html).toContain('<a data-id="e2" href=x>'));
  test("one edit, one kind", () => expect(() => applyEdit(base, { el: "e2", text: "a", remove: true })).toThrow("exactly one"));
  test("broken HTML changes nothing", () => expect(() => applyEdit(base, { el: "e2", append: "</button><i>" })).toThrow());
  test("names", () => { expect(nameOf(base, "e2")).toBe("Import button"); expect(outline(base)).toBe("e1 <div>\n  e2 <button> Import\n  e3 <b> x"); });
});
