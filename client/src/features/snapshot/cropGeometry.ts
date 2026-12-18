/**
 * The arithmetic of the crop box, kept free of the DOM so it can be tested on its own.
 *
 * Every rectangle is in the pixels of the upright source photo, never in screen pixels: the view
 * converts a drag into source pixels once, and everything here stays inside the photo.
 */

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface AspectChoice {
  id: string;
  label: string;
  /** Width divided by height, or `null` for a box of any shape. */
  ratio: number | null;
}

/** Portrait shapes first, because progress photos are almost always taken upright. */
export const ASPECT_CHOICES: readonly AspectChoice[] = [
  { id: 'free', label: 'Free', ratio: null },
  { id: '1:1', label: 'Square', ratio: 1 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
  { id: '3:4', label: '3:4', ratio: 3 / 4 },
  { id: '2:3', label: '2:3', ratio: 2 / 3 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
];

export type Corner = 'nw' | 'ne' | 'sw' | 'se';

/** The smallest box allowed: 5% of the photo's short side, and never under 32 pixels. */
export function minimumSide(bounds: Size): number {
  return Math.min(Math.max(32, Math.round(Math.min(bounds.width, bounds.height) * 0.05)), Math.min(bounds.width, bounds.height));
}

export function fullRect(bounds: Size): CropRect {
  return { x: 0, y: 0, width: bounds.width, height: bounds.height };
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high);
}

/**
 * The largest box of `ratio` that fits in the photo, centred on `center` as far as the edges
 * allow. Choosing a shape uses this, so the new box keeps as much of the photo as it can.
 */
export function largestWithRatio(
  ratio: number,
  bounds: Size,
  center: { x: number; y: number } = { x: bounds.width / 2, y: bounds.height / 2 },
): CropRect {
  let width = bounds.width;
  let height = width / ratio;
  if (height > bounds.height) {
    height = bounds.height;
    width = height * ratio;
  }
  return {
    x: clamp(center.x - width / 2, 0, bounds.width - width),
    y: clamp(center.y - height / 2, 0, bounds.height - height),
    width,
    height,
  };
}

/** Slides the box without changing its size; it stops at the photo's edges. */
export function moveRect(rect: CropRect, dx: number, dy: number, bounds: Size): CropRect {
  return {
    ...rect,
    x: clamp(rect.x + dx, 0, bounds.width - rect.width),
    y: clamp(rect.y + dy, 0, bounds.height - rect.height),
  };
}

/**
 * The box between a fixed corner (`anchor`) and the point being dragged, kept inside the photo,
 * at least {@link minimumSide} on each side, and of `ratio` when one is chosen. Resizing from a
 * corner and drawing a new box are both this.
 */
export function rectFromAnchor(
  anchor: { x: number; y: number },
  point: { x: number; y: number },
  ratio: number | null,
  bounds: Size,
): CropRect {
  const min = minimumSide(bounds);
  const east = point.x >= anchor.x;
  const south = point.y >= anchor.y;
  const maxWidth = east ? bounds.width - anchor.x : anchor.x;
  const maxHeight = south ? bounds.height - anchor.y : anchor.y;

  let width = clamp(Math.abs(point.x - anchor.x), Math.min(min, maxWidth), maxWidth);
  let height = clamp(Math.abs(point.y - anchor.y), Math.min(min, maxHeight), maxHeight);

  if (ratio !== null) {
    // Follow whichever side the pointer pulled further, then shrink both to fit the room.
    if (width / height > ratio) height = width / ratio;
    else width = height * ratio;
    if (width > maxWidth) {
      width = maxWidth;
      height = width / ratio;
    }
    if (height > maxHeight) {
      height = maxHeight;
      width = height * ratio;
    }
  }

  return {
    x: east ? anchor.x : anchor.x - width,
    y: south ? anchor.y : anchor.y - height,
    width,
    height,
  };
}

/** The corner of `rect` opposite `corner`: the one that stays put while `corner` is dragged. */
export function oppositeCorner(rect: CropRect, corner: Corner): { x: number; y: number } {
  return {
    x: corner === 'nw' || corner === 'sw' ? rect.x + rect.width : rect.x,
    y: corner === 'nw' || corner === 'ne' ? rect.y + rect.height : rect.y,
  };
}

export function cornerPoint(rect: CropRect, corner: Corner): { x: number; y: number } {
  return {
    x: corner === 'nw' || corner === 'sw' ? rect.x : rect.x + rect.width,
    y: corner === 'nw' || corner === 'ne' ? rect.y : rect.y + rect.height,
  };
}

export function resizeFromCorner(
  rect: CropRect,
  corner: Corner,
  dx: number,
  dy: number,
  ratio: number | null,
  bounds: Size,
): CropRect {
  const point = cornerPoint(rect, corner);
  return rectFromAnchor(oppositeCorner(rect, corner), { x: point.x + dx, y: point.y + dy }, ratio, bounds);
}

/** Whole pixels, still inside the photo. What is stored is always this. */
export function roundRect(rect: CropRect, bounds: Size): CropRect {
  const x = clamp(Math.round(rect.x), 0, bounds.width - 1);
  const y = clamp(Math.round(rect.y), 0, bounds.height - 1);
  return {
    x,
    y,
    width: clamp(Math.round(rect.width), 1, bounds.width - x),
    height: clamp(Math.round(rect.height), 1, bounds.height - y),
  };
}

/** True when the box keeps the whole photo, so there is nothing to crop. */
export function isWholePhoto(rect: CropRect, bounds: Size): boolean {
  const r = roundRect(rect, bounds);
  return r.x === 0 && r.y === 0 && r.width === bounds.width && r.height === bounds.height;
}
