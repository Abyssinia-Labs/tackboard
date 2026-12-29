/** What the other Macs mean for what you look at here: designs that are on their way, and a project that may be the same one. */
import { createContext } from "preact";
import { useContext, useEffect, useState } from "preact/hooks";
import type { Macs } from "./devices";
import { type Overview, agentName, api, count } from "./lib";
import { may } from "./wire";

/** Null on a phone, and until it is known. */
export const MacsCtx = createContext<{ m: Macs; act: (what: string, b: object) => Promise<boolean> } | null>(null);
/** Asked once for the whole page, and again when something changes. */
export function useMacs() {
  const [m, set] = useState<Macs | null>(null);
  useEffect(() => {
    if (!may("mac-same")) return; let late = 0, on = true; const look = () => void api<Macs>("macs").then(m => { if (on) set(m); }, () => {}), soon = () => { late ||= window.setTimeout(() => { late = 0; look(); }, 300); };
    look(); addEventListener("changed", soon); return () => { on = false; clearTimeout(late); removeEventListener("changed", soon); };
  }, []);
  return m && { m, act: async (what: string, b: object) => { try { set(await api<Macs>(what, b)); return true; } catch { return false; } } };
}

/** Codex opened a folder here that has the name of a project on the other Mac, and nothing says whether it is the same one. */
export function SameOne({ left }: { left: number }) {
  const x = useContext(MacsCtx), [busy, hold] = useState(false), a = x?.m.asks[0]; if (!x || !a) return null;
  const say = async (same: boolean) => { hold(true); await x.act("mac-same", { id: a.id, same }); hold(false); };
  return <section class="slip same-one" aria-label="A project on both Macs" style={{ left }}><p class="same-q"><i class="dot" aria-hidden="true" /><b>Is this the same {a.name}?</b></p>
    <p>{a.who ? agentName(a.who) : "An agent"} opened a folder called {a.name} on this Mac. {a.mac} has a project with that name, and {a.one ? "only one of the two has" : "neither has"} a repository to compare.</p>
    <div class="does"><button type="button" class="btn main" disabled={busy} onClick={() => void say(true)}>Same project</button><button type="button" class="btn" disabled={busy} onClick={() => void say(false)}>Keep them apart</button></div></section>;
}

type Coming = Macs["coming"][number];
/** Once each, also when two Macs have more of it. The one that is awake counts. */
const once = (all: Coming[]) => [...Map.groupBy(all, c => c.design).values()].map(cs => cs.find(c => c.here) ?? cs[0]!);
/** What is still to come of a design that is here. */
export const moreOf = (m: Macs | undefined, id: number) => once((m?.coming ?? []).filter(c => c.id === id))[0] ?? null;
const Without = ({ c }: { c: Coming }) => { const x = useContext(MacsCtx); return c.here || c.without ? null : <button type="button" class="btn" title="Agents don’t wait for it any more" onClick={() => void x?.act("mac-without", { design: c.design })}>Go on without it</button>; };
/** In a design, above what is next. */
export function Missing({ id }: { id: number }) {
  const c = moreOf(useContext(MacsCtx)?.m, id); return c && <div class="missing"><p>{c.here ? `More of it is on its way from ${c.from}.` : `Its last changes are missing. They come when ${c.from} is back.`}</p><Without c={c} /></div>;
}
/** The same in its row on the first page. */
export function MoreOf({ id }: { id: number }) { const c = moreOf(useContext(MacsCtx)?.m, id); return c && <><span>{c.here ? `More is on its way from ${c.from}` : "Its last changes are missing"}</span><Without c={c} /></>; }

const MOST = 6;
/** Designs that aren't here at all yet. */
export const notHere = (m: Macs | undefined, project?: string) => once((m?.coming ?? []).filter(c => c.id === null && (project === undefined || c.project === project)));
export function OnTheirWay({ project }: { project?: string }) {
  const all = notHere(useContext(MacsCtx)?.m, project), now = all.filter(c => c.here), later = all.filter(c => !c.here); if (!all.length) return null;
  return <section class="coming" aria-label="On their way">{later.slice(0, MOST).map(c => <div key={c.design} class="feature"><div class="about-it">{project === undefined && <span class="of-it">{c.project}</span>}<h2>{c.name}</h2></div><div class="when"><p>It isn’t here yet. It comes when {c.from} is back.</p><Without c={c} /></div></div>)}
    {later.length > MOST && <p>{later.length - MOST} more come when {later[0]!.from} is back.</p>}
    {now.length > 0 && <p role="status">{now.length === 1 ? `${now[0]!.name} is` : `${count(now.length, "design")} are`} on {now.length === 1 ? "its" : "their"} way from {[...new Set(now.map(c => c.from))].join(" and ")}.</p>}</section>;
}
/** A link from the other Mac can be quicker than its design. */
export const comingAt = (m: Macs | undefined, ref: string | null) => notHere(m).find(c => c.ref === ref) ?? null;
/** Whether a project goes to the other Macs. Undefined where there are none. */
export const staysHere = (m: Macs | undefined, p: Overview[number]) => (m?.macs.length ? !!p.only : undefined);
