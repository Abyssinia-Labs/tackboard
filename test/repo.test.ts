import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { look, placeOfOrigin, repoOf } from "../src/macs/repo";

test("a repository is the same however its address is written", () => {
  for (const url of ["git@example.com:bakery/loaf.git", "https://example.com/bakery/loaf", "https://robin:secret-token@example.com/bakery/loaf.git", "https://example.com:8443/bakery/loaf.git?token=abc", "ssh://git@example.com:22/bakery/loaf.git/", "ssh://git@EXAMPLE.com//Bakery/Loaf", "example.com:bakery/loaf", " git@example.com:/bakery/loaf.git\n"]) expect(placeOfOrigin(url), url).toBe("example.com/bakery/loaf");
  expect(placeOfOrigin("ssh://git@ssh.github.com:443/bakery/loaf.git")).toBe("github.com/bakery/loaf");
  // What only means something on one Mac is no address.
  for (const url of ["work:bakery/loaf.git", "git@work:bakery/loaf.git", "/Volumes/code/loaf.git", "file:///Volumes/code/loaf.git", "../loaf", "", "http://localhost:3000/loaf.git", "https://example.com/"]) expect(placeOfOrigin(url), url).toBeNull();
});
test("only hashes are kept, and a password never shows", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tackboard-repo-")), git = (...x: string[]) => Bun.spawnSync(["git", "-C", dir, "-c", "user.name=Loaf", "-c", "user.email=loaf@example.com", ...x]); git("init", "-q"); git("remote", "add", "origin", "https://robin:secret-token@example.com/bakery/loaf.git"); git("commit", "-q", "--allow-empty", "-m", "First");
  const r = await repoOf(join(dir, ".git")); expect(r!.origin).toMatch(/^[\w-]{32}$/); expect(r!.first).toMatch(/^[\w-]{32}$/); git("remote", "set-url", "origin", "git@example.com:bakery/loaf"); expect(await look(join(dir, ".git"))).toEqual(r!); expect(await repoOf(dir)).toBeNull(); rmSync(dir, { recursive: true, force: true });
});
