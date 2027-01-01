/**
 * This Mac's end of the line to phones. It calls the relay, and only while a phone is connected or a code is shown. Nobody can
 * call this Mac. What comes in over that line is a stranger's until it opens with a key that this Mac shares with one phone, and
 * then it can ask for what is in allowed.ts.
 */
import { type Caller, type Ear, type Group, type State, dial } from "../caller";
import type { Hub } from "../hub";
import { UserError, VERSION } from "../config";
import type { Event, Store } from "../store";
import { type Bytes, fromText, toText } from "../wire/bytes";
import { CODE_MS, type Code, type Keys, codeKeys, codeText, hashOf, newCode } from "../wire/keys";
import { Bucket, CLOSED, type FromRelay, type Here, ID, LIMITS, MACS, type Member, type ToRelay } from "../wire/relay";
import { AHEAD, type Ends, type Head, MAIL_AGE, PIECE, Pipe, TALK, answer, isHello, openMail, pack, unpack } from "../wire/session";
import type { Answer, Left } from "./allowed";
import { Awake } from "./awake";
import { Book, type Given, type Phone } from "./book";
import { takeLeft, takeWaiting } from "./mail";
import type { Numbers } from "./numbers";

export type Host = {
  store: Store; ask(what: unknown, b: Record<string, unknown>, own: boolean): Promise<Answer>; name(): string; numbers: Numbers;
  /** `put` gets what changes from now on, and `reload` is called when it can't say what was missed. Returns how to stop that. */
  watch(o: { from: number; design: number }, put: (es: Event[]) => void, reload: () => void): () => void;
  /** Something about the phones is different. */ changed(): void;
};
type Shown = { code: Code; keys: Keys & { id: string }; hash: string; until: number; /** A phone joined with it. It is only still here to be told so. */ used: boolean };
type Line = { on: Caller; device: string; confirm: Awaited<ReturnType<typeof answer>>["confirmed"] | null; talk: Talk | null; hellos: Bucket; turn: Promise<unknown> };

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

export class Phones implements Ear {
  readonly book: Book; readonly awake = new Awake();
  /** The line where its own phones are, and those where phones of its other Macs are. */ private line: Caller | null = null; private sides = new Map<string, Caller>(); private lines = new Map<string, Line>(); private code: Shown | null = null; private stopped = false; private codeTimer: Timer | null = null;
  private sweeping: Timer | null = null; private sweeps = 0;
  /** Mail is taken one after the other, in the order it was left. */ private mails: Promise<unknown> = Promise.resolve();
  /** Mail that couldn't be saved yet. */ private held = new Map<string, { on: Caller; from: string; b: Bytes; tries: number }>(); private again: Timer | null = null; private fails = 0; /** How often each line was lost. */ private drops = new WeakMap<Caller, number>(); private q = 1e9; private waiting = new Map<number, (ok: boolean) => void>();
  /** Something about the phones is different, for the other Macs. */ onChange: () => void = () => {};
  private go: string;
  constructor(private host: Host, private hub: Hub) { this.go = hub.go; this.book = new Book(host.store); hub.ears.push(this); }

  get state(): State { return (this.line ?? [...this.sides.values()][0])?.state ?? "off"; }
  private get callers() { return [...(this.line ? [this.line] : []), ...this.sides.values()]; }
  start() { this.settle(); this.sweep(); void this.arrived().catch(e => console.error(e)); }
  stop() { this.stopped = true; if (this.codeTimer) clearTimeout(this.codeTimer); if (this.sweeping) clearTimeout(this.sweeping); this.close(); this.awake.set(false); }

