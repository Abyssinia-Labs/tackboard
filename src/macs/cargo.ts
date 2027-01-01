/** What goes from Mac to Mac: changes, and what is on the boards they are about. Of a board that the other one has, only what is different goes. */
import type { Store } from "../store";
import type { Bytes } from "../wire/bytes";
import type { Pictures } from "./pictures";
import type { Batch, Part, Shared } from "./shared";

/** A board as it is, or what it has between the first `a` and the last `z` letters of another one. */
type Body = string | { on: string; a: number; z: number; mid: string };
export type Bodies = Record<string, Body>;
const zip = (x: unknown): Bytes => new Uint8Array(Bun.gzipSync(Buffer.from(JSON.stringify(x)), { level: 6 })) as Bytes, unzip = (b: Uint8Array): any => JSON.parse(Buffer.from(Bun.gunzipSync(b as Bytes)).toString());
/** Nothing that somebody sends is unpacked beyond this. */
const MOST = 64 * 1024 * 1024;
const open = (b: Uint8Array) => { if (b.length > MOST || new DataView(b.buffer, b.byteOffset + b.length - 4, 4).getUint32(0, true) > MOST) throw new Error("Too large"); return unzip(b); };
function less(html: string, on: string, base: string): Body {
  let a = 0, z = 0; const most = Math.min(html.length, base.length); while (a < most && html.charCodeAt(a) === base.charCodeAt(a)) a++; while (z < most - a && html.charCodeAt(html.length - 1 - z) === base.charCodeAt(base.length - 1 - z)) z++;
  // Not in the middle of a letter that takes two places.
  if (a && (html.charCodeAt(a - 1) & 0xfc00) === 0xd800) a--; if (z && (html.charCodeAt(html.length - z) & 0xfc00) === 0xdc00) z--; return a + z < html.length / 4 ? html : { on, a, z, mid: html.slice(a, html.length - z) };
}
const bodyOf = (p: Part): { hash: string | null; up: (string | null)[]; board: string } | null => (p.part === "made" && (p.kind === "rev" || p.kind === "variant") ? { up: [], ...JSON.parse(p.val) } : null);

export class Cargo {
  constructor(private store: Store, private shared: Shared, private pictures: Pictures) {}
  html(hash: string): string | null { return this.store.get<{ hash: string }>("select hash from blob where hash=?", hash) ? this.store.blob(hash) : null; }

  /**
   * Changes, together with the boards as they are now and the versions there are to choose from. What boards looked like before
   * goes later, unless it is little. `has`: whether the other Mac surely has a revision and what is on it.
   */
  load(b: Batch, has: (p: { mac: string; n: number }) => boolean): Bytes {
    const bodies: Bodies = {}, made = new Map<string, string>(); for (const p of b.parts) { const x = bodyOf(p); if (x?.hash) made.set(p.gid, x.hash); }
    const size = [...new Set(made.values())].reduce((n, h) => n + (this.html(h)?.length ?? 0), 0);
    for (const p of b.parts) {
      const x = bodyOf(p); if (!x?.hash || bodies[x.hash]) continue; if (p.kind === "rev" && size > 200_000 && !this.newest(p.gid)) continue; const html = this.html(x.hash); if (html === null) continue;
      const base = x.up.map(u => { const at = u && this.store.get<{ val: string; mac: string; n: number }>("select val, mac, n from part where gid=? and part='made'", u), h = at && (JSON.parse(at.val).hash as string | null); return h && (bodies[h] || has(at)) ? h : null; }).find(h => h), on = base && base !== x.hash ? this.html(base) : null; bodies[x.hash] = on === null ? html : less(html, base!, on);
    }
    return zip({ b, bodies });
  }
  /** How much a change weighs with what is on its board, about as it goes over the line. */
  weigh = (p: Part): number => { const x = bodyOf(p); return x?.hash && (p.kind !== "rev" || this.newest(p.gid)) ? this.store.get<{ n: number }>("select length(body) n from blob where hash=?", x.hash)?.n ?? 0 : 0; };
  private newest(rev: string): boolean { const at = this.store.get<{ id: string }>("select id from gid where gid=? and kind='rev'", rev)?.id.split("/"); return !!at && this.store.get<{ r: number }>("select max(rev) r from rev where board_id=?", Number(at[0]))!.r === Number(at[1]); }
  open(body: Uint8Array): { b: Batch; bodies: Bodies } { const x = open(body); if (!Array.isArray(x?.b?.parts) || typeof x.b.mac !== "string" || !Number.isInteger(x.b.from) || !Number.isInteger(x.b.to) || typeof x.bodies !== "object") throw new Error("Not understood"); return x; }

