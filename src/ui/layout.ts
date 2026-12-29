/** Where things go. Pure, so it is tested without a browser. */
import { inApp } from "./app";
import type { Box } from "./lib";

/** The sidebar, open and closed, where the Mac app's window has its buttons above it; what is said about the open board, beside the closed one; and the window that is too small for a sidebar. */
export const LIST = 288, RAIL = inApp ? 84 : 56, SAID = 278, SMALL = 900;
/** The air at the edge of the pages you look over, by how wide the window is, and around an open board, which keeps more of it. `--air` in styles.css is the same. */
export const airOf = (wide: number) => (wide < 560 ? 18 : wide < SMALL ? 28 : wide < 2000 ? 40 : 72), boardAir = (wide: number) => (wide < SMALL ? 12 : 24);
/** Between a design and its built page beside it. */
export const PAIR = 24;
/** Where the sidebar ends, and the boards' side of the page starts. */
export const sideOf = (shut: boolean, said: boolean) => (!shut ? LIST : RAIL + (said ? SAID : 0));

type Span = { y: number; h: number };
/**
 * How far the list is scrolled to have the open board's card in view, moving as little as it can. A card that is too tall
 * shows from its top, or further down if its main button would be out of view.
 */
export function keepIn(view: Span, card: Span, main: Span | null, air = 4): number {
  const top = card.y - air, end = card.y + card.h + air - view.h; let y = view.y;
  if (y < Math.min(top, end) || y > Math.max(top, end)) y = end < top ? Math.max(end, Math.min(top, y)) : top;
  return Math.max(0, main ? Math.min(main.y - air, Math.max(main.y + main.h + air - view.h, y)) : y);
}

/** About how tall these lines of the list are. A long name takes two lines, and a group and what follows it have some room above them. */
export const tallOf = (rows: { name: string; inside?: boolean; apart?: boolean }[]) => rows.reduce((a, r) => a + (r.name.length > (r.inside ? 24 : 26) ? 51 : 31) + (r.apart ? 7 : 0), 0);
/** What the list has around its lines: its title above, and what comes next below. */
export const AROUND = 206;

/** Where something came from, as a transform of where it is now. Null when there is nothing to see: it didn't move, or it's off screen. */
export function glide(from: Box, to: Box, tall: number): string | null {
  const seen = (b: Box) => b.y < tall && b.y + b.h > 0, k = from.w && to.w ? from.w / to.w : 1, x = from.x - to.x, y = from.y - to.y;
  if (!seen(from) && !seen(to)) return null;
  return Math.abs(x) < .5 && Math.abs(y) < .5 && Math.abs(k - 1) < .001 ? null : `translate(${x}px, ${y}px) scale(${k})`;
}

/** Where on the board the pointer is, measured by how large the board is drawn right now: while it glides that isn't its final size. */
export function spotOf(p: { x: number; y: number }, drawn: { left: number; top: number; width: number }, b: { w: number; h: number }): { x: number; y: number } {
  const k = drawn.width / b.w || 1, within = (n: number, most: number) => Math.max(0, Math.min(most, n));
  return { x: within((p.x - drawn.left) / k, b.w), y: within((p.y - drawn.top) / k, b.h) };
}

export type Turn = { board: number; /** They show, in the sidebar or beside it. */ open: boolean; /** Beside the closed one. */ beside?: boolean };
/**
 * Whether the comments beside a closed sidebar show by themselves. They do when it's your turn, and the board makes room for them.
 * But if it becomes your turn while you are at the board or writing, they wait until you are done, so it never moves away under you.
 * For the same reason they stay a little longer after you decided the last thing.
 */
export const comes = (was: Turn | null, now: { board: number; mine: boolean; busy: boolean }): boolean => (now.mine ? was?.board !== now.board || was.open || !now.busy : now.busy && was?.board === now.board && !!was.beside);

/** The line under the board, with its size and the hint. Part of it lies in the air that is there anyway. `--strip` in styles.css is the same. */
export const stripOf = (wide: number) => (wide < SMALL ? 40 : 70);

/**
 * How large a board may get. At 150% body text is as large as a small heading, and more says nothing new about a design.
 * A phone is held in the hand: at 100% it is already larger than life, so it stops at 125%.
 */
export const most = (b: { w: number }) => (b.w < 600 ? 1.25 : 1.5);

/** In a small window: how tall two versions, the buttons under them and the air around them are. The board gets the rest. On a phone their names take two lines. */
export const choiceOf = (vw: number) => (vw <= 640 ? 346 : 290);

