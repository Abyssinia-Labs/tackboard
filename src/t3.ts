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
/** The program that works there now, and when it started. */
export type In = { thread: string; pid: number; since: number };
/** What came of sending. `unsure`: the thread may have it, so it isn't to be sent again by itself. `not`: nothing was even started. */
export type Sent = "sent" | "unsure" | "not";
/** It never starts with a dash, so the command can't take it for an option. The thread of an agent that another one started has a long name, with percent signs. */
const THREAD = /^[A-Za-z0-9][\w:.%-]{7,600}$/;
/** Every state of a thread as T3 Code 0.1.18 names them. */
const WORKS = ["preparing", "queued", "starting", "running"], RESTS = ["idle", "completed", "interrupted", "failed", "cancelled", "rolled_back"];
type Ran = { ok: boolean; out: string; err: string; /** It was started at all. */ ran: boolean };

export class T3 {
  /** TACKBOARD_T3 names the command, and then no other is looked for. What a hook says is never run. */
  private program(): string | null { const said = process.env.TACKBOARD_T3; if (said) return existsSync(said) ? said : null; return [join(homedir(), ".t3", "bin", "t3"), "/opt/homebrew/bin/t3", "/usr/local/bin/t3"].find(existsSync) ?? null; }
  /** The process that T3 Code's agents are started by. Null while it is closed. */
  private server(): number | null {
    try { const { pid } = JSON.parse(readFileSync(join(process.env.T3CODE_HOME || join(homedir(), ".t3"), "userdata", "server-runtime.json"), "utf8")); if (!Number.isInteger(pid) || pid < 2) return null; try { process.kill(pid, 0); } catch (e) { if ((e as { code?: string }).code !== "EPERM") return null; } return pid; } catch { return null; }
  }
  get open() { return this.server() !== null; }
  /**
   * The thread of a Claude Code that T3 Code itself started, by what its hook says: the thread, and as `ps` has them its process, the
   * one that started it, and when, in UTC. One that somebody starts by hand in a T3 Code terminal, or that an agent starts, has the same variables, and
   * its comments must not go to that thread. Only its parent differs. Null: it is in none. Undefined: that can't be said, as when its
   * program is gone by now, T3 Code is closed, or the hook is from before.
   */
  own(thread: string | null, by: string | null): In | null | undefined {
    if (thread === "none") return null; const p = this.by(by), server = this.server(); if (!thread || !p || server === null) return undefined;
    return THREAD.test(thread) && p.parent === server && this.program() ? { thread, pid: p.pid, since: p.since } : null;
  }
  /** The program as its hook has it from `ps`. Null: it is gone by now, or the hook is from before. */
  by(said: string | null): { pid: number; parent: number; since: number } | null { const [, pid, parent, began] = /^\s*(\d+)\s+(\d+)\s+(\S.*?)\s*$/.exec(said ?? "") ?? [], since = Date.parse(`${began ?? ""} UTC`); return parent && !Number.isNaN(since) ? { pid: Number(pid), parent: Number(parent), since } : null; }

  private async run(args: string[], stdin?: string): Promise<Ran> {
    const t3 = this.program(); if (!t3) return { ok: false, out: "", err: "", ran: false };
    const start = () => Bun.spawn([t3, ...args], { stdin: stdin === undefined ? "ignore" : Buffer.from(stdin), stdout: "pipe", stderr: "pipe", timeout: 30_000, env: envFor(t3) }); let p: ReturnType<typeof start>; try { p = start(); } catch (e) { console.error(e); return { ok: false, out: "", err: "", ran: false }; }
    try {
      const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]), code = await p.exited;
      if (code !== 0) console.error(`t3 ${args[0]} ${args[1]}: ${err.trim().slice(0, 500) || p.signalCode || code}`); return { ok: code === 0, out, err, ran: true };
    } catch (e) { console.error(e); return { ok: false, out: "", err: "", ran: true }; /* It was started, so T3 Code may have what it was given. */ }
  }
  /** What the thread is doing. Anything that isn't understood is a failure, so nothing is sent on a guess. Its own words stay in the log: they can name the thread, and why it failed goes to other Macs. */
  async look(thread: string): Promise<Look> {
    if (!this.open) return { is: "closed" }; const r = await this.run(["thread", "show", thread, "--json", "--messages", "1"]), unknown = { is: "failed", why: "T3 Code said something about that agent that Tackboard doesn’t know." } as const;
    if (!r.ok) return /no longer available/i.test(r.err + r.out) ? { is: "gone" } : !this.open ? { is: "closed" } : { is: "failed", why: "T3 Code didn’t say what that agent is doing." };
    let t: any; try { t = JSON.parse(r.out).thread; } catch {}
    if (t?.threadId !== thread || !Number.isInteger(t.pendingRequestCount) || t.pendingRequestCount < 0 || typeof t.archived !== "boolean" || (t.activeRunId !== null && typeof t.activeRunId !== "string") || (t.pendingQuestionRequestIds != null && !Array.isArray(t.pendingQuestionRequestIds)) || (t.pendingBackgroundTasks != null && !Array.isArray(t.pendingBackgroundTasks))) return unknown;
    if (t.archived) return { is: "gone" }; if (t.pendingRequestCount > 0 || t.pendingQuestionRequestIds?.length) return { is: "asks" };
    // "waiting" is a turn that waits for something, or the time after one while something of it still runs in the background.
    return WORKS.includes(t.status) || (t.status === "waiting" && !t.pendingBackgroundTasks?.length) ? { is: "busy" } : t.status !== "waiting" && !RESTS.includes(t.status) ? unknown : { is: t.activeRunId !== null ? "busy" : "idle" };
  }
  /** Brings it to the thread, whose agent then starts on it. The command can fail after T3 Code took it, so a failure doesn't say that it isn't there. */
  async send(thread: string, text: string): Promise<Sent> { const r = await this.run(["thread", "send", thread, "-"], text); return r.ok ? "sent" : r.ran ? "unsure" : "not"; }
}
