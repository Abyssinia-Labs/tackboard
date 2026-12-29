/** Every key that works, in one place: the page shows this list, and a test holds the README to it. A key is listed once it works. */
export const KEYS: { keys: string[]; does: string }[] = [
  { keys: ["Space"], does: "The next thing that needs you here, then new boards, then other designs" },
  { keys: ["R"], does: "Hand the design over to be built, when the button at the bottom offers it" },
  { keys: ["⏎"], does: "Add your comment to the review, or press the button marked ⏎" },
  { keys: ["↑", "↓"], does: "Board by board" },
  { keys: ["Esc"], does: "Up a level" },
  { keys: ["S"], does: "Close or open the sidebar" },
  { keys: ["B"], does: "Before the change, or the design and the built page; hold it to peek" },
  { keys: ["1", "2"], does: "Pick a version or an answer" },
  { keys: ["0"], does: "Fit the window, or actual size" },
  { keys: ["U"], does: "Use the board: click around in it" },
  { keys: ["C"], does: "Comment from the keyboard; arrows choose where. Beside all boards: comment on all of them. While you use a board: comment on what the pointer is on" },
  { keys: ["⌘ K"], does: "Find anything" },
  { keys: ["⌘ ⏎"], does: "Send your whole review to the agent" },
  { keys: ["⌘ Z"], does: "Undo what the notice says, or what you last decided on this design" },
  { keys: ["?"], does: "Show these keys" },
];
/** What the pointer does on a board. */
export const POINT: { keys: string[]; does: string }[] = [
  { keys: ["Click"], does: "Comment on one thing" },
  { keys: ["Drag"], does: "Comment on an area" },
];
