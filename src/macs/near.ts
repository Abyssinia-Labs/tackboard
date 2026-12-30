/**
 * Macs with Tackboard on the same network. The Mac app announces this one and says which others it sees; all of it is a name and a
 * random number. Whoever sees those numbers can meet this Mac at the relay, so what is said there proves nothing: the person
 * compares six digits on both screens. They come from a key that each Mac made for this alone. The Mac that asks is bound to its
 * key before it sees the other's, so somebody in between has one guess in a million and can't search for a match.
 */
import { UserError, VERSION } from "../config";
import { type Bytes, fromText, join, random, same, sha256, toText, utf8 } from "../wire/bytes";
import { type Pair, pair } from "../wire/hpke";
import { ID } from "../wire/relay";
import { type Head, TALK } from "../wire/session";
import { placeOf } from "./code";
import type { Macs } from "./macs";
import { Meeting, type Side } from "./meeting";

/** What the app sees of another Mac. `to` is the one it wants to connect to. */
type Seen = { id: string; name: string; to: string | null };
type Step = { side: Side; id: string; name: string; /** Null until both have made it. */ number: string | null; /** What both know then, and nobody in between. */ secret: Bytes | null; /** The other one's person has agreed, and this one's. */ they: boolean; me: boolean; wrong: string | null; ready: boolean; meeting: Meeting | null; timer: Timer };
/** How long a number is good for, how often it may go wrong, for how long it rests then, and how long a list from the app counts. */
export const NEAR = { ms: 3 * 60_000, wrong: 3, rest: 10 * 60_000, fresh: 45_000, quiet: 20_000 };
const MOST = 20, P256 = { name: "ECDH", namedCurve: "P-256" } as const, WAIT = "That went wrong several times. Use a code, or try it again in ten minutes.";

/** The six digits both show. Everything that was said goes into them, so whoever changes any of it changes them. */
export async function numberOf(host: { key: Bytes; salt: Bytes; name: string }, guest: { key: Bytes; salt: Bytes; name: string }): Promise<string> {
  const h = await Promise.all([utf8("tackboard/1 number"), host.key, host.salt, utf8(host.name), guest.key, guest.salt, utf8(guest.name)].map(sha256)), d = await sha256(join(...h));
  return String(new DataView(d.buffer).getBigUint64(0) % 1_000_000n).padStart(6, "0");
}
const shared = async (mine: Pair, theirs: Bytes): Promise<Bytes> => new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: await crypto.subtle.importKey("raw", theirs, P256, false, []) }, mine.key, 256));

export class Near {
  private id = toText(random(16)); private seen: Seen[] = []; private heardAt = 0; private blocked = false; private step: Step | null = null; private wrongs: number[] = []; /** What the Macs that are connected already go by. */ private own = new Map<string, string>(); private old: Timer | null = null;
  constructor(private m: Macs, private go: string) {}

  /* ---- the app ---- */

  /** Everything the app sees now. The answer is what it has to announce, and whether somebody wants to connect. */
  heard(b: { seen?: unknown; blocked?: unknown }) {
    const was = JSON.stringify(this.view()); this.heardAt = Date.now(); this.blocked = b.blocked === true;
    this.seen = (Array.isArray(b.seen) ? b.seen : []).flatMap((s): Seen[] => (fromText(s?.id, ID) !== null && s.id !== this.id && typeof s.name === "string" && s.name.trim() ? [{ id: s.id, name: s.name.trim().slice(0, 60), to: fromText(s.to, ID) === null ? null : s.to }] : [])).slice(0, MOST);
    if (this.old) clearTimeout(this.old); this.old = setTimeout(() => { this.seen = []; this.m.host.changed(); }, NEAR.fresh);
    const c = this.seen.find(s => s.to === this.id && !this.gone.has(s.id)), s = this.step;
    // Both asked each other at the same moment: one of them goes on asking.
    if (c && !this.resting && (!s || s.wrong !== null || (s.side === "host" && s.id === c.id && !s.number && c.id > this.id))) { if (s && s.side === "guest") this.gone.add(s.id); this.end(); this.begin("guest", c); }
    if (JSON.stringify(this.view()) !== was) this.m.host.changed(); return this.say();
  }
  private say() { const s = this.step; return { id: this.id, name: this.m.name.trim().slice(0, 60), to: s?.side === "host" && s.ready && !s.wrong ? s.id : null, asked: s?.side === "guest" && !s.wrong }; }
  private get resting() { const from = Date.now() - NEAR.rest; this.wrongs = this.wrongs.filter(at => at > from); return this.wrongs.length >= NEAR.wrong; }

