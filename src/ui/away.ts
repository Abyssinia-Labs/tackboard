/** What is said when an agent needs you and you aren't looking at Tackboard: the count on the tab, and notifications. Pure, so it is tested without a browser. */
import type { Waits } from "../store";
import { words } from "./home";
import { type Board, agentName, shortName } from "./lib";

export type { Waits };
export const titleOf = (n: number, name: string) => (n ? `(${n}) ${name}` : name);
/** The tab's own picture, with the dot that means it's your turn. */
export const iconOf = (icon: string, dot: boolean) => (dot ? icon.replace(/%3C\/svg%3E$/, "%3Ccircle cx='25' cy='25' r='6' fill='%23ff6235' stroke='%23fff' stroke-width='2'/%3E%3C/svg%3E") : icon);

/** The same board counts again once there is something new on it to look at. */
export const keyOf = (w: Waits) => `${w.ref}/${w.slug} ${w.sign}`;
export const freshOf = (list: Waits[], told: string[]) => list.filter(w => !told.includes(keyOf(w)));
const MOST = 300;
/** Another tab may know of less or more than this one, so nothing told is forgotten before it is long ago. */
export const tell = (told: string[], list: Waits[]) => [...told, ...freshOf(list, told).map(keyOf)].slice(-MOST);

/** One about all boards goes by the design's name. */
const nameOf = (w: Waits) => (w.slug ? shortName({ name: w.name } as Board) : w.design);
/** One notification, however much came at once. */
export function noticeOf(list: Waits[]): { title: string; body: string; ref: string; board: string } | null {
  const w = list[0]; if (!w) return null; const to = { ref: w.ref, board: w.slug }, name = nameOf(w), who = w.who ? agentName(w.who) : "An agent";
  if (list.length > 1) return { ...to, title: `${list.length} boards need you`, body: new Set(list.map(x => x.ref)).size > 1 ? [...new Set(list.map(x => x.design))].join(", ") : list.map(nameOf).join("; ") };
  const title = { asked: `${who} asks about ${name}`, done: `${name} is changed`, same: `${who} answered about ${name}`, pick: `Two versions of ${name}`, built: `${name} is built` }[w.kind];
  return { ...to, title, body: words(w) ?? w.design };
}
