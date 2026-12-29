/** Which computer this is, so that a copy of its data on another one is noticed. Only a hash of its number is ever used. */
export async function markOf(): Promise<string> {
  if (process.env.TACKBOARD_MARK) return process.env.TACKBOARD_MARK;
  const p = Bun.spawn(["/usr/sbin/ioreg", "-rd1", "-c", "IOPlatformExpertDevice"], { stdout: "pipe", stderr: "ignore" }), id = /"IOPlatformUUID" = "([^"]+)"/.exec(await new Response(p.stdout).text().catch(() => ""))?.[1] ?? "";
  return new Bun.CryptoHasher("sha256").update(`tackboard/1 mac ${id}`).digest("base64url").slice(0, 22);
}
