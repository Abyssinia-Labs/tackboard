/** Fills a test copy with real boards: bun bench/seed.ts <service address> <repo folder> <design folder>... It only reads them. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { Agent } from "../test/helper";
const [, , at, repo, ...folders] = process.argv as string[]; const a = await new Agent(at!, "claude-code").join(); let ok = 0; const bad: string[] = [];
for (const f of folders) {
  const design = basename(f).replace(/-\d+$/, "").replace(/-/g, " ").replace(/^./, c => c.toUpperCase()), said = (await a.call("open", { dir: repo, design, task: "First boards" })).text, ref = /^(\S+),/.exec(said)![1]!;
  const c = existsSync(join(f, "canvas.json")) ? JSON.parse(readFileSync(join(f, "canvas.json"), "utf8")) : {}, raw = c.artboards ?? c.boards ?? {}, meta = new Map<string, any>((Array.isArray(raw) ? raw : Object.entries(raw).map(([file, x]) => ({ file, ...(x as object) }))).map((x: any) => [basename(x.file ?? x.path ?? x.src ?? x.id ?? ""), x]));
  const files = readdirSync(f).filter(x => x.endsWith(".dc.html")).sort((x, y) => { const p = (n: string) => { const m = meta.get(n); return m ? (m.y ?? 0) * 10 + (m.x ?? 0) : 1e9; }; return p(x) - p(y); });
  for (const file of files) {
    const h = readFileSync(join(f, file), "utf8"), m = meta.get(file) ?? {}, body = /<x-dc>([\s\S]*)<\/x-dc>/.exec(h)?.[1] ?? h, name = file.replace(".dc.html", "");
    const r = await a.call("write", { design: ref, board: name, name: (m.title ?? name.replace(/([a-z])([A-Z])/g, "$1 $2")), html: body.replace(/<\/?helmet>/g, ""), width: Math.round(m.w ?? m.width ?? 1200), height: Math.round(m.h ?? m.height ?? 800) });
    if (r.error) bad.push(`${basename(f)}/${file}: ${r.text}`); else ok++;
  }
}
console.log(`${ok} boards in, ${bad.length} refused`); console.log(bad.slice(0, 12).join("\n"));
