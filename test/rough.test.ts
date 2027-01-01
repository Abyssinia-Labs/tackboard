/** What goes wrong between two Macs: one is killed or asleep, messages come twice or altered, a clock is off, a Mac is set back or copied. In the end both have the same. */
import { expect, test } from "bun:test";
import { cpSync, rmSync } from "node:fs";
import { Database } from "bun:sqlite";
import { KIND } from "../src/wire/relay";
import { Home, Homes, BOARD } from "./pair";
import { until } from "./relay";

/** Each has Macs and a relay of its own, so a few of them can run at the same time. */
let going = 0; const FOUR = 4;
const rough = (name: string, f: (h: Homes, a: Home, b: Home) => Promise<void>) => test.concurrent(name, async () => {
  await until(() => going < FOUR, 60_000); going++; const h = await Homes.up("Studio Mac", "MacBook Air"); try { await f(h, h.all[0]!, h.all[1]!); } finally { h.r.tamper = null; await h.end(); going--; }
}, 100_000);
const edit = async (m: Home, el: string, text: string, board = "loaf/order-page/basket") => { const rev = Number(/revision (\d+)/.exec((await m.html(board))!)?.[1] ?? 1), r = await m.a.call("edit", { board, base: rev, edits: [{ el, text }] }); if (r.error) throw new Error(r.text); };
/** Many designs, drawn without asking the service for each. */
const many = async (m: Home, n: number) => { for (let i = 0; i < n; i += 10) await Promise.all(Array.from({ length: Math.min(10, n - i) }, (_, k) => m.a.call("open", { dir: m.dir, design: `Design ${i + k}`, about: "Bread" }).then(() => m.a.call("write", { design: `loaf/design-${i + k}`, board: "one", name: "One", width: 390, height: 600, html: BOARD.replace("Rye", `Rye ${i + k} ${"x".repeat(3000)}`) })))); };
const all = (m: Home): string => { const db = new Database(`${m.s.home}/boards.db`, { readonly: true }); try { return JSON.stringify(db.query("select p.slug p, d.slug d, d.name dn, b.slug b, b.name bn, (select hash from rev where board_id=b.id order by rev desc limit 1) h, (select count(*) from variant v where v.board_id=b.id and state='open') v from board b join design d on d.id=b.design_id join project p on p.id=d.project_id order by 1,2,4").all()); } finally { db.close(); } };
const same = async (a: Home, b: Home, ms = 8000) => { try { await until(() => all(a) === all(b), ms); } catch { expect(all(a)).toEqual(all(b)); } };