  /* ---- the person ---- */

  ask(id: string) { this.m.room(); if (this.resting) throw new UserError(WAIT); const to = this.seen.find(s => s.id === id); if (!to) throw new UserError("That Mac isn’t in the list any more. Is Tackboard still open there?"); this.end(); this.begin("host", to); }
  /** Both show the same number. The one that was asked says so first. */
  async yes() {
    const s = this.step; if (!s?.number || s.wrong || s.me || (s.side === "host" && !s.they)) return; s.me = true; this.m.host.changed();
    if (s.side === "guest") s.meeting?.say({ ok: 1 }); else await this.together(s, () => s.meeting?.say({ ok: 1 }));
  }
  no() { const s = this.step; if (!s) return; if (s.number && !s.wrong) { this.wrongs.push(Date.now()); s.meeting?.say({ no: 1 }); } this.later(s); this.step = null; this.anew(s); this.m.host.changed(); }
  over() { const s = this.step; if (!s) return; if (!s.wrong) s.meeting?.say({ off: 1 }); this.later(s); this.step = null; this.anew(s); this.m.host.changed(); }
  /** It said that it didn't work, and then it did after all. */
  connected() { if (this.step?.wrong && this.step.me) this.step = null; }
  stop() { if (this.old) clearTimeout(this.old); this.end(); }

