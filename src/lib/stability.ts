// Auto-capture: decides when the camera should take the photo by itself.
import { quadArea, type Quad } from './geometry';

export type Phase =
  | { state: 'searching' } // no (big enough) page in view
  | { state: 'holding'; progress: number } // page in view and steady; progress 0..1 to the shot
  | { state: 'capture' } // take the photo now
  | { state: 'waiting' }; // just took this page: waiting for the next one

export type SteadyOptions = {
  holdMs: number; // how long the page must stay still
  moveTolerance: number; // max corner movement per update, as a fraction of the frame diagonal
  minArea: number; // the page must fill at least this much of the frame
  nextPageMove: number; // after a shot, this much movement means a new page is in view
};
const DEFAULTS: SteadyOptions = { holdMs: 900, moveTolerance: 0.02, minArea: 0.18, nextPageMove: 0.12 };

const shift = (a: Quad, b: Quad) => a.reduce((s, p, i) => s + Math.hypot(p.x - b[i].x, p.y - b[i].y), 0) / 4;

export class SteadyTracker {
  private opts: SteadyOptions;
  private prev: Quad | null = null;
  private since: number | null = null;
  private armed = true;
  private lost = 0;
  private shot: Quad | null = null;

  constructor(opts: Partial<SteadyOptions> = {}) {
    this.opts = { ...DEFAULTS, ...opts };
  }

  /** Feed the latest detected page outline (or null) for a frame of size w x h at time `now` (ms). */
  update(q: Quad | null, w: number, h: number, now: number): Phase {
    const diag = Math.hypot(w, h);
    if (!q || quadArea(q) < this.opts.minArea * w * h) {
      this.prev = null;
      this.since = null;
      // the page was taken away: ready for the next one
      if (!this.armed && ++this.lost >= 2) this.armed = true;
      return { state: this.armed ? 'searching' : 'waiting' };
    }
    this.lost = 0;
    if (!this.armed) {
      if (this.shot && shift(this.shot, q) / diag > this.opts.nextPageMove) this.armed = true; // a different page
      else {
        this.prev = q;
        return { state: 'waiting' };
      }
    }
    const moving = !this.prev || shift(this.prev, q) / diag > this.opts.moveTolerance;
    if (moving || this.since === null) this.since = now;
    this.prev = q;
    const progress = Math.min(1, (now - this.since) / this.opts.holdMs);
    if (progress >= 1 && !moving) {
      this.armed = false;
      this.shot = q;
      this.since = null;
      return { state: 'capture' };
    }
    return { state: 'holding', progress };
  }

  /** Forget everything (e.g. after a manual photo). */
  reset(justShot?: Quad | null): void {
    this.prev = null;
    this.since = null;
    this.armed = !justShot;
    this.shot = justShot ?? null;
  }
}
