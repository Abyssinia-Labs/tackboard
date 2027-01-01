/**
 * The page on a phone. Everything it shows comes over the locked line and stays in memory: designs are never written down here.
 * What one page of the service would load from an address is asked for by name instead, and shown from there.
 */
import { useEffect, useState } from "preact/hooks";
import { ASKS, MOST_BOARDS, TOO_MANY } from "../phones/list";
import { random, toText } from "../wire/bytes";
import { type Got, type Guest, type Hello, type Line, NoAnswer } from "../wire/guest";
import type { Overview, View } from "./lib";
import { Outbox, type Words, refOf, fits } from "./outbox";
import { type Heard, type Way, newest, refusal } from "./wire";

const words = new TextDecoder(), wait = (ms: number) => new Promise<void>(ok => setTimeout(ok, ms)), IMAGE = /\/image\/([0-9a-f]{40}\.[a-z]{3,4})/g;
/** How much of what was shown is kept to be shown again, and how much is asked for at once, so that a comment never waits behind pictures. */
const MOST = 80e6, AT_ONCE = 6;

/** A design's address is all after the #, so the server that the page comes from never hears it. */
export const hashHere = () => { const [path, search] = location.hash.slice(1).split("?"); return { pathname: `/${(path ?? "").replace(/^\/|\/$/g, "")}`, search: search ? `?${search}` : "" }; };

export class Far implements Way {
  readonly may = ASKS; line: Line = "calling"; /** It has been away for a moment, not only between two networks. */ gone = false; name: string; Nothing: Way["Nothing"]; Corner: Way["Corner"];
  private ears = new Set<Heard>(); private watchers = new Set<() => void>(); private views = new Map<string, View>(); private all: Overview | null = null; private box: Outbox; private late = 0;
  private files = new Map<string, { blob: Blob; at: string; size: number }>(); private pages = new Map<string, string>(); private asked = new Map<string, Promise<unknown>>(); private names = new Map<string, string>(); private busy = 0; private queue: (() => void)[] = [];
  constructor(private guest: Guest, name: string) { this.name = name; this.box = new Outbox(() => toText(random(16)), s => { try { if (s === null) sessionStorage.removeItem("outbox"); else sessionStorage.setItem("outbox", s); } catch {} }, sessionStorage.getItem("outbox")); this.turned(guest.line); }

  /* ---- the line ---- */
  /** Asks to be told when the line, or what is known of the Mac, is different. */
  watch(f: () => void) { this.watchers.add(f); return () => { this.watchers.delete(f); }; }
  private tell() { for (const f of [...this.watchers]) f(); }
  /** There is something on the page already. */
  get shown() { return !!this.all || this.views.size > 0; }
  greeted(h: Hello) { this.name = h.name; this.tell(); }
  get since() { return this.guest.since; } get several() { return this.guest.several; }
  turned(l: Line) {
    this.line = l; clearTimeout(this.late);
    if (l === "open") { const back = this.gone; this.gone = false; void this.flush(); for (const e of this.ears) e.change(); if (back) dispatchEvent(new Event("reconnected")); }
    else if (l !== "calling" && !this.gone) this.late = window.setTimeout(() => { this.gone = true; this.tell(); }, 1500);
    this.tell();
  }
  changed() { for (const e of this.ears) e.change(); }
  /** Resolves once it is known whether the Mac answers. */
  private async settled() { const end = Date.now() + 12_000; while (this.line === "calling" && Date.now() < end) await wait(60); }
  private async opened() { while (this.line !== "open") await new Promise<void>(ok => { const off = this.watch(() => { off(); ok(); }); }); }
  private async ask(what: string, b: object): Promise<Got> { await this.settled(); const r = await this.guest.ask(what, b); if (r.ok !== 200) throw refusal(JSON.parse(words.decode(r.body))); return r; }
  private json = async (what: string, b: object) => JSON.parse(words.decode((await this.ask(what, b)).body));

