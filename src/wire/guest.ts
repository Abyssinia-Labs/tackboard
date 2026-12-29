/**
 * A phone's end of the line. It calls the relay, opens a locked line to a Mac as soon as one is there, asks it for things, and leaves
 * what can't wait with the relay while all of them are away. With several Macs, it goes on with whichever answers. It knows nothing
 * about pages.
 */
import type { Event } from "../store";
import { type Bytes, fromText, join, random, toText } from "./bytes";
import { BEAT, CLOSED, type FromRelay, HEAD, ID, KIND, PING, PONG, type ToRelay, VERSION, credentials, frame } from "./relay";
import { AHEAD, type Ends, type Head, Pipe, TALK, call, pack, sealMail, unpack } from "./session";

export type Me = { group: string; me: string; /** Null with a code, which is for whichever Mac shows it. */ host: string | null; psk: Bytes; token: Bytes; /** The other keys that this phone can make, and how many it had before this one. */ keys?: { gen: number; of(gen: number): Promise<Bytes> } };
/** What the Mac says first. */
export type Hello = { v: number; app: string; name: string; /** What to lock mail for it with. */ key?: string; /** With a code. */ designs?: number; last?: number | null; /** It asks for this one of the phone's keys: somebody else knows those before. */ next?: number };
/** `calling`: not known yet. `open`: the Mac answers. `away`: it doesn't. `offline`: the relay doesn't either. `out`: this phone isn't in the group. `old`: this page can't talk to it. */
export type Line = "calling" | "open" | "away" | "offline" | "out" | "old";
export type Got = { ok: number; type: string; body: Bytes };
export type On = { line(l: Line): void; hello?(h: Hello): void; events?(es: Event[]): void; reload?(): void; /** The key is another one now. */ gen?(gen: number): void };
/** The Mac isn't there. It is a TypeError, as when a page can't reach its server. */
export class NoAnswer extends TypeError { constructor(m = "The Mac isn’t answering.") { super(m); } }

type Pending = { ok: (g: Got) => void; no: (e: Error) => void; first: { ok: number; type: string; zip: boolean } | null; parts: Bytes[] };
type Mail = { id: string; /** The Mac that can open it. */ host: string; body: Bytes; ok: () => void; no: (e: Error) => void };
/** `quiet`: how long nothing is heard of the Mac before an open page asks whether it is still there. */
export const PATIENCE = { answer: 5000, hello: 8000, quiet: 40_000, /** The Mac it talked to last gets this much of a start. */ first: 700 };
/** How many keys further on a Mac may be than this browser knows. */
const AHEAD_BY = 24;
const unzip = async (b: Bytes): Promise<Bytes> => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());

export class Guest {
  line: Line = "calling"; /** When the Mac was last here, while it isn't. */ since: number | null = null; hello: Hello | null = null;
  private ws: WebSocket | null = null; private over = false; private pipe: Pipe | null = null; private to: string | null = null; /** The Mac it talks to, or did last. */ host: string | null;
  /** The Macs that are at the relay now, by line, and what was said to each. */ private leads = new Map<string, string>(); private calls = new Map<string, { answered: Awaited<ReturnType<typeof call>>["answered"]; at: number }>(); private known: Set<string> | null = null; private talked: string | null = null; private others: Timer | null = null; private gen: number; private psks: Bytes[];
  private pending = new Map<number, Pending>(); private n = 0; private got = 0; private acked = 0; private heard = 0; private asked = 0; private macHeard = 0; private pinged = 0; private seq = 0; private design: number | null = null;
  private tries = 0; private retry: Timer | null = null; private tick: Timer; private mails = new Map<string, Mail>(); private turn: Promise<unknown> = Promise.resolve();
  constructor(private at: string, private me: Me, private on: On, private key: Bytes | null = null) { this.host = me.host; this.gen = me.keys?.gen ?? 0; this.psks = [me.psk]; this.tick = setInterval(() => this.beat(), 1000); this.connect(); }

