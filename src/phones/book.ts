/** What this Mac remembers about phones: which ones are connected, the group they share with it, and its own keys there. */
import { type Bytes, fromText, random, toText } from "../wire/bytes";
import { type Pair, pair } from "../wire/hpke";
import { MAIL_AGE } from "../wire/session";
import type { Group } from "../caller";
import type { Store } from "../store";
import type { Unplaced } from "./allowed";
import type { Kept, Later } from "./mail";

/**
 * `psk` is what only it and your Macs know. `hash` is for the relay, and of a token that no Mac ever sees. `group`: where it is at the
 * relay. `own`: it was connected with this Mac's code. `gen`: how many keys it had before. `stale`: a Mac that isn't connected any more
 * knows its key, so it is asked for the next one. `old` is the one before, for what it had left at the relay by then.
 */
export type Phone = { id: string; name: string; psk: Bytes; hash: string; added: number; seen: number; group: string; own: boolean; gen: number; stale: boolean; old: Bytes | null };
/** What one Mac tells another about a phone. */
export type Told = { id: string; group: string; name: string; psk: string; hash: string; added: number; seen: number; gen: number };
/** A place in a group of phones that this Mac gave to another one: `peer`, as the Macs know it, and `id` in there. */
export type Given = { peer: string; group: string; id: string; token: string };

export class Book {
  private mine: Pair | null = null;
  /** The group that this Mac shares with others, if there is one. New phones go there too. */ common: () => Group | null = () => null;
  constructor(private store: Store) {}
  private run(q: string, ...a: any[]) { this.store.db.query(q).run(...a); }
  private read<T>(key: string): T | null { const r = this.store.get<{ value: string }>("select value from phones where key=?", key); return r && JSON.parse(r.value) as T; }
  private write(key: string, value: unknown) { if (value === null) this.run("delete from phones where key=?", key); else this.run("insert into phones values(?,?) on conflict do update set value=excluded.value", key, JSON.stringify(value)); }

  all(): Phone[] {
    const bytes = (b: Uint8Array | null) => b && (new Uint8Array(b) as Bytes), mine = this.group?.group ?? "";
    return this.store.all<Omit<Phone, "own" | "stale"> & { own: number; stale: number }>("select p.*, coalesce(k.gen, 0) gen, coalesce(k.stale, 0) stale, k.old from (select id, name, psk, hash, added, seen, ?1 as 'group', 1 own from phone union all select id, name, psk, hash, added, seen, grp, 0 from phone_far where id not in (select id from phone)) p left join phone_key k on k.id=p.id order by p.added, p.id", mine).map(p => ({ ...p, psk: bytes(p.psk)!, old: bytes(p.old), own: !!p.own, stale: !!p.stale }));
  }
  get(id: string): Phone | null { return this.all().find(p => p.id === id) ?? null; }
  get any(): boolean { return this.store.get("select 1 from phone union all select 1 from phone_far limit 1") !== null; }
  /** Whether a phone is in there. */
  holds(group: string): boolean { return this.all().some(p => p.group === group); }
  add(p: Pick<Phone, "id" | "name" | "psk" | "hash">) { const now = Date.now(); this.run("insert into phone(id,name,psk,hash,added,seen) values(?,?,?,?,?,?)", p.id, p.name, p.psk, p.hash, now, now); }
  /** For good, so another Mac that still has it doesn't bring it back. */
  remove(id: string) { this.drop(id); this.run("insert or ignore into phone_gone values(?,?)", id, Date.now()); }
  private drop(id: string) { for (const t of ["phone", "phone_far", "phone_key"]) this.run(`delete from ${t} where id=?`, id); }
  saw(id: string) { for (const t of ["phone", "phone_far"]) this.run(`update ${t} set seen=? where id=?`, Date.now(), id); }

  /* ---- the same phones on every Mac ---- */

  get gone(): string[] { return this.store.all<{ id: string }>("select id from phone_gone").map(g => g.id); }
  /** What another Mac says about a phone. True if that was new. */
  hear(t: Told): boolean {
    if (this.store.get("select 1 from phone_gone where id=?", t.id)) return false; const had = this.get(t.id), psk = fromText(t.psk, 32); if (!psk) return false;
    if (!had) { this.run("insert into phone_far(id,grp,name,psk,hash,added,seen) values(?,?,?,?,?,?,?)", t.id, t.group, t.name, psk, t.hash, t.added, t.seen); if (t.gen) this.run("insert or replace into phone_key values(?,?,0,null)", t.id, t.gen); return true; }
    if (t.seen > had.seen) for (const x of ["phone", "phone_far"]) this.run(`update ${x} set seen=? where id=?`, t.seen, t.id); if (t.gen <= had.gen) return false; this.next(t.id, psk, t.gen); return true;
  }
  /** Its next key. */
  next(id: string, psk: Bytes, gen: number) { const p = this.get(id); if (!p || gen <= p.gen) return; for (const t of ["phone", "phone_far"]) this.run(`update ${t} set psk=? where id=?`, psk, id); this.run("insert or replace into phone_key values(?,?,0,?)", id, gen, p.psk); }
  /** A Mac that knew every phone's key isn't one of yours any more. */
  spoil() { for (const p of this.all()) this.run("insert into phone_key values(?1,?2,1,null) on conflict do update set stale=1", p.id, p.gen); }
  /** This Mac isn't one of them any more, so the phones aren't its own. */
  forgetAll(): Group[] { const left = [...this.doors, ...(this.group ? [this.group] : [])]; for (const p of this.all()) this.drop(p.id); this.write("doors", null); this.write("given", null); this.write("outs", null); this.write("in", null); this.write("group", null); return left; }

