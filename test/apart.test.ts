/** Everything a person and agents can do, at random, on Macs that hear from each other late, twice, in pieces or through a third. In the end all of them have the same. */
import { expect, test } from "bun:test";
import { Mac, carry, looks, loose, meet } from "./macs";
import { UserError } from "../src/config";

/** The same numbers for the same seed, so that what went wrong can be looked at again: SEED=… bun test test/apart.test.ts */
const dice = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
const WORDS = ["Rye", "Spelt", "Sourdough", "Bun", "Baguette", "Order", "Pay", "Pick up"], NAMES = ["Order page", "Checkout", "Opening hours"], BOARDS = ["Basket", "Pay", "Phone"];

async function act(m: Mac, r: () => number, agents: number[]): Promise<string> {
  const pick = <T>(xs: T[]): T | undefined => xs[Math.floor(r() * xs.length)], word = () => `${pick(WORDS)} ${Math.floor(r() * 100)}`, s = m.store, by = r() < 0.7 ? pick(agents)! : null, projects = s.all<any>("select * from project"), p = pick(projects), designs = s.all<any>("select * from design"), d = pick(designs), boards = d ? s.boards(d.id) : [], b = pick(boards);
  const comments = d ? s.comments(d.id) : [], c = pick(comments), element = (id: number) => pick(s.head(id).doc.nodes.filter(n => n.id))?.id;
  const what: [string, () => unknown][] = [
    ["design", () => m.design(pick(NAMES)!)], ["board", () => m.write(d, pick(BOARDS)!, `<main><h1>${word()}</h1><p>${word()}</p><button>${word()}</button></main>`, by)], ["board", () => m.write(d, pick(BOARDS)!, `<main><h1>${word()}</h1></main>`, by)],
    ...Array.from({ length: 6 }, () => ["edit", () => m.tx(s => { const el = element(b!.id)!; s.edit(d, b!, { base: s.head(b!.id).rev, edits: [r() < 0.5 ? { el, text: word() } : r() < 0.6 ? { el, after: `<p>${word()}</p>` } : r() < 0.5 ? { el, style: { color: `#${Math.floor(r() * 900 + 100)}` } } : { el, remove: true }] }, by); })] as [string, () => unknown]),
    ["stale edit", () => m.tx(s => s.edit(d, b!, { base: Math.max(1, s.head(b!.id).rev - 2), edits: [{ el: element(b!.id)!, text: word() }] }, by))],
    ["comment", () => m.tx(s => s.comment(d, b!, { el: element(b!.id)!, text: word(), to: pick(agents), state: pick(["note", "waiting"])! as any }))], ["comment", () => m.tx(s => s.comment(d, b!, { rect: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, text: word(), state: "note" } as any))],
    ["on many", () => m.tx(s => s.commentAll(d, boards.map(b => b.slug), { text: word(), to: pick(agents), state: "waiting" }))], ["to all", () => m.tx(s => s.sendReview(d, comments.filter(c => c.state === "waiting" && c.to_session).map(c => [c.id, c.to_session!])))],
    ["handed", () => m.tx(s => { for (const a of agents) s.handed(s.waitingFor(a)); })], ["answer", () => m.tx(s => s.answer(c!, c!.to_session ?? agents[0]!, { state: pick(["done", "question"])! as any, text: word() }))], ["keep", () => m.tx(s => s.keepResult(c!))], ["reply", () => m.tx(s => s.reply(c!, word()))], ["throw away", () => m.tx(s => s.editDraft(c!, { delete: true }))],
    ["choose", () => m.tx(s => s.choose(pick(s.openVariants(d.id))!.id, r() < 0.5))], ["undo", () => m.tx(s => s.undo({ id: pick(s.all<any>("select id from decision where undone is null"))!.id }))],
    ["close", () => m.tx(s => s.closeVersion(d, word()))], ["rename", () => m.tx(s => s.rename(`${s.get<any>("select slug from project where id=?", d.project_id).slug}/${d.slug}${r() < 0.6 && b ? `/${b.slug}` : ""}`, word()))], ["move", () => m.tx(s => { const to = pick(designs.filter(x => x.id !== d.id))!, slug = (id: number) => s.get<any>("select slug from project where id=?", id).slug; s.move(`${slug(d.project_id)}/${d.slug}/${b!.slug}`, { design: `${slug(to.project_id)}/${to.slug}` }); })],
    ["put away", () => m.tx(s => s.putAway(`${p.slug}/${d.slug}${r() < 0.7 && b ? `/${b.slug}` : ""}`, r() < 0.6))], ["seen", () => m.tx(s => s.markSeen(b!.id, b!.rev))], ["order", () => m.tx(s => s.order(d, boards.map(b => b.slug).sort(() => r() - 0.5)))], ["first", () => m.tx(s => s.lookFirst(d, b ? [{ board: b.slug, why: word() }] : []))], ["remove", () => m.tx(s => s.removeBoard(d, b!, by))],
    // A phone that didn't hear the answer gives the same comment to another Mac as well.
    ["from a phone", () => m.tx(s => { const once = `from a phone number ${pick([1, 2, 3, 4])}`; if (!b || s.get("select 1 from had_comment where once=?", once)) return; const to = pick(agents), c = s.comment(d, b, { rect: { x: 1, y: 1, w: 9, h: 9 }, text: once, to, state: "waiting" } as any); s.run("insert into had_comment(once,comment_id,words,at) values(?,?,?,?)", once, c.id, once, Date.now()); if (to && r() < 0.6) s.send([c.id]); })],
    ["only here", () => m.tx(() => { if (m.shared.on) m.shared.apart(p.id, r() < 0.5); })],
    ["build", () => m.tx(s => s.handOver(d, { boards: [b!.slug], to: pick(agents)!, note: word() } as any))],
  ];
  const [name, f] = pick(what)!; if (!p || (!d && name !== "design")) return ""; try { await f(); return name; } catch (e) { if (e instanceof UserError || e instanceof TypeError) return `(${name})`; throw e; }
}

