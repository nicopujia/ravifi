/**
 * The picture the Share button sends: the two chosen photos side by side, each with its side and
 * date under it, and how far apart they are.
 *
 * Only those two photos leave the app. Sharing a picture rather than a link means a private
 * journal stays private, and nobody who receives it can open the rest of the journal.
 *
 * The picture is drawn in the browser from the photos the page already shows, so it needs no
 * server and works the same for the owner and for a public viewer.
 */

import { daysApartLabel, formatCalendarDate } from '../../lib/format';
import type { PhotoSnapshot } from '../timeline/photoEntries';

/** Width of one photo column, in pixels. Two of them make a picture about 2 160 px wide. */
const COLUMN_WIDTH = 1080;
/** The thin line between the two photos, as on the page. */
const GAP = 4;
const PADDING = 48;
const ROLE_SIZE = 34;
const DATE_SIZE = 52;
const RANGE_SIZE = 34;
const LINE_GAP = 14;

const PAPER = '#ffffff';
const FRAME = '#f1f0ee';
const INK = '#1b1b1a';
const MUTED = '#6b6a66';

async function loadImage(url: string): Promise<ImageBitmap> {
  const response = await fetch(url, { credentials: 'same-origin' });
  if (!response.ok) throw new Error(`photo ${url} answered ${String(response.status)}`);
  return createImageBitmap(await response.blob());
}

/** Draws `image` as large as it fits inside the box, centred, never cropped. */
function drawContained(
  context: CanvasRenderingContext2D,
  image: ImageBitmap,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  const scale = Math.min(width / image.width, height / image.height);
  const drawnWidth = image.width * scale;
  const drawnHeight = image.height * scale;
  context.drawImage(
    image,
    x + (width - drawnWidth) / 2,
    y + (height - drawnHeight) / 2,
    drawnWidth,
    drawnHeight,
  );
}

function pageFont(): string {
  return getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';
}

/** The file name says what it is and which two dates it holds. */
export function comparisonFileName(earlier: PhotoSnapshot, later: PhotoSnapshot): string {
  return `ravifi-${earlier.date}-vs-${later.date}.jpg`;
}

export async function drawComparisonPicture(
  earlier: PhotoSnapshot,
  later: PhotoSnapshot,
): Promise<File> {
  const [left, right] = await Promise.all([
    loadImage(earlier.photo.url),
    loadImage(later.photo.url),
  ]);

  try {
    // Both frames take the shape of the taller photo, as on the page, so the two bodies are shown
    // at a comparable size and each photo is still whole.
    const tallest = Math.max(left.height / left.width, right.height / right.width);
    const frameHeight = Math.round(COLUMN_WIDTH * tallest);
    const captionHeight = PADDING + ROLE_SIZE + LINE_GAP + DATE_SIZE + PADDING;
    const footerHeight = RANGE_SIZE + PADDING;

    const canvas = document.createElement('canvas');
    canvas.width = COLUMN_WIDTH * 2 + GAP;
    canvas.height = frameHeight + captionHeight + footerHeight;
    const context = canvas.getContext('2d');
    if (context === null) throw new Error('this browser cannot draw pictures');

    context.fillStyle = PAPER;
    context.fillRect(0, 0, canvas.width, canvas.height);

    const font = pageFont();
    const sides = [
      { image: left, title: 'Earlier', snapshot: earlier, x: 0 },
      { image: right, title: 'Later', snapshot: later, x: COLUMN_WIDTH + GAP },
    ];

    for (const side of sides) {
      context.fillStyle = FRAME;
      context.fillRect(side.x, 0, COLUMN_WIDTH, frameHeight);
      drawContained(context, side.image, side.x, 0, COLUMN_WIDTH, frameHeight);

      context.textAlign = 'left';
      context.textBaseline = 'top';
      context.fillStyle = MUTED;
      context.font = `400 ${String(ROLE_SIZE)}px ${font}`;
      context.fillText(side.title, side.x + PADDING, frameHeight + PADDING);
      context.fillStyle = INK;
      context.font = `600 ${String(DATE_SIZE)}px ${font}`;
      context.fillText(
        formatCalendarDate(side.snapshot.date),
        side.x + PADDING,
        frameHeight + PADDING + ROLE_SIZE + LINE_GAP,
      );
    }

    context.textAlign = 'center';
    context.fillStyle = MUTED;
    context.font = `400 ${String(RANGE_SIZE)}px ${font}`;
    context.fillText(
      daysApartLabel(earlier.date, later.date),
      canvas.width / 2,
      frameHeight + captionHeight,
    );

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/jpeg', 0.9);
    });
    if (blob === null) throw new Error('this browser could not make the picture');
    return new File([blob], comparisonFileName(earlier, later), { type: 'image/jpeg' });
  } finally {
    left.close();
    right.close();
  }
}

/** True when this device can hand a picture to its share sheet (most phones, some computers). */
export function canShareFile(file: File): boolean {
  return typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
}

/** Saves the picture through the browser's ordinary download, for devices with no share sheet. */
export function downloadFile(file: File): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  // Revoked a minute later: some browsers read the address only after this function returns.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
}
