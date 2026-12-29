/** Whether a newer build is out than the one this page runs. Pure, so it is tested without a browser. */
declare const __BUILD_ID__: string | undefined;
export const RUNNING = typeof __BUILD_ID__ === "string" ? __BUILD_ID__ : "dev";
export const EVERY = 5 * 60_000, ON_RETURN_AFTER = 60_000;
export function newerBuild(running: string, answer: unknown): string | null {
  if (running === "dev" || typeof answer !== "object" || answer === null) return null;
  const build = (answer as { build?: unknown }).build;
  return typeof build === "string" && /^[a-z0-9-]{1,64}$/.test(build) && build !== running && build !== "dev" ? build : null;
}
