/**
 * Gets a sent comment to the agent it was sent to, by whichever way that agent can be reached:
 *  - something is waiting for it (the Claude Code hook, `tackboard comments`, a waiting MCP call): answer that;
 *  - Codex: queue a message on its thread, which an open session picks up by itself;
 *  - anything else: it stays in the store, and the agent is told about it the next time it calls.
 * A comment stays "sent" until the agent fetches or answers it, so a lost message is never a lost comment.
 */
import { envFor, programOf } from "./agents";
import { join } from "node:path";
import { forAgent, trailOf, wordsFor } from "./steps";
import type { Comment, Page, Rect, Said, Saying, Session, Shown, Store, Told } from "./store";

const REMIND_AFTER = 120_000;
/** Something that waits often stops and starts again. Only when nothing took its place by then has it left. */
const LEFT_AFTER = 1500;

const saidOn = (store: Store, c: Comment) => store.messages(c.id).map(m => { const on = m.who === "you" && store.saidOn(m.id); return `${m.who === "you" ? `The person${on ? `, on ${on}` : ""}` : "You"}: ${m.text}`; }).join("\n");
export function describe(store: Store, c: Comment): string {
  if (c.boards) {
    const d = store.get<{ ref: string }>("select p.slug||'/'||d.slug ref from design d join project p on p.id=d.project_id where d.id=?", c.design_id)!, { of, boards, others } = store.aboutNow(c), all = boards.length === of;
    return `${d.ref}#c${c.n} on ${!boards.length ? "boards that are gone from" : all ? (of === 1 ? "the one board of" : `all ${of} boards of`) : `${boards.length} of the ${of} boards of`} ${d.ref}. It points at nothing on them:\n${boards.map(b => `- ${d.ref}/${b.slug}, made at revision ${b.rev}`).join("\n")}${boards.length && others.length ? `\nIt isn't about ${others.join(", ")}, so leave ${others.length === 1 ? "that one" : "those"} alone.` : ""}\n${saidOn(store, c)}\nLook at each of these boards, and change every one that this goes for. Then answer once for all of them, and say which you changed and which you left as they were, and why.`;
  }
  const at = store.get<{ p: string; d: string; b: string; w: number; h: number }>("select p.slug p, d.slug d, b.slug b, b.w, b.h from board b join design d on d.id=b.design_id join project p on p.id=d.project_id where b.id=?", c.board_id)!;
  // Its own address, also in the moment in which its board is in another design already and it hasn't followed yet.
  const its = store.get<{ ref: string }>("select p.slug||'/'||d.slug ref from design d join project p on p.id=d.project_id where d.id=?", c.design_id)!.ref;
  const where = c.el ? `element ${c.el} (${c.label})` : `the area x ${JSON.parse(c.rect!).x}, y ${JSON.parse(c.rect!).y}, ${JSON.parse(c.rect!).w}×${JSON.parse(c.rect!).h} of a ${at.w}×${at.h} board`;
  const said = saidOn(store, c);
  if (c.built) {
    const b = JSON.parse(c.built) as Shown, r = JSON.parse(c.rect!) as Rect, whole = r.w >= at.w && r.h >= at.h, page = store.page(c.board_id);
    const place = whole ? "the whole page" : `the area x ${r.x}, y ${r.y}, ${r.w}×${r.h} of it, measured on the ${at.w}×${at.h} board`, has = whole ? "" : ` There the design has ${b.el ? `element ${b.el} (${c.label})` : c.label}.`;
    return `${its}#c${c.n} on the built page of board ${at.p}/${at.d}/${at.b}, ${place}.${has} The picture they looked at: ${join(store.home, "images", b.image)}${page?.url ? `, of ${page.url}` : ""}. The design in the same place: canvas_look with board "${at.p}/${at.d}/${at.b}"${whole ? "" : ` and area {"x": ${r.x}, "y": ${r.y}, "w": ${r.w}, "h": ${r.h}}`}\n${said}`;
  }
  const trail = c.trail ? trailOf(JSON.parse(c.trail)) : null, made = trail?.inside ? `, on something the board's script made inside it: ${trail.made}` : "";
  const after = trail?.steps.length ? `\nThe person was using the board. ${wordsFor(trail.steps, 40)}, this is what they saw. To see it, give canvas_look these steps: ${forAgent(trail.steps)}` : "";
  return `${its}#c${c.n} on board ${at.p}/${at.d}/${at.b}, ${where}${made}, made at revision ${c.rev}${after}\n${said}`;
}

