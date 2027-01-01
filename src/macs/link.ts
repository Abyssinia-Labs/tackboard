/**
 * This Mac and one other. While both are awake they have a locked line: each says how far it has everything, and gets what comes
 * after that. While the other one is away, what changed here waits for it at the relay, locked.
 */
import { VERSION } from "../config";
import { type Bytes, fromText, join, random, toText, utf8, words } from "../wire/bytes";
import { Bucket, ID, KIND, LIMITS, SORT, type Why, frame } from "../wire/relay";
import { type Ends, type Head, Pipe, TALK, answer, call, isHello, openMail, pack, sealMail, unpack } from "../wire/session";
import type { Coming } from "./cargo";
import type { Peer } from "./circle";
import type { Macs } from "./macs";
import type { Piece } from "./pictures";
import { type Part, erasOf } from "./shared";
import { Talk } from "./talk";

/** So much goes at once, and so many of those before the other one has said that it saved them. */
const PARTS = 96 * 1024, AHEAD = 6;
/** How much of a parcel goes into one message that waits at the relay. */
const CHUNK = 120 * 1024;
/** "Call me again", from the one that is called. It isn't locked, because there is no line then. The most somebody else could do with it is what they can do anyway: cut the line. */
const AGAIN = 0;
/** `answer`: how long until a Mac that says nothing counts as asleep. `rest`: how long until a second change goes with the first. */
export const WAIT = { answer: 8000, rest: 400, again: 3600_000 };
type Parcel = { head: Head; pieces: (Bytes | undefined)[]; ns: number[] };

export class Link {
  /** The designs it doesn't have yet, when there are enough of them to wait for, and how far each goes. */ private going: number[] = [];
  get sending(): { done: number; of: number } | null { const had = this.p.had[this.m.shared.me.id] ?? 0, done = this.going.filter(n => n <= had).length; return this.talk && done < this.going.length ? { done, of: this.going.length } : null; }
  /** It talks in a way that this version doesn't know all of. */ newer = false;
  talk: Talk | null = null; /** Why the relay takes no more for it. */ full: Why | null = null; line: string | null = null;
  private answered: Awaited<ReturnType<typeof call>>["answered"] | null = null; private confirm: Awaited<ReturnType<typeof answer>>["confirmed"] | null = null; private hellos = new Bucket(1, 10, Date.now()); private turn: Promise<unknown> = Promise.resolve(); private hailed = 0; private beaten = Date.now(); private pinged = 0;
  /** How far it was sent over this line, and what of that it hasn't confirmed. */ private sent: Record<string, number> = {}; private flying: { mac: string; to: number; at: number }[] = []; private pumping = false; private more = false; private room: (() => void) | null = null;
  private asking: string[] | null = null; private fetching: string | null = null; private none = new Set<string>(); private told = ""; private offered = "";
  private parcels = new Map<string, Parcel>(); private filling = false; private fillAgain = false; private fillLater: Timer | null = null; private cleared = 0; private receipt: string | null = null; private receiptLater: Timer | null = null; private listed = 0; private blank = false;
  /** It has said over this line what it has. */ allSaid = false; /** It was greeted and didn't answer in time, so it is taken to be asleep until it does. */ private mute = false; /** When it was last there, or came. */ quiet = Date.now();
  constructor(private m: Macs, readonly id: string) {}
  /** How far this Mac's changes may be known there. */ private reach = 0;
  get reached() { return Math.max(this.reach, this.p.had[this.m.shared.me.id] ?? 0, this.p.boxed); }
  get p(): Peer { return this.m.circle.get(this.id)!; }
  private get there() { return this.m.links.get(this.id) === this; }
  private ends = (): Ends => { const me = this.m.me!; return me < this.id ? { group: this.m.group!, host: this.id, guest: me } : { group: this.m.group!, host: me, guest: this.id }; };
  private head = (): Head => { const { shared, circle } = this.m; this.offered = JSON.stringify(shared.had) + this.m.whole; return { v: TALK, app: VERSION, name: this.m.name, self: shared.me.id, had: shared.had, names: circle.names(), key: toText(this.m.key!.pub), whole: this.m.whole, /** Which of its runs this Mac's copy of its changes is from. */ eras: shared.eras(this.p.self) }; };

  /* ---- the locked line ---- */

