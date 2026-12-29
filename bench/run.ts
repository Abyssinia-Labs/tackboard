/** bun bench/run.ts load | crowd | crash. Load needs the machine to itself; the other two don't.
 *  Many agents, one board shared by many, fifty pictures at once, and the power cut. About a minute. */
import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { Agent, Service } from "../test/helper";
import { index } from "../src/html";

type Out = { edits: number[]; reads: number[]; acked: string[]; errors: number; first: string };
const p = (a: number[], q: number) => +(a.sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))] ?? 0).toFixed(1);
async function agents(s: Service, dir: string, n: number, secs: number, think: number, tag: string, stop = false): Promise<Out> {
  const procs = 5, out = await Promise.all(Array.from({ length: procs }, async (_, i) => { const x = Bun.spawn([process.execPath, join(import.meta.dir, "agents.ts"), s.at, dir, String(Math.ceil(n / procs)), String(secs), String(think), `${tag}${i}`, ...(stop ? ["1"] : [])], { stdout: "pipe", stderr: "inherit" }); return JSON.parse(await new Response(x.stdout).text()) as Out; }));
  return { edits: out.flatMap(o => o.edits), reads: out.flatMap(o => o.reads), acked: out.flatMap(o => o.acked), errors: out.reduce((a, o) => a + o.errors, 0), first: out.find(o => o.first)?.first ?? "" };
}
/** Every acknowledged edit must be in the board's saved content. */
function lost(home: string, acked: string[]) {
  const db = new Database(join(home, "boards.db"), { readonly: true }), said = new Map<string, Set<string>>(); let gone = 0;
  for (const line of acked) {
    const [b, word] = line.split(" ") as [string, string]; let have = said.get(b);
    if (!have) { const r = db.query("select body from blob where hash=(select r.hash from rev r join board b on b.id=r.board_id where b.slug=? order by r.rev desc limit 1)").get(b) as { body: Uint8Array<ArrayBuffer> } | null, h = r ? new TextDecoder().decode(Bun.gunzipSync(r.body)) : ""; index(h, 1); have = new Set([...h.matchAll(/>([^<>]+)<\/i>/g)].map(m => m[1]!)); said.set(b, have); }
    if (!have.has(word)) gone++;
  }
  const ok = (db.query("pragma integrity_check").get() as { integrity_check: string }).integrity_check; db.close(); return { gone, ok };
}
const part = process.argv[2] ?? "all", does = (x: string) => part === "all" || part === x;
const s = await Service.start(), dir = join(s.home, "load"); mkdirSync(dir);

// A person watching: how long after a save does an open page hear about it?
const heard: number[] = []; void (async () => { const r = await fetch(`${s.at}/events`), d = new TextDecoder(); let n = 0; try { for await (const c of r.body as any) { n += d.decode(c).length; heard.push(n); } } catch {} })();
let total: string[] = [];
if (does("load")) {
for (const n of [10, 100, 300]) { const o = await agents(s, dir, n, 6, 1500, `a${n}x`); total = total.concat(o.acked); const h = await s.health(); console.log(`${String(n).padStart(3)} agents working   edit typical ${p(o.edits, .5)} ms, slowest 1% ${p(o.edits, .99)} ms · read slowest 1% ${p(o.reads, .99)} ms · ${o.edits.length} edits, ${o.errors} errors ${o.first} · ${h.memory} MB`); }
{ const o = await agents(s, dir, 100, 5, 0, "flat"); total = total.concat(o.acked); console.log(`100 agents, no pause    ${Math.round(o.edits.length / 5)} edits a second, slowest 1% ${p(o.edits, .99)} ms, ${o.errors} errors ${o.first}`); }
console.log(`after all that         ${lost(s.home, total).gone} of ${total.length} saved edits missing`);
}

if (does("crowd")) { // Forty agents on one board: forty different elements, then all on the same one.
  const as = await Promise.all(Array.from({ length: 40 }, async () => { const a = await new Agent(s.at).join(); await a.call("open", { dir, design: "One" }); return a; }));
  await as[0]!.call("write", { design: "load/one", board: "b", html: `<main>${Array.from({ length: 40 }, (_, i) => `<p data-id="p${i}">x</p>`).join("")}</main>` });
  await Promise.all(as.map(async (a, i) => { let base = 1; for (let k = 0; k < 20; k++) { const r = await a.call("edit", { board: "load/one/b", base, edits: [{ el: `p${i}`, text: `a${i} k${k}` }] }); base = Number(/revision (\d+)/.exec(r.text)![1]); } }));
  const t = (await as[0]!.call("read", { board: "load/one/b" })).text, base = Number(/revision (\d+)/.exec(t)![1]);
  const same = await Promise.all(as.map((a, i) => a.call("edit", { board: "load/one/b", base, edits: [{ el: "p0", text: `mine ${i}` }] })));
  console.log(`40 agents, one board    different elements: ${as.filter((_, i) => t.includes(`>a${i} k19<`)).length} of 40 final edits there · same element: ${same.filter(r => r.text.startsWith("Saved")).length} saved, ${same.filter(r => r.text.includes("kept beside")).length} kept for the person`);
}
if (does("crowd")) { // Fifty agents want to see their boards at once.
  await agents(s, dir, 50, 1, 500, "pic"); const a = await new Agent(s.at).join(), t = performance.now(), refs = Array.from({ length: 50 }, (_, i) => `load/shared/pic${i % 5}-${Math.floor(i / 5)}`);
  const edit = [] as number[]; let on = true; const busy = (async () => { await a.call("write", { design: "load/shared", board: "side", html: "<p>x</p>" }); let base = 1; while (on) { const q = performance.now(); const r = await a.call("edit", { board: "load/shared/side", base, edits: [{ el: "e1", text: String(q) }] }); base = Number(/revision (\d+)/.exec(r.text)![1]); edit.push(performance.now() - q); await Bun.sleep(20); } })();
  const pics = await Promise.all(refs.map(r => a.call("look", { board: r }))); on = false; await busy; const h = await s.health();
  console.log(`50 pictures at once     ${pics.filter(x => x.image).length} drawn in ${((performance.now() - t) / 1000).toFixed(1)} s, at most ${h.pictures.most} at a time · edits meanwhile, slowest 1% ${p(edit, .99)} ms`);
}
if (does("crash")) for (let k = 1; k <= 5; k++) { // Killed in the middle of saving, with no chance to tidy up.
  const run = agents(s, dir, 60, 3, 0, `k${k}x`, true); await Bun.sleep(1300 + 250 * k); await s.kill(9); const o = await run, l = lost(s.home, o.acked), up = await s.up();
  console.log(`killed while saving ${k}   ${o.acked.length} saved edits, ${l.gone} lost, file ${l.ok}, back in ${Math.round(up)} ms`);
}
await s.end(); process.exit(0);
