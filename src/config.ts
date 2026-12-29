import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { version } from "../package.json";

/** The name of the command, the MCP server, the address and the data folder. The tools stay canvas_…, because a canvas is what people and agents ask for. */
export const APP = "tackboard";
export const VERSION: string = version;
/** One program with everything inside: the page, and the hook for Claude Code. scripts/program.ts makes it. */
export const PACKED = (globalThis as { TACKBOARD_PACKED?: { files: Record<string, string>; hook: string } }).TACKBOARD_PACKED;
export const HOME = process.env.TACKBOARD_HOME ? resolve(process.env.TACKBOARD_HOME) : join(homedir(), "Library", "Application Support", "Tackboard");
const flag = process.argv.indexOf("--port");
export const PORT = Number((flag > 0 && process.argv[flag + 1]) || process.env.TACKBOARD_PORT || 4519);
export const DEV = process.argv.includes("--dev");
/** Where the service itself listens. */
export const LOCAL = `http://127.0.0.1:${PORT}`;
/** The running service leaves its address here, so the command line finds it behind a proxy such as Portmates. */
export const ADDRESS = join(HOME, "address");
const left = () => { try { const a = readFileSync(ADDRESS, "utf8").trim(); return /^http:\/\/[a-z0-9.-]+(:\d+)?$/.test(a) ? a : null; } catch { return null; } };
/** Where people and agents reach it. TACKBOARD_URL says so when that isn't the port it listens on. */
export const ORIGIN = process.env.TACKBOARD_URL?.replace(/\/+$/, "") || (flag > 0 || process.env.TACKBOARD_PORT || process.argv.includes("serve") ? LOCAL : left() ?? LOCAL);

/**
 * What a person opens: the same place, by name. Browsers take any name under .localhost as this Mac; programs use the plain address.
 * Plain localhost can be lent to another project, so nobody is sent there, also when TACKBOARD_URL names it. Another name is kept as it is.
 */
export function pageOf(origin: string): string {
  const u = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.exec(origin);
  return u ? `http://${APP}.localhost${u[1] ?? ""}` : origin;
}
export const PAGE = pageOf(ORIGIN);

/** Where phones connect, and the page they open. Only a relay on this Mac may do without https, for trying it out. */
export const GO = ((go: string) => { const u = URL.parse(go); return u && (u.protocol === "https:" || (u.protocol === "http:" && /^(localhost|127\.0\.0\.1|[a-z0-9.-]+\.localhost)$/.test(u.hostname))) ? u.origin : "https://go.tackboard.sh"; })(process.env.TACKBOARD_GO ?? "");

/** Something the caller can fix. Its message goes back to them as it is. */
export class UserError extends Error {}
/** What comes back from the archive needs another name first. */
export class NameTaken extends UserError {}
