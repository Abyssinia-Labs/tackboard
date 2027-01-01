/** Connecting a phone, and what it may do then: the real service on one side, and what the page uses on the other. */
import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { random } from "../src/wire/bytes";
import { ALLOWED } from "../src/phones/list";
import { Agent, png } from "./helper";
import { Phone, Studio } from "./phone";
import { until } from "./relay";

let x: Studio; beforeAll(async () => { x = await Studio.up(); }); afterEach(() => x.clear()); afterAll(() => x.end());

test("without a phone nobody is called", async () => { await Bun.sleep(200); expect(x.r.calls).toBe(0); expect((await x.get("phones")).state).toBe("off"); });
test("a code connects one phone, once, and says first whose Mac it is", async () => {
  const url = await x.code(), p = await Phone.with(x.r.at, url); x.phones.push(p); expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/#[\w-]{43}$/);
  expect(p.saw).toMatchObject({ name: "Studio Mac", designs: 1 }); expect((await p.ask("overview"))[0].designs[0].name).toBe("Order page");
  await expect(Phone.with(x.r.at, url)).rejects.toThrow(); const v = await x.get("phones"); expect(v.code).toBeNull(); expect(v.phones).toMatchObject([{ name: "iPhone", here: true }]); expect(JSON.stringify(v)).not.toMatch(/psk|hash|token/);
});
test("two that hold the same code: the first that connects has it", async () => {
  const url = await x.code(), both = await Promise.allSettled([Phone.with(x.r.at, url), Phone.with(x.r.at, url)]); for (const b of both) if (b.status === "fulfilled") x.phones.push(b.value); expect(both.map(b => b.status).sort()).toEqual(["fulfilled", "rejected"]); expect((await x.get("phones")).phones).toHaveLength(1);
});
test("a newer code, and closing the window, make the one before no good", async () => {
  const one = await x.code(), two = await x.code(); await expect(Phone.with(x.r.at, one)).rejects.toThrow(); await x.post("phone-code-over"); await expect(Phone.with(x.r.at, two)).rejects.toThrow(); expect(x.lines()).toBe(0); expect(x.r.groups.size === 0 || [...x.r.groups.values()].every(g => !g.db.query("select 1 from sqlite_master").get())).toBe(true);
});
test("a phone can open, use, comment and send, and is refused everything else", async () => {
  const p = await x.connect(), at = x.at, v = await p.ask("design", { ref: at }), b = v.boards[0]; expect(v.project.root).toBe(""); expect(JSON.stringify(v)).not.toContain(x.dir);
  expect((await p.ask<Buffer>("board", { hash: b.hash })).toString()).toContain("Order sourdough"); expect((await p.ask<Buffer>("use", { hash: b.hash })).toString()).toContain("Order sourdough");
  const kinds = Object.values(ALLOWED).flat() as string[]; expect(kinds.sort()).toEqual(["board", "comment", "decided", "design", "draft", "give", "image", "overview", "picture", "reply", "seen", "send", "take-back", "undo", "use"]);
  for (const no of ["mcp", "call", "api/call", "/mcp", "stop", "export", "setup", "connect", "disconnect", "phones", "phone-code", "phone-out", "keep-awake", "keep", "choose", "keep-page", "answer-page", "build", "stop-build", "rename", "archive", "bring-back", "move", "finish", "look", "close-version", "go-on", "notice", "brief", "events", "health", "join", "", "constructor", "__proto__", "toString", null, 7, ["overview"], { a: 1 }]) await expect(p.ask(no as string, { ref: at, id: 1, ids: [1], design: at, dir: "/tmp", tool: "canvas_list" })).rejects.toThrow("Phones can open designs");
  for (const [what, name] of [["image", "../boards.db"], ["image", "/etc/passwd"], ["picture", "../boards.db"], ["board", "../boards.db"]]) await expect(p.ask(what!, { name, hash: name })).rejects.toThrow("gone");
  // What was decided on the Mac stays decided.
  const c = await x.post("comment", { board: `${at}/basket`, el: "e1", text: "Rounder", to: v.sessions[0].id, send: true }); await x.a.call("answer", { comment: `${at}#c${c.n}`, state: "done", text: "Done" }); const kept = await x.post("keep", { ids: [c.id] }); await expect(p.ask("undo", { id: kept.decision })).rejects.toThrow("Phones can"); await expect(p.ask("undo", { design: at })).rejects.toThrow("Phones can");
});
test("what a phone writes reaches the agent like anything written on the Mac, and changes show on it", async () => {
  const p = await x.connect(), at = x.at, v = await p.ask("design", { ref: at }); p.guest.watch(v.design.id); const c = await p.ask("comment", { board: `${at}/basket`, el: "e1", text: "Warmer, please", to: null }); await until(() => p.events.some(e => e.type === "comment"));
  await p.ask("send", { design: at, to: [[c.id, v.sessions[0].id]] }); expect((await x.a.call("comments", {})).text).toContain("Warmer, please");
  const b = v.boards[0]; await x.a.call("edit", { board: `${at}/basket`, base: b.rev, edits: [{ el: "e1", style: { color: "red" } }] }); await until(() => p.events.some(e => e.type === "board"));
});
test("something large comes through whole, with something small past it", async () => {
  const p = await x.connect(), at = x.at, file = `${x.dir}/photo.png`, noise = png(900, 900); await Bun.write(file, Buffer.concat([noise, random(65536), ...Array.from({ length: 60 }, () => random(65536))]));
  await x.a.call("write", { design: at, board: "photo", name: "Photo", width: 390, height: 390, html: `<img src="${file}" alt="Bread">` }); const v = await p.ask("design", { ref: at }), html = (await p.ask<Buffer>("board", { hash: v.boards.find((b: any) => b.slug === "photo").hash })).toString(), name = /\/image\/([0-9a-f]{40}\.png)/.exec(html)![1]!;
  let small = 0; const big = p.ask<Buffer>("image", { name }).then(b => { expect(small).toBeGreaterThan(0); return b; }); await p.ask("overview"); small = performance.now(); expect(Buffer.compare(await big, Buffer.from(await Bun.file(file).bytes()))).toBe(0);
}, 15_000);
test("agents get the phone's link once a phone is connected, and before that hear once where to connect one", async () => {
  const b = await new Agent(x.s.at).join(), open = async () => (await b.call("open", { dir: x.dir, design: "Order page" })).text; expect(await open()).not.toContain("under Your other devices"); // The first agent heard it.
  await x.connect(); expect(await open()).toContain(`${x.r.at}/#${x.at}`);
});
