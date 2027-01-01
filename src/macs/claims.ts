/**
 * Makes sure that a comment, or a page to build, reaches one agent. Only the Mac an agent works on ever hands it something. If
 * another Mac may know that nobody has it yet, somebody there may be giving it to another agent just now. So this Mac asks the
 * relay for it first, which gives it to one of them and remembers which.
 */
import type { Comment, Page, Told } from "../store";
import type { Macs } from "./macs";
import { roundOf } from "./shared";

/** How long a comment that is being handed over right now is kept from the other Macs, so they hear of both together. */
const HANDING = 25_000;
const hash = (s: string) => new Bun.CryptoHasher("sha256").update(`tackboard/1 claim ${s}`).digest("base64url").slice(0, 43);
/** A comment by its number, a page as "p" and the number of its board. */
type Thing = { id: string; session: number; at: number };

export class Claims {
  /** What this Mac can't say whether another one has it, and for whom it is. */ readonly unsure = new Map<string, number>();
  private mine = new Set<string>(); private known: number; private late: Timer | null = null;
  constructor(private m: Macs) { m.store.db.exec("create table if not exists doubt(comment_id integer primary key, was integer not null, key text not null)"); this.known = m.shared.on ? (m.shared.had[m.shared.me.id] ?? 0) : 0; }

  private stamp(t: Thing): { gid: string; mac: string; n: number; key: string; phone: boolean; seen: Record<string, number> } | null {
    const { store } = this.m, page = t.id.startsWith("p"), gid = store.get<{ gid: string }>("select gid from gid where kind=? and id=?", page ? "page" : "comment", page ? t.id.slice(1) : t.id)?.gid, p = gid && store.get<{ mac: string; n: number; val: string; seen: string }>("select mac, n, val, seen from part where gid=? and part=?", gid, page ? "is" : "state"); if (!p) return null;
    // Each time somebody is asked is one round, and each round goes to one agent. Other words, or a new name for whose it is, don't begin one.
    const round = roundOf(page ? "page" : "comment", page ? "is" : "state", p.val)!, began = store.get<{ mac: string; n: number }>("select mac, n from round where gid=? and key=?", gid, round) ?? p; return { gid: gid!, mac: began.mac, n: began.n, seen: JSON.parse(p.seen), phone: !page && round === "first", key: hash(`${gid} ${round}`) };
  }
  /** Another Mac may know of it. */
  private told(s: { mac: string; n: number; phone: boolean }) { const me = this.m.shared.me.id; return s.phone /* It may have offered it to another Mac first, which fell asleep. */ || s.mac !== me || s.n <= this.known || [...this.m.links.values()].some(l => l.reached >= s.n); }

