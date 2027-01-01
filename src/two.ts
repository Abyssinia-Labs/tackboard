/**
 * Two versions of one part of a board, told apart by what a person sees: the words, the look or the place. Whatever can't be
 * told for sure is "the first" and "the second". Pure, so it is tested without a browser, and the page and the service say the same.
 */

/** What people call an element, by its tag. */
export const KIND: Record<string, string> = { a: "link", button: "button", img: "image", input: "field", textarea: "field", select: "menu", svg: "icon", nav: "navigation", header: "header", footer: "footer", ul: "list", ol: "list", table: "table", form: "form", label: "label", section: "section", aside: "sidebar" };
/** The same, when there has to be a word for it. `plain`: there is nothing in it but words. */
export const kindOf = (tag: string, role: string | null, plain: boolean) => (role === "button" ? role : /^h[1-6]$/.test(tag) ? "heading" : KIND[tag] ?? (plain ? "text" : "part"));

/** Red, green, blue and how solid, each 0 to 255. */
export type Paint = [number, number, number, number];
/** One version, as it is seen. `look` is there when the two differ in this element alone. */
export type Seen = { kind: string; lines: string[]; look: { /** Null: a picture or a gradient. */ back: Paint | null; ink: Paint; font: number; box: { x: number; y: number; w: number; h: number } } | null };
type Name = { /** Over the button and by itself. */ title: string; /** After "Keep". */ keep: string };
type Pair = [Name, Name];

const LONG = 32;
export const tidy = (text: string) => text.split("\n").map(l => l.replace(/\s+/g, " ").trim()).filter(l => /[\p{L}\p{N}]/u.test(l));
const cut = (t: string) => (t.length > LONG ? `${t.slice(0, LONG + 1).replace(/[\s,;:.]+\S*$/, "")}…` : t), quote = (t: string) => `“${cut(t)}”`;
/** A sentence that ends in a quote with its own full stop needs no other. */
const end = (s: string) => (/[.!?…]”$/.test(s) ? s : `${s}.`);
const big = (s: string) => s.replace(/^./, c => c.toUpperCase()), an = (s: string) => `${/^[aeiou]/.test(s) ? "an" : "a"} ${s}`;
/** Both shortened, but never so that the difference is cut off: then each starts just before it. */
function quotes(a: string, b: string): [string, string] | null {
  if (cut(a) !== cut(b)) return [quote(a), quote(b)];
  const x = a.split(" "), y = b.split(" "); let n = 0; while (n < x.length && x[n] === y[n]) n++;
  const from = (w: string[]) => `“…${cut(w.slice(Math.max(0, n - 2)).join(" "))}”`, both: [string, string] = [from(x), from(y)]; return both[0] === both[1] ? null : both;
}

const named = (title: string, keep: string): Name => ({ title, keep }), one = (word: string) => named(big(word), `the ${word} one`), at = (where: string) => named(big(where), `the one ${where}`), having = (what: string) => named(big(what), `the one with ${what}`);
/** The first of `less` and `more` is for whichever has less of it. */
const by = (d: number, less: Name, more: Name): Pair => (d > 0 ? [less, more] : [more, less]);

/** Lightness, strength and hue, the way the eye has them (OKLCH). */
function eye([r, g, b]: Paint) {
  const [x, y, z] = [r, g, b].map(c => (c / 255 <= .04045 ? c / 255 / 12.92 : ((c / 255 + .055) / 1.055) ** 2.4)) as [number, number, number];
  const l = Math.cbrt(.4122214708 * x + .5363325363 * y + .0514459929 * z), m = Math.cbrt(.2119034982 * x + .6806995451 * y + .1073969566 * z), s = Math.cbrt(.0883024619 * x + .2817188376 * y + .6299787005 * z);
  const p = 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, q = .0259040371 * l + .7827717662 * m - .808675766 * s; return { l: .2104542553 * l + .793617785 * m - .0040720468 * s, c: Math.hypot(p, q), h: ((Math.atan2(q, p) * 180) / Math.PI + 360) % 360 };
}
/** From and to which hue, and from and to which lightness, everybody uses the same word. Between them people differ, so there is none. */
const HUES: [string, number, number, number, number][] = [["red", 14, 36, .35, .68], ["brown", 40, 80, .3, .55], ["orange", 46, 68, .62, .85], ["yellow", 88, 112, .78, 1], ["green", 128, 164, .3, .95], ["blue", 238, 268, .3, .85], ["purple", 288, 316, .3, .8], ["pink", 340, 360, .62, .9]];
export function colour(p: Paint): string | null {
  const { l, c, h } = eye(p); if (p[3] < 255) return null;
  if (c < .035) return l >= .95 ? "white" : l <= .3 ? "black" : l >= .4 && l <= .88 ? "grey" : null;
  return c < .06 ? null : HUES.find(([, from, to, dark, light]) => h >= from && h <= to && l >= dark && l <= light)?.[0] ?? null;
}
/** Two colours that can be told apart in words, or else at least which is lighter. */
function colours(a: Paint, b: Paint): [string, string] | null {
  if (a[3] < 255 || b[3] < 255) return null; const x = colour(a), y = colour(b); if (x && y && x !== y) return [x, y];
  const d = eye(b).l - eye(a).l; return Math.abs(d) < .08 ? null : d > 0 ? ["darker", "lighter"] : ["lighter", "darker"];
}
const differ = (a: Paint, b: Paint) => a.some((n, i) => n !== b[i]);

