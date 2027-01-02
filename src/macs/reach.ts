/** Which agents on the other Macs would get a comment at once. Nothing of it is kept: once a Mac is gone, its agents are too. */
import type { Held } from "../deliver";
import type { Macs } from "./macs";

type Far = { now: boolean; seen: number; failed: string | null; via: "t3" | null; held: Held | null; maybe: Set<string> };
type Said = Record<string, [now: boolean, seen: number, failed: string | null, /** Missing from a Mac with an older Tackboard. */ via?: "t3" | null, held?: Held | null, /** What it may have or not, by `name`. */ maybe?: string[]]>;
const HELD: readonly Held[] = ["busy", "asks", "closed"];
const LATELY = 2 * 864e5;
export class Reach {
  private far = new Map<string, Map<number, Far>>(); private told = "";
  constructor(private m: Macs) {}
  /** A comment or a page as every Mac calls it, and which time that it goes out. */
  private name(kind: "comment" | "page", id: number): string[] { return this.m.store.all<{ n: string }>(kind === "page" ? "select g.gid||' '||h.gid||' '||json_array_length(p.talk) n from page p join gid g on g.kind='page' and g.id=cast(p.board_id as text) join gid h on h.kind='build' and h.id=cast(p.build_id as text) where p.board_id=?" : "select g.gid||' '||c.asked_at n from comment c join gid g on g.kind='comment' and g.id=cast(c.id as text) where c.id=? and c.asked_at is not null", id).map(x => x.n); }
  isMaybe(session: number, kind: "comment" | "page", id: number): boolean { const all = this.of(session)?.maybe; return !!all?.size && this.name(kind, id).some(n => all.has(n)); }
  /** What this Mac says about its own. */
  private own(): Said {
    const { store, shared } = this.m, out: Said = {}; for (const s of store.all<{ id: number; harness: string; ext_id: string; task: null; dir: null; seen: number; ended: null; gid: string }>("select s.*, g.gid from session s join gid g on g.kind='session' and g.id=cast(s.id as text) where s.ended is null and s.id not in (select session_id from afar)")) {
      const seen = store.lastSeen(s), by = this.m.host.by?.(s.id); if (seen > Date.now() - LATELY || this.m.host.takes(s.id)) out[s.gid] = [this.m.host.takes(s.id), Math.floor(seen / 60_000) * 60_000, this.m.host.failed(s.id), ...(by?.via ? [by.via, by.held, (this.m.host.maybe?.(s.id) ?? []).flatMap(x => this.name(x.kind, x.id))] as ["t3", Held | null, string[]] : [] as [])]; } void shared; return out;
  }
  /** Tells the others when something is different, or one of them just came. */
  tell(to?: string) { if (!this.m.shared.on) return; const now = JSON.stringify(this.own()); if (to) { void this.m.links.get(to)?.talk?.say({ reach: JSON.parse(now) }); return; } if (now === this.told) return; this.told = now; for (const l of this.m.links.values()) void l.talk?.say({ reach: JSON.parse(now) }); }
  heard(from: string, x: unknown) {
    const all = new Map<number, Far>(); for (const [gid, v] of Object.entries((x ?? {}) as Said).slice(0, 1000)) { const id = this.m.store.get<{ id: string }>("select id from gid where gid=? and kind='session'", gid)?.id; if (id && Array.isArray(v) && this.m.afar(Number(id))) { all.set(Number(id), { now: v[0] === true, seen: Number(v[1]) || 0, failed: typeof v[2] === "string" ? v[2].slice(0, 200) : null, via: v[3] === "t3" ? "t3" : null, held: v[3] === "t3" && HELD.includes(v[4]!) ? v[4]! : null, maybe: new Set(Array.isArray(v[5]) ? v[5].slice(0, 200).filter(x => typeof x === "string") : []) }); this.m.store.touch(Number(id), Number(v[1]) || 0); } }
    this.far.set(from, all); this.m.host.changed();
  }
  gone(from: string) { if (this.far.delete(from)) this.m.host.changed(); }
  of(session: number): Far | null { for (const [id, all] of this.far) if (this.m.links.get(id)?.talk) { const r = all.get(session); if (r) return r; } return null; }
}
