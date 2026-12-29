/**
 * A line between two devices, locked from end to end. The guest calls and the host answers. Both make a key for this one line,
 * and both have to know the same secret, so whoever is in between can't take either side, and what was said can't be read later,
 * not even with that secret. What is locked is in hpke.ts.
 *
 *   guest → host   hello    a fresh key
 *   host → guest   answer   a fresh key, then the first message to the guest
 *   guest → host   confirm  the first message to the host. Before this the host does nothing that is asked.
 *   both ways      data
 */
import { type Bytes, fromText, join, utf8, words } from "./bytes";
import { KEY, type Known, type Lock, type Pair, TAG, pair, receiver, sender } from "./hpke";

/** What the two sides say inside a line. The host says its number first, so a page that is newer can tell. */
export const TALK = 1;
/** How much a host sends before the guest says it has it, so that something small never waits long behind something large. */
export const AHEAD = 1024 * 1024;
const STEP = { hello: 1, answer: 2, confirm: 3, data: 4 } as const;
export type Ends = { group: string; host: string; guest: string };
const bytesOf = (e: Ends) => join(...[e.group, e.host, e.guest].map(s => { const b = fromText(s, 16); if (!b) throw new Error("That isn't an id."); return b; }));
const known = (psk: Uint8Array, e: Ends, way: "to guest" | "to host", guest: Uint8Array, host: Uint8Array): Known => ({ psk, id: fromText(e.guest, 16)!, info: join(utf8(`tackboard/1 session ${way}\0`), bytesOf(e), guest, host) });
const step = (n: number, ...parts: Uint8Array[]) => join(Uint8Array.of(n), ...parts);
const parts = (b: Uint8Array, n: number, ...sizes: number[]): Bytes[] => { const all = sizes.reduce((a, s) => a + s, 1); if (b[0] !== n || b.length < all) throw new Error("Not understood"); let at = 1; const out = sizes.map(s => b.slice(at, (at += s)) as Bytes); out.push(b.slice(at) as Bytes); return out; };
export type Locks = { out: Lock; in: Lock };
export const isHello = (b: Uint8Array) => b[0] === STEP.hello && b.length === 1 + KEY;

/** The guest's side. `answered` gives what the host said first, and which of the keys it knew. */
export async function call(e: Ends, ...psks: Uint8Array[]): Promise<{ hello: Bytes; answered: (b: Uint8Array) => Promise<{ said: Bytes; nth: number; confirm: (first: Uint8Array) => Promise<{ bytes: Bytes; locks: Locks }> }> }> {
  const mine = await pair();
  return { hello: step(STEP.hello, mine.pub), answered: async b => {
    const [host, enc, ct] = parts(b, STEP.answer, KEY, KEY) as [Bytes, Bytes, Bytes]; let nth = 0, down, said: Bytes;
    for (;; nth++) try { down = await receiver(mine, enc, known(psks[nth]!, e, "to guest", mine.pub, host)); said = await down.open(ct); break; } catch (x) { if (nth + 1 >= psks.length) throw x; }
    const psk = psks[nth]!, open = down; return { said, nth, confirm: async first => { const up = await sender(host, known(psk, e, "to host", mine.pub, host)); return { bytes: step(STEP.confirm, up.enc, await up.lock.seal(first)), locks: { out: up.lock, in: open } }; } };
  } };
}
/** The host's side. */
export async function answer(e: Ends, psk: Uint8Array, hello: Uint8Array, first: Uint8Array): Promise<{ bytes: Bytes; confirmed: (b: Uint8Array) => Promise<{ said: Bytes; locks: Locks }> }> {
  const [guest] = parts(hello, STEP.hello, KEY) as [Bytes], mine = await pair(), down = await sender(guest, known(psk, e, "to guest", guest, mine.pub));
  return { bytes: step(STEP.answer, mine.pub, down.enc, await down.lock.seal(first)), confirmed: async b => { const [enc, ct] = parts(b, STEP.confirm, KEY) as [Bytes, Bytes], up = await receiver(mine, enc, known(psk, e, "to host", guest, mine.pub)); return { said: await up.open(ct), locks: { out: down.lock, in: up } }; } };
}

/** One message: a few words about it, and bytes. */
export type Head = Record<string, unknown>;
export const pack = (head: Head, body: Uint8Array = new Uint8Array(0)): Bytes => { const h = utf8(JSON.stringify(head)), n = new Uint8Array(4); new DataView(n.buffer).setUint32(0, h.length); return join(n, h, body); };
export function unpack(b: Uint8Array): { head: Head; body: Bytes } { const n = b.length < 4 ? -1 : new DataView(b.buffer, b.byteOffset).getUint32(0); if (n < 2 || n > b.length - 4) throw new Error("Not understood"); const head = JSON.parse(words(b.subarray(4, 4 + n))); if (typeof head !== "object" || head === null || Array.isArray(head)) throw new Error("Not understood"); return { head, body: b.slice(4 + n) as Bytes }; }
/** How much goes into one message, so it fits through the relay with everything around it. */
export const PIECE = 128 * 1024 - TAG - 1024;

/** An open line. What comes in is read in order. If anything about it is wrong, the line is over, and `over` is called once. */
export class Pipe {
  private done = false; private turn: Promise<unknown> = Promise.resolve();
  constructor(private locks: Locks, private send: (b: Bytes) => void, private got: (head: Head, body: Bytes) => void, private over: () => void) {}
  say(head: Head, body?: Uint8Array): Promise<void> { return this.locks.out.seal(pack(head, body)).then(b => { if (!this.done) this.send(step(STEP.data, b)); }); }
  hear(b: Uint8Array): Promise<void> {
    if (this.done) return Promise.resolve();
    const p = b[0] === STEP.data ? this.locks.in.open(b.slice(1)) : Promise.reject(new Error("Not understood"));
    const did = this.turn.then(() => p).then(x => { if (!this.done) { const { head, body } = unpack(x); this.got(head, body); } }); p.catch(() => {}); this.turn = did.catch(() => this.end()); return did.catch(() => {});
  }
  end(tell = true) { if (this.done) return; this.done = true; if (tell) this.over(); }
}

/* ---- for a device that isn't there ---- */

/** `id` is the number the relay knows the message by, so the same words can't be sent on as another message. */
const mailInfo = (e: Ends, id: Uint8Array) => join(utf8("tackboard/1 mail\0"), bytesOf(e), id);
export async function sealMail(to: Uint8Array, e: Ends, psk: Uint8Array, id: Uint8Array, data: Uint8Array): Promise<Bytes> { const s = await sender(to, { psk, id: fromText(e.guest, 16)!, info: mailInfo(e, id) }); return join(s.enc, await s.lock.seal(data)); }
export async function openMail(me: Pair, e: Ends, psk: Uint8Array, id: Uint8Array, b: Uint8Array): Promise<Bytes> { return (await receiver(me, b.slice(0, KEY), { psk, id: fromText(e.guest, 16)!, info: mailInfo(e, id) })).open(b.slice(KEY)); }
/** Older than this isn't taken any more, and until then the host remembers what it had. The relay keeps nothing for longer. */
export const MAIL_AGE = 31 * 864e5;
