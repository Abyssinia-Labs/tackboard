import { expect, test } from "bun:test";
import { fromText, join, random, toText, utf8 } from "../src/wire/bytes";
import { pair, receiver, sender, type Pair } from "../src/wire/hpke";
import { cardBytes, cardFrom, codeFrom, codeKeys, codeText, deviceKeys, newCode, rootOf } from "../src/wire/keys";
import { type Ends, Pipe, answer, call, openMail, sealMail, unpack } from "../src/wire/session";

const hex = (s: string) => Uint8Array.from(Buffer.from(s.replace(/\s/g, ""), "hex")), text = (b: Uint8Array) => Buffer.from(b).toString("hex");
/** A private key as the RFC writes it. WebCrypto wants its public half with it. */
async function pairOf(sk: string, pk: string): Promise<Pair> { const pub = hex(pk); return { pub, key: await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", d: toText(hex(sk)), x: toText(pub.slice(1, 33)), y: toText(pub.slice(33)) }, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]) }; }

test("it does what RFC 9180 says, down to the byte (A.3.2, PSK mode)", async () => {
  const known = { info: hex("4f6465206f6e2061204772656369616e2055726e"), psk: hex("0247fd33b913760fa1fa51e1892d9f307fbe65eb171e8132c2af18555a738b82"), id: hex("456e6e796e20447572696e206172616e204d6f726961") };
  const from = await pairOf("57427244f6cc016cddf1c19c8973b4060aa13579b4c067fd5d93a5d74e32a90f", "04305d35563527bce037773d79a13deabed0e8e7cde61eecee403496959e89e4d0ca701726696d1485137ccb5341b3c1c7aaee90a4a02449725e744b1193b53b5f");
  const to = await pairOf("438d8bcef33b89e0e9ae5eb0957c353c25a94584b0dd59c991372a75b43cb661", "040d97419ae99f13007a93996648b2674e5260a8ebd2b822e84899cd52d87446ea394ca76223b76639eccdf00e1967db10ade37db4e7db476261fcc8df97c5ffd1");
  const { enc, lock } = await sender(to.pub, known, from), open = await receiver(to, enc, known), says = hex("4265617574792069732074727574682c20747275746820626561757479"), want: Record<number, string> = {
    0: "90c4deb5b75318530194e4bb62f890b019b1397bbf9d0d6eb918890e1fb2be1ac2603193b60a49c2126b75d0eb", 1: "9e223384a3620f4a75b5a52f546b7262d8826dea18db5a365feb8b997180b22d72dc1287f7089a1073a7102c27", 2: "adf9f6000773035023be7d415e13f84c1cb32a24339a32eb81df02be9ddc6abc880dd81cceb7c1d0c7781465b2",
    4: "1f4cc9b7013d65511b1f69c050b7bd8bbd5a5c16ece82b238fec4f30ba2400e7ca8ee482ac5253cffb5c3dc577", 255: "cdc541253111ed7a424eea5134dc14fc5e8293ab3b537668b8656789628e45894e5bb873c968e3b7cdcbb654a4", 256: "faf985208858b1253b97b60aecd28bc18737b58d1242370e7703ec33b73a4c31a1afee300e349adef9015bbbfd" };
  expect(text(enc)).toBe(text(from.pub));
  for (let i = 0; i <= 256; i++) { const about = utf8(`Count-${i}`), ct = await lock.seal(says, about); if (want[i]) expect(text(ct)).toBe(want[i]!); expect(text(await open.open(ct, about))).toBe(text(says)); }
});
const start = async (o: { psk?: Uint8Array; info?: string; id?: string } = {}) => { const me = await pair(), k = { psk: random(32), id: utf8("one"), info: utf8("about") }, { enc, lock } = await sender(me.pub, k); return { lock, open: await receiver(me, enc, { psk: o.psk ?? k.psk, id: utf8(o.id ?? "one"), info: utf8(o.info ?? "about") }) }; };
test("a message that is altered, repeated, left out or out of order isn't opened, and nothing after it", async () => {
  const cases: ((m: Uint8Array[]) => Uint8Array[])[] = [m => { m[1]![3]! ^= 1; return m; }, m => [m[0]!, m[0]!, m[1]!], m => [m[0]!, m[2]!], m => [m[1]!, m[0]!], m => [m[0]!, m[1]!.slice(0, -1)], m => [m[0]!, new Uint8Array(0)]];
  for (const spoil of cases) {
    const { lock, open } = await start(), sent = await Promise.all(["a", "b", "c"].map(x => lock.seal(utf8(x)))), got = spoil(sent.map(x => x.slice())); let opened = 0;
    for (const x of got) try { await open.open(x); opened++; } catch { break; }
    expect(opened).toBeLessThan(got.length); expect(open.broken).toBe(true); await expect(open.open(sent[opened]!)).rejects.toThrow("broken");
  }
});
test("another secret, another purpose or another key can't open it", async () => {
  for (const o of [{ psk: random(32) }, { info: "else" }, { id: "two" }]) { const { lock, open } = await start(o); await expect(open.open(await lock.seal(utf8("hello")))).rejects.toThrow(); }
  await expect(sender(join(Uint8Array.of(4), random(64)), { psk: random(32), id: utf8("x"), info: utf8("") })).rejects.toThrow(); // Not on the curve.
  await expect(sender((await pair()).pub, { psk: random(16), id: utf8("x"), info: utf8("") })).rejects.toThrow("too short");
});
test("text for addresses has one way of writing each value", () => {
  for (let n = 0; n < 40; n++) { const b = random(n); expect(fromText(toText(b), n)).toEqual(b); }
  expect(fromText("AB")).toBeNull(); expect(fromText("AA")).toEqual(new Uint8Array(1)); expect(fromText("A+")).toBeNull(); expect(fromText("AAA", 3)).toBeNull(); expect(fromText(3)).toBeNull(); expect(fromText("A")).toBeNull();
});

const ids = (): Ends => ({ group: toText(random(16)), host: toText(random(16)), guest: toText(random(16)) });
/** Both ends of a line, with everything that went over it. `spoil` changes what is on its way. */
async function line(o: { host?: Ends; guest?: Ends; pskHost?: Uint8Array; pskGuest?: Uint8Array } = {}) {
  const e = ids(), psk = random(32), c = await call(o.guest ?? e, o.pskGuest ?? psk), h = await answer(o.host ?? e, o.pskHost ?? psk, c.hello, utf8("from the Mac")), a = await c.answered(h.bytes), k = await a.confirm(utf8("from the phone")), up = await h.confirmed(k.bytes);
  return { said: [a.said, up.said].map(b => Buffer.from(b).toString()), guest: k.locks, host: up.locks, sent: [c.hello, h.bytes, k.bytes], h };
}
test("two devices that know the same open a line, and each line has its own keys", async () => {
  const a = await line(); expect(a.said).toEqual(["from the Mac", "from the phone"]); expect(Buffer.concat(a.sent).includes("from the")).toBe(false);
  const heard: unknown[] = [], guest = new Pipe(a.guest, b => void host.hear(b), h => heard.push(["guest", h]), () => {}), host = new Pipe(a.host, b => void guest.hear(b), (h, b) => heard.push(["host", h, b.length]), () => {});
  await Promise.all([guest.say({ q: 1 }, random(5)), guest.say({ q: 2 }), host.say({ a: 1 })]); await Bun.sleep(20); expect(heard.filter((x: any) => x[0] === "host")).toEqual([["host", { q: 1 }, 5], ["host", { q: 2 }, 0]]); expect(heard).toContainEqual(["guest", { a: 1 }]);
});
test("nobody in between can take either side, or bring an old line back", async () => {
  await expect(line({ pskGuest: random(32) })).rejects.toThrow(); await expect(line({ pskHost: random(32) })).rejects.toThrow();
  const e = ids(); await expect(line({ guest: e, host: { ...e, guest: toText(random(16)) } })).rejects.toThrow(); await expect(line({ guest: e, host: { ...e, group: toText(random(16)) } })).rejects.toThrow(); await expect(line({ guest: e, host: { ...e, host: toText(random(16)) } })).rejects.toThrow();
  const a = await line(), b = await line(); await expect(b.h.confirmed(a.sent[2]!)).rejects.toThrow(); // What was sent on another line opens nothing here.
  const psk = random(32), c = await call(e, psk), again = await answer(e, psk, c.hello, utf8("x")), first = await answer(e, psk, c.hello, utf8("x")), k = await (await c.answered(first.bytes)).confirm(utf8("do it")); await expect(again.confirmed(k.bytes)).rejects.toThrow(); // The same hello played twice.
});
test("a line that was tampered with is over, and says so once", async () => {
  for (const spoil of [(b: Uint8Array) => { b[9]! ^= 1; return [b]; }, (b: Uint8Array) => [b, b], (b: Uint8Array) => [b.slice(0, 5)], () => [Uint8Array.of(9, 9)], () => [new Uint8Array(0)]]) {
    const a = await line(), heard: unknown[] = []; let over = 0; const host = new Pipe(a.host, () => {}, h => heard.push(h), () => over++), guest = new Pipe(a.guest, b => { for (const x of spoil(b)) void host.hear(x); }, () => {}, () => {});
    await guest.say({ n: 1 }); await guest.say({ n: 2 }); await Bun.sleep(5); expect(over).toBe(1); expect(heard.length).toBeLessThan(2);
  }
  expect(() => unpack(new Uint8Array(3))).toThrow(); expect(() => unpack(Uint8Array.of(0, 0, 0, 9, 123))).toThrow(); expect(() => unpack(Uint8Array.of(0, 0, 0, 2, 91, 93))).toThrow();
});
test("mail can only be opened by the Mac it is to, as the message it was", async () => {
  const mac = await pair(), e = ids(), psk = random(32), id = random(16), m = await sealMail(mac.pub, e, psk, id, utf8("Rounder")); expect(Buffer.from(await openMail(mac, e, psk, id, m)).toString()).toBe("Rounder"); expect(Buffer.from(m).includes("Rounder")).toBe(false);
  for (const no of [() => openMail(mac, e, psk, random(16), m), () => openMail(mac, e, random(32), id, m), () => openMail(mac, { ...e, guest: toText(random(16)) }, psk, id, m), async () => openMail(await pair(), e, psk, id, m), () => { const x = m.slice(); x[80]! ^= 1; return openMail(mac, e, psk, id, x); }, () => openMail(mac, e, psk, id, m.slice(0, 60))]) await expect(no()).rejects.toThrow();
});
test("a code fits a small QR code, isn't an address, and gives both sides the same three things", async () => {
  const c = newCode(ids().group), s = codeText(c); expect(`https://go.tackboard.sh/#${s}`.length).toBeLessThanOrEqual(78); expect(codeFrom(s)).toEqual(c); for (const no of ["loaf/order-page", "", s.slice(1), `${s}A`]) expect(codeFrom(no)).toBeNull();
  const a = await codeKeys(c), b = await codeKeys(codeFrom(s)!); expect(a).toEqual(b); expect(new Set([a.id, toText(a.psk), toText(a.token)]).size).toBe(3); expect(await codeKeys({ ...c, group: ids().group })).not.toEqual(a);
  const secret = random(32), k = await deviceKeys(await rootOf(secret)); expect(await deviceKeys(await rootOf(secret))).toEqual(k); expect(toText(k.psk)).not.toBe(toText(k.token)); await expect(crypto.subtle.exportKey("raw", await rootOf(secret))).rejects.toThrow();
  const card = { group: ids().group, me: ids().guest, host: ids().host }; expect(cardFrom(cardBytes(card))).toEqual(card); expect(cardFrom(random(47))).toBeNull();
});