  view() {
    const s = this.step, own = new Set([...this.own].filter(([peer]) => this.m.links.has(peer)).map(([, id]) => id)), fresh = Date.now() - this.heardAt < NEAR.fresh;
    return { /** The app looks for others. */ on: fresh && !this.blocked, /** macOS doesn't let it. */ blocked: fresh && this.blocked, list: this.seen.filter(x => !own.has(x.id)).map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1)), step: s && { side: s.side, name: s.name, number: s.number && `${s.number.slice(0, 3)} ${s.number.slice(3)}`, they: s.they, me: s.me, wrong: s.wrong } };
  }

  /* ---- the other Macs ---- */

  /** One that is connected already isn't offered again. */
  tell(id?: string) { for (const [to, l] of this.m.links) if (id === undefined || id === to) void l.talk?.say({ near: this.id }); }
  is(peer: string, id: unknown) { if (fromText(id, ID) === null) return; this.own.set(peer, id as string); this.m.host.changed(); }

  private end() { const s = this.step; if (s) { clearTimeout(s.timer); s.meeting?.end(); } this.step = null; }
  /** What was said last still has to get there. */
  private later(s: Step) { clearTimeout(s.timer); const m = s.meeting; s.meeting = null; setTimeout(() => m?.end(), 300); }
  /** Nobody meets twice at the same place: whoever asked goes by another number the next time, and whoever was asked doesn't listen to the one before. */
  private anew(s: Step) { if (s.side === "guest") { this.gone.add(s.id); return; } this.id = toText(random(16)); this.tell(); }
  private gone = new Set<string>();
  /** `bad`: it counts as one that went wrong. */
  private fail(s: Step, why: string, bad = false) {
    if (this.step !== s || s.wrong) return; if (bad) this.wrongs.push(Date.now()); this.later(s); this.anew(s);
    // Whoever was only asked doesn't need to hear why nobody asks any more.
    if (s.side === "guest" && !s.me) this.step = null; else s.wrong = why; this.m.host.changed();
  }
  private begin(side: Side, to: Seen) {
    const s: Step = { side, id: to.id, name: to.name, number: null, secret: null, they: false, me: false, wrong: null, ready: false, meeting: null, timer: setTimeout(() => this.fail(s, `${s.name} didn’t answer. Try it again, or use a code.`, side === "guest" && !!s.number), NEAR.ms) }; this.step = s; this.m.host.changed();
    void this.meet(s).catch(e => { console.error(e); this.fail(s, "That didn’t work. Try it again, or use a code."); });
  }
  private async meet(s: Step) {
    const [host, guest] = s.side === "host" ? [this.id, s.id] : [s.id, this.id], place = await placeOf(utf8(`${host} ${guest}`), "near"), mine = await pair(), salt = random(32), me = { key: mine.pub, salt, name: this.m.name.trim().slice(0, 60) }, bound = await sha256(join(mine.pub, salt)); if (this.step !== s) return;
    let them: { key: Bytes; salt: Bytes; name: string } | null = null, commit: Bytes | null = null; const say = () => ({ key: toText(me.key), salt: toText(salt) });
    const theirs = (h: Head) => { const key = fromText(h.key, 65), salt = fromText(h.salt, 32); if (!key || !salt) throw new Error("Not understood"); return { key, salt, name: s.name }; };
    const both = async () => { s.secret = await shared(mine, them!.key); s.number = s.side === "host" ? await numberOf(me, them!) : await numberOf(them!, me); this.m.host.changed(); };
    const about: Head = { v: TALK, app: VERSION, name: me.name };
    s.meeting = new Meeting(this.go, place, s.side, NEAR.ms, about, {
      changed: () => { const ready = !!s.meeting?.ready; if (ready !== s.ready) { s.ready = ready; this.m.host.changed(); } },
      lost: why => { if (s.me && s.they) return; this.fail(s, why === "offline" ? "The server that brings your Macs together can’t be reached. Check that this Mac is online." : `${s.name} isn’t there any more. Try it again, or use a code.`, s.side === "guest" && !!s.number); },
      open: h => { if (this.step !== s) return; if (typeof h.name === "string" && h.name.trim()) s.name = h.name.trim().slice(0, 60); if (h.v !== TALK) return this.fail(s, `Tackboard ${String(h.app).slice(0, 20)} is on ${s.name}, and ${VERSION} is here. Update the older one first.`); if (s.side === "host") s.meeting?.say({ bound: toText(bound) }); },
      take: async h => {
        if (this.step !== s || s.wrong) return;
        try {
          if (h.off) this.fail(s, `${s.name} stopped.`, s.side === "guest" && !!s.number);
          else if (h.no) this.fail(s, `Somebody said on ${s.name} that it is a different number. Try it again, or use a code.`, true);
          else if (h.bound && s.side === "guest" && !commit) { commit = fromText(h.bound, 32); if (!commit) throw new Error("Not understood"); s.meeting?.say(say()); }
          else if (h.key && s.side === "host" && !them) { them = theirs(h); s.meeting?.say(say()); await both(); }
          else if (h.key && s.side === "guest" && commit && !them) { const t = theirs(h); if (!same(commit, await sha256(join(t.key, t.salt)))) return this.fail(s, "That didn’t work. Try it again, or use a code.", true); them = t; await both(); }
          else if (h.ok && s.number && s.side === "host") { s.they = true; this.m.host.changed(); }
          else if (h.ok && s.number && s.me) { s.they = true; void this.together(s, () => {}); }
        } catch (e) { console.error(e); this.fail(s, "That didn’t work. Try it again, or use a code."); }
      },
    });
  }
  /** Both have agreed. From here on it goes like with a code, at a place that only these two can work out. */
  private async together(s: Step, ready: () => void) {
    try { await this.m.joinAt(await placeOf(s.secret!, "same number"), s.side, ready); if (this.step === s) { this.later(s); this.step = null; this.anew(s); this.m.host.changed(); } }
    catch (e) { this.fail(s, e instanceof UserError ? e.message : "That didn’t work. Try it again, or use a code."); }
  }
}