export function letter(store: Store, cs: Comment[]): string {
  const quiet = store.quietAt(cs);
  return `${cs.length === 1 ? "A comment" : `${cs.length} comments`} from Tackboard, the design canvas, for you:\n\n${cs.map(c => describe(store, c)).join("\n\n")}${cs.some(c => !c.built) ? `\n\n${cs.some(c => c.built) ? "For a comment on a board, make" : "Make"} the change with canvas_read and canvas_edit, then call canvas_answer for each comment.` : ""}${cs.some(c => c.built) ? `\n\n${ON_BUILT}` : ""}${quiet.length ? `\n\nThey have also seen ${quiet.join(", ")}, and said nothing about ${quiet.length === 1 ? "it" : "them"}. Leave ${quiet.length === 1 ? "that board" : "those"} as ${quiet.length === 1 ? "it is" : "they are"}. That isn't approval: they only haven't said anything.` : ""}`;
}
const ON_BUILT = "A comment on a built page is about the real app, not about the drawing: change the app's code and leave the board as it is. Then take a new picture of the running page, the same size as before, and call canvas_answer with it as picture. If what differs from the design isn't what you listed before, give the new list in differs.";

const LONG = 240, MOST = 40, short = (s: string) => (s.length > LONG ? `${s.slice(0, LONG).replace(/\s+\S*$/, "")}…` : s).replace(/\s+/g, " ");
/** A design handed over to be built, or the answer to a question about a page of it. */
export function handover(store: Store, ps: Page[]): string {
  const of = (p: Page) => store.get<{ design: number; ref: string; b: string; name: string; w: number; h: number }>("select d.id design, p.slug||'/'||d.slug ref, b.slug b, b.name, b.w, b.h from board b join design d on d.id=b.design_id join project p on p.id=d.project_id where b.id=?", p.board_id)!, out: string[] = [];
  const talk = (p: Page) => JSON.parse(p.talk) as Said[], answered = ps.filter(p => talk(p).length), fresh = Map.groupBy(ps.filter(p => !talk(p).length), p => p.build_id);
  for (const [build, pages] of fresh) {
    const { design, ref } = of(pages[0]!), d = store.get<any>("select * from design where id=?", design), brief = store.brief(d), slugs = new Set(pages.map(p => of(p).b)), acts = brief.acts.filter(b => slugs.has(b)), settled = brief.settled.filter(c => c.boards.some(b => slugs.has(b))), note = store.get<{ note: string }>("select note from build where id=?", build)?.note;
    out.push(`The person handed you a design to build, from Tackboard, the design canvas: ${ref}.
${pages.map(p => { const b = of(p); return `- ${ref}/${b.b}  ${b.name}, ${b.w}×${b.h}, revision ${p.rev}${p.image ? `. Built before, and the design has changed since: change the page that is there${p.url ? `, ${p.url}` : ""}` : ""}`; }).join("\n")}
${note ? `\nThey said: ${note}\n` : ""}${acts.length ? `\nThese react when they are used: ${acts.join(", ")}. What they do is part of the design: read their links and scripts with canvas_read, and try them with canvas_look and steps.\n` : ""}${settled.length ? `\nWhat was settled while it was designed. Keep to it:\n${settled.slice(0, MOST).map(c => `- ${c.whole ? c.boards.join(", ") : `${c.boards[0]}, ${c.label}`}: ${c.said.map(short).join(" ")}`).join("\n")}${settled.length > MOST ? `\n- And ${settled.length - MOST} more.` : ""}\n` : ""}
Build it in the real app, in the project you work in, out of the components, colours and type it already has. Read each board with canvas_read and see it with canvas_look first. Boards whose names share the words before " · " are usually one page in several sizes, states or themes.
As soon as a page is there, and before you go on to the next, take a picture of it in the running app, with the window as large as its board, and call canvas_built for that board. List in differs what isn't as it was drawn, with the place of each, and say with sample if the picture shows made-up data. The person compares it with the design and can say what is off while you build the rest. Take every picture from the real app, never from the board's HTML or from something made for the picture. If a page can't be shown as it is, or you need to know something, ask with canvas_built and state question.`);
  }
  if (answered.length) out.push(`The person answered what you asked on Tackboard about pages you are building:\n\n${answered.map(p => { const b = of(p); return `${b.ref}/${b.b}, ${b.name}\n${talk(p).filter(m => m.text).map(m => `${m.who === "you" ? "The person" : "You"}: ${m.text}`).join("\n")}`; }).join("\n\n")}\n\nGo on, and call canvas_built for ${answered.length === 1 ? "it" : "each"} when its page is there. If it is to be left out, say so with state left_out.`);
  return out.join("\n\n");
}

