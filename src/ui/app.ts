/** What the page can ask of the Mac app around it. In a browser there is none, and nothing here does anything. */
import { may, newest } from "./wire";
export type Prefs = { /** Agents can draw while the app is closed. */ stay: boolean; /** Something else runs Tackboard on this Mac, so that isn't for the app to say. */ others: boolean; /** macOS doesn't allow it yet. */ blocked: boolean; notify: boolean; /** macOS doesn't let the app send notifications. */ muted: boolean; /** It looks for new versions of itself. Only a released copy can, so elsewhere there is nothing here. */ updates?: boolean | null };
type Ask = { copy: string } | { drag: true } | { zoom: true } | { show: "folder" | "login" | "notifications" | "update" | /** What macOS says about the local network. */ "network" } | { /** Look for other Macs on this network. macOS asks the person the first time. */ near: true } | { show: "devices"; /** What to connect there. */ for: "phone" | "mac" | "" } | { close: true } | { tall: number } | { prefs: Partial<Pick<Prefs, "stay" | "notify" | "updates">> } | { connected: true };
const shell = () => (window as unknown as { webkit?: { messageHandlers?: { tackboard?: { postMessage: (m: Ask) => Promise<unknown> } } } }).webkit?.messageHandlers?.tackboard;

/** The app marks its page before anything on it runs. */
export const inApp = typeof document !== "undefined" && document.documentElement.classList.contains("app");
export const ask = async <T = void>(m: Ask): Promise<T> => (await shell()?.postMessage(m)) as T;
export const copy = (text: string) => (inApp ? ask({ copy: text }) : navigator.clipboard.writeText(text));

/** In a browser: the Mac app is on this Mac, so a page can offer to go on in there. Asked once. */
let here: Promise<boolean> | null = null;
export const appHere = () => (here ??= inApp || !may("app") ? Promise.resolve(false) : newest().then(v => (v as { app?: boolean } | null)?.app === true, () => false));

/** The window has no bar of its own: where the page has nothing to press at the top, that is what moves it. */
const TOP = 52, PRESS = "button, a, input, textarea, label, [role=button], .stage, .pic, .panel";
export function moveWindow() {
  if (!inApp) return; const free = (e: MouseEvent) => e.button === 0 && e.clientY < TOP && !(e.target as Element).closest?.(PRESS);
  document.addEventListener("mousedown", e => { if (free(e) && e.detail < 2) void ask({ drag: true }); }); document.addEventListener("dblclick", e => { if (free(e)) void ask({ zoom: true }); });
}
