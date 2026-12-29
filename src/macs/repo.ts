/** What tells that two folders, each on its own Mac, are the same project. Only hashes of it are kept, and they never say more than "the same". */
import { basename } from "node:path";

const hash = (s: string) => new Bun.CryptoHasher("sha256").update(`tackboard/1 repository ${s}`).digest("base64url").slice(0, 32);
/** Where a repository is, whichever way it is written, and without who gets it from there. Null when it only means something on this Mac. */
export function placeOfOrigin(url: string): string | null {
  const s = url.trim(); let host: string, path: string; const long = /^([a-z][a-z0-9+.-]*):\/\/(?:[^/]*@)?(\[[^\]]+\]|[^/:]+)(?::\d*)?\/+([^?#]*)/i.exec(s);
  if (long) { if (/^file$/i.test(long[1]!)) return null; host = long[2]!; path = long[3]!; } else { const short = /^(?:[^@/\s]*@)?([^:/\s]+):(?!\/\/)([^?#]*)$/.exec(s); if (!short) return null; host = short[1]!; path = short[2]!; }
  host = host.toLowerCase().replace(/^ssh\.(github\.com)$/, "$1").replace(/^altssh\.(bitbucket\.org|gitlab\.com)$/, "$1"); path = path.replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "").toLowerCase();
  // A nickname from this Mac's ssh settings has no dot.
  return host.includes(".") && !/^(127\.|localhost$)/.test(host) && path ? `${host}/${path}` : null;
}
const git = async (key: string, ...args: string[]) => { const p = Bun.spawn(["git", `--git-dir=${key}`, ...args], { stdout: "pipe", stderr: "ignore", timeout: 3000, env: { ...process.env, GIT_DIR: undefined, GIT_WORK_TREE: undefined } }), out = await new Response(p.stdout).text(); return (await p.exited) === 0 ? out.trim() : ""; };
export type Repo = { origin: string | null; first: string | null };
/** `key` is what a project is kept by: the repository's own folder. Null when it isn't one. */
export async function repoOf(key: string): Promise<Repo | null> {
  if (!key.startsWith("/") || !(/\.git$|^\.bare$/.test(basename(key)))) return null;
  try { const [url, first] = await Promise.all([git(key, "config", "--get", "remote.origin.url"), git(key, "rev-list", "--max-parents=0", "HEAD")]), at = placeOfOrigin(url.split("\n")[0] ?? ""), one = first.split("\n").at(-1); return { origin: at && hash(at), first: one ? hash(one) : null }; } catch { return null; }
}
