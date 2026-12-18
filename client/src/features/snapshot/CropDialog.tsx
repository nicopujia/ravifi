/**
 * Cropping a photo before it is saved.
 *
 * The whole upright photo is shown with a box over it. The box can be dragged to move it, pulled by
 * any corner to resize it, or replaced by dragging out a new one anywhere on the photo. A row of
 * shapes above the photo (Free, Square, 4:5, …) fixes the box's proportions; the last shape chosen
 * is remembered, so a run of entries can share one shape and compare cleanly.
 *
 * Keyboard: the box takes focus, arrow keys move it, and Shift with an arrow key resizes it.
 *
 * Nothing is cut here. The dialog reports the box in the original photo's pixels and the photo
 * pipeline cuts it from the original file, so changing a crop later never loses quality.
 */

import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactElement } from 'react';
import { Button, Dialog } from '../../ui';
import {
  ASPECT_CHOICES,
  fullRect,
  isWholePhoto,
  largestWithRatio,
  minimumSide,
  moveRect,
  rectFromAnchor,
  resizeFromCorner,
  roundRect,
  type CropRect,
  type Corner,
  type Size,
} from './cropGeometry';
import styles from './CropDialog.module.css';

const ASPECT_STORAGE_KEY = 'ravifi.cropAspect';
const CORNERS: readonly Corner[] = ['nw', 'ne', 'sw', 'se'];

function rememberedAspect(): string {
  try {
    const stored = localStorage.getItem(ASPECT_STORAGE_KEY);
    if (stored !== null && ASPECT_CHOICES.some((choice) => choice.id === stored)) return stored;
  } catch {
    // Storage can be unavailable (private mode); the default shape is fine.
  }
  return 'free';
}

function rememberAspect(id: string): void {
  try {
    localStorage.setItem(ASPECT_STORAGE_KEY, id);
  } catch {
    // Not remembering is harmless.
  }
}

function ratioOf(id: string): number | null {
  return ASPECT_CHOICES.find((choice) => choice.id === id)?.ratio ?? null;
}

/** The box a shape starts with: the previous crop if it already has that shape, else the largest. */
function startingRect(previous: CropRect | null, aspectId: string, bounds: Size): CropRect {
  const ratio = ratioOf(aspectId);
  if (previous !== null) {
    if (ratio === null || Math.abs(previous.width / previous.height - ratio) < 0.01) return previous;
    return largestWithRatio(ratio, bounds, {
      x: previous.x + previous.width / 2,
      y: previous.y + previous.height / 2,
    });
  }
  return ratio === null ? fullRect(bounds) : largestWithRatio(ratio, bounds);
}

type Drag =
  | { mode: 'move'; startX: number; startY: number; rect: CropRect; scale: number }
  | { mode: 'corner'; corner: Corner; startX: number; startY: number; rect: CropRect; scale: number }
  | { mode: 'draw'; anchor: { x: number; y: number }; left: number; top: number; scale: number };

export interface CropDialogProps {
  open: boolean;
  /** The whole upright photo to show, and its size in the pixels a crop is measured in. */
  image: { url: string; width: number; height: number } | null;
  /** The crop already applied to this photo, so changing it starts from there. */
  previous: CropRect | null;
  busy?: boolean;
  onCancel(): void;
  /** `null` means the whole photo is kept. */
  onApply(crop: CropRect | null): void;
}