  /** Puts them where boards are kept. What builds on something that isn't here is left out, and is asked for as a whole. Runs inside a change. */
  bring(bodies: Bodies) {
    for (let left = Object.entries(bodies), more = true; more && left.length; ) {
      more = false; left = left.filter(([hash, x]) => { const base = typeof x === "string" ? "" : this.html(x.on); if (base === null) return true; const html = typeof x === "string" ? x : base.slice(0, x.a) + x.mid + base.slice(base.length - x.z); if (this.store.putBlob(html) !== hash) throw new Error("A board arrived differently from how it was sent."); this.pictures.scan(html, hash); more = true; return false; });
    }
  }
  /** Boards that this Mac knows of and doesn't have the contents of. What somebody waits for comes first, then the newest. */
  lacks(most = 40, not: ReadonlySet<string> = new Set()): string[] {
    const first = this.shared.wanted.filter(h => !not.has(h)); if (first.length) return first.slice(0, most);
    return this.store.all<{ hash: string }>("select distinct r.hash from rev r where r.hash is not null and not exists(select 1 from blob b where b.hash=r.hash) order by r.board_id, r.rev desc").map(r => r.hash).filter(h => !not.has(h)).slice(0, most);
  }
  /** What another Mac asked for, as much as goes at once, and which of it this one doesn't have either. */
  give(hashes: string[]): { body: Bytes; none: string[] } {
    const bodies: Bodies = {}, none: string[] = []; let size = 0, last: { hash: string; html: string } | null = null;
    for (const hash of hashes.slice(0, 200)) { const html = this.html(hash); if (html === null) { none.push(hash); continue; } if (size > 1_500_000) break; const x: Body = last ? less(html, last.hash, last.html) : html; bodies[hash] = x; size += typeof x === "string" ? x.length : x.mid.length; last = { hash, html }; } return { body: zip(bodies), none };
  }
  opened(body: Uint8Array): Bodies { const x = open(body); if (typeof x !== "object" || x === null) throw new Error("Not understood"); return x; }

  /** The designs that have changes after a number, with what they are called, for whoever waits for them. */
  list(mac: string, after: number, upto: number): Coming[] {
    const { store, shared } = this; return store.all<{ design: string; n: number; id: string | null }>("select p.design, max(p.n) n, (select id from gid where gid=p.design and kind='design') id from part p where p.mac=? and p.n>? and p.n<=? and p.design is not null group by p.design order by min(p.n)", mac, after, upto).flatMap(x => {
      const d = x.id && store.get<{ name: string; slug: string; project_id: number; pname: string; pslug: string }>("select d.name, d.slug, d.project_id, p.name pname, p.slug pslug from design d join project p on p.id=d.project_id where d.id=?", Number(x.id)); if (!d || shared.isCut(shared.g("project", d.project_id))) return [];
      return [{ ...(mac !== shared.me.id && { mac }), design: x.design, n: x.n, name: d.name, slug: d.slug, boards: store.boards(Number(x.id)).length, project: { gid: shared.g("project", d.project_id)!, name: d.pname, slug: d.pslug, repo: shared.val(shared.g("project", d.project_id)!, "repo") } }];
    });
  }
}
export type Coming = { /** Whose change it is, if it isn't from the one that says so. */ mac?: string; design: string; n: number; name: string; slug: string; boards: number; project: { gid: string; name: string; slug: string; repo: { origin: string | null; first: string | null } | null } };