  came(line: string) { this.close(); this.quiet = Date.now(); this.mute = false; this.line = line; if (this.m.me! < this.id) void this.hail(); else this.hailed = Date.now(); }
  went(line: string) { if (line !== this.line) return; this.line = null; this.close(); }
  close() { this.answered = this.confirm = null; this.hailed = 0; this.allSaid = false; const t = this.talk; this.talk = null; if (t) this.quiet = Date.now(); t?.end(); this.free(); this.fill(); }
  /** Whatever waited for room looks again. */
  private free() { this.room?.(); this.room = null; }
  private keys = () => [this.p.psk, ...(this.p.old ? [this.p.old] : [])];
  private async hail() {
    const { line } = this; if (!line) return; this.hailed = Date.now(); const tries = await Promise.all(this.keys().map(k => call(this.ends(), k))); if (this.line !== line || !this.there) return;
    // One hello goes out for each key that may be the right one. The other end answers with the one it has.
    let n = 0; const next = () => { const c = tries[n++]; if (!c) return false; this.answered = c.answered; this.m.send(line, c.hello); return true; }; next(); this.nextKey = next;
  }
  private nextKey: () => boolean = () => false;
  live(line: string, b: Bytes) { if (line === this.line) this.turn = this.turn.then(() => (this.line === line && this.there ? this.hear(line, b) : undefined)).catch(() => {}); }
  private async hear(line: string, b: Bytes) {
    if (isHello(b)) { if (this.m.me! < this.id || !this.hellos.take(1, Date.now())) return; const t = this.talk; this.talk = null; t?.end(); const a = await answer(this.ends(), this.p.psk, b, pack(this.head())); this.confirm = a.confirmed; this.hailed = Date.now(); return this.m.send(line, a.bytes); }
    if (b.length === 1 && b[0] === AGAIN) { if (this.m.me! < this.id && this.hellos.take(1, Date.now()) && !this.answered) { const t = this.talk; this.talk = null; t?.end(); await this.hail(); } return; }
    if (this.talk) return void this.talk.pipe.hear(b);
    if (this.answered) {
      const f = this.answered; let said: Bytes, confirm; try { ({ said, confirm } = await f(b)); } catch { if (this.answered === f) this.nextKey(); return; } this.answered = null; const first = await confirm(pack(this.head())); if (this.line !== line) return;
      const open = this.start(line, first.locks); this.m.send(line, first.bytes); return open(unpack(said).head);
    }
    if (!this.confirm) return this.again(); const f = this.confirm; this.confirm = null; const { said, locks } = await f(b); if (this.line === line) return this.start(line, locks)(unpack(said).head);
  }
  private start(line: string, locks: ConstructorParameters<typeof Pipe>[0]) {
    const talk: Talk = new Talk(new Pipe(locks, x => this.m.send(line, x), (h, body) => talk.hear(h, body), () => talk.end()), () => this.m.calm(), async (h, body) => void (await this.take(h, body)), () => { this.free(); if (this.talk === talk) { this.talk = null; this.quiet = Date.now(); this.m.host.changed(); this.fill(); if (this.line !== line) return; if (this.m.me! > this.id) this.again(); else setTimeout(() => { if (this.line === line && !this.talk) void this.hail(); }, 500); } });
    return (h: Head) => { if (!this.there) return talk.end(); this.sent = {}; this.flying = []; this.free(); this.allSaid = this.mute = false; this.asking = this.fetching = null; this.none.clear(); this.m.pictures.let(this); this.talk = talk; this.listed = 0; this.pinged = 0; this.opened(h); };
  }
  private opened(h: Head) {
    const { circle, shared } = this.m, knew = this.p.had[this.m.shared.me.id] ?? 0, had = numbers(h.had), self = String(h.self); this.going = []; this.newer = Number(h.v) > TALK; for (const [mac, name] of Object.entries((h.names ?? {}) as Record<string, string>).slice(0, 50)) if (typeof name === "string" && mac !== shared.me.id) circle.name(mac, name.slice(0, 60));
    circle.set(this.id, { name: String(h.name).slice(0, 60), app: String(h.app).slice(0, 20), self, seen: Date.now(), had, key: fromText(h.key) ?? this.p.key, whole: h.whole === true, top: Math.max(self === this.p.self ? this.p.top : 0, had[self] ?? 0), ...(this.m.me! < this.id && this.p.old && { old: null }) }); circle.name(self, this.p.name);
    // It knows something else of this Mac than this Mac does, or more, so this one came back from a copy.
    const theirs = had[shared.me.id] ?? 0, mine = shared.had[shared.me.id] ?? 0, fork = shared.fork(theirs, erasOf(h.eras)); if (fork !== null || theirs > mine) { void this.m.again(fork ?? Math.min(knew, mine)); return; }
    if (this.p.lent && this.m.me! > this.id) { const psk = random(32); this.mine = psk; void this.talk!.say({ psk: toText(psk) }); }
    this.told = this.offered; this.said(); /* Something may have come in since it said hello. */ this.m.opened(this); this.first(); this.pump(); this.want(); this.m.host.changed();
  }
  private mine: Bytes | null = null;
  private again() { if (this.line && this.m.me! > this.id && this.hellos.take(1, Date.now())) this.m.send(this.line, Uint8Array.of(AGAIN)); }

