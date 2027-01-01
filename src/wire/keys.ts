/**
 * Which secrets there are, and what each is for. Every one of them comes out of one other by HKDF with its own label.
 *
 * The code: shown on the Mac as a QR code and used once. The device key: from the phone's passkey, so every browser and app on
 * that phone gets to the same one. The Mac gets what the two of them share, and never the token the relay asks for. The relay
 * only gets that token's hash.
 */
import { type Bytes, fromText, join, random, sha256, toText, utf8 } from "./bytes";

const SALT = utf8("tackboard/1");
/** Shown to a passkey to get its key. It isn't secret, and it must never change. */
export const PRF_INPUT = utf8("tackboard/1 device key");
/** It can be used, but never read again. */
export const rootOf = (secret: Uint8Array) => crypto.subtle.importKey("raw", secret as Bytes, "HKDF", false, ["deriveBits"]);
const derive = async (root: CryptoKey, what: string, length: number): Promise<Bytes> => new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: SALT, info: utf8(what) }, root, length * 8));

/** `psk` is what both ends know, `token` is for the relay. */
export type Keys = { psk: Bytes; token: Bytes };
export const deviceKeys = async (root: CryptoKey): Promise<Keys> => ({ psk: await derive(root, "device: both ends", 32), token: await derive(root, "device: relay", 32) });

/** The key after `gen` others. A phone makes it when one of its Macs was disconnected, because that one knows those before. The passkey stays the same. */
export const pskOf = (root: CryptoKey, gen: number): Promise<Bytes> => derive(root, gen ? `device: both ends, ${gen}` : "device: both ends", 32);

/** What the QR code holds: which group, and a secret. */
export type Code = { group: string; secret: Bytes };
export const CODE_MS = 5 * 60_000;
export const newCode = (group: string): Code => ({ group, secret: random(16) });
export const codeText = (c: Code) => toText(join(fromText(c.group, 16)!, c.secret));
/** Null when it isn't one, such as the address of a design. */
export function codeFrom(s: string): Code | null { const b = fromText(s, 32); return b && { group: toText(b.subarray(0, 16)), secret: b.slice(16) }; }
/** For as long as it runs, a code is a device of its own. */
export async function codeKeys(c: Code): Promise<Keys & { id: string }> {
  const root = await rootOf(c.secret), on = ` ${c.group}`; return { id: toText(await derive(root, `code: id${on}`, 16)), psk: await derive(root, `code: both ends${on}`, 32), token: await derive(root, `code: relay${on}`, 32) };
}
export const hashOf = async (token: Uint8Array) => toText(await sha256(token));

/** What a passkey carries besides its key: the group, this device, and the one it opens. */
export type Card = { group: string; me: string; host: string };
export const cardBytes = (c: Card): Bytes => join(...[c.group, c.me, c.host].map(s => fromText(s, 16)!));
export const cardFrom = (b: Uint8Array): Card | null => (b.length === 48 ? { group: toText(b.subarray(0, 16)), me: toText(b.subarray(16, 32)), host: toText(b.subarray(32)) } : null);
