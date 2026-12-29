/** Pictures from this Mac that boards show: a logo, a screenshot, a photo. Kept once each, by what is in them. */
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { rename, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { UserError } from "./config";
import type { Edit } from "./html";
import type { Picture } from "./store";

const MOST = 20 * 1024 * 1024, NAME = /^[0-9a-f]{40}\.(png|jpg|gif|webp|avif|svg)$/;
const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml" };
/** src="…" and url(…) that name a file: a full path or a file:// address. Not //host, and not a picture that is here already. */
const LOCAL = /(\bsrc\s*=\s*)(["'])(file:\/\/|~?\/(?!\/|image\/[0-9a-f]{40}\.))([^"']*)\2|(\burl\(\s*)(["']?)(file:\/\/|~?\/(?!\/|image\/[0-9a-f]{40}\.))([^"')]*)\6(\s*\))/gi;

/** By what the file is, not by what it's called, so nothing but a picture ever gets onto a board. */
export function kindOf(b: Uint8Array): string | null {
  const at = (i: number, s: string) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0));
  if (b[0] === 0x89 && at(1, "PNG")) return "png"; if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg"; if (at(0, "GIF8")) return "gif"; if (at(0, "RIFF") && at(8, "WEBP")) return "webp"; if (at(4, "ftypavi")) return "avif";
  return /^\uFEFF?\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*|<!doctype svg[^>]*>\s*)*<svg[\s>]/i.test(new TextDecoder().decode(b.subarray(0, 4096))) ? "svg" : null;
}

/** How large a PNG or JPEG is, from its first bytes. */
export function sizeOf(b: Uint8Array): { w: number; h: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), kind = kindOf(b);
  if (kind === "png") return b.length < 24 ? null : { w: v.getUint32(16), h: v.getUint32(20) };
  if (kind === "jpg") for (let i = 2; i + 9 < b.length && b[i] === 0xff; ) { const m = b[i + 1]!; if (m === 0xff) { i++; continue; } if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { w: v.getUint16(i + 7), h: v.getUint16(i + 5) }; i += 2 + v.getUint16(i + 2); }
  return null;
}

export class Images {
  constructor(private dir: string) { mkdirSync(dir, { recursive: true, mode: 0o700 }); }
  file(name: string) { const path = join(this.dir, name); return NAME.test(name) && existsSync(path) ? { path, type: TYPES[name.split(".")[1]!]! } : null; }

  /** The same HTML, with every picture on this Mac brought in and pointed to at its new place. */
  async take(html: string): Promise<string> {
    const want = new Map<string, string>();
    const each = (f: (said: string) => string) => html.replace(LOCAL, (_all, a, q1, s1, r1, u, q2, s2, r2, end) => (a ? `${a}${q1}${f(s1 + r1)}${q1}` : `${u}${q2}${f(s2 + r2)}${q2}${end}`));
    each(said => { want.set(said, ""); return said; }); if (!want.size) return html;
    for (const said of want.keys()) want.set(said, await this.bring(said.replace(/&amp;/g, "&")));
    return each(said => want.get(said)!);
  }
  /** A picture of a page in the real app, and its size in pixels. */
  async shot(path: string): Promise<Picture> {
    if (!/^(file:\/\/|~?\/)/i.test(path)) throw new UserError("picture takes the full path of a picture on this Mac.");
    const image = (await this.bring(path)).slice(7), size = sizeOf(new Uint8Array(await Bun.file(this.file(image)!.path).arrayBuffer()));
    if (!size?.w || !size.h) throw new UserError(`${path} has to be a PNG or a JPEG, as browsers and simulators save them.`); return { image, ...size };
  }
  private async bring(said: string): Promise<string> {
    let path = said; if (/^file:/i.test(said)) try { path = fileURLToPath(said); } catch { throw new UserError(`${said} isn't a file on this Mac.`); }
    if (path.startsWith("~/")) path = join(homedir(), path.slice(2));
    const s = await stat(path).catch(() => null);
    if (!s?.isFile()) throw new UserError(`There is no picture at ${path} on this Mac. Give its full path, or an https address.`);
    if (s.size > MOST) throw new UserError(`${path} is ${(s.size / 1048576).toFixed(0)} MB. A picture can be up to ${MOST / 1048576} MB: make a smaller copy.`);
    const body = new Uint8Array(await Bun.file(path).arrayBuffer()), kind = kindOf(body); if (!kind) throw new UserError(`${path} isn't a picture. PNG, JPEG, GIF, WebP, AVIF and SVG work.`);
    const name = `${new Bun.CryptoHasher("sha256").update(body).digest("hex").slice(0, 40)}.${kind}`, to = join(this.dir, name);
    // Whole or not at all: another agent may bring the same one in at the same moment.
    if (!existsSync(to)) { const part = `${to}.${crypto.randomUUID()}`; await Bun.write(part, body); await rename(part, to); }
    return `/image/${name}`;
  }
  async edits(edits: Edit[]): Promise<Edit[]> {
    return Promise.all(edits.map(async e => {
      const out = { ...e };
      for (const k of ["html", "before", "after", "prepend", "append"] as const) if (out[k] !== undefined) out[k] = await this.take(out[k]!);
      const src = out.attrs?.src; if (src && /^(file:\/\/|~?\/(?!\/|image\/))/i.test(src)) out.attrs = { ...out.attrs, src: await this.bring(src) };
      if (out.style) out.style = Object.fromEntries(await Promise.all(Object.entries(out.style).map(async ([k, x]) => [k, x === null ? x : await this.take(x)])));
      return out;
    }));
  }
  /** The pictures a board uses, each in full, for a page that can't ask for them. */
  async within(html: string): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    for (const [path, name] of new Set([...html.matchAll(/\/image\/([0-9a-f]{40}\.[a-z]{3,4})/g)].map(m => m[1]!)).values().map(n => [`/image/${n}`, n] as const)) { const f = this.file(name); if (f) out[path] = `data:${f.type};base64,${Buffer.from(await Bun.file(f.path).arrayBuffer()).toString("base64")}`; }
    return out;
  }
  /** For an export: the pictures go into a folder beside the boards. */
  beside(html: string, root: string): string {
    return html.replace(/\/image\/([0-9a-f]{40}\.[a-z]{3,4})/g, (all, name) => { const f = this.file(name); if (!f) return all; mkdirSync(join(root, "images"), { recursive: true }); const to = join(root, "images", name); if (!existsSync(to)) copyFileSync(f.path, to); return `images/${name}`; });
  }
}
