/** What an agent can do. MCP and the command line both run exactly these. */
import { UserError } from "./config";
import { linkTo } from "./links";
import { type Deliver, type Got, describe, handover, letter } from "./deliver";
import { projectOf } from "./git";
import { KINDS, nameOf, outline, type Edit } from "./html";
import type { Images } from "./images";
import type { Macs } from "./macs/macs";
import type { Phones } from "./phones/phones";
import type { Shots } from "./shots";
import { MOST_STEPS, stepsOf, type Step } from "./steps";
import { FIRST, slugOf, type Comment, type Design, type Differs, type Rect, type Session, type Store, TwoOf, type WriteResult } from "./store";

export type Ctx = { store: Store; deliver: Deliver; shots: Shots; images: Images; phones: Phones; macs?: Macs; session: Session; /** It may go on with an earlier session, and its hook hasn't said so yet. */ unknown?: boolean; signal?: AbortSignal; /** When the turn began that this call is from, if the agent says so. */ turn?: number };
export type Out = { text: string; image?: string };
type Tool = { name: string; title: string; description: string; readOnly?: boolean; schema: Record<string, unknown>; run: (a: any, c: Ctx) => Promise<Out> };

const str = (description: string) => ({ type: "string", description }), int = (description: string) => ({ type: "integer", description });
const obj = (required: string[], properties: Record<string, unknown>) => ({ type: "object", properties, required, additionalProperties: false });
const BOARD = str("The board, as project/design/board.");
const DIFFERS = { type: "array", maxItems: 20, description: 'For built, always: one entry for each thing that differs from the design, also small ones, or [] if nothing does. The person gets it as a list and sees each place in both pictures. Tackboard compares the two pictures as well, and says so when something isn\'t on your list.', items: obj(["what"], {
  what: str('What the person sees that is different, in a few words: "Basket button is squarer".'), why: str('Why, in a few words: "Your app\'s own button".'),
  el: str("Where, as the data-id the design has there."), area: { ...obj(["x", "y", "w", "h"], { x: int("From the left"), y: int("From the top"), w: int("Wide"), h: int("Tall") }), description: "Where it is on the built page, if that isn't the same place as in the design or the design has nothing there. In the board's pixels, also when the picture is sharper." },
}) };
/** The list as it is kept: without empty lines, and every area on the page. */
function differsOf(list: Differs[] | undefined, b: { w: number }): Differs[] | undefined {
  return list?.map(d => {
    const what = d.what.trim().replace(/\.$/, ""), why = d.why?.trim().replace(/\.$/, ""), r = d.area; if (!what) throw new UserError("Every entry in differs says what is different.");
    if (r && !([r.x, r.y, r.w, r.h].every(Number.isFinite) && r.w > 0 && r.h > 0 && r.x >= 0 && r.y >= 0 && r.x + r.w <= b.w + 1)) throw new UserError(`The area for “${what}” isn't on the page. Measure it in the board's pixels: the board is ${b.w} wide.`);
    return { what, ...(why ? { why } : {}), ...(d.el ? { el: d.el } : {}), ...(r ? { area: { x: r.x, y: r.y, w: r.w, h: r.h } } : {}) };
  });
}
const OP = str("Optional. A unique ID for this change. If you retry with the same one after a lost answer, it isn't made twice.");
const pairs = (description: string) => ({ type: "object", description, additionalProperties: { type: ["string", "null"] } });

const boardOf = (store: Store, ref: string, by: number) => { const r = store.resolve(ref, by); if (!r.board) throw new UserError(`"${ref}" is a design, not a board. Add the board's name: ${store.boards(r.design.id).map(b => b.slug).join(", ") || "it has none yet"}.`); return { ...r, board: r.board, at: `${r.project.slug}/${r.design.slug}/${r.board.slug}` }; };
/** An old address still works after the person moved a board, or after an older one from another Mac took it. This says where it is now. */
const wentTo = (store: Store, said: string, at: string) => { if (slugOf(said) === slugOf(at)) return ""; let now: string | null = null; try { const r = store.resolve(said); now = `${r.project.slug}/${r.design.slug}/${r.board?.slug}`; } catch {} return now === null || now === at ? ` The person moved it: its address is ${at} now.` : ` Its address is ${at} now, because an older one from the person's other Mac has the one you used.`; };

