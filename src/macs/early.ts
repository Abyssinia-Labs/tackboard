/**
 * An agent opens a design before everything from the other Mac is here, or a folder that may be a project the other Mac has too.
 * It waits for that instead of starting over, and is told what it waits for.
 */
import { slugOf } from "../store";
import type { Macs } from "./macs";
import { repoOf } from "./repo";

export type Folder = { key: string; name: string; was?: string };
/** What the person said, passed on by the agent: whether it is the same project, or that they don't want to wait. */
export type Said = { same?: boolean; without?: boolean };
/** A question on the screen, "Is this the same Kitchen?". */
export type Ask = { id: number; name: string; mac: string; /** The agent that opened the folder. */ who: string | null; /** The other one has a repository, and this one doesn't, or the other way round. */ one: boolean };
type Row = { id: number; key: string; gid: string; name: string; mac: string; who: string | null; one: number; answer: number | null; at: number };
const SCHEMA = "create table if not exists ask_same(id integer primary key, key text not null, gid text not null, name text not null, mac text not null, who text, one integer not null, answer integer, at integer not null, unique(key, gid))";
/** So long an agent waits for one call. Most of them give up on a tool after a minute. `asleep`: so long the other Mac may be away before it is taken to be asleep. `first`: and so long this one may take to hear what waited for it, after it started. */
export const PATIENCE = { ms: 45_000, asleep: 6_000, first: 10_000 };
const lower = (s: string) => s.trim().toLowerCase(), names = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

export class Early {
  constructor(private m: Macs) { m.store.db.exec(SCHEMA); }
  private row = (id: number) => this.m.store.get<Row>("select * from ask_same where id=?", id);

  /** What the person has to say something about. */
  asks(): Ask[] { return this.m.circle.any ? this.m.store.all<Row>("select * from ask_same where answer is null order by at").map(r => ({ id: r.id, name: r.name, mac: r.mac, who: r.who, one: !!r.one })) : []; }
  /** The person says it. Kept, so nobody is asked twice. */
  async answer(id: number, same: boolean) {
    const r = this.row(id); if (!r) return; const { store: s } = this.m; await s.tx(() => { s.run("update ask_same set answer=? where id=?", same ? 1 : 0, id); this.merge(); }); this.m.host.changed();
  }
  /** What the person called the same is put together once both are here, so every Mac does it the same way round. Until then the answer is kept. Runs inside a change. */
  merge() {
    const { store: s, shared } = this.m; if (!shared.on) return;
    for (const r of s.all<Row>("select * from ask_same where answer is not 0 order by id")) {
      const own = s.get<{ id: number }>("select id from project where key=?", r.key)?.id, far = shared.numberOf("project", r.gid); if (own === undefined || far === null) continue;
      if (own !== far) { if (r.answer === 1) shared.isSame(own, far); } else if (r.answer === null) s.run("update ask_same set answer=1 where id=?", r.id); // Said on the other Mac meanwhile.
    }
  }
  /** What the person said about this folder and that project. Undefined: nobody asked yet. */
  private said(key: string, gid: string): number | null | undefined { const { store, shared } = this.m, is = shared.is(gid); return store.all<Row>("select * from ask_same where key=? order by answer is null", key).find(r => shared.is(r.gid) === is)?.answer; }
  /** The project another Mac has, that is this folder: it is here already, or on its way. */
  private async find(p: Folder): Promise<{ own: number | null; far: string | null; ask: Omit<Row, "id" | "answer" | "at" | "who"> | null }> {
    const { store, shared } = this.m, own = store.get<{ id: number }>("select id from project where key=? or key=?", p.key, p.was ?? p.key)?.id ?? null, r = await repoOf(p.key), macOf = (gid: string) => this.m.circle.nameOf(store.get<{ mac: string }>("select mac from part where gid=? order by n limit 1", gid)?.mac ?? "");
    const here = store.all<{ id: number; name: string; gid: string; origin: string | null }>("select p.id, p.name, g.gid, r.origin from project p join gid g on g.kind='project' and g.id=cast(p.id as text) left join repo r on r.project_id=p.id where p.key like 'mac:%' order by p.id").map(x => ({ gid: x.gid, name: x.name, origin: x.origin, mac: macOf(x.gid) }));
    const coming = this.m.coming().map(c => ({ gid: c.project.gid, name: c.project.name, origin: c.project.repo?.origin ?? null, mac: this.m.circle.get(c.from)?.name ?? "your other Mac" })), all = [...here, ...coming];
    const same = r?.origin ? all.find(x => x.origin === r.origin) : undefined; if (same) return { own, far: same.gid, ask: null }; if (own !== null && !shared.on) return { own, far: null, ask: null };
    // The same name, and at least one of them has no repository to compare.
    for (const x of all) if ((lower(x.name) === lower(p.name) || slugOf(x.name) === slugOf(p.name)) && (!x.origin || !r?.origin)) { const said = this.said(p.key, x.gid); if (said === 1) return { own, far: x.gid, ask: null }; if (said === 0) continue; return { own, far: null, ask: { key: p.key, gid: x.gid, name: x.name, mac: x.mac, one: x.origin || r?.origin ? 1 : 0 } }; }
    return { own, far: null, ask: null };
  }

