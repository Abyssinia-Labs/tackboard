/**
 * The other Macs of the same person: connecting one, letting one go, and the lines to them. What they share is in shared.ts, and
 * how it gets from one to the other is in link.ts.
 */
import type { Caller, Ear, State, Welcome } from "../caller";
import { UserError, VERSION } from "../config";
import type { Held } from "../deliver";
import type { Hub } from "../hub";
import { Awake } from "../phones/awake";
import type { Both } from "../phones/both";
import type { Store } from "../store";
import { type Bytes, fromText, random, toText } from "../wire/bytes";
import type { Pair } from "../wire/hpke";
import { CODE_MS, hashOf } from "../wire/keys";
import { CLOSED, SORT, type FromRelay, type Here, ID, LIMITS, MACS, type ToRelayFromMac, type Why } from "../wire/relay";
import { type Head, TALK, isHello } from "../wire/session";
import { Cargo, type Coming } from "./cargo";
import { Claims } from "./claims";
import { Circle, type Peer } from "./circle";
import { codeOf, newMacCode, placeOf, secretOf, shown } from "./code";
import { Early, type Folder } from "./early";
import { Link } from "./link";
import { type Lost, Meeting, type Side } from "./meeting";
import { Near } from "./near";
import { Pictures } from "./pictures";
import { Reach } from "./reach";
import { type Repo, repoOf } from "./repo";
import type { Part, Shared } from "./shared";

export type Host = { /** The same phones on each. */ phones?: Both; store: Store; shared: Shared; name(): string; /** Which computer this is. */ mark: string; /** Where images are kept. */ images: string; /** Images are here now that these boards were waiting for. */ came(hashes: string[]): void; /** What others lock things for this Mac with. */ key(): Promise<Pair>; changed(): void; /** Whether that agent would get something at once. */ takes(session: number): boolean; /** Why it didn't the last time. */ failed(session: number): string | null; /** How it gets things, and why it doesn't now. */ by?(session: number): { via: "t3" | null; held: Held | null }; /** What it may have, and nobody knows: a comment, or a page by its board. */ maybe?(session: number): { kind: "comment" | "page"; id: number }[]; /** Something about a comment or a page changed that isn't in the store. */ told(id: string): void; /** These agents may get what they wait for now. */ again(sessions: number[]): void; /** This Mac has left a group. */ leave(g: { group: string; me: string; token: string }): void };
type Unasked = ToRelayFromMac extends infer M ? (M extends { q: number } ? Omit<M, "q"> : never) : never;
type Answer = Extract<FromRelay, { q: number }>;
const AWAY = "The server that brings your Macs together can’t be reached. Check that this Mac is online.";
const BROKE = "The line to your other Mac broke. Try it again.";
/** How long a Mac that let another in waits to hear that it has saved it, and how long the person at that other one waits for the answer. The first decides, so it gives up first. */
export const SURE = { lets: 15_000, joins: 20_000 };
/** One that has said before what it has is waited for only so long while its line opens. */
const OPENING = 3000;
const textId = () => toText(random(16));

export class Macs implements Ear {
  readonly circle: Circle; readonly cargo: Cargo; readonly pictures: Pictures; readonly claims: Claims; readonly reach = new Reach(this); readonly early: Early; /** Those on the same network. */ readonly near: Near; readonly links = new Map<string, Link>(); line: Caller | null = null; key: Pair | null = null; readonly shared: Shared; readonly store: Store;
  private awake = new Awake("-i"); private stopped = false; private timer: Timer | null = null; private q = 0; private asked = new Map<number, (a: Answer | null) => void>(); private kept = new Map<string, (ok: boolean | null) => void>(); private boxes: Promise<unknown> = Promise.resolve(); private lines = new Map<string, string>(); private isWhole: boolean | null = null; private spread = false; private looked = 0;
  private code: { text: string; until: number; meeting: Meeting | null; used: boolean; timer: Timer } | null = null; private meeting: Meeting | null = null;
  /** Whoever waits to hear whether a connection is sure. */ private settling: ((ok: boolean) => void) | null = null; private unsure: Timer | null = null; private dropping: Promise<void> | null = null;
  /** The last Mac that was connected here, for the screen that says so. */ joined: string | null = null; /** Somebody on another Mac disconnected this one. */ private wasLeft: string | null = null;
  constructor(readonly host: Host, private hub: Hub) {
    this.shared = host.shared; this.store = host.store; this.circle = new Circle(host.store, host.shared); this.pictures = new Pictures(host.store, host.images); this.pictures.onCame = host.came; this.cargo = new Cargo(host.store, host.shared, this.pictures); hub.ears.push(this); this.claims = new Claims(this); this.early = new Early(this); this.near = new Near(this, hub.go); this.shared.others = () => this.circle.all().map(p => p.self);
    host.store.db.exec("create table if not exists coming(mac text not null, design text not null, n integer not null, val text not null, without integer not null default 0, primary key(mac, design)) without rowid"); this.shared.onUndone = () => this.circle.forget(); this.shared.onNew = () => this.news();
  }
  get name() { return this.host.name(); }
  get me(): string | null { return this.circle.group?.me ?? null; }
  get group(): string | null { return this.circle.group?.group ?? null; }
  /** Things can be left at the relay. */
  get ready() { return this.line?.state === "on" && this.line.can.includes(MACS); }
  /** Every board that this Mac knows of is here, with what is on it. */
  get whole(): boolean { return (this.isWhole ??= !this.cargo.lacks(1).length); }

