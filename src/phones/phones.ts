/**
 * This Mac's end of the line to phones. It calls the relay, and only while a phone is connected or a code is shown. Nobody can
 * call this Mac. What comes in over that line is a stranger's until it opens with a key that this Mac shares with one phone, and
 * then it can ask for what is in allowed.ts.
 */
import { GO, UserError, VERSION } from "../config";
import type { Event, Store } from "../store";
import { type Bytes, fromText, toText } from "../wire/bytes";
import { CODE_MS, type Code, type Keys, codeKeys, codeText, hashOf, newCode } from "../wire/keys";
import { BEAT, Bucket, CLOSED, type FromRelay, HEAD, ID, KIND, LIMITS, type Member, PING, PONG, SILENT, type ToRelay, VERSION as FRAME, credentials, frame } from "../wire/relay";
import { AHEAD, type Ends, type Head, MAIL_AGE, PIECE, Pipe, TALK, answer, isHello, openMail, pack, unpack } from "../wire/session";
import { type Answer, type Left, take } from "./allowed";
import { Awake } from "./awake";
import { Book, type Group, type Phone } from "./book";

export type Host = {
  store: Store; ask(what: unknown, b: Record<string, unknown>): Promise<Answer>; name(): string;
  /** `put` gets what changes from now on, and `reload` is called when it can't say what was missed. Returns how to stop that. */
  watch(o: { from: number; design: number }, put: (es: Event[]) => void, reload: () => void): () => void;
  /** Something about the phones is different. */ changed(): void;
};
type Shown = { code: Code; keys: Keys & { id: string }; hash: string; until: number; /** A phone joined with it. It is only still here to be told so. */ used: boolean };
type Line = { device: string; confirm: Awaited<ReturnType<typeof answer>>["confirmed"] | null; talk: Talk | null; hellos: Bucket; turn: Promise<unknown> };
export type State = "off" | "calling" | "on" | "lost" | "old";

const AT_ONCE = 40, NOBODY = "This phone isn’t connected any more.";
const said = (e: unknown): { ok: number; body: object } => (e instanceof UserError ? { ok: 400, body: { error: e.message, ...("archived" in e ? { archived: e.archived } : {}) } } : (console.error(e), { ok: 500, body: { error: "Tackboard had a problem on the Mac." } }));
const isId = (x: unknown): x is string => fromText(x, ID) !== null;

/** One open line, whose other end is known. It asks, and this answers, a piece at a time. */
class Talk {
  private sent = 0; private had = 0; private room: (() => void)[] = []; private open = new Set<number>(); private off = () => {}; over = false;
  constructor(readonly pipe: Pipe, private ask: (what: unknown, b: Record<string, unknown>, body: Bytes) => Promise<Answer>, private watch: Host["watch"] | null) {}
  hear(h: Head, body: Bytes) {
    if (this.over) return;
    if (typeof h.ack === "number") { this.had = Math.min(this.sent, Math.max(this.had, h.ack)); this.wake(); }
    else if (h.ping) void this.pipe.say({ pong: true });
    else if (typeof h.stop === "number") { this.open.delete(h.stop); this.wake(); }
    else if (h.watch && typeof h.watch === "object") { this.off(); const w = h.watch as { from?: unknown; design?: unknown }; this.off = this.watch?.({ from: Number(w.from) || 0, design: Number(w.design) || 0 }, es => void this.pipe.say({ e: es }), () => void this.pipe.say({ reload: true })) ?? (() => {}); }
    else if (typeof h.q === "number") void this.answer(h.q, h.do, (h.with && typeof h.with === "object" ? h.with : {}) as Record<string, unknown>, body);
  }
  private wake() { const r = this.room; this.room = []; for (const f of r) f(); }
  private async answer(q: number, what: unknown, b: Record<string, unknown>, given: Bytes) {
    if (this.open.has(q)) return; let ok = 200, a: Answer; const error = (e: unknown) => { const s = said(e); ok = s.ok; return { type: "application/json", body: Buffer.from(JSON.stringify(s.body)) }; };
    if (this.open.size >= AT_ONCE) { a = error(new UserError("That is too much at once.")); void this.pipe.say({ a: q, ok, type: a.type, size: a.body.length, last: true }, a.body); return; }
    this.open.add(q); try { a = await this.ask(what, b, given); } catch (e) { a = error(e); }
    const zip = a.body.length > 1000 && /^text\/|json$|svg/.test(a.type), body = zip ? Bun.gzipSync(a.body as Bytes, { level: 3 }) : a.body;
    for (let at = 0; ; at += PIECE) {
      while (this.open.has(q) && !this.over && this.sent - this.had > AHEAD) await new Promise<void>(go => this.room.push(go));
      if (this.over || !this.open.has(q)) break; const piece = body.subarray(at, at + PIECE), last = at + PIECE >= body.length; this.sent += piece.length;
      await this.pipe.say(at ? { a: q, last } : { a: q, ok, type: a.type, size: body.length, last, ...(zip && { zip }) }, piece); if (last) break;
    }
    this.open.delete(q);
  }
  end() { this.over = true; this.off(); this.pipe.end(false); this.wake(); }
}

