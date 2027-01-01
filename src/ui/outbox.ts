/**
 * What was written on a phone and isn't known to be on its Mac: it shows on the board like any comment, and goes along as soon as it can.
 * Pure, so it is tested without a browser.
 */
import { MOST_BOARDS, MOST_WORDS } from "../phones/list";
import type { Overview, View } from "./lib";

/** A comment as the page hands it in. */
export type Words = { board?: string; design?: string; boards?: string[]; /** The same boards by their numbers, which stay when an address goes to another one. */ on?: number | number[]; el?: string; rect?: { x: number; y: number; w: number; h: number }; text: string; note?: boolean; trail?: any; built?: any };
/** `once`: the Mac takes it one time, however often it comes. `to`: it was sent, and this session gets it. */
export type Said = { id: number; ref: string; once: string; at: number; body: Words; to: number | null; /** The Mac was asked to take it and hasn't answered yet, or has it and hasn't shown it yet. */ going?: "asked" | "taken"; /** Comments with the same words that were there before. */ had?: number[]; /** The Mac was asked to take it, or it was left for it. Nobody may know whether that got there, so what it says stays, and the Mac never hears it in two ways. */ fixed?: boolean; /** The relay has it. */ out?: boolean };
/** What goes to the Mac at once, and under which number. */
export type Parcel = { id: string; b: { at: number; ref: string; to: null; say: (Words & { once: string; to: number | null })[]; send: [number, number][] } };
type Kept = { n: number; said: Said[]; sent: [number, number][]; ids: Record<string, string> };

/** The design it is about. */
export const refOf = (b: Words) => (b.design ?? b.board ?? "").split("/").slice(0, 2).join("/");

/** What the relay keeps in one piece, with room for the lock around it. */
const MOST = 60 * 1024, size = (x: unknown) => new TextEncoder().encode(JSON.stringify(x)).length;
/** Whether it fits by itself, and the Mac takes it. */
export const fits = (b: Words) => b.text.length <= MOST_WORDS && (b.boards?.length ?? 0) <= MOST_BOARDS && size(b) <= MOST - 1024;

export class Outbox {
  private k: Kept = { n: 0, said: [], sent: [], ids: {} };
  constructor(private newId: () => string, private save: (s: string | null) => void = () => {}, had: string | null = null) { try { if (had) this.k = { ...this.k, ...JSON.parse(had) }; for (const s of this.k.said) { if (s.going || s.out !== undefined) s.fixed = true; delete s.going; /* Nobody waits for that answer any more. */ } } catch {} }
  private kept() { this.save(this.k.said.length || this.k.sent.length ? JSON.stringify(this.k) : null); }
  get empty() { return !this.k.said.length; }