  async start() {
    this.since = Date.now(); this.key = await this.host.key(); if (this.shared.on && this.shared.read("mark") !== this.host.mark) await this.copied();
    if (this.circle.any) await this.store.tx(() => { this.shared.awake(); this.shared.learn(); }); /* What an older version wrote meanwhile gets its stamps. */ if (this.circle.unsure) this.waits(); this.settle();
  }
  stop() { this.stopped = true; if (this.unsure) clearTimeout(this.unsure); this.near.stop(); this.claims.stop(); if (this.timer) clearInterval(this.timer); for (const l of this.links.values()) l.stop(); this.cancel(); this.awake.set(false); }
  /** This is another computer than the one that was connected: its data was copied here. That one goes on, and this one has to connect anew. */
  private copied() { return this.store.tx(() => { for (const p of this.circle.all()) this.circle.remove(p.id); this.circle.unsure = null; this.shared.end(); }); }

  /** Holds a line while there is another Mac, or while one is being connected. */
  private settle() {
    if (this.stopped) return; const g = this.circle.group, any = this.circle.any;
    for (const [id, l] of this.links) if (!this.circle.get(id)) { l.stop(); this.links.delete(id); } for (const p of this.circle.all()) if (!this.links.has(p.id) && !(this.dropping && this.circle.isUnsure(p.id))) { const l = new Link(this, p.id); this.links.set(p.id, l); const at = [...this.lines].find(([, d]) => d === p.id); if (at) { l.came(at[0]); const b = this.greeted.get(at[0]); this.greeted.delete(at[0]); if (b) l.live(at[0], b); } for (const again of this.strange.get(p.id) ?? []) again(); this.strange.delete(p.id); }
    if (g && (any || this.connecting)) { if (this.line?.g.group !== g.group) this.hang(); this.line = this.hub.open("macs", g, this.circle.first); this.timer ??= setInterval(() => this.beat(), 1000); } else this.hang(); this.settled(); this.host.changed();
  }
  private hang() { const l = this.line; this.line = null; if (l) this.hub.close("macs", l.g.group); if (this.timer) clearInterval(this.timer); this.timer = null; }
  private get connecting() { return !!this.meeting || !!this.code; }
  private beat() { const now = Date.now(); if (now - this.looked > 30_000) { this.looked = now; this.reach.tell(); } for (const l of this.links.values()) l.beat(now); }
  /** While something still has to go out, this Mac doesn't go to sleep by itself. */
  settled() { this.awake.set(!this.stopped && [...this.links.values()].some(l => l.busy)); }

  /* ---- connecting ---- */

