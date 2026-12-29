/** The coding agents on this Mac: which are here, which know Tackboard, and how to connect one or let it go. */
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { APP, HOME, ORIGIN, PACKED, UserError } from "./config";

export type AgentId = "claude" | "codex";
export type Known = { id: AgentId; name: string; found: boolean; connected: boolean };
const NAMES: Record<AgentId, string> = { claude: "Claude Code", codex: "Codex" };

/* ---- where their programs are ---- */
const newest = (dir: string): string[] => { try { return readdirSync(dir).filter(d => /^v?\d/.test(d)).sort(Bun.semver.order).reverse().map(d => join(dir, d)); } catch { return []; } };
const inside = (dir: string): string[] => { try { return readdirSync(dir).map(d => join(dir, d)); } catch { return []; } };
/** An app gets no shell settings from macOS, so it looks itself where these are usually put. The apps that carry one come last. */
function places(id: AgentId): string[] {
  const h = homedir(), usual = [`${h}/.local/bin`, "/opt/homebrew/bin", "/usr/local/bin", `${h}/.bun/bin`, `${h}/.npm-global/bin`, `${h}/.volta/bin`, ...newest(`${h}/.nvm/versions/node`).map(d => `${d}/bin`)].map(d => join(d, id));
  return id === "claude" ? [...usual, `${h}/.claude/local/claude`, ...newest(`${h}/Library/Application Support/Claude/claude-code`).flatMap(v => [v, ...inside(v)]).map(d => `${d}/claude.app/Contents/MacOS/claude`)]
    : [...usual, `${h}/.codex/packages/standalone/current/bin/codex`, "/Applications/Codex.app/Contents/Resources/codex", "/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex"];
}
/** The agent's program. TACKBOARD_CLAUDE and TACKBOARD_CODEX name one, and then no other is looked for. */
export function programOf(id: AgentId): string | null {
  const said = process.env[`TACKBOARD_${id.toUpperCase()}`]; if (said) return said.includes("/") ? (existsSync(said) ? said : null) : Bun.which(said);
  return Bun.which(id) ?? places(id).find(existsSync) ?? null;
}
/** One that npm installed starts with Node, which is beside it. */
export const envFor = (program: string) => ({ ...process.env, PATH: [...new Set([dirname(program), ...(process.env.PATH ?? "").split(":"), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"])].filter(Boolean).join(":") });

/* ---- what they have in their settings ---- */
const claudeDir = () => process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
const claudeFile = () => (process.env.CLAUDE_CONFIG_DIR ? join(process.env.CLAUDE_CONFIG_DIR, ".claude.json") : join(homedir(), ".claude.json"));
const read = (file: string): string | null => { try { return readFileSync(file, "utf8"); } catch { return null; } };
/** The address an agent has for Tackboard, if it has one. */
function addressIn(id: AgentId): string | null {
  try {
    const said = id === "claude" ? JSON.parse(read(claudeFile()) ?? "{}").mcpServers?.[APP]?.url : (Bun.TOML.parse(read(join(process.env.CODEX_HOME || join(homedir(), ".codex"), "config.toml")) ?? "") as any).mcp_servers?.[APP]?.url;
    return typeof said === "string" ? said : null;
  } catch { return null; }
}
const HERE = /^(localhost|127\.0\.0\.1|\[::1\])$/;
/** The three plain names of this Mac are one place. */
export function samePlace(a: string, b: string): boolean {
  try { const [x, y] = [new URL(a), new URL(b)]; return x.port === y.port && x.protocol === y.protocol && (x.hostname === y.hostname || (HERE.test(x.hostname) && HERE.test(y.hostname))); } catch { return false; }
}
export const ADDRESS_FOR_AGENTS = `${ORIGIN}/mcp`;
export const agents = (): Known[] => (["claude", "codex"] as const).map(id => { const at = addressIn(id); return { id, name: NAMES[id], found: programOf(id) !== null, connected: at !== null && samePlace(at, ADDRESS_FOR_AGENTS) }; });

/* ---- the hook that gets your comments to Claude Code right away ---- */
/** The program carries the hook inside itself, where nothing else can run it, so it is put beside the designs. That place stays when the app moves. */
export const HOOK = PACKED ? join(HOME, "claude.sh") : join(import.meta.dir, "..", "hooks", "claude.sh");
export function putHook(): void { if (PACKED && read(HOOK) !== PACKED.hook) writeFileSync(HOOK, PACKED.hook, { mode: 0o600 }); }
type Hook = { matcher?: string; hooks: { type: string; command: string; [k: string]: unknown }[] };
export const claudeHooks = (): { hooks: Record<string, Hook[]> } => ({ hooks: {
  PostToolUse: [{ matcher: `mcp__${APP}__.*`, hooks: [{ type: "command", command: `TACKBOARD_URL=${ORIGIN} sh '${HOOK}'`, asyncRewake: true, timeout: 86400 }] }],
  SessionEnd: [{ hooks: [{ type: "command", command: `TACKBOARD_URL=${ORIGIN} sh '${HOOK}'` }] }],
} });
const ours = (h: any) => typeof h?.command === "string" && /^TACKBOARD_URL=\S+ sh '.*\/claude\.sh'$/.test(h.command);

/** Claude Code's settings with Tackboard's hooks, or without them. Everything else in them stays. Pure, so it is tested without a file. */
export function withHooks(text: string | null, want: boolean): string {
  const said = text?.trim() ? text : "{}"; let all: any; try { all = JSON.parse(said); } catch { all = null; }
  const fits = (x: unknown) => x === undefined || (typeof x === "object" && x !== null && !Array.isArray(x));
  if (!all || !fits(all) || !fits(all.hooks) || Object.values(all.hooks ?? {}).some(l => !Array.isArray(l))) throw new UserError("Claude Code’s settings file has a mistake in it, so nothing was changed. It is settings.json in the .claude folder.");
  const kept: Record<string, unknown[]> = {};
  for (const [on, list] of Object.entries<any[]>(all.hooks ?? {})) {
    const l = list.flatMap(m => { if (!Array.isArray(m?.hooks) || !m.hooks.some(ours)) return [m]; const hooks = m.hooks.filter((h: any) => !ours(h)); return hooks.length ? [{ ...m, hooks }] : []; });
    if (l.length || !list.length) kept[on] = l;
  }
  if (want) for (const [on, l] of Object.entries(claudeHooks().hooks)) kept[on] = [...(kept[on] ?? []), ...l];
  if (Object.keys(kept).length || (all.hooks && !Object.keys(all.hooks).length)) all.hooks = kept; else delete all.hooks;
  return JSON.stringify(all, null, /^([ \t]+)"/m.exec(said)?.[1] ?? 2) + (text === null || text.endsWith("\n") ? "\n" : "");
}
/** It is written beside the old one and takes its place whole. A link to a file elsewhere stays a link. */
function putHooks(want: boolean): void {
  const at = join(claudeDir(), "settings.json"), old = read(at); if (old === null) { if (!want) return; mkdirSync(claudeDir(), { recursive: true, mode: 0o700 }); }
  const next = withHooks(old, want); if (next === old) return;
  const file = old === null ? at : realpathSync(at), made = join(dirname(file), `.${basename(file)}.${process.pid}`);
  writeFileSync(made, next, { mode: 0o600 }); if (old !== null) chmodSync(made, statSync(file).mode & 0o777); renameSync(made, file);
}

/* ---- connect, and let go ---- */
async function ask(id: AgentId, ...args: string[]): Promise<void> {
  const program = programOf(id); if (!program) throw new UserError(`${NAMES[id]} isn’t on this Mac.`);
  const p = Bun.spawn([program, "mcp", ...args], { cwd: HOME, env: envFor(program), stdin: "ignore", stdout: "ignore", stderr: "pipe", timeout: 30_000 }), said = (await new Response(p.stderr).text()).trim();
  if ((await p.exited) !== 0) throw new UserError(`${NAMES[id]} didn’t accept that${said ? `: ${said.split("\n").pop()!.slice(0, 200)}` : "."}`);
}
const drop = (id: AgentId) => (id === "claude" ? ask(id, "remove", APP, "--scope", "user") : ask(id, "remove", APP));
/** Each agent's own command changes its settings, so they stay the way that agent wants them. */
export async function connect(id: AgentId): Promise<void> {
  if (id === "claude") withHooks(read(join(claudeDir(), "settings.json")), true); // A file with a mistake stops it here, before anything is changed.
  const at = addressIn(id);
  if (at !== ADDRESS_FOR_AGENTS) { if (at !== null) await drop(id); await (id === "claude" ? ask(id, "add", "--scope", "user", "--transport", "http", APP, ADDRESS_FOR_AGENTS) : ask(id, "add", APP, "--url", ADDRESS_FOR_AGENTS)); }
  if (id === "claude") { putHook(); putHooks(true); }
}
export async function disconnect(id: AgentId): Promise<void> {
  if (id === "claude") withHooks(read(join(claudeDir(), "settings.json")), false);
  if (addressIn(id) !== null) await drop(id);
  if (id === "claude") putHooks(false);
}
export const isAgent = (x: unknown): x is AgentId => x === "claude" || x === "codex";