  /** For the screens. */
  view() {
    const c = this.code;
    return { go: new URL(this.go).host, name: this.host.name(), state: this.state, awake: this.book.awake, most: LIMITS.devices,
      phones: this.book.all().map(p => ({ id: p.id, name: p.name, added: p.added, seen: p.seen, here: this.here(p.id) })),
      /** Said on a phone, and without a place here. */ unplaced: this.book.unplaced.map(({ keep: _, once: _o, ...u }) => u),
      /** `url` only once the relay knows the code, or whoever is quick finds nobody. */
      code: c && !c.used ? { url: this.line?.state === "on" ? `${this.go}/#${codeText(c.code)}` : null, until: c.until } : null };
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
  disconnect(id: string) { this.forget(id); this.settle(); this.onChange(); }
  forget(id: string) { const p = this.book.get(id); this.book.remove(id); this.cut(id); if (p) this.putOut([{ group: p.group, id }]); }
  seenUnplaced(id: string) { this.book.seenUnplaced(id); this.host.changed(); }
  keepAwake(on: boolean) { this.book.awake = on; this.settle(); }
  private cut(device: string) { for (const [id, l] of this.lines) if (l.device === device) { l.talk?.end(); this.lines.delete(id); } }

  /** Calls the relay or hangs up, as it is needed now, and says who is in the group. */
  settle() {
    if (this.stopped) return; const { book } = this, all = book.all(); this.awake.set(all.length > 0 && book.awake);
    if (this.code || all.some(p => p.own)) { const g = book.begin(); if (this.line?.g.group !== g.group) this.close(); const on = this.line?.state === "on"; this.line = this.hub.open("phones", g); if (on) this.members(this.line); }
    else { this.close(); if (book.group) { book.finish(); this.sweeps = 0; this.sweep(); } }
    const far = new Set(all.map(p => p.group)); far.delete(this.line?.g.group ?? ""); for (const [group, c] of this.sides) if (!far.has(group) || book.into(group)?.me !== c.g.me) { this.sides.delete(group); this.hub.close("phones", group); }
    for (const group of far) { const g = book.into(group); if (!g) continue; const had = this.sides.get(group), c = this.hub.open("phones", g, group === book.common()?.group ? undefined : !Object.values(book.within).some(x => group in x)); this.sides.set(group, c); if (had?.state === "on") this.members(c); }
    const over = book.doors.filter(d => !book.holds(d.group)); if (over.length) { book.doors = book.doors.filter(d => !over.includes(d)); for (const g of over) book.leave(g); this.sweeps = 0; this.sweep(); }
    this.host.changed();
  }
  private close() { const l = this.line; this.line = null; if (l) this.hub.close("phones", l.g.group); }
  /** Who is in this group, as far as this Mac knows. */
  private members(on: Caller) {
    const c = on === this.line ? this.code : null, all: Member[] = this.book.all().filter(p => p.group === on.g.group).slice(0, LIMITS.devices).map(({ id, hash }) => ({ id, hash })); if (c && c.until > Date.now()) all.push({ id: c.keys.id, hash: c.hash, ms: c.until - Date.now() }); on.say({ t: "members", all });
    if (!on.can.includes(MACS)) return; for (const g of this.book.given) if (g.group === on.g.group) void this.letIn(g); this.putOut([]);
  }

  /* ---- other Macs ---- */

  /** Asks the relay for something in a group. False also when it can't be reached. */
  private relay(on: Caller, m: { t: "add"; id: string; hash: string; lead: true } | { t: "remove"; id: string }): Promise<boolean> { if (on.state !== "on" || !on.can.includes(MACS)) return Promise.resolve(false); const q = ++this.q; return new Promise(ok => { const late = setTimeout(() => { this.waiting.delete(q); ok(false); }, 10_000); this.waiting.set(q, x => { clearTimeout(late); this.waiting.delete(q); ok(x); }); on.say({ ...m, q }); }); }
  private at = (group: string) => this.callers.find(c => c.g.group === group);
  /** Lets another Mac into the group where phones are. It is said again whenever the line is new, in case the relay forgot. */
  async letIn(g: Given): Promise<void> { const c = this.at(g.group); if (c) await this.relay(c, { t: "add", id: g.id, hash: await hashOf(fromText(g.token)!), lead: true }); }
  /** Puts these out of their groups, now or as soon as the relay can be told. */
  putOut(more: { group: string; id: string }[]) {
    if (more.length) this.book.outs = [...this.book.outs, ...more].slice(-200);
    for (const o of this.book.outs) { const c = this.at(o.group); if (c) void this.relay(c, { t: "remove", id: o.id }).then(ok => { if (ok) this.book.outs = this.book.outs.filter(x => x.id !== o.id || x.group !== o.group); }); else if (!this.book.into(o.group)) this.book.outs = this.book.outs.filter(x => x !== o && (x.id !== o.id || x.group !== o.group)); }
  }
  /** A Mac that knew their keys was disconnected. Phones that are here now hear it at once, and the others when they come. */
  spoil() { this.book.spoil(); for (const l of this.lines.values()) { const p = l.talk && this.known(l.on.g, l.device); if (p?.stale) void l.talk!.pipe.say({ next: p.gen + 1 }); } }
  /** This Mac isn't one of them any more, and the phones stay with the others. */
  forgetAll() { for (const p of this.book.all()) this.cut(p.id); this.cancelCode(); const left = this.book.forgetAll(); this.close(); for (const g of this.sides.keys()) this.hub.close("phones", g); this.sides.clear(); for (const g of left) this.book.leave(g); this.sweeps = 0; this.sweep(); this.settle(); }
  private cancelCode() { if (this.codeTimer) clearTimeout(this.codeTimer); this.codeTimer = null; this.code = null; }

  /* ---- the line to the relay ---- */

  welcome(c: Caller) { if (this.callers.includes(c)) this.members(c); }
  text(_: Caller, m: FromRelay) { if (m.t === "done") this.waiting.get(m.q)?.(m.ok); }
  changed() { this.host.changed(); }
  dropped(c: Caller) { this.drops.set(c, (this.drops.get(c) ?? 0) + 1); for (const [k, m] of this.held) if (m.on === c) this.held.delete(k); if (!this.held.size) { if (this.again) clearTimeout(this.again); this.again = null; this.fails = 0; } for (const [id, l] of this.lines) if (l.on === c) { l.talk?.end(); this.lines.delete(id); } }
  went(_: Caller, m: Here) { const l = this.lines.get(m.line); if (!l) return; this.lines.delete(m.line); l.talk?.end(); if (l.talk && this.book.get(l.device)) this.book.saw(l.device); if (this.code?.used && this.code.keys.id === l.device) this.cancel(); else this.host.changed(); }
  came(on: Caller, l: Here) { if (this.lines.size < 2 * LIMITS.lines) this.lines.set(l.line, { on, device: l.device, confirm: null, talk: null, hellos: new Bucket(1, 10, Date.now()), turn: Promise.resolve() }); }
  mail(c: Caller, from: string, body: Bytes) { this.inTurn(c, from, body); }
  live(_: Caller, who: string, body: Bytes) { const l = this.lines.get(who); if (l) l.turn = l.turn.then(() => this.hear(who, l, body)).catch(() => { l.confirm = null; }); }
  private async hear(id: string, l: Line, b: Bytes) {
    if (this.lines.get(id) !== l) return;
    if (isHello(b)) {
      if (!l.hellos.take(1, Date.now())) return; l.talk?.end(); l.talk = null; l.confirm = null; const c = this.code?.keys.id === l.device && !this.code.used && this.code.until > Date.now() ? this.code : null, p = c ? null : this.known(l.on.g, l.device); if (!c && !p) return;
      const { g } = l.on, a = await answer(this.ends(g, l.device), (c?.keys ?? p!).psk, b, pack({ v: TALK, app: VERSION, name: this.host.name(), ...(c ? this.about() : { key: toText((await this.book.key()).pub), /** A Mac that knows its key isn't yours any more. */ ...(p!.stale && { next: p!.gen + 1 }) }) })); l.confirm = a.confirmed; l.on.send(id, a.bytes); return;
    }
    if (l.talk) return void l.talk.pipe.hear(b);
    if (!l.confirm) return; const { locks } = await l.confirm(b); l.confirm = null; if (this.lines.get(id) !== l) return;
    const joins = this.code?.keys.id === l.device, talk: Talk = new Talk(new Pipe(locks, x => l.on.send(id, x), (h, body) => talk.hear(h, body), () => { talk.end(); if (l.talk === talk) l.talk = null; }), joins ? (what, w, body) => this.join(what, w, body) : (what, w, body) => this.asked(l.device, what, w, body), joins ? null : this.host.watch); l.talk = talk;
    if (!joins) { this.book.saw(l.device); this.host.changed(); }
  }
  private known = (g: Group, id: string): Phone | null => { const p = this.book.get(id); return p && p.group === g.group ? p : null; };
  private ends = (g: Group, guest: string): Ends => ({ group: g.group, host: g.me, guest });
  private about() { const ds = this.host.store.overview().flatMap(p => p.designs); return { designs: ds.length, last: ds.length ? Math.max(...ds.map(d => d.at)) : null }; }

  /* ---- what comes in ---- */

  private async asked(id: string, what: unknown, b: Record<string, unknown>, body: Bytes): Promise<Answer> {
    const p = this.book.get(id); if (!p) throw new UserError(NOBODY);
    if (what === "key") { if (p.stale && b.gen === p.gen + 1 && body.length === 32) { this.book.next(id, body, p.gen + 1); this.onChange(); } return { type: "application/json", body: Buffer.from("{}") }; }
    if (Date.now() - p.seen > 60_000) this.book.saw(id); return this.host.ask(what, b, p.own);
  }
  /** All that a code is good for. The first phone that says so has it. */
  private async join(what: unknown, b: Record<string, unknown>, psk: Bytes): Promise<Answer> {
    const c = this.code; if (!c || c.used || c.until <= Date.now()) throw new UserError("This code was used already, or has run out. Show a new one on the Mac."); if (what !== "join") throw new UserError("Connect this phone first.");
    const { id, hash, was } = b, name = String(b.name ?? "").replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "").trim().slice(0, 40) || "Phone"; if (!isId(id) || fromText(hash, 32) === null || psk.length !== 32 || id === this.book.group!.me || id === c.keys.id || this.book.get(id)) throw new UserError("This phone couldn’t be connected. Try it with a new code.");
    // The same phone again, so it isn't there twice.
    if (isId(was) && this.book.get(was)) this.forget(was);
    if (this.book.all().length >= LIMITS.devices) throw new UserError(`${LIMITS.devices} phones are connected already. Disconnect one on the Mac first.`);
    c.used = true; this.book.add({ id, name, psk, hash: hash as string }); const key = toText((await this.book.key()).pub), me = this.book.group!.me; this.settle(); this.onChange(); // It is in the group before it hears that it is.
    if (this.codeTimer) clearTimeout(this.codeTimer); this.codeTimer = setTimeout(() => { if (this.code === c) this.cancel(); }, 5000); // The code goes as soon as it has hung up.
    return { type: "application/json", body: Buffer.from(JSON.stringify({ host: me, key })) };
  }
  /**
   * What a phone left here, now or while this Mac was away. The relay throws it away once it hears "got", and the phone shows it as
   * sent. So that is only said when it was taken, now or before, or never can be. When this Mac couldn't save it, the relay keeps it,
   * and it is tried again. What was taken and that it was are one change, so trying twice is safe.
   */
  private async taken(on: Caller, from: string, b: Bytes) {
    if (b.length <= ID) return; const id = toText(b.slice(0, ID)); if (this.waits(id, from)) return this.hold(on, id, from, b, 0);
    try { await this.takes(on.g, from, id, b); } catch (e) { if (!this.stopped) { console.error(e); this.hold(on, id, from, b, 1); } return; }
    this.held.delete(id); if (!this.held.size) this.fails = 0; on.say({ t: "got", ids: [id] });
  }
  /** Returns when there is nothing left to do with it, and throws when there is. */
  private async takes(g: Group, from: string, id: string, b: Bytes) {
    const p = this.known(g, from); if (!p) return; const key = await this.book.key(); let left: Partial<Left> | null = null;
    for (const psk of [p.psk, ...(p.old ? [p.old] : [])]) try { left = unpack(await openMail(key, this.ends(g, from), psk, b.slice(0, ID), b.slice(ID))).head as unknown as Partial<Left>; break; } catch {} if (!left) return; // It isn't from that phone, or was altered.
    const words = left;
    const now = Date.now(), n = this.book.unplaced.length; if (!Number.isFinite(left.at) || left.at! < now - MAIL_AGE || left.at! > now + 864e5) return;
    await this.host.store.tx(() => { if (this.book.get(from) && this.book.firstTime(id)) takeLeft(this.host.store, this.host.numbers, this.book, words, p); });
    if (this.book.unplaced.length !== n) this.host.changed();
  }
  /** Something came from another Mac. What was left about it can take its place now. */
  async arrived() { const waits = this.book.unplaced.some(u => u.keep || u.once) || this.book.later.length > 0; if (waits && !this.stopped && (await this.host.store.tx(() => takeWaiting(this.host.store, this.host.numbers, this.book)))) this.host.changed(); }
  /** One after the other, in the order the relay has them. What still stands in line when the line to the relay ends comes again with the next. */
  private inTurn(on: Caller, from: string, b: Bytes) { const n = this.drops.get(on); this.mails = this.mails.then(() => (n === this.drops.get(on) ? this.taken(on, from, b) : undefined)); }
  /** Whether something the same phone left before this one is still to be saved. One that never can be doesn't hold up the others for good. */
  private waits(id: string, from: string) { for (const [k, m] of this.held) { if (k === id) return false; if (m.from === from && m.tries < PATIENCE) return true; } return false; }
  /** Tried again in a while. The relay has it too, and brings it whenever the line is new. */
  private hold(on: Caller, id: string, from: string, b: Bytes, tried: number) {
    const m = this.held.get(id); if (on.state !== "on" || (!m && this.held.size >= LIMITS.mails)) return; if (m) m.tries += tried; else this.held.set(id, { on, from, b, tries: tried });
    if (!m && tried) { this.fails = 0; if (this.again) clearTimeout(this.again); this.again = null; } // It doesn't wait as long as one that failed often.
    this.again ??= setTimeout(() => { this.again = null; this.fails++; for (const m of this.held.values()) this.inTurn(m.on, m.from, m.b); }, Math.min(300_000, AGAIN.ms * 2 ** this.fails));
  }

  /* ---- groups that are over ---- */

  /** This Mac has left one, and the relay is told as soon as it can be. */
  leave(g: Group) { this.book.over(g); this.settle(); this.sweeps = 0; this.sweep(); }
  /** Tells the relay to forget a group. If it can't be reached this is tried again, and the group's phones are locked out here either way. */
  private sweep() {
    if (this.sweeping || this.stopped) return; const g = this.book.ending[0]; if (!g) return; let done = false;
    const ws = dial(this.go, g, false), over = (told: boolean) => { if (done) return; done = true; clearTimeout(late); this.sweeping = null; try { ws.close(); } catch {} if (this.stopped) return; if (told) { this.sweeps = 0; this.book.ended(g.group); } this.sweeping = setTimeout(() => { this.sweeping = null; this.sweep(); }, told ? 0 : Math.min(3600_000, 2000 * 2 ** this.sweeps++)); }, late = setTimeout(() => over(false), 15_000); this.sweeping = late;
    ws.onmessage = () => { try { ws.send(JSON.stringify({ t: "end" } satisfies ToRelay)); } catch {} }; ws.onerror = () => {}; ws.onclose = e => over(e.code === CLOSED.ended || e.code === CLOSED.out);
  }
}
export type { Phone };