  /** What each says first. Neither has shown anything else by then. */
  private about = (): Head => ({ v: TALK, app: VERSION, name: this.name, mark: this.host.mark, macs: this.circle.sure().length, designs: this.store.overview().reduce((n, p) => n + p.designs.length, 0) });
  /** Shows a code. The one before it is no good from then on. */
  async invite() {
    this.room(); this.cancel(); const text = newMacCode(), until = Date.now() + CODE_MS, place = await placeOf(secretOf(text)), code: NonNullable<Macs["code"]> = { text, until, meeting: null, used: false, timer: setTimeout(() => { if (this.code === code) this.cancel(); }, CODE_MS) }; this.code = code;
    code.meeting = this.meet(place, "host", CODE_MS, () => { if (this.code === code) this.cancel(); }, () => {}); this.host.changed();
  }
  room() { if (this.circle.sure().length >= LIMITS.leads - 1) throw new UserError(`${LIMITS.leads} Macs belong together already. Disconnect one first.`); }
  cancel() { const c = this.code, u = this.circle.unsure; this.code = null; if (c && !this.stopped && u && !u.joins) void this.drop(); if (c) { clearTimeout(c.timer); c.meeting?.end(); } this.host.changed(); if (!this.circle.any) this.settle(); }
  /** Connects to the Mac that shows this code. Returns once it is connected. */
  async type(typed: string): Promise<string> {
    const text = codeOf(typed); if (!text) throw new UserError("A code has 16 letters and digits. Look again on your other Mac."); if (text === this.code?.text) throw new UserError("That is the code on this Mac. Type it on your other Mac."); this.room(); return this.joinAt(await placeOf(secretOf(text)), "guest", () => {});
  }
  /** `ready`: the other one may come now. Returns once they are connected. */
  async joinAt(place: Awaited<ReturnType<typeof placeOf>>, side: Side, ready: () => void): Promise<string> {
    this.meeting?.end();
    try { return await new Promise<string>((ok, no) => { let late: Timer | undefined; const wait = (ms: number, why: string) => { clearTimeout(late); late = setTimeout(() => no(new UserError(why)), ms); }; wait(20_000, "Your other Mac doesn’t answer. Is Tackboard still open there?"); const m = (this.meeting = this.meet(place, side, CODE_MS, name => { clearTimeout(late); ok(name); }, why => { clearTimeout(late); no(why instanceof Error ? why : new UserError(why === "nobody" ? "No Mac shows this code. Look again, or show a new one there." : why === "offline" ? AWAY : BROKE)); }, name => wait(SURE.joins, `${name} doesn’t answer. If it’s back soon, the two connect by themselves.`))); void (async () => { while (!m.ready && !m.over) await Bun.sleep(20); if (!m.over) ready(); })(); }); }
    finally { const m = this.meeting; this.meeting = null; m?.end(); this.settle(); }
  }
  /**
   * Both are at the same place, and each has proven to the other that it knows the secret. One of them takes the other in: the one
   * that belongs to more Macs already, or the one that showed the code. The line can break at any point, and then neither knows what
   * the other one still heard. So both save it as not sure yet. The one that lets the other in is sure once it hears that the other
   * has saved it: here, or because it comes to the group with the key it was given. The one that joins is sure once it hears from the
   * first, which only speaks when it is sure. If the first hears nothing it takes it back, and the relay lets the other one in no more.
   * `half`: this one has saved it, and waits.
   */
  private meet(place: Awaited<ReturnType<typeof placeOf>>, side: Side, ms: number, done: (name: string) => void, lost: (why: Lost | "gone" | Error) => void, half: (name: string) => void = () => {}): Meeting {
    let them: Head | null = null, joining: { id: string; token: string } | null = null, given: Peer["id"] | null = null, finished: Peer["id"] | null = null;
    const fail = (e: unknown) => { const why = e instanceof UserError ? e.message : (console.error(e), "That didn’t work. Try it again."); m.say({ no: why }); setTimeout(() => lost(new UserError(why)), 100); };
    /** Waits until it is sure, however that turns out. `joins`: this one was let in. */
    const waits = (id: string, name: string, joins: boolean) => { given = id; this.settling = ok => {
      if (given !== id) return; given = null; if (!ok) return lost(new UserError(BROKE)); finished = id; m.met = true; if (this.code && this.code.meeting === m) this.code.used = true; if (joins) return done(name);
      // The other one leaves once it has heard this.
      const { with: line } = m; m.say({ done: 1 }); void (async () => { for (const end = Date.now() + 2000; line && m.with === line && Date.now() < end; ) await Bun.sleep(20); done(name); })();
    }; half(name); };
    const m: Meeting = new Meeting(this.hub.go, place, side, ms, this.about(), {
      changed: () => this.host.changed(), lost: why => { if (finished || given) return; if (side === "guest" || why !== "gone") lost(why); },
      open: h => { if (finished) return; if (given && joining) return m.say({ saved: given }); /* Back again, and it still waits for the answer. */ them = h; void (async () => {
        if (h.v !== TALK) throw new UserError(`Tackboard ${String(h.app)} is on your other Mac, and ${VERSION} is here. Update the older one first.`); if (h.mark === this.host.mark) throw new UserError("That code is from this Mac. Type it on your other Mac.");
        const theirs = Number(h.macs) || 0, mine = this.circle.sure().filter(p => p.mark !== h.mark).length; if (theirs && mine && !this.circle.sure().some(p => p.mark === h.mark)) throw new UserError("Both Macs are connected to others already. Disconnect one of them first.");
        if (side === "host" ? theirs > 0 && !mine : !mine || theirs > 0) { joining = { id: textId(), token: toText(random(32)) }; m.say({ join: { id: joining.id, hash: await hashOf(fromText(joining.token)!), self: this.self(), key: toText(this.key!.pub) } }); }
      })().catch(fail); },
      take: async h => { try {
        if (typeof h.no === "string") { if (given && joining) return void (await this.drop()); return lost(new UserError(h.no)); }
        if (h.saved) { if (h.saved === given) this.sure(); else m.say(h.saved === finished ? { done: 1 } : { no: BROKE }); return; } if (h.done) { if (given && joining) this.sure(); return; } if (finished) return;
        if (h.join && them) { const j = h.join as Record<string, string>, { with: line } = m, welcome = await this.takeIn(j, them, () => line !== null && m.with === line); waits(j.id!, String(them.name), false); m.say({ in: welcome }); }
        else if (h.in && joining && them && !given) { await this.drop(); /* One from before that it still waited for. */ waits(joining.id, String(them.name), true); try { await this.goIn(h.in as Welcomed, joining, them, () => !m.over); } catch (e) { given = null; throw e; } m.say({ saved: joining.id }); }
      } catch (e) { fail(e); } },
    });
    return m;
  }
  /** Both have saved it. From here on it counts, and is shown. */
  private sure() {
    const u = this.circle.unsure; if (!u || this.dropping) return; this.circle.unsure = null; if (this.unsure) clearTimeout(this.unsure); this.unsure = null; this.joined = u.name; this.wasLeft = null; const f = this.settling; this.settling = null; f?.(true);
    for (const x of u.tell) void this.links.get(x.to)?.tell({ met: x.met }); for (const l of this.links.values()) l.news(); this.near.connected(); this.settle();
  }
  /** Only a Mac that is sure itself says anything, so whoever hears it is, too. */
  spoke() { if (this.circle.unsure?.joins) this.sure(); }
  /** The one that lets the other in doesn't wait for long. */
  private waits() { if (this.unsure) clearTimeout(this.unsure); this.unsure = null; if (!this.circle.unsure?.joins) this.unsure = setTimeout(() => void this.drop(), SURE.lets); }
  /** It came to nothing. Nobody was told that they are connected, so nobody hears that they aren't any more. */
  private drop(): Promise<void> {
    const u = this.circle.unsure; if (this.dropping || !u) return this.dropping ?? Promise.resolve(); if (this.unsure) clearTimeout(this.unsure); this.unsure = null;
    return (this.dropping = (async () => {
      const all = this.circle.all().filter(p => this.circle.isUnsure(p.id)); for (const p of all) { this.links.get(p.id)?.stop(); this.links.delete(p.id); this.host.phones?.left(p.id); }
      await this.store.tx(() => { for (const p of all) { this.forgetComing(p.id); this.pictures.forget(p.id); this.circle.remove(p.id); } this.circle.unsure = null; if (!this.circle.any) this.alone(); }); if (!u.joins) this.line?.say({ t: "remove", q: ++this.q, id: u.id });
    })().finally(async () => { this.dropping = null; const f = this.settling; this.settling = null; f?.(false); if (!this.circle.any) await Bun.sleep(20); this.settle(); }));
  }
  /** What this Mac's changes will be stamped with. */
  private self(): string { return this.shared.on ? this.shared.me.id : (this.shared.read("next") ?? (() => { const id = textId(); this.shared.write("next", id); return id; })()); }
  private begin(repos: Map<number, Repo>) { if (this.shared.on) return; for (const [id, r] of repos) this.setRepo(id, r); const self = this.self(); this.shared.write("next", null); this.shared.begin(self, `-${new Bun.CryptoHasher("sha256").update(self).digest("hex").slice(0, 3)}`); this.shared.write("mark", this.host.mark); }
  private setRepo(id: number, r: Repo) { const had = this.store.get<Repo>("select origin, first from repo where project_id=?", id); if (!had || had.origin !== r.origin || (r.first && had.first !== r.first)) this.store.run("insert into repo values(?1,?2,?3) on conflict do update set origin=?2, first=coalesce(?3,first)", id, r.origin, r.first); }
  /** What the projects here are known by, so the same ones find each other. */
  private async repos(): Promise<Map<number, Repo>> { const out = new Map<number, Repo>(); if (this.shared.on) return out; const all = this.store.all<{ id: number; key: string }>("select id, key from project"); for (let i = 0; i < all.length; i += 8) await Promise.all(all.slice(i, i + 8).map(async p => { const r = await repoOf(p.key); if (r) out.set(p.id, r); })); return out; }
  private async takeIn(j: Record<string, string>, them: Head, there: () => boolean): Promise<Welcomed> {
    const { id, hash, self, key } = j; if (fromText(id, ID) === null || fromText(hash, 32) === null || fromText(self, 16) === null || fromText(key, 65) === null) throw new Error("Not understood");
    await this.drop(); for (const p of this.circle.all()) if (p.mark === them.mark) await this.out(p.id); this.room(); // The same computer again, so it isn't there twice.
    if (!this.circle.group) this.circle.group = this.common() ?? { group: textId(), me: textId(), token: toText(random(32)) }; const g = this.circle.group!; this.line = this.hub.open("macs", g, true);
    for (let i = 0; i < 100 && this.line.state !== "on"; i++) await Bun.sleep(100); if (this.line.state !== "on") throw new UserError(AWAY); if (!this.line.can.includes(MACS)) throw new UserError("Our server isn’t ready for this yet. Try it again later.");
    if (!(await this.ask({ t: "add", id: id!, hash: hash!, lead: true }) as { ok?: boolean } | null)?.ok) throw new UserError("Your other Mac couldn’t be added. Try it again.");
    const psk = random(32), name = String(them.name).slice(0, 60), mark = String(them.mark), app = String(them.app).slice(0, 20), others = this.circle.all().map(p => ({ id: p.id, self: p.self, name: p.name, key: toText(p.key), hash: p.hash, mark: p.mark, app: p.app, psk: toText(random(32)) }));
    const repos = await this.repos(); const still = await this.store.tx(() => { if (!there()) { if (!this.circle.any) this.alone(); return false; } this.begin(repos); this.circle.add({ id: id!, self: self!, name, psk, key: fromText(key)!, hash: hash!, mark, app, lent: false }, them.designs === 0); this.circle.unsure = { joins: false, id: id!, name, tell: others.map(o => ({ to: o.id, met: { id, self, name, key, hash, mark, app, psk: o.psk, empty: them.designs === 0 } })) }; return true; });
    if (!still) { this.line?.say({ t: "remove", q: ++this.q, id: id! }); throw new UserError(BROKE); } this.waits(); this.settle(); // It has left already, so it can't hear that it was let in.
    return { group: g.group, macs: [{ id: g.me, self: this.shared.me.id, name: this.name, key: toText(this.key!.pub), hash: await hashOf(fromText(g.token)!), mark: this.host.mark, app: VERSION, psk: toText(psk) }, ...others.map(o => ({ ...o, lent: true }))] };
  }
  private async goIn(w: Welcomed, me: { id: string; token: string }, them: Head, there: () => boolean) {
    const macs = w.macs.map(peerOf); if (fromText(w.group, ID) === null || !macs.length || macs.some(m => !m)) throw new Error("Not understood"); for (const p of this.circle.all()) await this.out(p.id);
    const repos = await this.repos(); await this.store.tx(() => { if (!there()) throw new UserError(BROKE); this.begin(repos); this.circle.group = { group: w.group, me: me.id, token: me.token }; for (const p of macs) this.circle.add(p!, p === macs[0] && them.designs === 0); this.circle.unsure = { joins: true, id: macs[0]!.id, name: String(them.name), tell: [] }; }); this.waits(); this.settle();
  }
  /** The project here that is another copy of this repository. */
  twin(r: Repo | null): { id: number } | null { return r?.origin && this.shared.on ? this.store.get<{ id: number }>("select p.id from project p join repo r on r.project_id=p.id where p.key not like 'mac:%' and r.origin=? order by p.at, p.id limit 1", r.origin) : null; }
  /** A folder is opened here. If a Mac had the same repository when they were connected, it is the same project, also once they aren't any more. */
  async opens(p: Folder) {
    const { store } = this; if (!store.get("select 1 from project where key like 'mac:%'") && !this.shared.on) return; const r = await repoOf(p.key); if (!r) return;
    const far = r.origin ? store.get<{ id: number }>("select p.id from project p join repo r on r.project_id=p.id where p.key like 'mac:%' and r.origin=? order by p.id limit 1", r.origin) : null, own = store.get<{ id: number }>("select id from project where key=?", p.key);
    if (!own && store.projectIn(p.key)) return; const twin = own || far || (p.was && store.projectIn(p.was)) ? null : this.twin(r); if (twin) return void (await store.tx(() => store.alsoIn(twin.id, p.key)));
    if (own ? this.shared.on : far) await store.tx(() => { if (!own && far) store.run("update project set key=? where id=? and key like 'mac:%'", p.key, far.id); this.setRepo((own ?? far)!.id, r); });
  }
  /** This folder is that project of another Mac. */
  async adopt(p: Folder, gid: string) {
    const { store, shared } = this; await store.tx(() => { let id: number; try { id = shared.l("project", gid); } catch { return; } const key = store.get<{ key: string }>("select key from project where id=?", id)?.key; if (!key?.startsWith("mac:") || store.projectIn(p.key) || (p.was && store.projectIn(p.was))) return; store.run("update project set key=? where id=?", p.key, id); });
    await this.opens(p);
  }
  /** The person doesn't want to wait for the rest of these. It is still taken in when it comes. */
  async without(designs: string[]) { if (designs.length) { await this.store.tx(() => { for (const d of designs) this.store.run("update coming set without=1 where design=?", d); }); this.host.changed(); } }
  /** Whether what waited at the relay is here, since this Mac last came on. */
  get caughtUp(): boolean { const s = this.line?.state; return this.drained || s === "lost" && Date.now() - this.since > 1500 || s === "out" || s === "old"; }
  private drained = false; private since = 0;
  /** Those of which this Mac doesn't know what they have: since they were connected, or for a moment while the line opens. `here`: it will say so soon. */
  silent(asleep: number): { name: string; /** It never said it. */ never: boolean; here: boolean }[] {
    const now = Date.now(), { silent, unsure } = this.circle; return this.circle.all().flatMap(p => { const l = this.links.get(p.id), never = silent.includes(p.id); if (!never && !(l?.line && !l.allSaid)) return []; return [{ name: p.name, never, here: never ? !!l?.talk || now - (l?.quiet ?? 0) < asleep || (!!unsure && this.circle.isUnsure(p.id) && (!unsure.joins || !!this.meeting)) : now - l!.quiet < OPENING }]; });
  }
  /** Those whose changes this Mac knows, as far as it can. */
  knows(): string[] { const { silent } = this.circle; return [...new Set([...Object.keys(this.shared.had), ...this.circle.all().map(p => p.self)])].filter(self => !this.circle.all().some(p => p.self === self && silent.includes(p.id))); }
  /** It said all it knows of these. For one that is here itself, that one's own word counts. */
  knownOf(l: Link, macs: string[]) { this.circle.heard(this.circle.all().filter(p => p.id === l.id ? macs.includes(p.self) : macs.includes(p.self) && !this.links.get(p.id)?.line).map(p => p.id)); }
  /** The group that phones of this Mac are in already. */ common: () => { group: string; me: string; token: string } | null = () => null;