  private async until(f: () => boolean, till: number, signal?: AbortSignal) { for (;;) { if (f()) return true; if (Date.now() >= till || signal?.aborted) return false; await Bun.sleep(100); } }
  /** Waits until this Mac knows what the others have. One that isn't there isn't waited for. */
  async heard(signal?: AbortSignal, end = Date.now() + PATIENCE.ms) {
    const { m } = this; if (!m.shared.on || !m.circle.any) return;
    // It just started or woke up, and hasn't heard what waited for it.
    await this.until(() => m.caughtUp, Math.min(end, Date.now() + PATIENCE.first), signal); await this.until(() => !m.silent(PATIENCE.asleep).some(x => x.here), end, signal);
  }
  /** Those that were just connected and haven't said yet what they have. */
  private silent() { return this.m.silent(PATIENCE.asleep).filter(x => x.never); }

  /** Null: the design can be opened. Otherwise what the agent is told instead. `end`: all of the waiting together takes no longer. */
  async ready(p: Folder, design: string, who: string, said: Said, signal?: AbortSignal, end = Date.now() + PATIENCE.ms): Promise<string | null> {
    const { m } = this, { store } = m; if (!m.shared.on || !m.circle.any) return null; const until = (f: () => boolean, ms = PATIENCE.ms) => this.until(f, Math.min(end, Date.now() + ms), signal);
    if (said.without) await store.tx(() => m.circle.heard(m.circle.silent)); await this.heard(signal, end); if (!m.shared.on || !m.circle.any) return null; // The connection can have come to nothing.
    let at = await this.find(p);
    if (at.ask) {
      const a = at.ask; await store.tx(() => store.run("insert or ignore into ask_same(key,gid,name,mac,who,one,at) values(?,?,?,?,?,?,?)", a.key, a.gid, a.name, a.mac, who, a.one, Date.now())); const id = store.get<{ id: number }>("select id from ask_same where key=? and gid=?", a.key, a.gid)!.id; m.host.changed(); if (typeof said.same === "boolean") await this.answer(id, said.same);
      // A project that was here before goes on meanwhile. The question stays on the screen.
      if (at.own === null && !(await until(() => this.row(id)?.answer !== null))) return `Nothing is open yet. ${a.mac} has a project called ${a.name} too, and ${a.one ? "only one of the two has" : "neither has"} a repository to compare, so only the person can say if this folder is the same project. Tackboard asks them on its screen. Ask them here as well, then call canvas_open again with same: true or same: false, as they say. Don't draw anything before that.`;
      at = await this.find(p); if (at.ask && at.own === null) return this.ready(p, design, who, {}, signal, end);
    }
    if (at.far) await m.adopt(p, at.far);
    // Designs of this project that aren't all here yet: the one that was asked for, or any of them if it isn't known.
    const slug = slugOf(design.split("/").at(-1)!), left = () => { const mine = m.coming().filter(c => !c.without && ((at.far !== null && c.project.gid === m.shared.is(at.far)) || (at.own !== null && c.project.gid === m.shared.g("project", at.own)))), it = mine.filter(c => c.slug === slug || slugOf(c.name) === slug); if (it.length) return it; const id = store.get<{ id: number }>("select id from project where key=?", p.key)?.id; return id !== undefined && store.get("select 1 from design where project_id=? and slug=?", id, slug) ? [] : mine; };
    if (said.without) { await m.without(left().map(c => c.design)); return null; }
    /** Nothing is known of it, but not everybody has said what they have. */
    const unknown = () => { const all = this.silent(); if (!all.length || store.get("select 1 from design d join project p on p.id=d.project_id where (p.key=? or p.key=?) and d.slug=?", p.key, p.was ?? p.key, slug)) return null; const who = names(all.map(x => x.name)), one = all.length === 1;
      return `Not open yet. ${who} ${one ? "was" : "were"} just connected to this Mac and ${one ? "hasn’t" : "haven’t"} said yet which designs ${one ? "it has" : "they have"}, so “${design}” may be there already. Don't start it anew. ${all.some(x => x.here) ? `Call canvas_open once more, which waits for up to ${PATIENCE.ms / 1000} seconds. If the person doesn't want to wait, call it with without: true.` : `${one ? "It doesn’t" : "They don’t"} answer now. Ask the person: they can wake ${who} up, or go on without knowing. If they want to go on, call canvas_open again with without: true.`}`; };
    let now = left(); if (!now.length) return unknown(); let seen = Date.now(); const asleep = () => { if (left().some(c => c.here)) seen = Date.now(); return Date.now() - seen >= PATIENCE.asleep; }; /* The line may just be opened again. */ await until(() => !left().length || asleep()); if (!(now = left()).length) { if (at.far) await m.adopt(p, at.far); return unknown(); }
    const from = m.circle.get(now[0]!.from)?.name ?? "The other Mac", what = names(now.slice(0, 8).map(c => `“${c.name}” (${c.project.slug}/${c.slug}, ${c.boards} ${c.boards === 1 ? "board" : "boards"})`)), it = now.length === 1 ? "it" : "them";
    return !asleep() ? `Not open yet. ${what} ${now.length === 1 ? "is" : "are"} still on the way here from ${from}. Don't start ${it} again: call canvas_open once more, which waits for up to ${PATIENCE.ms / 1000} seconds. If the person doesn't want to wait, call it with without: true.`
      : `Not open yet. ${from} went to sleep before it had sent everything, so its last changes to ${what} are missing here. They come when it is awake again. Don't start ${it} again. Ask the person: they can wake ${from} up, or go on without those changes. If they want to go on, call canvas_open again with without: true.`;
  }
  /** What is still on its way, for one project or for all of them, as a line for an agent. */
  line(project?: number): string {
    const { shared, store } = this.m, gid = shared.on && project !== undefined ? shared.g("project", project) : null, key = project === undefined ? "" : store.get<{ key: string }>("select key from project where id=?", project)?.key ?? "", left = shared.on ? this.m.coming().filter(c => (project === undefined || c.project.gid === gid || this.said(key, c.project.gid) === 1) && !c.without) : [], silent = shared.on ? this.silent().map(x => `\n${x.name} hasn’t said yet which designs it has, so there may be more.`).join("") : ""; if (!left.length) return silent; const from = this.m.circle.get(left[0]!.from)?.name ?? "the other Mac";
    return `\nStill on the way here from ${from}, so don't start ${left.length === 1 ? "it" : "them"} again: ${left.slice(0, 20).map(c => `${c.project.slug}/${c.slug} “${c.name}”`).join(", ")}.${silent}`;
  }
}
