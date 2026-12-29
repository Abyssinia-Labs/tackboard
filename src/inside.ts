/**
 * Runs inside the frame in which a board can be used. It is sent there as text, so it can't use anything outside itself.
 *
 * What an agent wrote is not trusted. The board is put together first with everything that could run held back: its fonts
 * and pictures load. Then the network is cut for good, that is checked, and only then do the board's own scripts start.
 * The frame has no origin, so it can't reach Tackboard either. What it says to the page is a claim, and is read as one.
 *
 * One thing is left: a script can still send its own frame to another address. The browser refuses to load it, but Chrome
 * connects to the name first, so the name alone gets out. The page then stops the board for good: see `left` in use.tsx.
 */
import type { Step } from "./steps";

export type Rect4 = { x: number; y: number; w: number; h: number };
export type Snap = { html: string; scroll: [string, number, number][]; at: { x: number; y: number } | null; steps: Step[] };
export type Reached = { done: number; of: number };
/** From the frame to the page. */
export type Tell =
  | { is: "ready" } | { is: "left"; from: string } | { is: "unsealed" } | { is: "reached"; reached: Reached; works: number } | { is: "steps"; steps: Step[] } | { is: "snap"; id: number; snap: Snap }
  | { is: "dead"; at: string; name: string; x: number; y: number; out: string | null; blank: boolean; works: Rect4[] } | { is: "touched" } | { is: "go"; board: string } | { is: "key"; key: string; meta: boolean };
/** From the page to the frame. */
export type Ask = { ask: "begin"; steps: Step[] } | { ask: "snap"; id: number };

