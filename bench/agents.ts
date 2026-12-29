/** N agents in one process. Each opens the shared design, draws its own board, then reads and edits it. Prints what was acknowledged and how long it took. */
import { Agent } from "../test/helper";
const [, , at, dir, n, secs, think, tag, stopOnError] = process.argv as string[];
const css = "display:flex;padding:8px;color:#101214;background:#f5f6fa;border:1px solid #dfe2ea;line-height:1.5";
export const screen = (t: string) => `<main style="padding:40px"><h1>${t}</h1>${Array.from({ length: 80 }, (_, i) => `<div style="${css};border-radius:${i % 9}px"><span>Row ${i} ${"copy ".repeat(12)}</span><button style="padding:4px 12px">Open</button></div>`).join("")}</main>`;
const edits: number[] = [], reads: number[] = [], acked: string[] = []; let errors = 0, first = ""; const end = Date.now() + Number(secs) * 1000;
const timed = async <T>(into: number[], f: () => Promise<T>) => { const t = performance.now(), r = await f(); into.push(performance.now() - t); return r; };
await Promise.all(Array.from({ length: Number(n) }, async (_, k) => {
  const id = `${tag}-${k}`, ref = `load/shared/${id}`;
  try {
    await Bun.sleep(Math.random() * Number(think));
    const a = await new Agent(at!, k % 2 ? "claude-code" : "codex-mcp-client", k % 2 ? undefined : `t-${id}`).join();
    await a.call("open", { dir, design: "Shared", task: id });
    let r = await a.call("write", { design: "load/shared", board: id, html: screen(id) }); if (r.error) throw new Error(r.text);
    let base = 1;
    for (let i = 0; Date.now() < end; i++) {
      const word = `${id}-${i}`;
      r = await timed(edits, () => a.call("edit", { board: ref, base, edits: [{ el: `e${4 + (i % 70) * 3}`, append: `<i>${word}</i>` }], op: word }));
      if (r.error) throw new Error(r.text); base = Number(/revision (\d+)/.exec(r.text)![1]); acked.push(`${id} ${word}`);
      if (i % 4 === 0) await timed(reads, () => a.call("read", { board: ref }));
      if (Number(think)) await Bun.sleep(Number(think) * (0.5 + Math.random()));
    }
  } catch (e) { errors++; first ||= String(e); if (!stopOnError) await Bun.sleep(20); }
}));
console.log(JSON.stringify({ edits, reads, acked, errors, first }));
