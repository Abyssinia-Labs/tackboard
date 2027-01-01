/** The lines to the relay: one for each group that this Mac is in, for as long as somebody here needs it. */
import { Caller, type Ear, type Group } from "./caller";
import { GO } from "./config";

export class Hub {
  readonly ears: Ear[] = []; private all = new Map<string, { line: Caller; by: Set<string> }>(); private stopped = false;
  constructor(readonly go = GO) {}
  /** The line, calling if it wasn't there. */
  open(by: string, g: Group, makes?: boolean): Caller {
    let x = this.all.get(g.group); if (x && x.line.g.me !== g.me) { x.line.down(true); x = undefined; } if (!x) this.all.set(g.group, (x = { line: new Caller(g, this.go, this.ears), by: new Set() }));
    x.by.add(by); if (makes !== undefined) x.line.makes = makes; if (!this.stopped) x.line.up(); return x.line;
  }
  /** Hangs up, unless somebody else here still needs it. */
  close(by: string, group: string) { const x = this.all.get(group); if (!x?.by.delete(by) || x.by.size) return; this.all.delete(group); x.line.down(true); }
  stop() { this.stopped = true; for (const x of this.all.values()) x.line.down(true); this.all.clear(); }
}
