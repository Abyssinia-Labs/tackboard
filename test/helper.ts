import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

/** Tests may run in a thread of T3 Code themselves, and nothing they send may ever get there. */
for (const k of Object.keys(process.env)) if (k.startsWith("T3CODE_") || k === "CLAUDE_PID") delete process.env[k];
process.env.TACKBOARD_T3 = "/nowhere/t3";

const CLI = join(import.meta.dir, "..", "src", "cli.ts");
export const freePort = () => new Promise<number>(ok => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)); }); });

/** The real service, as its own process, with its own folder and port. */
export class Service {
  proc!: ReturnType<typeof Bun.spawn>; at = "";
  constructor(readonly home: string, readonly port: number, private env: Record<string, string> = {}) { this.at = `http://127.0.0.1:${port}`; }
  /** A port that was free can be somebody else's a moment later, when many tests run. Then it takes another one. */
  static async start(env = {}) { const home = mkdtempSync(join(tmpdir(), "tackboard-svc-")); for (let left = 4; ; left--) { const s = new Service(home, await freePort(), env); try { await s.up(); return s; } catch (e) { await s.kill(); if (!left) throw e; } } }
  get vars() { return { ...process.env, TACKBOARD_HOME: this.home, TACKBOARD_PORT: String(this.port), ...this.env } as Record<string, string>; }
  async up() { const t = performance.now(); this.proc = Bun.spawn([process.execPath, CLI, "serve"], { env: this.vars, stdout: "ignore", stderr: "inherit" }); for (;;) { const pid = await fetch(`${this.at}/health`, { signal: AbortSignal.timeout(2000) }).then(async r => ((await r.json()) as { pid?: number }).pid, () => null).catch(() => null); if (pid === this.proc.pid) return performance.now() - t; if (this.proc.exitCode !== null) throw new Error("The service stopped while starting."); await Bun.sleep(10); } }
  async kill(signal: number = 9) { this.proc.kill(signal); await this.proc.exited; }
  async end() { await this.kill(15); rmSync(this.home, { recursive: true, force: true, maxRetries: 5 }); }
  health(): Promise<any> { return fetch(`${this.at}/health`).then(r => r.json()); }
  cli(args: string[], stdin?: string) { return Bun.spawnSync([process.execPath, CLI, ...args], { env: this.vars, stdin: stdin === undefined ? "ignore" : Buffer.from(stdin) }); }
}
/** An agent, speaking MCP the way Codex and Claude Code do. */
export class Agent {
  sid = ""; private n = 0;
  constructor(public at: string, private client = "claude-code", private thread?: string) {}
  async rpc(method: string, params: any): Promise<any> {
    const r = await fetch(`${this.at}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(this.sid ? { "mcp-session-id": this.sid } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id: ++this.n, method, params }) });
    this.sid ||= r.headers.get("mcp-session-id") ?? ""; const j = await r.json() as any; if (j.error) throw new Error(j.error.message); return j.result;
  }
  async join() { await this.rpc("initialize", { protocolVersion: "2025-06-18", clientInfo: { name: this.client, version: "1" } }); return this; }
  async call(name: string, args: any): Promise<{ text: string; error: boolean; image?: string }> { const r = await this.rpc("tools/call", { name: `canvas_${name}`, arguments: args, ...(this.thread ? { _meta: { threadId: this.thread, sessionId: this.thread } } : {}) }); return { text: r.content[0].text, error: !!r.isError, image: r.content[1]?.data }; }
}
/** A PNG of one colour. */
export function png(w: number, h: number, [r, g, b] = [240, 230, 210]): Uint8Array {
  const part = (type: string, data: Uint8Array) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(8); out.writeUInt32BE(data.length, 0); out.writeUInt32BE(Bun.hash.crc32(body), 4); return Buffer.concat([out.subarray(0, 4), body, out.subarray(4)]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8);
  const line = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3).map((_, i) => [r!, g!, b!][i % 3]!)]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), part("IHDR", head), part("IDAT", deflateSync(Buffer.concat(Array(h).fill(line)))), part("IEND", new Uint8Array())]);
}
