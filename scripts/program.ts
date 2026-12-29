/** Makes Tackboard one program that needs nothing beside it: bun scripts/program.ts <file> [darwin-arm64]. The Mac app carries it. */
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { build } from "../src/screens";

const root = join(import.meta.dir, ".."), [, , to = "out/tackboard", target = `${process.platform}-${process.arch}`] = process.argv, out = resolve(to);
const work = mkdtempSync(join(root, "dist.program-")), page = join(work, "page");
try {
  const id = await build(true, page), files = readdirSync(page);
  // Everything the page is made of goes inside, and so does the hook. They have to be there before the rest is read.
  writeFileSync(join(work, "program.ts"), `${files.map((f, i) => `import f${i} from ${JSON.stringify(`./page/${f}`)} with { type: "file" };`).join("\n")}
import hook from "../hooks/claude.sh" with { type: "text" };
(globalThis as any).TACKBOARD_PACKED = { files: { ${files.map((f, i) => `${JSON.stringify(f)}: f${i}`).join(", ")} }, hook };
await (await import("../src/cli")).run();
`);
  mkdirSync(dirname(out), { recursive: true });
  const p = Bun.spawnSync([process.execPath, "build", "--compile", "--minify", `--target=bun-${target}`, join(work, "program.ts"), "--outfile", out], { cwd: work, stdout: "pipe", stderr: "pipe" });
  if (!p.success) throw new Error(p.stderr.toString() || p.stdout.toString());
  console.log(id);
} finally { rmSync(work, { recursive: true, force: true }); }
