/** Images that came from another Mac after the boards that show them. Those boards are drawn again then, and no others. */
import type { Event } from "../store";

const TIMES = new Map<string, number>();
export function came(es: Event[]) { for (const e of es) if (e.type === "image") for (const h of e.hashes ?? []) TIMES.set(h, (TIMES.get(h) ?? 0) + 1); }
/** Goes behind an address, so what was there without its image isn't used again. */
export const again = (hash: string) => { const n = TIMES.get(hash); return n ? `?again=${n}` : ""; };
