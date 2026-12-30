/**
 * The relay on Cloudflare: one Durable Object for each group, which sleeps whenever nothing is said, with its lines open. Others
 * count what is left here, see meter.ts.
 * The phone's page beside it is plain files that are served without this code. See wrangler.jsonc.
 */
import { fromText } from "../src/wire/bytes";
import { CLOSED, ID, PING, PONG, PROTOCOL } from "../src/wire/relay";
import { Group, type Line, Refused, type Tag } from "./group";
import { Meter, counted, standsFor } from "./meter";

/** Only what is used here of Cloudflare's types, so that nothing has to be installed for them. */
type Socket = { send(d: string | ArrayBuffer | Uint8Array): void; close(code: number, why: string): void; accept(): void; serializeAttachment(v: unknown): void; deserializeAttachment(): unknown };
type Sql = { exec(q: string, ...a: unknown[]): { toArray(): unknown[] } };
type Context = { id: { toString(): string }; waitUntil(p: Promise<unknown>): void; storage: { sql: Sql; deleteAll(): Promise<void>; deleteAlarm(): Promise<void>; setAlarm(at: number): Promise<void> }; acceptWebSocket(s: Socket): void; getWebSockets(): Socket[]; setWebSocketAutoResponse(p: unknown): void; getWebSocketAutoResponseTimestamp(s: Socket): Date | null };
type Limit = { limit(o: { key: string }): Promise<{ success: boolean }> };
type Objects = { idFromName(n: string): unknown; get(id: unknown): { fetch(r: Request): Promise<Response> } };
type Env = { GROUPS: Objects; METERS: Objects; CALLS: Limit; MAKES: Limit };
/** Asks one of the objects that count. */
const meter = async <T>(env: Env, name: string, say: Said): Promise<T> => (await env.METERS.get(env.METERS.idFromName(name)).fetch(new Request("https://meter/", { method: "POST", body: JSON.stringify(say) }))).json() as T;
type Said = { t: "salt" } | { t: "spend"; bytes: number; n: number } | { t: "full"; more: number } | { t: "holds"; group: string; bytes: number };
const WHOLE = "all";
/** Where a call comes from, as Cloudflare says it. It is only ever counted: see `counted`. */
const addressOf = (r: Request) => r.headers.get("cf-connecting-ip") ?? "local";
declare const WebSocketPair: new () => { 0: Socket; 1: Socket };
declare const WebSocketRequestResponsePair: new (ask: string, answer: string) => unknown;

/** A browser isn't told why a line was refused, only why it was closed. So it is opened, and closed at once. */
function refuse(code: number, why: string): Response { const p = new WebSocketPair(); p[1].accept(); p[1].close(code, why); return upgraded(p[0]); }
const upgraded = (webSocket: Socket) => new Response(null, { status: 101, webSocket, headers: { "sec-websocket-protocol": PROTOCOL } } as ResponseInit);

