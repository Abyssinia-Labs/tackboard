/** Many agents drawing in a design somebody has open: bun bench/watched.ts <address> <project/design> [agents] [seconds]. Changes the design, so use a test copy. */
import { Agent } from "../test/helper";
const [, , at, ref, n = "60", s = "12"] = process.argv as string[], boards = ((await (await fetch(`${at}/api/design?ref=${ref}`)).json()) as any).boards.map((b: any) => b.slug) as string[], took: number[] = []; let bad = 0; const end = Date.now() + Number(s) * 1000;
await Promise.all(Array.from({ length: Number(n) }, async (_, i) => {
  const a = await new Agent(at!, "load").join(), board = `${ref}/${boards[i % boards.length]}`; const t = (await a.call("read", { board })).text; let rev = Number(/revision (\d+)/.exec(t)![1]); const el = /<(?:span|p|h1|h2|button)[^>]*data-id="(e\d+)"[^>]*>[^<]+</.exec(t)?.[1]; if (!el) return;
  while (Date.now() < end) { const q = performance.now(), r = await a.call("edit", { board, base: rev, edits: [{ el, style: { opacity: String(.9 + Math.random() / 10) } }] }); took.push(performance.now() - q); const m = /revision (\d+)/.exec(r.text); if (r.error || !m) { bad++; rev = Number(/revision (\d+)/.exec((await a.call("read", { board })).text)![1]); } else rev = Number(m[1]); await Bun.sleep(300 + Math.random() * 900); }
}));
took.sort((a, b) => a - b); console.log(`${took.length} edits, typical ${took[took.length >> 1]!.toFixed(1)} ms, slowest 1% ${took[Math.floor(took.length * .99)]!.toFixed(1)} ms, ${bad} refused`);