  /** What to lock mail for the Mac with. */
  get mailKey() { return this.key; }
  /** Whether this phone is connected to more than one. */
  get several() { return (this.known?.size ?? 0) > 1; }
  private set(l: Line) { if (l === this.line || this.over) return; this.line = l; this.on.line(l); }
  private connect() {
    if (this.ws || this.over) return; const ws = (this.ws = new WebSocket(`${this.at.replace(/^http/, "ws")}/g/${this.me.group}`, credentials(this.me.me, toText(this.me.token)))); ws.binaryType = "arraybuffer"; this.asked = this.heard = Date.now();
    ws.onmessage = e => { if (this.ws !== ws) return; this.heard = Date.now(); if (typeof e.data === "string") { if (e.data !== PONG) void this.text(e.data); } else { const b = new Uint8Array(e.data as ArrayBuffer), l = this.to; this.turn = this.turn.then(() => this.data(b, l)).catch(() => {}); } };
    ws.onerror = () => {}; ws.onclose = e => { if (this.ws === ws) this.lost(e.code); };
  }
  private lost(code: number) {
    this.leads.clear(); this.hangUp(); this.ws = null; if (this.over) return;
    if (code === CLOSED.out || code === CLOSED.ended) return this.finish("out"); if (code === CLOSED.old) return this.finish("old");
    this.tries++; if (this.tries > 1 || this.line !== "calling") this.set("offline"); this.retry = setTimeout(() => { this.retry = null; this.connect(); }, Math.max(code === CLOSED.much ? 5000 : 0, Math.min(30_000, 400 * 2 ** this.tries)) * (.7 + Math.random() * .6));
  }
  private finish(l: Line) { this.set(l); this.close(); }
  /** The page is seen again, or the phone is back on a network. */
  wake() { if (this.over || (this.ws && Date.now() - this.heard < 20_000)) return; const ws = this.ws; if (ws) { ws.onclose = null; ws.close(); this.leads.clear(); this.hangUp(); this.ws = null; } if (this.retry) clearTimeout(this.retry); this.retry = null; this.tries = 0; this.connect(); }
  close() { this.over = true; clearInterval(this.tick); if (this.retry) clearTimeout(this.retry); this.hangUp(); for (const m of this.mails.values()) m.no(new NoAnswer()); this.mails.clear(); const ws = this.ws; this.ws = null; if (ws) { ws.onclose = null; ws.close(); } }
  /** The line to the Mac is gone, and so is everything it was asked. */
  private hangUp() { this.pipe?.end(false); this.pipe = null; this.calls.clear(); this.to = null; if (this.others) clearTimeout(this.others); this.others = null; const all = [...this.pending.values()]; this.pending.clear(); for (const p of all) p.no(new NoAnswer()); }

  private beat() {
    const now = Date.now(); if (!this.ws) return;
    if (now - this.heard > BEAT + 15_000) { const ws = this.ws; ws.onclose = null; ws.close(); return this.lost(0); }
    if (this.ws.readyState === 1 && now - this.asked >= BEAT) { this.asked = now; this.ws.send(PING); }
    // It is still at the relay as far as anybody knows, and may be asleep.
    if (this.calls.size && !this.pipe && [...this.calls.values()].every(c => now - c.at > PATIENCE.hello)) { this.away(this.macHeard || null); this.look(true); }
    if (this.pipe && now - this.macHeard > (this.pending.size || this.pinged > this.macHeard ? PATIENCE.answer : typeof document === "undefined" || document.visibilityState === "visible" ? PATIENCE.quiet : Infinity)) { if (this.pinged <= this.macHeard) { this.pinged = now; void this.pipe.say({ ping: true }); } else if (now - this.pinged > PATIENCE.answer) { this.hangUp(); if (this.leads.size > 1) this.set("calling"); else this.away(this.macHeard); this.look(true); } }
  }
  private away(since: number | null) { this.since = since ?? this.since; this.set("away"); }
  private say(m: ToRelay) { this.ws?.send(JSON.stringify(m)); }