type Waiter = { done: (text: string | null) => void; /** What is handed over stays handed over, so it isn't given up in the middle of that. */ hold: () => void; got?: Got };
/** What somebody who waited was told about. */
export type Got = { comments: Set<number>; boards: Set<number> };

export class Deliver {
  private waiters = new Map<number, Waiter>();
  private due = new Set<number>(); private missed = new Set<number>();
  /** Of these, those that no agent on another Mac may have. */
  may: (cs: Told[], ps: Page[]) => Promise<[Told[], Page[]]> = async (cs, ps) => [cs, ps];
  /** Looks again whether something can go to them. */
  again(sessions: number[]) { for (const s of sessions) if (this.has(s)) this.soon(s); }
  private busy = new Set<number>();
  /** When a comment was last put in Codex's queue. What is in there is read once the turn that runs is over. */ private queued = new Map<string, number>();
  /** Its agent was told by way of a queue, and this is from a turn that began before that. So what it says is about what it read before. */
  early(c: Comment, session: number, turn: number | undefined): boolean { return turn !== undefined && c.state === "sent" && c.handed_at !== null && c.to_session === session && turn < (this.queued.get(`${c.id} ${session}`) ?? 0); }
  /** Why the last try failed, for the person to see. */
  readonly failed = new Map<number, string>();
  /** Told when a session turns out to be reachable or not, which nothing in the store shows. */
  onReach: (session: number) => void = () => {};
  constructor(private store: Store, private codex = process.env.TACKBOARD_CODEX) {
    store.onEvents(events => {
      for (const e of events) if (e.type === "comment") { const c = store.get<Comment>("select * from comment where id=?", e.id!); if (c?.state === "sent" && c.handed_at === null && c.to_session) this.soon(c.to_session); if (c) for (const s of store.hadBefore(c.id)) if (this.waiters.has(s) || c.withdrawn !== null || c.state === "waiting") this.soon(s); }
        else if (e.type === "page") { const p = store.page(e.board!); if (p?.state === "sent" && p.handed_at === null && p.to_session) this.soon(p.to_session); for (const s of store.calledOff(e.board!)) this.soon(s); }
      this.look();
    });
    for (const r of store.all<{ s: number }>("select distinct to_session s from comment where state='sent' and handed_at is null and to_session is not null union select to_session from page where state='sent' and handed_at is null and to_session is not null union select session_id from called_off where told is null union select x.session_id from passed x join comment c on c.id=x.comment_id where x.told is null and c.withdrawn is not null")) this.soon(r.s); this.look();
  }