/** How long after this Mac couldn't save something from a phone it tries again the first time. */
export const AGAIN = { ms: 5000 };
/** After so many tries, in about two and a half minutes, what the same phone wrote later no longer waits for it. */
const PATIENCE = 5;

export class Phones {
  readonly book: Book; readonly awake = new Awake(); state: State = "off";
  private ws: WebSocket | null = null; private lines = new Map<string, Line>(); private code: Shown | null = null; private stopped = false; private codeTimer: Timer | null = null;
  private heard = 0; private pinged = 0; private ticked = 0; private tries = 0; private retry: Timer | null = null; private tick: Timer | null = null; private sweeping: Timer | null = null; private sweeps = 0;
  /** Mail is taken one after the other, in the order it was left. */ private mails: Promise<unknown> = Promise.resolve();
  /** Mail that couldn't be saved yet. */ private held = new Map<string, { from: string; b: Bytes; tries: number }>(); private again: Timer | null = null; private fails = 0;
  private queue: Bytes[] = []; private n = this.bucket("n"); private bytes = this.bucket("bytes"); private later: Timer | null = null;
  constructor(private host: Host, private go = GO) { this.book = new Book(host.store); }

  start() { this.settle(); this.sweep(); }
  stop() { this.stopped = true; if (this.codeTimer) clearTimeout(this.codeTimer); if (this.sweeping) clearTimeout(this.sweeping); this.close(); this.awake.set(false); }

  /** For the screens. */
  view() {
    const c = this.code;
    return { go: new URL(this.go).host, name: this.host.name(), state: this.state, awake: this.book.awake, most: LIMITS.devices,
      phones: this.book.all().map(p => ({ id: p.id, name: p.name, added: p.added, seen: p.seen, here: this.here(p.id) })),
      /** Said on a phone, and without a place here. */ unplaced: this.book.unplaced,
      /** `url` only once the relay knows the code, or whoever is quick finds nobody. */
      code: c && !c.used ? { url: this.state === "on" ? `${this.go}/#${codeText(c.code)}` : null, until: c.until } : null };
  }
  private here = (id: string) => [...this.lines.values()].some(l => l.device === id && l.talk);
  /** What opens this address on a phone. Null while none is connected. */
  link = (ref: string): string | null => (this.book.any ? `${this.go}/#${ref}` : null);

  /* ---- what the person does ---- */

  /** Shows a new code. The one before it is no good from then on. */
  async invite() {
    if (this.book.all().length >= LIMITS.devices) throw new UserError(`${LIMITS.devices} phones are connected already. Disconnect one first.`);
    const code = newCode(this.book.begin().group), keys = await codeKeys(code), until = Date.now() + CODE_MS; this.hide(); this.code = { code, keys, hash: await hashOf(keys.token), until, used: false };
    this.codeTimer = setTimeout(() => this.cancel(), CODE_MS); this.settle();
  }
  cancel() { this.hide(); this.settle(); }
  private hide() { if (this.codeTimer) clearTimeout(this.codeTimer); this.codeTimer = null; const c = this.code; this.code = null; if (c) this.cut(c.keys.id); }
  /** Its key is gone here first, so it doesn't matter whether the relay hears of it. */
  disconnect(id: string) { this.book.remove(id); this.cut(id); this.settle(); }
  seenUnplaced(id: string) { this.book.seenUnplaced(id); this.host.changed(); }
  keepAwake(on: boolean) { this.book.awake = on; this.settle(); }
  private cut(device: string) { for (const [id, l] of this.lines) if (l.device === device) { l.talk?.end(); this.lines.delete(id); } }

