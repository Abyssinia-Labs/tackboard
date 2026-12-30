/**
 * Two Macs that don't know each other yet, at a place that both can work out. Both prove that they know the same secret, and then it
 * is a line like any other. Everything goes in turn: what arrived before the line ended is taken in before the end is.
 */
import { Caller, type Ear, type Welcome } from "../caller";
import type { Bytes } from "../wire/bytes";
import { hashOf } from "../wire/keys";
import { Bucket, CLOSED, type Here } from "../wire/relay";
import { type Ends, type Head, Pipe, answer, call, isHello, pack, unpack } from "../wire/session";
import { toText } from "../wire/bytes";
import type { Place } from "./code";
import { Talk } from "./talk";

/** So long the relay can't be reached before that is said. */
const AWAY = 5000;
export type Side = "host" | "guest";
/** `nobody`: there is no such place, so the code is wrong or has run out. `offline`: the relay can't be reached. */
export type Lost = "nobody" | "offline";
export class Meeting implements Ear {
  talk: Talk | null = null; private line: Caller; private to: string | null = null; private answered: Awaited<ReturnType<typeof call>>["answered"] | null = null; private confirm: Awaited<ReturnType<typeof answer>>["confirmed"] | null = null;
  private hellos = new Bucket(1, 8, Date.now()); private turn: Promise<unknown> = Promise.resolve(); private hail: Timer | null = null; over = false; /** Two have found each other, so nobody else gets an answer here. */ met = false;
  constructor(go: string, private place: Place, readonly side: Side, private ms: number, private me: Head, private on: { open(them: Head): void; take(h: Head): Promise<void> | void; lost(why: Lost | "gone"): void; changed(): void }) {
    const { id, token } = place[side]; this.line = new Caller({ group: place.group, me: id, token: toText(token) }, go, [this]); this.line.makes = side === "host"; this.line.up();
  }
  /** The other one can come. For the host that is once the relay knows who may. */
  get ready() { return this.line.state === "on" && (this.side === "guest" || this.told); }
  private told = false; private away: Timer | null = null;
  /** The line that is open now. Null: whoever was there has gone, although what they said last may still be on its way to be taken in. */
  get with(): string | null { return this.over ? null : this.to; }
  private next(f: () => unknown) { this.turn = this.turn.then(f).catch(() => {}); }
  private ends = (): Ends => ({ group: this.place.group, host: this.place.host.id, guest: this.place.guest.id });
  welcome(_: Caller, __: Welcome) { if (this.side === "host") void hashOf(this.place.guest.token).then(hash => { if (this.over) return; this.line.say({ t: "members", all: [{ id: this.place.guest.id, hash, ms: this.ms }] }); this.told = true; this.on.changed(); }); }
  came(_: Caller, l: Here) { this.to = l.line; this.next(async () => { await this.close(); if (this.over || this.to !== l.line) return; this.answered = this.confirm = null; if (this.side === "guest") this.greet(); }); }
  private greet() { const { to } = this; if (this.hail) clearTimeout(this.hail); this.hail = setTimeout(() => { if (!this.talk && this.to === to && !this.over) this.greet(); }, 4000); void call(this.ends(), this.place.psk).then(c => { if (this.to !== to || this.talk || !to) return; this.answered = c.answered; this.line.send(to, c.hello); }); }
  went(_: Caller, l: Here) { if (l.line === this.to) { this.to = null; this.next(() => this.close()); } }
  /** The line is over, and all that came over it is taken in. */
  private async close() { const t = this.talk; if (!t) return; await t.taken; if (this.talk !== t) return; this.talk = null; t.end(); if (!this.over) this.on.lost("gone"); }
  live(_: Caller, line: string, b: Bytes) { if (line === this.to) this.next(() => this.hear(line, b)); }
  private async hear(line: string, b: Bytes) {
    if (this.over) return; if (this.talk) return this.talk.pipe.hear(b);
    if (this.side === "host" && isHello(b)) { if (this.met || !this.hellos.take(1, Date.now())) return; const a = await answer(this.ends(), this.place.psk, b, pack(this.me)); this.confirm = a.confirmed; return this.line.send(line, a.bytes); }
    const f = this.answered, g = this.confirm; this.answered = this.confirm = null;
    if (f) { const { said, confirm } = await f(b), { bytes, locks } = await confirm(pack(this.me)); this.start(line, locks); this.line.send(line, bytes); this.on.open(unpack(said).head); }
    else if (g) { const { said, locks } = await g(b); this.start(line, locks); this.on.open(unpack(said).head); }
  }
  private start(line: string, locks: ConstructorParameters<typeof Pipe>[0]) { const talk: Talk = new Talk(new Pipe(locks, x => this.line.send(line, x), (h, body) => talk.hear(h, body), () => talk.end()), async () => {}, h => this.on.take(h), () => { if (this.talk === talk) { this.talk = null; if (!this.over) this.on.lost("gone"); } }); this.talk = talk; }
  say(h: Head) { void this.talk?.say(h); }
  dropped() { this.told = false; this.to = null; this.next(() => this.close()); }
  /** There is such a place and it doesn't know this one: it may only not have heard of it yet, so a few times it is tried again. */
  private get unknown() { return this.line.state === "out" && this.line.refused < 4; }
  changed() { if (this.over) return; const { state } = this.line, why = this.side === "host" || state === "on" || state === "calling" || this.unknown ? null : this.line.why === CLOSED.ended || this.line.why === CLOSED.out ? "nobody" : null;
    // One call can fail. It is tried again by itself, so only after a few seconds it is said.
    if (this.side === "guest" && state === "lost" && !why) this.away ??= setTimeout(() => { this.away = null; if (!this.over && this.line.state === "lost") this.on.lost("offline"); }, AWAY); else if (state === "on" && this.away) { clearTimeout(this.away); this.away = null; }
    if (why) this.next(() => { if (!this.over) this.on.lost(why); }); else this.on.changed(); }
  end() { if (this.over) return; this.over = true; if (this.hail) clearTimeout(this.hail); if (this.away) clearTimeout(this.away); if (this.side === "host") this.line.say({ t: "end" }); const t = this.talk; this.talk = null; t?.end(); this.line.down(true); }
}
