/**
 * Whatever people and agents do on some Macs, and in whatever order it gets from one to another: in the end all of them show the
 * same, nothing is lost, and no agent ever got to something else than it meant.
 *
 * TOGETHER=<first>-<last> tries other orders than the few that always run. A failure names its order, so it can be tried again.
 */
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { UserError } from "../src/config";
import { type Comment, TwoOf } from "../src/store";
import { Mac, looks, loose } from "./macs";

setDefaultTimeout(process.env.TOGETHER ? 900_000 : 120_000);
let macs: Mac[] = []; afterEach(() => { for (const m of macs) try { m.end(); } catch {} macs = []; });
const NONE = { waits: [], dirty: [], temporary: [], comments: [] }, NAMES = ["Studio", "Air", "Mini", "Pro"];
/** The same numbers for the same seed. */
const dice = (seed: number) => { let s = seed * 2654435761 >>> 0; return (n: number) => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; }; };

/** Where two of the same shape are not the same. */
const differs = (a: any, b: any, at = ""): string[] => (a && b && typeof a === "object" && typeof b === "object" ? [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(k => differs(a[k], b[k], `${at}/${a[k]?.slug ?? b[k]?.slug ?? k}`)) : a === b ? [] : [`${at}: ${JSON.stringify(a)} | ${JSON.stringify(b)}`]);
/** By a clock and with names of its own, so an order is the same each time. */
async function life(...x: Parameters<typeof lives>) { const now = Date.now, id = crypto.randomUUID; let t = 1.8e12, n = 0; Date.now = () => (t += 1); crypto.randomUUID = () => `${++n}-0-0-0-0`; try { await lives(...x); } finally { Date.now = now; crypto.randomUUID = id; } }
/** One order of events. `back`: a Mac is also set back to a copy of itself, which may lose what nobody else had. */
async function lives(seed: number, count: number, steps: number, back: boolean) {
  const roll = dice(seed), pick = <T>(xs: T[]): T | undefined => xs[roll(xs.length || 1)], log: string[] = []; let n = 0, ids = 0, on = true; const word = () => `w${seed}x${++n}`;
  const ms: Mac[] = NAMES.slice(0, count).map(name => new Mac(name)), begin = async () => { for (const m of ms) await m.tx(() => m.shared.begin(`${m.name}-${++ids}`, `-${m.name[0]!.toLowerCase()}${ids}`)); on = true; }; macs.push(...ms);
  // What has to be there in the end.
  const closed = new Map<string, string>(), said = new Map<string, { done: boolean }>(), gone = new Set<string>(), given = new Map</** The comment, by when it was written. */ number, Set<string>>(); type Knows = { m: string; by: number; ref: string; gid: string }; let knows: Knows[] = [];
  const copies = new Map<Mac, { dir: string }>(); /** Set back, and hasn't talked to another one since. To disconnect it now isn't covered: what it did since then stays on it alone. */ let alone: Mac | null = null;
  const project = (m: Mac) => pick(m.store.projects()), design = (m: Mac) => pick(m.store.projects().flatMap(p => m.store.designs(p.id).map(d => ({ d, ref: `${p.slug}/${d.slug}` })))), board = (m: Mac) => { const x = design(m), b = x && pick(m.store.boards(x.d.id)); return b && { ...x, b, at: `${x.ref}/${b.slug}` }; };
  const some = (m: Mac, b: number) => { const { doc } = m.store.head(b); return pick(doc.nodes.filter(n => n.id && /^<(h1|p|i)/.test(doc.html.slice(n.start, n.start + 3))))?.id ?? undefined; };
  const agent = (m: Mac) => pick(m.store.all<{ id: number }>("select id from session where id not in (select session_id from afar)"))?.id, anyone = (m: Mac) => pick(m.store.all<{ id: number }>("select id from session"))?.id;
  const over = (text?: string) => { const x = text && said.get(text); if (x) x.done = true; };
  const gid = (m: Mac, kind: string, id: number) => { const g = m.store.get<{ gid: string }>("select gid from gid where kind=? and id=?", kind, String(id))?.gid; return g ? m.shared.is(g) : null; };
  /** What it reads it knows by that address, until it hears otherwise. */
  const learns = async (m: Mac, by: number, ref: string, id: number) => { for (let more = true; more; ) { more = false; try { m.store.resolve(ref, by); } catch (e) { if (!(e instanceof TwoOf)) throw e; await m.tx(s => s.heard(e)); more = true; } } if (on) { const g = gid(m, "board", id); if (g) { knows = knows.filter(k => !(k.m === m.name && k.by === by && k.ref === ref)); knows.push({ m: m.name, by, ref, gid: g }); } } };
  const check = async (m: Mac) => {
    if (!on) return; for (const k of knows.filter(k => k.m === m.name)) { if (!m.store.get("select 1 from session where id=?", k.by)) { knows.splice(knows.indexOf(k), 1); continue; } const its = m.shared.numberOf("board", k.gid); if (its !== null && m.store.head(its).hash === null) { knows.splice(knows.indexOf(k), 1); continue; } // It was taken off, so its address is free.
      try { const r = m.store.resolve(k.ref, k.by), g = gid(m, "board", r.board!.id); if (g !== m.shared.is(k.gid) && m.store.get("select 1 from gid where gid=?", m.shared.is(k.gid))) throw new Error(`An agent on ${m.name} said ${k.ref} and got to another board.`); } catch (e) { if (e instanceof TwoOf) { await m.tx(s => s.heard(e)); knows = knows.filter(x => !(x.m === k.m && x.by === k.by && x.ref.startsWith(e.ref))); } else if (!(e instanceof UserError)) throw e; } }
  };
  const does: [number, string, (m: Mac) => Promise<unknown>][] = [
    [3, "draws", async m => { const names = ["Pay", "Basket", "Map"], by = agent(m), x = design(m); if (!x || !by) return; const name = pick(names)!, b = m.store.boards(x.d.id).find(b => b.slug === name.toLowerCase()); await m.tx(s => { s.visit(x.d.id, by); return s.write(x.d, { board: name, html: `<main><h1>${word()}</h1><p>${word()}</p><i>${word()}</i></main>`, ...(b && { base: b.rev }) }, by); }); await learns(m, by, `${x.ref}/${name.toLowerCase()}`, m.store.boards(x.d.id).find(b => b.slug === name.toLowerCase())!.id); }],
    [5, "edits", async m => { const x = board(m), by = agent(m); if (!x || !by) return; const e = some(m, x.b.id); if (!e) return; await m.tx(s => { s.visit(x.d.id, by); const r = s.edit(x.d, x.b, { base: x.b.rev, edits: [{ el: e, text: word() }] }, by); return r; }); await learns(m, by, x.at, x.b.id); }],
    [2, "starts a design", async m => { const p = project(m), name = pick(["Order", "Menu", "Ship"])!; if (p) await m.tx(s => s.design(p.id, name)); }],
    [1, "starts a project", async m => { const name = pick(["Loaf", "Cafe"])!, dir = pick(["one", "two"])!; await m.tx(s => { const p = s.project(`/${m.name}/${dir}/${name}`, name); if (roll(2)) s.run("insert or replace into repo values(?,?,null)", p.id, `${name} ${roll(2) ? "" : m.name}`); }); }],
    [4, "notes", async m => { const x = board(m), text = word(); if (!x) return; await m.tx(s => s.comment(x.d, x.b, { el: some(m, x.b.id), text, state: "note" })); said.set(text, { done: false }); }],
    [3, "changes a note", async m => { const c = pick(m.store.all<Comment>("select * from comment where state='note'")), was = c ? m.store.messages(c.id).map(x => x.text) : []; if (!c) return; const text = word(); await m.tx(s => s.editDraft(c, { text })); const now = m.store.messages(c.id).map(x => x.text); for (const t of was) if (!now.includes(t)) over(t); if (now.includes(text)) said.set(text, { done: false }); }],
    [2, "deletes a note", async m => { const c = pick(m.store.all<Comment>("select * from comment where state='note'")); if (!c) return; const g = gid(m, "comment", c.id); for (const x of m.store.messages(c.id)) over(x.text); if (g) gone.add(g); await m.tx(s => s.editDraft(c, { delete: true })); }],
    [2, "undoes", async m => { const x = design(m); if (x) await m.tx(s => s.undo({ design: x.d.id })); }],
    [3, "closes a version", async m => { const x = design(m); if (!x) return; const bs = m.store.boards(x.d.id), name = word(); await m.tx(s => s.closeVersion(x.d, name)); closed.set(name, bs.map(b => b.hash).sort().join()); }],
    [1, "goes on from a version", async m => { const x = design(m), v = x && pick(m.store.versions(x.d.id).filter(v => v.closed_at !== null)); if (x && v) { await m.tx(s => s.goOnFrom(x.d, v.n)); knows = knows.filter(k => k.m !== m.name || !k.ref.startsWith(`${x.ref}/`)); /* What was moved away since is there again, with its address. */ } }],
    [2, "moves a board", async m => { const x = board(m), to = design(m); if (x && to) await m.tx(s => s.move(x.at, { design: to.ref })); }],
    [1, "renames", async m => { const x = board(m); if (x) await m.tx(s => s.rename(roll(2) ? x.at : x.ref, word())); }],
    [1, "archives", async m => { const x = board(m); if (x) await m.tx(s => s.putAway(roll(3) ? x.at : x.ref, true)); }],
    [2, "reads", async m => { const x = board(m), by = agent(m); if (x && by) await learns(m, by, x.at, x.b.id); }],
    [2, "changes what was sent", async m => { const c = pick(m.store.all<Comment>("select * from comment where state='sent' and handed_at is null and undo_to is null and withdrawn is null")), was = c ? m.store.messages(c.id).map(x => x.text) : []; if (!c) return; const text = word(); await m.tx(s => s.editDraft(c, { text })); const now = m.store.messages(c.id).map(x => x.text); for (const t of was) if (!now.includes(t)) over(t); said.set(text, { done: false }); }],
    [1, "sends", async m => { const x = board(m), to = anyone(m), text = word(); if (x && to) { await m.tx(s => { const c = s.comment(x.d, x.b, { el: some(m, x.b.id), text, state: "waiting", to }); return s.sendReview(x.d, [[c.id, to]]); }); said.set(text, { done: false }); } }],
    [2, "answers", async m => { const by = agent(m), c = by && pick(m.store.waitingFor(by)); if (!by || !c) return; for (const t of m.store.waitingFor(by)) { const has = given.get(t.at) ?? new Set(); for (const x of m.store.messages(t.id)) { has.add(x.text); const w = said.get(x.text); if (w) w.done = false; } given.set(t.at, has); } await m.tx(s => s.handed(s.waitingFor(by))); const now = m.store.get<Comment>("select * from comment where id=?", c.id)!, text = word(); await m.tx(s => s.answer(now, by, { state: roll(2) ? "done" : "question", text })); said.set(text, { done: false }); }],
    [2, "hands over a design", async m => { const x = design(m), to = anyone(m); if (x && to) await m.tx(s => s.handOver(x.d, { boards: s.boards(x.d.id).filter(() => roll(3)).map(b => b.slug), to, note: roll(2) ? word() : "" })); }],
    [1, "takes a build back", async m => { const x = design(m); if (x) await m.tx(s => s.callOff(x.d)); }],
    [3, "builds a page", async m => { const by = agent(m), t = by && pick(m.store.toBuild(by)); if (!by || !t) return; const x = m.store.projects().flatMap(p => m.store.designs(p.id)).flatMap(d => m.store.boards(d.id).map(b => ({ d, b }))).find(x => x.b.id === t.board_id); await m.tx(s => s.gotPages([t], true)); if (x && roll(4)) await m.tx(s => s.built(x.d, x.b, by, roll(3) ? { state: "built", text: word(), picture: { image: `${"a".repeat(40)}.png`, w: 400, h: 300 } } : { state: "question", text: word() })); }],
    [1, "answers about a page", async m => { const x = board(m); if (x) await m.tx(s => s.answerPage(x.b, word())); }],
    [1, "keeps a page", async m => { const x = board(m); if (x) await m.tx(s => s.keepPage(x.d, x.b)); }],
    [1, "is done with a design", async m => { const x = design(m); if (x) await m.tx(s => s.finish(x.d, roll(4) > 0)); }],
    [1, "has a new agent", async m => { await m.tx(s => s.session("claude", roll(2) ? `x${word()}` : null, "/work", word())); }],
    [1, "hears an agent's lasting ID", async m => { const x = m.store.get<{ id: number }>("select id from session where ext_id is null and id not in (select session_id from afar) order by id desc limit 1"), y = m.store.get<{ ext_id: string }>("select ext_id from session where ext_id is not null and id not in (select session_id from afar) limit 1"); if (x) { const to = await m.tx(s => s.bindSession(x.id, roll(2) && y ? y.ext_id : `x${word()}`)); for (const k of knows) if (k.m === m.name && k.by === x.id) k.by = to; } }],
    [1, "starts again", async m => { if (on) await m.tx(() => m.shared.awake()); }],
    [1, "says two projects are one", async m => { const [a, b] = m.store.projects(); if (on && a && b && !roll(3)) await m.tx(() => m.shared.isSame(a.id, b.id)); }],
  ];
  /** As two of them do when a line opens, and then some of what one has. */
  const talk = async (x: Mac, y: Mac, all = false) => {
    for (const [a, b] of [[x, y], [y, x]] as const) { const me = a.shared.me.id, theirs = b.shared.had[me] ?? 0, mine = a.shared.had[me] ?? 0, fork = a.shared.fork(theirs, b.shared.eras(me)); if (fork !== null || theirs > mine) await a.tx(() => a.shared.renew(`${a.name}-${++ids}`, fork ?? mine)); }
    for (const [a, b] of [[x, y], [y, x]] as const) for (const mac of Object.keys(a.shared.had)) { if (mac === b.shared.me.id || (!all && roll(2))) continue; const size = all || back /* A Mac that is set back while half of what it had to say is out isn't covered: what a later half replaced is missing then. */ ? 1e9 : pick([1, 2000, 1e9])!, x = a.shared.since(mac, b.shared.had[mac] ?? 0, size); if (!x) continue; const wire = JSON.parse(JSON.stringify(x)) as typeof x; await b.tx(s => { for (const p of wire.parts) if (p.part === "made" && (p.kind === "rev" || p.kind === "variant")) { const h = JSON.parse(p.val).hash; if (h && !s.get("select 1 from blob where hash=?", h)) s.putBlob(a.store.blob(h)); } b.shared.take(wire); }); await check(b); }
  };
  const level = async () => { for (let i = 0; i < 12; i++) { const was = JSON.stringify(ms.map(m => m.shared.had)); for (const a of ms) for (const b of ms) if (a !== b) await talk(a, b, true); if (JSON.stringify(ms.map(m => m.shared.had)) === was) return; } throw new Error("They never come to an end."); };
  const same = (when: string) => { for (const m of ms) { const { waits, ...rest } = loose(m); expect({ waits: waits.filter((w: any) => !back || w.why) /* Of a copy that was set back, a half may be out already that nobody has the rest of. */, ...rest }, `${when}: ${m.name}`).toEqual(NONE); const d = differs(looks(m), looks(ms[0]!)); if (d.length) throw new Error(`${when}, ${m.name} and ${ms[0]!.name} differ:\n${d.slice(0, 8).join("\n")}`); } };
  const sum = does.reduce((n, d) => n + d[0], 0);
  try {
    for (const m of ms) { await m.repo("Loaf", roll(4) ? "loaf" : m.name); await m.agent(); await m.tx(s => { const d = s.design(s.projects()[0]!.id, "Order"); s.write(d, { board: "Pay", html: `<main><h1>${word()}</h1><p>${word()}</p></main>` }, 1); s.visit(d.id, 1); }); } const early = roll(3) * 4; let apart = early; on = false; if (!early) await begin();
    for (let i = 0; i < steps; i++) {
      const what = roll(100), m = pick(ms)!; if (!on && --apart <= 0) { log.push("they are connected"); await begin(); for (const x of ms) copies.delete(x); knows = []; }
      if (on && what < 30) { const y = pick(ms.filter(x => x !== m))!; log.push(`${m.name} and ${y.name} talk`); if (alone === m || alone === y) alone = null; await talk(m, y); continue; }
      if (on && what < 32) { log.push("all are level"); alone = null; await level(); same(`after ${i} steps`); continue; }
      if (on && what < 34 && !alone) { log.push("they are disconnected"); for (const x of ms) await x.tx(() => x.shared.end()); on = false; apart = 3 + roll(8); knows = []; continue; }
      if (on && back && what < 37 && !copies.size) { log.push(`${m.name} is copied`); const dir = mkdtempSync(join(tmpdir(), "tackboard-mac-")); m.store.db.query("vacuum into ?").run(join(dir, "boards.db")); copies.set(m, { dir }); continue; }
      if (on && back && what < 40 && copies.has(m)) { log.push(`${m.name} is set back`); const r = new Mac(m.name, copies.get(m)!.dir); copies.delete(m); ms[ms.indexOf(m)] = r; alone = r; macs.push(r); await r.tx(() => { r.shared.awake(); r.shared.learn(); }); knows = knows.filter(k => k.m !== m.name); continue; }
      let at = roll(sum), d = does[0]!; for (const x of does) { if (at < x[0]) { d = x; break; } at -= x[0]; } log.push(`${m.name} ${d[1]}`); try { await d[2](m); } catch (e) { if (!(e instanceof UserError)) throw e; log.push(`  no: ${e.message.slice(0, 60)}`); }
    }
    if (!on) await begin(); log.push("the end"); await level(); same("at the end"); if (back) return;
    for (const m of ms) {
      // Whatever the person said about a comment that isn't waiting to go out, its agent was given.
      for (const c of m.store.all<Comment>("select * from comment where state in ('working','asked','done') and withdrawn is null")) { const has = given.get(c.at); for (const x of m.store.messages(c.id)) if (x.who === "you" && !has?.has(x.text)) throw new Error(`Nobody was given ${x.text} on ${m.name}, and it is ${c.state}.`); }
      const vs = new Map(m.store.all<{ design_id: number; n: number; name: string }>("select design_id, n, name from version where closed_at is not null").map(v => [v.name, m.store.boards(v.design_id, v.n).map(b => b.hash).sort().join()])); for (const [name, held] of closed) expect(vs.get(name), `version ${name} on ${m.name}`).toBe(held);
      const texts = m.store.all<{ text: string }>("select text from msg").map(x => x.text), has = new Set(texts); for (const [text, x] of said) { if (!x.done && !has.has(text)) { const lost = m.store.get<{ gid: string }>("select gid from part where kind='msg' and part='text' and val=?", JSON.stringify(text)), of = lost && m.shared.val(lost.gid, "made")?.comment; if (!of || m.shared.val(m.shared.is(of), "gone") !== true) throw new Error(`${text} is lost on ${m.name}.`); } if (texts.filter(t => t === text).length > 1) throw new Error(`${text} is there twice on ${m.name}.`); }
    }
  } catch (e) { throw new Error(`Order ${seed} with ${count} Macs${back ? ", one of them set back to a copy" : ""}: ${e instanceof Error ? e.message : e}\n${e instanceof Error ? e.stack?.split("\n").filter(l => /\((?:.*\/)?(src|test)\//.test(l) || l.includes("/src/")).slice(0, 6).join("\n") : ""}\n${log.join("\n")}`); }
}

const [from, to] = (process.env.TOGETHER ?? "1-12").split("-").map(Number) as [number, number];
for (const [count, back] of [[2, false], [2, true], [3, false], [4, false]] as const)
  test(`${count} Macs come to the same in any order${back ? ", also when one is set back to a copy" : ""}`, async () => { const wrong: string[] = []; for (let seed = from; seed <= to; seed++) { try { await life(seed, count, process.env.STEPS ? Number(process.env.STEPS) : 60, back); } catch (e) { wrong.push((e as Error).message); } for (const m of macs) try { m.end(); } catch {} macs = []; } if (wrong.length) throw new Error(`${wrong.length} of ${to - from + 1} orders went wrong. The first:\n${wrong[0]}\n\nThe others:\n${wrong.slice(1, 12).map(w => w.split("\n").slice(0, 4).join("\n").slice(0, 900)).join("\n")}`); });
