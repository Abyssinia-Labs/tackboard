/** The images that boards show: a logo, a photo, a built page. They come after the boards, each once, in pieces, and one that was cut off goes on where it was. */
import { existsSync, statSync } from "node:fs";
import { appendFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { kindOf } from "../images";
import type { Store } from "../store";
import type { Bytes } from "../wire/bytes";

const NAMES = /\b[0-9a-f]{40}\.(?:png|jpg|gif|webp|avif|svg)\b/g, NAME = /^[0-9a-f]{40}\.(png|jpg|gif|webp|avif|svg)$/;
/** One piece, and how large an image can be at all. */
const PIECE = 512 * 1024, MOST = 20 * 1024 * 1024;
/** Only images up to here wait at the relay. Larger ones come once both Macs are awake. */
export const SMALL = 1024 * 1024;
const SCHEMA = `create table if not exists image_wait(name text not null, hash text not null, primary key(name, hash)) without rowid;
create table if not exists mac_image(mac text not null, name text not null, primary key(mac, name)) without rowid;`;
export type Piece = { pic: string; from: number; size: number };

export class Pictures {
  /** Which links are fetching what, so two of them don't fetch the same. */ private pulled = new Map<string, unknown>(); private some: boolean | null = null; /** An image is here now, and these boards show it. */ onCame: (hashes: string[]) => void = () => {};
  constructor(private store: Store, private dir: string) { store.db.exec(SCHEMA); }
  private at = (name: string) => join(this.dir, name);
  private here = (name: string) => existsSync(this.at(name));
  /** Remembers what a board, or something about it, shows and isn't here. `hash` is the board's, or nothing. Runs inside a change. */
  scan(text: string, hash = "") { for (const name of new Set(text.match(NAMES))) if (!this.here(name)) { this.some = null; this.store.run("insert or ignore into image_wait values(?,?)", name, hash); } }
  /** The next one to ask for, the newest first. */
  next(by: unknown, not: ReadonlySet<string>): { name: string; from: number } | null {
    if (!this.waits) return null; const name = this.store.all<{ name: string }>("select w.name, max(coalesce(r.at, 0)) at from image_wait w left join rev r on r.hash=w.hash group by w.name order by at desc").map(r => r.name).find(n => !not.has(n) && (this.pulled.get(n) ?? by) === by);
    if (!name) return null; if (this.here(name)) { this.store.run("delete from image_wait where name=?", name); this.some = null; return this.next(by, not); } this.pulled.set(name, by); return { name, from: this.partial(name) };
  }
  private partial(name: string): number { try { return statSync(`${this.at(name)}.far`).size; } catch { return 0; } }
  let(by: unknown) { for (const [n, l] of this.pulled) if (l === by) this.pulled.delete(n); }
  get waits(): boolean { return (this.some ??= !!this.store.get("select 1 from image_wait limit 1")); }
  /** Whether a board shows something that isn't here yet. */
  lacks(hash: string): boolean { return this.waits && !!this.store.get("select 1 from image_wait where hash=?", hash); }

  /** A piece of one, for another Mac. Null when it isn't here. */
  async give(name: string, from: number): Promise<{ head: Piece; body: Bytes } | null> {
    if (!NAME.test(name) || !this.here(name)) return null; const f = Bun.file(this.at(name)), size = f.size; if (!Number.isInteger(from) || from < 0 || from > size) from = 0; return { head: { pic: name, from, size }, body: new Uint8Array(await f.slice(from, from + PIECE).arrayBuffer()) };
  }
  /** Takes a piece. "done" once the image is here and is what its name says. */
  async take(p: Piece, body: Bytes): Promise<"done" | "more" | "wrong"> {
    const { pic: name, from, size } = p; if (typeof name !== "string" || !NAME.test(name) || !Number.isInteger(from) || !Number.isInteger(size) || size < 1 || size > MOST || from < 0 || from + body.length > size) return "wrong";
    if (this.here(name)) { await this.came(name); return "done"; } if (!this.store.get("select 1 from image_wait where name=?", name) && size > SMALL) return "wrong";
    const part = `${this.at(name)}.far`, had = this.partial(name); if (from !== had) { if (from !== 0) return "more"; await rm(part, { force: true }); } await appendFile(part, body, { mode: 0o600 }); if (from + body.length < size) return body.length ? "more" : "wrong";
    const all = new Uint8Array(await Bun.file(part).arrayBuffer()); if (`${new Bun.CryptoHasher("sha256").update(all).digest("hex").slice(0, 40)}.${kindOf(all)}` !== name) { await rm(part, { force: true }); return "wrong"; }
    await rename(part, this.at(name)); await this.came(name); return "done";
  }
  private async came(name: string) {
    this.pulled.delete(name); const hashes = this.store.all<{ hash: string }>("select hash from image_wait where name=?", name).map(r => r.hash); if (!hashes.length) return;
    await this.store.tx(() => this.store.run("delete from image_wait where name=?", name)); this.some = null; this.onCame([name, ...hashes.filter(h => h && !this.lacks(h))]);
  }

  /** It is only shown in projects that stay on this Mac. */
  staysHere(name: string, html: (hash: string) => string | null, stays: (project: string | null) => boolean): boolean {
    const shown = (here: boolean) => { const seen = new Set<string>(); for (const p of this.store.all<{ val: string; project: string | null }>("select val, project from part where kind in ('rev','variant','page','comment','decision')")) { if (stays(p.project) !== here) continue; if (p.val.includes(name)) return true; const hash = /"hash":"([0-9a-f]{40})"/.exec(p.val)?.[1]; if (hash && !seen.has(hash)) { seen.add(hash); if (html(hash)?.includes(name)) return true; } } return false; };
    return shown(true) && !shown(false);
  }

  /** That Mac has it, or it is waiting for it at the relay. */
  has(mac: string, name: string) { this.store.run("insert or ignore into mac_image values(?,?)", mac, name); }
  forget(mac: string) { this.store.run("delete from mac_image where mac=?", mac); }
  /** Small images on what changed here after a number, which that Mac may not have. The newest first. */
  toLeave(mac: string, self: string, after: number, html: (hash: string) => string | null, /** Whether that project stays on this Mac. */ stays: (project: string | null) => boolean): string[] {
    const found = new Set<string>(), seen = new Set<string>();
    for (const p of this.store.all<{ kind: string; val: string; project: string | null }>("select kind, val, project from part where mac=? and n>? and kind in ('rev','variant','page','comment','decision') order by n desc", self, after)) { if (stays(p.project)) continue; for (const n of p.val.match(NAMES) ?? []) found.add(n); const hash = /"hash":"([0-9a-f]{40})"/.exec(p.val)?.[1]; if (hash && !seen.has(hash)) { seen.add(hash); for (const n of html(hash)?.match(NAMES) ?? []) found.add(n); } }
    return [...found].filter(n => this.here(n) && Bun.file(this.at(n)).size <= SMALL && !this.store.get("select 1 from mac_image where mac=? and name=?", mac, n));
  }
}
