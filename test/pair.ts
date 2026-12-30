/** Two or more Macs for tests: real services, each with its own data, and one relay between them. */
import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { Agent, Service } from "./helper";
import { Relay, until } from "./relay";

export const BOARD = `<main style="padding:20px"><h1>Loaf</h1><ul><li>Sourdough</li><li>Rye</li></ul><button>Order</button></main>`;
export class Home {
  dir: string; a!: Agent; constructor(readonly name: string, readonly s: Service) { this.dir = `${s.home}/loaf`; }
  static async up(name: string, r: Relay, env: Record<string, string> = {}) { const h = new Home(name, await Service.start({ TACKBOARD_GO: r.at, TACKBOARD_MAC: name, TACKBOARD_MARK: `mark of ${name}`, TACKBOARD_CAFFEINATE: "/usr/bin/true", ...env })); h.repo(); h.a = await new Agent(h.s.at).join(); return h; }
  /** The same repository in a folder of its own. */
  repo(name = "loaf", origin: string | null = `git@example.com:bakery/${name}.git`) { const dir = `${this.s.home}/${name}`; mkdirSync(dir, { recursive: true }); const git = (...x: string[]) => Bun.spawnSync(["git", "-C", dir, ...x]); git("init", "-q"); if (origin) git("remote", "add", "origin", origin); return dir; }
  get = async (p: string): Promise<any> => (await fetch(`${this.s.at}/api/${p}`)).json();
  post = async (p: string, b: object = {}): Promise<any> => { const x = await fetch(`${this.s.at}/api/${p}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }), j: any = await x.json(); if (!x.ok) throw new Error(j.error); return j; };
  macs = () => this.get("macs"); design = (ref = "loaf/order-page") => this.get(`design?ref=${encodeURIComponent(ref)}`);
  async code(): Promise<string> { await this.post("mac-code"); let c = ""; await until(async () => (c = (await this.macs()).code?.text ?? "")); return c; }
  /** Until everything that this Mac has waits at the relay for the others. */
  left = (ms = 15_000) => until(() => { const db = new Database(`${this.s.home}/boards.db`, { readonly: true }); try { const n = db.query<{ n: number }, []>("select max(n) n from part where mac=(select json_extract(value,'$') from shared where key='me')").get()!.n, all = db.query<{ boxed: number }, []>("select boxed from mac").all(); return n > 0 && all.length > 0 && all.every(x => x.boxed >= n); } finally { db.close(); } }, ms);
  /** What is on a board, or null. */
  html = async (ref = "loaf/order-page/basket"): Promise<string | null> => { const r = await new Agent(this.s.at).join().then(a => a.call("read", { board: ref })); return r.error ? null : r.text; };
  draw = async (design = "Order page", board = "basket", html = BOARD) => { await this.a.call("open", { dir: this.dir, design, about: "Order bread" }); const slug = design.toLowerCase().replaceAll(" ", "-"), r = await this.a.call("write", { design: `loaf/${slug}`, board, name: board[0]!.toUpperCase() + board.slice(1), width: 390, height: 600, html }); if (r.error) throw new Error(r.text); };
}
export class Homes {
  constructor(readonly r: Relay, readonly all: Home[]) {}
  static async up(...names: string[]) { const r = new Relay(); return new Homes(r, await Promise.all(names.map(n => Home.up(n, r)))); }
  connect = async (a = this.all[0]!, b = this.all[1]!) => { await b.post("mac-type", { code: await a.code() }); await this.level(a, b); };
  /** Until each has everything of the other. */
  level = async (...hs: Home[]) => { let vs: any[] = []; await until(async () => { vs = await Promise.all((hs.length ? hs : this.all).map(h => h.macs())); return vs.every(v => v.macs.length && v.macs.every((m: any) => m.here && m.level && !m.behind)) || void (await Bun.sleep(25)); }, 30_000).catch(e => { throw new Error(`Not level: ${JSON.stringify(vs.map(v => v.macs))}`, { cause: e }); }); };
  async end() { await Promise.all(this.all.map(h => h.s.end())); await this.r.stop(); }
}

type Said = { id: string; name: string; to: string | null; asked: boolean };
/** The local network, as the Mac app sees it. Whoever is in `all` sees the others, and what `more` announces. */
export class Air { said = new Map<Home, Said>(); more: Omit<Said, "asked">[] = []; private on = true; private done: Promise<void>;
  constructor(private all: Home[]) { this.done = (async () => { while (this.on) { for (const h of this.all) { const seen = [...this.said].filter(([o]) => o !== h).map(([, s]) => s); this.said.set(h, await h.post("near", { seen: [...seen, ...this.more] }).catch(() => this.said.get(h)!)); } await Bun.sleep(20); } })(); }
  end = async () => { this.on = false; await this.done; };
}
