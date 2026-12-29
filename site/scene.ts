/**
 * The picture at the top: two agents draw a page, you point at two things on it, and they change. Your pin is the orange one
 * and the agent's is the white one, and where they meet they are Tackboard's own logo. play.ts moves it. Here is only what is in it.
 */
import { RYE, body } from "./loaf";

type Marks = (name: "Claude Code" | "Codex") => string;
const plain = body().replace(/ id="[^"]*"/g, "").replace(/<(\/?)button(?: type="button")?/g, "<$1span").replace(/<span>/g, '<span class="btn">').replace(/class="add"/g, 'class="btn add"');
/** The one you comment on: its headline is in two parts, and the rye is behind the bagel already. */
const told = plain.replace("Baked at five this morning", '<span class="one">Baked at five</span> <span class="two">this morning</span>')
  .replace(/(<article>(?:(?!<article>).)*)$/, a => a.replace("<article>", '<article class="swap">').replace(/<svg([^>]*)>(.*?)<\/svg>/, `<svg$1><g class="was">$2</g><g class="now">${RYE}</g></svg>`).replace("Sesame bagel", '<span class="was">Sesame bagel</span><span class="now">Dark rye</span>').replace("Boiled, then baked", '<span class="was">Boiled, then baked</span><span class="now">Keeps for a week</span>'));
const ARROW = '<svg class="arrow" viewBox="0 0 24 28" aria-hidden="true"><path d="M3 2.200l17.500 13.300-7.700 1.100 4.300 7.700-3.700 1.900-4.200-7.800L3.900 23.600z" stroke-width="2" stroke-linejoin="round"/></svg>';

const sheet = (id: string, name: string, cls: string, inside: string) => `<div class="layer l-${id}"><div class="sheet s-${id}"><b class="label">Shop, <span>${name}</span></b><div class="paper"><div class="${cls}">${inside}</div></div></div></div>`;
const talk = (id: string, says: string, answer: string, maker: Marks) => `<div class="spot spot-${id}"><div class="tack agent"><i></i><b>${maker("Claude Code")}</b></div><div class="tack you"><i></i><b>${id === "a" ? 1 : 2}</b></div><div class="talk"><p><span class="typed">${says}</span></p><p class="answer">${maker("Claude Code")}<span>${answer}</span></p></div></div>`;

export const scene = (maker: Marks) => `<div class="scene" id="scene" role="img" aria-label="Claude Code and Codex draw an order page for a bakery: desktop, phone and dark. You pin two comments on it, “One line, please” and “Rye instead”, and send them. Claude Code changes both and puts its own pin beside yours.">
${sheet("dark", "Dark", "dusk", plain)}${sheet("desk", "Desktop", "loaf", told)}${sheet("hand", "Phone", "loaf", plain)}
<div class="layer l-top">${talk("a", "One line, please", "It fits on one line", maker)}${talk("b", "Rye instead", "Rye it is", maker)}
<div class="line"><div class="ln asks">${maker("Claude Code")}<span class="typed">Design an order page: desktop, phone, dark</span></div><div class="ln sends">Send 2 comments <kbd>⌘ ⏎</kbd></div><div class="ln does">${maker("Claude Code")}<span>Claude Code</span><em><span class="n0">Reading</span><span class="n1">1 of 2 done</span><span class="n2">2 of 2 done</span></em></div></div>
<div class="who claude">${ARROW}<span>${maker("Claude Code")}Claude Code</span></div><div class="who codex">${ARROW}<span>${maker("Codex")}Codex</span></div><div class="who me">${ARROW}</div></div></div>`;

/** What happens, and when it begins, in seconds. The list under the picture leads to each. */
export const ACTS = [["You ask", 0], ["Agents draw", 2.1], ["You point", 6.2], ["They change it", 10.4]] as const;