export default {
  async fetch(r: Request, env: Env): Promise<Response> {
    const url = new URL(r.url), group = /^\/g\/([\w-]+)$/.exec(url.pathname)?.[1], origin = r.headers.get("origin"), said = r.headers.get("sec-websocket-protocol") ?? "";
    if (!group || !fromText(group, ID)) return new Response("Not found", { status: 404 });
    if (r.headers.get("upgrade")?.toLowerCase() !== "websocket") return new Response("This is for Tackboard.", { status: 426 });
    // Other websites have nothing to do here. What isn't a browser doesn't say where it is from.
    if (origin !== null && origin !== url.origin && origin.replace(/^https?:\/\//, "") !== r.headers.get("host")) return new Response("Other websites can't use this.", { status: 403 });
    const key = counted(addressOf(r));
    if (!(await env.CALLS.limit({ key })).success || (/\bnew\./.test(said) && !(await env.MAKES.limit({ key })).success)) return refuse(CLOSED.much, "Too many calls");
    return env.GROUPS.get(env.GROUPS.idFromName(group)).fetch(r);
  },
};

export class GroupObject {
  private group: Group; private lines = new Map<Socket, Line>(); private last = new WeakMap<Socket, number>();
  /** What was last told of how much is here. */ private held = -1;
  constructor(private ctx: Context, private env: Env) {
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG)); const { storage } = ctx;
    this.group = new Group({
      sql: <T>(q: string, ...a: unknown[]) => storage.sql.exec(q, ...a).toArray() as T[], now: Date.now, lines: () => ctx.getWebSockets().map(s => this.line(s)),
      wake: at => storage.setAlarm(at), wipe: async () => { await storage.deleteAlarm(); await storage.deleteAll(); },
      may: async (from, bytes, n) => { try { return (await meter<boolean>(env, WHOLE, { t: "full", more: bytes })) || !from ? "all" : (await meter<boolean>(env, `day ${from}`, { t: "spend", bytes, n })) ? null : "day"; } catch { return "all"; } },
      // It is only said when it differs by enough to matter.
      holds: bytes => { if (bytes === this.held || (bytes && this.held >= 0 && Math.abs(bytes - this.held) < 1024 * 1024)) return; this.held = bytes; ctx.waitUntil(meter(env, WHOLE, { t: "holds", group: ctx.id.toString(), bytes }).catch(() => { this.held = -1; })); },
    });
  }
  /** The same object for the same socket, for as long as this is awake. */
  private line(s: Socket): Line {
    let l = this.lines.get(s); if (l) return l; let tag = s.deserializeAttachment() as Tag | null; const { ctx, last } = this;
    l = { get tag() { return tag; }, set tag(t) { tag = t; try { s.serializeAttachment(t); } catch {} }, send: d => s.send(d), close: (code, why) => s.close(code, why), heard: () => Math.max(last.get(s) ?? 0, ctx.getWebSocketAutoResponseTimestamp(s)?.getTime() ?? 0) };
    this.lines.set(s, l); return l;
  }
  async fetch(r: Request): Promise<Response> {
    let tag: Tag; try { tag = await this.group.admit(r.headers.get("sec-websocket-protocol")); } catch (e) { if (e instanceof Refused) return refuse(e.code, e.message); throw e; }
    if (tag.lead) try { const { salt } = await meter<{ salt: string }>(this.env, WHOLE, { t: "salt" }); tag.from = await standsFor(salt, addressOf(r)); } catch {} // Without it nothing can be left in a box, and the rest works.
    const p = new WebSocketPair(); this.ctx.acceptWebSocket(p[1]); const l = this.line(p[1]); l.tag = tag; this.group.came(l); return upgraded(p[0]);
  }
  async webSocketMessage(s: Socket, d: string | ArrayBuffer) { this.last.set(s, Date.now()); const l = this.line(s); if (typeof d === "string") await this.group.text(l, d); else this.group.bytes(l, new Uint8Array(d)); }
  webSocketClose(s: Socket, code: number) { const l = this.line(s); this.group.went(l); this.lines.delete(s); try { s.close(code === 1005 || code === 1006 ? 1000 : code, ""); } catch {} }
  webSocketError(s: Socket) { this.group.went(this.line(s)); this.lines.delete(s); }
  alarm() { return this.group.tick(); }
}
export class MeterObject {
  private meter: Meter;
  constructor(ctx: Context) { const { storage } = ctx; this.meter = new Meter({ sql: <T>(q: string, ...a: unknown[]) => storage.sql.exec(q, ...a).toArray() as T[], now: Date.now, wake: at => storage.setAlarm(at), wipe: async () => { await storage.deleteAlarm(); await storage.deleteAll(); } }); }
  async fetch(r: Request): Promise<Response> {
    const m = await r.json() as Said, { meter: x } = this; return Response.json(m.t === "salt" ? x.salt() : m.t === "spend" ? await x.spend(m.bytes, m.n) : m.t === "full" ? x.full(m.more) : (x.holds(m.group, m.bytes), true));
  }
  alarm() { return this.meter.tick(); }
}
