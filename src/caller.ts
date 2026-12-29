/**
 * This Mac's line to one group at the relay. It calls, says that it is still there, calls again when the line breaks, and sends no
 * faster than the relay takes it. Phones and other Macs share it: each of them listens for its own.
 */
import { type Bytes, fromText, toText } from "./wire/bytes";
import { BEAT, Bucket, CLOSED, type FromRelay, HEAD, type Here, KIND, LIMITS, PING, PONG, SILENT, type ToRelay, VERSION, credentials, frame } from "./wire/relay";

/** How this Mac gets into a group at the relay. */
export type Group = { group: string; me: string; token: string };
/** `out`: this Mac isn't in the group any more. */
export type State = "off" | "calling" | "on" | "lost" | "old" | "out";
export type Welcome = Extract<FromRelay, { t: "welcome" }>;
export interface Ear {
  welcome(c: Caller, m: Welcome): void; came(c: Caller, l: Here): void; went(c: Caller, l: Here & { at: number }): void;
  /** Bytes from a line, or left by a device. */ live(c: Caller, line: string, body: Bytes): void; mail?(c: Caller, from: string, body: Bytes): void; box?(c: Caller, from: string, body: Bytes): void;
  text?(c: Caller, m: FromRelay): void; /** The line is gone, and with it every other line. */ dropped(c: Caller): void; changed(): void;
}
export const dial = (go: string, g: Group, create: boolean) => { const ws = new WebSocket(`${go.replace(/^http/, "ws")}/g/${g.group}`, credentials(g.me, g.token, create)); ws.binaryType = "arraybuffer"; return ws; };

