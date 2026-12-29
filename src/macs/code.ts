/** The code one Mac shows and the other gets typed in. The place where they meet and the key both come from it, so whoever knows it is the right one. */
import { type Bytes, toText, utf8 } from "../wire/bytes";
import { rootOf } from "../wire/keys";

/** 32 letters that nobody takes for one another. 16 of them are 80 bits. */
const LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; export const LENGTH = 16;
export const newMacCode = () => [...crypto.getRandomValues(new Uint8Array(LENGTH))].map(b => LETTERS[b % 32]).join("");
export const shown = (code: string) => code.match(/.{1,4}/g)!.join(" ");
/** As somebody typed it. Null while it isn't one. */
export function codeOf(typed: string): string | null { const c = typed.toUpperCase().replace(/[\s\-–—.]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1"); return c.length === LENGTH && [...c].every(x => LETTERS.includes(x)) ? c : null; }
export type Place = { group: string; psk: Bytes; host: { id: string; token: Bytes }; guest: { id: string; token: Bytes } };
/** Where two Macs meet that know the same secret. */
export async function placeOf(secret: Uint8Array, what = "code"): Promise<Place> {
  const root = await rootOf(secret), get = async (of: string, length: number): Promise<Bytes> => new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: utf8("tackboard/1"), info: utf8(`macs: ${what}: ${of}`) }, root, length * 8));
  const [group, psk, a, b, c, d] = await Promise.all([get("group", 16), get("both ends", 32), get("host", 16), get("host: relay", 32), get("guest", 16), get("guest: relay", 32)]) as [Bytes, Bytes, Bytes, Bytes, Bytes, Bytes];
  return { group: toText(group), psk, host: { id: toText(a), token: b }, guest: { id: toText(c), token: d } };
}
export const secretOf = (code: string) => utf8(code);