const one = process.env.SEED, SEEDS = one ? [Number(one)] : Array.from({ length: Number(process.env.ROUNDS ?? 60) }, (_, i) => i + 1 + Number(process.env.FROM ?? 0)), GROUPS = 6;
for (let g = 0; g < (one ? 1 : GROUPS); g++) test(`Macs that were apart come to the same (${g + 1} of ${GROUPS})`, async () => {
  for (const seed of SEEDS.filter((_, i) => one || i % GROUPS === g)) {
    const r = dice(seed), macs = ["Studio", "Air", "Mini"].slice(0, seed % 3 === 0 ? 3 : 2).map(n => new Mac(n)), did: string[] = [];
    try {
      const agents = new Map<Mac, number[]>(); for (const m of macs) { agents.set(m, [(await m.agent("a")).id, (await m.agent("b", "codex")).id]); await m.repo(); for (let i = 0; i < 6; i++) did.push(await act(m, r, agents.get(m)!)); await m.begin(); } await meet(...macs);
      for (let round = 0; round < 6; round++) {
        for (const m of macs) for (let i = Math.floor(r() * 7); i > 0; i--) did.push(`${m.name}: ${await act(m, r, agents.get(m)!)}`);
        const [a, b] = [...macs].sort(() => r() - 0.5) as [Mac, Mac]; await carry(a, b, r() < 0.5 ? 1500 : 1e9); did.push(`${a.name} to ${b.name}`); if (r() < 0.4) await meet(...macs);
      }
      for (const m of macs) if (seed % 5) for (const { project_id } of m.store.all<any>("select project_id from only_on")) await m.tx(() => m.shared.apart(project_id, false)); if (!(seed % 5)) for (const m of macs) await m.tx(s => { for (const { id } of s.all<any>("select id from project")) { m.shared.apart(id, true); m.shared.apart(id, false); } });
      await meet(...macs); for (const m of macs) { expect(loose(m)).toEqual({ waits: [], dirty: [], temporary: [], comments: [] }); expect(m.store.db.query("pragma integrity_check").get()).toEqual({ integrity_check: "ok" }); expect(looks(m)).toEqual(looks(macs[0]!)); }
      const had = JSON.stringify(macs.map(m => m.shared.had)); await meet(...macs); expect(JSON.stringify(macs.map(m => m.shared.had))).toBe(had);
    } catch (e) { console.error(`SEED=${seed}`, one ? did.join(", ") : ""); if (one) for (const m of macs) for (const w of m.store.all<any>("select * from waits")) console.error(m.name, w.kind, w.gid, `[${w.why}]`, m.store.all<any>("select part, val, mac, n from part where gid=?", w.gid).map(p => `${p.part}=${p.val} (${p.mac} ${p.n})`).join("\n   "));
      /* what they wait for */ if (one) for (const w of macs.flatMap(m => m.store.all<any>("select p.val from waits w join part p on p.gid=w.gid and p.part in ('on','made') and w.kind in ('comment','rev')"))) { const v = JSON.parse(w.val); for (const g of [v.rev, v.board_id, v.design_id, ...(v.up ?? [])].filter(Boolean)) for (const m of macs) console.error("  WANTS", m.name, g, m.store.all<any>("select part, val, mac, n from part where gid=?", g).map(p => `${p.part}=${p.val} (${p.mac} ${p.n})`).join("; "), JSON.stringify(m.store.all("select kind, id from gid where gid=?", g))); } throw e; } finally { for (const m of macs) m.end(); }
  }
}, 100_000);
