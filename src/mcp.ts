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
  private mark(s: Session): string {
    if (s.harness !== "claude" || this.store.get<Session>("select * from session where id=?", s.id)?.ext_id !== null) return ""; if (this.marks.size > 10_000) this.marks.clear();
    const m = this.marks.get(s.id) ?? { word: crypto.randomUUID().replaceAll("-", "").slice(0, 12), times: 0, hook: false }; if (++m.times > 3 && !m.hook) return ""; /* It has no hook. */ this.marks.set(s.id, m); return `\n[tackboard session s${s.id} ${m.word}]`;
  }
  /** Its hook may still say which session it is. One without a hook isn't waited for. */
  private unknown(s: Session): boolean { const m = this.marks.get(s.id); return s.harness === "claude" && this.store.get<Session>("select * from session where id=?", s.id)?.ext_id === null && (!m || m.hook || m.times < 3); }
  /** What is on a board can look like that line, or be a copy of a real one. Nobody can guess the word, and only the real one is where an answer ends. */
  private marks = new Map<number, { word: string; times: number; hook: boolean }>();
  /** Which connection an answer came from, by the line that it ends with. `answer` is as JSON: a quote that isn't escaped ends what was said. */
  from(answer: string): number | null { const all = [...answer.matchAll(/\[tackboard session s(\d+) ([0-9a-f]{12})\]"/g)], [, id, word] = all.at(-1) ?? [], m = this.marks.get(Number(id)); if (!m || m.word !== word) return null; m.hook = true; return Number(id); }
  private calls = new Map<number, number>();
  /** Nobody joins a session with another while something it called is under way: that would answer as one that isn't there any more. */
  private async during<T>(who: () => Promise<Session>, f: (s: Session) => Promise<T>): Promise<T> {
    let s = await who(); while (!this.store.get("select 1 from session where id=?", s.id)) s = await who();
    this.calls.set(s.id, (this.calls.get(s.id) ?? 0) + 1); try { return await f(s); } finally { const n = this.calls.get(s.id)! - 1; if (n) this.calls.set(s.id, n); else this.calls.delete(s.id); }
  }
  /** Joins a connection with the session that its hook says it is, once nothing of it is under way. Null: that took too long, and its next call says it again. */
  async join(id: number, ext: string, /** Its program is over, which can also turn out while it waits. */ over: () => boolean = () => false, ms = 55_000): Promise<number | null> {
    for (const end = Date.now() + ms; ; await Bun.sleep(50)) {
      const to = await this.store.tx(() => (this.calls.has(id) ? null : !over() && this.store.get("select 1 from session where id=?", id) ? this.store.bindSession(id, ext) : 0)); if (to !== null) { this.marks.delete(id); return to || null; } while (this.calls.has(id) && Date.now() < end) await Bun.sleep(50); if (Date.now() >= end) return null;
    }
  }

  async handle(r: Request): Promise<Response> {
    if (r.method === "DELETE") {
      const id = r.headers.get("mcp-session-id"), m = id && this.store.mcp(id);
      if (id) this.fresh.delete(id);
      if (m && !this.deliver.inT3(m.session_id)) await this.store.tx(() => this.store.endSession(m.session_id));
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
          const [session, out] = await this.during(() => this.who(id, r.headers.get("user-agent") ?? "agent", m.params?._meta), async session => [session, await call(m.params?.name, m.params?.arguments, { store: this.store, deliver: this.deliver, shots: this.shots, images: this.images, phones: this.phones, macs: this.macs, session, unknown: this.unknown(session), signal: r.signal, turn: number(m.params?._meta?.["x-codex-turn-metadata"]?.turn_started_at_unix_ms) })] as const);
          // One that T3 Code started again isn't known yet, and something may wait for it. canvas_open ends with its own line, which has to stay there.
          const mark = this.mark(session), ends = m.params?.name === "canvas_open" ? out.text.search(/\n?\[tackboard session s\d+\]\s*$/) : -1, at = ends < 0 ? out.text.length : ends, more = mark && m.params?.name !== "canvas_comments" && this.store.waitsInT3() ? "\n\nA comment may be waiting for you. Call canvas_comments." : "";
          const text = `${out.text.slice(0, at)}${more}${out.text.slice(at)}${mark || (/\[tackboard session s\d+[^\]]*\]\s*$/.test(out.text) && m.params?.name !== "canvas_open" ? "\n." : "")}`; if (!out.image) return say(text);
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