export class Caller {
  state: State = "off"; /** What the relay says it can do. Empty before it answered, and for one from before. */ can: string[] = []; /** How far its clock is from this one. */ off = 0;
  /** Why the last line ended. */ why = 0; /** How often in a row it was told that it isn't in the group. */ refused = 0; /** Whether this Mac makes the group when the relay doesn't have it. */ makes = true;
  private ws: WebSocket | null = null; private stopped = false; private heard = 0; private pinged = 0; private ticked = 0; private tries = 0; private retry: Timer | null = null; private tick: Timer | null = null;
  private queue: Bytes[] = []; private n = this.bucket("n"); private bytes = this.bucket("bytes"); private later: Timer | null = null; private room: (() => void)[] = [];
  constructor(readonly g: Group, private go: string, private ears: Ear[]) {}
  private bucket(of: "n" | "bytes") { return of === "n" ? new Bucket(LIMITS.perSecond / 2, LIMITS.burst / 2, Date.now()) : new Bucket(LIMITS.bytesPerSecond / 2, LIMITS.bytesBurst / 2, Date.now()); }
  /** Calls now, if there is no line. */
  up() { if (this.state === "on" || this.stopped) return; if (this.retry) clearTimeout(this.retry); this.retry = null; this.connect(); }
  /** Hangs up, for good with `stop`. */
  down(stop = false) { this.stopped ||= stop; this.drop(); if (this.tick) clearInterval(this.tick); if (this.retry) clearTimeout(this.retry); this.tick = this.retry = null; this.tries = 0; this.state = "off"; }
  private connect(create = false) {
    if (this.ws || this.stopped) return; const ws = (this.ws = dial(this.go, this.g, create)); if (this.state !== "lost" && this.state !== "out") this.state = "calling";
    this.heard = this.pinged = this.ticked = Date.now(); this.queue = []; this.n = this.bucket("n"); this.bytes = this.bucket("bytes");
    ws.onmessage = e => { if (this.ws !== ws) return; this.heard = Date.now(); if (typeof e.data === "string") { if (e.data !== PONG) this.text(e.data); } else this.data(new Uint8Array(e.data as ArrayBuffer)); };
    ws.onerror = () => {}; ws.onclose = e => { if (this.ws === ws) this.lost(e.code, create); };
    this.tick ??= setInterval(() => this.beat(), 10_000);
  }
  /** Says that it is still there, and finds out when it no longer is: after this Mac slept, the line looks open and isn't. */
  private beat() {
    const now = Date.now(), slept = now - this.ticked > 30_000; this.ticked = now;
    if (!this.ws) { if (slept && this.retry) { clearTimeout(this.retry); this.retry = null; this.tries = 0; this.connect(); } return; }
    if (slept || now - this.heard > (this.state === "on" ? SILENT : 20_000)) { this.drop(); this.lost(0, false, slept); } else if (now - this.pinged >= BEAT && this.state === "on") { this.pinged = now; try { this.ws.send(PING); } catch {} }
  }
  private drop() { const ws = this.ws; this.ws = null; for (const e of this.ears) e.dropped(this); this.queue = []; if (this.later) clearTimeout(this.later); this.later = null; this.free(); if (ws) { ws.onclose = null; try { ws.close(); } catch {} } }
  private lost(code: number, created: boolean, now = false) {
    this.why = code; this.refused = code === CLOSED.out ? this.refused + (this.state === "on" ? 10 : 1) : code === CLOSED.ended ? 0 : this.refused; this.drop(); if (this.stopped) return; const was = this.state; this.state = code === CLOSED.old ? "old" : code === CLOSED.out ? "out" : "lost";
    if (code === CLOSED.ended && !created && this.makes) { this.state = "calling"; return this.connect(true); } // The relay has forgotten this group, or never had it.
    const wait = now ? 0 : code === CLOSED.old ? 3600_000 : Math.max(code === CLOSED.much ? 30_000 : 0, Math.min(60_000, 1000 * 2 ** this.tries++)) * (.7 + Math.random() * .6);
    this.retry = setTimeout(() => { this.retry = null; this.connect(); }, wait); if (was !== this.state || code === CLOSED.ended || code === CLOSED.out) for (const e of this.ears) e.changed();
  }
  say(m: ToRelay) { try { this.ws?.send(JSON.stringify(m)); } catch {} }
  /** To a line that is open now. */
  send(to: string, b: Bytes) { this.put(frame(KIND.live, fromText(to)!, b)); }
  put(b: Bytes) { this.queue.push(b); if (!this.later) this.drain(); }
  /** Waits until what was given to it before is nearly gone, so that something urgent never stands behind a lot. */
  async calm(): Promise<void> { while (this.ws && this.queue.length > 2) await new Promise<void>(go => this.room.push(go)); }
  private free() { const r = this.room; this.room = []; for (const f of r) f(); }
  /** Well below what the relay takes, so it never has a reason to hang up. */
  private drain() {
    this.later = null;
    for (let b = this.queue[0]; b && this.ws; b = this.queue[0]) { const now = Date.now(), wait = Math.max(this.n.wait(1, now), this.bytes.wait(b.length, now)); if (wait) { this.later = setTimeout(() => this.drain(), wait); break; } this.n.take(1, now); this.bytes.take(b.length, now); this.queue.shift(); try { this.ws.send(b); } catch {} }
    if (this.queue.length <= 2) this.free();
  }
  /** Whatever the relay says is taken as a hint: who somebody is only shows once they open something. */
  private text(s: string) {
    let m: FromRelay; try { m = JSON.parse(s); } catch { return; }
    if (m.t === "welcome") { this.tries = this.refused = 0; this.state = "on"; this.can = Array.isArray(m.can) ? m.can : []; this.off = Number.isFinite(m.now) ? m.now! - Date.now() : 0; m.lines = Array.isArray(m.lines) ? m.lines.filter(isLine) : []; for (const e of this.ears) e.welcome(this, m); for (const l of m.lines) for (const e of this.ears) e.came(this, l); for (const e of this.ears) e.changed(); }
    else if (m.t === "came") { if (isLine(m)) for (const e of this.ears) e.came(this, m); }
    else if (m.t === "went") { for (const e of this.ears) e.went(this, m); }
    else for (const e of this.ears) e.text?.(this, m);
  }
  private data(b: Bytes) { if (b.length <= HEAD || b[0] !== VERSION) return; const who = toText(b.subarray(2, HEAD)), body = b.slice(HEAD) as Bytes; for (const e of this.ears) if (b[1] === KIND.live) e.live(this, who, body); else if (b[1] === KIND.mail) e.mail?.(this, who, body); else if (b[1] === KIND.box) e.box?.(this, who, body); }
}
const isLine = (l: Here) => fromText(l?.line, 16) !== null && fromText(l.device, 16) !== null;
