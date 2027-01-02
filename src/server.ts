import { closeSync, existsSync, openSync, readFileSync, writeSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { ADDRESS_FOR_AGENTS, agents, connect, disconnect, isAgent } from "./agents";
import { APP, DEV, HOME, LOCAL, NameTaken, PORT, UserError, VERSION } from "./config";
import { Deliver } from "./deliver";
import { boardCsp, usableCsp } from "./frames";
import { Images } from "./images";
import { usable } from "./inside";
import { appHere, clicked, linksHere, openInApp, placeIn, setLinksHere } from "./links";
import { Mcp } from "./mcp";
import { allowed } from "./phones/allowed";
import { Hub } from "./hub";
import { NO_MOVE } from "./left-out";
import { Macs } from "./macs/macs";
import { markOf } from "./macs/mark";
import { Shared } from "./macs/shared";
import { Both } from "./phones/both";
import { Numbers } from "./phones/numbers";
import { Phones } from "./phones/phones";
import { Shots, browserHere } from "./shots";
import { T3 } from "./t3";
import { Store, type Comment, type Event, type Session } from "./store";
import { MOST_STEPS } from "./steps";
import { call } from "./tools";
import { screens } from "./screens";
import { newsOf } from "./ui/away";

const NOT_ONE = "Tackboard can connect claude and codex by itself. For another agent, use its own settings.";
export function page(html: string): string {
  const head = `<meta charset="utf-8"><style>html,body{margin:0}</style>`;
  if (!/<html[\s>]/i.test(html)) return `<!doctype html><html><head>${head}</head><body>${html}</body></html>`;
  const at = /<head[^>]*>/i.exec(html); const out = at ? html.slice(0, at.index + at[0].length) + head + html.slice(at.index + at[0].length) : html.replace(/<html[^>]*>/i, m => `${m}<head>${head}</head>`);
  return /^\s*<!doctype/i.test(out) ? out : `<!doctype html>${out}`;
}

export async function serve() {
  const ui = await screens();
  const store = new Store(HOME), t3 = new T3(), deliver = new Deliver(store, undefined, t3), shots = new Shots(join(HOME, "pictures"), LOCAL), images = new Images(join(HOME, "images")), hub = new Hub(), shared = new Shared(store, macName()), numbers = new Numbers(store, shared), phones: Phones = new Phones({ store, name: macName, numbers, ask: (what, b, own) => forPhones(what, b, own), watch: (o, put, reload) => watch({ ...o, design: numbers.in("design", o.design) ?? 0 }, es => put(numbers.events(es)), reload), changed: () => { for (const v of viewers) v([{ seq: store.seq, type: "phones" }]); } }, hub), macs = new Macs({ store, shared, name: macName, mark: await markOf(), images: join(HOME, "images"), came: hashes => { for (const v of viewers) v([{ seq: store.seq, type: "image", hashes }]); }, key: () => phones.book.key(), changed: () => { for (const v of viewers) v([{ seq: store.seq, type: "macs" }]); }, leave: g => phones.leave(g), takes: id => { const s = store.get<Session>("select * from session where id=?", id); return !!s && deliver.now(s); }, failed: id => deliver.why(id), by: id => deliver.by({ id }), maybe: id => store.maybes(id), told: () => { for (const v of viewers) v([{ seq: store.seq, type: "macs" }]); }, again: ids => deliver.again(ids) }, hub), mcp = new Mcp(store, deliver, shots, images, phones);
  const flush = setInterval(() => { try { store.flushSeen(); } catch (e) { console.error(e); } }, 30_000);
  const started = Date.now();
  /** The last events, so a page that was away for a moment catches up instead of loading everything again. */
  const recent: Event[] = []; const viewers = new Set<(e: Event[]) => void>();
  deliver.onReach = id => { macs.reach.tell(); for (const v of viewers) v([{ seq: store.seq, type: "session", id }]); };
  store.onEvents(es => { for (const e of es) if (e.type === "board" && e.board) shots.soon(e.board, () => { const b = store.get<{ w: number; h: number; hash: string }>("select b.w, b.h, r.hash from board b join rev r on r.board_id=b.id where b.id=? order by r.rev desc limit 1", e.board!); return b && { hash: b.hash, w: b.w, h: b.h, scale: Math.min(2, 640 / b.w) }; }); });
  store.onEvents(es => { recent.push(...es); if (recent.length > 5000) recent.splice(0, recent.length - 4000); for (const v of viewers) v(es); });

  const text = (s: string, status = 200) => new Response(s, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
  /** Names that always mean this Mac, so no website can point its own name here. */
  const local = (host: string) => /^(127\.0\.0\.1|localhost|[a-z0-9-]+(\.[a-z0-9-]+)*\.localhost)(:\d+)?$/.test(host);

  const the = (id: unknown): Comment => { const c = store.get<Comment>("select * from comment where id=?", Number(id)); if (!c) throw new UserError("That comment is gone."); return c; };
  const boardAt = (ref: unknown) => { const { design, board } = store.resolve(String(ref)); if (!board) throw new UserError("Say which board."); return { design, board }; };
  /** What the person can do from the screens. */
  const acts: Record<string, (b: any) => Promise<unknown>> = {
    comment: async b => {
      if (Array.isArray(b.boards)) {
        const { design } = store.resolve(String(b.design));
        const c = await store.tx(() => { const c = store.commentAll(design, b.boards.map(String), { text: String(b.text ?? ""), to: b.to, state: b.note ? "note" : "waiting" }); if (typeof b.made === "function") b.made(c.id); if (b.send) store.send([c.id]); return c; });
        return { id: c.id, n: c.n };
      }
      const { design, board } = boardAt(b.board);
      const c = await store.tx(() => { const c = store.comment(design, board, { el: b.el, rect: b.rect, text: String(b.text ?? ""), to: b.to, state: b.note ? "note" : "waiting", trail: b.trail, built: b.built ? { name: String(b.built.name ?? ""), el: typeof b.built.el === "string" ? b.built.el : undefined } : undefined }); if (typeof b.made === "function") b.made(c.id); if (b.send) store.send([c.id]); return c; });
      return { id: c.id, n: c.n };
    },
    draft: b => store.tx(() => { const { boards, ...to } = b, c = the(b.id); if (boards !== undefined) store.sameBoards(c, boards); return store.editDraft(c, to); }),
    /** `to`: the whole review at once, as pairs of a comment and who gets it. */
    send: b => store.tx(() => (Array.isArray(b.to) ? store.sendReview(store.resolve(String(b.design)).design, b.to.map(([id, session]: unknown[]) => [Number(id), Number(session)])) : void store.send(b.ids))),
    reply: b => store.tx(() => store.reply(the(b.id), String(b.text ?? ""), !!b.hold)),
    "take-back": b => store.tx(() => store.takeBack(the(b.id))),
    /** `again`: once more to the same agent, which may have it or not, and what of it the page showed. If it got on meanwhile, nothing happens. */
    give: async b => {
      const still = () => { const x = the(b.id); return b.again === undefined || (isMaybe("comment", x.id, x) && x.to_session === Number(b.to) && store.timeOf(x) === b.again); }; if (!still()) return {};
      const free = await macs.claims.take(the(b.id)); return store.tx(() => { if (still()) store.giveTo(the(b.id), Number(b.to), !free); });
    },
    /** The person doesn't want to wait until another Mac says whether it has this one. */
    "give-now": async b => { const to = macs.claims.now(String(b.id)); if (to === null) throw new UserError("An agent has that comment now."); deliver.again([to]); return {}; },
    keep: b => store.tx(() => store.keepResult(...(b.ids as unknown[]).map(the))),
    build: b => store.tx(() => store.handOver(store.resolve(String(b.design)).design, { boards: (b.boards as unknown[]).map(String), to: Number(b.to), note: String(b.note ?? "") }, p => isMaybe("page", p.board_id, p))),
    "stop-build": b => store.tx(() => store.callOff(store.resolve(String(b.design)).design)),
    "answer-page": b => store.tx(() => store.answerPage(boardAt(b.board).board, String(b.text ?? ""))),
    "keep-page": b => store.tx(() => { const { design, board } = boardAt(b.board); return store.keepPage(design, board); }),
    choose: b => store.tx(() => store.choose(Number(b.id), !!b.take, !!b.neither, typeof b.said === "string" ? b.said.slice(0, 300) : undefined)),
    undo: b => store.tx(() => store.undo(b.id === undefined ? { design: store.resolve(String(b.design)).design.id } : { id: Number(b.id) })),
    seen: b => store.tx(() => store.markSeen(Number(b.board), Number(b.rev))),
    "close-version": b => store.tx(() => store.closeVersion(store.resolve(b.design).design, String(b.name ?? ""))),
    rename: b => store.tx(() => store.rename(String(b.ref), String(b.name ?? ""))),
    finish: b => store.tx(() => store.finish(store.resolve(String(b.ref)).design, !!b.done)),
    look: b => store.tx(() => { const { design, board } = boardAt(b.ref); store.look(design, board, !!b.first); }),
    /** `to`: another design, by its address. `name`: a new one. */
    move: b => store.tx(() => { if (shared.on) throw new UserError(NO_MOVE); return store.move(String(b.ref), typeof b.name === "string" ? { name: b.name } : { design: String(b.to) }); }),
    archive: b => store.tx(() => store.putAway(String(b.ref), true)),
    "bring-back": b => store.tx(() => store.putAway(String(b.ref), false, typeof b.name === "string" ? b.name : undefined)),
    /** One after the other: both of them may write to the same place. */
    connect: async b => { if (!Array.isArray(b.agents) || !b.agents.every(isAgent)) throw new UserError(NOT_ONE); for (const id of b.agents) await connect(id); return { agents: agents() }; },
    disconnect: async b => { if (!isAgent(b.agent)) throw new UserError(NOT_ONE); await disconnect(b.agent); return { agents: agents() }; },
    links: async b => { setLinksHere(b.on === true); return {}; },
    /** For the Mac app, which counts and tells while no page is open. It keeps what it told, and says it here. */
    notice: async b => { const list = store.overview().flatMap(p => p.designs.flatMap(d => d.waits)), keys = (x: unknown) => (Array.isArray(x) ? x.map(String) : null); return { count: list.length, ...newsOf(list, keys(b.told), keys(b.news) ?? [], b.looking === true) }; },
    "go-on": b => store.tx(() => store.goOnFrom(store.resolve(b.design).design, Number(b.from))),
    /** Phones, all of it only from this Mac. */
    "phone-code": async () => { await phones.invite(); return phones.view(); },
    "phone-code-over": async () => { phones.cancel(); return phones.view(); },
    "phone-out": async b => { phones.disconnect(String(b.id)); return phones.view(); },
    "phone-words-seen": async b => { phones.seenUnplaced(String(b.id)); return phones.view(); },
    "mac-code": async () => { await macs.invite(); return macs.view(); },
    "mac-type": async b => { await macs.type(String(b.code ?? "")); return macs.view(); },
    "mac-over": async () => { macs.cancel(); return macs.view(); },
    "mac-out": async b => { await macs.disconnect(String(b.id)); return macs.view(); },
    /** From the Mac app: what it sees on the network. */
    "near": async b => macs.near.heard(b),
    "near-ask": async b => { macs.near.ask(String(b.id)); return macs.view(); },
    "near-yes": async () => { await macs.near.yes(); return macs.view(); },
    "near-no": async () => { macs.near.no(); return macs.view(); },
    "near-over": async () => { macs.near.over(); return macs.view(); },
    "mac-same": async b => { await macs.early.answer(Number(b.id), !!b.same); return macs.view(); },
    "mac-without": async b => { await macs.without([String(b.design)]); return macs.view(); },
    "only-here": b => store.tx(() => { const project = store.projectAt(String(b.ref)); if (!project) throw new UserError("There is no such project."); if (!shared.on) throw new UserError("There is no other Mac."); shared.apart(project.id, !!b.on); }),
    "mac-seen": async () => { macs.seenJoined(); return macs.view(); },
    "keep-awake": async b => { phones.keepAwake(b.on === true); return phones.view(); },
  };
  /** Its agent may have it, and nobody knows. */
  const isMaybe = (kind: "comment" | "page", id: number, x: { state: string; handed_at: number | null; to_session: number | null }) => x.state === "sent" && x.handed_at !== null && x.to_session !== null && (macs.farFrom(x.to_session) ? macs.reach.isMaybe(x.to_session, kind, id) : store.maybes(x.to_session).some(g => g.kind === kind && g.id === id));
  /** One design, as a page shows it. */
  const designAt = (ref: string, version?: number) => {
    const { project, design } = store.resolve(ref), away = store.archived(project.id, design.id); if (away) throw new Archived(`The ${away.kind} ${away.name} is archived.`, away);
    const d = store.view(design, version || undefined); return { ...d, /** This Mac's name, while there are others. */ mac: shared.on ? macs.name : null, comments: d.comments.map(c => (isMaybe("comment", c.id, c) ? { ...c, maybe: store.timeOf(c) } : c)), pages: d.pages.map(p => (isMaybe("page", p.board_id, p) ? { ...p, maybe: true } : p)), sessions: d.sessions.map(x => { const far = macs.farFrom(x.id), r = far && macs.reach.of(x.id); return { ...x, now: far ? !!r?.now : deliver.now(x), ...(far ? { via: r?.via ?? null, held: r?.held ?? null } : deliver.by(x)), failed: far ? (r?.failed ?? null) : deliver.why(x.id), /** The other Mac it works on. `on`: it is awake. */ mac: far }; }), /** Comments that another Mac may have given away meanwhile. */ unsure: d.comments.filter(c => macs.claims.unsure.has(String(c.id))).map(c => c.id) };
  };
  const blob = (hash: string) => { if (!/^[0-9a-f]{40}$/.test(hash)) return null; try { return store.blob(hash); } catch { return null; } };
  const boardPage = (hash: string) => { const html = blob(hash); return html === null ? null : page(html); }, usePage = async (hash: string) => { const html = blob(hash); return html === null ? null : usable(html, await images.within(html), MOST_STEPS); };
  /** A board's picture by its name, such as "<hash>-390x844@640.png". */
  const pictureAt = async (named: string) => { const name = named.split("?")[0]!;
    const m = /^([0-9a-f]{40})-(\d+)x(\d+)@(\d+)\.png$/.exec(name); if (!m) return null; const [w, h, to] = [Number(m[2]), Number(m[3]), Number(m[4])]; if (w > 20000 || h > 20000 || ![320, 640, 1280, 2560].includes(to)) return null;
    return { path: await shots.get({ hash: m[1]!, w, h, scale: Math.min(2, to / w) }), type: "image/png" };
  };
  /** Changes from `from` on, for one page: `reload` when some of them are forgotten already. */
  const watch = ({ from, design }: { from: number; design: number }, put: (es: Event[]) => void, reload: () => void) => {
    const send = (es: Event[]) => { const m = design ? es.filter(e => e.design === undefined || e.design === design || e.type !== "board") : es; if (m.length) put(m); };
    viewers.add(send); if (from) { if (from < (recent[0]?.seq ?? store.seq)) reload(); else send(recent.filter(e => e.seq > from)); } return () => { viewers.delete(send); };
  };
  /** The same for a phone, and only what is on its list: it never gets to the addresses below. */
  const forPhones = allowed({ store, acts, numbers, design: designAt, board: boardPage, use: usePage, picture: async n => (blob(n.slice(0, 40)) === null ? null : pictureAt(n)), image: n => images.file(n.split("?")[0]!), get before() { return phones.book; } });

  async function route(r: Request): Promise<Response> {
    const url = new URL(r.url), path = url.pathname;
    // Only this Mac's own programs and Tackboard's own pages. A website open in a browser is neither.
    const host = r.headers.get("host") ?? "";
    if (!local(host)) return text("This address isn't Tackboard.", 403);
    const origin = r.headers.get("origin");
    if (origin !== null && origin !== `http://${host}`) return text("Other websites can't use Tackboard.", 403);
    if (r.headers.get("sec-fetch-site") === "cross-site") return text("Other websites can't use Tackboard.", 403);

    if (path === "/mcp") return mcp.handle(r);
    if (path === "/health") return Response.json({ app: APP, version: VERSION, build: ui.id, by: process.env.TACKBOARD_BY ?? null, pid: process.pid, home: HOME, up: Date.now() - started, commits: store.commits, writes: store.writes, memory: Math.round(process.memoryUsage().rss / 1e6), viewers: viewers.size, pictures: { drawn: shots.drawn, most: shots.most } });
    if (path.startsWith("/render/")) {
      const html = boardPage(path.slice(8)); if (html === null) return text("Not found", 404);
      return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": boardCsp(`http://${host}/image/`), "cache-control": "public, max-age=31536000, immutable", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" } });
    }
    if (path.startsWith("/use/")) {
      const html = await usePage(path.slice(5)); if (html === null) return text("Not found", 404);
      return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": usableCsp, "cache-control": "no-store", "referrer-policy": "no-referrer", "x-dns-prefetch-control": "off", "x-content-type-options": "nosniff" } });
    }
    if (path.startsWith("/image/")) {
      const f = images.file(path.slice(7)); if (!f) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
      return new Response(Bun.file(f.path), { headers: { "content-type": f.type, "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" } });
    }
    if (path === "/events") {
      const from = Number(r.headers.get("last-event-id") ?? url.searchParams.get("from") ?? 0), design = Number(url.searchParams.get("design") ?? 0);
      const enc = new TextEncoder(); let off = () => {};
      return new Response(new ReadableStream<Uint8Array>({
        start(c) {
          const put = (s: string) => { try { c.enqueue(enc.encode(s)); if ((c.desiredSize ?? 0) < -1000) { off(); c.close(); } } catch { off(); } }; // A page that stopped reading is dropped; it reconnects and catches up.
          put(`retry: 500\n\n`); let over = () => {}; const beat = setInterval(() => put(":\n\n"), 25_000);
          off = () => { over(); clearInterval(beat); };
          over = watch({ from, design }, es => put(`id: ${es[es.length - 1]!.seq}\ndata: ${JSON.stringify(es)}\n\n`), () => put(`event: reload\ndata: {}\n\n`));
        },
        cancel() { off(); },
      }), { headers: { "content-type": "text/event-stream", "cache-control": "no-store" } });
    }
    if (path === "/hook/claude" && r.method === "POST") {
      const h: any = await r.json(), now = t3.own(r.headers.get("x-t3-thread"), r.headers.get("x-t3-by")); if (typeof h?.session_id !== "string") return text("");
      const known = () => store.get<Session>("select * from session where harness='claude' and ext_id=?", h.session_id);
      // Once nobody can say any more which program this is from, or another one came after it, nothing of it brings its session back.
      const inIt = (r.headers.get("x-t3-thread") ?? "none") !== "none", its = t3.by(r.headers.get("x-t3-by")), over = () => { const s = known(); return !!s && (now ? store.isPast(s.id, now) : now === undefined && inIt && (its ? store.isRetired(s.id, its) : s.ended !== null)); }; if (h.hook_event_name !== "SessionEnd" && over()) return text("");
      if (h.hook_event_name === "SessionEnd") { const s = known(); if (s && h.reason !== "clear" && !deliver.inT3(s.id)) await store.tx(() => store.endSession(s.id)); return text(""); }
      // canvas_open ends with the name of its connection, also for one that was known by another session before.
      const answer = JSON.stringify(h.tool_response ?? ""), from = mcp.from(answer) ?? (String(h.tool_name ?? "").endsWith("canvas_open") ? Number([...answer.matchAll(/\[tackboard session s(\d+)\](?:"|\\n\[tackboard session)/g)].at(-1)?.[1] ?? 0) || null : null);
      const id = (from && (await mcp.join(from, h.session_id, over))) ?? known()?.id; if (!id || over() || (now !== undefined && !(await deliver.inThread(id, now))) || deliver.inT3(id)) return text(""); return text(String(id));
    }
    if (path === "/hook/wait") {
      const id = Number(url.searchParams.get("session")); if (!store.get("select 1 from session where id=?", id) || deliver.inT3(id)) return text("");
      const said = await deliver.wait(id, 24 * 3600_000, r.signal);
      return said === null && deliver.stopping ? text("Restarting", 503) : text(said ?? ""); // On a restart the hook asks again; when a newer hook took over, it leaves.
    }
    if (path === "/api/call" && r.method === "POST") {
      const b: any = await r.json(), ext = typeof b.session === "string" ? b.session : "terminal";
      const harness = typeof b.harness === "string" && /^[a-z0-9-]{1,40}$/.test(b.harness) ? b.harness : "terminal";
      const session = store.get<Session>("select * from session where harness=? and ext_id=? and ended is null", harness, ext) ?? await store.tx(() => store.session(harness, ext));
      store.touch(session.id);
      return Response.json(await call(b.tool, b.args, { store, deliver, shots, images, phones, macs, session, signal: r.signal }));
    }
    if (path === "/api/version") return Response.json({ build: ui.id, app: appHere() }, { headers: { "cache-control": "no-store" } });
    if (path === "/api/setup") return Response.json({ agents: agents(), browser: !!browserHere(), address: ADDRESS_FOR_AGENTS, designs: store.overview().reduce((n, p) => n + p.designs.length, 0), bytes: await sizeOf(HOME), version: VERSION, links: linksHere() });
    if (path === "/api/overview") return Response.json(store.overview());
    if (path === "/api/decided") { const { design, board } = store.resolve(url.searchParams.get("of") ?? ""); return Response.json(store.decided(board ?? { id: 0, design_id: design.id })); }
    if (path === "/api/brief") return Response.json(store.brief(store.resolve(url.searchParams.get("ref") ?? "").design));
    if (path === "/api/archive" && r.method === "GET") return Response.json(store.archive());
    if (path === "/api/design") return Response.json(designAt(url.searchParams.get("ref") ?? "", Number(url.searchParams.get("version") ?? 0)));
    if (path === "/api/macs") return Response.json(macs.view(), { headers: { "cache-control": "no-store" } });
    if (path === "/api/phones") return Response.json(phones.view(), { headers: { "cache-control": "no-store" } });
    if (path.startsWith("/picture/")) {
      const f = await pictureAt(path.slice(9)); if (!f) return text("Not found", 404);
      return new Response(Bun.file(f.path), { headers: { "content-type": f.type, "cache-control": f.path.endsWith(".early") ? "no-store" : "public, max-age=31536000, immutable" } });
    }
    if (path.startsWith("/api/") && path.slice(5) in acts && r.method === "POST") return Response.json(await acts[path.slice(5)]!(await r.json()) ?? {});
    if (path === "/api/export" && r.method === "POST") {
      const b: any = await r.json(), { design, version } = store.resolve(b.design);
      if (typeof b.dir !== "string" || !b.dir.startsWith("/")) throw new UserError("Say which folder to export to, as a full path.");
      return Response.json({ files: await exportTo(store, images, design.id, version ?? store.openVersion(design.id), b.dir) });
    }
    if (path === "/api/stop" && r.method === "POST") { setTimeout(() => stop(0), 50); return Response.json({ stopping: true }); }
    if (path.startsWith("/ui/")) { const f = ui.files.get(path.slice(4)); return f ? new Response(f.body, { headers: { "content-type": f.type, "cache-control": DEV ? "no-store" : "public, max-age=31536000, immutable" } }) : text("Not found", 404); }
    const place = r.method === "GET" ? placeIn(path) : null;
    if (place !== null && !(clicked(r.headers) && await openInApp(`${place}${url.search}`))) return new Response(null, { status: 302, headers: { location: `${place || "/"}${url.search}`, "cache-control": "no-store" } });
    if (r.method === "GET" && (place !== null || /^(\/[a-z0-9-]+){0,3}\/?$/.test(path)) && !path.startsWith("/api") && !path.startsWith("/hook"))
      return new Response(ui.page, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; connect-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" } });
    return text("Not found", 404);
  }

  let server: ReturnType<typeof Bun.serve>;
  try {
    server = Bun.serve({
      hostname: "127.0.0.1", port: PORT, idleTimeout: 0, maxRequestBodySize: 64 * 1024 * 1024,
      async fetch(r) {
        try { return await route(r); }
        catch (e) { if (e instanceof Archived) return Response.json({ error: e.message, archived: e.archived }, { status: 410 }); if (e instanceof UserError) return Response.json({ error: e.message, ...(e instanceof NameTaken ? { taken: true } : {}) }, { status: 400 }); if (e instanceof SyntaxError) return Response.json({ error: "That isn't JSON." }, { status: 400 }); console.error(e); return Response.json({ error: `Tackboard had a problem: ${e instanceof Error ? e.message : e}` }, { status: 500 }); }
      },
    });
  } catch (e) { store.close(); throw e; }

  mcp.macs = macs; deliver.may = (cs, ps) => macs.claims.may(cs, ps); shots.lacks = h => macs.pictures.lacks(h); phones.book.common = () => macs.circle.group; macs.common = () => phones.book.group; macs.host.phones = new Both(phones, macs); phones.start(); void macs.start();
  let stopping = false;
  async function stop(code: number) {
    if (stopping) return; stopping = true;
    clearInterval(flush); macs.stop(); phones.stop(); hub.stop(); deliver.stop(); shots.stop();
    await Promise.race([server.stop(false), Bun.sleep(800)]);
    try { store.close(); } catch {}
    process.exit(code);
  }
  process.on("SIGTERM", () => stop(0)); process.on("SIGINT", () => stop(0));
  return { server, store, stop };
}

/** Something in the archive, and where to bring it back from. */
class Archived extends UserError { constructor(message: string, readonly archived: { ref: string; name: string }) { super(message); } }
/** What this Mac is called in its own settings, so a phone can say which one it opens. */
const macName = (() => { let name: string | null = null; return () => (name ??= process.env.TACKBOARD_MAC || Bun.spawnSync(["/usr/sbin/scutil", "--get", "ComputerName"], { stderr: "ignore" }).stdout.toString().trim() || "This Mac"); })();

async function sizeOf(dir: string): Promise<number> {
  const all = await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => []);
  return (await Promise.all(all.filter(f => f.isFile()).map(f => stat(join(f.parentPath, f.name)).then(s => s.size, () => 0)))).reduce((a, n) => a + n, 0);
}

/** Writes a version's boards as plain HTML files, without Tackboard's own IDs. */
async function exportTo(store: Store, images: Images, design: number, version: number, dir: string): Promise<string[]> {
  const out: string[] = [], root = resolve(dir);
  for (const b of store.boards(design, version)) {
    const file = join(root, `${b.slug}.html`), html = page(images.beside(store.blob(b.hash), root).replace(/ data-id="e\d+(-\w+)?"/g, "")) + "\n";
    if (existsSync(file) && readFileSync(file, "utf8") === html) { out.push(file); continue; }
    if (existsSync(file) && !readFileSync(file, "utf8").includes("<!-- tackboard version ")) { /* Not ours: never written over. */ throw new UserError(`${file} already exists and wasn't made by Tackboard. Move it, or export to another folder.`); }
    await Bun.write(file, html.replace("</head>", `<!-- tackboard version ${version} --></head>`)); out.push(file);
  }
  return out;
}

/** One service per data folder. The lock is held by the process, so a crash can't leave it stuck. */
export function lock(home: string): void {
  const file = join(home, "service.pid");
  if (existsSync(file)) { const pid = Number(readFileSync(file, "utf8")); if (pid && pid !== process.pid) { let alive = false; try { process.kill(pid, 0); alive = true; } catch {} const cmd = alive ? Bun.spawnSync(["ps", "-p", String(pid), "-o", "command="]).stdout.toString() : ""; if (cmd.includes("cli.ts") || /\btackboard\b.*serve/.test(cmd)) throw new UserError(`Tackboard is already running (process ${pid}).`); } }
  const fd = openSync(file, "w", 0o600); writeSync(fd, String(process.pid)); closeSync(fd);
}
