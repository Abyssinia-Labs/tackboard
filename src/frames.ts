/** The rules of the frames boards are shown and used in. They are the same on the Mac and on a phone. */

/** Boards are drawn by agents, so they are shown as pictures: no scripts, no forms, no way back into Tackboard. */
export const boardCsp = (/** Where its pictures are. */ pictures: string) => `default-src 'none'; style-src 'unsafe-inline' https:; font-src https: data:; img-src https: data: blob: ${pictures}; media-src https: data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`;
/**
 * Where a board can be used, its scripts do run. That frame has no origin, so to Tackboard it is a stranger, and once the
 * board is drawn it cuts itself off from the network before any of them starts: see inside.ts.
 */
export const usableCsp = "sandbox allow-scripts allow-forms; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https:; font-src https: data: blob:; img-src https: data: blob:; media-src https: data: blob:; base-uri 'none'; form-action 'none'; webrtc 'block'; frame-ancestors 'self'";