/** Only a web page can be opened from here. */
function addressOf(said: string): string {
  let u: URL | null = null; try { u = new URL(said.trim()); } catch {}
  if (!u || !/^https?:$/.test(u.protocol) || u.username || u.password) throw new UserError('address takes a web address, such as "http://localhost:3000/menu".'); return u.href;
}
type Said = { click?: string; type?: string; key?: string; text?: string; at?: string };
/** The short way an agent writes steps: {"click": "e12"}, {"type": "e14", "text": "Robin"}, {"key": "Escape"}. */
export const stepsFrom = (said: Said[]): Step[] => said.map((s, i) => {
  const given = (["click", "type", "key"] as const).filter(k => s[k] !== undefined), at = s.click ?? s.type ?? s.at ?? "";
  const [step] = given.length === 1 ? stepsOf([s.click !== undefined ? { do: "click", at, name: at } : s.type !== undefined ? { do: "type", at, name: at, text: s.text ?? "" } : { do: "key", at, name: at, key: s.key }]) : [];
  if (!step || (step.do !== "key" && !step.at)) throw new UserError(`steps[${i}] isn't one Tackboard knows. Use {"click": "e12"}, {"type": "e14", "text": "Robin"} or {"key": "Escape"}.`); return step;
});

/** The groups of a project as an agent sees them, so it goes on in one instead of starting another. */
const others = (c: Ctx, project: { id: number; slug: string }, not?: number) => c.store.designs(project.id).filter(d => d.id !== not && c.store.boards(d.id).length).sort((a, b) => b.at - a.at).map(d => `- ${project.slug}/${d.slug}  “${d.name}”${d.about ? `: ${d.about}` : ""}${d.done ? " (done)" : ""}`);
/** What the person would need to know which boards to look at, for as long as the agent hasn't said it. */
function asks(c: Ctx, design: number, ref: string): string {
  const miss = c.store.missing(design), out = [miss.includes("about") ? `what this changes for the person, in one sentence: canvas_open with design and about` : "", miss.includes("first") ? `which boards to look at first, ${FIRST} at most, with a line for each: canvas_order with first` : ""].filter(Boolean);
  return out.length ? `\nThe person can't tell yet what ${ref} is about. Before you finish, say ${out.join(", and ")}.` : "";
}
const told = (notes: string[]) => (notes.length ? `\n${notes.join("\n")}` : "");

function wrote(ref: string, r: WriteResult, c: Ctx, went = ""): string {
  const kept = r.variants.length ? ` Someone else changed the same ${r.applied ? "element" : "part"} after the revision you read, so ${r.applied ? "that edit" : "your version"} was kept beside the board for the person to choose. Don't send it again.` : "", { design } = c.store.resolve(ref);
  return `${r.applied ? `Saved. ${ref} is at revision ${r.rev}.` : `${ref} stays at revision ${r.rev}.`}${went}${kept}${asks(c, design.id, ref.split("/").slice(0, 2).join("/"))}${c.deliver.reminder(c.session.id)}`;
}

/** The link for a phone, once one is connected. Until then the person hears one time where to connect it. */
const onPhone = (c: Ctx, ref: string) => { const at = c.phones.link(ref); return at ? `\nOn their phone it opens at ${at}\nAlways give both, as two links: “Open it on your phone” and “Open it on your Mac”.` : c.phones.book.tellOnce() ? "\nThey can open designs on their phone, too, once it is connected: in Tackboard’s Settings, under Your other devices. Tell them that once, beside the link, and not again." : ""; };

