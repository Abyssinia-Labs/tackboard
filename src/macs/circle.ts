/** The Macs that belong together, as this one remembers them: who they are, what locks the line to each, and how far each of them is. */
import type { Group } from "../caller";
import type { Store } from "../store";
import type { Bytes } from "../wire/bytes";
import type { Shared } from "./shared";

/** `id` is what the relay knows it by, and `self` what its changes are stamped with. `psk` is what only it and this Mac know. */
export type Peer = {
  id: string; self: string; name: string; psk: Bytes; /** What to lock something for it with, while it is away. */ key: Bytes; /** For the relay, if it forgot. */ hash: string; /** Which computer it is, so the same one isn't there twice. */ mark: string; app: string; added: number; seen: number;
  /** How far it said it has everything of each. */ had: Record<string, number>; /** How far it said that its own changes go. */ top: number; /** How far this Mac's changes are waiting for it at the relay. */ boxed: number; /** It has the contents of every board it knows of. */ whole: boolean;
  /** A third Mac made the key, so these two still make one of their own. */ lent: boolean; /** The one before, until the other Mac has used the new one. */ old: Bytes | null };
type Row = Omit<Peer, "had" | "whole" | "lent" | "old"> & { old: Uint8Array | null; had: string; whole: number; lent: number };

/**
 * A connection that this Mac has saved and doesn't know yet whether the other one has, too. It isn't shown and nothing is left for it
 * at the relay. `joins`: this Mac was let in, so all of them are new to it, and it goes by what `id` decides, the one that let it in.
 * Otherwise `id` is the new one, and `tell` is for the others here once it is sure.
 */
export type Unsure = { joins: boolean; id: string; name: string; tell: { to: string; met: object }[] };
const SCHEMA = `create table if not exists mac(id text primary key, self text not null, name text not null, psk blob not null, key blob not null, hash text not null, mark text not null, app text not null, added integer not null, seen integer not null, had text not null default '{}', top integer not null default 0, boxed integer not null default 0, whole integer not null default 0, lent integer not null default 0, old blob) without rowid;
create table if not exists mac_name(self text primary key, name text not null) without rowid;`;

export class Circle {
  private kept: Peer[] | null = null;
  constructor(private store: Store, private shared: Shared) { store.db.exec(SCHEMA); }
  all(): Peer[] { return (this.kept ??= this.store.all<Row>("select * from mac order by added, id").map(r => ({ ...r, psk: new Uint8Array(r.psk), key: new Uint8Array(r.key), had: JSON.parse(r.had), whole: !!r.whole, lent: !!r.lent, old: r.old && (new Uint8Array(r.old) as Bytes) }))); }
  get(id: string): Peer | null { return this.all().find(p => p.id === id) ?? null; }
  get any() { return this.all().length > 0; }
  get unsure(): Unsure | null { return this.shared.read<Unsure>("unsure"); } set unsure(u: Unsure | null) { this.shared.write("unsure", u); }
  isUnsure(id: string): boolean { const u = this.unsure; return !!u && (u.joins || u.id === id); }
  /** Those that both sides know to be connected. */
  sure(): Peer[] { const u = this.unsure; return u ? this.all().filter(p => !u.joins && p.id !== u.id) : this.all(); }
  /** Those that haven't said yet what they have, since they were connected. Until then nobody here can say that there is nothing. */
  get silent(): string[] { const ids = this.shared.read<string[]>("silent") ?? []; return ids.filter(id => this.get(id)); }
  /** Now they have, or nobody waits for it any more. */
  heard(ids: string[]) { const was = this.silent, now = was.filter(id => !ids.includes(id)); if (now.length < was.length) this.shared.write("silent", now); }
  /** Something was undone, so what it remembers may not be so. */
  forget() { this.kept = null; }
  /** `empty`: it said already that it has nothing. */
  add(p: Omit<Peer, "added" | "seen" | "had" | "top" | "boxed" | "whole" | "old">, empty = false) { const now = Date.now(); this.store.run("insert or replace into mac(id,self,name,psk,key,hash,mark,app,added,seen,lent) values(?,?,?,?,?,?,?,?,?,?,?)", p.id, p.self, p.name, p.psk, p.key, p.hash, p.mark, p.app, now, now, p.lent ? 1 : 0); this.name(p.self, p.name); this.kept = null; this.shared.write("silent", [...this.silent.filter(id => id !== p.id), ...(empty ? [] : [p.id])]); }
  set(id: string, x: Partial<Peer>) { const p = this.get(id); if (!p) return; const ks = Object.keys(x); Object.assign(p, x); this.store.run(`update mac set ${ks.map(k => `${k}=?`).join(",")} where id=?`, ...ks.map(k => { const v = (x as Record<string, unknown>)[k]; return k === "had" ? JSON.stringify(v) : typeof v === "boolean" ? Number(v) : (v as any); }), id); }
  remove(id: string) { this.store.run("delete from mac where id=?", id); this.kept = null; }

  /** What a Mac is called, also one that isn't connected any more. */
  nameOf(self: string): string { return this.store.get<{ name: string }>("select name from mac_name where self=?", self)?.name ?? "your other Mac"; }
  name(self: string, name: string) { if (self) this.store.run("insert into mac_name values(?1,?2) on conflict do update set name=?2 where name<>?2", self, name); }
  names(): Record<string, string> { return Object.fromEntries(this.store.all<{ self: string; name: string }>("select * from mac_name").map(n => [n.self, n.name])); }

  get group(): Group | null { return this.shared.read<Group>("group"); } set group(g: Group | null) { this.shared.write("group", g); }
  /** Whether this Mac makes the group again if the relay has lost it. Only one of them may. */
  get first(): boolean { const g = this.group; return !!g && !this.unsure?.joins && this.all().every(p => p.id > g.me); }
}
