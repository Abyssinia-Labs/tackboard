import { realpathSync, statSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { UserError } from "./config";

const known = new Map<string, { key: string; name: string; was?: string; at: number }>();

/**
 * Which project a folder belongs to. Every worktree of a repository shares one git folder, so they all
 * land in the same project; a folder outside git is its own project. `was` is the key a repository's folder
 * had before it was one, so that `git init` doesn't leave its designs behind.
 */
export async function projectOf(dir: string): Promise<{ key: string; name: string; was?: string; dir: string }> {
  if (!dir.startsWith("/")) throw new UserError(`"${dir}" isn't a full path. Give the absolute path of the folder you're working in.`);
  let real: string;
  try { real = realpathSync(resolve(dir)); if (!statSync(real).isDirectory()) real = dirname(real); }
  catch { throw new UserError(`There is no folder at ${dir}.`); }
  const hit = known.get(real);
  if (hit && Date.now() - hit.at < 60_000) return { ...hit, dir: real };
  const p = Bun.spawn(["git", "-C", real, "rev-parse", "--path-format=absolute", "--git-common-dir"], { stdout: "pipe", stderr: "ignore", env: { ...process.env, GIT_DIR: undefined, GIT_WORK_TREE: undefined } });
  const out = (await new Response(p.stdout).text()).trim();
  let key = real, name = basename(real), was: string | undefined;
  if ((await p.exited) === 0 && out) {
    key = realpathSync(out);
    if (basename(key) === ".git" || basename(key) === ".bare") was = dirname(key);
    name = was ? basename(was) : basename(key).replace(/\.git$/, "");
  }
  // A plain folder isn't remembered: it can become a repository at any moment.
  if (key !== real) known.set(real, { key, name, was, at: Date.now() });
  return { key, name, was, dir: real };
}