export const TOOLS: Tool[] = [
  {
    name: "canvas_open", title: "Open a design",
    description: "Start here. Opens a design in the project of the folder you're working in, making it if it's new, and lists its boards. All worktrees of a repository share one project. One feature, one design: the person sees each as a group with its name, your sentence and the boards to look at. If one in the project fits what you're doing, go on there instead of starting another; canvas_list shows them.",
    schema: obj(["dir", "design"], { dir: str("Absolute path of the folder you're working in."), design: str('The feature, by what changes for the person: "A better way to comment", not "Comments redesign v2". For one that exists, its name or address.'), about: str('What it changes for the person, in one short sentence: "Comment on everything first, then send it once."'), name: str("A better name for a design that exists. Its address stays."), done: { type: "boolean", description: "true once the feature is merged or decided and nothing is left to look at. It then steps back in the person's lists. Drawing on it opens it again." }, task: str('What you\'re doing, in 2 to 4 words, such as "Polish onboarding". The person sees it when choosing who gets a comment.'), same: { type: "boolean", description: "Only when a call told you to ask the person: whether they say that this folder is the project their other Mac has." }, without: { type: "boolean", description: "Only when a call told you that something is still on its way from the person's other Mac, and they don't want to wait for it: true." } }),
    run: async (a, c) => {
      const p = await projectOf(a.dir); const wait = await c.macs?.early.ready(p, String(a.design), c.session.harness, { same: a.same, without: a.without }, c.signal); if (wait) return { text: `${wait}\n[tackboard session s${c.session.id}]` }; await c.macs?.opens(p);
      const { project, design, fresh, notes } = await c.store.tx(() => { const project = c.store.project(p.key, p.name, p.was); c.store.describeSession(c.session.id, p.dir, a.task?.trim().slice(0, 60)); const asked = String(a.design), had = new Set(c.store.designs(project.id).map(d => d.id)), design = c.store.design(project.id, asked.startsWith(`${project.slug}/`) ? asked.slice(project.slug.length + 1) : asked, c.session.id); c.store.mustBeHere(project.id, design.id); c.store.visit(design.id, c.session.id);
        const notes = c.store.introduce(design, { name: a.name, about: a.about, done: a.done }); return { project, design: c.store.resolve(`${project.slug}/${design.slug}`).design, fresh: !had.has(design.id), notes }; });
      const on = (id: number) => { const m = c.store.drawnOn(id); return m ? `, drawn on ${m}` : ""; }, ref = `${project.slug}/${design.slug}`, boards = c.store.boards(design.id), v = c.store.openVersion(design.id);
      const list = boards.length ? boards.map(b => `- ${ref}/${b.slug}  ${b.name}, ${b.w}×${b.h}, revision ${b.rev}${on(b.id)}${b.look !== null ? ", to look at first" : ""}`).join("\n") : "It has no boards yet. Draw the first with canvas_write.";
      const older = c.store.get<Design>("select * from design where project_id=? and slug=? and id<>?", project.id, slugOf(String(a.design)), design.id), moved = older && slugOf(design.name) !== slugOf(String(a.design)) ? ` “${String(a.design)}” is the address of ${project.slug}/${older.slug} from the person's other Mac now. This is the one you worked on.` : "", near = fresh ? others(c, project, design.id) : [], beside = near.length ? `\nThis one is new. The project has these already. If one is the same feature, open that instead and draw there; this one goes away by itself while it is empty.\n${near.join("\n")}` : "";
      const away = c.store.archivedBoards(design.id), called = slugOf(design.name) === design.slug ? "" : ` The person sees it as “${design.name}”.`;
      const open = c.store.openVariants(design.id).length;
      return { text: `${ref}, version ${v}. The person sees it at ${linkTo(`/${ref}`)}${called ? `.${called}` : ""}${moved}${design.done ? " It is done." : ""}${told(notes)}${onPhone(c, ref)}\n${list}${beside}${c.macs?.early.line(project.id) ?? ""}${away ? `\nThe person archived ${away} other board${away > 1 ? "s" : ""} here. Don't draw ${away > 1 ? "them" : "it"} again.` : ""}${open ? `\n${open} choice${open > 1 ? "s" : ""} between two versions wait for the person.` : ""}${boards.length && !design.done ? asks(c, design.id, ref) : ""}${c.deliver.reminder(c.session.id)}\n[tackboard session s${c.session.id}]` };
    },
  },
  {
    name: "canvas_list", title: "List projects and designs", readOnly: true,
    description: "Every project on this Mac and its designs, one for each feature, with what each is about. What the person archived isn't listed.",
    schema: obj([], {}),
    run: async (_a, c) => { await c.macs?.early.heard(c.signal); const ps = c.store.projects().sort((a, b) => (a.slug < b.slug ? -1 : 1)), called = (x: { name: string; slug: string }) => (slugOf(x.name) === x.slug ? "" : ` “${x.name}”`); return { text: (ps.map(p => `${p.slug}${called(p)}: ${c.store.designs(p.id).map(d => `${p.slug}/${d.slug}${called(d)} (${c.store.boards(d.id).length} boards${d.done ? ", done" : ""})${d.about ? `: ${d.about}` : ""}`).join(", ") || "no designs"}`).join("\n") + (c.macs?.early.line() ?? "") || "Nothing yet. Open a design with canvas_open.") + c.deliver.reminder(c.session.id) }; },
  },
  {
    name: "canvas_read", title: "Read a board", readOnly: true,
    description: "The board's HTML and its revision. Every element has a data-id: use it in canvas_edit. For a big board, read the outline first, then one element.",
    schema: obj(["board"], { board: BOARD, el: str("Only this element, by its data-id."), as: { type: "string", enum: ["html", "outline"], description: "html (default), or outline: one line per element with its ID and text." } }),
    run: async (a, c) => {
      const { project, design, board, at } = boardOf(c.store, a.board, c.session.id), h = c.store.head(board.id), away = c.store.archived(project.id, design.id, board.id);
      if (h.hash === null) throw new UserError(`${board.name} was removed.`);
      let body = a.as === "outline" ? outline(h.doc) : h.doc.html;
      if (a.el) { const i = h.doc.byId.get(a.el); if (i === undefined) throw new UserError(`${board.name} has no element ${a.el}.`); body = h.doc.html.slice(h.doc.nodes[i]!.start, h.doc.nodes[i]!.end); }
      return { text: `${at}, ${board.name}, ${board.w}×${board.h}, revision ${h.rev}${a.el ? `, element ${a.el} (${nameOf(h.doc, a.el)})` : ""}${away ? `. The person archived the ${away.kind} ${away.name}, so it can't be changed` : ""}${wentTo(c.store, a.board, at)}\n\n${body}${c.deliver.reminder(c.session.id)}` };
    },
  },
  {
    name: "canvas_write", title: "Draw a whole board",
    description: "Draws a new board from HTML, or replaces one. One board per screen, state, theme or size. Write plain HTML with styles inline or in one <style>. Images can come from https or from this Mac, by their full path (src=\"/Users/…/logo.png\"); fonts from https. The person can switch a board to Use and click around in it: a link such as <a href=\"pay\"> opens the board called pay, and a small <script> can open a menu, fill a basket or check a field. Scripts run only in Use, never while the person comments or in pictures, so the HTML itself has to show the board as it opens. They have no network and can't load other scripts. Put yours in <div hidden><script>…</script></div>: that div gets a data-id, so canvas_edit can replace it. Draw a separate board only for a screen or state worth comparing. To change part of a board use canvas_edit: it is faster, and it doesn't disturb other agents.",
    schema: obj(["design", "board", "html"], { design: str("The design, as project/design."), board: str('A short name for the board, such as "first-run-dark".'), name: str('What the person reads, such as "First run · Dark". Boards whose names share the words before " · " are listed and shown together.'), html: str("The board's HTML. Elements you send with a data-id keep it; the others get one."), width: int("Pixels. 1440 if new and not given."), height: int("Pixels. 900 if new and not given."), base: int("Needed when the board already exists: the revision you read."), op: OP }),
    run: async (a, c) => {
      const { design, project, board } = c.store.resolve(a.design, c.session.id); if (board) throw new UserError("design takes project/design. Put the board's name in board.");
      const html = await c.images.take(a.html), r = await c.store.tx(() => c.store.write(design, { board: a.board, name: a.name, html, w: a.width, h: a.height, base: a.base, op: a.op }, c.session.id));
      return { text: wrote(`${project.slug}/${design.slug}/${r.board}`, r, c) };
    },
  },
  {
    name: "canvas_edit", title: "Change elements",
    description: `Changes elements on a board, without touching the rest. Each edit names an element and has exactly one of: ${KINDS.join(", ")}. Other agents can work on the same board at the same time; if someone changed the same element after your base, both versions are kept and the person chooses.`,
    schema: obj(["board", "base", "edits"], {
      board: BOARD, base: int("The revision you read, or the one your last save returned."), op: OP,
      edits: { type: "array", minItems: 1, items: obj(["el"], { el: str("The element's data-id."), text: str("Replaces its content with this text."), html: str("Replaces the element itself."), style: pairs("Changes these inline styles; null removes one."), attrs: pairs("Changes these attributes; null removes one."), remove: { type: "boolean", enum: [true], description: "Removes it." }, before: str("Puts HTML before it."), after: str("Puts HTML after it."), prepend: str("Puts HTML first inside it."), append: str("Puts HTML last inside it.") }) },
    }),
    run: async (a, c) => { const { design, board, at } = boardOf(c.store, a.board, c.session.id), edits = await c.images.edits(a.edits as Edit[]); return { text: wrote(at, await c.store.tx(() => c.store.edit(design, board, { base: a.base, edits, op: a.op }, c.session.id)), c, wentTo(c.store, a.board, at)) }; },
  },
  {
    name: "canvas_look", title: "See a board", readOnly: true,
    description: "A picture of the board, or of one element or area. Look at what you drew before you say it's done. With steps, it is used first, as the person would in Use, and you see where that leads and what its script did wrong.",
    schema: obj(["board"], { board: BOARD, el: str("Only this element, by its data-id."), area: obj(["x", "y", "w", "h"], { x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" } }), steps: { type: "array", maxItems: MOST_STEPS, items: obj([], { click: str("Click this element, by its data-id."), type: str("Fill in this field, by its data-id."), text: str("What to type there, or the value to pick in a select."), key: str('Press this key, such as "Escape" or "Enter".'), at: str("Where to press it, by data-id.") }), description: 'Done in order before the picture, such as [{"click": "e12"}, {"type": "e14", "text": "Robin"}, {"key": "Escape"}]. An empty list only runs its script.' } }),
    run: async (a, c) => {
      const { board } = boardOf(c.store, a.board, c.session.id), h = c.store.head(board.id); if (h.hash === null) throw new UserError(`${board.name} was removed.`);
      const steps = a.steps && stepsFrom(a.steps), { file, ran } = await c.shots.take({ steps, hash: h.hash, w: board.w, h: board.h, el: a.el, rect: a.area as Rect | undefined, scale: !a.el && !a.area && board.w > 1600 ? 1600 / board.w : 1 });
      const next = ran && ran.done < ran.of ? a.steps[ran.done] : null;
      const went = !ran ? "" : `${next ? ` It stopped after ${ran.done} of ${ran.of} steps: ${next.click ?? next.type ?? next.at ?? "that"} isn't there or can't be seen then.` : ran.of ? ` All ${ran.of} steps worked.` : ""}${ran.errors.length ? `\nIts script said:\n${ran.errors.map(e => `- ${e}`).join("\n")}` : ""}`;
      return { text: `${a.board} at revision ${h.rev}.${went}${c.deliver.reminder(c.session.id)}`, image: file };
    },
  },
  {
    name: "canvas_comments", title: "Get your comments",
    description: "The comments the person sent to you and you haven't answered, and designs they handed you to build. With wait_seconds it waits for the next one.",
    schema: obj([], { wait_seconds: { type: "integer", minimum: 0, maximum: 50, description: "Wait up to this long if there are none. 0 if not given." } }),
    run: async (a, c) => {
      const mine = () => c.store.waitingFor(c.session.id), pages = () => c.store.toBuild(c.session.id);
      const take = async (got?: Got, again = 3): Promise<string> => { const [ok, built] = await c.deliver.may(mine(), pages()); if (!ok.length && !built.length) return ""; let other = false; const text = await c.store.tx(() => { /* It may have gone out again since that was asked, and then it is another question whose it is. */ const same = (x: { updated: number }, o: { updated: number }) => { if (x.updated !== o.updated) other = true; return x.updated === o.updated; }, cs = mine().filter(x => ok.some(o => o.id === x.id && same(x, o))), ps = pages().filter(x => built.some(o => o.board_id === x.board_id && same(x, o))), had = (x: { handed_at: number | null }, in_: boolean | undefined) => in_ && x.handed_at !== null, fresh = cs.filter(x => !had(x, got?.comments.has(x.id))), build = ps.filter(x => !had(x, got?.boards.has(x.board_id))), text = [build.length ? handover(c.store, build) : "", fresh.length ? letter(c.store, fresh) : ""].filter(Boolean).join("\n\n"); for (const x of cs) { c.store.gave(x.id); c.store.answer(x, c.session.id, { state: "working", text: "" }); } c.store.gotPages(ps, true); return text; }); return text || !other || !again ? text : take(got, again - 1); };
      let said = await take();
      if (!said && a.wait_seconds) { const got: Got = { comments: new Set(), boards: new Set() }, heard = await c.deliver.wait(c.session.id, a.wait_seconds * 1000, c.signal, got); said = await take(got); /* More may have come while another Mac was asked. */ if (heard) return { text: [heard, said].filter(Boolean).join("\n\n") }; }
      const passed = c.deliver.passed(c.session.id);
      return { text: `${said || (c.unknown && c.store.waitsInT3() ? "No comments are known to be waiting for you yet. Tackboard is still finding out which session you are, so call canvas_comments once more." : "No comments are waiting for you.")}${passed && `\n\n${passed}`}` };
    },
  },
  {
    name: "canvas_answer", title: "Answer a comment",
    description: "Say what you did about a comment, or ask about it. The person reads this next to the change, so keep it to a sentence or two in plain words.",
    schema: obj(["comment", "state"], { comment: str("The comment, as project/design#c7."), state: { type: "string", enum: ["working", "done", "question"] }, text: str('For done, what changed: "Import is blue now. The other three stay grey."'), options: { type: "array", maxItems: 4, items: { type: "string" }, description: "For a question: short answers the person can pick." }, picture: str("For done, when the comment was on a built page: the full path of a new picture of the page in the running app."), differs: { ...DIFFERS, description: "With a new picture: everything that still differs from the design, as in canvas_built. Give it if your list from before isn't right any more." } }),
    run: async (a, c) => {
      const { comment, project, design } = c.store.resolve(a.comment, c.session.id); if (!comment) throw new UserError(`"${a.comment}" has no comment number. They look like project/design#c7.`);
      if (a.state === "done" && !a.text?.trim()) throw new UserError("Say what changed, in a sentence.");
      if (a.picture && a.state !== "done") throw new UserError("A picture goes with state done.");
      if (a.differs && !a.picture) throw new UserError("differs goes with a new picture of the built page.");
      const differs = a.differs && differsOf(a.differs, c.store.get<{ w: number }>("select w from board where id=?", comment.board_id)!);
      const picture = a.picture ? await c.images.shot(a.picture) : undefined, here = () => c.store.get<Comment>("select * from comment where id=?", comment.id) ?? comment;
      // It went out again, here or on another Mac, and then it may be with another agent by now, as when this one asks for its comments.
      const due = (x: Comment) => x.state === "sent" && x.handed_at === null && x.to_session === c.session.id, asked = here(), half = () => c.store.isShort?.(comment.id) === true, its = due(asked) ? !half() && (await c.deliver.may([{ ...asked, last: 0 }], []))[0].length > 0 : true;
      const { same, more, who } = await c.store.tx(() => {
        const now = here(); // It may have changed while the picture was read.
        // Whoever has this may have more to read first, and whoever had it before is to leave it. Which of them this is can't be said yet.
        if (c.unknown && c.store.dependsOnWho(now, c.session.id)) return { same: false, more: null, who: true };
        if (half() || (due(now) && (!its || !due(asked) || now.asked_at !== asked.asked_at))) throw new UserError(`#c${now.n} went out again since you read it, and another agent may have it by now. Your answer wasn't saved. Call canvas_comments: if it is yours, you get it there with what is new.`);
        if (c.store.unread(now, c.session.id) || c.deliver.early(now, c.session.id, c.turn)) { const more = describe(c.store, now); c.store.gave(now.id); c.store.answer(now, c.session.id, { state: "working", text: "" }); return { same: false, more, who: false }; }
        return { ...c.store.answer(now, c.session.id, { state: a.state, text: a.text ?? "", options: a.options, picture, differs }), more: null, who: false };
      });
      if (who) return { text: "Your answer wasn't saved yet: Tackboard is still finding out which session you are, and there may be something new about this comment. Call canvas_answer again." };
      if (more) return { text: `The person said more about this, or sent it again, since you read it, so your answer wasn't saved yet:\n\n${more}\n\nTake that in, then call canvas_answer again.${c.deliver.reminder(c.session.id)}` };
      const away = c.store.archived(project.id, design.id, comment.board_id);
      return { text: `${away ? `Saved, but the person archived the ${away.kind} ${away.name}, so they won't see this unless they bring it back.` : a.state === "done" ? `The person will see it as done.${slugOf(a.comment.split("#")[1] ?? "").replace(/^c/, "") === String(comment.n) ? "" : ` It is #c${comment.n} now.`}${same && comment.built ? ` ${picture ? "This is the same picture as before" : "They still see the picture from before"}, and the page tells them so. If you changed the page, answer again with a new picture of it.` : same ? ` ${comment.boards ? "None of these boards has" : "Nothing on this board has"} changed since they asked, and the page tells them so. If you meant to change ${comment.boards ? "them, edit them" : "it, edit the board"} now and answer again. If nothing needs to change, make sure your answer says why.` : comment.boards ? wentFor(c.store, comment) : ""}` : a.state === "question" ? "Asked. The answer comes to you as a comment." : "Noted."}${c.deliver.reminder(c.session.id)}` };
    },
  },
  {
    name: "canvas_built", title: "Show a built page",
    description: "When you built a board in the real app: show the person how the page looks there, one board at a time, as soon as each is there. They compare it with the design in the same place and comment on it. The picture has to come from the running app. If you can't show the page as it is, or need to know something before you go on, ask with state question. The answer comes to you like a comment.",
    schema: obj(["board", "state"], {
      board: BOARD, state: { type: "string", enum: ["built", "question", "left_out"], description: "built: here it is. question: you need an answer first. left_out: the person said to leave this one out." },
      differs: DIFFERS, sample: { type: "boolean", description: "true when the picture doesn't show the app as it runs for the person: made-up data, a page made from the app's components, or nobody signed in where somebody should be. The person is told." },
      text: str("For question: what you need to know. For left_out: why. For built: only what isn't on the list in differs, or leave it out."),
      picture: str("Needed for built: the full path of a PNG or JPEG of the page in the running app, taken with the window as large as the board. Twice as sharp is fine."), address: str('Where the person can open the real page, such as "http://localhost:3000/menu".'),
      revision: int("The board's revision you built from. The one that was handed to you, if not given."), options: { type: "array", maxItems: 4, items: { type: "string" }, description: "For a question: short answers the person can pick." },
    }),
    run: async (a, c) => {
      const { project, design, board } = boardOf(c.store, a.board, c.session.id), text = (a.text ?? "").trim(), differs = differsOf(a.differs, board); if (!text && !(a.state === "built" && differs)) throw new UserError(a.state === "question" ? "Say what you want to know." : a.state === "built" ? "List in differs what isn't as it was drawn, or send [] if nothing differs." : "Say why it is left out.");
      if (a.state !== "built" && (differs || a.sample !== undefined)) throw new UserError("differs and sample go with state built.");
      if ((a.state === "built") !== (a.picture !== undefined)) throw new UserError(a.state === "built" ? "Give a picture of the page in the running app. If you can't take one, ask the person with state question." : "A picture goes with state built.");
      const url = a.address === undefined ? undefined : addressOf(a.address), picture = a.picture === undefined ? undefined : await c.images.shot(a.picture);
      const { rev, now } = await c.store.tx(() => c.store.built(design, board, c.session.id, { state: a.state, text, picture, url, rev: a.revision, options: a.options, differs, sample: a.sample }));
      const off = picture && Math.abs(picture.h / picture.w - board.h / board.w) * board.w > 8 ? ` The picture is ${picture.w}×${picture.h} and the board ${board.w}×${board.h}, so they don't line up: ${picture.h / picture.w > board.h / board.w ? "what is below the board's end isn't shown" : "the page ends above the board's end"}. Unless that is what you want, take it again with the window at ${board.w}×${board.h}.` : "";
      const said = a.state === "question" ? "Asked. The answer comes to you as a comment." : a.state === "left_out" ? `${board.name} is left out.` : `The person sees the built page now, beside revision ${rev} of the design.${off}${now ? "" : ` The board has changed since revision ${rev}, and the person sees that the page doesn't have that yet. If you built from a newer one, send this again with revision.`}${differs ? "" : " Next time list what differs in differs, with the place of each, so the person can see where."}`;
      return { text: `${said} (${project.slug}/${design.slug}/${board.slug})${c.deliver.reminder(c.session.id)}` };
    },
  },
  {
    name: "canvas_order", title: "Say what to look at first",
    description: `Which boards the person should look at first, with a line for each, and the order of all of them. Pick those that need a decision, ${FIRST} at most: dark, small and in-between states go under "Other sizes and states" by themselves. What the person chose stays.`,
    schema: obj(["design"], { design: str("The design, as project/design."), boards: { type: "array", minItems: 1, items: { type: "string" }, description: "The order of the boards, first to last. Boards you leave out follow, in the order they have. New boards go last." },
      first: { type: "array", maxItems: FIRST, items: obj(["board", "why"], { board: str("The board's name."), why: str('What to look at on it, in one line: "Press U and go through a whole review yourself." It shows under the picture and beside the open board.') }), description: "The boards to look at first, in this order. It replaces what you said before." } }),
    run: async (a, c) => {
      const { design, project, board } = c.store.resolve(a.design, c.session.id); if (board) throw new UserError("design takes project/design.");
      if (!a.boards && !a.first) throw new UserError("Say which boards to look at first, or their order.");
      for (const x of [...(a.boards ?? []), ...(a.first ?? []).map((f: { board: string }) => f.board)]) c.store.means(design, String(x).split("/").pop()!, c.session.id);
      const { order, notes } = await c.store.tx(() => { const notes = a.first ? c.store.lookFirst(design, a.first) : []; return { order: a.boards ? c.store.order(design, a.boards) : null, notes }; }), look = c.store.boards(design.id).filter(b => b.look !== null).sort((x, y) => x.look! - y.look!).map(b => b.slug);
      return { text: `${order ? `${project.slug}/${design.slug} is in this order now: ${order.join(", ")}.` : ""}${a.first ? `${order ? " " : ""}${look.length ? `The person looks at these first: ${look.join(", ")}.` : "No board is one to look at first."}` : ""}${told(notes)}${c.deliver.reminder(c.session.id)}` };
    },
  },
  {
    name: "canvas_remove", title: "Remove a board",
    description: "Takes a board out of the open version. Earlier versions keep it.",
    schema: obj(["board"], { board: BOARD }),
    run: async (a, c) => { const { design, board } = boardOf(c.store, a.board, c.session.id); await c.store.tx(() => c.store.removeBoard(design, board, c.session.id)); return { text: `Removed ${a.board}. It is still in the history.${c.deliver.reminder(c.session.id)}` }; },
  },
];

export const INSTRUCTIONS = `Tackboard is a design canvas on this Mac: you draw boards, and the person looks, points and comments on them. Use it when they ask you to design, redesign or mock up a screen, or name Tackboard or "the canvas".
1. canvas_open with the folder you work in, the feature by what changes for the person ("A better way to comment"), and about: that in one sentence. One feature, one design: if the project has one that fits, go on there. 2. canvas_write one board per screen, state, theme or size. 3. canvas_look at it and fix what's wrong. 4. canvas_order with first: the few boards that need a decision, with a line on what to look at. 5. Give the person the link, and the one for their phone if canvas_open named one. Once it is merged, canvas_open it with done true.
Name boards that belong together "First run · Phone", "First run · Dark": they are listed and shown together. canvas_order also puts boards in the order to go through them.
The person can also use a board: links lead to other boards, and small scripts make buttons and fields work. canvas_write says how; try it with canvas_look and its steps. When a comment says what the person clicked first, look at the board after the same steps, before and after your change, and keep those elements' data-ids.
Change boards with canvas_edit, passing the revision you read as base. Their comments reach you as messages, or through canvas_comments; make the change, then canvas_answer.
When they hand you a design to build, or ask you to build one, build it in the real app and show each page with canvas_built as soon as it is there.`;

/** What a comment on several boards led to, so the agent sees which it missed. */
function wentFor(store: Store, c: Comment): string {
  const { boards } = store.aboutNow(c), left = boards.filter(b => !b.changed).map(b => b.slug); if (!left.length) return " Every board it was about has changed since they asked.";
  return ` Changed since they asked: ${boards.filter(b => b.changed).map(b => b.slug).join(", ") || "none"}. Not changed: ${left.join(", ")}. If you missed ${left.length === 1 ? "it" : "one"}, change it now and answer again.`;
}

/** Checks arguments against the schema, so a mistake comes back as a sentence and never reaches the store. */
export function check(schema: any, v: unknown, at = ""): void {
  const where = at || "The call";
  if (schema.enum && !schema.enum.includes(v)) throw new UserError(`${where} must be ${schema.enum.join(", ")}.`);
  const t = v === null ? "null" : Array.isArray(v) ? "array" : typeof v, want: string[] = [schema.type].flat();
  if (!want.includes(t) && !(t === "number" && want.includes("integer") && Number.isInteger(v))) throw new UserError(`${where} must be ${want.join(" or ")}, not ${t}.`);
  if (typeof v === "number" && (v < (schema.minimum ?? -Infinity) || v > (schema.maximum ?? Infinity))) throw new UserError(`${where} must be from ${schema.minimum} to ${schema.maximum}.`);
  if (t === "array") { const a = v as unknown[]; if (a.length < (schema.minItems ?? 0) || a.length > (schema.maxItems ?? Infinity)) throw new UserError(`${where} has the wrong number of items.`); a.forEach((x, i) => check(schema.items, x, `${at}[${i}]`)); }
  if (t === "object") {
    const o = v as Record<string, unknown>;
    for (const k of schema.required ?? []) if (o[k] === undefined) throw new UserError(`${at ? `${at} is` : "It's"} missing ${k}.`);
    for (const [k, x] of Object.entries(o)) {
      if (x === undefined) continue;
      const s = schema.properties?.[k] ?? (typeof schema.additionalProperties === "object" ? schema.additionalProperties : null);
      if (!s) throw new UserError(`${at ? `${at} has` : "There's"} no "${k}". It takes ${Object.keys(schema.properties ?? {}).join(", ") || "nothing"}.`);
      check(s, x, at ? `${at}.${k}` : k);
    }
  }
}

export async function call(name: string, args: unknown, c: Ctx): Promise<Out> {
  const t = TOOLS.find(t => t.name === name); if (!t) throw new UserError(`There is no tool ${name}.`);
  check(t.schema, args ?? {});
  try { return await t.run(args ?? {}, c); } catch (e) { if (e instanceof TwoOf) await c.store.tx(() => c.store.heard(e)); throw e; }
}
export type { Design };
