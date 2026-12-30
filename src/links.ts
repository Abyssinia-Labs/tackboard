/**
 * A link an agent gives opens in the browser, because many programs only open web addresses. While the Mac app is here, such a
 * link says /-/open first: the service then opens the place in the app, and the browser only says so. Any other address stays in the browser.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HOME, PAGE } from "./config";

/** The Mac app leaves where it is beside the designs. */
const app = () => { try { const at = readFileSync(join(HOME, "app"), "utf8").trim(); return at.endsWith(".app") && existsSync(at) ? at : null; } catch { return null; } };
export const appHere = () => app() !== null;
/** Only the choice to stay in the browser is kept. */
const STAY = join(HOME, "links-in-browser");
export const linksHere = () => !existsSync(STAY);
export const setLinksHere = (on: boolean) => { if (on) rmSync(STAY, { force: true }); else writeFileSync(STAY, "", { mode: 0o600 }); };

/** What a person gets to click, for a path such as "/loaf/order-page". */
export const linkTo = (path: string) => `${PAGE}${appHere() ? "/-/open" : ""}${path}`;
/** The place that such a link is for, or null when it is for none. */
export const placeIn = (path: string) => /^\/-\/open((?:\/[a-z0-9][a-z0-9-]*){0,3})\/?$/.exec(path)?.[1] ?? null;
/**
 * Whether a person clicked it in another program. Browsers say "none" when no page led here, and pages can't make that up.
 * A page fetched ahead, a script and a program that only reads the address don't bring the app to the front.
 */
export const clicked = (h: Headers) => h.get("sec-fetch-site") === "none" && h.get("sec-fetch-mode") === "navigate" && h.get("sec-fetch-dest") === "document" && !h.has("sec-purpose") && !h.has("purpose");

/** Opens it in the app, which starts when it is closed. False: it has to be shown in the browser. */
export async function openInApp(place: string): Promise<boolean> {
  const at = app(); if (!at || !linksHere()) return false;
  const run = async (...cmd: string[]) => { const p = Bun.spawn(cmd, { stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: 5000 }), out = await new Response(p.stdout).text(); return (await p.exited) === 0 ? out.trim() : null; };
  try {
    // A practice copy has a scheme of its own, and takes no other.
    const scheme = (await run("/usr/bin/plutil", "-extract", "TackboardScheme", "raw", join(at, "Contents", "Info.plist"))) ?? "tackboard";
    return (await run(process.env.TACKBOARD_OPEN || "/usr/bin/open", "-a", at, `${scheme}://open${place}`)) !== null;
  } catch { return false; }
}