  private async text(s: string) {
    let m: FromRelay; try { m = JSON.parse(s); } catch { return; }
    if (m.t === "welcome") { this.tries = 0; this.leads = new Map(m.lines.map(l => [l.line, l.device])); this.known = new Set([...this.leads.values(), ...Object.keys(m.away)]); this.post(); if (this.leads.size) this.look(); else this.away(Math.max(0, ...Object.values(m.away)) || null); }
    else if (m.t === "came") { this.leads.set(m.line, m.device); this.known?.add(m.device); if (this.pipe && m.device !== this.host) return; if (this.pipe) this.hangUp(); await this.hail(m.line); }
    else if (m.t === "went") { this.leads.delete(m.line); this.calls.delete(m.line); if (m.line !== this.to) return void (!this.pipe && !this.leads.size && this.away(m.at)); this.hangUp(); if (!this.leads.size) return this.away(m.at); this.set("calling"); this.look(true); }
    else if (m.t === "kept" || m.t === "full") { const x = this.mails.get(m.id); this.mails.delete(m.id); if (m.t === "kept") x?.ok(); else x?.no(new Error("Too much is waiting for the Mac already. What you wrote is kept here.")); }
  }
  private ends = (host: string): Ends => ({ group: this.me.group, host, guest: this.me.me });
  /** Calls the Macs that are there. The one it talked to last comes first, unless that is the one that went quiet. */
  private look(all = false) {
    const first = all ? undefined : [...this.leads].find(([, d]) => d === this.host)?.[0], rest = [...this.leads.keys()].filter(l => l !== first); if (this.others) clearTimeout(this.others); this.others = null;
    if (first) void this.hail(first); if (!first) for (const l of rest) void this.hail(l); else if (rest.length) this.others = setTimeout(() => { this.others = null; if (!this.pipe) for (const l of rest) if (this.leads.has(l)) void this.hail(l); }, PATIENCE.first);
  }
  /** Every key a Mac may know this phone by, this browser's own first. */
  private async all(): Promise<Bytes[]> { const { keys } = this.me; if (keys && this.psks.length === 1) this.psks = await Promise.all(Array.from({ length: AHEAD_BY }, (_, i) => (i ? keys.of(this.gen + i) : this.psks[0]!))); return this.psks; }
  private async hail(line: string) { const host = this.leads.get(line); if (!host) return; const c = await call(this.ends(host), ...(await this.all())); if (this.leads.get(line) !== host || !this.ws || this.pipe) return; this.calls.set(line, { answered: c.answered, at: Date.now() }); this.send(line, c.hello); }
  private send(to: string, b: Bytes) { try { this.ws?.send(frame(KIND.live, fromText(to)!, b)); } catch {} }

