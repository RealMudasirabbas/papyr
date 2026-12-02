import { describe, it, expect, beforeAll } from 'vitest';
import { applyFilter, detectDocument, detectOrDefault, warpQuad, rotateMat, type Cv } from '../src/lib/cv';
import { orderCorners, quadArea, isConvex, warpSize, rotateQuad90, type Quad } from '../src/lib/geometry';
import { fakePhoto, loadCvForTests, meanCornerError } from './helpers';

let cv: Cv;
beforeAll(async () => {
  cv = await loadCvForTests();
}, 60_000);

describe('geometry', () => {
  it('orders corners as top-left, top-right, bottom-right, bottom-left', () => {
    const q = orderCorners([{ x: 90, y: 10 }, { x: 10, y: 95 }, { x: 5, y: 8 }, { x: 100, y: 90 }]);
    expect(q).toEqual([{ x: 5, y: 8 }, { x: 90, y: 10 }, { x: 100, y: 90 }, { x: 10, y: 95 }]);
  });
  it('handles a page rotated 45 degrees (diamond)', () => {
    const q = orderCorners([{ x: 50, y: 0 }, { x: 100, y: 50 }, { x: 50, y: 100 }, { x: 0, y: 50 }]);
    expect(new Set(q).size).toBe(4);
    expect(isConvex(q)).toBe(true);
  });
  it('area, convexity and output size', () => {
    const sq: Quad = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 20 }, { x: 0, y: 20 }];
    expect(quadArea(sq)).toBe(200);
    expect(isConvex(sq)).toBe(true);
    expect(isConvex([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 20 }])).toBe(false);
    expect(warpSize(sq)).toEqual({ width: 10, height: 20 });
    expect(warpSize([{ x: 0, y: 0 }, { x: 6000, y: 0 }, { x: 6000, y: 3000 }, { x: 0, y: 3000 }], 3000)).toEqual({ width: 3000, height: 1500 });
  });
  it('rotates corners with the image', () => {
    const q: Quad = [{ x: 10, y: 10 }, { x: 90, y: 10 }, { x: 90, y: 40 }, { x: 10, y: 40 }]; // in a 100x50 image
    const r = rotateQuad90(q, 50); // now in a 50x100 image
    expect(r).toEqual([{ x: 10, y: 10 }, { x: 40, y: 10 }, { x: 40, y: 90 }, { x: 10, y: 90 }]);
  });
});

describe('finding the page', () => {
  const cases: [string, Quad, { desk?: number; shadow?: boolean }][] = [
    ['tilted page on a dark desk', [{ x: 180, y: 90 }, { x: 610, y: 140 }, { x: 570, y: 700 }, { x: 120, y: 650 }], {}],
    ['page photographed at an angle (perspective)', [{ x: 250, y: 120 }, { x: 560, y: 120 }, { x: 700, y: 720 }, { x: 100, y: 720 }], {}],
    ['page with a shadow over it', [{ x: 150, y: 100 }, { x: 650, y: 110 }, { x: 640, y: 740 }, { x: 140, y: 730 }], { shadow: true }],
    ['page on a light desk', [{ x: 160, y: 80 }, { x: 640, y: 100 }, { x: 620, y: 720 }, { x: 150, y: 700 }], { desk: 150 }],
  ];
  for (const [name, truth, opts] of cases) {
    it(name, () => {
      const img = fakePhoto(cv, 800, 800, truth, opts);
      const found = detectDocument(cv, img);
      img.delete();
      expect(found, 'a page was found').not.toBeNull();
      // within ~1.5% of the photo size on average
      expect(meanCornerError(found!, truth)).toBeLessThan(12);
    });
  }

  it('uses the whole photo when there is no page', () => {
    const img = new cv.Mat(400, 600, cv.CV_8UC4, new cv.Scalar(90, 90, 90, 255));
    const { quad, found } = detectOrDefault(cv, img);
    img.delete();
    expect(found).toBe(false);
    expect(quad[2].x).toBeGreaterThan(580);
  });
});