rough("killed in the middle of the first copy, on either side, it goes on where it was", async (h, a, b) => {
  await many(a, 80); await b.post("mac-type", { code: await a.code() }); await until(() => JSON.parse(all(b)).length > 3, 15_000); await b.s.kill(9); await b.s.up(); await until(() => JSON.parse(all(b)).length > 12, 15_000); await a.s.kill(9); await a.s.up(); await same(a, b, 12_000); expect(JSON.parse(all(b))).toHaveLength(80);
});
rough("asleep with its line still open, it gets everything once it wakes up", async (h, a, b) => {
  await a.draw(); await h.connect(); process.kill(b.s.proc.pid, "SIGSTOP"); await edit(a, "e6", "Buy"); try { await until(() => [...h.r.held.values()].some(n => n > 0), 40_000); } finally { process.kill(b.s.proc.pid, "SIGCONT"); } await same(a, b); expect(await b.html()).toContain("Buy"); await h.level();
});
rough("asleep just after its line opened, it finds at the relay what changed", async (h, a, b) => {
  await a.draw(); await h.connect(); for (let i = 0; i < 2; i++) {
    h.r.cut(); await until(async () => !(await a.macs()).macs[0].here); await until(async () => (await a.macs()).macs[0].here, 15_000); process.kill(b.s.proc.pid, "SIGSTOP"); try { await edit(a, "e6", `Buy ${i}`); await until(() => [...h.r.held.values()].some(n => n > 0), 30_000); } finally { process.kill(b.s.proc.pid, "SIGCONT"); } await h.level(); expect(await b.html()).toContain(`Buy ${i}`); await until(() => [...h.r.held.values()].every(n => n === 0), 15_000);
  }
});
rough("messages that come twice, late or altered change nothing", async (h, a, b) => {
  await a.draw(); let n = 0, held: Uint8Array | null = null;
  h.r.tamper = d => { n++; if (n % 7 === 0) return [d, d]; if (n % 11 === 0 && d.length > 60) { const x = d.slice(); x[x.length - 5]! ^= 1; return [x]; } if (n % 13 === 0) { held = d; return []; } if (held) { const was = held; held = null; return [d, was]; } return [d]; };
  await b.post("mac-type", { code: await a.code() }).catch(() => {}); if (!(await b.macs()).macs.length) { h.r.tamper = null; await h.connect(); } for (let i = 0; i < 12; i++) await edit(i % 2 ? a : b, "e6", `Buy ${i}`).catch(() => {}); h.r.tamper = null; h.r.cut(); await h.level(); await same(a, b);
});
rough("messages that wait at the relay can come twice and in another order", async (h, a, b) => {
  await a.draw(); await h.connect(); await b.s.kill(15); for (let i = 0; i < 4; i++) { await edit(a, "e6", `Buy ${i}`); await Bun.sleep(550); } await until(() => [...h.r.held.values()].some(n => n > 1000)); await a.s.kill(15);
  const late: Uint8Array[] = []; h.r.tamper = d => { if (d[1] !== KIND.box) return [d]; if (late.length < 1) { late.push(d); return []; } return [d, d, ...late]; }; await b.s.up(); await until(async () => (await b.html())?.includes("Buy 3"), 15_000).catch(() => {}); h.r.tamper = null; await a.s.up(); await h.level(); await same(a, b); expect(await b.html()).toContain("Buy 3");
});
rough("a Mac that was set back to an old copy gets back what it had, and keeps what it did since", async (h, a, b) => {
  await a.draw(); await h.connect(); await a.s.kill(15); const copy = `${a.s.home}-copy`; cpSync(a.s.home, copy, { recursive: true }); await a.s.up(); await edit(a, "e6", "After the copy"); await a.draw("Order page", "pay"); await h.level(); await same(a, b);
  await a.s.kill(15); rmSync(a.s.home, { recursive: true }); cpSync(copy, a.s.home, { recursive: true }); rmSync(copy, { recursive: true }); h.r.down = true; await b.s.kill(15); await a.s.up(); await a.a.join(); await edit(a, "e4", "Changed on the old copy"); await b.s.up(); await h.level(); await same(a, b);
  const html = await a.html(); expect(html).toContain("After the copy"); expect(html).toContain("Changed on the old copy"); expect(await a.html("loaf/order-page/pay")).toContain("Rye"); await edit(b, "e6", "Both"); await same(a, b);
});
rough("set back to a copy, it finds out also when it has changed just as much since, or left more than that at the relay", async (h, a, b) => {
  await a.draw(); await h.connect(); for (const more of [1, 3]) {
    await a.s.kill(15); const copy = `${a.s.home}-copy`; cpSync(a.s.home, copy, { recursive: true }); await a.s.up(); await edit(a, "e6", `After copy ${more}`); await h.level(); await same(a, b); await a.s.kill(15); rmSync(a.s.home, { recursive: true }); cpSync(copy, a.s.home, { recursive: true }); rmSync(copy, { recursive: true });
    // The other Mac is asleep, and finds at the relay what was done on the copy.
    await b.s.kill(15); await a.s.up(); await a.a.join(); for (let i = 1; i <= more; i++) await edit(a, "e4", `On copy ${more}.${i}`); await Bun.sleep(1200); if (more > 1) { await a.s.kill(15); await b.s.up(); await until(async () => (await b.macs()).state === "on"); await Bun.sleep(600); await a.s.up(); } else await b.s.up();
    await h.level(); await same(a, b); const html = await a.html(); expect(html).toContain(`After copy ${more}`); expect(html).toContain(`On copy ${more}.${more}`); await edit(b, "e6", "Both"); await h.level(); await same(a, b);
  }
});
rough("copied to another computer it has to connect anew, and doesn't disturb the first", async (h, a, b) => {
  await a.draw(); await h.connect(); await a.s.kill(15); const c = await Home.up("New Mac", h.r); h.all.push(c); await c.s.kill(15); rmSync(c.s.home, { recursive: true }); cpSync(a.s.home, c.s.home, { recursive: true }); await a.s.up(); await c.s.up();
  await until(async () => (await c.macs()).state === "off"); expect((await c.macs()).macs).toEqual([]); expect(await c.html()).toContain("Rye"); await h.level(a, b); expect((await a.macs()).macs).toHaveLength(1);
});
rough("a Mac whose data is gone can be connected again, and is there once", async (h, a, b) => {
  await a.draw(); await h.connect(); await b.s.kill(9); for (const f of ["boards.db", "boards.db-wal", "boards.db-shm"]) rmSync(`${b.s.home}/${f}`, { force: true }); await b.s.up(); expect((await b.macs()).macs).toEqual([]); await h.connect(); await same(a, b); expect((await a.macs()).macs).toHaveLength(1);
});
rough("the relay is away for a while, and forgets everything", async (h, a, b) => {
  await a.draw(); await h.connect(); await h.r.stop(); await edit(a, "e6", "Buy"); await edit(b, "e4", "Spelt"); h.r.groups.clear(); h.r.up(); await h.level(); await same(a, b); expect(await a.html()).toContain("Spelt"); expect(await b.html()).toContain("Buy");
});
