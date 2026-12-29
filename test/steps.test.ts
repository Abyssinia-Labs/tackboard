import { expect, test } from "bun:test";
import { MOST_STEPS, sameSteps, stepsOf, trailOf, wordsFor, type Step } from "../src/steps";
import { stepsFrom } from "../src/tools";

const click = (name: string, at = name.toLowerCase()): Step => ({ do: "click", at, name });
test("what was done reads as a person would say it", () => {
  expect(wordsFor([])).toBe(""); expect(wordsFor([click("Add"), click("Add"), click("Add"), click("Basket")])).toBe("After clicking Add three times, then Basket");
  expect(wordsFor([click("Name"), { do: "type", at: "f", name: "Name", text: "Robin" }, { do: "key", at: "f", name: "Name", key: "Enter" }])).toBe("After clicking Name, then typing “Robin” in Name, then pressing Enter");
  expect(wordsFor([click("A"), click("B"), click("C"), click("D"), click("E")])).toBe("After clicking A, then B, then C, and 2 more"); expect(wordsFor(Array(9).fill(click("Add")))).toBe("After clicking Add 9 times");
});
test("only what looks like a step gets through", () => {
  expect(stepsOf([click("Add")])).toEqual([click("Add")]); expect(stepsOf("x")).toEqual([]); expect(stepsOf([click("Add"), { do: "run", at: "e1" }])).toEqual([]); expect(stepsOf([{ do: "click", at: "a\"]", name: "x" }])).toEqual([]);
  expect(stepsOf(Array(MOST_STEPS + 1).fill(click("Add")))).toEqual([]); expect(stepsOf([{ do: "click", at: "e1/0/2", name: "  a\n b ", more: 1 }])).toEqual([{ do: "click", at: "e1/0/2", name: "a b" }]);
  expect(trailOf(null)).toBeNull(); expect(trailOf({ steps: [] })).toBeNull(); expect(trailOf({ steps: [], inside: "0/1", made: "<li>" })).toEqual({ steps: [], inside: "0/1", made: "<li>" }); expect(trailOf({ steps: [], inside: "../x" })).toBeNull();
  expect(sameSteps([click("Add")], [click("Other", "add")])).toBe(true); expect(sameSteps([click("Add")], [])).toBe(false);
});
test("an agent writes steps the short way", () => {
  expect(stepsFrom([{ click: "e1" }, { type: "e2", text: "Hi" }, { key: "Escape" }])).toEqual([{ do: "click", at: "e1", name: "e1" }, { do: "type", at: "e2", name: "e2", text: "Hi" }, { do: "key", at: "", name: "", key: "Escape" }]);
  for (const bad of [{}, { click: "" }, { click: "e1", key: "x" }, { text: "Hi" }]) expect(() => stepsFrom([bad])).toThrow("isn't one Tackboard knows");
});
