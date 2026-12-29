/**
 * Where two pictures of the same size differ, as areas. The built page is drawn by another browser, or by the same one at
 * another sharpness, so what is only off by a pixel or has softer edges is the same. Pure, so it is tested without a browser.
 */
export type Area = { x: number; y: number; w: number; h: number };
export type Pixels = { data: ArrayLike<number>; width: number; height: number };

const CELL = 8, /** How far something may be off, in pixels. */ SOFT = 2, /** How far apart two colours have to be, of 255. */ FAR = 48, /** Pixels in a square that make it different. */ FEW = 4, /** Squares that may lie between two parts of one area. */ GAP = 2, /** What moved by no more than this only made room for something else. */ NEAR = 16, /** How much of what is drawn there may be off, and it still is the same thing: words, that fill little of their place, as well as a button. */ LOST = .05;
/** More of the page's words and edges than this, and it isn't details that differ but the page. */
export const MUCH = .35;

const apart = (p: Pixels, i: number, q: Pixels, j: number) => Math.max(Math.abs(p.data[i]! - q.data[j]!), Math.abs(p.data[i + 1]! - q.data[j + 1]!), Math.abs(p.data[i + 2]! - q.data[j + 2]!));
/** Nothing right around there is like it, or around the place `dx` and `dy` away. */
function alone(p: Pixels, q: Pixels, x: number, y: number, dx = 0, dy = 0): boolean {
  const i = (y * p.width + x) * 4, u = x + dx, v = y + dy, w = q.width, h = q.height;
  if (u >= 0 && v >= 0 && u < w && v < h && apart(p, i, q, (v * w + u) * 4) <= FAR) return false;
  for (let m = Math.max(0, v - SOFT); m <= Math.min(h - 1, v + SOFT); m++) for (let n = Math.max(0, u - SOFT); n <= Math.min(w - 1, u + SOFT); n++) if (apart(p, i, q, (m * w + n) * 4) <= FAR) return false;
  return true;
}
/** What of a place both pictures have. */
const inBoth = (r: Area, a: Pixels, b: Pixels): Area => { const x = Math.max(0, Math.floor(r.x)), y = Math.max(0, Math.floor(r.y)); return { x, y, w: Math.max(0, Math.min(a.width, b.width, Math.ceil(r.x + r.w)) - x), h: Math.max(0, Math.min(a.height, b.height, Math.ceil(r.y + r.h)) - y) }; };
/** What is in this place of `a` is in `b` as well, only a little further along: something beside it took more room, or less. */
export function moved(a: Pixels, b: Pixels, at: Area): boolean {
  const r = inBoth(at, a, b), ground = (r.y * a.width + r.x) * 4; let ink = 0; for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (apart(a, ground, a, (y * a.width + x) * 4) > FAR) ink++;
  const most = ink * LOST; if (!ink) return false;
  const same = (dx: number, dy: number) => { let n = 0; for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (alone(a, b, x, y, dx, dy) && ++n > most) return false; return true; };
  for (let d = 1; d <= NEAR; d++) if (same(d, 0) || same(-d, 0) || same(0, d) || same(0, -d)) return true; return false;
}
/** Nothing is in this place but one colour. */
export function empty(p: Pixels, at: Area): boolean {
  const r = inBoth(at, p, p), first = (r.y * p.width + r.x) * 4; for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (apart(p, first, p, (y * p.width + x) * 4) > 24) return false; return true;
}

/** The areas, from top to bottom. Null when the two are laid out differently, so that a list of places would say nothing. */
export function differ(a: Pixels, b: Pixels): Area[] | null {
  const w = Math.min(a.width, b.width), h = Math.min(a.height, b.height), cols = Math.ceil(w / CELL), rows = Math.ceil(h / CELL), off = new Uint16Array(cols * rows), busy = new Uint8Array(cols * rows);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = ((y / CELL) | 0) * cols + ((x / CELL) | 0);
    if (!busy[c] && x + 1 < w && (apart(a, (y * a.width + x) * 4, a, (y * a.width + x + 1) * 4) > 24 || apart(b, (y * b.width + x) * 4, b, (y * b.width + x + 1) * 4) > 24)) busy[c] = 1;
    if (alone(a, b, x, y) || alone(b, a, x, y)) off[c]!++;
  }
  const on = Uint8Array.from(off, n => (n >= FEW ? 1 : 0)); let differs = 0, all = 0; for (let c = 0; c < on.length; c++) if (busy[c]) { all++; if (on[c]) differs++; }
  if (all && differs / all > MUCH) return null;
  const out: Area[] = [];
  for (let c = 0; c < on.length; c++) {
    if (on[c] !== 1) continue; const line = [c]; on[c] = 2; let x0 = cols, y0 = rows, x1 = 0, y1 = 0, n = 0;
    while (line.length) {
      const at = line.pop()!, x = at % cols, y = (at / cols) | 0; n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (let m = Math.max(0, y - GAP); m <= Math.min(rows - 1, y + GAP); m++) for (let k = Math.max(0, x - GAP); k <= Math.min(cols - 1, x + GAP); k++) if (on[m * cols + k] === 1) { on[m * cols + k] = 2; line.push(m * cols + k); }
    }
    if (n > 1) out.push({ x: x0 * CELL, y: y0 * CELL, w: Math.min(w, (x1 + 1) * CELL) - x0 * CELL, h: Math.min(h, (y1 + 1) * CELL) - y0 * CELL });
  }
  return out;
}