  /** Calls the relay or hangs up, as it is needed now, and says who is in the group. */
  private settle() {
    if (this.stopped) return; const any = this.book.any; this.awake.set(any && this.book.awake);
    if (any || this.code) { if (this.state === "on") this.members(); else { if (this.retry) clearTimeout(this.retry); this.retry = null; this.connect(); } }
    else { this.close(); this.state = "off"; if (this.book.group) { this.book.finish(); this.sweeps = 0; this.sweep(); } }
    this.host.changed();
  }
  private members() {
    const c = this.code, all: Member[] = this.book.all().map(({ id, hash }) => ({ id, hash })); if (c && c.until > Date.now()) all.push({ id: c.keys.id, hash: c.hash, ms: c.until - Date.now() }); this.say({ t: "members", all });
  }

  /* ---- the line to the relay ---- */

  private bucket(of: "n" | "bytes") { return of === "n" ? new Bucket(LIMITS.perSecond / 2, LIMITS.burst / 2, Date.now()) : new Bucket(LIMITS.bytesPerSecond / 2, LIMITS.bytesBurst / 2, Date.now()); }
  private call = (g: Group, create: boolean) => { const ws = new WebSocket(`${this.go.replace(/^http/, "ws")}/g/${g.group}`, credentials(g.me, g.token, create)); ws.binaryType = "arraybuffer"; return ws; };
  private connect(create = false) {
    const g = this.book.group; if (this.ws || this.stopped || !g) return; const ws = (this.ws = this.call(g, create)); if (this.state !== "lost") this.state = "calling";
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
  private drop() { const ws = this.ws; this.ws = null; this.held.clear(); if (this.again) clearTimeout(this.again); this.again = null; this.fails = 0; for (const l of this.lines.values()) l.talk?.end(); this.lines.clear(); this.queue = []; if (this.later) clearTimeout(this.later); this.later = null; if (ws) { ws.onclose = null; try { ws.close(); } catch {} } }
  private close() { this.drop(); if (this.tick) clearInterval(this.tick); if (this.retry) clearTimeout(this.retry); this.tick = this.retry = null; this.tries = 0; }
  private lost(code: number, created: boolean, now = false) {
    this.drop(); if (this.stopped) return; const was = this.state; this.state = code === CLOSED.old ? "old" : "lost";
    if (code === CLOSED.ended && !created) { this.state = "calling"; return this.connect(true); } // The relay has forgotten this group, or never had it.
    const wait = now ? 0 : code === CLOSED.old ? 3600_000 : Math.max(code === CLOSED.much ? 30_000 : 0, Math.min(60_000, 1000 * 2 ** this.tries++)) * (.7 + Math.random() * .6);
    this.retry = setTimeout(() => { this.retry = null; this.connect(); }, wait); if (was !== this.state) this.host.changed();
  }
  private say(m: ToRelay) { try { this.ws?.send(JSON.stringify(m)); } catch {} }
  private send(to: string, b: Bytes) { this.queue.push(frame(KIND.live, fromText(to)!, b)); if (!this.later) this.drain(); }
  /** Well below what the relay takes, so it never has a reason to hang up. */
  private drain() {
    this.later = null;
    for (let b = this.queue[0]; b && this.ws; b = this.queue[0]) { const now = Date.now(), wait = Math.max(this.n.wait(1, now), this.bytes.wait(b.length, now)); if (wait) { this.later = setTimeout(() => this.drain(), wait); return; } this.n.take(1, now); this.bytes.take(b.length, now); this.queue.shift(); try { this.ws.send(b); } catch {} }
  }

  /** Whatever the relay says is taken as a hint: who somebody is only shows once they open something. */
  private text(s: string) {
    let m: FromRelay; try { m = JSON.parse(s); } catch { return; }
    if (m.t === "welcome") { this.tries = 0; this.state = "on"; this.members(); for (const l of Array.isArray(m.lines) ? m.lines : []) this.came(l); this.host.changed(); }
    else if (m.t === "came") this.came(m);
    else if (m.t === "went") { const l = this.lines.get(m.line); if (!l) return; this.lines.delete(m.line); l.talk?.end(); if (l.talk && this.book.get(l.device)) this.book.saw(l.device); if (this.code?.used && this.code.keys.id === l.device) this.cancel(); else this.host.changed(); }
  }
  private came(l: { line: string; device: string }) { if (isId(l?.line) && isId(l.device) && this.lines.size < 2 * LIMITS.lines) this.lines.set(l.line, { device: l.device, confirm: null, talk: null, hellos: new Bucket(1, 10, Date.now()), turn: Promise.resolve() }); }
  private data(b: Bytes) {
    if (b.length <= HEAD || b[0] !== FRAME) return; const who = toText(b.subarray(2, HEAD)), body = b.slice(HEAD);
    if (b[1] === KIND.mail) return this.inTurn(who, body); const l = b[1] === KIND.live ? this.lines.get(who) : null; if (!l) return;
    l.turn = l.turn.then(() => this.live(who, l, body)).catch(() => { l.confirm = null; });
  }
  private async live(id: string, l: Line, b: Bytes) {
    if (this.lines.get(id) !== l) return;
    if (isHello(b)) {
      if (!l.hellos.take(1, Date.now())) return; l.talk?.end(); l.talk = null; l.confirm = null; const c = this.code?.keys.id === l.device && !this.code.used && this.code.until > Date.now() ? this.code : null, p = c ? null : this.book.get(l.device); if (!c && !p) return;
      const g = this.book.group!, a = await answer(this.ends(g, l.device), (c?.keys ?? p!).psk, b, pack({ v: TALK, app: VERSION, name: this.host.name(), ...(c ? this.about() : { key: toText((await this.book.key()).pub) }) })); l.confirm = a.confirmed; this.send(id, a.bytes); return;
    }
    if (l.talk) return void l.talk.pipe.hear(b);
    if (!l.confirm) return; const { locks } = await l.confirm(b); l.confirm = null; if (this.lines.get(id) !== l) return;
    const joins = this.code?.keys.id === l.device, talk: Talk = new Talk(new Pipe(locks, x => this.send(id, x), (h, body) => talk.hear(h, body), () => { talk.end(); if (l.talk === talk) l.talk = null; }), joins ? (what, w, body) => this.join(what, w, body) : (what, w) => this.asked(l.device, what, w), joins ? null : this.host.watch); l.talk = talk;
    if (!joins) { this.book.saw(l.device); this.host.changed(); }
  }
  private ends = (g: Group, guest: string): Ends => ({ group: g.group, host: g.me, guest });
  private about() { const ds = this.host.store.overview().flatMap(p => p.designs); return { designs: ds.length, last: ds.length ? Math.max(...ds.map(d => d.at)) : null }; }

  /* ---- what comes in ---- */

  private async asked(id: string, what: unknown, b: Record<string, unknown>): Promise<Answer> { const p = this.book.get(id); if (!p) throw new UserError(NOBODY); if (Date.now() - p.seen > 60_000) this.book.saw(id); return this.host.ask(what, b); }
  /** All that a code is good for. The first phone that says so has it. */
  private async join(what: unknown, b: Record<string, unknown>, psk: Bytes): Promise<Answer> {
    const c = this.code; if (!c || c.used || c.until <= Date.now()) throw new UserError("This code was used already, or has run out. Show a new one on the Mac."); if (what !== "join") throw new UserError("Connect this phone first.");
    const { id, hash, was } = b, name = String(b.name ?? "").replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "").trim().slice(0, 40) || "Phone"; if (!isId(id) || fromText(hash, 32) === null || psk.length !== 32 || id === this.book.group!.me || id === c.keys.id || this.book.get(id)) throw new UserError("This phone couldn’t be connected. Try it with a new code.");
    // The same phone again, so it isn't there twice.
    if (isId(was) && this.book.get(was)) { this.book.remove(was); this.cut(was); }
    if (this.book.all().length >= LIMITS.devices) throw new UserError(`${LIMITS.devices} phones are connected already. Disconnect one on the Mac first.`);
    c.used = true; this.book.add({ id, name, psk, hash: hash as string }); const key = toText((await this.book.key()).pub), me = this.book.group!.me; this.settle(); // It is in the group before it hears that it is.
    if (this.codeTimer) clearTimeout(this.codeTimer); this.codeTimer = setTimeout(() => { if (this.code === c) this.cancel(); }, 5000); // The code goes as soon as it has hung up.
    return { type: "application/json", body: Buffer.from(JSON.stringify({ host: me, key })) };
  }
  /**
   * What a phone left here, now or while this Mac was away. The relay throws it away once it hears "got", and the phone shows it as
   * sent. So that is only said when it was taken, now or before, or never can be. When this Mac couldn't save it, the relay keeps it,
   * and it is tried again. What was taken and that it was are one change, so trying twice is safe.
   */
  private async mail(from: string, b: Bytes) {
    if (b.length <= ID) return; const id = toText(b.slice(0, ID)); if (this.waits(id, from)) return this.hold(id, from, b, 0);
    try { await this.takes(from, id, b); } catch (e) { if (!this.stopped) { console.error(e); this.hold(id, from, b, 1); } return; }
    this.held.delete(id); if (!this.held.size) this.fails = 0; this.say({ t: "got", ids: [id] });
  }
  /** Returns when there is nothing left to do with it, and throws when there is. */
  private async takes(from: string, id: string, b: Bytes) {
    const g = this.book.group, p = this.book.get(from); if (!g || !p) return; const key = await this.book.key(); let left: Partial<Left>;
    try { left = unpack(await openMail(key, this.ends(g, from), p.psk, b.slice(0, ID), b.slice(ID))).head as unknown as Partial<Left>; } catch { return; } // It isn't from that phone, or was altered.
    const now = Date.now(), n = this.book.unplaced.length; if (!Number.isFinite(left.at) || left.at! < now - MAIL_AGE || left.at! > now + 864e5) return;
    await this.host.store.tx(() => { if (this.book.get(from) && this.book.firstTime(id)) take(this.host.store, left, id => this.book.firstTime(id), u => this.book.lose(u, p.name)); });
    if (this.book.unplaced.length !== n) this.host.changed();
  }
  /** One after the other, in the order the relay has them. What still stands in line when the line to the relay ends comes again with the next. */
  private inTurn(from: string, b: Bytes) { const ws = this.ws; this.mails = this.mails.then(() => (ws === this.ws ? this.mail(from, b) : undefined)); }
  /** Whether something the same phone left before this one is still to be saved. One that never can be doesn't hold up the others for good. */
  private waits(id: string, from: string) { for (const [k, m] of this.held) { if (k === id) return false; if (m.from === from && m.tries < PATIENCE) return true; } return false; }
  /** Tried again in a while. The relay has it too, and brings it whenever the line is new. */
  private hold(id: string, from: string, b: Bytes, tried: number) {
    const m = this.held.get(id); if (!this.ws || (!m && this.held.size >= LIMITS.mails)) return; if (m) m.tries += tried; else this.held.set(id, { from, b, tries: tried });
    if (!m && tried) { this.fails = 0; if (this.again) clearTimeout(this.again); this.again = null; } // It doesn't wait as long as one that failed often.
    this.again ??= setTimeout(() => { this.again = null; this.fails++; for (const m of this.held.values()) this.inTurn(m.from, m.b); }, Math.min(300_000, AGAIN.ms * 2 ** this.fails));
  }

  /* ---- groups that are over ---- */

  /** Tells the relay to forget a group. If it can't be reached this is tried again, and the group's phones are locked out here either way. */
  private sweep() {
    if (this.sweeping || this.stopped) return; const g = this.book.ending[0]; if (!g) return; let done = false;
    const ws = this.call(g, false), over = (told: boolean) => { if (done) return; done = true; clearTimeout(late); this.sweeping = null; try { ws.close(); } catch {} if (this.stopped) return; if (told) { this.sweeps = 0; this.book.ended(g.group); } this.sweeping = setTimeout(() => { this.sweeping = null; this.sweep(); }, told ? 0 : Math.min(3600_000, 2000 * 2 ** this.sweeps++)); }, late = setTimeout(() => over(false), 15_000); this.sweeping = late;
    ws.onmessage = () => { try { ws.send(JSON.stringify({ t: "end" } satisfies ToRelay)); } catch {} }; ws.onerror = () => {}; ws.onclose = e => over(e.code === CLOSED.ended || e.code === CLOSED.out);
  }
}
export type { Phone };