  /** What waited for an agent at the last look. */ private knew = new Set<string>();
  /** A comment can become due by something else than what is said in it: the rest of what another Mac says has come, its board is back, its agent is one that was here already. So what is due now and wasn't before is brought there, whatever made it so. */
  private look() {
    const now = new Set<string>(); for (const { s, known } of this.due_("comment")) for (const c of this.fresh(s)) { const is = `${c.id} ${s} ${known} ${c.asked_at}`; now.add(is); if (!this.knew.has(is)) this.soon(s); }
    for (const { s, known } of this.due_("page")) for (const p of this.build(s)) { const is = `page ${p.board_id} ${s} ${known} ${p.updated}`; now.add(is); if (!this.knew.has(is)) this.soon(s); }
    this.knew = now;
  }
  /** Who something may wait for, and whether that is an agent that can be found again: one that gets its lasting ID can be told from then on. */
  private due_(table: "comment" | "page") { return this.store.all<{ s: number; known: number }>(`select distinct x.to_session s, s.ext_id is not null known from ${table} x join session s on s.id=x.to_session where x.state='sent' and x.handed_at is null`); }
  private fresh(session: number) { return this.store.waitingFor(session).filter(c => c.handed_at === null); }
  private build(session: number) { return this.store.toBuild(session).filter(p => p.handed_at === null); }
  private has(session: number) { return this.fresh(session).length > 0 || this.build(session).length > 0 || this.stops(session); }
  /** It may be at work on something the person took back. That is worth a message of its own; that a comment went to another agent can wait until it next calls. */
  private stops(session: number) { return this.store.offFrom(session).length > 0 || this.store.passedFrom(session).some(x => x.why === "whole"); }
  private words(cs: Comment[], ps: Page[]) { return [ps.length ? handover(this.store, ps) : "", cs.length ? letter(this.store, cs) : ""].filter(Boolean).join("\n\n"); }
  private told(cs: Told[], ps: Page[], said?: Saying) { return this.store.tx(() => { this.store.handed(cs, said); this.store.gotPages(ps); }); }
  /** Comments sent together arrive together. */
  private soon(session: number) { if (this.due.has(session)) return; this.due.add(session); setTimeout(() => { this.due.delete(session); void this.deliver(session); }, 60); }

  private async deliver(session: number) {
    // Nothing is asked for that couldn't be handed over from here.
    if (this.stopping || (!this.waiters.has(session) && !this.store.get("select 1 from session where id=? and harness='codex' and ext_id is not null", session))) return; if (this.busy.has(session)) { this.missed.add(session); return; }
    this.busy.add(session); let cs: Told[], ps: Page[]; try { [cs, ps] = await this.may(this.fresh(session), this.build(session)); } finally { this.busy.delete(session); if (this.missed.delete(session)) this.soon(session); }
    // Asking another Mac takes a moment, and something may have been changed or taken back by then.
    if (this.stopping) return; const same = <T extends { updated: number }>(now: T[], key: (x: T) => number, had: T[]) => now.filter(x => had.some(y => key(y) === key(x) && y.updated === x.updated)); cs = same(this.fresh(session), c => c.id, cs); ps = same(this.build(session), p => p.board_id, ps);
    const w = this.waiters.get(session); if (!cs.length && !ps.length && !this.stops(session) && !(w && this.store.passedFrom(session).length)) return;
    if (w) { this.waiters.delete(session); w.hold(); for (const c of cs) this.queued.delete(`${c.id} ${session}`); for (const c of cs) w.got?.comments.add(c.id); for (const p of ps) w.got?.boards.add(p.board_id); const said = this.words(cs, ps); if (said) await this.told(cs, ps); w.done([said, this.passed(session)].filter(Boolean).join("\n\n")); return; }
    const s = this.store.get<Session>("select * from session where id=?", session);
    if (s?.harness !== "codex" || !s.ext_id) return;
    this.busy.add(session); const off = this.stops(session) ? this.leave(session) : null, text = [this.words(cs, ps), off?.text].filter(Boolean).join("\n\n"), said = this.store.saying(cs), began = Date.now(); // They can be changed while Codex takes them.
    try {
      const codex = this.codex ?? programOf("codex") ?? "codex", p = Bun.spawn([codex, "queue", "--thread", s.ext_id, "--message", text], { stdin: "ignore", stdout: "ignore", stderr: "pipe", timeout: 20_000, env: envFor(codex) });
      const err = await new Response(p.stderr).text();
      if ((await p.exited) === 0) { this.failed.delete(session); for (const c of cs) this.queued.set(`${c.id} ${session}`, began); await this.told(cs, ps, said); await off?.told(); }
      else this.failed.set(session, err.trim().split("\n").pop()?.slice(0, 200) || "Codex didn't take the message.");
    } catch (e) { this.failed.set(session, `Codex couldn't be started: ${e instanceof Error ? e.message : e}`); }
    finally { this.busy.delete(session); this.onReach(session); }
    if (!this.failed.has(session) && (this.missed.delete(session) || this.stops(session) || (await this.may(this.fresh(session), this.build(session))).some(x => x.length))) this.soon(session);
  }

