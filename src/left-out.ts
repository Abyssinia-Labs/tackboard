/**
 * What can't be done for now, in the words the person gets, from the service as well as from the page. With two Macs, a comment about a
 * board that is moved on one of them can end up where nobody sees it. And a page that knows an older place of a board can pick the wrong one.
 * So as long as Macs are connected no board changes its group, and a comment stays about the boards it was written for.
 */
export const NO_MOVE = "While your Macs are connected, a board stays in its group. Ask your agent to draw it in the other group too, then archive this one.";
export const SAME_BOARDS = "A comment stays about the boards you wrote it for. To say it about others, delete it and write it again.";