  /* ---- letting go ---- */

  /** This Mac and that one go on by themselves. Both keep what they have. */
  async disconnect(id: string) { const l = this.links.get(id); if (!this.circle.get(id)) return; if (l?.talk) { void l.talk.say({ bye: this.name }); await Bun.sleep(150); } for (const o of this.links.values()) if (o.id !== id) void o.tell({ gone: id }); await this.out(id); }
  /** Its key is gone here first, so it doesn't matter whether the relay hears of it. */
  private async out(id: string) {
    if (this.circle.unsure?.id === id) return this.drop();
    this.host.phones?.left(id);
    await this.store.tx(() => { this.forgetComing(id); this.pictures.forget(id); this.circle.remove(id); if (!this.circle.any) this.alone(); }); this.line?.say({ t: "remove", q: ++this.q, id }); if (!this.circle.any) await Bun.sleep(20); this.settle();
  }
  /** The last one is gone. Runs inside a change. */
  private alone() { const g = this.circle.group; this.shared.end(); this.isWhole = null; if (g) queueMicrotask(() => setTimeout(() => this.host.leave(g), 50)); }
  /** Another Mac put this one out. */
  private async thrownOut(by: string | null) {
    if (!this.circle.any) return; const was = this.circle.sure()[0]; if (was) this.wasLeft = by ?? was.name; const unsure = !!this.circle.unsure; await this.store.tx(() => { this.circle.unsure = null; for (const p of this.circle.all()) { this.forgetComing(p.id); this.pictures.forget(p.id); this.circle.remove(p.id); } this.shared.end(); }); this.isWhole = null; if (unsure) { const f = this.settling; this.settling = null; f?.(false); } this.host.phones?.alone(); this.settle();
  }

