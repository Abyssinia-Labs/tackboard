/**
 * Draws a QR code: what a phone's camera reads. Only the sizes a phone's link needs, from 33 to 41 squares a side, with the
 * lowest level of error correction, since it is read off a screen. After ISO/IEC 18004.
 */
type Size = { version: number; /** Bytes that say something, in one block, and those that correct it. */ data: number; fix: number; blocks: number };
const SIZES: Size[] = [{ version: 4, data: 80, fix: 20, blocks: 1 }, { version: 5, data: 108, fix: 26, blocks: 1 }, { version: 6, data: 68, fix: 18, blocks: 2 }];

const EXP = new Uint8Array(512), LOG = new Uint8Array(256); for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x = (x << 1) ^ (x & 128 ? 0x11d : 0); }
const times = (a: number, b: number) => (a && b ? EXP[LOG[a]! + LOG[b]!]! : 0);
/** Reed-Solomon: what is left of the data after dividing it by a polynomial of this length. */
function fixes(data: number[], n: number): number[] {
  let g = [1]; for (let i = 0; i < n; i++) g = [...g, 0].map((c, k) => c ^ times(g[k - 1] ?? 0, EXP[i]!)); const left = [...data, ...Array<number>(n).fill(0)];
  for (let i = 0; i < data.length; i++) { const c = left[i]!; if (c) g.forEach((x, k) => { left[i + k]! ^= times(x, c); }); } return left.slice(data.length);
}
const MASKS: ((x: number, y: number) => boolean)[] = [(x, y) => (x + y) % 2 === 0, (_, y) => y % 2 === 0, x => x % 3 === 0, (x, y) => (x + y) % 3 === 0, (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0, (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0];

/** Rows of squares, true where it is dark. */
export function qr(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text), s = SIZES.find(s => bytes.length + 2 <= s.data * s.blocks); if (!s) throw new Error("Too long for a code.");
  const room = s.data * s.blocks, bits = [0, 1, 0, 0, ...[bytes.length, ...bytes].flatMap(b => [7, 6, 5, 4, 3, 2, 1, 0].map(i => (b >> i) & 1)), 0, 0, 0, 0], all: number[] = []; for (let i = 0; i < bits.length; i += 8) all.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  for (let i = 0; all.length < room; i++) all.push(i % 2 ? 0x11 : 0xec);
  const parts = Array.from({ length: s.blocks }, (_, i) => all.slice(i * s.data, (i + 1) * s.data)), more = parts.map(p => fixes(p, s.fix)), woven = (of: number[][], n: number) => Array.from({ length: n }, (_, i) => of.map(b => b[i]!)).flat(), words = [...woven(parts, s.data), ...woven(more, s.fix)];

  const n = 17 + 4 * s.version, m = Array.from({ length: n }, () => Array<boolean | null>(n).fill(null)), put = (x: number, y: number, on: boolean) => { if (x >= 0 && y >= 0 && x < n && y < n) m[y]![x] = on; };
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]] as const) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)); put(cx + dx, cy + dy, d !== 2 && d !== 4); }
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) put(n - 7 + dx, n - 7 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  for (let i = 8; i < n - 8; i++) { put(i, 6, i % 2 === 0); put(6, i, i % 2 === 0); }
  /** Says which level and which mask it has, twice. */
  const about = (to: (boolean | null)[][], mask: number) => {
    const d = (1 << 3) | mask; let r = d; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >> 9) * 0x537); const f = ((d << 10) | r) ^ 0x5412, bit = (i: number) => ((f >> i) & 1) === 1;
    for (let i = 0; i < 6; i++) { to[i]![8] = bit(i); to[8]![5 - i] = bit(9 + i); } to[7]![8] = bit(6); to[8]![8] = bit(7); to[8]![7] = bit(8);
    for (let i = 0; i < 8; i++) to[8]![n - 1 - i] = bit(i); for (let i = 8; i < 15; i++) to[n - 15 + i]![8] = bit(i); to[n - 8]![8] = true;
  };
  about(m, 0); const free = m.map(r => r.map(c => c === null)); let k = 0;
  for (let right = n - 1; right > 0; right -= 2) { if (right === 6) right--; const up = ((n - 1 - right) >> 1) % 2 === 0; for (let i = 0; i < n; i++) for (const x of [right, right - 1]) { const y = up ? n - 1 - i : i; if (free[y]![x]) { m[y]![x] = ((words[k >> 3] ?? 0) >> (7 - (k & 7)) & 1) === 1; k++; } } }
  let best: boolean[][] = [], least = Infinity;
  MASKS.forEach((mask, i) => { const t = m.map((r, y) => r.map((c, x) => (free[y]![x] ? c !== mask(x, y) : c!))); about(t, i); const w = worse(t); if (w < least) { least = w; best = t; } }); return best;
}
/** How hard it is to read: long runs, blocks, what looks like a corner, and too much of one colour. */
function worse(m: boolean[][]): number {
  const n = m.length; let w = 0, dark = 0; const lines = [...m, ...m.map((_, x) => m.map(r => r[x]!))].map(r => r.map(Number).join(""));
  for (const l of lines) { for (const run of l.match(/0{5,}|1{5,}/g) ?? []) w += run.length - 2; for (const p of ["10111010000", "00001011101"]) for (let i = l.indexOf(p); i >= 0; i = l.indexOf(p, i + 1)) w += 40; }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { if (m[y]![x]) dark++; if (x && y && m[y]![x] === m[y - 1]![x] && m[y]![x] === m[y]![x - 1] && m[y]![x] === m[y - 1]![x - 1]) w += 3; }
  return w + 10 * Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5);
}
/** The same as one shape, with a square of air around it. */
export const shapeOf = (m: boolean[][]) => m.map((r, y) => { let d = ""; for (let x = 0; x < r.length; x++) if (r[x]) { let w = 1; while (r[x + w]) w++; d += `M${x + 1} ${y + 1}h${w}v1h-${w}z`; x += w; } return d; }).join("");