  /** Looks now and then whether it is still there. */
  beat(now: number) {
    if (this.line && !this.talk && now - this.hailed > WAIT.answer && this.hailed) { this.mute = true; if (this.m.me! < this.id) void this.hail(); this.fill(); }
    const gap = now - this.beaten > 5000, t = this.talk; this.beaten = now; if (!t) return; const old = Math.min(...this.flying.map(f => f.at), Infinity), waits = this.pinged > t.heard;
    if (waits && now - this.pinged > WAIT.answer / 2) { if (!gap) return t.end(); this.pinged = now; return t.ping(); } // This one slept too, or the answer would be here.
    if (!waits && (gap || now - t.heard > (this.allSaid ? 25_000 : 2000) || (now - old > WAIT.answer / 2 && now - t.heard > WAIT.answer / 2))) { this.pinged = now; t.ping(); }
  }
  /** Whether everything this Mac has is there too, as far as it said. */
  get level(): boolean { const { had } = this.p; return Object.entries(this.m.shared.had).every(([mac, n]) => mac === this.p.self || (had[mac] ?? 0) >= n); }
  get busy(): boolean { return this.talk ? !this.level || !this.talk.idle : this.filling; }

  /* ---- what is sent while it is there ---- */

  /** What it doesn't have yet, before any of it goes, also what others changed. Or that there is nothing, so nobody there waits. */
  private first() { const { shared, cargo, claims } = this.m, me = shared.me.id; const list = Object.keys(shared.had).filter(mac => mac !== this.p.self).flatMap(mac => cargo.list(mac, this.p.had[mac] ?? 0, mac === me ? claims.cap() : Infinity)); void this.talk!.say(this.lists(this.m.knows()), utf8(JSON.stringify(list))); }
  private lists = (of: string[], top = this.m.shared.had[this.m.shared.me.id] ?? 0): Head => ({ list: 1, top, of });

  /** Something is new here. */
  news() { if (this.talk) this.pump(); else this.fill(); }
  private pump() { if (this.pumping) { this.more = true; return; } this.pumping = true; void this.pumps().catch(e => { console.error(e); this.talk?.end(); }).finally(() => { this.pumping = false; if (this.more) { this.more = false; this.pump(); } }); }
  private async pumps() {
    const t = this.talk; if (!t) return; const { shared, cargo } = this.m, me = shared.me.id, /* Its own changes last: what it said under an older name, before it was connected again, comes before what it said since. */ macs = [...Object.keys(shared.had).filter(m => m !== me && m !== this.p.self), me], from = (mac: string) => Math.max(this.sent[mac] ?? 0, this.p.had[mac] ?? 0);
    for (const mac of macs) for (let had = from(mac), cap; had < (cap = mac === me ? Math.min(shared.had[me]!, this.m.claims.cap()) : (shared.had[mac] ?? 0)); had = from(mac)) {
      while (this.flying.length >= AHEAD && this.talk === t) await new Promise<void>(go => (this.room = go)); if (this.talk !== t) return;
      const b = shared.since(mac, had, PARTS, cap, cargo.weigh)!, more = shared.had[me]!;
      const has = (p: { mac: string; n: number }) => this.p.whole && p.n <= (this.p.had[p.mac] ?? 0), body = cargo.load(b, has); if (mac === me && this.listed < more && (b.to < more || body.length > 64 * 1024)) { this.listed = more; const list = cargo.list(me, had, cap); if (!this.sending) this.going = []; this.going = [...this.going, ...list.map(c => c.n)]; void t.say(this.lists([me], more), utf8(JSON.stringify(list))); this.m.host.changed(); } this.sent[mac] = b.to; if (mac === me) this.reach = Math.max(this.reach, b.to); this.flying.push({ mac, to: b.to, at: Date.now() }); await t.say(this.batch(b, cap), body, body.length > 64 * 1024);
    }
    if (this.level && this.p.boxed) this.empty();
  }
  /** `all`: with this it knows everything that this Mac knows of that one. */
  private batch = (b: { mac: string; to: number }, top: number): Head => ({ b: 1, ...(b.to >= top && this.m.knows().includes(b.mac) && { all: 1 }) });
  /** It has everything, so nothing has to wait for it any more. */
  private empty() { this.m.circle.set(this.id, { boxed: 0 }); this.full = null; for (const sort of [SORT.change, SORT.picture]) this.m.line?.say({ t: "clear", to: this.id, sort }); }

