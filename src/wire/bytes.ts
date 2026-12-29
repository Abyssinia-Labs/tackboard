/** Bytes, for the browser, for Bun and for the relay alike. */
export type Bytes = Uint8Array<ArrayBuffer>;
const enc = new TextEncoder(), dec = new TextDecoder("utf-8", { fatal: true });
export const utf8 = (s: string): Bytes => enc.encode(s) as Bytes;
/** Throws when it isn't text. */
export const words = (b: Uint8Array): string => dec.decode(b);
export function join(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; } return out;
}
export const random = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n));
export const same = (a: Uint8Array, b: Uint8Array): boolean => { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a[i]! ^ (b[i] ?? 0); return d === 0; };
/** For addresses: letters, digits, "-" and "_". */
export const toText = (b: Uint8Array): string => { let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
/** Null when it isn't written that way, or isn't `length` bytes long. Each value has one way of writing it. */
export function fromText(s: unknown, length?: number): Bytes | null {
  if (typeof s !== "string" || !/^[\w-]*$/.test(s)) return null;
  try { const b = Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0)) as Bytes; return (length === undefined || b.length === length) && toText(b) === s ? b : null; } catch { return null; }
}
export const sha256 = async (b: Uint8Array): Promise<Bytes> => new Uint8Array(await crypto.subtle.digest("SHA-256", b as Bytes));
