/** What two Macs say inside their locked line: messages as long as they need to be, cut into pieces. Something urgent never waits behind something large. */
import { type Bytes, join } from "../wire/bytes";
import { AHEAD, type Head, PIECE, type Pipe } from "../wire/session";

type Out = { n: number; head: Head; body: Uint8Array; at: number; done: () => void; instead?: () => Head | null };
export class Talk {
  heard = Date.now(); over = false; private n = 0; private sent = 0; private had = 0; private got = 0; private acked = 0; private urgent: Out[] = []; private bulk: Out[] = []; private going = false; private room: (() => void) | null = null;
  private parts = new Map<number, { head: Head; body: Bytes[] }>(); private turn: Promise<unknown> = Promise.resolve();
  /** `calm`: waits until the line to the relay has room. Messages are taken in one after the other. */
  constructor(readonly pipe: Pipe, private calm: () => Promise<void>, private take: (h: Head, body: Bytes) => Promise<void> | void, private gone: () => void) {}
  /** Resolves once it is on its way, or the line is over. `instead`: what is said in its place, if it isn't to go any more by the time it is its turn. */
  say(head: Head, body: Uint8Array = new Uint8Array(0), bulk = false, instead?: () => Head | null): Promise<void> { if (this.over) return Promise.resolve(); return new Promise(done => { (bulk ? this.bulk : this.urgent).push({ n: ++this.n, head, body, at: 0, done, instead }); void this.go(); }); }
  /** Resolves once everything that came in so far is taken in. */
  get taken(): Promise<unknown> { return this.turn; }
  /** Everything that was given to it is on its way. */
  get idle() { return !this.urgent.length && !this.bulk.length; }
  private async go() {
    if (this.going) return; this.going = true;
    for (let o: Out | undefined; !this.over && (o = this.urgent[0] ?? this.bulk[0]); ) {
      while (o.body.length && this.sent - this.had > AHEAD && !this.over) await new Promise<void>(go => (this.room = go)); await this.calm(); if (this.over) break; if (this.urgent[0] && o !== this.urgent[0]) continue;
      const other = o.at === 0 ? o.instead?.() : null; if (other) { o.head = other; o.body = new Uint8Array(0); }
      const piece = o.body.subarray(o.at, o.at + PIECE), last = o.at + PIECE >= o.body.length; this.sent += piece.length; void this.pipe.say({ n: o.n, ...(o.at === 0 && { h: o.head }), ...(last && { last }) }, piece); o.at += PIECE;
      if (last) { const from = this.urgent[0] === o ? this.urgent : this.bulk; from.shift(); o.done(); }
    }
    this.going = false;
  }
  hear(h: Head, body: Bytes) {
    this.heard = Date.now(); if (this.over) return;
    if (typeof h.ack === "number") { this.had = Math.min(this.sent, Math.max(this.had, h.ack)); this.room?.(); this.room = null; return; }
    if (h.ping) return void this.pipe.say({ pong: true }); if (typeof h.n !== "number") return;
    this.got += body.length; if (this.got - this.acked >= AHEAD / 4) { this.acked = this.got; void this.pipe.say({ ack: this.got }); }
    let p = this.parts.get(h.n); if (!p) { if (typeof h.h !== "object" || !h.h) return; this.parts.set(h.n, (p = { head: h.h as Head, body: [] })); } p.body.push(body); if (!h.last) return; this.parts.delete(h.n); const whole = p;
    this.turn = this.turn.then(() => (this.over ? undefined : this.take(whole.head, whole.body.length === 1 ? whole.body[0]! : join(...whole.body)))).catch(e => { console.error(e); this.end(); });
  }
  ping() { void this.pipe.say({ ping: true }); }
  end() { if (this.over) return; this.over = true; this.pipe.end(false); this.room?.(); for (const o of [...this.urgent, ...this.bulk]) o.done(); this.urgent = []; this.bulk = []; this.gone(); }
}