describe('straightening and filters', () => {
  it('turns a tilted page into an upright rectangle of the right shape', () => {
    const truth: Quad = [{ x: 180, y: 90 }, { x: 610, y: 140 }, { x: 570, y: 700 }, { x: 120, y: 650 }];
    const img = fakePhoto(cv, 800, 800, truth);
    const flat = warpQuad(cv, img, truth);
    expect(flat.cols).toBeGreaterThan(420);
    expect(flat.rows).toBeGreaterThan(540);
    // corners of the result are paper (bright), not desk
    const px = (x: number, y: number) => flat.ucharPtr(y, x)[0];
    expect(px(5, 5)).toBeGreaterThan(180);
    expect(px(flat.cols - 6, flat.rows - 6)).toBeGreaterThan(180);
    img.delete();
    flat.delete();
  });

  it('every filter returns an RGBA image of the same size; B&W is pure black and white', () => {
    const truth: Quad = [{ x: 100, y: 80 }, { x: 700, y: 80 }, { x: 700, y: 720 }, { x: 100, y: 720 }];
    const img = fakePhoto(cv, 800, 800, truth, { shadow: true });
    const page = warpQuad(cv, img, truth);
    for (const f of ['original', 'magic', 'gray', 'bw'] as const) {
      const out = applyFilter(cv, page, f);
      expect([out.cols, out.rows, out.channels()]).toEqual([page.cols, page.rows, 4]);
      if (f === 'bw') {
        const vals = new Set<number>();
        for (let y = 0; y < out.rows; y += 7) for (let x = 0; x < out.cols; x += 7) vals.add(out.ucharPtr(y, x)[0]);
        expect([...vals].every((v) => v === 0 || v === 255)).toBe(true);
      }
      out.delete();
    }
    img.delete();
    page.delete();
  });

  it('enhanced filter removes the shadow: paper on both sides ends up similarly bright', () => {
    const truth: Quad = [{ x: 60, y: 60 }, { x: 740, y: 60 }, { x: 740, y: 740 }, { x: 60, y: 740 }];
    const img = fakePhoto(cv, 800, 800, truth, { shadow: true });
    const page = warpQuad(cv, img, truth);
    const out = applyFilter(cv, page, 'magic');
    // paper near the top margin, left (lit) and right (shadowed)
    const lit = out.ucharPtr(15, Math.round(out.cols * 0.1))[0];
    const shadowed = out.ucharPtr(15, Math.round(out.cols * 0.9))[0];
    const before = page.ucharPtr(15, Math.round(page.cols * 0.9))[0];
    expect(before).toBeLessThan(160); // it really was in shadow
    expect(Math.abs(lit - shadowed)).toBeLessThan(25);
    expect(shadowed).toBeGreaterThan(200);
    for (const m of [img, page, out]) m.delete();
  });

  it('a sharp shadow edge leaves no gray band on the paper', () => {
    const truth: Quad = [{ x: 60, y: 60 }, { x: 740, y: 60 }, { x: 740, y: 740 }, { x: 60, y: 740 }];
    const img = fakePhoto(cv, 800, 800, truth, { shadow: true });
    const page = warpQuad(cv, img, truth);
    const out = applyFilter(cv, page, 'magic');
    // walk across the page in the blank top margin, through the shadow's edge
    let darkest = 255;
    const y = 12;
    for (let x = 5; x < out.cols - 5; x++) darkest = Math.min(darkest, out.ucharPtr(y, x)[0]);
    expect(darkest, 'paper stays white right across the shadow edge').toBeGreaterThan(215);
    // ...while the text stays dark, in the lit part and in the shadow
    const inkNear = (fx: number, line: number) => {
      const yy = Math.round((out.rows * line) / 14);
      let min = 255;
      for (let dy = -4; dy <= 4; dy++) min = Math.min(min, out.ucharPtr(yy + dy, Math.round(out.cols * fx))[0]);
      return min;
    };
    expect(inkNear(0.3, 1), 'text in the light').toBeLessThan(110);
    expect(inkNear(0.7, 1), 'text in the shadow').toBeLessThan(110);
    for (const m of [img, page, out]) m.delete();
  });

  it('rotates', () => {
    const m = new cv.Mat(10, 20, cv.CV_8UC4);
    const r = rotateMat(cv, m, 90);
    expect([r.cols, r.rows]).toEqual([10, 20]);
    m.delete();
    r.delete();
  });
});
