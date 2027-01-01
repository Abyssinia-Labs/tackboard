/**
 * Agents that run in T3 Code. It ends an agent's program two minutes after its turn and starts it again for the next message in its
 * thread. So nothing of it waits for a comment here, and still it isn't gone: what it is sent goes to its thread, by T3 Code's own
 * command. Nobody needs T3 Code. Without it, none of this is used.
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { envFor } from "./agents";

/** `asks`: it waits for the person, and would take whatever it is sent for their answer. `gone`: archived, or not there any more. */
export type Look = { is: "idle" | "busy" | "asks" | "closed" | "gone" } | { is: "failed"; why: string };
/** It never starts with a dash, so the command can't take it for an option. */
const THREAD = /^[A-Za-z0-9][\w:.-]{7,120}$/;
const last = (s: string) => s.trim().split("\n").pop()?.slice(0, 200) ?? "";

export class T3 {
  /** TACKBOARD_T3 names the command, and then no other is looked for. What a hook says is never run. */
  private program(): string | null { const said = process.env.TACKBOARD_T3; if (said) return existsSync(said) ? said : null; return [join(homedir(), ".t3", "bin", "t3"), "/opt/homebrew/bin/t3", "/usr/local/bin/t3"].find(existsSync) ?? null; }
  /** The process that T3 Code's agents are started by. Null while it is closed. */
  private server(): number | null {
    try { const { pid } = JSON.parse(readFileSync(join(process.env.T3CODE_HOME || join(homedir(), ".t3"), "userdata", "server-runtime.json"), "utf8")); if (!Number.isInteger(pid) || pid < 2) return null; try { process.kill(pid, 0); } catch (e) { if ((e as { code?: string }).code !== "EPERM") return null; } return pid; } catch { return null; }
  }
  get open() { return this.server() !== null; }
  /**
   * The thread of a Claude Code that T3 Code itself started, by what its hook says. One that somebody starts by hand in a T3 Code
   * terminal, or that an agent starts, has the same variables, and its comments must not go to that thread. Only its parent differs.
   */
  own(thread: string | null, parent: string | null): string | null { return thread && parent && THREAD.test(thread) && Number(parent) === this.server() && this.program() ? thread : null; }

  private async run(args: string[], stdin?: string): Promise<{ ok: boolean; out: string; err: string }> {
    const t3 = this.program(); if (!t3) return { ok: false, out: "", err: "T3 Code’s command isn’t on this Mac any more." };
    try {
      const p = Bun.spawn([t3, ...args], { stdin: stdin === undefined ? "ignore" : Buffer.from(stdin), stdout: "pipe", stderr: "pipe", timeout: 30_000, env: envFor(t3) }), [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
      return { ok: (await p.exited) === 0, out, err };
    } catch (e) { return { ok: false, out: "", err: `T3 Code’s command couldn’t be started: ${e instanceof Error ? e.message : e}` }; }
  }
  /** What the thread is doing. Anything that isn't understood is a failure, so nothing is sent on a guess. */
  async look(thread: string): Promise<Look> {
    if (!this.open) return { is: "closed" }; const r = await this.run(["thread", "show", thread, "--json", "--messages", "1"]);
    if (!r.ok) return /no longer available/i.test(r.err + r.out) ? { is: "gone" } : !this.open ? { is: "closed" } : { is: "failed", why: last(r.err) || "T3 Code didn’t say what that agent is doing." };
    let t: any; try { t = JSON.parse(r.out).thread; } catch {}
    if (t?.threadId !== thread || typeof t.pendingRequestCount !== "number" || typeof t.archived !== "boolean" || (t.activeRunId !== null && typeof t.activeRunId !== "string")) return { is: "failed", why: "T3 Code said something about that agent that Tackboard doesn’t know." };
    return { is: t.archived ? "gone" : t.pendingRequestCount > 0 ? "asks" : t.activeRunId !== null ? "busy" : "idle" };
  }
  /** Null: the thread has it, and its agent starts on it. Otherwise why not. */
  async send(thread: string, text: string): Promise<string | null> { const r = await this.run(["thread", "send", thread, "-"], text); return r.ok ? null : last(r.err) || "T3 Code didn’t take the message."; }
}
