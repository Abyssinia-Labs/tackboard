/**
 * How this page gets to Tackboard. On the Mac that is the service it came from. On a phone it is a locked line to the Mac, and
 * nothing the page needs has an address of its own there: see far.ts. Everything else in here is the same for both.
 */
import type { ComponentType } from "preact";
import { came } from "./came";

export type Heard = { /** Something may be different. */ change(): void; /** It is back after it was gone. */ up(): void; down(): void };
/** What hasn't been sent on the open design, and how to send it. */
export type Unsent = { n: number; /** Who gets it. Null: nobody yet. */ who: string | null; /** Some of it is still being written. */ writing: boolean; send: () => void };
export type Way = {
  /** What this page may ask for. Null: everything. */ may: ReadonlySet<string> | null;
  api(path: string, body?: object): Promise<unknown>;
  hear(on: Heard): () => void;
  /** Which design is open, by its number. 0: none. */ watching?(design: number): void;
  /** Where the page is, as a path of the service, and what a link to such a path is here. */ here(): { pathname: string; search: string }; href(path: string): string;
  /** What an <img> takes for a picture of the service's, such as "/picture/…" or "/image/…". */ picture(path: string): string | Promise<string>;
  /** The same picture as a file. `whole`: it won't look different later. */ file(path: string): Promise<{ blob: Blob; whole: boolean }>;
  /** The frames boards are shown and used in, and what is left to do once such a frame has loaded. */
  board: { at(hash: string): string; fill?(doc: Document, hash: string): Promise<void> }; use: { at(hash: string): string; fill?(frame: Window, hash: string): Promise<void> };
  /** A board's HTML with its pictures where this page can show them, and the other way round. */ draws(html: string): Promise<string>; asDrawn(html: string): string;
  /** What this page's address says is the newest build. */ newest(): Promise<unknown>;
  /** What small things are kept in. */ shelf(): Storage;
  /** Where there is nothing to show yet, and in the corner. */ Nothing?: ComponentType; Corner?: ComponentType<{ unsent: Unsent | null }>; /** The Mac is away, so sending is offered there. */ useAsleep(): boolean;
  /** What to say when it couldn't be reached. */ unreached(e: Error): string;
};

const wait = (ms: number) => new Promise(ok => setTimeout(ok, ms));
const mac: Way = {
  may: null,
  async api(path, body) {
    const r = await fetch(`/api/${path}`, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
    const j = await r.json().catch(() => ({ error: "Tackboard didn't answer." })); if (!r.ok) throw refusal(j); return j;
  },
  hear(on) {
    let es: EventSource, away = 0, again = 0, gone = false;
    const open = () => {
      es = new EventSource("/events");
      es.onmessage = e => { try { came(JSON.parse(e.data)); } catch {} on.change(); dispatchEvent(new Event("changed")); }; es.addEventListener("reload", () => on.change());
      es.onopen = () => { clearTimeout(away); away = 0; if (gone) { gone = false; on.up(); } on.change(); };
      es.onerror = () => {
        away ||= window.setTimeout(() => { gone = true; on.down(); }, 1500);
        // The browser retries by itself, except after an error page, such as a proxy's: then it gives up for good.
        if (es.readyState === EventSource.CLOSED) { clearTimeout(again); again = window.setTimeout(open, 1000); }
      };
    };
    open(); return () => { clearTimeout(away); clearTimeout(again); es.close(); };
  },
  here: () => location, href: path => path, picture: path => path,
  async file(path) {
    let r = await fetch(path); // A picture that was taken before everything was there isn't kept, and is taken again.
    for (let i = 0; i < 3 && r.ok && r.headers.get("cache-control") === "no-store"; i++) { await wait(1500); r = await fetch(path); }
    if (!r.ok) throw new Error(`${path} isn't there.`); return { blob: await r.blob(), whole: r.headers.get("cache-control") !== "no-store" };
  },
  board: { at: hash => `/render/${hash}` }, use: { at: hash => `/use/${hash}` }, draws: async html => html, asDrawn: html => html,
  newest: () => newest(), shelf: () => localStorage, useAsleep: () => false, unreached: () => "Tackboard isn’t answering. Nothing was changed.",
};
export const newest = async (): Promise<unknown> => { const r = await fetch("/api/version", { cache: "no-store" }); return r.ok ? r.json() : null; };
/** An answer that says no, as an error with what the page needs to know about it. */
export const refusal = (j: { error?: string; archived?: unknown; taken?: boolean }) => Object.assign(new Error(j.error ?? "That didn't work."), { archived: j.archived ?? null, taken: !!j.taken });

export let way: Way = mac;
/** Before anything is drawn. */
export const goBy = (w: Way) => { way = w; };
export const may = (what: string) => !way.may || way.may.has(what);
