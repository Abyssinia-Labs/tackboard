/** Keeps this Mac from going to sleep while it is plugged in, and while a phone may want something of it. The screen still turns off. macOS's own caffeinate does it, and stops when this process does. */
export class Awake {
  private p: Bun.Subprocess | null = null;
  /** "-s": only while it is plugged in. "-i": also on battery, for something short. */
  constructor(private how = "-s") {}
  set(on: boolean) {
    if (on === !!this.p) return; if (!on) { const p = this.p!; this.p = null; p.kill(); return; }
    try { const p = Bun.spawn([process.env.TACKBOARD_CAFFEINATE ?? "/usr/bin/caffeinate", this.how, "-w", String(process.pid)], { stdin: "ignore", stdout: "ignore", stderr: "ignore" }); this.p = p; void p.exited.then(() => { if (this.p === p) this.p = null; }); } catch (e) { console.error(e); }
  }
  get on() { return this.p !== null; }
}