  add(b: Words, once = this.newId(), more: Pick<Said, "going" | "had"> = {}): Said { const s: Said = { id: -++this.k.n, ref: refOf(b), once, at: Date.now(), body: b, to: null, ...more, ...(more.going && { fixed: true }) }; this.k.said.push(s); this.kept(); return s; }
  /** The same changes the service takes for a comment that wasn't sent. False: there is no such comment here any more. */
  change(b: { id: number; text?: string; note?: boolean; boards?: string[]; on?: number[]; delete?: boolean }): boolean {
    const s = this.k.said.find(s => s.id === b.id); if (!s || s.to !== null || s.going || s.fixed) return false;
    if (b.delete) this.k.said = this.k.said.filter(x => x !== s); else { if (b.text !== undefined) s.body.text = b.text; if (b.note !== undefined) s.body.note = b.note; if (b.boards) { s.body.boards = b.boards; s.body.on = b.on; } }
    this.kept(); return true;
  }
  /** The design that it is about. */
  about(id: number): string { return this.k.said.find(s => s.id === id)?.ref ?? ""; }
  /** The Mac has it, or didn't answer, so that it waits here like the others. */
  went(s: Said, taken: boolean) { if (taken) s.going = "taken"; else delete s.going; this.kept(); }
  /** These are being left for the Mac. */
  leaving(all: Said[]) { for (const s of all) s.fixed = true; this.kept(); }
  /** The relay has them. If the page is closed before that is known, they are left again, and the Mac still takes each once. */
  leftIt(all: Said[]) { for (const s of all) s.out = true; this.kept(); }
  /** From now on the Mac may have these. */
  fix(to: [number, number][]) { for (const [id] of to) { const s = this.k.said.find(s => s.id === id); if (s) s.fixed = true; } this.kept(); }
  /** What is being sent can't be changed until that is done. What never went can be again, when it couldn't be. */
  sending(to: [number, number][], on: boolean) { for (const [id] of to) { const s = this.k.said.find(s => s.id === id); if (s && s.to === null) { if (on) s.going = "asked"; else delete s.going; } } this.kept(); }
  /** Whether the Mac still has to answer about one of this design. */
  asked(ref: string) { return this.k.said.some(s => s.ref === ref && s.going === "asked"); }
  /** What the Mac has, but may not have shown yet. */
  taken(ref: string): Said[] { return this.k.said.filter(s => s.ref === ref && s.going === "taken"); }
  drop(all: Said[]) { if (!all.length) return; this.k.said = this.k.said.filter(s => !all.includes(s)); this.kept(); }
  /** As many together as the relay takes at once, in the same order. Until then none of them is held fast. */
  apart<T>(all: T[], of: (x: T) => Words | undefined): T[][] { const out: T[][] = []; let left = 0; for (const x of all) { const n = size(of(x) ?? {}) + 200; if (!out.length || n > left) { out.push([]); left = MOST; } out.at(-1)!.push(x); left -= n; } return out; }
  /** What it says. */
  words(id: number): Words | undefined { return this.k.said.find(s => s.id === id)?.body; }
  /** Comments of one design, to go to these sessions. Asked again about the same ones, it is the same parcel, so it is taken once. */
  parcel(ref: string, to: [number, number][]): Parcel {
    const say = to.flatMap(([id, who]) => { const s = this.k.said.find(s => s.id === id); return s ? [{ ...s.body, once: s.once, to: who }] : []; }), send = to.filter(([id]) => id > 0), key = JSON.stringify([ref, to]); this.k.ids[key] ??= this.newId(); this.kept(); return { id: this.k.ids[key]!, b: { at: Date.now(), ref, to: null, say, send } };
  }
  /** The relay has it. Until the Mac is back, the page shows it as sent. */
  sent(to: [number, number][]) { for (const [id, who] of to) { const s = this.k.said.find(s => s.id === id); if (s) { s.to = who; delete s.going; } else if (id > 0) this.k.sent.push([id, who]); } this.kept(); }
  /** What was never sent, by design. */
  left(): Map<string, Said[]> { return Map.groupBy(this.k.said.filter(s => s.to === null && !s.going), s => s.ref); }
  /** Whether the Mac gets it as it is now. */
  isOut(s: Said) { return s.to !== null || s.going === "taken" || !!s.out; }
  unsent(s: Said[]): Parcel { const ref = s[0]!.ref, key = JSON.stringify([ref, s.map(s => [s.once, s.body])]); this.k.ids[key] ??= this.newId(); this.kept(); return { id: this.k.ids[key]!, b: { at: Date.now(), ref, to: null, say: s.map(s => ({ ...s.body, once: s.once, to: null })), send: [] } }; }
  /** The Mac has these, and shows them itself. */
  over(gone: (s: Said) => boolean = () => true) { this.k.said = this.k.said.filter(s => !gone(s)); this.k.sent = []; if (!this.k.said.length) this.k.ids = {}; this.kept(); }

  /** A design as it was when the Mac was last there, with what was written since. */
  on(v: View, ref: string): View {
    const mine = this.k.said.filter(s => s.ref === ref), sent = new Map(this.k.sent); if (v.version !== v.open || (!mine.length && !sent.size)) return v; let n = Math.max(0, ...v.comments.map(c => c.n));
    const own = new Set<number>(), made = mine.flatMap((s): View["comments"] => {
      const b = s.body, all = b.boards ? v.boards.filter(x => b.boards!.includes(x.slug)) : null, at = all ? all[0] : v.boards.find(x => x.slug === b.board?.split("/")[2]); if (!at) return [];
      // The Mac has it already, also when its answer never came. Then it is there once, and not twice.
      const real = s.had && v.comments.find(c => !own.has(c.id) && !s.had!.includes(c.id) && c.board_id === (all ? 0 : at.id) && c.msgs[0]?.who === "you" && c.msgs[0].text === b.text.trim()); if (real) { own.add(real.id); if (s.to !== null && real.state === "waiting") sent.set(real.id, s.to); return []; }
      return [{ id: s.id, n: ++n, design_id: v.design.id, version: v.version, board_id: all ? 0 : at.id, el: b.el ?? null, rect: b.rect ?? null, label: all ? (all.length === v.boards.length ? "All boards" : `${all.length} boards`) : "This", rev: at.rev, state: s.to !== null ? "sent" : b.note ? "note" : "waiting", to_session: s.to, at: s.at, handed_at: null, trail: b.trail ?? null, built: b.built ?? null, before: null, boards: all && all.map(x => ({ id: x.id, before: x.hash, changed: false })), same: false, msgs: [{ who: "you", text: b.text, options: null }], edits: s.to === null && !s.fixed ? 0 : null, reply: false, going: !!s.going, fixed: !!s.fixed } as unknown as View["comments"][number]];
    });
    return { ...v, comments: [...v.comments.map(c => (sent.has(c.id) ? { ...c, state: "sent" as const, to_session: sent.get(c.id)!, handed_at: null, edits: null } : c)), ...made] };
  }
  /** The list of designs says how many weren't sent. */
  onAll(all: Overview): Overview { const n = new Map([...this.left()].map(([ref, s]) => [ref, s.filter(s => !s.body.note).length])); return n.size ? all.map(p => ({ ...p, designs: p.designs.map(d => { const more = n.get(`${p.slug}/${d.slug}`); return more ? { ...d, unsent: d.unsent + more } : d; }) })) : all; }
}
