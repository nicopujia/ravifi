/** The crop box stays inside the photo, keeps its shape when one is chosen, and never vanishes. */

import { describe, expect, it } from 'vitest';
import {
  fullRect,
  isWholePhoto,
  largestWithRatio,
  minimumSide,
  moveRect,
  rectFromAnchor,
  resizeFromCorner,
  roundRect,
} from './cropGeometry';

const PHOTO = { width: 1200, height: 1600 };

describe('crop geometry', () => {
  it('fits the largest box of a shape inside the photo, centred', () => {
    expect(largestWithRatio(1, PHOTO)).toEqual({ x: 0, y: 200, width: 1200, height: 1200 });
    const wide = largestWithRatio(16 / 9, PHOTO);
    expect(wide.width).toBe(1200);
    expect(wide.height).toBeCloseTo(675);
  });

  it('keeps a shape centred where asked, but never past an edge', () => {
    const box = largestWithRatio(1, PHOTO, { x: 600, y: 50 });
    expect(box.y).toBe(0);
  });

  it('stops a moved box at the edges', () => {
    const box = { x: 100, y: 100, width: 500, height: 500 };
    expect(moveRect(box, -1000, 5000, PHOTO)).toEqual({ x: 0, y: 1100, width: 500, height: 500 });
  });

  it('resizes from a corner while the opposite corner stays put', () => {
    const box = { x: 100, y: 100, width: 500, height: 500 };
    const bigger = resizeFromCorner(box, 'se', 100, 50, null, PHOTO);
    expect(bigger).toEqual({ x: 100, y: 100, width: 600, height: 550 });
    const fromTopLeft = resizeFromCorner(box, 'nw', 50, 50, null, PHOTO);
    expect(fromTopLeft).toEqual({ x: 150, y: 150, width: 450, height: 450 });
  });

  it('keeps the chosen shape while resizing, even at the edge of the photo', () => {
    const box = { x: 0, y: 0, width: 400, height: 500 };
    const out = resizeFromCorner(box, 'se', 5000, 100, 4 / 5, PHOTO);
    expect(out.width / out.height).toBeCloseTo(4 / 5);
    expect(out.x + out.width).toBeLessThanOrEqual(PHOTO.width);
    expect(out.y + out.height).toBeLessThanOrEqual(PHOTO.height);
  });

  it('never shrinks a box below the minimum side', () => {
    const out = rectFromAnchor({ x: 600, y: 800 }, { x: 601, y: 801 }, null, PHOTO);
    expect(out.width).toBe(minimumSide(PHOTO));
    expect(out.height).toBe(minimumSide(PHOTO));
  });

  it('draws a box in any direction from where the drag started', () => {
    const out = rectFromAnchor({ x: 600, y: 800 }, { x: 200, y: 300 }, null, PHOTO);
    expect(out).toEqual({ x: 200, y: 300, width: 400, height: 500 });
  });

  it('rounds to whole pixels inside the photo and knows the whole photo', () => {
    expect(roundRect({ x: -0.4, y: 10.6, width: 1200.4, height: 99.5 }, PHOTO)).toEqual({
      x: 0,
      y: 11,
      width: 1200,
      height: 100,
    });
    expect(isWholePhoto(fullRect(PHOTO), PHOTO)).toBe(true);
    expect(isWholePhoto({ x: 1, y: 0, width: 1199, height: 1600 }, PHOTO)).toBe(false);
  });
});
