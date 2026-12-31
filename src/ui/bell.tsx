/** Notifications from the browser when an agent needs you: when they come, and where you turn them on. */
import { useContext, useEffect, useRef, useState } from "preact/hooks";
import { type Waits, freshOf, iconOf, newsOf, tell, titleOf } from "./away";
import { keep, recall } from "./keep";
import { type Route, HOME, agentName } from "./lib";
import { Does } from "./menu";
import { may } from "./wire";

const WISH = "notify", TOLD = "told", NEWS = "news", SENT = "commented to";
/** Several things that happen together arrive as one, and a tab that you are looking at has the time to say that you know. */
const GATHER = 1500;
/** Only an address of this Mac, or a secure one, may show notifications. */
const can = () => may("notice") && "Notification" in window && isSecureContext, on = () => can() && recall(WISH) === "on" && Notification.permission === "granted";
const keys = (key: string): string[] | null => { try { return JSON.parse(recall(key) ?? "null"); } catch { return null; } }, told = () => keys(TOLD);
const looking = () => document.visibilityState === "visible";
/** One tab at a time, so two of them never tell you the same. */
const alone = (f: () => void) => (navigator.locks ? navigator.locks.request("tackboard told", f) : Promise.resolve(f()));

/** Keeps the tab's title and picture up to date, and tells you what came while you were away. */
export function useAway(list: Waits[] | null, name: string, go: (r: Partial<Route>) => void) {
  const now = useRef(list), shown = useRef<Notification[]>([]), icon = useRef<string | null>(null); now.current = list;
  useEffect(() => {
    if (!list) return; document.title = titleOf(list.length, name);
    const l = document.querySelector<HTMLLinkElement>('link[rel="icon"]'); if (!l) return; const to = iconOf((icon.current ??= l.href), list.length > 0); if (l.href !== to) l.href = to;
  }, [list?.length, name]);
  const known = () => void alone(() => { if (now.current) keep(TOLD, JSON.stringify(tell(told() ?? [], now.current))); keep(NEWS, null); });
  useEffect(() => {
    if (!list) return; const had = told();
    if (looking() || !had) { if (!had || freshOf(list, had).length) known(); return; }
    if (!on() || !freshOf(list, had).length) return;
    const t = setTimeout(() => void alone(() => {
      const is = newsOf(now.current ?? [], told() ?? [], keys(NEWS) ?? [], looking()), n = is.notice; if (!n || !is.fresh) return; keep(TOLD, JSON.stringify(is.told)); keep(NEWS, JSON.stringify(is.news)); if (!on()) return;
      // It takes the place of the one before.
      const x = new Notification(n.title, { body: n.body, tag: "tackboard", renotify: is.loud, silent: !is.loud } as NotificationOptions); shown.current.push(x);
      x.onclick = () => { window.focus(); go({ ...HOME, ref: n.ref, board: n.board }); x.close(); };
    }), GATHER);
    return () => clearTimeout(t);
  }, [list && JSON.stringify(list.map(w => w.sign + w.ref + w.slug))]);
  // Once you are back, the page itself shows all of it.
  useEffect(() => { const f = () => { if (!looking()) return; known(); for (const x of shown.current.splice(0)) x.close(); }; document.addEventListener("visibilitychange", f); return () => document.removeEventListener("visibilitychange", f); }, []);
}

const CHANGED = "notify changed";
function useWish(): [boolean, (want: boolean) => Promise<void>] {
  const { say } = useContext(Does), [, draw] = useState(0);
  useEffect(() => { const f = () => draw(x => x + 1); addEventListener(CHANGED, f); addEventListener("storage", f); return () => { removeEventListener(CHANGED, f); removeEventListener("storage", f); }; }, []);
  return [on(), async want => {
    const may = want && (await Notification.requestPermission()) === "granted"; keep(WISH, may ? "on" : "off"); dispatchEvent(new Event(CHANGED));
    if (want) say(may ? "You’ll get a notification when an agent needs you." : "Your browser doesn’t let Tackboard send notifications. You can allow them in its settings for this site.");
  }];
}

/** A comment went to an agent. The first time, that is the moment to ask. */
export const commented = (harness: string | undefined) => { if (can() && recall(WISH) === null && Notification.permission !== "denied") dispatchEvent(new CustomEvent(SENT, { detail: harness })); };
/** Asked once, in the corner, and never when the page opens. */
export function AskFirst() {
  const { say } = useContext(Does), [who, set] = useState<string | null>(null), [, wish] = useWish();
  useEffect(() => { const f = (e: Event) => { keep(WISH, "asked"); set(agentName((e as CustomEvent<string>).detail)); }; addEventListener(SENT, f); return () => removeEventListener(SENT, f); }, []);
  return who === null ? null : <div class="slip"><p>Want a notification when {who} has done this, or needs you?</p><div class="does"><button type="button" class="btn main" onClick={() => { set(null); void wish(true); }}>Notify me</button><button type="button" class="btn quiet" onClick={() => { set(null); keep(WISH, "off"); say("You can turn it on later, where you see which agents are here."); }}>No thanks</button></div></div>;
}
/** It counts for every design. */
export function Bell() {
  const [is, wish] = useWish(); if (!can()) return null;
  return <button type="button" class="switch" role="switch" aria-checked={is} onClick={() => void wish(!is)}><span>Notify me when an agent needs me</span><i aria-hidden="true" /></button>;
}