/** The whole board on screen, unless that would make it too small to read: then it's as wide as fits, and scrolls. `least` is how small it may get before that. */
export function scaleOf(b: { w: number; h: number }, w: number, h: number, least = .62): number {
  const wide = Math.min(most(b), w / b.w), whole = Math.min(wide, h / b.h);
  const k = whole >= .7 || whole >= Math.min(1, wide) * least ? whole : wide;
  return Math.max(1, Math.floor(b.w * k)) / b.w; // Whole pixels across, so its edge is sharp.
}

/** What is said above each of two pictures side by side. */
export const CAPTION = 32;
/** The scale at which a design and its built page stand side by side. 0 when they wouldn't be at least as large as they are: then one at a time shows more. */
export function pairOf(b: { w: number; h: number }, w: number, h: number): number { const k = Math.min(most(b), (w - PAIR) / 2 / b.w, (h - CAPTION) / b.h); return k < 1 ? 0 : Math.floor(b.w * k) / b.w; }

/** The air between boards that stand side by side at their full size. */
export const BETWEEN = 40;
/** Boards that belong together all fit side by side, as large as they were drawn and with their names above. Then you can comment on every one of them without going from board to board. */
export const abreast = (boards: { w: number; h: number }[], w: number, h: number): boolean => boards.length > 1 && boards.reduce((a, b) => a + b.w, BETWEEN * (boards.length - 1)) <= w && Math.max(...boards.map(b => b.h)) + CAPTION <= h;

/** In the middle of what is left, both ways: boards of one size then lie on the same spot, and going from one to the next shows only what differs. One that is too large starts at the top left. */
export function placeOf(b: { w: number; h: number }, k: number, w: number, h: number): { x: number; y: number } {
  return { x: Math.max(0, Math.floor((w - b.w * k) / 2)), y: Math.max(0, Math.floor((h - b.h * k) / 2)) };
}

/** Where the room beside the list starts on the screen. It ends at the air on the right, however wide the list is. */
export const leftOf = (room: number, vw: number, air: number) => vw - air - room;
/** What can be seen around a board, in the board's own place on the screen: `left` is where the room beside the list starts. */
export function seenAround(stage: { left: number; top: number }, left: number, room: number, bottom: number): { x: number; y: number; right: number; bottom: number } {
  return { x: left - stage.left + 4, y: Math.max(0, -stage.top) + 8, right: left + room - stage.left - 4, bottom: bottom - stage.top - 8 };
}

/** A board for a phone, by its width: also one that scrolls a long way. */
export const phone = (b: { w: number; h: number }) => b.w < 700 && b.w < b.h;
/** What a small picture shows of a board. Whole, a long page would be a sliver, so it shows the top: about a screen, and `more` says that it goes on. */
export function topOf(b: { w: number; h: number }): { w: number; h: number; more: boolean } {
  const [long, shown] = phone(b) ? [2.6, 844 / 390] : [1.6, .8]; return b.h > b.w * long ? { w: b.w, h: Math.round(b.w * shown), more: true } : { w: b.w, h: b.h, more: false };
}
/** A board's icon: its own shape, within 17 by 17. A long page is as tall as that and open at its end, narrow for a phone and wide for anything else. */
export function shapeOf(b: { w: number; h: number }): { x: number; y: number; open: boolean } {
  if (topOf(b).more) return { x: phone(b) ? 8 : 15, y: 17, open: true };
  const k = 17 / Math.max(b.w, b.h); return { x: Math.max(8, b.w * k), y: Math.max(8, b.h * k), open: false };
}

/** The scale at which these fit side by side. A small one still takes the room its name needs. 0 when there isn't even that. */
function besides(ws: number[], w: number, least = 120): number {
  for (let free = ws, room = w; ; ) { const k = room / free.reduce((a, x) => a + x, 0), wide = free.filter(x => x * k >= least); if (room <= 0 || !wide.length) return ws.length === 1 && w > 0 ? w / ws[0]! : 0; if (wide.length === free.length) return k; room -= least * (free.length - wide.length); free = wide; }
}
/** Boards side by side, each as large as it can be with all of them on one screen. */
export function fitAll(boards: { w: number; h: number }[], w: number, h: number, gap = 32, label = 28): { scale: number; rows: number[][] } {
  let best = { scale: 0, rows: [] as number[][] }; const top = Math.min(...boards.map(most));
  for (let across = 1; across <= boards.length; across++) {
    const rows: number[][] = []; for (let i = 0; i < boards.length; i += across) rows.push(boards.slice(i, i + across).map((_, j) => i + j));
    // One scale for all, so a phone beside a desktop looks like a phone.
    const wide = Math.min(...rows.map(r => besides(r.map(i => boards[i]!.w), w - gap * (r.length - 1)))), tall = (h - rows.length * label - gap * (rows.length - 1)) / rows.reduce((a, r) => a + Math.max(...r.map(i => boards[i]!.h)), 0);
    const scale = Math.min(top, wide, tall); if (scale > best.scale + .001) best = { scale, rows };
  }
  return best;
}

