/**
 * Hybrid public key encryption as RFC 9180 describes it, with a secret both sides know (its "PSK" mode). Every step is one of
 * WebCrypto's own: ECDH on P-256, HKDF and HMAC with SHA-256, AES-128-GCM. This file only puts them in the order the RFC gives,
 * and test/wire.test.ts checks it against the RFC's own examples. P-256, because Bun's WebCrypto can't derive with X25519 yet.
 *
 * Each message has a number that isn't sent: both sides count. One that is altered, left out, repeated or out of order can't be
 * opened, and after that nothing can, so whoever is in between can only cut the line.
 */
import { type Bytes, join, utf8 } from "./bytes";

/** A public key, and what a sender puts before its first message. */
export const KEY = 65;
/** How much longer a message is once it is locked. */
export const TAG = 16;
const KEM = Uint8Array.of(0, 0x10), SUITE = join(utf8("HPKE"), KEM, Uint8Array.of(0, 1, 0, 1)), KEM_SUITE = join(utf8("KEM"), KEM);
const NONE = new Uint8Array(0), MODE_PSK = 1, KEY_BYTES = 16, NONCE = 12, HASH = 32;
const P256 = { name: "ECDH", namedCurve: "P-256" } as const;

async function hmac(key: Uint8Array, data: Uint8Array): Promise<Bytes> {
  // An empty key counts as zeros, and WebCrypto doesn't take an empty one.
  const k = await crypto.subtle.importKey("raw", (key.length ? key : new Uint8Array(HASH)) as Bytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data as Bytes));
}
const extract = (suite: Uint8Array, salt: Uint8Array, label: string, ikm: Uint8Array) => hmac(salt, join(utf8("HPKE-v1"), suite, utf8(label), ikm));
/** Nothing here needs more than one block of 32 bytes. */
const expand = async (suite: Uint8Array, prk: Uint8Array, label: string, info: Uint8Array, length: number) => (await hmac(prk, join(Uint8Array.of(0, length), utf8("HPKE-v1"), suite, utf8(label), info, Uint8Array.of(1)))).slice(0, length);

export type Pair = { pub: Bytes; key: CryptoKey };
export async function pair(keep = false): Promise<Pair> {
  const k = await crypto.subtle.generateKey(P256, keep, ["deriveBits"]) as CryptoKeyPair;
  return { pub: new Uint8Array(await crypto.subtle.exportKey("raw", k.publicKey)), key: k.privateKey };
}
/** Throws when it isn't a point on the curve. */
const publicKey = (raw: Uint8Array) => { if (raw.length !== KEY) throw new Error("That isn't a key."); return crypto.subtle.importKey("raw", raw as Bytes, P256, false, []); };
async function shared(mine: CryptoKey, theirs: Uint8Array, enc: Uint8Array, to: Uint8Array): Promise<Bytes> {
  const dh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: await publicKey(theirs) }, mine, 256));
  return expand(KEM_SUITE, await extract(KEM_SUITE, NONE, "eae_prk", dh), "shared_secret", join(enc, to), HASH);
}

/** What both sides know, and what the messages are for. The other side has to give the same of all three. */
export type Known = { psk: Uint8Array; id: Uint8Array; info: Uint8Array };
async function schedule(secret: Uint8Array, k: Known, use: "encrypt" | "decrypt"): Promise<Lock> {
  if (k.psk.length < 32 || !k.id.length) throw new Error("The shared secret is too short.");
  const context = join(Uint8Array.of(MODE_PSK), await extract(SUITE, NONE, "psk_id_hash", k.id), await extract(SUITE, NONE, "info_hash", k.info)), s = await extract(SUITE, secret, "secret", k.psk);
  const [key, nonce] = await Promise.all([expand(SUITE, s, "key", context, KEY_BYTES), expand(SUITE, s, "base_nonce", context, NONCE)]);
  return new Lock(await crypto.subtle.importKey("raw", key, "AES-GCM", false, [use]), nonce);
}
/** One direction, message by message. */
export class Lock {
  private n = 0; private last: Promise<unknown> = Promise.resolve(); broken = false;
  constructor(private key: CryptoKey, private base: Bytes) {}
  private next(): Bytes { const out = this.base.slice(); let n = this.n++; if (n >= 2 ** 40) throw new Error("This key has been used enough."); for (let i = out.length - 1; n > 0; i--, n = Math.floor(n / 256)) out[i]! ^= n % 256; return out; }
  /** Messages are locked and opened in the order this is called in. */
  private turn<T>(run: () => Promise<T>): Promise<T> { const p = this.last.then(() => { if (this.broken) throw new Error("This line is broken."); return run(); }); this.last = p.catch(() => { this.broken = true; }); return p; }
  seal(data: Uint8Array, about: Uint8Array = NONE): Promise<Bytes> { return this.turn(async () => new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: this.next(), additionalData: about as Bytes }, this.key, data as Bytes))); }
  open(data: Uint8Array, about: Uint8Array = NONE): Promise<Bytes> { return this.turn(async () => new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: this.next(), additionalData: about as Bytes }, this.key, data as Bytes))); }
}
/** To whoever has the other half of `to` and knows the same. `enc` goes along, before the first message. `from` is only for tests. */
export async function sender(to: Uint8Array, k: Known, from?: Pair): Promise<{ enc: Bytes; lock: Lock }> {
  const e = from ?? await pair(); return { enc: e.pub, lock: await schedule(await shared(e.key, to, e.pub, to), k, "encrypt") };
}
export const receiver = async (me: Pair, enc: Uint8Array, k: Known): Promise<Lock> => schedule(await shared(me.key, enc, enc, me.pub), k, "decrypt");
