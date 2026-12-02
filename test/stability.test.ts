import { describe, it, expect } from 'vitest';
import { SteadyTracker } from '../src/lib/stability';
import type { Quad } from '../src/lib/geometry';

const W = 1000;
const H = 1000;
const page = (dx = 0, dy = 0): Quad => [
  { x: 200 + dx, y: 150 + dy },
  { x: 800 + dx, y: 160 + dy },
  { x: 790 + dx, y: 850 + dy },
  { x: 210 + dx, y: 840 + dy },
];
const tiny: Quad = [{ x: 450, y: 450 }, { x: 550, y: 450 }, { x: 550, y: 550 }, { x: 450, y: 550 }];

/** Feed one outline every 250 ms; return the states. */
function run(t: SteadyTracker, frames: (Quad | null)[], start = 0) {
  return frames.map((q, i) => t.update(q, W, H, start + i * 250).state);
}

describe('auto-capture', () => {
  it('takes the photo after the page is held still for about a second', () => {
    const t = new SteadyTracker();
    expect(run(t, [page(), page(1), page(), page(1), page(0, 1)])).toEqual(['holding', 'holding', 'holding', 'holding', 'capture']);
  });

  it('waits while the page is moving, and for pages too small in the frame', () => {
    const t = new SteadyTracker();
    expect(run(t, [page(), page(40), page(80), page(120), page(160), page(200)]).includes('capture')).toBe(false);
    expect(run(new SteadyTracker(), [tiny, tiny, tiny, tiny, tiny, tiny])).toEqual(Array(6).fill('searching'));
    expect(run(new SteadyTracker(), [null, null])).toEqual(['searching', 'searching']);
  });

  it('never takes the same page twice', () => {
    const t = new SteadyTracker();
    const states = run(t, Array(15).fill(page()));
    expect(states.filter((s) => s === 'capture')).toHaveLength(1);
    expect(states.slice(5)).toEqual(Array(10).fill('waiting'));
  });

  it('is ready again once the page is taken away, or a new page appears', () => {
    const t = new SteadyTracker();
    run(t, Array(5).fill(page())); // shot 1
    // page removed for a moment, then the next one is put down and held
    const after = run(t, [null, null, ...Array(5).fill(page(5, 5))], 2000);
    expect(after.filter((s) => s === 'capture')).toHaveLength(1);

    const t2 = new SteadyTracker();
    run(t2, Array(5).fill(page())); // shot 1
    // the next page slides in clearly elsewhere without the view ever being empty
    const swapped = run(t2, Array(6).fill(page(180, 0)), 2000);
    expect(swapped.filter((s) => s === 'capture')).toHaveLength(1);
  });
});