/** The pictures of a design with many boards, when they don't all fit: this wide, and never taller than this. */
export const CELL = 240, TALLEST = 178;
/**
 * Many boards, in their groups, at the largest scale at which all of them are on one screen: a wide window gets larger pictures
 * instead of one thin row. Null when they would come out smaller than in a page of small pictures that scrolls.
 */
export function fillAll(groups: { named: boolean; boards: { w: number; h: number }[] }[], w: number, h: number, gap = 32, label = 28, between = 28, head = 32): { scale: number; rows: number[][][] } | null {
  const all = groups.flatMap(g => g.boards), wide = (b: { w: number }, k: number) => Math.max(120, Math.floor(b.w * k));
  const lay = (k: number) => groups.map(g => { const rows: number[][] = []; let left = -1; g.boards.forEach((b, i) => { const x = wide(b, k); if (left < x + gap) { rows.push([i]); left = w - x; } else { rows[rows.length - 1]!.push(i); left -= x + gap; } }); return rows; });
  const fits = (k: number) => all.every(b => b.w * k <= w) && lay(k).reduce((a, rows, i) => a + (groups[i]!.named ? head : 0) + rows.reduce((a, r) => a + label + Math.max(...r.map(j => groups[i]!.boards[j]!.h)) * k + between, 0), -between) <= h;
  let low = 0, high = Math.min(...all.map(most)); if (fits(high)) low = high; else for (let i = 0; i < 24; i++) { const k = (low + high) / 2; if (fits(k)) low = k; else high = k; }
  return all.every(b => low >= Math.min(CELL / b.w, TALLEST / b.h)) ? { scale: low, rows: lay(low) } : null;
}

/** Beside what it is about, never over it if there is any other place: under it, above it, right, left. */
export function placeBeside(at: Box, size: { w: number; h: number }, room: { x: number; y: number; right: number; bottom: number }, gap = 14): { x: number; y: number } {
  const x = Math.max(room.x, Math.min(at.x + at.w - size.w, room.right - size.w)), y = Math.max(room.y, Math.min(at.y, room.bottom - size.h));
  if (at.y + at.h + gap + size.h <= room.bottom && at.y + at.h + gap >= room.y) return { x, y: at.y + at.h + gap };
  if (at.y - gap - size.h >= room.y && at.y - gap <= room.bottom) return { x, y: at.y - gap - size.h };
  if (at.x + at.w + gap + size.w <= room.right) return { x: at.x + at.w + gap, y };
  if (at.x - gap - size.w >= room.x) return { x: at.x - gap - size.w, y };
  return { x: room.right - size.w, y: room.bottom - size.h };
}

/**
 * Where the name of what you point at goes: outside its outline, first where it covers nothing (`busy` says so), never under
 * the pointer. When all of the outline's outside is off the screen, it goes in the corner farthest from the pointer.
 */
export function placeName(at: Box, size: { w: number; h: number }, room: { x: number; y: number; right: number; bottom: number }, pointer: { x: number; y: number }, busy: (r: Box) => boolean = () => false, gap = 6): { x: number; y: number } {
  const x = Math.max(room.x, Math.min(at.x, room.right - size.w)), y = Math.max(room.y, Math.min(at.y, room.bottom - size.h)), end = Math.max(room.x, Math.min(at.x + at.w - size.w, room.right - size.w));
  const above = at.y - gap - size.h, below = at.y + at.h + gap;
  const all = [{ x, y: above }, { x, y: below }, { x: end, y: above }, { x: end, y: below }, { x: at.x + at.w + gap, y }, { x: at.x - gap - size.w, y }]
    .filter(p => p.x >= room.x && p.y >= room.y && p.x + size.w <= room.right && p.y + size.h <= room.bottom && !(pointer.x > p.x - 8 && pointer.x < p.x + size.w + 8 && pointer.y > p.y - 8 && pointer.y < p.y + size.h + 8));
  const best = all.find(p => !busy({ ...p, ...size })) ?? all[0]; if (best) return best;
  const l = Math.max(at.x, room.x) + gap, t = Math.max(at.y, room.y) + gap, r = Math.min(at.x + at.w, room.right) - gap - size.w, b = Math.min(at.y + at.h, room.bottom) - gap - size.h;
  return { x: pointer.x > (l + r + size.w) / 2 ? l : r, y: pointer.y > (t + b + size.h) / 2 ? t : b };
}
