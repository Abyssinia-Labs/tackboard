/** What a phone may do. The Mac refuses everything else, and the phone's page doesn't show it. */
export const ALLOWED = {
  open: ["overview", "design", "decided", "board", "picture", "image", "seen"],
  use: ["use"],
  comment: ["comment", "draft", "reply", "take-back", "undo"],
  send: ["send", "give"],
} as const;
export type Ask = (typeof ALLOWED)[keyof typeof ALLOWED][number];
export const ASKS: ReadonlySet<string> = new Set(Object.values(ALLOWED).flat());
/** What can be undone from there: what a phone can't decide, it can't undo either. */
export const UNDOES: readonly string[] = ["send", "withdraw", "delete"];
/** How long a comment may be. The phone says so before it lets go of it. */
export const MOST_WORDS = 20_000;
/** How many boards one comment from a phone can name. */
export const MOST_BOARDS = 500;
export const TOO_MANY = "That is about too many boards to send. Say it in two comments.";
