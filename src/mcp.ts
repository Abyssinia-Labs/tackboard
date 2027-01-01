/** MCP over HTTP: one POST per message, answered with JSON. A connection survives this service restarting. */
import { APP, UserError, VERSION } from "./config";
import type { Deliver } from "./deliver";
import type { Images } from "./images";
import type { Macs } from "./macs/macs";
import type { Phones } from "./phones/phones";
import type { Shots } from "./shots";
import type { Session, Store } from "./store";
import { call, INSTRUCTIONS, TOOLS } from "./tools";

const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const harnessOf = (client: string) => { const c = client.toLowerCase(); return c.includes("claude") ? "claude" : c.includes("codex") ? "codex" : c.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "agent"; };

const number = (x: unknown) => (Number.isFinite(x) ? x as number : undefined);

export class Mcp {
  /** Connections that haven't called anything yet. Every agent on the Mac connects; few draw. */
  private fresh = new Map<string, string>();
  macs?: Macs;
  constructor(private store: Store, private deliver: Deliver, private shots: Shots, private images: Images, private phones: Phones) {}

  /** Codex says which thread is calling. Its subagents share one root session, which is who gets the comments. */
  private async who(id: string, ua: string, meta: any): Promise<Session> {
    const known = this.store.mcp(id), client = known?.client ?? this.fresh.get(id) ?? ua;
    const harness = harnessOf(client), turn = meta?.["x-codex-turn-metadata"];
    const ext = harness === "codex" ? (turn?.session_id ?? meta?.sessionId ?? meta?.threadId ?? null) : null;
    let s = known && this.store.get<Session>("select * from session where id=?", known.session_id);
    if (!s || s.ended || (typeof ext === "string" && s.ext_id !== ext)) {
      s = await this.store.tx(() => {
        const again = this.store.mcp(id), old = again && this.store.get<Session>("select * from session where id=?", again.session_id);
        if (old && (typeof ext !== "string" || old.ext_id === ext)) return old.ended ? (this.store.describeSession(old.id, old.dir ?? "/"), { ...old, ended: null }) : old;
        const made = this.store.session(harness, typeof ext === "string" ? ext : null);
        this.store.addMcp(id, made.id, client); return made;
      });
      this.fresh.delete(id);
    }
    this.store.touch(s.id);
    return s;
  }

  /**
   * Claude Code doesn't say who it is, only its hook does, after a call. One that goes on with an earlier session connects anew and
   * needn't open a design again. So until it is known, its answers say which connection this is, and the hook joins the two.
   */
  private mark(s: Session, said: string): string {
    const mark = `[tackboard session s${s.id}]`; if (said.includes(mark) || s.harness !== "claude" || this.store.get<Session>("select * from session where id=?", s.id)?.ext_id !== null) return ""; const n = (this.marked.get(s.id) ?? 0) + 1; if (n > 3) return ""; // It has no hook.
    if (this.marked.size > 10_000) this.marked.clear(); this.marked.set(s.id, n); return `\n${mark}`;
  }
  private marked = new Map<number, number>(); private calls = new Map<number, number>();
  private async during<T>(session: number, f: () => Promise<T>): Promise<T> { this.calls.set(session, (this.calls.get(session) ?? 0) + 1); try { return await f(); } finally { const n = this.calls.get(session)! - 1; if (n) this.calls.set(session, n); else this.calls.delete(session); } }
  /** Whether nothing that it called is still under way, or soon isn't. Until then it can't become another one. */
  async quiet(session: number): Promise<boolean> { for (let i = 0; i < 100 && this.calls.has(session); i++) await Bun.sleep(50); return !this.calls.has(session); }

  async handle(r: Request): Promise<Response> {
    if (r.method === "DELETE") {
      const id = r.headers.get("mcp-session-id"), m = id && this.store.mcp(id);
      if (id) this.fresh.delete(id);
      if (m && !(await this.deliver.stopped(m.session_id))) await this.store.tx(() => this.store.endSession(m.session_id));
      return new Response(null, { status: 200 });
    }
    if (r.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST, DELETE" } });
    let m: any;
    try { m = await r.json(); } catch { return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "That isn't JSON." } }, { status: 400 }); }
    if (!m || typeof m !== "object" || Array.isArray(m) || typeof m.method !== "string") return m && "result" in m ? new Response(null, { status: 202 }) : Response.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Send one JSON-RPC message at a time." } }, { status: 400 });
    if (m.id === undefined) return new Response(null, { status: 202 });
    const ok = (result: object, headers?: Record<string, string>) => Response.json({ jsonrpc: "2.0", id: m.id, result }, { headers });
    switch (m.method) {
      case "initialize": {
        const id = crypto.randomUUID(), asked = m.params?.protocolVersion;
        if (this.fresh.size > 10_000) this.fresh.delete(this.fresh.keys().next().value!);
        this.fresh.set(id, String(m.params?.clientInfo?.name ?? r.headers.get("user-agent") ?? "agent"));
        return ok({ protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0], capabilities: { tools: {} }, serverInfo: { name: APP, title: "Tackboard", version: VERSION }, instructions: INSTRUCTIONS }, { "mcp-session-id": id });
      }
      case "ping": return ok({});
      case "tools/list": return ok({ tools: TOOLS.map(t => ({ name: t.name, title: t.title, description: t.description, inputSchema: t.schema, annotations: { readOnlyHint: !!t.readOnly, destructiveHint: false, openWorldHint: false } })) });
      case "tools/call": {
        const say = (text: string, isError = false) => ok({ content: [{ type: "text", text }], isError });
        try {
          const id = r.headers.get("mcp-session-id") ?? `none-${harnessOf(r.headers.get("user-agent") ?? "agent")}`;
          const session = await this.who(id, r.headers.get("user-agent") ?? "agent", m.params?._meta);
          const out = await this.during(session.id, () => call(m.params?.name, m.params?.arguments, { store: this.store, deliver: this.deliver, shots: this.shots, images: this.images, phones: this.phones, macs: this.macs, session, signal: r.signal, turn: number(m.params?._meta?.["x-codex-turn-metadata"]?.turn_started_at_unix_ms) }));
          const text = `${out.text}${this.mark(session, out.text)}`; if (!out.image) return say(text);
          return ok({ content: [{ type: "text", text }, { type: "image", data: Buffer.from(await Bun.file(out.image).arrayBuffer()).toString("base64"), mimeType: "image/png" }] });
        } catch (e) {
          if (e instanceof UserError) return say(e.message, true);
          console.error(e); return say(`Tackboard had a problem: ${e instanceof Error ? e.message : e}. Your change may not be saved; read the board to check.`, true);
        }
      }
      default: return Response.json({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: `${m.method} isn't supported.` } });
    }
  }
}
