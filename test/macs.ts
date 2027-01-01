/** Macs for tests, as far as what they remember goes: a store each, and somebody who carries what they say from one to the other. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Claims } from "../src/macs/claims";
import type { Macs } from "../src/macs/macs";
import { type Batch, Shared } from "../src/macs/shared";
import { type Design, type Session, Store, TwoOf } from "../src/store";
import { type Ctx, TOOLS } from "../src/tools";

export class Mac {
  store: Store; shared: Shared; /** Added to its clock. */
  constructor(readonly name: string, readonly dir = mkdtempSync(join(tmpdir(), "tackboard-mac-"))) { this.store = new Store(dir); this.shared = new Shared(this.store, name); this.store.onEvents(() => { this.spoken = true; }); /* What is due already is brought when it starts. */ this.due = this.dues(); }
  /** Each time by a new ID, as it is there. */ private begun = 0;
  begin = (tail = `-${this.name.slice(0, 2).toLowerCase()}`) => this.store.tx(() => this.shared.begin(`id-${this.name}${this.begun++ || ""}`, tail));
  tx = async <T>(f: (s: Store) => T) => { const r = await this.store.tx(() => f(this.store)); this.isBrought(); return r; };
  private spoken = false; private due = new Set<string>();
  private dues() { return new Set(this.store.all<{ id: number }>("select id from session where id not in (select session_id from afar)").flatMap(({ id }) => this.store.waitingFor(id).filter(c => c.handed_at === null).map(c => `${c.id} ${id}`).concat(this.store.toBuild(id).filter(p => p.handed_at === null).map(p => `page ${p.board_id} ${id}`)))); }
  /** What becomes due for an agent here is brought to it at the next event, which has to come with it. Otherwise it would lie there until the agent asks by itself. */
  private isBrought() {
    const short = this.store.areShort?.(); for (const { id } of this.store.all<{ id: number }>("select id from comment")) if (short && short(id) !== this.store.isShort!(id)) throw new Error(`${this.name}: whether all of comment ${id} is here depends on how that is asked`);
    const now = this.dues();
    for (const x of now) if (!this.due.has(x) && !this.spoken) throw new Error(`On ${this.name} something became due, and nobody brings it to its agent.`); this.due = now; this.spoken = false;
  }
  design = (name: string, project = "Loaf") => this.tx(s => s.design(s.project(`/${this.name}/${project}`, project).id, name));
  /** Same repository on every Mac, unless it is said otherwise. */
  repo = (project = "Loaf", origin: string | null = `origin of ${project}`) => this.tx(s => { const p = s.project(`/${this.name}/${project}`, project); s.run("insert or replace into repo values(?,?,null)", p.id, origin); return p; });
  agent = (name = "a", harness = "claude") => this.tx(s => s.session(harness, `${this.name}-${name}`, `/work/${name}`, `Task ${name}`));
  at = (ref: string) => this.store.resolve(ref);
  html = (ref: string) => this.store.head(this.at(ref).board!.id).doc.html;
  write = (d: Design, board: string, html: string, session: number | null = null) => this.tx(s => { const b = s.boards(d.id).find(b => b.slug === board.toLowerCase()); return s.write(d, { board, html, ...(b && { base: b.rev }) }, session); });
  edit = (ref: string, edits: any[], session: number | null = null) => this.tx(s => { const { design, board } = s.resolve(ref); return s.edit(design, board!, { base: s.head(board!.id).rev, edits }, session); });
  end() { this.store.close(); rmSync(this.dir, { recursive: true, force: true }); }
}
/** The relay, as far as claims go: it gives each to the first who asks, while it can be reached. */
export const claims = (ms: Mac[]) => { const gave = new Map<string, string>(), off = new Set<Mac>(), told: string[] = []; return { off, told, of: (m: Mac) => new Claims({ store: m.store, shared: m.shared, me: m.name, links: new Map(), circle: { any: true, get: (id: string) => ms.find(x => x.name === id) ?? null, all: () => ms.filter(x => x !== m).map(x => ({ self: x.shared.me.id, had: x.shared.had })) }, get ready() { return !off.has(m); }, ask: async ({ key }: { key: string }) => { if (off.has(m)) return null; if (!gave.has(key)) gave.set(key, m.name); return { t: "claimed", who: gave.get(key) }; }, afar: (s: number | null) => s !== null && !!m.store.get("select 1 from afar where session_id=?", s), told: (id: string) => told.push(id), news() {}, host: { takes: () => true, again: () => {} } } as unknown as Macs) }; };
/** An agent on this Mac uses one of its tools, as it does over MCP. `may`: what is asked before something is handed over. */
export async function uses(m: Mac, by: number, tool: string, args: Record<string, unknown>, may: Ctx["deliver"]["may"] = async (cs, ps) => [cs, ps]): Promise<string> {
  const session = m.store.get<Session>("select * from session where id=?", by)!, run = TOOLS.find(t => t.name === `canvas_${tool}`)!.run, quiet = { may, early: () => false, reminder: () => "", passed: () => "", wait: async () => null } as unknown as Ctx["deliver"];
  try { return (await run(args, { store: m.store, session, deliver: quiet, images: { take: async (html: string) => html, edits: async (e: unknown) => e } } as unknown as Ctx)).text; } catch (e) { if (e instanceof TwoOf) await m.tx(s => s.heard(e)); throw e; }
}
const bodies = (b: Batch) => b.parts.flatMap(p => (p.part === "made" && (p.kind === "rev" || p.kind === "variant") ? [JSON.parse(p.val).hash as string | null] : [])).filter(h => h !== null);
/** Brings one everything that the other has and it doesn't. `size`: how much at a time. `each`: after every piece. */
export async function carry(from: Mac, to: Mac, size = 1e9, each: () => unknown = () => {}) {
  for (const mac of Object.keys(from.shared.had)) for (let b; mac !== to.shared.me.id && (b = from.shared.since(mac, to.shared.had[mac] ?? 0, size)); ) { const wire = JSON.parse(JSON.stringify(b)) as Batch; await to.tx(s => { for (const h of bodies(wire)) if (!s.get("select 1 from blob where hash=?", h)) s.putBlob(from.store.blob(h)); if (!to.shared.take(wire)) throw new Error("not taken"); }); await each(); }
}
export async function meet(...macs: Mac[]) { for (let i = 0; i < 4; i++) { const before = JSON.stringify(macs.map(m => m.shared.had)); for (const a of macs) for (const b of macs) if (a !== b) await carry(a, b); if (JSON.stringify(macs.map(m => m.shared.had)) === before) return; } }

