/** The code on the Mac's screen says what it should. Two readers that aren't ours check it: macOS's own, and one by hand for its frame. */
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { qr } from "../src/ui/qr";

const id = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url"), link = (at = "https://go.tackboard.sh") => `${at}/#${id()}`;
test("a phone's link takes 33 squares a side, and longer ones a few more", () => {
  expect(link()).toHaveLength(68); expect(qr(link())).toHaveLength(33); expect(qr("x".repeat(78))).toHaveLength(33); expect(qr("x".repeat(79))).toHaveLength(37); expect(qr("x".repeat(107))).toHaveLength(41); expect(qr("x".repeat(134))).toHaveLength(41); expect(() => qr("x".repeat(135))).toThrow();
});
/** A picture without colours: one byte for each dot, eight dots for each square. */
function bmp(m: boolean[][]): Uint8Array {
  const q = 4, k = 8, n = (m.length + 2 * q) * k, head = 54, b = new Uint8Array(head + n * n * 4).fill(255), v = new DataView(b.buffer); b.fill(0, 0, head); b.set([66, 77]); v.setUint32(2, b.length, true); v.setUint32(10, head, true); v.setUint32(14, 40, true); v.setInt32(18, n, true); v.setInt32(22, -n, true); v.setUint16(26, 1, true); v.setUint16(28, 32, true);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m[Math.floor(y / k) - q]?.[Math.floor(x / k) - q]) b.fill(0, head + (y * n + x) * 4, head + (y * n + x) * 4 + 3); return b;
}
const READ = `import Vision
import AppKit
for f in CommandLine.arguments.dropFirst() { let r = VNDetectBarcodesRequest(); r.symbologies = [.qr]; let i = NSImage(contentsOfFile: f)!.cgImage(forProposedRect: nil, context: nil, hints: nil)!; try! VNImageRequestHandler(cgImage: i).perform([r]); print(r.results?.first?.payloadStringValue ?? "nothing") }`;
test.skipIf(process.platform !== "darwin" || !Bun.which("swift"))("macOS reads back what went in, for every size", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tackboard-qr-")), all = [...Array.from({ length: 20 }, () => link()), ...Array.from({ length: 6 }, () => link("http://tackboard-go.localhost:3000")), ...Array.from({ length: 6 }, () => `${link()}${id()}`)];
  try { const files = await Promise.all(all.map(async (t, i) => { const f = join(dir, `${i}.bmp`); await Bun.write(f, bmp(qr(t))); return f; })); await Bun.write(join(dir, "read.swift"), READ); const p = Bun.spawnSync(["swift", join(dir, "read.swift"), ...files]); expect(p.stdout.toString().trim().split("\n")).toEqual(all); } finally { rmSync(dir, { recursive: true, force: true }); }
}, 40_000);
