/**
 * Where Space goes. This design comes first, after the open board and going round: what needs you, then the boards you
 * haven't seen. Then what needs you in other designs, once each. What you left undecided comes round again only when all of
 * that is behind you, the longest ago first, or when an agent changed it in the meantime. Pure, so it is tested without a
 * browser.
 */
export type Stop = { slug: string; /** Changes when there is something new to look at. */ sign: string; /** For one you haven't seen as it is now: you did see it before. */ updated?: boolean };
export type Far = { ref: string; design: string; needing: Stop[] };
/** Where Space has been, by address, with what it was like then. The latest is last. */
export type Passed = ReadonlyMap<string, string>;
export type Around = { ref: string; /** The open board. */ at: string | null; /** As the list on the left has them. */ order: string[]; needing: Stop[]; fresh: Stop[]; far: Far[]; passed: Passed };
type Lead = { to: { ref: string; board: string }; passed: Passed };
/** What needs you in other designs while Space still has something here. It leads to the first of them. */
export type Beyond = Lead & { n: number; designs: number; /** The first one's name. */ design: string };
export type Step =
  | Lead & { kind: "need" | "new" | "far" | "again"; /** How many there are, the next one included. */ n: number; /** How many of the new ones you had seen before. */ updated: number; design: string; /** The open board needs you too. */ mine: boolean; beyond: Beyond | null }
  /** Only the open board needs you, or nothing does. */
  | { kind: "here" | "none" };

export function step({ ref, at, order, needing, fresh, far, passed }: Around): Step {
  const i = at === null ? -1 : order.indexOf(at), turn = (s: Stop) => { const k = order.indexOf(s.slug); return k > i ? k : k + order.length; };
  const after = (all: Stop[]) => all.filter(s => s.slug !== at).sort((a, b) => turn(a) - turn(b)), key = (r: string, s: Stop) => `${r}/${s.slug}`, ahead = (r: string, all: Stop[]) => all.filter(s => passed.get(key(r, s)) !== s.sign);
  const open = needing.find(s => s.slug === at), mine = !!open, rest = after(needing);
  /** Where a press leads is behind you from then on, whatever the page finds there. So Space can't go back and forth before it has been everywhere. */
  const lead = (r: string, to: Stop): Lead => {
    const p = new Map(passed), mark = (k: string, sign: string) => { p.delete(k); p.set(k, sign); };
    if (open) mark(key(ref, open), open.sign); mark(key(r, to), to.sign); return { to: { ref: r, board: to.slug }, passed: p };
  };
  const go = (kind: "need" | "new" | "far" | "again", all: Stop[], r: string, design = "", beyond: Beyond | null = null): Step => ({ kind, n: all.length, updated: all.filter(s => s.updated).length, design, mine, beyond, ...lead(r, all[0]!) });
  const others = far.map(f => ({ ...f, needing: ahead(f.ref, f.needing) })).filter(f => f.needing.length), first = others[0];
  const beyond = first ? { n: others.reduce((a, f) => a + f.needing.length, 0), designs: others.length, design: first.design, ...lead(first.ref, first.needing[0]!) } : null;
  const need = ahead(ref, rest); if (need.length) return go("need", need, ref, "", beyond);
  const unseen = ahead(ref, after(fresh.filter(s => !needing.some(x => x.slug === s.slug)))); if (unseen.length) return go("new", unseen, ref, "", beyond);
  if (first) return go("far", first.needing, first.ref, first.design);
  const been = [...passed.keys()], left = [...rest.map(s => ({ r: ref, s })), ...far.flatMap(f => f.needing.map(s => ({ r: f.ref, s })))].sort((a, b) => been.indexOf(key(a.r, a.s)) - been.indexOf(key(b.r, b.s)));
  return left[0] ? go("again", left.map(x => x.s), left[0].r) : { kind: mine ? "here" : "none" };
}
