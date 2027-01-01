/**
 * The phone's key. It comes out of a passkey, so every browser and app on the phone gets to the same one, and none of them has
 * to be told it. Once it was asked for, the browser keeps it in a form that can be used and not read.
 */
import { type Bytes, random } from "../wire/bytes";
import { type Card, PRF_INPUT, cardBytes, cardFrom, rootOf } from "../wire/keys";

export type Kept = Card & { root: CryptoKey; /** What to lock mail with. */ key: Bytes | null; /** What the Mac is called. */ name: string; /** The one it talked to last, if it isn't the one it was connected with. */ last?: string; /** How many keys it had before. */ gen?: number; /** Other apps can get to the key, too. */ pass: boolean };
/** `no`: you closed it. `never`: this app or browser can't do it, and said so before you could have. */
export type Not = "no" | "never";
/** Nobody closes a sheet that fast. */
const QUICK = 400;

const can = () => typeof PublicKeyCredential !== "undefined" && !!navigator.credentials;
type Prf = { prf?: { enabled?: boolean; results?: { first?: BufferSource } } };
const secretOf = (c: PublicKeyCredential): Bytes | null => { const x = (c.getClientExtensionResults() as Prf).prf?.results?.first; return x ? new Uint8Array(ArrayBuffer.isView(x) ? x.buffer.slice(x.byteOffset, x.byteOffset + x.byteLength) : x as ArrayBuffer) as Bytes : null; };
const first = { prf: { eval: { first: PRF_INPUT } } } as AuthenticationExtensionsClientInputs;
async function tried<T>(f: () => Promise<T | null>): Promise<T | Not> { const from = performance.now(); try { return (await f()) ?? "no"; } catch (e) { return (e as Error).name === "NotSupportedError" || (e as Error).name === "SecurityError" || performance.now() - from < QUICK ? "never" : "no"; } }

/** Saves a passkey for this Mac. `again`: it is saved, but the key only comes when it is asked for, which takes another tap. */
export async function save(card: Card, name: string): Promise<CryptoKey | { again: BufferSource } | Not> {
  if (!can()) return "never";
  const c = await tried(() => navigator.credentials.create({ publicKey: { rp: { name: "Tackboard" }, user: { id: cardBytes(card), name, displayName: name }, challenge: random(32), pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }], authenticatorSelection: { residentKey: "required", requireResidentKey: true, userVerification: "required" }, extensions: first } }) as Promise<PublicKeyCredential | null>);
  if (typeof c === "string") return c; const s = secretOf(c); return s ? rootOf(s) : (c.getClientExtensionResults() as Prf).prf?.enabled === false ? "never" : { again: c.rawId };
}
/** Asks for the key of a passkey that was saved before. */
export async function ask(id?: BufferSource): Promise<{ card: Card | null; root: CryptoKey } | Not> {
  if (!can()) return "never";
  const c = await tried(() => navigator.credentials.get({ publicKey: { challenge: random(32), userVerification: "required", allowCredentials: id ? [{ type: "public-key", id }] : [], extensions: first } }) as Promise<PublicKeyCredential | null>);
  if (typeof c === "string") return c; const s = secretOf(c), u = (c.response as AuthenticatorAssertionResponse).userHandle; return s ? { card: u && cardFrom(new Uint8Array(u)), root: await rootOf(s) } : "never";
}

/* ---- kept in this browser ---- */
const within = <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) => new Promise<T>((ok, no) => {
  const o = indexedDB.open("tackboard", 1); o.onupgradeneeded = () => o.result.createObjectStore("key"); o.onerror = () => no(o.error);
  o.onsuccess = () => { const t = o.result.transaction("key", mode), r = f(t.objectStore("key")); t.oncomplete = () => { o.result.close(); ok(r.result); }; t.onerror = t.onabort = () => { o.result.close(); no(t.error); }; };
});
/** A browser that keeps nothing asks for the passkey every time. */
export const kept = () => within<Kept | undefined>("readonly", s => s.get("key")).then(k => k ?? null, () => null);
export const keepKey = (k: Kept) => within("readwrite", s => s.put(k, "key")).then(() => {}, () => {});
/** The Mac doesn't know this phone any more. */
export async function forget(k: Card | null) {
  await within("readwrite", s => s.delete("key")).catch(() => {});
  const p = typeof PublicKeyCredential === "undefined" ? null : PublicKeyCredential as unknown as { signalAllAcceptedCredentials?: (o: object) => Promise<void> }; if (k) try { await p?.signalAllAcceptedCredentials?.({ rpId: location.hostname, userId: btoa(String.fromCharCode(...cardBytes(k))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), allAcceptedCredentialIds: [] }); } catch {}
}