  /* ---- the line to the relay ---- */

  welcome(c: Caller, m: Welcome) {
    if (c !== this.line) return; this.drained = false; this.since = Date.now(); this.lines.clear(); this.shared.off = Math.abs(c.off) > 5000 ? c.off : 0; this.kept.clear(); this.greeted.clear(); if (!c.can.includes(MACS)) return;
    c.say({ t: "more" }); for (const p of this.circle.all()) if (Array.isArray(m.leads) && !m.leads.includes(p.id)) void this.ask({ t: "add", id: p.id, hash: p.hash, lead: true }).then(a => { if (a && "ok" in a && !a.ok && this.circle.get(p.id)) { if (!this.circle.isUnsure(p.id)) this.wasLeft = p.name; void this.out(p.id); } }); // Lost by the relay, or it has left meanwhile.
    for (const l of this.links.values()) l.fill(); this.host.again([...new Set(this.claims.unsure.values())]);
  }
  came(c: Caller, l: Here) { if (c !== this.line) return; this.lines.set(l.line, l.device); this.links.get(l.device)?.came(l.line); }
  went(c: Caller, l: Here) { if (c !== this.line) return; this.lines.delete(l.line); this.greeted.delete(l.line); this.links.get(l.device)?.went(l.line); }
  live(c: Caller, line: string, body: Bytes) { if (c !== this.line) return; const l = this.links.get(this.lines.get(line) ?? ""); if (l) l.live(line, body); else if (isHello(body) && this.lines.has(line)) this.greeted.set(line, body); }
  /** A Mac that was just let in can greet, or leave something, a moment before this one knows it. */
  private greeted = new Map<string, Bytes>(); private strange = new Map<string, (() => void)[]>();
  text(c: Caller, m: FromRelay) {
    if (c !== this.line) return; if (m.t === "kept" || m.t === "full") { this.kept.get(m.id)?.(m.t === "kept"); this.kept.delete(m.id); } else if ("q" in m) { this.asked.get(m.q)?.(m); this.asked.delete(m.q); }
    else if (m.t === "page") this.boxes = this.boxes.then(() => { if (m.more) this.line?.say({ t: "more" }); else this.drained = true; });
  }
  /** What waited here is taken one after the other, in the order it was left. */
  box(c: Caller, from: string, b: Bytes) { if (c !== this.line || b.length <= 8 + ID + 1) return; const n = new DataView(b.buffer, b.byteOffset).getFloat64(0), id = b.slice(8, 8 + ID), body = b.slice(8 + ID + 1); this.boxes = this.boxes.then(async () => { const l = this.links.get(from); if (l) return l.boxed(n, id, body); const late = setTimeout(() => this.had([n]), 60_000); this.strange.set(from, [...(this.strange.get(from) ?? []), () => { clearTimeout(late); this.box(c, from, b); }]); }).catch(e => console.error(e)); }
  dropped(c: Caller) { if (c !== this.line) return; for (const f of this.asked.values()) f(null); this.asked.clear(); for (const f of this.kept.values()) f(null); this.kept.clear(); this.lines.clear(); for (const l of this.links.values()) l.dropped(); }
  /** Put out of an open line, or refused several times. Once is no proof: a relay that forgot everything has to be told by the first Mac who the others are. */
  changed() {
    // Whoever let this one in was asked before it was, so here once is enough: it has been taken back.
    if (this.circle.unsure?.joins && this.line && this.line.state !== "on" && (this.line.why === CLOSED.ended || this.line.why === CLOSED.out)) void this.drop();
    if (this.line?.state === "out" && this.line.refused > 4 && this.circle.any) void this.thrownOut(null); this.host.changed();
  }
  send(line: string, b: Bytes) { this.line?.send(line, b); }
  calm = (): Promise<void> => this.line?.calm() ?? Promise.resolve();
  /** Asks the relay for something. Null: it can't be reached. */
  ask(m: Unasked): Promise<Answer | null> { const c = this.line; if (!c || c.state !== "on") return Promise.resolve(null); const q = ++this.q; return new Promise(ok => { const late = setTimeout(() => { this.asked.delete(q); ok(null); }, 10_000); this.asked.set(q, a => { clearTimeout(late); ok(a); }); c.say({ ...m, q } as ToRelayFromMac); }); }
  async may(to: string, sort: number, bytes: number, n: number): Promise<Why | "lost" | null> { const a = await this.ask({ t: "room", to, sort, bytes, n }); return a?.t === "room" ? a.why : "lost"; }
  /** True once the relay has it, false when it doesn't take it, null when the line broke. */
  keep(id: string, b: Bytes): Promise<boolean | null> { return new Promise(ok => { const late = setTimeout(() => { this.kept.delete(id); ok(null); }, 20_000); this.kept.set(id, x => { clearTimeout(late); ok(x); }); this.line?.put(b); if (!this.line) ok(null); }); }
  had(ns: number[]) { this.line?.say({ t: "had", ns }); }

