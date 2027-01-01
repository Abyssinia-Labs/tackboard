/**
 * What a phone calls things. Each Mac has numbers of its own for comments, agents and boards, and a phone may talk to one Mac now and
 * to another in a minute. So outside, a thing's number is made from the ID that it has on every Mac. While there is only one Mac, its
 * own numbers go out as they are.
 */
import { UserError } from "../config";
import type { Shared } from "../macs/shared";
import type { Kind } from "../macs/things";
import type { Event, Store } from "../store";
import type { Left } from "./allowed";
import type { Ask } from "./list";

/** Every number from here on is one that is the same on each Mac. */
const FIRST = 2 ** 48;
const AFAR = "That agent isn’t known on the Mac that answered yet. Try again in a moment.";
type View = ReturnType<Store["view"]>; type Decided = ReturnType<Store["decided"]>; type Overview = ReturnType<Store["overview"]>;

export class Numbers {
  constructor(private store: Store, private shared: Shared) {}
  /** As it is called outside. */
  out<T extends number | null | undefined>(kind: Kind, id: T): T { if (!id || id < 0 || !this.shared.on) return id; const g = this.shared.g(kind, id); return (g ? FIRST + Buffer.from(g.slice(0, 8), "base64url").readUIntBE(0, 6) : id) as T; }
  /** As it is called here. One from before there was another Mac is of the Mac that the phone was connected to: `own`. Null: it isn't here. */
  in(kind: Kind, n: unknown, own = true): number | null {
    if (typeof n !== "number" || !Number.isSafeInteger(n)) return null; if (n < FIRST) return own ? n : null; const b = Buffer.alloc(6); b.writeUIntBE(n - FIRST, 0, 6); const from = b.toString("base64url");
    const at = (g: string): string | undefined => this.store.get<{ id: string }>("select id from gid where kind=? and gid=?", kind, g)?.id ?? (g => g && at(g))(this.store.get<{ other: string }>("select other from same where gid=?", g)?.other);
    for (const { gid } of this.store.all<{ gid: string }>("select gid from gid where gid>=?1 and gid<?1||'~' union select gid from same where gid>=?1 and gid<?1||'~'", from)) { const id = at(gid); if (id !== undefined && /^\d+$/.test(id)) return Number(id); } return null;
  }
  /** What a phone asks, in this Mac's own numbers. */
  asked(what: Ask, b: Record<string, unknown>, own: boolean): Record<string, unknown> {
    // Nobody gets it if it goes to an agent that this Mac hasn't heard of, so the phone hears that.
    const to = (x: unknown) => { const s = x === null || x === undefined ? x : this.in("session", x, own); if (s === null && x !== null && what !== "comment") throw new UserError(AFAR); return s; }, id = what === "undo" ? "decision" : "comment";
    return { ...b, ...("id" in b && { id: this.in(id, b.id, own) }), ...("board" in b && what === "seen" && { board: this.in("board", b.board, own) }), ...("to" in b && { to: Array.isArray(b.to) ? this.pairs(b.to, own, true) : to(b.to) }), ...("on" in b && { on: this.boards(b.on, own) }) };
  }
  /** The boards that a comment is about, whatever their addresses are by now. Null: it isn't here. Undefined: this phone can't say. */
  private boards(on: unknown, own: boolean): number | null | (number | null)[] | undefined { const one = (x: unknown) => (typeof x !== "number" || (x < FIRST && !own) ? undefined : this.in("board", x, own)); if (!Array.isArray(on)) return one(on); const all = on.slice(0, 500).map(one); return all.some(x => x === undefined) ? undefined : (all as (number | null)[]); }
  private pairs = (x: unknown[], own: boolean, sure = false) => x.slice(0, 500).flatMap(p => { if (!Array.isArray(p)) return []; const c = this.in("comment", p[0], own), s = this.in("session", p[1], own); if (sure && s === null) throw new UserError(AFAR); return c === null || s === null ? [] : [[c, s] as [number, number]]; });
  /** What a phone left while no Mac was awake. Who gets something that isn't known here is left open, so the person sees that it wasn't sent. */
  left(b: Partial<Left>, own: boolean): Partial<Left> {
    const to = (x: unknown) => this.in("session", x, own); return { ...b, to: to(b.to), ...(Array.isArray(b.say) && { say: b.say.map(s => (s && typeof s === "object" ? { ...s, to: to(s.to), on: this.boards((s as { on?: unknown }).on, own) } : s)) }), ...(Array.isArray(b.send) && { send: this.pairs(b.send, own) }) };
  }
  private who = (w: string) => { const s = /^s(\d+)$/.exec(w); return s ? `s${this.out("session", Number(s[1]))}` : w; };
  /** "c12" and the like, as the list of what was decided calls things. */
  private key = (k: string) => { const m = /^([cvdp])(\d+)$/.exec(k); return m ? `${m[1]}${this.out(({ c: "comment", v: "variant", d: "decision", p: "decision" } as const)[m[1] as "c"], Number(m[2]))}` : k; };

