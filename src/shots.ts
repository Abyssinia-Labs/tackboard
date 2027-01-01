/**
 * Pictures of boards, from one headless Chrome that starts when first needed and leaves when idle.
 * At most a few pages work at once and the rest queue, so fifty agents asking at the same moment
 * cost four tabs, not fifty browsers. The same content is only ever drawn once.
 */
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { UserError } from "./config";
import type { Step } from "./steps";
import type { Rect } from "./store";

const PAGES = 4, IDLE = 60_000, TIMEOUT = 15_000, PATIENCE = 4_000, QUIET = 3_000;
const BROWSERS = [process.env.TACKBOARD_CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"];

/** Without one, agents can't look at what they drew. */
export const browserHere = () => BROWSERS.find(b => b && existsSync(b));

export type Shot = { hash: string; w: number; h: number; scale?: number; el?: string; rect?: Rect; /** What to do on the board first. Its scripts run then, and only then. */ steps?: Step[] };
/** How far the steps got, and what the board's scripts did wrong on the way. */
export type Ran = { done: number; of: number; errors: string[] };

/** A picture can be asked for, or its browser still be starting, while this service stops. No browser is left behind. */
const OPEN = new Set<ReturnType<typeof Bun.spawn>>();
process.on("exit", () => { for (const p of OPEN) p.kill(); });

class Chrome {
  private ws!: WebSocket; private n = 0; private calls = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>();
  private on = new Map<string, () => void>(); private pages: string[] = []; dead = false;
  /** Where a page may go. A board's script runs in there, and could want to go somewhere else. */
  private only = new Map<string, string>();
  private constructor(private proc: ReturnType<typeof Bun.spawn>, private dir: string) {}

  static async start(): Promise<Chrome> {
    const bin = browserHere();
    if (!bin) throw new UserError("Pictures need Chrome, Chromium, Edge or Brave on this Mac, and none was found.");
    const dir = mkdtempSync(join(tmpdir(), "tackboard-chrome-"));
    const proc = Bun.spawn([bin, "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${dir}`, "--hide-scrollbars", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-background-networking", "--mute-audio", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--disable-background-timer-throttling", "about:blank"], { stdin: "ignore", stdout: "ignore", stderr: "pipe" });
    const c = new Chrome(proc, dir); OPEN.add(proc);
    void proc.exited.then(() => { OPEN.delete(proc); c.fail(); });
    const url = await Promise.race([c.address(proc.stderr as ReadableStream<Uint8Array>), Bun.sleep(TIMEOUT).then(() => { throw new Error("Chrome didn't start in time."); })]).catch(e => { c.close(); throw e; });
    c.ws = new WebSocket(url);
    await new Promise<void>((ok, no) => { c.ws.onopen = () => ok(); c.ws.onerror = () => no(new Error("Chrome didn't answer.")); });
    c.ws.onclose = () => c.fail();
    c.ws.onmessage = m => {
      const d = JSON.parse(String(m.data));
      if (d.id) { const k = c.calls.get(d.id); c.calls.delete(d.id); if (d.error) k?.no(new Error(d.error.message)); else k?.ok(d.result); }
      // Anything else is cancelled, as if it was never asked for. Refused, the page would show an error instead of the board.
      else if (d.method === "Fetch.requestPaused") { const ok = d.params.request.url === c.only.get(d.sessionId); void c.send(ok ? "Fetch.continueRequest" : "Fetch.failRequest", { requestId: d.params.requestId, ...(ok ? {} : { errorReason: "Aborted" }) }, d.sessionId).catch(() => {}); }
      else if (d.sessionId) { const key = `${d.sessionId} ${d.method}`; const f = c.on.get(key); if (f) { c.on.delete(key); f(); } }
    };
    return c;
  }
  private async address(err: ReadableStream<Uint8Array>): Promise<string> {
    let text = ""; const d = new TextDecoder(), r = err.getReader();
    for (;;) { const { value, done } = await r.read(); if (done) throw new Error("Chrome closed while starting."); text += d.decode(value, { stream: true }); const m = /ws:\/\/\S+/.exec(text); if (m) { void (async () => { try { while (!(await r.read()).done); } catch {} })(); return m[0]; } }
  }
  send(method: string, params: object = {}, sessionId?: string): Promise<any> {
    if (this.dead) return Promise.reject(new Error("Chrome closed."));
    return new Promise((ok, no) => { const id = ++this.n; this.calls.set(id, { ok, no }); this.ws.send(JSON.stringify({ id, method, params, sessionId })); });
  }
  private once(session: string, method: string) { return new Promise<void>(ok => this.on.set(`${session} ${method}`, ok)); }

  /** `whole` is false when something on the board, such as a web font, was still loading after a few seconds. */
  async shoot(url: string, s: Shot): Promise<{ png: Buffer; whole: boolean; ran: Ran | null }> {
    let page = this.pages.pop();
    if (!page) { const { targetId } = await this.send("Target.createTarget", { url: "about:blank", newWindow: true }); page = (await this.send("Target.attachToTarget", { targetId, flatten: true })).sessionId as string; await this.send("Page.enable", {}, page); }
    try {
    await this.send("Emulation.setDeviceMetricsOverride", { width: s.w, height: s.h, deviceScaleFactor: 1, mobile: false }, page);
    this.only.set(page, url); await this.send("Fetch.enable", { patterns: [{ urlPattern: "*", resourceType: "Document" }] }, page);
    const loaded = this.once(page, "Page.loadEventFired");
    await this.send("Page.navigate", { url }, page);
    const whole = await Promise.race([loaded.then(() => true), Bun.sleep(PATIENCE).then(() => false)]);
    let ran: Ran | null = null;
    if (s.steps) {
      const r = await this.send("Runtime.evaluate", { expression: `tackboardRun(${JSON.stringify(s.steps)})`, awaitPromise: true, returnByValue: true }, page); ran = r.result?.value ?? null;
      if (!ran) throw new UserError("The board couldn't be used in this browser, so there is no picture of it after those steps.");
      await this.send("Runtime.evaluate", { expression: "new Promise(r=>setTimeout(r,350))", awaitPromise: true }, page); // What the last step set moving comes to rest.
    }
    const look = `(async()=>{await Promise.race([document.fonts.ready,new Promise(r=>setTimeout(r,3000))]);${s.el ? `const e=document.querySelector('[data-id="${CSS_ESC(s.el)}"]');if(!e)return null;const b=e.getBoundingClientRect();return{x:b.x,y:b.y,w:b.width,h:b.height}` : "return 0"}})()`;
    const at = (await this.send("Runtime.evaluate", { expression: look, awaitPromise: true, returnByValue: true }, page)).result?.value;
    if (s.el && !at) throw new UserError(`There is no element ${s.el} on this board.`);
    const r: Rect = s.rect ?? (at || { x: 0, y: 0, w: s.w, h: s.h }), pad = s.el ? 12 : 0;
    const x = Math.max(0, r.x - pad), y = Math.max(0, r.y - pad), width = Math.min(s.w, r.x + r.w + pad) - x, height = Math.min(s.h, r.y + r.h + pad) - y;
    if (width < 1 || height < 1) throw new UserError("That part is outside the board, so there is nothing to show.");
    const { data } = await this.send("Page.captureScreenshot", { format: "png", clip: { x, y, width, height, scale: s.scale ?? 1 } }, page);
    return { png: Buffer.from(data, "base64"), whole, ran };
    } finally { this.pages.push(page); }
  }
  private fail() { if (this.dead) return; this.dead = true; for (const c of this.calls.values()) c.no(new Error("Chrome closed.")); this.calls.clear(); for (const f of this.on.values()) f(); }
  close() { this.fail(); try { this.ws?.close(); } catch {} this.proc.kill(); void this.proc.exited.then(() => rmSync(this.dir, { recursive: true, force: true, maxRetries: 3 })); }
}
const CSS_ESC = (s: string) => s.replace(/[^\w.:-]/g, "");

export class Shots {
  private chrome: Promise<Chrome> | null = null; private running = 0; private line: (() => void)[] = [];
  private same = new Map<string, Promise<{ file: string; ran: Ran | null }>>(); private idle: Timer | null = null; drawn = 0; most = 0;
  /** Whether something on a board isn't here yet. Its picture is shown then, and not kept. */ lacks: (hash: string) => boolean = () => false;
  constructor(private dir: string, private origin: string) { mkdirSync(dir, { recursive: true }); }

  /** The path of a PNG. */
  async get(s: Shot): Promise<string> { return (await this.take(s)).file; }
  /** The same, and how the steps went. */
  take(s: Shot): Promise<{ file: string; ran: Ran | null }> {
    const part = s.el ? `-${CSS_ESC(s.el).replace(/:/g, "_")}` : s.rect ? `-${[s.rect.x, s.rect.y, s.rect.w, s.rect.h].map(Math.round).join("_")}` : "";
    const file = join(this.dir, `${s.hash}-${s.w}x${s.h}${s.scale && s.scale !== 1 ? `@${s.scale}` : ""}${part}${s.steps ? `-after${Bun.hash(JSON.stringify(s.steps)).toString(36)}` : ""}.png`);
    if (!s.steps && existsSync(file)) return Promise.resolve({ file, ran: null });
    let p = this.same.get(file);
    if (!p) { p = this.draw(s, file).finally(() => this.same.delete(file)); this.same.set(file, p); }
    return p;
  }

  /** Draws a board's picture once it has been left alone for a moment, one at a time and after everything asked for, so it is there before the person looks. */
  private calm = new Map<number, Timer>(); private ahead: Promise<unknown> = Promise.resolve();
  soon(board: number, shot: () => Shot | null) {
    clearTimeout(this.calm.get(board));
    this.calm.set(board, setTimeout(() => { this.calm.delete(board); this.ahead = this.ahead.then(async () => { while (this.running > 1) await Bun.sleep(100); const s = shot(); if (s) await this.get(s); }).catch(() => {}); }, QUIET));
  }

  private async draw(s: Shot, file: string): Promise<{ file: string; ran: Ran | null }> {
    if (this.running >= PAGES) await new Promise<void>(go => this.line.push(go)); else this.running++;
    this.most = Math.max(this.most, this.running);
    if (this.idle) { clearTimeout(this.idle); this.idle = null; }
    try {
      for (let go = 0; ; go++) {
        if (this.over) throw new Error("Tackboard is stopping.");
        this.chrome ??= Chrome.start();
        let c: Chrome;
        try { c = await this.chrome; } catch (e) { this.chrome = null; throw e; }
        try {
          const lacks = this.lacks(s.hash);
          const { png, whole, ran } = await Promise.race([c.shoot(`${this.origin}/${s.steps ? "use" : "render"}/${s.hash}`, s), Bun.sleep(TIMEOUT).then(() => { throw new Error("The picture took too long."); })]);
          const to = whole && !lacks ? file : `${file}.early`; // An unfinished one is shown but not kept, so the next look gets it right.
          await Bun.write(`${file}.part`, png); renameSync(`${file}.part`, to); this.drawn++;
          return { file: to, ran };
        } catch (e) {
          if (e instanceof UserError) throw e;
          if (this.chrome && (await this.chrome.catch(() => null)) === c) { this.chrome = null; c.close(); }
          if (go) throw e; // A second browser gets one try; then it's the board's fault.
        }
      }
    } finally {
      const next = this.line.shift();
      if (next) next(); else if (--this.running === 0) this.idle = setTimeout(() => this.quit(), IDLE);
    }
  }
  private over = false;
  stop() { this.over = true; for (const t of this.calm.values()) clearTimeout(t); this.calm.clear(); this.quit(); }
  private quit() { if (this.idle) clearTimeout(this.idle); this.idle = null; const c = this.chrome; this.chrome = null; void c?.then(x => x.close()).catch(() => {}); }
}