  /* ---- what the links tell ---- */

  told(id: string) { this.host.told(id); }
  /** Which other Mac an agent works on. */
  farFrom(session: number): { name: string; on: boolean; /** Still connected to this one. */ ours: boolean } | null { const mac = this.store.get<{ mac: string }>("select mac from afar where session_id=?", session)?.mac; if (!mac) return null; const p = this.circle.all().find(p => p.self === mac); return { name: p?.name ?? this.circle.nameOf(mac), on: !!p && !!this.links.get(p.id)?.talk, ours: !!p }; }
  /** An agent that works on another Mac. */
  afar(session: number | null): boolean { return session !== null && !!this.store.get("select 1 from afar where session_id=?", session); }
  news() { for (const l of this.links.values()) l.news(); this.settled(); }
  opened(l: Link) { const u = this.circle.unsure; if (u && !u.joins && u.id === l.id) this.sure(); void l.talk?.say({ sure: 1 }); this.reach.tell(l.id); this.near.tell(l.id); this.host.phones?.opened(l.id); }
  /** Something came in. The other Macs may not have it yet. */
  took(from: Link, _: Part[]) { this.isWhole = null; this.claims.came(); this.host.phones?.arrived(); if (this.links.size > 1 && !this.spread) { this.spread = true; setTimeout(() => { this.spread = false; for (const l of this.links.values()) if (l !== from) l.news(); }, 50); } this.host.changed(); }
  /** Nothing more to ask it for. */
  full(l: Link) { if (this.whole) for (const x of this.links.values()) x.whole(); void l; }
  /** The designs that are on their way from it. */
  listed(l: Link, list: Coming[], top: number, of: string[]) {
    if (!Array.isArray(list) || !Number.isInteger(top)) return; const { self } = l.p, mac = (c: Coming) => (typeof c.mac === "string" ? c.mac : self); this.circle.set(l.id, { top: Math.max(l.p.top, top) });
    for (const c of list.slice(0, 5000)) if (typeof c?.design === "string" && mac(c) !== this.shared.me.id && Number.isInteger(c.n) && typeof c.name === "string" && typeof c.project?.gid === "string") this.store.run("insert into coming(mac,design,n,val) values(?1,?2,?3,?4) on conflict do update set n=max(n,?3), val=?4", mac(c), c.design, c.n, JSON.stringify({ ...c, via: l.id, name: c.name.slice(0, 200) })); this.knownOf(l, of); this.host.changed();
  }
  /** What another Mac said is coming and isn't here yet, and from whom. */
  coming(): (Coming & { from: string; here: boolean; without: boolean })[] {
    return this.store.all<{ mac: string; design: string; n: number; val: string; without: number }>("select * from coming").flatMap(c => { const x = JSON.parse(c.val) as Coming & { via?: string }, at = this.circle.all().filter(p => p.id === x.via || p.self === c.mac), p = at.find(p => this.links.get(p.id)?.talk) ?? at[0]; /* From the one that said it, or from the one whose it is. */ if (!p || (this.shared.had[c.mac] ?? 0) >= c.n) { this.store.run("delete from coming where mac=? and design=?", c.mac, c.design); return []; } return [{ ...x, project: { ...x.project, gid: this.shared.is(x.project.gid) }, from: p.id, here: !!this.links.get(p.id)?.talk, without: !!c.without }]; });
  }
  /** How much of what comes from a Mac is here. It is counted from when it said what comes until all of it is here. */
  private getting(self: string): { done: number; of: number } | null { const left = this.store.get<{ n: number }>("select count(*) n from coming where mac=? and n>?", self, this.shared.had[self] ?? 0)!.n; if (!left) { this.of.delete(self); return null; } const of = Math.max(left, this.of.get(self) ?? 0); this.of.set(self, of); return { done: of - left, of }; }
  private of = new Map<string, number>();
  private forgetComing(id: string) { const self = this.circle.get(id)?.self; if (self) this.store.run("delete from coming where mac=?", self); }
  /** Others know more of this Mac than it does itself: it was set back to a copy. */
  async again(had: number) {
    // What waits for the others at the relay goes by the old numbers.
    await this.store.tx(() => { this.shared.renew(textId(), had); for (const p of this.circle.all()) this.circle.set(p.id, { boxed: 0 }); }); for (const p of this.circle.all()) this.line?.say({ t: "clear", to: p.id, sort: SORT.change }); for (const l of this.links.values()) l.talk?.end(); }
  /** Opens every line again, so each hears what this Mac really has. */
  anew() { this.shared.wasSplit = false; for (const l of this.links.values()) l.talk?.end(); }
  async other(l: Link, h: Head, _: Bytes): Promise<boolean> {
    if (h.reach) { this.reach.heard(l.id, h.reach); return true; }
    if (h.phones) { await this.host.phones?.heard(l.id, h.phones); return true; }
    if (typeof h.bye === "string") { await this.thrownOut(h.bye.slice(0, 60)); return true; }
    if (typeof h.gone === "string") { if (this.circle.get(h.gone)) await this.out(h.gone); return true; }
    if (h.near) { this.near.is(l.id, h.near); return true; }
    if (h.met) { const p = peerOf({ ...(h.met as Card), lent: true }); if (p && p.id !== this.me && !this.circle.get(p.id)) { for (const o of this.circle.all()) if (o.mark === p.mark) this.circle.remove(o.id); this.circle.add(p, (h.met as Card).empty === true); this.settle(); } return true; }
    return true; // A newer one says something this one doesn't know.
  }

