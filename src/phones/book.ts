/** What this Mac remembers about phones: which ones are connected, the group they share with it, and its own keys there. */
import { type Bytes, random, toText } from "../wire/bytes";
import { type Pair, pair } from "../wire/hpke";
import { MAIL_AGE } from "../wire/session";
import type { Group } from "../caller";
import type { Store } from "../store";
import type { Unplaced } from "./allowed";

/** `psk` is what only it and this Mac know. `hash` is for the relay, and of a token that this Mac never sees. */
export type Phone = { id: string; name: string; psk: Bytes; hash: string; added: number; seen: number };

export class Book {
  private mine: Pair | null = null;
  /** The group that this Mac shares with others, if there is one. New phones go there too. */ common: () => Group | null = () => null;
  constructor(private store: Store) {}
  private run(q: string, ...a: any[]) { this.store.db.query(q).run(...a); }
  private read<T>(key: string): T | null { const r = this.store.get<{ value: string }>("select value from phones where key=?", key); return r && JSON.parse(r.value) as T; }
  private write(key: string, value: unknown) { if (value === null) this.run("delete from phones where key=?", key); else this.run("insert into phones values(?,?) on conflict do update set value=excluded.value", key, JSON.stringify(value)); }

  all(): Phone[] { return this.store.all<Phone>("select * from phone order by added").map(p => ({ ...p, psk: new Uint8Array(p.psk) })); }
  get(id: string): Phone | null { return this.all().find(p => p.id === id) ?? null; }
  get any(): boolean { return this.store.get("select 1 from phone limit 1") !== null; }
  add(p: Omit<Phone, "added" | "seen">) { const now = Date.now(); this.run("insert into phone(id,name,psk,hash,added,seen) values(?,?,?,?,?,?)", p.id, p.name, p.psk, p.hash, now, now); }
  remove(id: string) { this.run("delete from phone where id=?", id); }
  saw(id: string) { this.run("update phone set seen=? where id=?", Date.now(), id); }

  get group(): Group | null { return this.read("group"); }
  /** Every time the last phone is gone, the group goes too, so the next one can't be told to belong to it. */
  begin(): Group { const g = this.group; if (g) return g; const made = this.common() ?? { group: toText(random(16)), me: toText(random(16)), token: toText(random(32)) }; this.write("group", made); return made; }
  /** Groups that are over, which the relay wasn't told yet. */
  get ending(): Group[] { return this.read("ending") ?? []; }
  finish() { const g = this.group; if (g) { this.write("group", null); if (g.group !== this.common()?.group) this.leave(g); } }
  /** The relay is to be told that this Mac isn't in it any more. */
  leave(g: Group) { this.write("ending", [...this.ending, g].slice(-20)); }
  ended(group: string) { const left = this.ending.filter(g => g.group !== group); this.write("ending", left.length ? left : null); }

  /** For what is left here while this Mac is away. */
  async key(): Promise<Pair> {
    if (this.mine) return this.mine; const curve = { name: "ECDH", namedCurve: "P-256" }, had = this.read<{ pub: string; key: JsonWebKey }>("key");
    if (had) return (this.mine = { pub: new Uint8Array(Buffer.from(had.pub, "base64url")), key: await crypto.subtle.importKey("jwk", had.key, curve, false, ["deriveBits"]) });
    const made = await pair(true); if (this.read("key")) return this.key(); this.write("key", { pub: toText(made.pub), key: await crypto.subtle.exportKey("jwk", made.key) }); return (this.mine = made);
  }
  had(mail: string): boolean { return this.store.get("select 1 from had_mail where id=?", mail) !== null; }
  /** Runs inside the change that it is part of. False: it was here before. */
  firstTime(mail: string): boolean { this.run("delete from had_mail where at<?", Date.now() - 2 * MAIL_AGE); if (this.store.get("select 1 from had_mail where id=?", mail)) return false; this.run("insert into had_mail values(?,?)", mail, Date.now()); return true; }

  /** Which comment something with this number became, and with which words, for when more is said about it by that number. */
  became(once: string, comment: number, words: string) { this.run("delete from had_comment where at<?", Date.now() - 2 * MAIL_AGE); this.run("insert or replace into had_comment(once, comment_id, words, at) values(?,?,?,?)", once, comment, words, Date.now()); }
  is(once: string): { id: number; words: string } | null { return this.store.get<{ id: number; words: string }>("select comment_id id, words from had_comment where once=?", once); }

  /** What was said on a phone and found no place here. It is kept until the person has seen it. */
  get unplaced(): (Unplaced & { id: string; from: string })[] { return this.read("unplaced") ?? []; }
  lose(u: Unplaced, from: string) { this.write("unplaced", [...this.unplaced, { ...u, id: toText(random(8)), from }]); }
  seenUnplaced(id: string) { const left = this.unplaced.filter(u => u.id !== id); this.write("unplaced", left.length ? left : null); }

  get awake(): boolean { return this.read("awake") === true; } set awake(on: boolean) { this.write("awake", on || null); }
  /** Agents say once where a phone can be connected. True the first time this is asked. */
  tellOnce(): boolean { if (this.read("told")) return false; this.write("told", true); return true; }
}
