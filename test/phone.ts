/** A phone for tests: what the page does, without the page. */
import { mkdirSync } from "node:fs";
import { random, toText } from "../src/wire/bytes";
import { type Hello, type Me, Guest, type Line } from "../src/wire/guest";
import { codeFrom, codeKeys, deviceKeys, hashOf, pskOf, rootOf } from "../src/wire/keys";
import type { Event } from "../src/store";
import { Agent, Service } from "./helper";
import { Relay, until } from "./relay";

export class Phone {
  guest!: Guest; lines: Line[] = []; events: Event[] = []; reloads = 0; hello: Hello | null = null; /** How often its key was changed. */ gen = 0;
  constructor(readonly at: string, readonly me: Me, key: Uint8Array | null = null) { this.open(key); }
  open(key: Uint8Array | null = null) { this.guest = new Guest(this.at, this.me, { line: l => this.lines.push(l), hello: h => { this.hello = h; }, events: es => this.events.push(...es), reload: () => this.reloads++, gen: n => { this.gen = n; } }, key as never); }
  /** Everything a phone does with a code: looks who it is, and connects. */
  static async with(at: string, url: string, o: { name?: string; was?: string } = {}) {
    const code = codeFrom(new URL(url).hash.slice(1))!, c = await codeKeys(code), first = new Phone(at, { group: code.group, me: c.id, host: null, psk: c.psk, token: c.token }); await until(() => first.guest.line === "open" || first.guest.line === "out"); if (first.guest.line === "out") throw new Error("out");
    const root = await rootOf(random(32)), keys = await deviceKeys(root), id = toText(random(16)), r = await first.guest.ask("join", { id, name: o.name ?? "iPhone", hash: await hashOf(keys.token), was: o.was }, keys.psk), said = JSON.parse(Buffer.from(r.body).toString()); first.guest.close(); if (r.ok !== 200) throw new Error(said.error);
    const p = new Phone(at, { group: code.group, me: id, host: said.host, ...keys, keys: { gen: 0, of: n => pskOf(root, n) } }); p.saw = first.hello; await until(() => p.guest.line === "open"); return p;
  }
  /** What the Mac said about itself before it was connected. */ saw: Hello | null = null;
  async ask<T = any>(what: string, b: object = {}): Promise<T> { const r = await this.guest.ask(what, b), t = Buffer.from(r.body); if (r.ok !== 200) throw new Error(JSON.parse(t.toString()).error); return (r.type === "application/json" ? JSON.parse(t.toString()) : t) as T; }
  end() { this.guest.close(); }
}

const BOARD = `<main style="padding:20px"><h1>Loaf</h1><button>Order sourdough</button></main>`;
/** A Mac called Studio Mac with one design on it, an agent that drew it, and a relay. */
export class Studio {
  s!: Service; a!: Agent; phones: Phone[] = []; /** Address of the design. */ at = "loaf/order-page"; dir = "";
  constructor(readonly r = new Relay()) {}
  static async up(env = {}, r?: Relay) {
    const x = new Studio(r); x.s = await Service.start({ TACKBOARD_GO: x.r.at, TACKBOARD_MAC: "Studio Mac", ...env }); x.dir = `${x.s.home}/loaf`; mkdirSync(x.dir); x.a = await new Agent(x.s.at).join();
    await x.a.call("open", { dir: x.dir, design: "Order page", about: "Order bread" }); await x.a.call("write", { design: x.at, board: "basket", name: "Basket", width: 390, height: 600, html: BOARD }); return x;
  }
  get = async (p: string): Promise<any> => (await fetch(`${this.s.at}/api/${p}`)).json();
  post = async (p: string, b: object = {}): Promise<any> => { const x = await fetch(`${this.s.at}/api/${p}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }), j: any = await x.json(); if (!x.ok) throw new Error(j.error); return j; };
  code = async (): Promise<string> => { await this.post("phone-code"); let url = ""; await until(async () => (url = (await this.get("phones")).code?.url ?? "")); return url; };
  connect = async (o = {}): Promise<Phone> => { const p = await Phone.with(this.r.at, await this.code(), o); this.phones.push(p); return p; };
  lines = () => [...this.r.groups.values()].reduce((n, g) => n + g.sockets.size, 0);
  /** No phones, no code, and nobody on the line. */
  async clear() { this.r.tamper = null; for (const p of this.phones) p.end(); this.phones = []; for (const p of (await this.get("phones")).phones) await this.post("phone-out", { id: p.id }); await this.post("phone-code-over"); await until(() => this.lines() === 0); }
  async end() { for (const p of this.phones) p.end(); await this.s.end(); await this.r.stop(); }
}