  private async data(b: Bytes, to: string | null) {
    if (b.length <= HEAD || b[0] !== VERSION) return; const from = toText(b.subarray(2, HEAD)), body = b.slice(HEAD);
    if (b[1] === KIND.mail) return this.say({ t: "got", ids: [toText(body.subarray(0, ID))] }); // Nothing is sent to phones that way yet.
    if (this.pipe) return void (from === this.to && to === this.to && this.pipe.hear(body)); const c = this.calls.get(from), host = this.leads.get(from); if (!c || !host) return;
    // What doesn't open isn't from the Mac, and is as if nothing had come.
    const { said, nth, confirm } = await c.answered(body), hi = unpack(said).head as unknown as Hello; if (this.calls.get(from) !== c || this.pipe) return;
    if (hi.v !== TALK) { this.hello = hi; this.on.hello?.(hi); return this.finish("old"); }
    const { bytes, locks } = await confirm(pack({ v: TALK })); if (this.calls.get(from) !== c || this.pipe) return;
    this.calls.clear(); if (this.others) clearTimeout(this.others); this.others = null; this.to = from; this.host = host; this.got = this.acked = 0; this.macHeard = Date.now(); this.pinged = 0; if (nth) this.turned(this.gen + nth, this.psks[nth]!);
    // Another Mac counts what happens there for itself, and this phone hasn't heard any of it.
    if (this.talked !== host) { if (this.talked) this.seq = 0; this.talked = host; }
    const pipe: Pipe = (this.pipe = new Pipe(locks, x => this.send(from, x), (h, body) => this.hear(h, body), () => { if (this.pipe !== pipe) return; this.hangUp(); void this.hail(from); })); this.send(from, bytes);
    this.hello = hi; if (hi.key) this.key = fromText(hi.key); this.since = null; this.on.hello?.(hi); if (this.design !== null) this.watch(this.design); this.set("open"); if (hi.next && hi.next > this.gen) void this.renew(hi.next);
  }
  private turned(gen: number, psk: Bytes) { this.gen = gen; this.psks = [psk]; this.on.gen?.(gen); }
  /** Gives the Mac the next key. Should the answer get lost, this phone still tries both. */
  private async renew(gen: number) { const { keys } = this.me; if (!keys || gen > this.gen + AHEAD_BY) return; const psk = await keys.of(gen); try { if ((await this.ask("key", { gen }, psk)).ok === 200 && gen > this.gen) this.turned(gen, psk); } catch {} }
  private hear(h: Head, body: Bytes) {
    this.macHeard = Date.now();
    if (Array.isArray(h.e)) { const es = h.e as Event[]; this.seq = es.at(-1)?.seq ?? this.seq; this.on.events?.(es); } else if (h.reload) this.on.reload?.();
    if (typeof h.next === "number" && h.next > this.gen) void this.renew(h.next); if (typeof h.a !== "number") return;
    this.got += body.length; if (this.got - this.acked >= AHEAD / 4) { this.acked = this.got; void this.pipe?.say({ ack: this.got }); }
    const p = this.pending.get(h.a); if (!p) return; p.first ??= { ok: Number(h.ok), type: String(h.type), zip: h.zip === true }; p.parts.push(body); if (!h.last) return;
    this.pending.delete(h.a); const { ok, type, zip } = p.first, whole = p.parts.length === 1 ? p.parts[0]! : join(...p.parts); if (zip) unzip(whole).then(body => p.ok({ ok, type, body }), p.no); else p.ok({ ok, type, body: whole });
  }

  /** Fails with `NoAnswer` when the Mac isn't there, or goes before it has answered. */
  ask(what: string, b: object = {}, body?: Bytes): Promise<Got> {
    const { pipe } = this; if (!pipe) return Promise.reject(new NoAnswer()); const q = ++this.n; if (!this.pending.size) this.macHeard = Date.now();
    return new Promise((ok, no) => { this.pending.set(q, { ok, no, first: null, parts: [] }); void pipe.say({ q, do: what, with: b }, body); });
  }
  /** Tells what changes, all of it for the design with this number. 0 is for none in particular. */
  watch(design: number) { this.design = design; void this.pipe?.say({ watch: { from: this.seq, design } }); }

  /** Leaves something for the Mac, whether it is there or not. It is safe once this returns. With the same number it is still taken only once. */
  async leave(b: object, id = toText(random(ID))): Promise<void> {
    const { key, host } = this; if (!key || !host || (this.known && !this.known.has(host))) throw new NoAnswer(); const n = fromText(id, ID)!, body = join(n, await sealMail(key, this.ends(host), this.psks[0]!, n, pack(b as Head)));
    return new Promise((ok, no) => { const late = setTimeout(() => { this.mails.delete(id); no(new NoAnswer("Your phone isn’t online. What you wrote is kept here.")); }, 15_000); this.mails.set(id, { id, host, body, ok: () => { clearTimeout(late); ok(); }, no: e => { clearTimeout(late); no(e); } }); if (this.ws?.readyState === 1) this.post(); });
  }
  private post() { for (const m of this.mails.values()) try { this.ws?.send(frame(KIND.mail, fromText(m.host)!, m.body)); } catch {} }
}
