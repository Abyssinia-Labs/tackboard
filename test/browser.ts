/** A real Chrome for tests that need one: clicks, keys, and what the page and its frames say. */
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", hasChrome = existsSync(CHROME);
const VK: Record<string, number> = { Escape: 27, Enter: 13, Tab: 9, " ": 32, ArrowDown: 40, ArrowUp: 38 };
/** Whatever ends a test file early, its browsers go with it. A run that is killed never gets here: for that, Chrome holds a pipe from it, and quits once the other end is gone. */
const OPEN = new Map<ReturnType<typeof Bun.spawn>, string>();
process.on("exit", () => { for (const [p, dir] of OPEN) { p.kill(9); try { rmSync(dir, { recursive: true, force: true }); } catch {} } });
export async function browser(more: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "tackboard-page-")), p = Bun.spawn([CHROME, "--headless=new", `--user-data-dir=${dir}`, "--remote-debugging-port=0", "--remote-debugging-pipe", "--no-first-run", "--hide-scrollbars", ...more, "about:blank"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  OPEN.set(p, dir); let port = ""; for (let i = 0; i < 300 && !port; i++) { try { port = (await Bun.file(join(dir, "DevToolsActivePort")).text()).split("\n")[0]!; } catch { await Bun.sleep(30); } }
  let t: any; for (let i = 0; i < 100 && !t; i++) { t = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json() as any[]).find(x => x.type === "page"); if (!t) await Bun.sleep(30); }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => (ws.onopen = r)); let n = 0; const wait = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>(), errs: string[] = [];
  ws.onmessage = m => { const d = JSON.parse(m.data as string); if (d.id) { const k = wait.get(d.id); wait.delete(d.id); if (d.error) k?.no(new Error(d.error.message)); else k?.ok(d.result); } else if (d.method === "Runtime.exceptionThrown") errs.push(d.params.exceptionDetails.exception?.description?.slice(0, 300) ?? d.params.exceptionDetails.text); };
  const cdp = (method: string, params: object = {}) => new Promise<any>((ok, no) => { wait.set(++n, { ok, no }); ws.send(JSON.stringify({ id: n, method, params })); });
  await cdp("Runtime.enable"); await cdp("Page.enable");
  const js = async (e: string) => { const r = await cdp("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true, userGesture: false }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? "The page threw."); return r.result.value; };
  const key = async (k: string, modifiers = 0) => { const text = k.length === 1 && !modifiers ? k : k === "Enter" ? "\r" : undefined, c = { key: k, code: k === " " ? "Space" : /^[a-z]$/i.test(k) ? `Key${k.toUpperCase()}` : /^\d$/.test(k) ? `Digit${k}` : k, windowsVirtualKeyCode: VK[k] ?? k.toUpperCase().charCodeAt(0), modifiers }; await cdp("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", text, ...c }); await cdp("Input.dispatchKeyEvent", { type: "keyUp", ...c }); };
  const move = (x: number, y: number) => cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  const mouse = async (x: number, y: number) => { await move(x, y); for (const type of ["mousePressed", "mouseReleased"]) await cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); };
  const until = async (e: string, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await js(e).catch(() => null); if (v) return v; if (Date.now() > end) throw new Error(`It never happened: ${e}`); await Bun.sleep(25); } };
  return {
    cdp, js, key, move, mouse, until, errs, type: (text: string) => cdp("Input.insertText", { text }), size: (width: number, height: number) => cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }),
    go: async (url: string) => { await cdp("Page.navigate", { url }); await until(`location.href===${JSON.stringify(url)}&&document.readyState==="complete"`); }, shot: async (file: string) => { await Bun.write(file, Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).data, "base64")); },
    end: async () => { ws.close(); p.kill(); await p.exited; OPEN.delete(p); rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 }); },
  };
}