  /* ---- what comes in, over the line or from the relay ---- */

  /** False: it can't be taken yet, so it stays at the relay. */
  async take(h: Head, body: Bytes): Promise<boolean> {
    const { shared, cargo, circle, store } = this.m; if (!this.there) return true; this.m.spoke();
    if (h.b) {
      const { b, bodies } = cargo.open(body); let took = false; await store.tx(() => { if (!shared.on) return; cargo.bring(bodies); took = shared.take(b); if (!took) return; for (const p of b.parts) this.m.pictures.scan(p.val); this.m.early.merge(); }); 
      if (shared.wasSplit) this.m.anew(); /* It has less of a Mac than the others were told. They hear that when their lines open. */ if (!took && this.talk) return true;
      if (took && h.all) this.m.knownOf(this, [b.mac]); if (took) { if (b.parts.some(p => p.kind === "project" && p.part === "only")) this.none.clear(); /* It may give what it kept until now. */ this.m.took(this, b.parts as Part[]); this.said(); this.want(); } return took || b.to <= (shared.had[b.mac] ?? 0);
    }
    if (h.had) {
      const had = numbers(h.had); if (!Object.keys(had).every(k => (had[k] ?? 0) >= (this.p.had[k] ?? 0))) for (const [k, n] of Object.entries(this.p.had) as [string, number][]) had[k] = Math.max(had[k] ?? 0, n);
      circle.set(this.id, { had, whole: h.whole === true, seen: Date.now() }); this.flying = this.flying.filter(f => (had[f.mac] ?? 0) < f.to); this.room?.(); this.room = null; if (this.talk) this.pump(); this.m.host.changed(); return true;
    }
    if (h.list) { this.allSaid = true; this.m.listed(this, JSON.parse(words(body)) as Coming[], Number(h.top), Array.isArray(h.of) ? h.of.map(String) : []); return true; }
    if (Array.isArray(h.want)) { const { body, none } = cargo.give(h.want.filter(x => typeof x === "string")); void this.talk?.say({ gave: 1, none }, body, true); return true; }
    if (h.gave) { const bodies = cargo.opened(body); for (const x of (h.none as string[]) ?? []) this.none.add(x); await store.tx(() => { cargo.bring(bodies); if (shared.on) shared.retry(); }); if (!Object.keys(bodies).length) for (const x of this.asking ?? []) this.none.add(x); this.asking = null; this.m.took(this, []); this.said(); this.want(); return true; }
    if (typeof h.img === "string") { const name = h.img, stays = () => shared.staying && this.m.pictures.staysHere(name, n => cargo.html(n), p => shared.isCut(p)), had = stays() ? null : await this.m.pictures.give(name, Number(h.from)), x = had && stays() ? null : had; /* The person may have said so while it was read. */ let went = !!x && x.head.from + x.body.length >= x.head.size; void Promise.resolve(this.talk?.say(x ? x.head : { nopic: name }, x?.body, true, () => { if (!x || !stays()) return null; went = false; return { nopic: name }; })).then(() => { if (went) this.m.pictures.has(this.id, name); }); return true; }
    if (typeof h.pic === "string") {
      const got = await this.m.pictures.take(h as unknown as Piece, body); if (got === "done") this.m.pictures.has(this.id, h.pic); if (got === "wrong") this.none.add(h.pic); if (this.fetching === h.pic) { this.fetching = null; this.fetch(); } return true;
    }
    if (typeof h.nopic === "string") { this.none.add(h.nopic); this.m.pictures.let(this); this.fetching = null; this.fetch(); return true; }
    if (typeof h.psk === "string") { const psk = fromText(h.psk, 32); if (psk && this.m.me! < this.id) { circle.set(this.id, { old: this.p.psk, psk, lent: false }); void this.talk?.say({ keyed: 1 }); } return true; }
    if (h.keyed) { if (this.mine) circle.set(this.id, { psk: this.mine, lent: false }); this.mine = null; return true; }
    return this.m.other(this, h, body);
  }
  /** How far this Mac has everything now. While the other one is away it finds that at the relay, so it needn't send it again. */
  private said() {
    const now = JSON.stringify(this.m.shared.had) + this.m.whole; if (now === this.told) return; const head = { had: this.m.shared.had, whole: this.m.whole };
    if (this.talk) { this.told = now; void this.talk.say(head); return; } if (this.receiptLater) return;
    this.receiptLater = setTimeout(async () => { this.receiptLater = null; if (this.talk || !this.there) return; const now = JSON.stringify(this.m.shared.had) + this.m.whole, was = this.receipt; const ids = await this.box({ had: this.m.shared.had, whole: this.m.whole }, new Uint8Array(0)); if (!Array.isArray(ids)) return; this.told = now; this.receipt = ids[0]!; if (was) this.m.line?.say({ t: "clear", to: this.id, sort: SORT.change, ids: [was] }); }, WAIT.rest * 2);
  }
  whole() { this.said(); }
  /** Asks for what is on boards that it doesn't have yet. */
  want() {
    const t = this.talk; if (!t || this.asking || !this.m.shared.on) return; const lacks = this.m.cargo.lacks(40, this.none); if (!lacks.length) { this.fetch(); return this.m.full(this); } this.asking = lacks; void t.say({ want: lacks });
  }

