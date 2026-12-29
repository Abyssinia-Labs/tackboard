/**
 * How devices and the relay talk. A group is a set of devices that belong together. At least one of them leads: it says who
 * else is in it. Everybody else reaches the ones that lead, and never each other. The relay knows devices by random numbers,
 * and what they send each other is locked before it gets here.
 *
 * Text is for the relay itself. Bytes are for another device: a version, a kind, 16 bytes for who it is to, and the rest. The
 * relay puts the sender there instead, and passes it on.
 */
import { type Bytes, join } from "./bytes";

export const PROTOCOL = "tackboard.1", VERSION = 1;
/** `live`: to a line that is open now. `mail`: to a device, now or when it comes back. After the address comes a number for it, 16 bytes. */
export const KIND = { live: 1, mail: 2 } as const;
export const ID = 16, HEAD = 2 + ID;
export const frame = (kind: number, who: Uint8Array, body: Uint8Array): Bytes => join(Uint8Array.of(VERSION, kind), who, body);

/** Why the relay closes a line. A device that is out doesn't try again. */
export const CLOSED = { bad: 4400, out: 4403, ended: 4404, old: 4426, much: 4429 } as const;
export const LIMITS = {
  /** One message, and what one line may send for long and at once. */
  frame: 256 * 1024, perSecond: 60, burst: 400, bytesPerSecond: 6 * 1024 * 1024, bytesBurst: 48 * 1024 * 1024,
  /** Devices besides those that lead, lines of one device, and of the group. */
  devices: 8, linesEach: 6, lines: 40,
  /** What waits for a device that isn't here. */
  mail: 64 * 1024, mails: 100, mailBytes: 1024 * 1024, mailDays: 30,
  /** A code that is shown, and a group nobody leads any more. */
  inviteMs: 10 * 60_000, idleDays: 90,
} as const;
/** How often a line says that it is still there. Past `SILENT` it is taken for gone. The relay answers without waking up. */
export const BEAT = 30_000, SILENT = 75_000, PING = "ping", PONG = "pong";

/** Ids are 16 random bytes and hashes are SHA-256, both as text. `ms`: only for so long from now, for a code that is shown. */
export type Member = { id: string; hash: string; ms?: number };
export type Here = { line: string; device: string };
/** What a device says to the relay. All but `got` are for those that lead. */
export type ToRelay = { t: "members"; all: Member[] } | { t: "end" } | { t: "got"; ids: string[] };
/** `lines` are the ones you can reach. `away`: when those that lead were last here, for each one that isn't. */
export type FromRelay = { t: "welcome"; v: number; line: string; lines: Here[]; away: Record<string, number> } | ({ t: "came" } & Here) | ({ t: "went"; at: number } & Here) | { t: "kept"; id: string } | { t: "full"; id: string };

/** Lets so much through a second, and more than that for a moment. */
export class Bucket {
  private left: number; private at: number;
  constructor(private rate: number, private most: number, now: number) { this.left = most; this.at = now; }
  private fill(now: number) { this.left = Math.min(this.most, this.left + Math.max(0, now - this.at) / 1000 * this.rate); this.at = now; }
  take(n: number, now: number): boolean { this.fill(now); if (n > this.left) return false; this.left -= n; return true; }
  /** How long until so much goes through. */
  wait(n: number, now: number): number { this.fill(now); return Math.max(0, Math.ceil((Math.min(n, this.most) - this.left) / this.rate * 1000)); }
}
/** What a device says who it is with. It isn't in the address, because addresses end up in logs. */
export const credentials = (id: string, token: string, create = false) => [PROTOCOL, `${create ? "new" : "in"}.${id}.${token}`];