/** Everything a person sees on this Mac, without the numbers that are its own. */
export function looks(m: Mac, folders = false) {
  const { store: s } = m, who = (id: number | null) => (id === null ? null : s.get<any>("select harness, task from session where id=?", id)?.task ?? "?"), names = (x: string) => x.replace(/^s(\d+)$/, (_, n) => `agent ${who(Number(n))}`);
  const needs = s.yours().map(y => ({ ref: y.ref, slug: y.slug, kind: y.kind, said: y.said }));
  return s.projects().sort((a, b) => (a.slug < b.slug ? -1 : 1)).map(p => ({ slug: p.slug, name: p.name, ...(folders && { key: p.key }), designs: s.designs(p.id).sort((a, b) => (a.slug < b.slug ? -1 : 1)).map(d => ({ slug: d.slug, name: d.name, about: d.about, done: !!d.done, needs: needs.filter(y => y.ref === `${p.slug}/${d.slug}`).sort((a, b) => (a.slug < b.slug ? -1 : 1)),
    boards: s.boards(d.id).map(b => ({ slug: b.slug, name: b.name, w: b.w, h: b.h, look: b.look, why: b.why, html: s.blob(b.hash), by: who(b.session_id), seen: (s.get<any>("select rev from seen where board_id=?", b.id)?.rev ?? 0) >= b.rev })).sort((a, b) => (a.slug < b.slug ? -1 : 1)),
    choices: s.openVariants(d.id).map(v => ({ board: v.slug, el: v.el, html: s.blob(v.hash), by: who(v.session_id) })).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)),
    versions: s.versions(d.id).map(v => ({ n: v.n, name: v.name, closed: !!v.closed_at, ...(v.closed_at && { boards: s.boards(d.id, v.n).map(b => `${b.slug} ${b.hash}`).sort() }) })),
    comments: s.comments(d.id).map(c => ({ n: c.n, state: c.state, to: who(c.to_session), label: c.label, el: c.el, board: s.get<any>("select slug from board where id=?", c.board_id)?.slug ?? null, on: s.hashAt(c.board_id, c.rev), about: c.boards === null ? null : (JSON.parse(c.boards) as { id: number; answer: number | null }[]).map(b => `${s.get<any>("select slug from board where id=?", b.id)?.slug}${b.answer ? " answered" : ""}`).sort(), withdrawn: !!c.withdrawn, handed: c.handed_at !== null, said: s.messages(c.id).map(x => `${names(x.who)}: ${x.text}`) })),
    decided: s.all<any>("select kind, undone, at from decision where design_id=? order by at, kind", d.id).map(x => `${x.kind}${x.undone ? " undone" : ""}`),
    pages: s.pages(d.id).map(p => ({ board: s.get<any>("select slug from board where id=?", p.board_id)?.slug, state: p.state, built: !!p.image, on: s.hashAt(p.board_id, p.rev),  to: who(p.to_session), talk: p.talk.map(t => `${names(t.who)}: ${t.text}`) })).sort((a, b) => (a.board < b.board ? -1 : 1)) })) }));
}
/** What is wrong inside, if anything: things that wait for something, or changes that weren't noted. */
export const loose = (m: Mac) => ({ waits: m.store.all("select kind, why from waits"), dirty: m.store.all("select * from dirty"), temporary: m.store.all("select slug from board where slug like '~%' union select slug from design where slug like '~%' union select slug from project where slug like '~%'"), comments: m.store.all("select n from comment where n<=0 union all select c.n from comment c join board b on b.id=c.board_id where b.design_id<>c.design_id") });