function byLook(a: NonNullable<Seen["look"]>, b: NonNullable<Seen["look"]>, lines: number): Pair | null {
  if (a.back && b.back && differ(a.back, b.back)) {
    const none = named("No background", "the one without a background"), some = (p: Paint) => (w => (w ? one(w) : having("a background")))(colour(p));
    if (!a.back[3] && b.back[3] === 255) return [none, some(b.back)]; if (!b.back[3] && a.back[3] === 255) return [some(a.back), none];
    const c = colours(a.back, b.back); if (c) return [one(c[0]), one(c[1])];
  }
  if (lines && differ(a.ink, b.ink)) { const c = colours(a.ink, b.ink); if (c) return [having(`${c[0]} text`), having(`${c[1]} text`)]; }
  if (lines === 1 && Math.abs(b.font - a.font) >= 1) return by(b.font - a.font, having("smaller text"), having("larger text"));
  const grew = (x: number, y: number) => (Math.abs(y - x) > Math.max(2, x * .02) ? Math.sign(y - x) : 0), w = grew(a.box.w, b.box.w), h = grew(a.box.h, b.box.h);
  if (w && h) return w === h ? by(w, one("smaller"), one("larger")) : null;
  if (w || h) return w ? by(w, one("narrower"), one("wider")) : by(h, one("shorter"), one("taller"));
  const x = b.box.x - a.box.x, y = b.box.y - a.box.y; if (Math.max(Math.abs(x), Math.abs(y)) < 4) return null;
  return Math.abs(x) >= Math.abs(y) ? by(x, at("further left"), at("further right")) : by(y, at("higher up"), at("lower down"));
}
function byWords(a: string[], b: string[]): Pair | null {
  const x = a.find(l => !b.includes(l)), y = b.find(l => !a.includes(l)); if (x && y) return (q => q && [named(q[0], q[0]), named(q[1], q[1])])(quotes(x, y));
  const only = x ?? y; if (only) { const q = quote(only), pair: Pair = [named(`With ${q}`, `the one with ${q}`), named(`Without ${q}`, `the one without ${q}`)]; return (x ? pair : pair.reverse()) as Pair; }
  // The same words in another order.
  const i = a.length === b.length ? a.findIndex((l, i) => l !== b[i]) : -1, q = i < 0 ? null : quotes(a[i]!, b[i]!), first = (t: string) => named(`${t} first`, `the one with ${t} first`); return q && [first(q[0]), first(q[1])];
}

/** All that is said about two versions, before and after the choice. In each pair, the first is the version that is on the board. */
export type Told = { intro: string; titles: [string, string]; /** On the button. */ does: [string, string]; /** Right after. */ did: [string, string]; /** Later, in the list of what was decided. */ said: [string, string]; neither: string };
/** Null is a version without it. `whole`: the whole board is in question, not one part. `same`: one agent made both. `apart`: each was made on another Mac. */
export function tell(a: Seen | null, b: Seen | null, { whole = false, same = false, apart = false } = {}): Told {
  const x = a ?? b, kind = !x ? "part" : a && b && a.kind !== b.kind ? "part" : x.kind, line = x?.lines[0], alike = !a || !b || a.lines.join("\n") === b.lines.join("\n");
  /** By its own words only when they are the same in both. `its` is the word before it when it has none. */
  const thing = (its: "this" | "a") => (whole ? `${its === "this" ? "this" : "the"} board` : line && alike ? `the ${kind}${kind === "part" || x!.lines.length > 1 ? " with" : ""} ${quote(line)}` : kind === "part" ? `${its} part of the board` : its === "this" ? `this ${kind}` : an(kind));
  if (!whole && !a !== !b) {
    const it = line ? quote(line) : kind === "part" ? "this part" : `the ${kind}`, what = line ? it : kind === "part" ? "a part of the board" : an(kind), turned = <T>(kept: T, gone: T): [T, T] => (a ? [kept, gone] : [gone, kept]), full = line ? thing("this") : what;
    return { intro: apart ? `${big(full)} was changed on one Mac and removed on the other while they were apart.` : same ? `One version has ${full}, the other doesn’t.` : `One agent changed ${full}, and the other removed it.`, titles: turned(big(it), "Left out"), does: turned(`Keep ${it}`, `Leave out ${it}`), did: turned(end(`Kept ${it}`), end(`Left out ${it}`)), said: turned(`You kept ${what}, which the other version left out.`, end(`You left out ${what}`)), neither: `You wanted neither to keep ${what} nor to leave it out.` };
  }
  const words = a && b ? byWords(a.lines, b.lines) : null, look = !words && a?.look && b?.look ? byLook(a.look, b.look, a.lines.length) : null, pair = words ?? look, [p, q] = pair ?? [named("The first", "the first"), named("The second", "the second")];
  // Words say by themselves what it was about. "The green one" doesn't.
  const said = (yes: Name, no: Name) => end(words ? `You kept ${yes.keep}, not ${no.keep}` : `Of two versions of ${thing("a")}, you kept ${yes.keep}${look ? `, not ${no.keep}` : ""}`);
  return {
    intro: apart ? `${big(thing("this"))} was changed on both Macs while they were apart.` : same ? `There are two versions of ${thing("this")}.` : `Two agents changed ${thing("this")} at the same time.`, titles: [p.title, q.title], does: [`Keep ${p.keep}`, `Keep ${q.keep}`], did: [end(`Kept ${p.keep}`), end(`Kept ${q.keep}`)], said: [said(p, q), said(q, p)],
    neither: pair ? end(`You wanted neither ${p.keep} nor ${q.keep}`) : `You wanted neither of two versions of ${thing("a")}.`,
  };
}
