/** What somebody did on a board to get where they are: the clicks and the typing, in order. Pure, for the page and the service. */

/** `at` is an element's data-id. What a script made has none: then it is the nearest one that has, and the way down from there, as in "e12/0/2". */
export type Step = { do: "click"; at: string; name: string } | { do: "type"; at: string; name: string; text: string } | { do: "key"; at: string; name: string; key: string };
/** Where a comment was made: after which steps, and on what inside its element, if a script made that. */
export type Trail = { steps: Step[]; inside?: string; made?: string };

export const MOST_STEPS = 200;
const AT = /^[\w.:-]{0,80}(\/\d{1,5}){0,60}$/;
const str = (x: unknown, most: number) => (typeof x === "string" ? x.slice(0, most) : "");

/** Steps come from a board's own page, which runs what an agent wrote. Only what looks like a step gets through. */
export function stepsOf(x: unknown): Step[] {
  if (!Array.isArray(x) || x.length > MOST_STEPS) return [];
  const out: Step[] = [];
  for (const s of x) {
    if (typeof s !== "object" || s === null || typeof s.at !== "string" || !AT.test(s.at)) return [];
    const at = s.at as string, name = str(s.name, 60).replace(/\s+/g, " ").trim();
    if (s.do === "click") out.push({ do: "click", at, name });
    else if (s.do === "type" && typeof s.text === "string") out.push({ do: "type", at, name, text: str(s.text, 2000) });
    else if (s.do === "key" && typeof s.key === "string" && /^(\w{1,20}| )$/.test(s.key)) out.push({ do: "key", at, name, key: s.key });
    else return [];
  }
  return out;
}
export function trailOf(x: unknown): Trail | null {
  if (typeof x !== "object" || x === null) return null; const t = x as Record<string, unknown>, steps = stepsOf(t.steps);
  const inside = typeof t.inside === "string" && /^\d{1,5}(\/\d{1,5}){0,60}$/.test(t.inside) ? t.inside : undefined;
  return steps.length || inside ? { steps, ...(inside ? { inside, made: str(t.made, 400) } : {}) } : null;
}
export const sameSteps = (a: Step[], b: Step[]) => a.length === b.length && a.every((s, i) => { const o = b[i]!; return s.do === o.do && s.at === o.at && (s.do !== "type" || s.text === (o as typeof s).text) && (s.do !== "key" || s.key === (o as typeof s).key); });

const TIMES = ["", "", "twice", "three times", "four times", "five times", "six times"];
const VERB = { click: "clicking", type: "typing", key: "pressing" };
/** "After clicking Add three times, then Basket". */
export function wordsFor(steps: Step[], most = 4): string {
  const parts: { do: Step["do"]; what: string; n: number }[] = [];
  for (const s of steps) {
    const what = s.do === "type" ? `“${s.text.length > 24 ? `${s.text.slice(0, 24)}…` : s.text}” in ${s.name || "a field"}` : s.do === "key" ? s.key.replace(/^ $/, "Space").replace(/([a-z])([A-Z])/g, "$1 $2") : s.name || "something";
    const last = parts[parts.length - 1]; if (last && last.do === s.do && last.what === what) last.n++; else parts.push({ do: s.do, what, n: 1 });
  }
  if (!parts.length) return "";
  const shown = parts.slice(0, parts.length > most ? most - 1 : most), rest = parts.length - shown.length;
  return `After ${shown.map((p, i) => `${i ? "then " : ""}${i && shown[i - 1]!.do === p.do ? "" : `${VERB[p.do]} `}${p.what}${p.n > 1 ? ` ${TIMES[p.n] ?? `${p.n} times`}` : ""}`).join(", ")}${rest ? `, and ${rest} more` : ""}`;
}

export const forAgent = (steps: Step[]) => JSON.stringify(steps.map(s => (s.do === "click" ? { click: s.at } : s.do === "type" ? { type: s.at, text: s.text } : { key: s.key, ...(s.at ? { at: s.at } : {}) })));