  overview(all: Overview): Overview { return !this.shared.on ? all : all.map(p => ({ ...p, designs: p.designs.map(d => ({ ...d, id: this.out("design", d.id) })) })); }
  design<V extends View & { unsure?: number[] }>(v: V): V {
    if (!this.shared.on) return v; const s = (id: number | null) => this.out("session", id), b = (id: number) => this.out("board", id);
    return { ...v, design: { ...v.design, id: this.out("design", v.design.id) }, boards: v.boards.map(x => ({ ...x, id: b(x.id), by: s(x.by), since: x.since && { ...x.since, by: x.since.by.map(y => s(y)!) } })), versions: v.versions.map(x => ({ ...x, design_id: this.out("design", x.design_id) })),
      comments: v.comments.map(c => ({ ...c, id: this.out("comment", c.id), design_id: this.out("design", c.design_id), board_id: b(c.board_id), to_session: s(c.to_session), boards: c.boards && c.boards.map(x => ({ ...x, id: b(x.id) })), msgs: c.msgs.map(m => ({ ...m, who: this.who(m.who) })) })),
      variants: v.variants.map(x => ({ ...x, id: this.out("variant", x.id), board_id: b(x.board_id), by: s(x.by), other: s(x.other) })), sessions: v.sessions.map(x => ({ ...x, id: s(x.id)! })), left: v.left.map(x => ({ ...x, design: this.out("design", x.design) })),
      pages: v.pages.map(p => ({ ...p, board_id: b(p.board_id), build_id: this.out("build", p.build_id), to_session: s(p.to_session), talk: p.talk.map(m => ({ ...m, who: this.who(m.who) as typeof m.who })) })), decided: Object.fromEntries(Object.entries(v.decided).map(([id, d]) => [b(Number(id)), d])), ...(v.unsure && { unsure: v.unsure.map(id => this.out("comment", id)) }) } as V;
  }
  decided(d: Decided): Decided {
    if (!this.shared.on) return d; const s = (id: number | null) => this.out("session", id);
    return { items: d.items.map(i => ({ ...i, key: this.key(i.key), by: s(i.by), undo: this.out("decision", i.undo), ...("over" in i && { over: s(i.over) }) })), sessions: d.sessions.map(x => ({ ...x, id: s(x.id)! })) } as Decided;
  }
  events(es: Event[]): Event[] { return !this.shared.on ? es : es.map(e => ({ ...e, ...(e.project && { project: this.out("project", e.project) }), ...(e.design && { design: this.out("design", e.design) }), ...(e.board && { board: this.out("board", e.board) }), ...(e.id && { id: ["comment", "variant", "session", "design"].includes(e.type) ? this.out(e.type as Kind, e.id) : undefined }) })); }
  /** What an act gave back: a comment that was made, or what can be undone. */
  gave(x: unknown): unknown { if (!this.shared.on || !x || typeof x !== "object") return x ?? {}; const y = x as { id?: number; decision?: number }; return { ...y, ...(typeof y.id === "number" && { id: this.out("comment", y.id) }), ...(typeof y.decision === "number" && { decision: this.out("decision", y.decision) }) }; }
}
