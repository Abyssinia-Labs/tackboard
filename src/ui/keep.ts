/** Small things the browser remembers. What its storage doesn't take, because it is blocked or full, lasts as long as the page is open. */
import { way } from "./wire";

const here = new Map<string, string>();
export function recall(key: string): string | null { const held = here.get(key); if (held !== undefined) return held; try { return way.shelf().getItem(key); } catch { return null; } }
export function keep(key: string, value: string | null): void {
  here.delete(key);
  // The old one goes first: it makes room, and it can't come back later in place of a newer one that didn't fit.
  try { if (value === null) way.shelf().removeItem(key); else try { way.shelf().setItem(key, value); } catch { way.shelf().removeItem(key); way.shelf().setItem(key, value); } } catch { if (value !== null) here.set(key, value); }
}