export function CropDialog({ open, image, previous, busy = false, onCancel, onApply }: CropDialogProps): ReactElement {
  const bounds: Size = image === null ? { width: 1, height: 1 } : { width: image.width, height: image.height };
  const [aspectId, setAspectId] = useState<string>(rememberedAspect);
  const [rect, setRect] = useState<CropRect>(() => startingRect(previous, aspectId, bounds));
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);

  // A new photo, or the dialog opening again, starts from that photo's crop.
  const imageKey = image === null ? '' : `${image.url} ${String(open)}`;
  useEffect(() => {
    if (image === null) return;
    setRect(startingRect(previous, aspectId, { width: image.width, height: image.height }));
    // Only when the photo or the open state changes: the shape and crop are read, not watched.
  }, [imageKey]);

  const ratio = ratioOf(aspectId);

  function chooseAspect(id: string): void {
    setAspectId(id);
    rememberAspect(id);
    const next = ratioOf(id);
    if (next !== null) {
      setRect(largestWithRatio(next, bounds, { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }));
    }
  }

  /** Source pixels per screen pixel, read when a drag starts. */
  function stageScale(): { scale: number; left: number; top: number } | null {
    const stage = stageRef.current;
    if (stage === null) return null;
    const box = stage.getBoundingClientRect();
    if (box.width === 0) return null;
    return { scale: bounds.width / box.width, left: box.left, top: box.top };
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>): void {
    if (busy || event.button !== 0) return;
    const measured = stageScale();
    if (measured === null) return;
    const target = event.target as HTMLElement;
    const handle = target.closest<HTMLElement>('[data-crop]')?.dataset.crop;
    const { scale, left, top } = measured;

    // While the box still covers the whole photo there is nothing to move, so a drag inside it
    // draws a new box instead.
    if (handle === 'move' && !isWholePhoto(rect, bounds)) {
      dragRef.current = { mode: 'move', startX: event.clientX, startY: event.clientY, rect, scale };
    } else if (handle === 'nw' || handle === 'ne' || handle === 'sw' || handle === 'se') {
      dragRef.current = { mode: 'corner', corner: handle, startX: event.clientX, startY: event.clientY, rect, scale };
    } else {
      dragRef.current = {
        mode: 'draw',
        anchor: { x: (event.clientX - left) * scale, y: (event.clientY - top) * scale },
        left,
        top,
        scale,
      };
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>): void {
    const drag = dragRef.current;
    if (drag === null) return;
    let next: CropRect;
    if (drag.mode === 'move') {
      next = moveRect(drag.rect, (event.clientX - drag.startX) * drag.scale, (event.clientY - drag.startY) * drag.scale, bounds);
    } else if (drag.mode === 'corner') {
      next = resizeFromCorner(
        drag.rect,
        drag.corner,
        (event.clientX - drag.startX) * drag.scale,
        (event.clientY - drag.startY) * drag.scale,
        ratio,
        bounds,
      );
    } else {
      const point = { x: (event.clientX - drag.left) * drag.scale, y: (event.clientY - drag.top) * drag.scale };
      // A tap is not a box: wait until the pointer has really travelled.
      if (Math.abs(point.x - drag.anchor.x) < minimumSide(bounds) / 2 && Math.abs(point.y - drag.anchor.y) < minimumSide(bounds) / 2) {
        return;
      }
      next = rectFromAnchor(drag.anchor, point, ratio, bounds);
    }
    if (next.width >= 1 && next.height >= 1) setRect(next);
  }

  function endDrag(event: PointerEvent<HTMLDivElement>): void {
    if (dragRef.current === null) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const step = Math.max(1, Math.round(Math.min(bounds.width, bounds.height) * 0.02));
    const deltas: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const delta = deltas[event.key];
    if (delta === undefined) return;
    event.preventDefault();
    const [dx, dy] = delta;
    if (event.shiftKey) {
      const next = resizeFromCorner(rect, 'se', dx, dy, ratio, bounds);
      if (next.width >= 1 && next.height >= 1) setRect(next);
    } else {
      setRect(moveRect(rect, dx, dy, bounds));
    }
  }

  const kept = roundRect(rect, bounds);
  const percent = (value: number, total: number): string => `${String((value / total) * 100)}%`;

  return (
    <Dialog
      open={open}
      onClose={onCancel}
      title="Crop photo"
      footer={
        <div className={styles.footer}>
          <Button
            variant="quiet"
            disabled={busy}
            onClick={() => {
              setRect(ratio === null ? fullRect(bounds) : largestWithRatio(ratio, bounds));
            }}
          >
            Reset
          </Button>
          <span className={styles.spacer} />
          <Button variant="quiet" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={busy}
            onClick={() => {
              onApply(isWholePhoto(rect, bounds) ? null : kept);
            }}
          >
            Use this crop
          </Button>
        </div>
      }
    >
      <div className={styles.content}>
        <div className={styles.shapes} role="group" aria-label="Shape">
          {ASPECT_CHOICES.map((choice) => (
            <Button
              key={choice.id}
              size="sm"
              variant="quiet"
              aria-pressed={aspectId === choice.id}
              disabled={busy}
              onClick={() => {
                chooseAspect(choice.id);
              }}
            >
              {choice.label}
            </Button>
          ))}
        </div>

        {image === null ? null : (
          <div
            ref={stageRef}
            className={styles.stage}
            style={{ '--crop-ratio': `${String(image.width)} / ${String(image.height)}` } as CSSProperties}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            <img className={styles.image} src={image.url} alt="The photo being cropped" draggable={false} />
            <div
              className={styles.box}
              data-crop="move"
              tabIndex={0}
              role="group"
              aria-label="Crop area. Arrow keys move it; Shift with an arrow key resizes it."
              onKeyDown={onKeyDown}
              style={{
                left: percent(rect.x, bounds.width),
                top: percent(rect.y, bounds.height),
                width: percent(rect.width, bounds.width),
                height: percent(rect.height, bounds.height),
              }}
            >
              <span className={styles.thirds} aria-hidden="true" />
              {CORNERS.map((corner) => (
                <span key={corner} className={styles.handle} data-crop={corner} data-corner={corner} aria-hidden="true" />
              ))}
            </div>
          </div>
        )}

        <p className={styles.size} role="status">
          Keeps {kept.width} × {kept.height} pixels
          {isWholePhoto(rect, bounds) ? ', the whole photo' : ''}.
        </p>
        <p className={styles.help}>Drag the box to move it, a corner to resize it, or across the photo for a new box.</p>
      </div>
    </Dialog>
  );
}