  /* ---- what is asked ---- */
  async api(path: string, body?: object): Promise<unknown> {
    const [what, q] = path.split("?") as [string, string?], b = (body ?? Object.fromEntries(new URLSearchParams(q))) as Record<string, any>; if (!ASKS.has(what)) throw refusal({ error: "Do this on your Mac." });
    if (what === "overview") { try { this.all = await this.json(what, {}); } catch (e) { if (!(e instanceof NoAnswer) || !this.all) throw e; } return this.box.onAll(this.all!); }
    if (what === "design") {
      const at = `${b.ref} ${b.version ?? ""}`, here = () => this.box.on(this.views.get(at)!, b.ref); if (this.wrote === at && this.views.has(at)) { this.wrote = null; return here(); }
      const n = ++this.n, taken = this.box.taken(b.ref), asked = this.json(what, { ref: b.ref, version: Number(b.version) || undefined }).then(v => { if (n < (this.shownTo.get(at) ?? 0)) return; this.shownTo.set(at, n); this.views.set(at, v); if (!b.version) this.box.drop(taken); /* It was asked after the Mac had them. */ });
      let off = () => {}; const written = new Promise<void>(ok => { const f = () => { if (this.wrote === at && this.views.has(at)) { this.wrote = null; ok(); } }; this.pens.add(f); off = () => this.pens.delete(f); });
      try { await Promise.race([asked, written]); } catch (e) { if (!(e instanceof NoAnswer) || !this.views.has(at)) throw e; } finally { off(); asked.catch(() => {}); }
      return here();
    }
    if (what === "comment") return this.comment({ ...(b as Words), on: this.meant(refOf(b as Words), b as Words) });
    if (what === "draft" && b.id < 0) { const had = this.box.words(b.id), on = b.boards && { on: this.meant(this.box.about(b.id), b) as number[] | undefined }; if (had && !b.delete) this.mustFit({ ...had, ...(typeof b.text === "string" && { text: b.text }), ...(b.boards && { boards: b.boards, ...on }) }); if (!this.box.change({ ...(b as { id: number; boards?: string[] }), ...on })) throw refusal({ error: `${this.name} may have this already. You can change it once it’s there.` }); return {}; }
    if (what === "draft" && b.boards) { if (b.boards.length > MOST_BOARDS) throw refusal({ error: TOO_MANY }); const ref = [...this.views].find(([, v]) => v.comments.some(c => c.id === b.id))?.[0].split(" ")[0]; if (ref) return this.json(what, { ...b, on: this.meant(ref, b) }); }
    if (what === "send") return this.send(b as { design: string; to: [number, number][] });
    if (b.id < 0) throw refusal({ error: `This is on its way already. You can change it once ${this.name} is back.` });
    if (what === "seen" && this.line !== "open") return {};
    return this.json(what, b);
  }
  /** What was just written on, as in `views`. That design is shown from here once, without asking the Mac, which may be asleep. */
  private wrote: string | null = null; private pens = new Set<() => void>(); private n = 0; private shownTo = new Map<string, number>();
  /** Which boards these are on the screen now. */
  private meant(ref: string, b: Pick<Words, "board" | "boards">): Words["on"] { const all = this.views.get(`${ref} `)?.boards, id = (slug?: string) => all?.find(x => x.slug === slug)?.id; if (!b.boards) return id(b.board?.split("/")[2]); const ids = b.boards.map(id); return ids.includes(undefined) ? undefined : (ids as number[]); }
  private mustFit(b: Words) { if (!fits(b)) throw refusal({ error: "That is too long to send. Say it in two comments." }); }
  /** It shows at once. Whether the Mac fell asleep is only known after some seconds, and until then it would look lost. */
  private async comment(b: Words): Promise<unknown> {
    this.mustFit(b); const once = toText(random(16)), ref = refOf(b), had = (this.views.get(`${ref} `)?.comments ?? []).filter(c => c.msgs[0]?.text === b.text.trim()).map(c => c.id), s = this.box.add(b, once, { going: this.gone ? undefined : "asked", had }); if (this.gone) return {};
    this.wrote = `${ref} `; for (const f of [...this.pens]) f(); this.changed();
    // Once it is known, only the Mac says what is there: what is sent next goes by that.
    const known = () => { if (this.wrote === `${ref} ` && !this.box.asked(ref)) this.wrote = null; };
    try { const r = await this.json("comment", { ...b, once, at: s.at }); this.box.went(s, true); known(); return r; } catch (e) {
      if (!(e instanceof NoAnswer)) { this.box.drop([s]); known(); this.changed(); throw e; }
      this.box.went(s, false); known(); if (this.line === "open") void this.flush(); return {}; // It is back already, so nothing else would take it along.
    }
  }
  /** Over the line while the Mac is there. Otherwise the relay keeps it, locked, and this phone needn't be there when the Mac is back. */
  private async send(b: { design: string; to: [number, number][] }): Promise<unknown> {
    if (this.line === "open" && b.to.every(([id]) => id > 0)) try { return await this.json("send", b); } catch (e) { if (!(e instanceof NoAnswer)) throw e; }
    // All of them are held until the last has gone, or what goes along by itself meanwhile would take some away from here.
    this.box.sending(b.to, true); try { for (const to of this.box.apart(b.to, ([id]) => this.box.words(id))) { const p = this.box.parcel(b.design, to); this.box.fix(to); await this.guest.leave(p.b, p.id); this.box.sent(to); } } catch (e) { this.box.sending(b.to, false); throw e; } if (this.line === "open") void this.settle(); return {};
  }
  private flushing = false;
  /** The Mac is back. What wasn't sent goes there as it is, and what the relay kept is there already. */
  private async flush() {
    if (this.flushing) return; this.flushing = true;
    try {
      for (let first = true; this.line === "open"; first = false) {
        const next = () => [...this.box.left().values()].map(s => s.filter(s => !this.box.isOut(s))).filter(s => s.length).flatMap(s => this.box.apart(s, s => s.body))[0]; let s = next(); if (!s && !first) break;
        // What is still here can be changed or thrown away until it is its turn.
        for (; s; s = next()) { const p = this.box.unsent(s); this.box.leaving(s); await this.guest.leave(p.b, p.id); this.box.leftIt(s); } await this.settle(); // What was written meanwhile goes after it.
      }
    } catch {} finally { this.flushing = false; }
  }
  /** Until the Mac shows them itself, they are shown from here. */
  private async settle() { if (!this.box.empty) await wait(700); this.box.over(s => this.box.isOut(s) && s.going !== "asked"); this.changed(); }

