/**
 * One comment, two Macs, a phone and an agent on each Mac. People change the same draft while the Macs are apart, the phone says it
 * again or sends it, and agents take it, at once or in a way that takes a while. What has to come out is worked out here from who knew what, and not from how the Macs do it.
 *
 * DRAFTS=<first>-<last> tries other orders. A failure names its order.
 */
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { letter } from "../src/deliver";
import { Book } from "../src/phones/book";
import { takeLeft } from "../src/phones/mail";
import { Numbers } from "../src/phones/numbers";
import type { Comment, Design, Saying, Store, Told } from "../src/store";
import { Mac, carry, looks, loose, meet } from "./macs";

setDefaultTimeout(process.env.DRAFTS ? 900_000 : 120_000);
let macs: Mac[] = []; afterEach(() => { for (const m of macs) m.end(); macs = []; });
const dice = (seed: number) => { let s = seed * 2654435761 >>> 0; return (n: number) => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; }; };
const BOARDS = ["basket", "map", "pay"], ONCE = "once".padEnd(22, "-");
/** Something a person did with it, and what was known there then. */
type Did = { i: number; at: number; knew: Set<number>; words?: string; about?: string[]; note?: boolean; gone?: boolean; sent?: boolean; heard?: boolean };

async function life(seed: number) {
  const roll = dice(seed), log: string[] = [], real = Date.now, a = new Mac("Studio"), b = new Mac("Air"); macs.push(a, b); let now = 1_800_000_000_000; Date.now = () => (now += 7);
  try {
    const d = await a.design("Order page"); await a.repo(); await b.repo(); for (const x of BOARDS) await a.write(d, x, `<main><h1>${x}</h1></main>`); await a.design("Other"); const agents = new Map([[a, (await a.agent()).id], [b, (await b.agent()).id]]); await a.begin(); await b.begin(); await meet(a, b);
    const out = new Numbers(a.store, a.shared), on = (x: string) => out.out("board", a.at(`loaf/order-page/${x}`).board!.id), first = roll(2) ? ["basket"] : ["basket", "map"], said = { design: "loaf/order-page", boards: first, on: first.map(on), text: "Red", once: ONCE, note: !roll(3) }, byPhone = !!roll(4);
    const mail = (m: Mac, to: number | null) => m.tx(s => takeLeft(s, new Numbers(m.store, m.shared), new Book(s), { at: Date.now(), ref: "loaf/order-page", to: null, say: [{ ...said, to }], send: [] }, { name: "Phone", own: false }));
    const its = (m: Mac) => m.store.get<Comment>("select * from comment"), dids: Did[] = [], knows = new Map<Mac, Set<number>>([[a, new Set()], [b, new Set()]]); let words = 0; const told: { by: Mac; text: string; about: string[] }[] = [];
    const did = (m: Mac, x: Partial<Did>) => { const i = dids.length; dids.push({ i, at: now, knew: new Set(knows.get(m)), ...x }); knows.get(m)!.add(i); };
    /** Of those that are where the comment is. */ const some = (m: Mac, c: Comment) => { const all = m.store.boards(c.design_id).map(b => b.slug).sort(), x = all.filter(() => roll(2)); return x.length ? x : [all[roll(all.length)]!]; }, slugs = (s: Store, c: Comment) => (JSON.parse(c.boards!) as { id: number }[]).map(b => s.get<{ slug: string }>("select slug from board where id=?", b.id)!.slug).sort(), /** What it shows of those. */ shown = (m: Mac, c: Comment) => m.store.aboutNow(c).boards.map(b => b.slug).sort();
    /** Codex is being given it, and until that is done a lot can happen. */ const taking = new Map<Mac, { cs: Told[]; said: Saying }>(), took = async (m: Mac) => { const t = taking.get(m); if (!t) return; taking.delete(m); await m.tx(s => s.handed(t.cs, t.said)); did(m, { heard: true }); log.push(`  ${m.name}'s agent has it`); };
    const takes = async (m: Mac) => { if (taking.has(m)) return took(m); const cs = m.store.waitingFor(agents.get(m)!).filter(c => c.state === "sent" && c.handed_at === null); if (!cs.length) return; told.push({ by: m, text: letter(m.store, cs), about: slugs(m.store, cs[0]!) }); taking.set(m, { cs, said: m.store.saying(cs) }); log.push(`  ${m.name}'s agent is being told`); };
    const hears = async (m: Mac) => { const by = agents.get(m)!; await m.tx(s => { const cs = s.waitingFor(by).filter(c => c.state === "sent" && c.handed_at === null); if (!cs.length) return; told.push({ by: m, text: letter(s, cs), about: slugs(s, cs[0]!) }); s.handed(cs); did(m, { heard: true }); log.push(`  ${m.name}'s agent hears it`); }); };
    if (byPhone) await mail(a, null); else await a.tx(s => s.commentAll(d, first, { text: "Red", state: said.note ? "note" : "waiting" })); log.push(`${byPhone ? "the phone" : "a person"} writes it about ${first}${said.note ? ", a note" : ""}`); let phoneSent = false; if (!byPhone || roll(2)) await meet(a, b); else if (roll(2)) await mail(b, null);
    const isAway = (m: Mac) => { const { id, design_id, p } = m.store.get<{ id: number; design_id: number; p: number }>("select b.id, b.design_id, d.project_id p from board b join design d on d.id=b.design_id where b.slug='map'")!; return !!m.store.archived(p, design_id, id); };
    for (let n = 3 + roll(12); n--; ) {
      const m = roll(2) ? a : b, other = m === a ? b : a, c = its(m), draft = c && (c.state === "waiting" || c.state === "note") && c.undo_to === null, what = roll(14);
      if (what < 2) { log.push(`${m.name} says all to ${other.name}`); await carry(m, other, roll(2) ? 1 : 1e9); for (const i of knows.get(m)!) knows.get(other)!.add(i); }
      else if (what === 2) { log.push("they talk"); await meet(a, b); for (const i of [...knows.get(a)!, ...knows.get(b)!]) for (const k of knows.values()) k.add(i); }
      else if (what === 3) { if (!byPhone) continue; log.push(`the phone says it again to ${m.name}`); await mail(m, null); }
      else if (what === 4 && byPhone && !phoneSent && roll(2)) { log.push(`the phone sends it by ${m.name}`); const was = its(m); await mail(m, out.out("session", agents.get(a)!)); const c = its(m); if (c?.state === "sent" && was?.state !== "sent") { phoneSent = true; did(m, { sent: true }); } }
      else if (what === 5) await (roll(2) ? hears(m) : takes(m));
      else if (what === 13) { const at = m.store.get<{ d: string }>("select d.slug d from board b join design d on d.id=b.design_id where b.slug='map'")!.d, to = at === "other" ? "order-page" : "other"; if (roll(2)) { const away = isAway(m); log.push(`${m.name} ${away ? "brings map back" : "archives map"}`); await m.tx(s => s.putAway(`loaf/${at}/map`, !away)); continue; } if (isAway(m)) continue; log.push(`${m.name} moves map to ${to}`); await m.tx(s => s.move(`loaf/${at}/map`, { design: `loaf/${to}` })); }
      else if (!draft) continue;
      else if (what < 8) { const text = roll(4) ? `w${++words}` : "Red", pick = some(m, c), about = roll(2) && pick.join() !== shown(m, c).join() ? pick : undefined; /* To choose what is chosen already is no change. */ if (m.store.messages(c.id)[0]!.text === text) continue; log.push(`${m.name}: "${text}"${about ? ` about ${about}` : ""}`); await m.tx(s => s.editDraft(c, { text, ...(about && { boards: about }) })); did(m, { words: text, ...(about && { about }) }); }
      else if (what < 10) { const about = some(m, c); if (about.join() === shown(m, c).join()) continue; log.push(`${m.name}: about ${about}`); await m.tx(s => s.editDraft(c, { boards: about })); did(m, { about }); }
      else if (what === 10) { const note = c.state !== "note"; log.push(`${m.name}: ${note ? "a note" : "no note"}`); await m.tx(s => s.editDraft(c, { note })); did(m, { note }); }
      else if (what === 11) { if (roll(2)) continue; log.push(`${m.name} throws it away`); await m.tx(s => s.editDraft(c, { delete: true })); did(m, { gone: true }); }
      else if (c.state === "waiting") { log.push(`${m.name} sends it`); await m.tx(s => s.sendReview(s.get<Design>("select * from design where id=?", c.design_id)!, [[c.id, agents.get(m)!]])); did(m, { sent: true }); }
    }
    log.push("the end"); await meet(a, b); /* What is only about an archived board waits until that is back. */ if (isAway(a)) { const at = a.store.get<{ d: string }>("select d.slug d from board b join design d on d.id=b.design_id where b.slug='map'")!.d; await a.tx(s => s.putAway(`loaf/${at}/map`, false)); } for (const m of [a, b]) await took(m); if (roll(2)) { await carry(a, b); await meet(a, b); } else { await carry(b, a); await meet(a, b); }
    for (let i = 0; i < 4; i++) { for (const m of [a, b]) await hears(m); await meet(a, b); }
    for (const m of [a, b]) expect(loose(m), m.name).toEqual({ waits: [], dirty: [], temporary: [], comments: [] }); expect(looks(b)).toEqual(looks(a));
    // What nobody did anything after that knew of it. An act that knew of another one stands over it.
    const last = (has: (x: Did) => boolean) => dids.filter(x => has(x) && !dids.some(y => has(y) && y.knew.has(x.i))), gone = dids.filter(x => x.gone), /* Whoever threw it away knew all that was done with it. */ away = gone.length > 0 && dids.every(x => x.gone || gone.some(g => g.knew.has(x.i))), c = its(a), say = (x: string) => { throw new Error(x); };
    if (away) { if (c && /* When one heard only half before both threw it away, or had other words that had to be put together first, it can be there once more. Nothing is lost by that. */ !(log.some(l => l.includes("says all to")) && (gone.length > 1 || new Set(dids.filter(x => x.words !== undefined).map(x => x.words)).size > 1))) say("It was thrown away, and is there."); return; }
    /* Whoever threw it away had done the same with it as the other one. */ const same = (x: Did) => !x.sent && !x.heard && (["words", "note", "about"] as const).every(k => x[k] === undefined || dids.some(y => y !== x && gone.some(g => g.knew.has(y.i)) && `${y[k]}` === `${x[k]}`));
    if (!c && gone.length && dids.every(x => x.gone || gone.some(g => g.knew.has(x.i)) || same(x))) return; if (!c) say(gone.length ? "Somebody went on with it, and it is gone." : "It is gone, and nobody threw it away.");
    const texts = a.store.messages(c!.id).map(x => x.text), means = last(x => x.words !== undefined); for (const x of means) if (!texts.includes(x.words!) && /* Both wrote the same, and whoever wrote something else after one of them did so after both. */ !dids.some(z => z !== x && z.words === x.words && dids.some(y => y.words !== undefined && y.knew.has(z.i)))) say(`"${x.words}" is lost: ${texts}`); if (new Set(texts).size < texts.length && texts.some((t, i) => texts.indexOf(t) !== i && dids.filter(x => x.words === t).length + (t === "Red" ? 1 : 0) < 2) /* Two people wrote the same. */) say(`Said twice: ${texts}`);
    const /* Also what is in another design by now: nobody chose that. */ is = slugs(a.store, c!), chose = last(x => !!x.about), apart = (x: Did, y: Did) => x !== y && !x.knew.has(y.i) && !y.knew.has(x.i), abouts = dids.filter(x => x.about), all = (xs: Did[]) => (xs.length ? [...new Set(xs.flatMap(x => x.about!))] : [...first]).sort(), want = all(chose);
    /* Chosen on both while they were apart, it is about all of those, and it may keep one that was chosen in between. */ const both = chose.length > 1 || chose.some(x => abouts.some(y => apart(x, y))), right = (want: string[]) => (both ? want.every(x => is.includes(x)) : is.join() === want.join());
    /* The same choice on both can count as one, and whoever chose something else after one of them did so after both. */ const once = chose.filter(x => !abouts.some(z => apart(x, z) && z.about!.join() === x.about!.join() && abouts.some(y => y.knew.has(z.i)))); if (!right(want) && !(once.length && right(all(once)))) say(`It is about ${is}, not ${want}.`);
    // Whoever it was sent to was told all that stands, and about those boards.
    if (c!.state === "working" || c!.state === "sent") { const heard = told.filter(x => its(x.by)?.to_session === agents.get(x.by)); if (!heard.length) say(`Whoever has it was never told: ${c!.state}`); for (const t of texts) if (!heard.some(x => x.text.includes(t))) say(`"${t}" was never told: ${c!.state}`); if (heard.at(-1)!.about.join() !== is.join()) say(`The agent was told ${heard.at(-1)!.about}, and it is about ${is}.`); }
    const note = last(x => x.note !== undefined).sort((x, y) => y.at - x.at)[0]; if (!dids.some(x => x.sent) && !gone.length && (c!.state === "note") !== (note?.note ?? said.note)) say(`It is ${c!.state}.`);
  } catch (e) { throw new Error(`Order ${seed}: ${e instanceof Error ? e.message : e}\n${log.join("\n")}`); } finally { Date.now = real; for (const m of macs.splice(0)) m.end(); }
}

const [from, to] = (process.env.DRAFTS ?? "1-250").split("-").map(Number) as [number, number];
test("whatever two people, a phone and two agents do with one draft, what each of them meant stands", async () => {
  const wrong: string[] = []; for (let seed = from; seed <= to; seed++) try { await life(seed); } catch (e) { wrong.push((e as Error).message); } if (wrong.length) throw new Error(`${wrong.length} of ${to - from + 1} orders went wrong. The shortest:\n${wrong.sort((a, b) => a.split("\n").length - b.split("\n").length).slice(0, 4).join("\n\n")}`);
});
