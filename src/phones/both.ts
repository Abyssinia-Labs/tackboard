/**
 * The same phones on every Mac. Each Mac tells the others which phones there are and what locks the line to each, and gives them a
 * place in the group where its phones are. When a Mac is disconnected, it loses that place, and phones get new keys.
 */
import type { Macs } from "../macs/macs";
import { fromText, random, toText } from "../wire/bytes";
import { ID } from "../wire/relay";
import type { Head } from "../wire/session";
import type { Told } from "./book";
import type { Phones } from "./phones";

const isId = (x: unknown): x is string => fromText(x, ID) !== null;
const isPhone = (t: any): t is Told => isId(t?.id) && isId(t.group) && typeof t.name === "string" && fromText(t.psk, 32) !== null && fromText(t.hash, 32) !== null && [t.added, t.seen, t.gen].every(Number.isInteger);

export class Both {
  /** What each was told last. */ private said = new Map<string, string>(); private busy = new Set<string>();
  constructor(private phones: Phones, private macs: Macs) { phones.onChange = () => this.tell(); }
  private get book() { return this.phones.book; }
  /** Something came from another Mac. */
  arrived() { void this.phones.arrived().catch(e => console.error(e)); }

  /** Tells the others what is different. One that is away finds it at the relay. */
  tell() { for (const id of this.macs.links.keys()) this.says(id); }
  private says(id: string) { this.say(id).catch(e => console.error(e)); }
  /** A line to it is open. */
  opened(id: string) { this.said.delete(id); this.says(id); }
  private async say(id: string) {
    if (this.busy.has(id)) return; this.busy.add(id);
    try {
      for (let l; (l = this.macs.links.get(id)); ) {
        const { book } = this, within = Object.fromEntries([this.macs.circle.group, book.group, ...book.doors].flatMap(g => (g ? [[g.group, g.me]] : []))), all = book.all().map(({ id, group, name, psk, hash, added, seen, gen }) => ({ id, group, name, psk: toText(psk), hash, added, seen, gen }) satisfies Told);
        const head: Head = { phones: { all, gone: book.gone, in: within, give: book.given.filter(g => g.peer === id && !(g.group in (book.within[id] ?? {}))).map(({ group, id, token }) => ({ group, id, token })) } }, now = JSON.stringify({ ...head.phones as object, all: all.map(p => ({ ...p, seen: 0 })) });
        if (this.said.get(id) === now || (!all.length && !book.gone.length && !this.said.has(id) && !l.talk)) return; if (!(await l.tell(head))) return; this.said.set(id, now);
      }
    } finally { this.busy.delete(id); }
  }

  /** What another Mac says. */
  async heard(id: string, x: any): Promise<void> {
    const { book, phones } = this, list = (v: unknown): any[] => (Array.isArray(v) ? v.slice(0, 1000) : []); let news = false;
    for (const g of list(x?.gone)) if (isId(g) && book.get(g)) { phones.forget(g); news = true; }
    for (const t of list(x?.all)) if (isPhone(t) && book.hear({ ...t, name: t.name.slice(0, 40) })) news = true;
    book.within = { ...book.within, [id]: Object.fromEntries(Object.entries((x?.in ?? {}) as object).filter(([g, me]) => isId(g) && isId(me)).slice(0, 20)) as Record<string, string> };
    for (const g of list(x?.give)) if (isId(g?.group) && isId(g.id) && fromText(g.token, 32) !== null && g.group !== this.macs.circle.group?.group) {
      const had = book.into(g.group); if (!had) { book.doors = [...book.doors, { group: g.group, me: g.id, token: g.token }]; news = true; } else if (had.me !== g.id) phones.putOut([{ group: g.group, id: g.id }]); // Two Macs gave it a place at the same moment.
    }
    if (news) phones.settle(); await this.give(id); this.tell();
  }
  /** Gives it a place in each group of phones that it isn't in. */
  private async give(peer: string) {
    const { book, phones } = this, in_ = book.within[peer] ?? {}, groups = new Set(book.all().map(p => p.group));
    for (const group of groups) if (group && group !== this.macs.circle.group?.group && !(group in in_) && !book.given.some(g => g.peer === peer && g.group === group) && book.into(group)) book.given = [...book.given, { peer, group, id: toText(random(16)), token: toText(random(32)) }];
    book.given = book.given.filter(g => groups.has(g.group)); for (const g of book.given) if (g.peer === peer && !(g.group in in_)) await phones.letIn(g);
  }

  /** It isn't one of your Macs any more: it gets nothing, and what it knew about phones is no good from then on. */
  left(peer: string) {
    const { book, phones } = this, in_ = { ...book.within[peer], ...Object.fromEntries(book.given.filter(g => g.peer === peer).map(g => [g.group, g.id])) }, group = this.macs.circle.group?.group; if (group && book.holds(group)) in_[group] = peer;
    book.given = book.given.filter(g => g.peer !== peer); const { [peer]: _, ...rest } = book.within; book.within = rest; this.said.delete(peer); phones.spoil(); phones.putOut(Object.entries(in_).map(([group, id]) => ({ group, id })));
  }
  /** This Mac isn't one of them any more. The phones stay with the others. */
  alone() { this.said.clear(); this.phones.forgetAll(); }
}
