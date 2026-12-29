/** What the browser remembers, also when its storage doesn't work. */
import { afterEach, expect, test } from "bun:test";
import { keep, recall } from "../src/ui/keep";

/** A storage that takes so many letters, or refuses everything. */
function storage(room: number, blocked = false) {
  const m = new Map<string, string>(), no = () => { if (blocked) throw new Error("blocked"); };
  (globalThis as any).localStorage = { getItem: (k: string) => { no(); return m.get(k) ?? null; }, removeItem: (k: string) => { no(); m.delete(k); }, setItem: (k: string, v: string) => { no(); if ([...m].reduce((n, [a, b]) => n + (a === k ? 0 : b.length), 0) + v.length > room) throw new Error("full"); m.set(k, v); } };
  return m;
}
afterEach(() => { keep("draft", null); delete (globalThis as any).localStorage; });
test("a full storage doesn't bring an older draft back", () => {
  const m = storage(10); keep("draft", "older"); expect(m.get("draft")).toBe("older");
  keep("draft", "newer, and too long"); expect(recall("draft")).toBe("newer, and too long"); expect(m.has("draft")).toBe(false);
  keep("draft", "short"); expect(recall("draft")).toBe("short"); expect(m.get("draft")).toBe("short"); keep("draft", null); expect(recall("draft")).toBeNull();
});
test("a blocked storage remembers for as long as the page is open", () => { storage(10, true); keep("draft", "text"); expect(recall("draft")).toBe("text"); keep("draft", null); expect(recall("draft")).toBeNull(); });
