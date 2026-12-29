/** The one place where archived things are, and where they come back from. */
import type { ComponentChildren } from "preact";
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Away } from "../store";
import { ago, api, count } from "./lib";
import { Does } from "./menu";
import { Tile } from "./pictures";

const KIND = { project: "Project", design: "Design", board: "Board" } as const;
const about = (a: Away) => [a.inside ? `${KIND[a.kind]} in ${a.inside}` : KIND[a.kind], a.kind === "project" ? count(a.holds, "design") : a.kind === "design" ? count(a.holds, "board") : null, `archived ${ago(a.at).replace(/^Y/, "y")}`].filter(x => x).join(" · ");

/** Brings one thing back. If something else has its name by now, it asks for a new one first, in the same place. */
export function Back({ at, name, cls = "", done, children }: { at: string; name: string; cls?: string; done?: (name: string) => void; children: ComponentChildren }) {
  const { act } = useContext(Does), [text, setText] = useState<string | null>(null), [busy, setBusy] = useState(false), field = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { if (text !== null) { field.current?.focus(); field.current?.select(); } }, [text === null]);
  const back = async () => { if (busy) return; setBusy(true); const ok = await act("bring-back", text === null ? { ref: at } : { ref: at, name: text }, undefined, e => { if (!e.taken || text !== null) return false; setText(name); return true; }); setBusy(false); if (ok) done?.(text?.trim() || name); };
  if (text === null) return <button type="button" class={`btn ${cls}`} aria-label={`Bring back ${name}`} onClick={() => void back()}>{children}</button>;
  return <form class="form anew" onSubmit={e => { e.preventDefault(); void back(); }} onKeyDown={e => { e.stopPropagation(); if (e.key === "Escape") setText(null); }}>
    <label>Another one is called {name} now. A new name for this one<input ref={field} value={text} maxLength={80} onInput={e => setText(e.currentTarget.value)} /></label>
    <div class="does"><button class="btn main" disabled={!text.trim() || busy}>Bring back</button><button type="button" class="btn quiet" onClick={() => setText(null)}>Cancel</button></div></form>;
}

/** `since` changes when anything did, so the list is asked for again then, and only while it is open. */
export function Archive({ since }: { since: unknown }) {
  const { say } = useContext(Does), [list, set] = useState<Away[] | null>(null);
  useEffect(() => { let on = true; void api<Away[]>("archive").then(l => { if (on) set(l); }, () => {}); return () => { on = false; }; }, [since]);
  if (!list) return null;
  return <main class="archive"><h1>Archive</h1><p>{list.length ? "Nothing here is deleted. What you bring back is as it was." : "Nothing is archived. Rename and Archive are behind the three dots beside a name."}</p>
    {list.length > 0 && <ul>{list.map(a => <li key={a.ref}><Tile boards={a.cover ? [a.cover] : []} /><div><strong>{a.name}</strong><small>{about(a)}</small></div><Back at={a.ref} name={a.name} done={name => { set(l => l && l.filter(x => x.ref !== a.ref)); say(`${name} is back.`); }}>Bring back</Back></li>)}</ul>}</main>;
}
