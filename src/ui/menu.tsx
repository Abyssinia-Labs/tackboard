/**
 * What can be done with a project, a design or a board: rename and archive it, finish a design, and say where a board belongs.
 * It needs only the thing's address and name, so it goes beside any title or row.
 */
import { createContext } from "preact";
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Kind } from "../store";
import { type App, HOME, readRoute } from "./lib";
import { NO_MOVE } from "../left-out";
import { Icon, Key, Panel } from "./parts";
import { may } from "./wire";

export const Does = createContext<Pick<App, "go" | "act" | "say">>(null!);
const WIDE = 264;

/** Nothing where none of it may be done. */
export const More = (p: Parameters<typeof Menu>[0]) => (may("rename") ? <Menu {...p} /> : null);
function Menu({ kind, at, name, done, first, groups, stays, only }: { /** It can't be moved for now, because other Macs are connected. */ stays?: boolean; kind: Kind; /** Whether a project stays on this Mac. Undefined where there is no other. */ only?: boolean; /** Its address, such as "loaf/order-page". */ at: string; name: string; /** Whether a design is finished. */ done?: boolean; /** Whether a board is one to look at first. */ first?: boolean; /** Where a board can be moved to. */ groups?: { slug: string; name: string }[] }) {
  const { go, act, say } = useContext(Does), [open, set] = useState<{ x: number; y: number } | null>(null), [text, setText] = useState<string | null>(null), [busy, setBusy] = useState(false), /** A name is being given: to this, or to a new group for it. */ [anew, setAnew] = useState(false), [moving, setMoving] = useState(false);
  const me = useRef<HTMLButtonElement>(null), field = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { if (text === null) return; field.current?.focus(); field.current?.select(); }, [text === null]);
  // A panel leaves clicks on what opens another one to that button. This menu makes way for it.
  useEffect(() => {
    if (!open) return; const f = (e: PointerEvent) => { const to = (e.target as Element).closest?.("[data-opens]"); if (to && to !== me.current && !to.closest(".menu")) set(null); };
    document.addEventListener("pointerdown", f, true); return () => document.removeEventListener("pointerdown", f, true);
  }, [!open]);
  const show = (on: boolean) => { const r = me.current!.getBoundingClientRect(); setText(null); setAnew(false); setMoving(false); set(on ? { x: Math.max(8, Math.min(r.left - 6, innerWidth - WIDE - 8)), y: Math.min(r.bottom + 4, innerHeight - (groups ? 230 : 200)) } : null); };
  const rename = async () => { if (busy || !text?.trim()) return; setBusy(true); const ok = await act("rename", { ref: at, name: text }); setBusy(false); if (ok) show(false); };
  // It never goes below the window: the menu moves up, and so does the list of groups beside it.
  useLayoutEffect(() => {
    const at = me.current?.parentElement?.querySelector<HTMLElement>(".menu-at"), fly = at?.querySelector<HTMLElement>(".fly:not(.within)"), up = (e: HTMLElement | null | undefined, from: number) => { const over = e ? e.getBoundingClientRect().bottom - innerHeight + 8 : 0; if (over > 0) e!.style.top = `${Math.round(from - over)}px`; };
    if (open) up(at, open.y); up(fly, -6);
  }, [!!open, moving, text === null]);
  const said = name.split(" · ").join(", ");
  const finish = async () => { if (busy) return; setBusy(true); const ok = await act("finish", { ref: at, done: !done }); setBusy(false); if (!ok) return; set(null); if (!done) say(`${name} is done. It stays under its project.`, () => void act("finish", { ref: at, done: false })); };
  const stay = async () => { if (busy) return; setBusy(true); const ok = await act("only-here", { ref: at, on: !only }); setBusy(false); if (!ok) return; set(null); say(only ? `${name} goes to your other Mac again.` : `${name} stays on this Mac from now on. What your other Mac has of it already stays there.`, () => void act("only-here", { ref: at, on: only })); };
  const look = async () => { if (busy) return; setBusy(true); const ok = await act("look", { ref: at, first: !first }); setBusy(false); if (ok) set(null); };
  /** Into another group, or a new one. */
  const move = async (to: { to: string } | { name: string }) => {
    if (busy || ("name" in to && !to.name.trim())) return; setBusy(true); let went: { ref: string; design: string } | null = null; const [p, d] = at.split("/"), ok = await act("move", { ref: at, ...to }, r => { went = r; return ""; }); setBusy(false); if (!ok) return;
    const { ref, design } = went!; set(null); say(`${said} is in ${design} now.`, () => void act("move", { ref, to: `${p}/${d}` }));
  };
  const archive = async () => {
    if (busy) return; setBusy(true); const ok = await act("archive", { ref: at }); setBusy(false); if (!ok) return;
    // Whoever was looking at it goes to the nearest thing that is still there.
    const r = readRoute(), here = r.ref ? `${r.ref}${r.board ? `/${r.board}` : ""}` : "";
    set(null); if (here === at || here.startsWith(`${at}/`)) go(kind === "board" ? { board: null } : { ...HOME });
    say(`${name} is archived. Archive, on the first page, brings it back.`);
  };
  const step = (e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "k") return set(null); // Finding goes on from here, as it does from the list of keys.
    e.stopPropagation(); if (text !== null) return; const on = document.activeElement as HTMLElement, side = on?.closest(".fly");
    // Right opens the list of groups and left closes it.
    if (e.key === "ArrowRight" && on?.matches("[aria-haspopup]")) { e.preventDefault(); setMoving(true); requestAnimationFrame(() => me.current?.parentElement?.querySelector<HTMLElement>(".fly [role=menuitem]")?.focus()); return; }
    if (e.key === "ArrowLeft" && side) { e.preventDefault(); setMoving(false); me.current?.parentElement?.querySelector<HTMLElement>(".menu [aria-haspopup]")?.focus(); return; }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return; e.preventDefault();
    const all = [...(side ?? e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("[role=menuitem]")].filter(x => side || !x.closest(".fly")), i = all.indexOf(document.activeElement as HTMLElement); all[(i + (e.key === "ArrowDown" ? 1 : all.length - 1) + (i < 0 && e.key === "ArrowUp" ? 1 : 0)) % all.length]?.focus();
  };
  return <span class={`more${open ? " open" : ""}`}>
    <button ref={me} type="button" class="dots" aria-haspopup="menu" aria-expanded={!!open} aria-label={`More for ${name}`} title="More" data-opens={open ? "" : undefined} onClick={() => show(!open)}><svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3" cy="8" r="1.500" /><circle cx="8" cy="8" r="1.500" /><circle cx="13" cy="8" r="1.500" /></svg></button>
    {open && <div class="menu-at" style={{ left: open.x, top: open.y, width: WIDE }} onKeyDown={step}><Panel label={name} cls="menu" close={() => set(null)}>
      {text === null ? <div role="menu" aria-label={name}>{first !== undefined && <button type="button" role="menuitem" onClick={() => void look()}>{first ? "Not one to look at first" : "Look at this first"}</button>}{done !== undefined && <button type="button" role="menuitem" onClick={() => void finish()}>{done ? "Open it again" : "Mark as done"}</button>}
          <button type="button" role="menuitem" data-first onClick={() => setText(name)}>Rename…</button>
          {only !== undefined && <button type="button" role="menuitem" onClick={() => void stay()}>{only ? "Share with my other Mac" : "Only on this Mac"}</button>}
          {groups && <div class="opens"><button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={moving} class={moving ? "on" : ""} onClick={() => setMoving(!moving)}><span class="n">Move to another group</span><Icon i="right" s={15} /></button>
            {moving && stays && <div class={`fly${open.x + WIDE * 2 + 6 > innerWidth ? " within" : ""}`} role="status"><p>{NO_MOVE}</p></div>}
            {moving && !stays && <div class={`fly${open.x + WIDE * 2 + 6 > innerWidth ? " within" : ""}`} role="menu" aria-label="Groups"><div class="all">{groups.map(g => <button key={g.slug} type="button" role="menuitem" onClick={() => void move({ to: `${at.split("/")[0]}/${g.slug}` })}>{g.name}</button>)}</div>{groups.length > 0 && <hr />}<button type="button" role="menuitem" onClick={() => { setAnew(true); setText(""); }}>A new group…</button></div>}</div>}
          <button type="button" role="menuitem" onClick={() => void archive()}>Archive</button></div>
        : <form class="form" onSubmit={e => { e.preventDefault(); void (anew ? move({ name: text }) : rename()); }}><label>{anew ? "A name for the new group" : "A new name"}<input ref={field} value={text} maxLength={80} onInput={e => setText(e.currentTarget.value)} /></label><p>{anew ? `${said} is the first screen in it.` : "Its address stays the same."}</p>
          <div class="does"><button class="btn main" disabled={!text.trim() || busy}>{anew ? "Move" : "Rename"} <Key>⏎</Key></button><button type="button" class="btn quiet" onClick={() => show(false)}>Cancel</button></div></form>}
    </Panel></div>}
  </span>;
}