  /** Asks for the next image, once every board is here. */
  private fetch() { const t = this.talk; if (!t || this.fetching) return; const x = this.m.pictures.next(this, this.none); if (!x) return; this.fetching = x.name; void t.say({ img: x.name, from: x.from }); }

  /* ---- what waits for it at the relay ---- */

  /** Leaves what it doesn't have yet with the relay, a moment after the last change. */
  fill(soon = true) {
    if (this.fillLater || !this.there) return; if (this.filling) { this.fillAgain = true; return; }
    this.fillLater = setTimeout(() => { this.fillLater = null; if (this.talk || (this.line && this.hailed && !this.mute && Date.now() - this.hailed < WAIT.answer)) return; this.filling = true; void this.fills().catch(e => console.error(e)).finally(() => { this.filling = false; this.m.settled(); if (this.fillAgain && !this.talk) { this.fillAgain = false; this.fill(); } }); }, soon ? WAIT.rest : 0);
  }
  private async fills() {
    const { shared, cargo, circle } = this.m, me = shared.me.id; let sent = 0;
    while (!this.talk && this.there && this.m.ready && shared.on) {
      const from = Math.max(this.p.had[me] ?? 0, this.p.boxed), top = Math.min(shared.had[me] ?? 0, this.m.claims.cap()); if (from >= top) { if (!top && !this.blank && !Object.keys(this.p.had).length) this.blank = Array.isArray(await this.box(this.lists([me]), utf8("[]"))); this.full = null; return this.fillPictures(); }
      const { staying } = shared, b = shared.since(me, from, PARTS, top, cargo.weigh)!; this.reach = Math.max(this.reach, b.to); if (b.to < top && !sent++) await this.box(this.lists([me], top), utf8(JSON.stringify(cargo.list(me, from, top))));
      const has = (p: { mac: string; n: number }) => this.p.whole && p.n <= Math.max(this.p.had[p.mac] ?? 0, p.mac === me ? this.p.boxed : 0), ok = await this.box(this.batch(b, top), cargo.load(b, has), SORT.change, staying); if (!this.there) return;
      if (Array.isArray(ok)) { circle.set(this.id, { boxed: Math.max(this.p.boxed, b.to) }); this.full = null; continue; }
      // Most of what waits there may be out of date by now. So it is taken back, and what there is now is left instead.
      if (ok === "box" && this.p.boxed > (this.p.had[me] ?? 0) && Date.now() - this.cleared > WAIT.again) { this.cleared = Date.now(); this.m.line?.say({ t: "clear", to: this.id, sort: SORT.change }); circle.set(this.id, { boxed: 0 }); continue; }
      if (ok) { this.full = ok; this.m.host.changed(); } return;
    }
  }
  /** What the boards that wait there show. They can also go when there is no room. */
  private async fillPictures(): Promise<void> {
    const { shared, cargo, pictures } = this.m, me = shared.me.id; const { staying } = shared; for (const name of pictures.toLeave(this.id, me, this.p.had[me] ?? 0, h => cargo.html(h), p => shared.isCut(p))) {
      if (this.talk || !this.there || !this.m.ready) return; let from = 0, size = 1; const all: Bytes[] = []; while (from < size) { const x = await pictures.give(name, from); if (!x || !x.body.length) return; all.push(x.body); from += x.body.length; size = x.head.size; }
      if (shared.staying !== staying) return this.fillPictures(); // The person keeps another project here since, so this image may be of that one.
      if (!Array.isArray(await this.box({ pic: name, from: 0, size }, join(...all), SORT.picture))) return; pictures.has(this.id, name);
    }
  }
  /** Leaves one parcel. Returns the numbers the relay knows it by, or why it can't be left. Null: the line broke. */
  async box(head: Head, body: Uint8Array, sort: number = SORT.change, /** The projects that stayed here when this was put together. When another one does by now, it may be about that, so it doesn't leave. */ staying = this.m.shared.staying): Promise<string[] | Why | null> {
    const same = () => this.m.shared.staying === staying, line = this.m.line; if (!line || !this.m.ready || !this.there || !this.m.circle.get(this.id) || this.m.circle.isUnsure(this.id)) return null; const k = toText(random(8)), of = Math.max(1, Math.ceil(body.length / CHUNK)), ids: string[] = [], all: Bytes[] = [];
    for (let i = 0; i < of; i++) { const id = random(ID); ids.push(toText(id)); all.push(await sealMail(this.p.key, this.ends(), this.p.psk, id, pack({ k, i, of, ...(i === 0 && { h: head }) }, body.subarray(i * CHUNK, (i + 1) * CHUNK)))); }
    const no = await this.m.may(this.id, sort, all.reduce((n, b) => n + b.length, 0), of); if (no) return no === "lost" ? null : no; if (!same()) return null;
    const kept = await Promise.all(all.map(async (b, i) => { await line.calm(); return same() ? this.m.keep(ids[i]!, frame(KIND.box, fromText(this.id)!, join(fromText(ids[i]!)!, Uint8Array.of(sort), b))) : null; })); return kept.every(x => x) ? ids : kept.some(x => x === false) ? "box" : null;
  }
  /** Something that waited here. `n` is its place at the relay, which can go once it is saved. */
  async boxed(n: number, id: Bytes, b: Bytes): Promise<void> {
    let x: { head: Head; body: Bytes } | null = null; for (const psk of this.keys()) try { x = unpack(await openMail(this.m.key!, this.ends(), psk, id, b)); break; } catch {} const { k, i, of, h } = (x?.head ?? {}) as { k?: string; i?: number; of?: number; h?: Head };
    if (!x || typeof k !== "string" || !Number.isInteger(i) || !Number.isInteger(of) || of! < 1 || of! > LIMITS.boxes || i! < 0 || i! >= of!) return this.m.had([n]); // Not from it, or locked with a key from before.
    let p = this.parcels.get(k); if (!p) this.parcels.set(k, (p = { head: {}, pieces: Array(of).fill(undefined), ns: [] })); if (h) p.head = h; p.pieces[i!] = x.body; p.ns.push(n); if (p.pieces.some(y => !y)) return; this.parcels.delete(k);
    if (await this.take(p.head, p.pieces.length === 1 ? p.pieces[0]! : join(...(p.pieces as Bytes[])))) this.m.had(p.ns);
  }
  /** Says something, now or as soon as it is back. */
  async tell(h: Head): Promise<boolean> { if (this.talk) { await this.talk.say(h); return true; } return Array.isArray(await this.box(h, new Uint8Array(0))); }
  dropped() { this.parcels.clear(); this.line = null; this.close(); }
  stop() { if (this.fillLater) clearTimeout(this.fillLater); if (this.receiptLater) clearTimeout(this.receiptLater); this.fillLater = this.receiptLater = null; const t = this.talk; this.talk = null; t?.end(); }
}
export const numbers = (x: unknown): Record<string, number> => Object.fromEntries(Object.entries((x ?? {}) as Record<string, unknown>).filter((e): e is [string, number] => Number.isInteger(e[1])).slice(0, 200));
