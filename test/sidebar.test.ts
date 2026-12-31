import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { AROUND, LIST, RAIL, SAID, airOf, boardAir, comes, glide, keepIn, leftOf, sideOf, spotOf, stripOf, tallOf } from "../src/ui/layout";
import { type Board, type Comment, type Todo, type Who, agentName, crewLine, crewOf, makerOf, markOf, reachOf, reachable } from "../src/ui/lib";
import { unsent, write } from "../src/ui/unsent";

const NOW = 1_800_000_000_000, MIN = 6e4, DAY = 864e5;
const board = (x: Partial<Board> = {}): Board => ({ id: 1, slug: "a", name: "A", w: 1280, h: 800, look: null, rest: false, why: null, rev: 3, hash: "h", by: 7, at: NOW - DAY, seen: 0, since: null, ...x });
const said = (state: string, board_id = 1) => ({ id: 1, board_id, state }) as Comment;
const who = (x: Partial<Who>): Who => ({ id: 1, harness: "claude", task: null, folder: null, ended: false, seen: NOW, now: false, failed: null, ...x }) as Who;

describe("where things go", () => {
  test("the boards start after the sidebar, open or closed, and after the comments beside a closed one", () => {
    expect(sideOf(false, false)).toBe(LIST); expect(sideOf(false, true)).toBe(LIST);
    expect(sideOf(true, false)).toBe(RAIL); expect(sideOf(true, true)).toBe(RAIL + SAID);
    // What goes on the boards, and the line under them, start one breath after it.
    for (const air of [airOf(1440), boardAir(1440)]) for (const left of [LIST, RAIL, RAIL + SAID]) expect(leftOf(1440 - left - 2 * air, 1440, air)).toBe(left + air);
  });
  test("the styles have the same air and the same line at the bottom as the sums, in every window", () => {
    const css = readFileSync(new URL("../src/ui/styles.css", import.meta.url), "utf8"), all = [...css.matchAll(/^(?:@media \((min|max)-width: (\d+)px\) \{ )?:root \{((?: --(?:air|strip): \d+px;)+) \}/gm)]; expect(all.length).toBe(4);
    for (const wide of [390, 559, 560, 899, 900, 1440, 1999, 2000, 3440]) {
      const is: Record<string, number> = {}; for (const [, at, px, sets] of all) if (!at || (at === "min" ? wide >= +px! : wide <= +px!)) for (const [, k, n] of sets!.matchAll(/--(\w+): (\d+)px/g)) is[k!] = +n!;
      expect([wide, is]).toEqual([wide, { air: airOf(wide), strip: stripOf(wide) }]);
    }
  });
  test("a long name counts as two lines, and fifteen boards in three groups fit a window of 900", () => {
    expect(tallOf([{ name: "Phone", inside: true }])).toBe(31); expect(tallOf([{ name: "Card refused, try another way", inside: true }])).toBe(51);
    const g = (n: number) => [{ name: "Group", apart: true }, ...Array.from({ length: n }, () => ({ name: "Phone", inside: true }))];
    expect(tallOf([{ name: "All boards" }, ...g(3), ...g(4), ...g(3), ...Array.from({ length: 5 }, () => ({ name: "Settings" }))])).toBeLessThan(900 - AROUND);
  });
  test("what moved glides from where it was, scaled to how large it was", () => {
    expect(glide({ x: 304, y: 16, w: 1120, h: 700 }, { x: 72, y: 16, w: 1280, h: 800 }, 900)).toBe("translate(232px, 0px) scale(0.875)");
  });
  test("words only move: without a size of their own they are never scaled", () => {
    expect(glide({ x: 304, y: 40, w: 0, h: 24 }, { x: 72, y: 30, w: 0, h: 24 }, 900)).toBe("translate(232px, 10px) scale(1)");
  });
  test("the pointer is on what is drawn under it, also while the board glides to another size", () => {
    const b = { w: 1280, h: 800 }, at = (left: number, width: number) => spotOf({ x: left + width / 2, y: 16 + (width / 1280) * 600 }, { left, top: 16, width }, b);
    for (const [left, width] of [[304, 1120], [200, 1200], [72, 1280]] as const) { expect(at(left, width).x).toBeCloseTo(640); expect(at(left, width).y).toBeCloseTo(600); }
    expect(spotOf({ x: 0, y: 2000 }, { left: 72, top: 16, width: 640 }, b)).toEqual({ x: 0, y: 800 });
  });
  test("what stayed, and what is off screen before and after, doesn't move", () => {
    expect(glide({ x: 10, y: 10, w: 100, h: 100 }, { x: 10, y: 10, w: 100, h: 100 }, 900)).toBeNull();
    expect(glide({ x: 10, y: 1200, w: 100, h: 100 }, { x: 60, y: 1000, w: 120, h: 120 }, 900)).toBeNull();
    expect(glide({ x: 10, y: 1000, w: 100, h: 100 }, { x: 60, y: 700, w: 100, h: 100 }, 900)).not.toBeNull();
  });
});

describe("what the list says about a board", () => {
  test("every board you haven't seen is marked, however many there are", () => {
    const all = Array.from({ length: 88 }, (_, i) => board({ id: i }));
    expect(all.filter(b => markOf(b, [], [], NOW)?.is === "new")).toHaveLength(88);
  });
  test("seen before and changed since is updated; seen as it is, or never drawn by an agent, says nothing", () => {
    expect(markOf(board({ seen: 2 }), [], [], NOW)).toEqual({ is: "updated" });
    expect(markOf(board({ seen: 3 }), [], [], NOW)).toBeNull(); expect(markOf(board({ by: null }), [], [], NOW)).toBeNull();
  });
  test("your turn comes first, then what is going on, then what is new", () => {
    const answered = (...same: boolean[]) => [{ board: board(), kind: "done", comments: same.map(same => ({ ...said("done"), same })), variants: [] } as Todo];
    expect(markOf(board(), answered(true, false), [], NOW)).toEqual({ is: "done" }); expect(markOf(board(), answered(true), [], NOW)).toEqual({ is: "same" });
    const b = board({ at: NOW - 1000 }), todo = { board: b, kind: "asked", comments: [], variants: [] } as Todo;
    expect(markOf(b, [todo], [said("waiting")], NOW)).toEqual({ is: "asked" });
    expect(markOf(b, [], [said("waiting")], NOW)).toEqual({ is: "drawing" });
    expect(markOf(board(), [], [said("waiting"), said("waiting"), said("sent")], NOW)).toEqual({ is: "held", n: 2 });
    expect(markOf(board(), [], [said("working")], NOW)).toEqual({ is: "sent" });
    expect(markOf(board(), [], [said("sent", 2)], NOW)).toEqual({ is: "new" });
  });
});

describe("which agents are on a design", () => {
  test("here now is one that is listening, or did something in the last ten minutes", () => {
    const crew = crewOf([who({ id: 1, seen: NOW - 40 * MIN }), who({ id: 2, seen: NOW - 40 * MIN, now: true }), who({ id: 3, seen: NOW - 9 * MIN })], NOW);
    expect(crew.map(m => [m.id, m.here])).toEqual([[3, true], [2, true], [1, false]]);
  });
  test("Codex can always be handed a comment, which doesn't make it here", () => {
    const [m] = crewOf([who({ harness: "codex", now: true, seen: NOW - 3 * 60 * MIN })], NOW);
    expect(m!.here).toBe(false); expect(m!.reach).toBe("Gets a comment at once");
  });
  test("they agree with who a comment can go to", () => {
    const all = [0, 9, 11, 200, 47 * 60, 49 * 60].flatMap(m => ["claude", "codex"].flatMap(harness => [false, true].flatMap(now => [false, true].flatMap(ended => [null, "No answer"].map(failed => ({ seen: NOW - m * MIN, harness, now, ended, failed })))))).map((x, i) => who({ ...x, id: i + 1 }));
    const crew = new Map(crewOf(all, NOW).map(m => [m.id, m])), live = new Set(reachable({ sessions: all }, NOW).map(s => s.id));
    for (const s of all) { const m = crew.get(s.id), r = reachOf(s, NOW); if (live.has(s.id)) expect(m).toBeDefined(); if (m?.here) expect(live.has(s.id)).toBe(true); if (r === "soon") expect(m!.here).toBe(true); if (r === "later") expect(m!.here).toBe(false); if (m) expect(m.lost).toBe(r === "gone" || r === "failed"); if (m && !live.has(s.id)) expect(m.reach).toBe("Closed"); }
  });
  test("a closed one isn't here, and long gone ones are left out", () => {
    const crew = crewOf([who({ id: 1, ended: true }), who({ id: 2, seen: NOW - 3 * DAY })], NOW);
    expect(crew).toHaveLength(1); expect(crew[0]).toMatchObject({ here: false, lost: true, reach: "Closed" });
  });
  test("in a few words: who is here, else who was here last, else nothing", () => {
    const line = (...s: Who[]) => crewLine(crewOf(s, NOW));
    expect(line()).toBeNull();
    expect(line(who({}), who({ id: 2, harness: "codex" }))).toEqual({ who: "Claude Code, Codex", when: "Here now", kinds: ["claude", "codex"] });
    expect(line(who({}), who({ id: 2 }))).toEqual({ who: "Claude Code ×2", when: "Here now", kinds: ["claude"] });
    expect(line(who({}), who({ id: 2, harness: "codex" }), who({ id: 3, harness: "cursor" }))).toEqual({ who: "3 agents", when: "Here now", kinds: ["claude", "codex", "cursor"] });
    expect(line(who({ failed: "No answer", seen: NOW - 30 * MIN }))).toEqual({ who: "Claude Code", when: "Can’t be reached", kinds: ["claude"] });
  });
});

test("an agent is known by its own name, however it says it, and one nobody knows keeps the name it gave", () => {
  expect(["claude", "codex", "cursor-vscode", "gemini-cli-mcp-client", "windsurf-client", "t3-code", "terminal", "my-agent", "precursor"].map(h => [makerOf(h), agentName(h)])).toEqual([["claude", "Claude Code"], ["codex", "Codex"], ["cursor", "Cursor"], ["gemini", "Gemini"], ["windsurf", "Windsurf"], ["t3-code", "T3 Code"], ["terminal", "the terminal"], ["my-agent", "My agent"], ["precursor", "Precursor"]]);
});

describe("the comments beside a closed sidebar", () => {
  const now = (x: object = {}) => ({ board: 1, mine: true, busy: false, ...x });
  test("they show by themselves when it's your turn, and only then", () => {
    expect(comes(null, now())).toBe(true); expect(comes(null, now({ mine: false }))).toBe(false); expect(comes({ board: 1, open: true }, now({ mine: false }))).toBe(false);
  });
  test("they wait while you are at the board or writing, and stay once they are there", () => {
    expect(comes({ board: 1, open: false }, now({ busy: true }))).toBe(false); expect(comes({ board: 1, open: false }, now())).toBe(true);
    expect(comes({ board: 1, open: true }, now({ busy: true }))).toBe(true);
  });
  test("after you decided the last thing they go away once you leave the board, so it doesn't move under you", () => {
    const was = { board: 1, open: true, beside: true }, done = { mine: false, busy: true };
    expect(comes(was, now(done))).toBe(true); expect(comes(was, now({ mine: false }))).toBe(false); expect(comes(was, now({ ...done, board: 2 }))).toBe(false);
    expect(comes({ board: 1, open: true }, now(done))).toBe(false); // Closing the sidebar doesn't put them there.
  });
  test("on a board you just came to they show at once, wherever the pointer is", () => {
    expect(comes(null, now({ busy: true }))).toBe(true); expect(comes({ board: 2, open: false }, now({ busy: true }))).toBe(true);
  });
});

describe("what you are writing under a comment", () => {
  const c = (state: string, id = 1, msgs = 1) => ({ id, state, at: 1, edits: state === "waiting" || state === "note" ? 0 : null, msgs: Array.from({ length: msgs }, () => ({ who: "you", text: "Make it blue", options: null })) }) as Comment;
  test("it is kept by comment, also when the agent says something more meanwhile", () => {
    write(c("done"), "reply"); unsent(c("done"))!.text = "still dark";
    expect(unsent(c("done", 1, 3))).toMatchObject({ mode: "reply", text: "still dark" }); expect(unsent(c("done", 2))).toBeNull();
  });
  test("an edit starts with what the comment says", () => { write(c("waiting", 3), "edit"); expect(unsent(c("waiting", 3))!.text).toBe("Make it blue"); });
  test("it is gone once it is sent", () => {
    write(c("asked"), "reply"); write(c("asked"), null); expect(unsent(c("asked"))).toBeNull();
    write(c("note"), "edit"); write(c("note"), null); expect(unsent(c("note"))).toBeNull();
  });
});

test("a class means one thing: no two rules of the styles define the same one", () => {
  // Rules inside @media change one on purpose, and are indented.
  const css = readFileSync(new URL("../src/ui/styles.css", import.meta.url), "utf8"), names = [...css.matchAll(/^\.([\w-]+) \{/gm)].map(m => m[1]!);
  expect(names.length).toBeGreaterThan(50); expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
});

test("every class on the page has a style", () => {
  const dir = new URL("../src/ui/", import.meta.url), css = readFileSync(new URL("styles.css", dir), "utf8"), styled = new Set([...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map(m => m[1]!)), used = new Map<string, string>();
  /** The words between quotes in `code`, also inside `${}`. What is compared with isn't a class. */
  const words = (code: string): string[] => [...code.matchAll(/([!=]== )?"([^"]*)"|`((?:[^`$]|\$(?!\{)|\$\{(?:[^{}])*\})*)`/g)].flatMap(m => (m[3] !== undefined ? [m[3].replace(/\$\{[^{}]*\}/g, " "), ...[...m[3].matchAll(/\$\{([^{}]*)\}/g)].flatMap(x => words(x[1]!))] : m[1] ? [] : [m[2]!]));
  for (const f of readdirSync(dir).filter(f => f.endsWith(".tsx"))) {
    const code = readFileSync(new URL(f, dir), "utf8");
    for (const m of code.matchAll(/\b(?:class|cls)(?:=|: | = )(["`{])/g)) {
      let from = m.index + m[0].length - 1, i = from + 1; if (m[1] === "{") for (let deep = 1; deep; i++) deep += code[i] === "{" ? 1 : code[i] === "}" ? -1 : 0; else i = code.indexOf(m[1]!, i) + 1;
      for (const c of words(code.slice(from, i)).join(" ").split(/\s+/).filter(Boolean)) used.set(c, f);
    }
  }
  expect(used.size).toBeGreaterThan(80); expect([...used].filter(([c]) => !styled.has(c))).toEqual([]);
});

test("the open board's card stays in view as it grows, and moves the list no more than it has to", () => {
  const view = (y: number) => ({ y, h: 400 }), main = (y: number) => ({ y, h: 36 });
  expect(keepIn(view(0), { y: 100, h: 200 }, main(250))).toBe(0); expect(keepIn(view(150), { y: 160, h: 200 }, null)).toBe(150);
  expect(keepIn(view(0), { y: 300, h: 200 }, main(450))).toBe(104); expect(keepIn(view(500), { y: 300, h: 200 }, null)).toBe(296);
  // Too tall: from its top, unless the main button is further down. A place inside it is kept.
  expect(keepIn(view(0), { y: 300, h: 900 }, null)).toBe(296); expect(keepIn(view(0), { y: 300, h: 900 }, main(1100))).toBe(740); expect(keepIn(view(500), { y: 300, h: 900 }, main(700))).toBe(500);
  expect(keepIn(view(0), { y: 0, h: 100 }, null)).toBe(0);
});
