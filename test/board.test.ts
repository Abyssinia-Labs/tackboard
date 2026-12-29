/** How large a board is and where it stands, and the list of keys. */
import { expect, test } from "bun:test";
import { join } from "node:path";
import { KEYS } from "../src/ui/keys";
import { fitAll, leftOf, most, placeOf, scaleOf, seenAround, shapeOf, topOf } from "../src/ui/layout";

test("a board grows to fill a large window, and a phone doesn't fill a wall", () => {
  expect(scaleOf({ w: 1200, h: 800 }, 1944, 1241)).toBe(1.5); expect(scaleOf({ w: 1440, h: 900 }, 1944, 1241)).toBeCloseTo(1.35);
  expect(scaleOf({ w: 390, h: 844 }, 1944, 1241)).toBeCloseTo(1.25, 2); expect(scaleOf({ w: 1440, h: 3600 }, 1944, 1241)).toBeCloseTo(1.35);
  // Growing never turns a board that was shown whole into one that scrolls.
  expect(scaleOf({ w: 1200, h: 1900 }, 1944, 1241)).toBeCloseTo(1241 / 1900, 2);
  for (const w of [320, 390, 768, 1200, 1440, 2400]) for (const h of [300, 844, 1600, 5000]) for (const [rw, rh] of [[351, 500], [1136, 844], [1944, 1241], [3136, 1400]] as const) { const k = scaleOf({ w, h }, rw, rh); expect(k).toBeLessThanOrEqual(most({ w })); expect(w * k).toBeLessThanOrEqual(rw + .01); expect(Math.abs(w * k - Math.round(w * k))).toBeLessThan(1e-6); }
  expect(fitAll([{ w: 390, h: 844 }, { w: 390, h: 844 }], 1944, 1241).scale).toBeCloseTo(1.25);
  // A small picture is as wide as its name needs, and the row still fits.
  for (const [w, h] of [[736, 560], [736, 790], [366, 600]] as const) { const bs = [1440, 390, 1440, 1440, 390, 1440].map(x => ({ w: x, h: x === 390 ? 800 : 900 })), { scale, rows } = fitAll(bs, w, h); expect(scale).toBeGreaterThan(0); for (const r of rows) expect(r.reduce((a, i) => a + Math.max(120, bs[i]!.w * scale), 24 * (r.length - 1))).toBeLessThanOrEqual(w + .01); }
});
test("a board stands in the middle, and one that is too large starts at the top left", () => {
  expect(placeOf({ w: 390, h: 844 }, 1, 1136, 844)).toEqual({ x: 373, y: 0 }); expect(placeOf({ w: 1200, h: 800 }, 1.5, 1944, 1241)).toEqual({ x: 72, y: 20 });
  expect(placeOf({ w: 1440, h: 3600 }, 1, 1136, 844)).toEqual({ x: 0, y: 0 });
});
test("what can be seen around a board is the room beside the list, wherever the board stands or is scrolled to", () => {
  const left = leftOf(1104, 1440, 24); expect(left).toBe(312);
  expect(seenAround({ left: 661, top: 24 }, left, 1104, 830)).toEqual({ x: -345, y: 8, right: 751, bottom: 798 });
  expect(seenAround({ left: 88, top: -300 }, left, 1104, 830)).toEqual({ x: 228, y: 308, right: 1324, bottom: 1122 });
});
test("the README lists the same keys as the page", async () => {
  const text = await Bun.file(join(import.meta.dir, "../README.md")).text(), rows = [...text.slice(text.indexOf("| Key | |")).split("\n\n")[0]!.matchAll(/^\| (.+?) \| (.+?) \|$/gm)].slice(1).map(m => [m[1], m[2]]);
  expect(rows).toEqual(KEYS.map(k => [k.keys.join(" "), k.does])); expect(new Set(KEYS.map(k => k.keys.join(" "))).size).toBe(KEYS.length);
});
test("a small picture shows the top of a long page, and all of any other board", () => {
  expect(topOf({ w: 1440, h: 3600 })).toEqual({ w: 1440, h: 1152, more: true }); expect(topOf({ w: 390, h: 2600 })).toEqual({ w: 390, h: 844, more: true });
  for (const b of [{ w: 1440, h: 900 }, { w: 768, h: 1024 }, { w: 390, h: 844 }, { w: 360, h: 820 }]) expect(topOf(b)).toEqual({ ...b, more: false });
});
test("a board's icon tells a long page from a phone", () => {
  const phone = shapeOf({ w: 390, h: 844 }), page = shapeOf({ w: 1440, h: 3600 }), far = shapeOf({ w: 390, h: 2600 });
  expect(phone.x).toBe(8); expect(page).toEqual({ x: 15, y: 17, open: true }); expect(far).toEqual({ x: 8, y: 17, open: true }); expect(phone.open).toBe(false); expect(shapeOf({ w: 1440, h: 900 })).toMatchObject({ x: 17, open: false });
});
