/** What is said when an agent needs you and you aren't looking at Tackboard: the count on the tab, and notifications. Pure, so it is tested without a browser. */
import type { Waits } from "../store";
import { words } from "./home";
import { type Board, agentName, count, shortName } from "./lib";

export type { Waits };
export const titleOf = (n: number, name: string) => (n ? `(${n}) ${name}` : name);
/** The tab's own picture, with the dot that means it's your turn. */
export const iconOf = (icon: string, dot: boolean) => (dot ? icon.replace(/%3C\/svg%3E$/, "%3Ccircle cx='25' cy='25' r='6' fill='%23ff6235' stroke='%23fff' stroke-width='2'/%3E%3C/svg%3E") : icon);

/** The same board counts again once there is something new on it to look at. */
export const keyOf = (w: Waits) => `${w.ref}/${w.slug} ${w.sign}`;
export const freshOf = (list: Waits[], told: string[]) => { const had = new Set(told); return list.filter(w => !had.has(keyOf(w))); };
const MOST = 2000;
/** What still waits is never forgotten, however much it is: it would count as new again. Of the rest, what was told long ago goes. */
export const tell = (told: string[], list: Waits[]) => { const now = new Set(list.map(keyOf)); return [...told.filter(k => !now.has(k)).slice(-MOST), ...now]; };

/** An agent can't go on without the person. The rest is there to be looked at, whenever they have time. */
const asks = (w: Waits) => w.kind === "asked" || w.kind === "pick";
/** One about all boards goes by the design's name. */
const nameOf = (w: Waits) => (w.slug ? shortName({ name: w.name } as Board) : w.design);
/** The start of what an agent said: the board has all of it. */
const LONG = 90, brief = (t: string) => { const one = t.trim().replace(/\s+/g, " "); return one.length <= LONG ? one : `${one.slice(0, LONG).replace(/\s+\S*$/, "").replace(/[\s,.;:]+$/, "")}…`; };
export type Notice = { title: string; body: string; ref: string; board: string };
/** One notification, however much came at once: how much there is to do, and where. It never lists the boards. */
export function noticeOf(list: Waits[]): Notice | null {
  const w = list.find(asks) ?? list[0]; if (!w) return null; const to = { ref: w.ref, board: w.slug }, name = nameOf(w), who = w.who ? agentName(w.who) : "An agent";
  if (list.length > 1) {
    const n = list.filter(asks).length, rest = list.length - n, more = new Set(list.map(x => x.ref)).size - 1, look = `${count(rest, list.every(x => asks(x) || x.kind === "built") ? "built page" : "board")} to look at`;
    return { ...to, title: [n ? count(n, "question") : "", rest ? look : ""].filter(Boolean).join(", "), body: more ? `${w.design} and ${count(more, "other design")}` : w.design };
  }
  const title = { asked: `${who} asks about ${name}`, done: `${name} is changed`, same: `${who} answered about ${name}`, pick: `Two versions of ${name}`, built: `${name} is built` }[w.kind];
  return { ...to, title, body: brief(words(w) ?? w.design) };
}

export type News = { told: string[]; /** What came since the person last looked. */ news: string[]; /** All of that in one, in place of the one before. Null when nothing of it is left. */ notice: Notice | null; /** Something came that isn't in the one before. */ fresh: boolean; /** Worth a sound. The rest only changes what the notification says. */ loud: boolean };
/** A question is always worth a sound. What is there to be looked at is so once, until the person has been back: an agent that builds ten pages says it with one. `told` is null the first time, when all of it is old. */
export function newsOf(list: Waits[], told: string[] | null, had: string[], looking: boolean): News {
  if (!told || looking) return { told: tell(told ?? [], list), news: [], notice: null, fresh: false, loud: false };
  const fresh = freshOf(list, told), before = new Set(had), old = list.filter(w => before.has(keyOf(w))), all = [...new Set([...old, ...fresh])];
  return { told: tell(told, list), news: all.map(keyOf), notice: noticeOf(all), fresh: fresh.length > 0, loud: fresh.some(asks) || (fresh.length > 0 && !old.length) };
}