  /** Groups of phones where another Mac gave this one a place. */
  get doors(): Group[] { return this.read("doors") ?? []; } set doors(all: Group[]) { this.write("doors", all.length ? all : null); }
  get given(): Given[] { return this.read("given") ?? []; } set given(all: Given[]) { this.write("given", all.length ? all : null); }
  /** Who still has to be put out of a group, once the relay can be told. */
  get outs(): { group: string; id: string }[] { return this.read("outs") ?? []; } set outs(all: { group: string; id: string }[]) { this.write("outs", all.length ? all : null); }
  /** What each other Mac is called in the groups it is in. */
  get within(): Record<string, Record<string, string>> { return this.read("in") ?? {}; } set within(x: Record<string, Record<string, string>>) { this.write("in", x); }
  /** How this Mac gets into a group of phones. */
  into(group: string): Group | null { return [this.group, this.common(), ...this.doors].find(g => g?.group === group) ?? null; }

  get group(): Group | null { return this.read("group"); }
  /** Every time the last phone is gone, the group goes too, so the next one can't be told to belong to it. */
  begin(): Group { const g = this.group; if (g) return g; const made = this.common() ?? { group: toText(random(16)), me: toText(random(16)), token: toText(random(32)) }; this.write("group", made); return made; }
  /** Groups that are over, which the relay wasn't told yet. */
  get ending(): Group[] { return this.read("ending") ?? []; }
  finish() { const g = this.group; if (g) { this.write("group", null); this.over(g); } }
  /** Nothing of this Mac is left in there, unless its other Macs meet there or a phone still is. */
  over(g: Group) { if (g.group === this.common()?.group) return; if (this.holds(g.group)) { if (!this.into(g.group)) this.doors = [...this.doors, g]; } else this.leave(g); }
  /** The relay is to be told that this Mac isn't in it any more. */
  leave(g: Group) { this.write("ending", [...this.ending, g].slice(-20)); }
  ended(group: string) { const left = this.ending.filter(g => g.group !== group); this.write("ending", left.length ? left : null); }

  /** For what is left here while this Mac is away. */
  async key(): Promise<Pair> {
    if (this.mine) return this.mine; const curve = { name: "ECDH", namedCurve: "P-256" }, had = this.read<{ pub: string; key: JsonWebKey }>("key");
    if (had) return (this.mine = { pub: new Uint8Array(Buffer.from(had.pub, "base64url")), key: await crypto.subtle.importKey("jwk", had.key, curve, false, ["deriveBits"]) });
    const made = await pair(true); if (this.read("key")) return this.key(); this.write("key", { pub: toText(made.pub), key: await crypto.subtle.exportKey("jwk", made.key) }); return (this.mine = made);
  }
  had(mail: string): boolean { return this.store.get("select 1 from had_mail where id=?1 union select 1 from had_comment where once=?1", mail) !== null; }
  /** Runs inside the change that it is part of. False: it was here before. */
  firstTime(mail: string): boolean { this.run("delete from had_mail where at<?", Date.now() - 2 * MAIL_AGE); if (this.had(mail)) return false; this.run("insert into had_mail values(?,?)", mail, Date.now()); return true; }

  /** Which comment something with this number became, and with which words, for when more is said about it by that number. */
  became(once: string, comment: number, words: string) { this.run("delete from had_comment where at<?", Date.now() - 2 * MAIL_AGE); this.run("insert into had_comment(once, comment_id, words, at) values(?1,?2,?3,?4) on conflict do update set comment_id=?2, words=?3, at=?4", once, comment, words, Date.now()); this.found((o, text) => o === once && text === words); }
  is(once: string): { id: number; words: string } | null { return this.store.get<{ id: number; words: string }>("select comment_id id, words from had_comment where once=?", once); }

  /** What was said on a phone and found no place here. It is kept until the person has seen it. */
  get unplaced(): (Unplaced & { id: string; from: string; /** It waits for something from another Mac. */ keep?: Kept })[] { return this.read("unplaced") ?? []; }
  lose(u: Unplaced, from: string, keep?: Kept) { this.write("unplaced", [...this.unplaced, { ...u, id: toText(random(8)), from, ...(keep && { keep }) }]); }
  /** Comments that a phone sent and that aren't here yet. */
  get later(): Later[] { return this.read("later") ?? []; } set later(all: Later[]) { this.write("later", all.length ? all : null); }
  /** What found a place after all, here or on another Mac, isn't shown as lost any more. True if there was any. */
  found(is: (once: string, words: string) => boolean): boolean { const all = this.unplaced, left = all.filter(u => !u.once || !is(u.once, u.text)); if (left.length === all.length) return false; this.write("unplaced", left.length ? left : null); return true; }
  seenUnplaced(id: string) { const left = this.unplaced.filter(u => u.id !== id); this.write("unplaced", left.length ? left : null); }

  get awake(): boolean { return this.read("awake") === true; } set awake(on: boolean) { this.write("awake", on || null); }
  /** Agents say once where a phone can be connected. True the first time this is asked. */
  tellOnce(): boolean { if (this.read("told")) return false; this.write("told", true); return true; }
}