  hear(on: Heard) { this.ears.add(on); if (this.line === "open") on.change(); return () => { this.ears.delete(on); }; }
  watching(design: number) { this.guest.watch(design); }

  /* ---- addresses ---- */
  here = hashHere;
  /** A lone name keeps a slash, so that no address is ever taken for a code. */
  href(path: string) { const [at, search] = path.slice(1).split("?"); return `#${at}${at && !at.includes("/") ? "/" : ""}${search ? `?${search}` : ""}`; }

  /* ---- pictures and boards ---- */
  private async turn<T>(f: () => Promise<T>): Promise<T> { if (this.busy >= AT_ONCE) await new Promise<void>(ok => this.queue.push(ok)); this.busy++; try { return await f(); } finally { this.busy--; this.queue.shift()?.(); } }
  /** Asked for once, however many places want it. */
  private once<T>(key: string, f: () => Promise<T>): Promise<T> { let p = this.asked.get(key) as Promise<T> | undefined; if (!p) { p = f().finally(() => this.asked.delete(key)); this.asked.set(key, p); } return p; }
  private async get(path: string) {
    const had = this.files.get(path); if (had) { this.files.delete(path); this.files.set(path, had); return had; }
    return this.once(path, async () => {
      const [, what, name] = path.split("/") as [string, string, string], r = await this.turn(() => this.ask(what, { name })), blob = new Blob([r.body], { type: r.type }), f = { blob, at: URL.createObjectURL(blob), size: blob.size }; this.files.set(path, f); this.names.set(f.at, path);
      let size = 0; for (const x of this.files.values()) size += x.size; for (const [k, x] of this.files) { if (size <= MOST || x === f) break; size -= x.size; this.files.delete(k); this.names.delete(x.at); URL.revokeObjectURL(x.at); } return f;
    });
  }
  picture(path: string): string | Promise<string> { return this.files.get(path)?.at ?? this.get(path).then(f => f.at); }
  file = async (path: string) => ({ blob: (await this.get(path)).blob, whole: true });
  private page(what: "board" | "use", hash: string): Promise<string> {
    const key = `${what} ${hash}`, had = this.pages.get(key); if (had !== undefined) { this.pages.delete(key); this.pages.set(key, had); return Promise.resolve(had); }
    return this.once(key, async () => {
      // It comes when the Mac is back, and the frame waits for it.
      for (;;) try { const s = words.decode((await this.ask(what, { hash })).body); this.pages.set(key, s); let size = 0; for (const x of this.pages.values()) size += x.length; for (const [k, x] of this.pages) { if (size < MOST / 4 || k === key) break; size -= x.length; this.pages.delete(k); } return s; } catch (e) { if (!(e instanceof NoAnswer)) throw e; if (this.line === "open") await wait(300); else await this.opened(); }
    });
  }
  async draws(html: string) {
    const at = new Map<string, string>(); await Promise.all([...new Set([...html.matchAll(IMAGE)].map(m => m[0]))].map(async p => { try { at.set(p, (await this.get(p)).at); } catch {} })); return at.size ? html.replace(IMAGE, p => at.get(p) ?? p) : html;
  }
  asDrawn(html: string) { return html.replace(/blob:[^"')\s]+/g, u => this.names.get(u) ?? u); }

  board = {
    at: (_: string) => "/board/",
    /** The empty frame came with the same rules as on the Mac: nothing in it runs, and it loads only what a board may load. */
    fill: async (doc: Document, hash: string) => {
      const next = new DOMParser().parseFromString(await this.draws(await this.page("board", hash)), "text/html"); doc.replaceChild(doc.importNode(next.documentElement, true), doc.documentElement);
      const all = [...doc.images, ...doc.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"]')].filter(e => ("complete" in e ? !e.complete && e.loading !== "lazy" : !e.sheet));
      await Promise.race([Promise.all(all.map(e => new Promise(ok => { e.addEventListener("load", ok); e.addEventListener("error", ok); }))), wait(4000)]); await Promise.race([doc.fonts.ready, wait(1500)]);
    },
  };
  use = {
    at: (_: string) => "/use/",
    /** The frame has no origin and no way out, as on the Mac. It is handed the script that puts the board together, and nothing else. */
    fill: async (frame: Window, hash: string) => { const page = await this.page("use", hash), from = page.indexOf("<script>") + 8; frame.postMessage({ run: page.slice(from, page.lastIndexOf("</script>")), from: hash }, "*"); },
  };

  newest = newest; shelf = () => sessionStorage;
  useAsleep = () => { const [, draw] = useState(0); useEffect(() => this.watch(() => draw(n => n + 1)), []); return this.gone; };
  unreached = (e: Error) => (e instanceof NoAnswer && !/^The Mac/.test(e.message) ? e.message : `${this.name} isn’t answering. Nothing was changed.`);
}