  /** For the screens. */
  view() {
    const c = this.code; return { state: (this.line?.state ?? "off") as State, name: this.name, joined: this.joined, left: this.wasLeft, macs: this.circle.sure().map(p => { const l = this.links.get(p.id); return { id: p.id, name: p.name, here: !!l?.talk, added: p.added, seen: p.seen, behind: (this.shared.had[p.self] ?? 0) < p.top, full: l?.full ?? null, level: l?.level ?? false, sending: l?.sending ?? null, getting: this.getting(p.self) }; }), /** It has something that only a newer version shows. */ old: this.circle.any && (this.shared.newer || [...this.links.values()].some(l => l.newer)), most: LIMITS.leads - 1,
      near: this.near.view(), asks: this.early.asks(), coming: this.coming().map(c => ({ design: c.design, /** Its number here. Null: nothing of it is here yet. */ id: this.shared.numberOf("design", c.design), ref: `${c.project.slug}/${c.slug}`, name: c.name, project: c.project.name, boards: c.boards, from: this.circle.get(c.from)?.name ?? "", here: c.here, without: c.without })), /** Only once the relay knows the place, or whoever is quick finds nobody. */ code: c && !c.used ? { text: c.meeting?.ready ? shown(c.text) : null, until: c.until } : null };
  }
  seenJoined() { this.joined = null; this.wasLeft = null; this.host.changed(); }
}
type Card = { id: string; self: string; name: string; key: string; hash: string; mark: string; app: string; psk: string; lent?: boolean; /** It has no designs. */ empty?: boolean };
type Welcomed = { group: string; macs: Card[] };
function peerOf(c: Card) { const psk = fromText(c?.psk, 32), key = fromText(c?.key, 65); if (!psk || !key || fromText(c.id, ID) === null || fromText(c.self, 16) === null || fromText(c.hash, 32) === null) return null; return { id: c.id, self: c.self, name: String(c.name).slice(0, 60), key, hash: c.hash, mark: String(c.mark).slice(0, 80), app: String(c.app).slice(0, 20), psk, lent: !!c.lent }; }