  /** Waits for the next comments. A newer waiter for the same session takes over from an older one. */
  wait(session: number, ms: number, signal?: AbortSignal, got?: Got): Promise<string | null> {
    this.waiters.get(session)?.done(null);
    return new Promise(resolve => {
      const w: Waiter = { done: text => { clearTimeout(timer); if (this.waiters.get(session) === w) this.waiters.delete(session); this.left(session); resolve(text); }, hold: () => clearTimeout(timer), got };
      const timer = setTimeout(() => w.done(null), Math.min(ms, 2 ** 31 - 1));
      signal?.addEventListener("abort", () => w.done(null), { once: true });
      this.waiters.set(session, w); this.came(session);
      if (this.has(session) || this.store.passedFrom(session).length) this.soon(session);
    });
  }
  /** Who the page is told is listening. It hears when that changes, and only then: hooks stop and start again after every call. */
  private here = new Set<number>();
  private leaving = new Map<number, Timer>();
  private came(session: number) { clearTimeout(this.leaving.get(session)); this.leaving.delete(session); if (!this.here.has(session)) { this.here.add(session); this.tell(session); } }
  private left(session: number) { if (this.stopping || !this.here.has(session)) return; clearTimeout(this.leaving.get(session)); this.leaving.set(session, setTimeout(() => { this.leaving.delete(session); if (!this.waiters.has(session) && this.here.delete(session)) this.tell(session); }, LEFT_AFTER)); }
  private tell(session: number) { const s = this.store.get<Session>("select * from session where id=?", session); if (s && !this.takes(s)) this.onReach(session); }
  /** Codex takes a message whether or not something waits for it. */
  private takes(s: Pick<Session, "id" | "harness">) { return s.harness === "codex" && !this.failed.has(s.id); }
  /** Would it get a comment at once? */
  now(s: Pick<Session, "id" | "harness">) { if (this.store.get("select 1 from afar where session_id=?", s.id)) return false; return this.takes(s) || this.here.has(s.id); }
  stopping = false;
  stop() { this.stopping = true; for (const t of this.leaving.values()) clearTimeout(t); this.leaving.clear(); for (const w of [...this.waiters.values()]) w.done(null); }

  /** Tells an agent, once, what it is to leave: what the person took back, and which of its comments went to another agent. */
  passed(session: number): string { const { text, told } = this.leave(session); if (text) void told().catch(() => {}); /* Then it is told again. */ return text; }
  private leave(session: number): { text: string; told: () => Promise<void> } {
    const p = this.store.passedFrom(session), off = this.store.offFrom(session), of = (why: string) => p.filter(x => x.why === why).map(x => x.ref), it = (n: unknown[]) => (n.length === 1 ? "it" : "them"), [whole, words, given] = [of("whole"), of("words"), of("given")];
    return { text: [
      off.length && `The person took back ${off.map(x => x.ref).join(", ")}, which you were given to build. Stop building ${it(off)}, and don't call canvas_built for ${it(off)}. If you already changed code for ${it(off)}, leave it and tell the person what you changed.`,
      whole.length && `The person took back ${whole.join(", ")}. Leave ${it(whole)}, and don't go on with ${it(whole)}. If you already changed a board for ${it(whole)}, leave the board as it is.`,
      words.length && `The person took back the last thing they said about ${words.join(", ")}, so don't act on that.`,
      given.length && `The person gave ${given.join(", ")} to another agent. Leave ${it(given)} to that one, and don't go on with ${it(given)}.`,
    ].filter(Boolean).join("\n"), told: () => this.store.tx(() => { this.store.toldPassed(session, p.map(x => x.id)); this.store.toldOff(session, off.map(x => x.id)); }) };
  }

  /** Said at the end of another answer when comments are waiting that this agent hasn't been told about lately. */
  reminder(session: number): string {
    const due = (x: { handed_at: number | null }) => x.handed_at === null || Date.now() - x.handed_at > REMIND_AFTER, cs = this.store.waitingFor(session).filter(due), ps = this.store.toBuild(session).filter(due);
    const passed = this.passed(session);
    return `${passed && `\n\n${passed}`}${cs.length ? `\n\n${cs.length === 1 ? "A comment is" : `${cs.length} comments are`} waiting for you. Call canvas_comments.` : ""}${ps.length ? `\n\n${ps.some(p => p.talk === "[]") ? "The person handed you a design to build" : "The person answered your question about a page you build"}. Call canvas_comments to get it.` : ""}`;
  }
}
