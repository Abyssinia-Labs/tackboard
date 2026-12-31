/** The relay for tests: the same group logic as on Cloudflare, behind Bun's own server. It can be told to misbehave. */
import { Database } from "bun:sqlite";
import { Group, type Line, type Place, Refused, TABLES, type Tag } from "../relay/group";
import { Meter } from "../relay/meter";
import { CLOSED, PING, PONG } from "../src/wire/relay";

type Data = { group: string; line: Line; tag: Tag | null; refused: Refused | null; heard: number };
type Socket = Bun.ServerWebSocket<Data>;
export type Tamper = (d: Uint8Array, to: Line) => Uint8Array[];
export class Relay {
  groups = new Map<string, { group: Group; db: Database; sockets: Set<Socket>; wake: number }>(); server!: ReturnType<typeof Bun.serve<Data>>;
  /** Added to the clock. */ ahead = 0; /** Everything a device was sent, and everything that came in: what somebody who has the server sees. */ seen: (string | Uint8Array)[] = []; /** Before it says whether there is room for this many bytes. */ asked: ((bytes: number) => Promise<void>) | null = null; /** What becomes of bytes on their way to a device. */ tamper: Tamper | null = null; /** Sees everything that goes to a device. True: it takes care of that itself, now, later or not at all. */ gate: ((x: string | Uint8Array, to: Line, group: string, go: () => void) => boolean) | null = null; calls = 0; down = false;
  /** Those that count: the address all of these tests have, and the relay as a whole. */ meters = { day: this.meter(), all: this.meter() }; held = new Map<string, number>();
  private meter() { const db = new Database(":memory:"); return new Meter({ sql: <T>(q: string, ...a: any[]) => db.query(q).all(...a) as T[], now: () => this.now(), wake: async () => {}, wipe: async () => {} }); }
  now = () => Date.now() + this.ahead;
  constructor(public port = 0, readonly files: ((path: string) => Response | null) = () => null) { this.up(); }
  up() {
    const me = this; this.down = false;
    this.server = Bun.serve<Data>({ port: this.port, hostname: "127.0.0.1",
      async fetch(r, s) {
        const url = new URL(r.url), group = /^\/g\/([\w-]{22})$/.exec(url.pathname)?.[1]; if (!group) return me.files(url.pathname) ?? new Response("Not found", { status: 404 }); me.calls++; me.seen.push(r.url);
        const g = me.of(group), data: Data = { group, line: null!, tag: null, refused: null, heard: 0 }; let tag: Tag | null = null;
        try { tag = await g.group.admit(r.headers.get("sec-websocket-protocol")); } catch (e) { if (!(e instanceof Refused)) throw e; data.refused = e; } data.tag = tag;
        return /* Bun answers with the first protocol by itself. */ s.upgrade(r, { data }) ? undefined : new Response("No", { status: 400 });
      },
      websocket: {
        maxPayloadLength: 32 * 1024 * 1024,
        open(ws) { const d = ws.data; if (d.refused) { ws.close(d.refused.code, d.refused.message); return; } const line: Line = { get tag() { return d.tag; }, set tag(t) { d.tag = t; }, close: (c, w) => ws.close(c, w), heard: () => d.heard, send: x => { const go = () => { if (typeof x !== "string" && me.tamper) { for (const y of me.tamper(x, line)) { me.seen.push(y); ws.send(y); } } else { me.seen.push(x); ws.send(x); } }; if (!me.gate?.(x, line, d.group, go)) go(); } }; d.line = line; const g = me.of(d.group); g.sockets.add(ws); g.group.came(line); },
        message(ws, m) { const d = ws.data; if (d.refused) return; d.heard = me.now(); if (m === PING) { ws.send(PONG); return; } const x = typeof m === "string" ? m : new Uint8Array(m); me.seen.push(x); const g = me.of(d.group); if (typeof x === "string") void g.group.text(d.line, x); else g.group.bytes(d.line, x); },
        close(ws) { const d = ws.data; if (d.refused || !d.line) return; const g = me.groups.get(d.group); g?.sockets.delete(ws); g?.group.went(d.line); },
      },
    });
    this.port = this.server.port!; // It comes back where it was.
  }
  of(id: string) {
    let g = this.groups.get(id); if (g) return g; const db = new Database(":memory:"), sockets = new Set<Socket>(), made = { db, sockets, wake: Infinity, group: null as unknown as Group };
    const place: Place = { sql: <T>(q: string, ...a: any[]) => db.query(q).all(...a) as T[], now: this.now, lines: () => [...sockets].map(s => s.data.line), wake: async at => { made.wake = at; }, wipe: async () => { for (const t of TABLES) db.exec(`drop table if exists ${t}`); made.wake = Infinity; },
      may: async (_, bytes, n) => (await this.asked?.(bytes), this.meters.all.full(bytes) ? "all" : (await this.meters.day.spend(bytes, n)) ? null : "day"), holds: bytes => { this.held.set(id, bytes); this.meters.all.holds(id, bytes); } };
    made.group = new Group(place); this.groups.set(id, (g = made)); return g;
  }
  get at() { return `http://127.0.0.1:${this.port}`; }
  /** Every line is cut, as when the network goes. */
  cut() { for (const g of this.groups.values()) for (const s of g.sockets) s.terminate(); }
  /** Time goes by, and what was due happens. */
  async later(ms: number) { this.ahead += ms; for (const g of this.groups.values()) if (g.wake <= this.now()) await g.group.tick(); }
  /** What somebody with all of the server's memory finds: everything that went through it, and everything it keeps. */
  found(): string { return [...this.seen.map(x => (typeof x === "string" ? x : Buffer.from(x).toString("latin1"))), ...[...this.groups.values()].flatMap(g => g.db.query("select name from sqlite_master where type='table'").all().flatMap((t: any) => g.db.query(`select * from ${t.name}`).all().map((r: any) => Object.values(r).map(v => (v instanceof Uint8Array ? Buffer.from(v).toString("latin1") : String(v))).join(" "))))].join("\n"); }
  async stop() { this.down = true; this.cut(); /* Its promise never settles once a line was cut. */ void this.server.stop(true); await Bun.sleep(1); }
}
/** A device as the relay sees it, with nothing locked. */
export class Plain {
  ws!: WebSocket; said: any[] = []; got: Uint8Array[] = []; closed: number | null = null; line = "";
  static async in(at: string, group: string, protocols: string[]) { const p = new Plain(); p.ws = new WebSocket(`${at.replace(/^http/, "ws")}/g/${group}`, protocols); p.ws.binaryType = "arraybuffer"; p.ws.onmessage = e => { if (typeof e.data === "string") { if (e.data === PONG) return; const m = JSON.parse(e.data); if (m.t === "welcome") p.line = m.line; p.said.push(m); } else p.got.push(new Uint8Array(e.data as ArrayBuffer)); }; p.ws.onclose = e => { p.closed = e.code; }; await until(() => p.closed !== null || !!p.line); return p; }
  say(m: object) { this.ws.send(JSON.stringify(m)); } heard = (t: string) => this.said.filter(m => m.t === t); async end() { this.ws.close(); await until(() => this.closed !== null); }
}
/** Waits for something. `ms` is only when it counts as never happening: this Mac may have a lot to do besides. */
export async function until(f: () => unknown, ms = 10_000): Promise<void> { const end = Date.now() + ms; while (!(await f())) { if (Date.now() > end) throw new Error(`It never happened: ${f}`); await Bun.sleep(10); } }
export { CLOSED };