export function inside(start: { html: string; images: Record<string, string>; most: number }): void {
  const w = window as any, d = document, up = window.parent, alone = up === window, wait = (ms: number) => new Promise<void>(ok => setTimeout(ok, ms)), soon = window.setTimeout.bind(window);
  const send = up.postMessage.bind(up), tell = (m: unknown) => { if (!alone) send({ tackboard: m }, "*"); };
  const listen = EventTarget.prototype.addEventListener, errors: string[] = [], note = (s: string) => { if (errors.length < 8 && !errors.includes(s)) errors.push(s.slice(0, 300)); };
  const me = d.currentScript!;
  // Said on the way out. A script can leave before the frame has loaded, and then the page sees only one load, like any other. The browser may not know any more which frame said it, so it says so itself.
  const from = me.dataset.from ?? location.pathname.split("/").pop()!; listen.call(window, "pagehide", () => tell({ is: "left", from }));

  /* ---- put the board together, with nothing that runs ---- */
  const doc = new DOMParser().parseFromString(start.html, "text/html"), held: { at: Element; attrs: [string, string][]; text: string }[] = [], handlers: [Element, string, string][] = [];
  for (const e of doc.querySelectorAll("iframe, frame, object, embed, base, meta[http-equiv]")) e.remove();
  for (const e of doc.querySelectorAll("*")) for (const a of [...e.attributes]) if (/^on/i.test(a.name)) { handlers.push([e, a.name, a.value]); e.removeAttribute(a.name); }
  for (const s of doc.querySelectorAll("script")) { const at = doc.createElement("script"); at.type = "text/held"; held.push({ at, attrs: [...s.attributes].map(a => [a.name, a.value]), text: s.textContent ?? "" }); s.replaceWith(at); }
  for (const [from, to] of [[doc.documentElement, d.documentElement], [doc.body, d.body]] as const) { for (const a of from.attributes) to.setAttribute(a.name, a.value); for (const h of handlers) if (h[0] === from) h[0] = to; }
  d.head.append(...doc.head.childNodes); d.body.append(...doc.body.childNodes); me.remove();

  // A stylesheet from the web comes in through a rule instead, so that no link element is left: see below.
  for (const l of d.querySelectorAll<HTMLLinkElement>("link")) { if (l.relList.contains("stylesheet") && /^https:/.test(l.href)) { const r = d.createElement("style"); r.setAttribute("data-link", ""); r.textContent = `@import url(${JSON.stringify(l.href)}) ${l.media};`; l.replaceWith(r); } else l.remove(); }
  for (const t of d.querySelectorAll("template")) for (const e of t.content.querySelectorAll("link, iframe, frame, object, embed, base, meta")) e.remove();

  const latin = (r: string) => !r || r === "U+0-10FFFF" || /U\+0{1,4}(-|\b)/i.test(r);
  const drawn = async () => {
    for (const i of d.images) if (i.loading === "lazy") i.loading = "eager";
    while ([...d.images].some(i => !i.complete)) await wait(20);
    await d.fonts.ready;
    // A font that only shows later, in a menu that is still closed, could not load any more then.
    await Promise.all([...d.fonts].filter(f => f.status === "unloaded" && latin(f.unicodeRange)).slice(0, 24).map(f => f.load().catch(() => {}))); await d.fonts.ready;
  };

  /* ---- cut the network, and check that it is cut ---- */
  /** What can ask for something from elsewhere, or hold a page that can. Chrome fetches some links whatever the rules say. */
  const NOT = /<(\/?)((?:[\w.-]*:)?(?:link|iframe|frame|frameset|object|embed|portal|fencedframe|base|meta|webview))(?![\w-])/gi, ENTITY = /<!ENTITY/gi, NEVER = /^(link|iframe|frame|frameset|object|embed|portal|fencedframe|base|meta|webview)$/i;
  const never = (on: object, n: string) => { try { Object.defineProperty(on, n, { value: undefined, configurable: false, writable: false }); } catch {} };
  const seal = async () => {
    const types = w.trustedTypes; if (!types) return false;
    const cut = new Promise<boolean>(ok => { const f = (e: SecurityPolicyViolationEvent) => { if (e.blockedURI.includes("sealed.invalid")) { d.removeEventListener("securitypolicyviolation", f); ok(true); } }; d.addEventListener("securitypolicyviolation", f); soon(() => ok(false), 1500); });
    // Every piece of HTML a script makes comes through here, and nobody else can make such a policy.
    types.createPolicy("default", { createHTML: (s: string) => `${s}`.replace(ENTITY, "<!none").replace(NOT, "<$1x-$2"), createScript: (s: string) => s, createScriptURL: (s: string) => s });
    const m = d.createElement("meta"); m.httpEquiv = "Content-Security-Policy"; m.content = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data: blob:; media-src data: blob:; require-trusted-types-for 'script'; trusted-types default"; d.head.prepend(m);
    new Image().src = "https://sealed.invalid/";
    if (!(await cut)) return false; m.remove(); // It stays in force without its element.
    const probe = d.createElement("div"); probe.innerHTML = "<link><iframe></iframe>"; if (probe.querySelector("link, iframe") || !probe.querySelector("x-link")) return false;
    for (const n of ["createElement", "createElementNS"] as const) { const make = Document.prototype[n] as any; Object.defineProperty(Document.prototype, n, { value(this: Document, ...a: any[]) { const i = n === "createElement" ? 0 : 1, tag = `${a[i]}`; if (NEVER.test(tag.replace(/^.*:/, ""))) note(`A board can't use <${tag}> while it is used`); a[i] = NEVER.test(tag.replace(/^.*:/, "")) ? "x-none" : tag; return make.apply(this, a); }, configurable: false, writable: false }); }
    for (const n of ["write", "writeln", "open"]) never(Document.prototype, n);
    for (const on of [Element.prototype, ShadowRoot.prototype, Document.prototype, Document]) for (const n of Object.getOwnPropertyNames(on)) if (/HTML(Unsafe)?$/.test(n) && !/^(innerHTML|outerHTML|insertAdjacentHTML|getHTML)$/.test(n)) never(on, n);
    // These don't go through those rules.
    for (const n of Object.getOwnPropertyNames(window)) if (/^(webkit)?RTC|^WebTransport|^WebSocketStream|^XSLTProcessor$/.test(n)) never(window, n);
    return true;
  };

  /* ---- where something is ---- */
  const quote = (id: string) => `[data-id="${CSS.escape(id)}"]`, counts = (e: Element) => !/^(script|style|noscript|template|x-none)$/i.test(e.tagName);
  const own = (e: Element) => { const id = e.getAttribute("data-id"); return id && d.querySelector(quote(id)) === e ? id : null; }; // A copy a script made of an element isn't that element.
  const placeOf = (e: Element): string => { const way: number[] = []; let x: Element | null = e; for (; x && x !== d.body; x = x.parentElement) { const id = own(x); if (id) return [id, ...way].join("/"); way.unshift([...(x.parentElement?.children ?? [])].filter(counts).indexOf(x)); } return ["", ...way].join("/"); };
  const at = (place: string): HTMLElement | null => { const [id, ...way] = place.split("/"); let e: Element | null | undefined = id ? d.querySelector(quote(id)) : d.body; for (const i of way) e = e && [...e.children].filter(counts)[Number(i)]; return (e as HTMLElement) ?? null; };
  const WHOLE = "a, button, [role=button], [role=tab], [role=menuitem], [role=option], [role=switch], [role=checkbox], input, select, textarea, label, summary";
  const nameOf = (e: Element): string => { const last = e.lastElementChild, count = last && !last.nextSibling?.textContent?.trim() && /^\s*\d+\s*$/.test(last.textContent ?? "") ? last.textContent!.trim() : null, l = (e as HTMLInputElement).labels?.[0], t = (e.getAttribute("aria-label") || l?.innerText || e.getAttribute("placeholder") || e.getAttribute("alt") || ((e as HTMLElement).innerText ?? e.textContent ?? "").split("\n").find(x => /[\p{L}\p{N}]/u.test(x)) || e.getAttribute("title") || "").replace(/\s+/g, " ").trim().replace(/ (\d+)$/, (x, n) => (n === count ? "" : x)); return t.length > 32 ? `${t.slice(0, 32).replace(/\s+\S*$/, "")}…` : t; };
  const isField = (e: Element | null): e is HTMLInputElement => !!e?.matches?.("textarea, select, [contenteditable]:not([contenteditable=false]), input:not([type=checkbox], [type=radio], [type=button], [type=submit], [type=reset], [type=image], [type=file])");

  /* ---- what reacts ---- */
  const slug = (to: string | null) => /^(?:\.\/)?([a-z0-9][a-z0-9-]*)(?:\.html)?$/.exec(to ?? "")?.[1];
  const PRESS = /^(click|mousedown|mouseup|pointerdown|pointerup|touchstart|touchend|dblclick)$/, heard = new WeakSet<EventTarget>(); let far = false;
  const wide = (e: EventTarget) => !(e instanceof Element) || e === d.body || e === d.documentElement || (r => r.width * r.height > innerWidth * innerHeight * .9)(e.getBoundingClientRect());
  EventTarget.prototype.addEventListener = function (this: EventTarget, type: string, ...rest: any[]) { const me = this ?? window; if (PRESS.test(type) && rest[0]) { heard.add(me); if (wide(me)) far = true; } return (listen as any).call(me, type, ...rest); } as any;
  const hears = (e: Element) => heard.has(e) || !!(e as HTMLElement).onclick || !!(e as HTMLElement).onpointerdown || !!(e as HTMLElement).onmousedown;
  const native = (e: Element) => (e.matches("a[href], area[href]") && (!!slug(e.getAttribute("href")) || /^(#.|javascript:)/i.test(e.getAttribute("href")!))) || e.matches("summary, input:not([type=button], [type=reset], :disabled), select:enabled, textarea:enabled, [popovertarget], [commandfor], video[controls], audio[controls], [contenteditable]:not([contenteditable=false])") || (e as HTMLLabelElement).control != null || (e.matches("button:not([type=button]), input[type=submit]") && !!(e as HTMLButtonElement).form);
  const works = (): Rect4[] => {
    const out: Rect4[] = [];
    for (const e of d.querySelectorAll<HTMLElement>("body *")) {
      if (out.length >= 80) break; if (wide(e) || !(native(e) || hears(e) || (far && e.matches("button, [role=button], [role=tab], [role=menuitem], [role=option], [role=switch]"))) || e.closest("[inert]")) continue;
      const r = e.getBoundingClientRect(); if (r.width < 4 || r.height < 4 || r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth || r.top >= innerHeight || (e.checkVisibility && !e.checkVisibility({ opacityProperty: true, visibilityProperty: true } as any))) continue;
      const top = d.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2))); if (top && !e.contains(top) && !top.contains(e)) continue; // Behind something that is open.
      out.push({ x: r.left, y: r.top, w: r.width, h: r.height });
    }
    return out;
  };

  /* ---- remember what the person does ---- */
  let steps: Step[] = [], over = false, moved = 0, replaying = false, pointer: { x: number; y: number } | null = null, label: { of: Element; at: number } | null = null, pressed: Step | null = null;
  /** Clicks of which it isn't known yet whether they did anything. */
  const unsure = new Map<Step, () => boolean>();
  const push = (s: Step) => { if (replaying || over) return; if (steps.length >= start.most) { over = true; steps = []; } else steps.push(s); tell({ is: "steps", steps }); };
  const drop = (s: Step) => { const i = steps.indexOf(s); if (i >= 0) { steps.splice(i, 1); tell({ is: "steps", steps }); } };
  const mind = () => {
    new MutationObserver(() => { moved++; }).observe(d, { subtree: true, childList: true, attributes: true, characterData: true });
    const on = (t: string, f: (e: any) => void, capture = true) => listen.call(window, t, f as EventListener, { capture, passive: false } as any);
    on("error", e => { if (e.message) note(`${e.message}${e.lineno ? ` (line ${e.lineno} of its script)` : ""}`); }); on("unhandledrejection", e => note(`Unhandled: ${e.reason?.message ?? e.reason}`));
    listen.call(d, "securitypolicyviolation", ((e: SecurityPolicyViolationEvent) => note(`Blocked, since a board has no network while it is used: ${e.blockedURI}`)) as EventListener);
    for (const t of ["input", "change", "toggle", "submit", "scroll"]) on(t, () => { moved++; });
    on("focusin", e => { if (isField(e.target)) moved++; });
    on("pointermove", e => { pointer = { x: e.clientX, y: e.clientY }; }); listen.call(d.documentElement, "pointerleave", () => { pointer = null; }); on("pointerdown", e => { if (e.isTrusted) { pointer = { x: e.clientX, y: e.clientY }; tell({ is: "touched" }); } });

    on("click", e => {
      if (!e.isTrusted || !(e.target instanceof Element)) return; pressed = null;
      const hit = e.target as Element, t = hit.closest(WHOLE) ?? hit; if (label && (t as HTMLInputElement).labels && [...((t as HTMLInputElement).labels ?? [])].includes(label.of as HTMLLabelElement) && performance.now() - label.at < 60) return; // The second click a label makes by itself.
      const l = hit.closest("label"); label = l && { of: l, at: performance.now() };
      const s: Step = { do: "click", at: placeOf(hit), name: nameOf(t) }, was = moved, path = e.composedPath() as EventTarget[]; let sure = isField(t) || t.matches("option"); if (!sure) push(s);
      for (const x of path) if (x instanceof Element && !wide(x) && (native(x) || hears(x))) sure = true;
      const idle = () => !sure && moved === was && !e.defaultPrevented; if (!isField(t)) unsure.set(s, idle);
      soon(() => { unsure.delete(s); if (!idle()) return; drop(s); const r = t.getBoundingClientRect(); tell({ is: "dead", at: s.at, name: s.name, x: e.clientX, y: e.clientY, out: null, blank: wide(t) || r.width * r.height > innerWidth * innerHeight * .4, works: works() }); }, 220);
    });
    // Last of all, when nothing on the board has taken the click for itself.
    on("click", e => {
      const a = e.target instanceof Element ? e.target.closest("a[href], area[href]") : null; if (!a || e.defaultPrevented) return; const to = (a.getAttribute("href") ?? "").trim();
      if (/^javascript:/i.test(to)) return; e.preventDefault();
      if (to.startsWith("#")) { location.replace(to); moved++; return; }
      const b = slug(to); if (b) return leave(b);
      if (e.isTrusted) { steps.pop(); tell({ is: "steps", steps }); let out = to; try { out = new URL(to).host || to; } catch {} tell({ is: "dead", at: placeOf(a), name: nameOf(a), x: e.clientX, y: e.clientY, out: out.slice(0, 80), blank: false, works: works() }); }
    }, false);
    on("submit", e => { const f = e.target as HTMLFormElement; if (e.defaultPrevented || (e.submitter?.getAttribute("formmethod") ?? f.getAttribute("method")) === "dialog") return; e.preventDefault(); const b = slug(e.submitter?.getAttribute("formaction") ?? f.getAttribute("action")); if (b) leave(b); }, false);

    on("input", e => {
      const t = e.target; if (!e.isTrusted || !isField(t)) return; const secret = (t as HTMLInputElement).type === "password", text = t.isContentEditable ? t.innerText : secret ? "•".repeat(t.value.length) : t.value, place = placeOf(t), last = steps[steps.length - 1];
      if (last?.do === "type" && last.at === place) { last.text = text; tell({ is: "steps", steps }); } else push({ do: "type", at: place, name: nameOf(t), text });
    });
    let open = false, before = 0;
    on("keydown", e => {
      if (!e.isTrusted) return; before = moved; open = !!d.querySelector("dialog[open], [popover]:popover-open"); const t = e.target as Element; pressed = null;
      if (!e.metaKey && !e.ctrlKey && !e.altKey && (/^(Escape|Enter|Arrow\w+|Home|End|PageUp|PageDown|Tab)$/.test(e.key) || !isField(t)) && e.key.length < 20 && !/^(Shift|Meta|Control|Alt|CapsLock)$/.test(e.key)) pressed = { do: "key", at: t === d.body ? "" : placeOf(t), name: t === d.body ? "" : nameOf(t), key: e.key };
    });
    on("keyup", () => { if (pressed && moved !== before) push(pressed); pressed = null; });
    // Keys the board has no use for are Tackboard's. Only those that decide nothing are passed on.
    on("keydown", e => {
      if (!e.isTrusted || e.defaultPrevented || e.isComposing) return; const t = e.target as Element, meta = e.metaKey || e.ctrlKey;
      if (meta) { if (e.key === "k") { e.preventDefault(); tell({ is: "key", key: "k", meta: true }); } return; } if (e.altKey) return;
      if (e.key === "Escape") { if (isField(t)) { (t as HTMLElement).blur(); return; } const was = moved; if (!open) soon(() => { if (moved === was) tell({ is: "key", key: "Escape", meta: false }); }, 40); return; }
      if (isField(t)) return;
      if (/^[bcrus0?]$/.test(e.key)) tell({ is: "key", key: e.key, meta: false });
      else if (/^( |ArrowUp|ArrowDown)$/.test(e.key) && t === d.body && d.documentElement.scrollHeight <= innerHeight + 1) { e.preventDefault(); tell({ is: "key", key: e.key, meta: false }); }
    }, false);
  };
  const leave = (board: string) => { soon(() => tell({ is: "go", board }), 0); };

  /* ---- do it again ---- */
  const settle = async () => { await wait(0); await Promise.race([new Promise<void>(ok => requestAnimationFrame(() => requestAnimationFrame(() => ok()))), wait(60)]); for (let i = 0; i < 12; i++) { const was = moved; await wait(16); if (moved === was) break; } };
  const again = async (list: Step[]): Promise<Reached> => {
    replaying = true; let done = 0;
    try {
      for (const s of list) {
        const e = s.at ? at(s.at) : d.body; if (!e?.isConnected) break; const r = e.getBoundingClientRect(), p = { bubbles: true, cancelable: true, composed: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, view: window };
        if (s.do === "click") {
          if (!(e.checkVisibility?.() ?? true)) break;
          for (const [t, K] of [["pointerdown", PointerEvent], ["mousedown", MouseEvent], ["pointerup", PointerEvent], ["mouseup", MouseEvent]] as const) e.dispatchEvent(new K(t, p)); if (isField(e)) e.focus({ preventScroll: true });
          if (typeof e.click === "function") e.click(); else e.dispatchEvent(new MouseEvent("click", p));
        } else if (s.do === "type") {
          if (!isField(e)) break; e.focus({ preventScroll: true });
          if (e.isContentEditable) e.innerText = s.text; else { const kind = e.tagName === "TEXTAREA" ? HTMLTextAreaElement : e.tagName === "SELECT" ? HTMLSelectElement : HTMLInputElement; Object.getOwnPropertyDescriptor(kind.prototype, "value")!.set!.call(e, s.text); }
          e.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true })); e.dispatchEvent(new Event("change", { bubbles: true }));
        } else {
          const go = e.dispatchEvent(new KeyboardEvent("keydown", { key: s.key, code: s.key, bubbles: true, cancelable: true, composed: true })); e.dispatchEvent(new KeyboardEvent("keyup", { key: s.key, code: s.key, bubbles: true, composed: true }));
          if (go && s.key === "Enter" && isField(e) && e.tagName === "INPUT") e.form?.requestSubmit();
          if (go && s.key === "Escape") { const top = [...d.querySelectorAll<HTMLElement>("dialog:modal, [popover]:popover-open")].pop(); if (top instanceof HTMLDialogElement) top.close(); else top?.hidePopover(); }
        }
        done++; await settle();
      }
    } finally { replaying = false; }
    steps = list.slice(0, done); return { done, of: list.length };
  };

  /* ---- hold still ---- */
  const snap = (): Snap => {
    for (const [s, idle] of unsure) if (idle()) drop(s);
    const live = [...d.documentElement.querySelectorAll("*")], copy = d.documentElement.cloneNode(true) as HTMLElement, twin = [...copy.querySelectorAll("*")], scroll: Snap["scroll"] = [], gone: Element[] = [];
    live.forEach((e, i) => {
      const c = twin[i]!; if (/^(script|noscript|template)$/i.test(e.tagName) || (e.tagName === "META" && e.hasAttribute("http-equiv"))) { gone.push(c); return; }
      if (e.scrollTop || e.scrollLeft) scroll.push([placeOf(e), e.scrollTop, e.scrollLeft]);
      if (e instanceof HTMLInputElement) { if (e.type === "checkbox" || e.type === "radio") c.toggleAttribute("checked", e.checked); else if (e.type !== "file") c.setAttribute("value", e.type === "password" ? "•".repeat(e.value.length) : e.value); }
      else if (e instanceof HTMLTextAreaElement) c.textContent = e.value; else if (e instanceof HTMLOptionElement) c.toggleAttribute("selected", e.selected);
      else if (e instanceof HTMLStyleElement && !e.textContent?.trim() && e.sheet) try { c.textContent = [...e.sheet.cssRules].map(r => r.cssText).join("\n"); } catch {}
      else if (e instanceof HTMLCanvasElement) try { const p = d.createElement("img"); for (const a of e.attributes) p.setAttribute(a.name, a.value); p.src = e.toDataURL(); c.replaceWith(p); } catch {}
      // What lies on top of everything does so only while a script holds it there.
      if (e.matches("dialog:modal, [popover]:popover-open")) {
        const r = e.getBoundingClientRect(), s = getComputedStyle(e), b = getComputedStyle(e, "::backdrop"), n = 2147483000 + i % 600;
        c.setAttribute("style", `${c.getAttribute("style") ?? ""};display:${s.display};position:fixed;inset:auto;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;max-width:none;max-height:none;box-sizing:border-box;margin:0;z-index:${n + 1}`); c.removeAttribute("popover");
        if (e.matches("dialog:modal")) { const v = d.createElement("div"); v.setAttribute("style", `position:fixed;inset:0;z-index:${n};background:${b.background}`); v.setAttribute("data-veil", ""); c.before(v); }
      }
      for (const a of [...c.attributes]) if (/^on/i.test(a.name)) c.removeAttribute(a.name);
    });
    for (const c of gone) c.remove(); let html = copy.outerHTML; for (const [path, data] of Object.entries(start.images)) html = html.split(data).join(path);
    return { html, scroll, at: pointer, steps };
  };

  /* ---- begin ---- */
  const run = async () => {
    // Pages like these expect somewhere to keep things. Here that lasts as long as the frame does.
    const shelf = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(String(k)) ?? null, setItem: (k: string, v: unknown) => { m.set(String(k), String(v)); }, removeItem: (k: string) => { m.delete(String(k)); }, clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; } }; };
    for (const n of ["localStorage", "sessionStorage"]) Object.defineProperty(window, n, { value: shelf(), configurable: true });
    w.openBoard = (name: unknown) => { const b = slug(String(name)); if (b) leave(b); else note(`openBoard takes a board's short name, not ${String(name).slice(0, 60)}`); };
    HTMLFormElement.prototype.submit = function () { const b = slug(this.getAttribute("action")); if (b) leave(b); else note("A form isn't sent anywhere from a board"); };
    mind(); for (const [e, n, v] of handlers) e.setAttribute(n, v);
    for (const h of held) { const s = d.createElement("script"); for (const [n, v] of h.attrs) s.setAttribute(n, v); if (s.hasAttribute("src")) note(`Scripts from elsewhere don't load: ${s.getAttribute("src")}`); s.textContent = h.text; h.at.replaceWith(s); }
    await wait(0); d.dispatchEvent(new Event("DOMContentLoaded", { bubbles: true })); window.dispatchEvent(new Event("load")); await settle();
  };
  const begin = async (list: Step[]) => { const reached = await again(list); tell({ is: "steps", steps }); tell({ is: "reached", reached, works: works().length }); return reached; };
  const all = (async () => { await Promise.race([drawn(), wait(4000)]); if (!(await seal())) { tell({ is: "unsealed" }); return false; } await run(); return true; })();
  if (alone) Object.defineProperty(window, "tackboardRun", { value: async (list: Step[]) => ((await all) ? { ...(await again(list)), errors } : null), configurable: false, writable: false });
  else {
    listen.call(window, "message", ((e: MessageEvent) => { if (e.source !== up) return; e.stopImmediatePropagation(); const m = e.data as Ask; if (m?.ask === "begin") void begin(m.steps); else if (m?.ask === "snap") tell({ is: "snap", id: m.id, snap: snap() }); }) as EventListener);
    void all.then(ok => { if (ok) tell({ is: "ready" }); });
  }
}

/** The page for that frame. */
export function usable(html: string, images: Record<string, string>, most: number): string {
  let full = html; for (const [path, data] of Object.entries(images)) full = full.split(path).join(data);
  return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0}</style></head><body><script>(${inside})(${JSON.stringify({ html: full, images, most }).replace(/</g, "\\u003c").replace(/\u2028|\u2029/g, " ")})</script></body></html>`;
}
