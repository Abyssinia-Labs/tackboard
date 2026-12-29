/** What pointing at a board picks, and where its name goes. */
import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { placeName } from "../src/ui/layout";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

test("a name stays off what you point at, off the pointer, and off words when it can", () => {
  const room = { x: 2, y: -14, right: 1134, bottom: 840 }, size = { w: 90, h: 22 }, hits = (a: any, b: any) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  for (const at of [{ x: 300, y: 300, w: 80, h: 30 }, { x: 0, y: 0, w: 40, h: 20 }, { x: 1100, y: 800, w: 36, h: 36 }, { x: 0, y: 0, w: 1136, h: 300 }]) {
    const pointer = { x: at.x + at.w / 2, y: at.y + 2 }, p = placeName(at, size, room, pointer); expect(hits({ ...p, ...size }, at)).toBe(false); expect(p.x).toBeGreaterThanOrEqual(2); expect(p.x + size.w).toBeLessThanOrEqual(1134); expect(p.y).toBeGreaterThanOrEqual(-14); expect(p.y + size.h).toBeLessThanOrEqual(840);
  }
  const at = { x: 300, y: 300, w: 80, h: 30 }, words = { x: 0, y: 260, w: 1136, h: 36 }; expect(placeName(at, size, room, { x: 340, y: 315 }, r => hits(r, words)).y).toBe(336);
  // The whole board: no room outside, so the corner farthest from the pointer.
  const all = { x: 0, y: -900, w: 1136, h: 3600 }, far = placeName(all, size, room, { x: 100, y: 100 }); expect(far.x).toBeGreaterThan(900); expect(far.y).toBeGreaterThan(700);
});

test.if(existsSync(CHROME))("pointing picks what you see there, not the box around it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tackboard-point-")), f = join(dir, "t.html");
  await Bun.write(join(dir, "in.ts"), `import { under } from ${JSON.stringify(join(import.meta.dir, "../src/ui/lib.ts"))}; (window as any).under = under;`);
  const js = await (await Bun.build({ entrypoints: [join(dir, "in.ts")], target: "browser" })).outputs[0]!.text(), at = (x: number, y: number, w: number, h: number, more = "") => `position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;${more}`;
  const board = `<main data-id="all" style="${at(0, 0, 800, 600, "background:#fff")}">
    <section data-id="card" style="${at(20, 20, 300, 200, "background:#eee")}"><h3 data-id="title" style="${at(20, 20, 200, 24, "margin:0")}">Fern</h3><p data-id="price" style="${at(20, 52, 200, 20, "margin:0")}">14</p><a data-id="stretched" style="${at(0, 0, 300, 200)}"></a></section>
    <div data-id="row" style="${at(400, 20, 300, 40)}"><button data-id="one" style="${at(0, 0, 100, 40)}"><b data-id="word">One</b></button><button data-id="two" style="${at(120, 0, 100, 40)}">Two</button></div>
    <div data-id="under" style="${at(400, 300, 300, 200)}">Behind</div><div data-id="sheet" style="${at(400, 300, 300, 200, "background:#fff")}"><p data-id="line" style="${at(20, 20, 100, 20, "margin:0")}">Line</p></div>
    <div data-id="dim" style="${at(0, 0, 800, 600, "background:rgba(0,0,0,.4)")}"></div></main>`;
  const points: [string, number, number, number, string][] = [["words under a stretched link", 60, 50, 6, "title"], ["a card's empty corner, under that link", 300, 200, 6, "stretched"], ["the words in a button", 430, 40, 6, "one"], ["just beside a button", 504, 40, 6, "one"], ["just beside it, without reach", 504, 40, 0, "row"], ["the middle of a gap", 510, 40, 6, "row"], ["nearer the second", 515, 40, 6, "two"], ["what lies on top, not behind", 600, 450, 6, "sheet"], ["words on it", 430, 330, 6, "line"]];
  await Bun.write(f, `<!doctype html><meta charset=utf-8><style>body{margin:0}button{padding:0;border:0}</style><body>${board}<script>${js.replace(/<\/script/g, "<\\/script")}</script><script>document.title = JSON.stringify(${JSON.stringify(points)}.map(p => under(document, p[1], p[2], { w: 800, h: 600 }, p[3])?.getAttribute("data-id")))</script>`);
  const p = Bun.spawn([CHROME, "--headless=new", `--user-data-dir=${dir}/p`, "--window-size=1000,900", "--dump-dom", `file://${f}`], { stdout: "pipe", stderr: "ignore" }), out = await new Response(p.stdout).text(); await p.exited; rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  const got = JSON.parse(/<title>(.*?)<\/title>/.exec(out)![1]!.replace(/&quot;/g, '"')) as string[]; expect(points.map((p, i) => [p[0], got[i]])).toEqual(points.map(p => [p[0], p[4]]));
}, 30_000);
