/**
 * Counts what is left at the relay, so nobody can fill it. One of these stands for one address on one day, and one more for the
 * relay as a whole. An address is only known by a hash made with a secret that is thrown away after a day.
 */
import { join, random, sha256, toText, utf8 } from "../src/wire/bytes";
import { LIMITS } from "../src/wire/relay";
import type { Place } from "./group";

const DAY = 86400_000;
export class Meter {
  constructor(private at: Pick<Place, "sql" | "now" | "wake" | "wipe">) {}
  private table(q: string) { this.at.sql(`create table if not exists ${q}`); }

  /* ---- one address, one day ---- */

  /** False: it has had enough for today, and nothing is counted. */
  async spend(bytes: number, n: number): Promise<boolean> {
    this.table("spent(one integer primary key, bytes integer not null, n integer not null)"); const had = this.at.sql<{ bytes: number; n: number }>("select bytes, n from spent")[0];
    if ((had?.bytes ?? 0) + bytes > LIMITS.dayBytes || (had?.n ?? 0) + n > LIMITS.dayBoxes) return false;
    this.at.sql("insert into spent values(1,?1,?2) on conflict(one) do update set bytes=bytes+?1, n=n+?2", bytes, n); if (!had) await this.at.wake(this.at.now() + DAY); return true;
  }
  /** Its day is over. */
  tick() { return this.at.wipe(); }

  /* ---- the relay as a whole ---- */

  /** Today's secret. Yesterday's is gone once there is a new one. */
  salt(): { day: number; salt: string } {
    this.table("salt(day integer primary key, salt text not null)"); const day = Math.floor(this.at.now() / DAY), had = this.at.sql<{ salt: string }>("select salt from salt where day=?", day)[0]; if (had) return { day, salt: had.salt };
    const salt = toText(random(32)); this.at.sql("delete from salt"); this.at.sql("insert into salt values(?,?)", day, salt); return { day, salt };
  }
  holds(group: string, bytes: number) { this.table("held(id text primary key, bytes integer not null) without rowid"); if (bytes) this.at.sql("insert into held values(?1,?2) on conflict(id) do update set bytes=?2", group, bytes); else this.at.sql("delete from held where id=?", group); this.sum = null; }
  private sum: number | null = null;
  full(more: number): boolean { this.table("held(id text primary key, bytes integer not null) without rowid"); this.sum ??= this.at.sql<{ b: number }>("select coalesce(sum(bytes),0) b from held")[0]!.b; return this.sum + more > LIMITS.allBytes; }
}
/**
 * What is counted for an address. Whoever has one IPv6 address usually has the 2^64 around it as well, so those count as one: its
 * first 64 bits. An IPv4 address is itself, also when it is written as an IPv6 one. What isn't an address is left as it is.
 */
export function counted(address: string): string {
  const said = address.trim().toLowerCase(), four = /^(.*:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(said); if (!said.includes(":")) return said;
  let text = said; if (four) { const [a, b, c, d] = four.slice(2).map(Number) as [number, number, number, number]; if ([a, b, c, d].some(n => n > 255)) return said; text = `${four[1]}${(a * 256 + b).toString(16)}:${(c * 256 + d).toString(16)}`; }
  const sides = text.split("::"), [left, right] = sides.map(s => (s ? s.split(":") : [])) as [string[], string[] | undefined], gap = 8 - left.length - (right?.length ?? 0);
  if (sides.length > 2 || (right ? gap < 1 : gap !== 0) || [...left, ...(right ?? [])].some(g => !/^[0-9a-f]{1,4}$/.test(g))) return said;
  const all = [...left, ...Array<string>(gap).fill("0"), ...(right ?? [])].map(g => parseInt(g, 16));
  if (all.slice(0, 5).every(g => g === 0) && all[5] === 0xffff) return [all[6]!, all[7]!].flatMap(g => [g >> 8, g & 255]).join(".");
  return `${all.slice(0, 4).map(g => g.toString(16)).join(":")}::/64`;
}
/** What stands for whoever has an address, for as long as that secret is known. */
export const standsFor = async (salt: string, address: string) => toText((await sha256(join(utf8(`${salt} `), utf8(counted(address))))).slice(0, 16));