  /** Of these, those that this Mac may hand to its agent now. */
  async may(cs: Told[], ps: Page[]): Promise<[Told[], Page[]]> {
    if (!this.m.shared.on || !this.m.circle.any || (!cs.length && !ps.length)) return [cs, ps];
    const ok = await Promise.all([...cs.map(c => (c.handed_at !== null ? true : this.one({ id: String(c.id), session: c.to_session!, at: c.updated }))), ...ps.map(p => (p.handed_at !== null ? true : this.one({ id: `p${p.board_id}`, session: p.to_session!, at: p.updated })))]);
    return [cs.filter((_, i) => ok[i]), ps.filter((_, i) => ok[cs.length + i])];
  }
  /** The agent that this comment was with when the person gave it away, and the round, while nobody could say whether it had it. */
  private doubt(id: string): { was: number; key: string } | null { return /^\d+$/.test(id) ? this.m.store.get<{ was: number; key: string }>("select was, key from doubt where comment_id=?", Number(id)) : null; }
  /** Whether everything is here that whoever stamped this had heard of. Without it, words could be missing that it goes out with. What no Mac has any more, since one was set back to a copy, isn't waited for. */
  private whole(s: { seen: Record<string, number> }) { const { had } = this.m.shared, all = this.m.circle.all(); return Object.entries(s.seen).every(([mac, n]) => n <= (had[mac] ?? 0) || !all.some(p => p.self === mac || (p.had[mac] ?? 0) >= n)); }
  /** Those that wait for more to arrive. */ private readonly behind = new Set<number>();
  /** Something arrived. */
  came() { if (!this.behind.size) return; const all = [...this.behind]; this.behind.clear(); this.m.host.again(all); }
  private async one(t: Thing): Promise<boolean> {
    const s = this.stamp(t), was = this.doubt(t.id); if (!s) return true; if (!this.whole(s)) { this.behind.add(t.session); return false; }
    if (this.mine.has(s.key)) { await this.settled(t.id, was); return true; } // Also when the person said so.
    if (was) {
      const who = await this.ask(was.key); if (who === null) return this.wait(t);
      // The first one got it, so it hears that it is to leave it.
      if (who === "other") { const { store } = this.m; await store.tx(() => { const c = store.get<Comment>("select * from comment where id=?", Number(t.id)); if (c) store.hadIt(c, was.was); }); } await this.settled(t.id, was);
    }
    if (!this.told(s)) { this.sure(t.id); return true; }
    const who = await this.ask(s.key); if (who === null) return this.wait(t); this.sure(t.id); return who === "me"; // What happened on the other one arrives by itself.
  }
  private wait(t: Thing) { if (this.unsure.get(t.id) !== t.session) { this.unsure.set(t.id, t.session); this.m.told(t.id); } return false; }
  private async settled(id: string, was: { key: string } | null) { if (was) await this.m.store.tx(() => this.m.store.run("delete from doubt where comment_id=? and key=?", Number(id), was.key)); this.sure(id); }
  private sure(id: string) { if (this.unsure.delete(id)) this.m.told(id); }
  /** Asks who has it. The first one to ask does. Null: it can't be said now. */
  private async ask(key: string): Promise<"me" | "other" | null> {
    if (this.mine.has(key)) return "me"; if (!this.m.ready) return null; const a = await this.m.ask({ t: "claim", key, val: "" }); if (a?.t !== "claimed" || a.who === null) return null;
    if (a.who === this.m.me) { this.mine.add(key); return "me"; } return this.m.circle.get(a.who) ? "other" : null; // A Mac that is disconnected can't tell any more what it did.
  }

  /** The person gives it to another agent. False: an agent on another Mac may have it by now, so that one is told to leave it. */
  async take(c: Comment): Promise<boolean> {
    if (!this.m.shared.on || !this.m.circle.any || c.state !== "sent" || c.handed_at !== null || c.to_session === null) return true; const s = this.stamp({ id: String(c.id), session: 0, at: 0 }); if (!s || (!this.m.afar(c.to_session) && !this.told(s))) return true;
    const who = await this.ask(s.key); if (who === null) await this.m.store.tx(() => this.m.store.run("insert or ignore into doubt values(?,?,?)", c.id, c.to_session, s.key)); return who !== "other"; // Unsure: it goes to the new one once that can be said, or when the person says so again.
  }
  /** "Give it now": the person says that it goes to this agent, whatever another Mac may have done meanwhile. */
  now(id: string): number | null { const session = this.unsure.get(id); if (session === undefined) return null; const s = this.stamp({ id, session, at: 0 }); if (s) this.mine.add(s.key); this.unsure.delete(id); return session; }

  /** How far this Mac's changes may go out now: up to a comment that an agent here is just getting. */
  cap(): number {
    const { store, shared } = this.m, me = shared.me.id, after = Date.now() - HANDING; let least = Infinity;
    const see = (id: string, session: number, at: number) => { if (at < after || !this.m.host.takes(session)) return; const s = this.stamp({ id, session, at }); if (s && s.mac === me && !this.told(s) && s.n < least) least = s.n; };
    for (const c of store.all<{ id: number; to_session: number; updated: number }>("select id, to_session, updated from comment where state='sent' and handed_at is null and to_session is not null and to_session not in (select session_id from afar)")) see(String(c.id), c.to_session, c.updated);
    for (const p of store.all<{ board_id: number; to_session: number; updated: number }>("select board_id, to_session, updated from page where state='sent' and handed_at is null and to_session is not null and to_session not in (select session_id from afar)")) see(`p${p.board_id}`, p.to_session, p.updated);
    if (least < Infinity) this.late ??= setTimeout(() => { this.late = null; this.m.news(); }, HANDING); return least - 1;
  }
  stop() { if (this.late) clearTimeout(this.late); }
}
