/** The HTML reader promises that an element's place in the text is its place in the browser. Chrome checks that. */
import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withIds, type Doc } from "../src/html";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
let seed = 7; const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
const pick = <T>(a: T[]) => a[rnd(a.length)]!;
function make(d: number): string {
  if (d <= 0 || rnd(5) === 0) return pick(["text", "a &lt; b", "1 < 2", "<br>", "<img src=x alt='a>b'>", "<input disabled>", "<!-- <div> -->", "<svg viewBox='0 0 1 1'><path d='M0 0'/><g><circle r=1 /></g></svg>"]);
  const kids = () => Array.from({ length: rnd(4) }, () => make(d - 1)).join(pick(["", " ", "\n"]));
  return pick([() => `<div class="a">${kids()}</div>`, () => `<section>${kids()}</section>`, () => `<p>${pick(["x", "<b>x</b>", "<a href='#'>x</a>"])}`, () => `<ul><li>${kids()}<li>${kids()}</ul>`, () => `<table><tr><td>${kids()}<td>${kids()}<tr><th>x</table>`, () => `<dl><dt>${kids()}<dd>${kids()}</dl>`, () => `<span>${kids()}</span>`, () => `<select><option>a<option selected>b</select>`, () => `<button>${pick(["x", "<i>x</i>"])}</button>`, () => `<h2>${pick(["x", "<em>x</em>"])}</h2>`, () => `<style>.a > b{}</style>`, () => `<textarea><b></textarea>`])();
}
test.if(existsSync(CHROME))("400 random boards have the same tree in Chrome", async () => {
  const docs: Doc[] = []; let refused = 0;
  while (docs.length < 400) { const h = Array.from({ length: 4 }, () => make(4)).join(""); try { docs.push(withIds(h, 1)); } catch { refused++; } }
  const dir = mkdtempSync(join(tmpdir(), "tackboard-test-"));
  const f = join(dir, "t.html"), script = `const D=${JSON.stringify(docs.map(d => d.html)).replace(/</g, "\\u003c")};document.title="";const o=D.map(h=>{const t=new DOMParser().parseFromString("<!doctype html><body>"+h,"text/html");return[...t.querySelectorAll("[data-id]")].map(e=>[e.dataset.id||e.getAttribute("data-id"),e.parentElement.closest("[data-id]")?.getAttribute("data-id")??null,e.textContent])});document.body.textContent="@@"+btoa(unescape(encodeURIComponent(JSON.stringify(o))))+"@@"`;
  await Bun.write(f, `<!doctype html><meta charset=utf-8><body><script>${script}</script>`);
  const p = Bun.spawn([CHROME, "--headless=new", `--user-data-dir=${dir}/p`, "--dump-dom", `file://${f}`], { stdout: "pipe", stderr: "ignore" });
  const out = await new Response(p.stdout).text(); await p.exited; rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  const chrome = JSON.parse(Buffer.from(/@@([^@]+)@@/.exec(out)![1]!, "base64").toString()) as [string, string | null, string][][];
  let n = 0;
  docs.forEach((d, i) => {
    const up = (k: number): string | null => { for (let q = d.nodes[k]!.parent; q >= 0; q = d.nodes[q]!.parent) if (d.nodes[q]!.id) return d.nodes[q]!.id; return null; };
    expect({ html: d.html, tree: chrome[i]!.map(x => [x[0], x[1]]) }).toEqual({ html: d.html, tree: d.nodes.map((x, k) => [x.id, up(k)] as [string | null, string | null]).filter(x => x[0]) as [string, string | null][] });
    n += chrome[i]!.length;
  });
  console.log(`${n} elements compared, ${refused} boards refused before that`);
}, 40_000);
