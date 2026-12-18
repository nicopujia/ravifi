/**
 * The client half of the canonical image pipeline
 * (`architecture/07-photos-and-media.md` § Two processing paths, one result).
 *
 * It mirrors `server/src/media/canonical.ts` exactly: decode with the file's own orientation
 * applied, bound the long edge at {@link MAX_LONG_EDGE} without ever enlarging, and encode JPEG at
 * {@link CLIENT_JPEG_QUALITY} — higher than the server's quality because the server re-encodes
 * every upload, and that headroom is what keeps the double compression invisible.
 *
 * This path is an optimisation of upload size and preview latency, not a security boundary: the
 * server processes every byte again regardless.
 *
 * UI code receives a {@link SelectedPhoto} or a {@link PhotoProcessingError} and never touches a
 * canvas. A file the browser cannot decode — HEIC on a browser without HEIC support, a truncated
 * download, a renamed non-image — raises the error instead of producing a blank frame.
 */

/** Longest edge of a processed photo, in pixels. Mirrors `MAX_LONG_EDGE` on the server. */
export const MAX_LONG_EDGE = 1600;

/** Canvas-scale encoder quality. Mirrors `CLIENT_JPEG_QUALITY` on the server. */
export const CLIENT_JPEG_QUALITY = 0.92;

/** Stored media type. Mirrors `CANONICAL_MIME_TYPE` on the server. */
export const CANONICAL_MIME_TYPE = 'image/jpeg';

/** The `accept` attribute of the photo input, mirroring the server's decode acceptance. */
export const ACCEPTED_INPUT_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export const PHOTO_INPUT_ACCEPT = 'image/*';

export interface SelectedPhoto {
  /** The processed JPEG, ready to be appended to the multipart save. */
  blob: Blob;
  /** Object URL for the preview. Release it with {@link releaseSelectedPhoto}. */
  previewUrl: string;
  /** Processed pixel dimensions — the aspect-ratio box the preview reserves. */
  width: number;
  height: number;
  /** The name of the file the user chose, for the "replace photo" affordance. */
  sourceName: string;
  /** The file this was made from, kept so a crop can be changed without losing quality. */
  original: File;
  /** The part of the upright original that was kept, or `null` for the whole photo. */
  crop: PhotoCrop | null;
}

/** A rectangle in the pixels of the upright original photo. */
export interface PhotoCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A file the browser could not decode, or could not re-encode. The form stays unsaved. */
export class PhotoProcessingError extends Error {
  constructor(message = 'That image could not be processed.', options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'PhotoProcessingError';
  }
}

/** Downscale-only geometry: a smaller source keeps its own size. */
export function targetDimensions(
  width: number,
  height: number,
): { width: number; height: number } {
  const longEdge = Math.max(width, height);
  if (longEdge <= MAX_LONG_EDGE) return { width, height };
  const scale = MAX_LONG_EDGE / longEdge;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

async function decode(file: File): Promise<ImageBitmap> {
  if (typeof createImageBitmap !== 'function') {
    throw new PhotoProcessingError('This browser cannot read images in the page.');
  }
  try {
    // `from-image` applies the EXIF orientation, so the frame is upright before it is drawn and
    // the stored pixels need no orientation metadata of their own.
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (error) {
    throw new PhotoProcessingError(
      'That image could not be read. Choose a JPEG, PNG or WebP photo.',
      { cause: error },
    );
  }
}

async function encode(canvas: HTMLCanvasElement): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, CANONICAL_MIME_TYPE, CLIENT_JPEG_QUALITY);
  });
  if (!blob) throw new PhotoProcessingError('That image could not be saved as a JPEG.');
  return blob;
}

/**
 * A plain `<canvas>` rather than an `OffscreenCanvas`: this runs on the main thread inside the
 * snapshot form either way, so the only thing a worker canvas would add is a second code path.
 */
function createCanvas(width: number, height: number): HTMLCanvasElement {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return element;
}

/**
 * Decodes, downscales and re-encodes a chosen file into the canonical representation.
 *
 * @throws PhotoProcessingError when the file cannot be decoded or the canvas cannot encode it.
 */
export async function processSelectedFile(
  file: File,
  crop: PhotoCrop | null = null,
): Promise<SelectedPhoto> {
  const bitmap = await decode(file);

  try {
    if (bitmap.width < 1 || bitmap.height < 1) {
      throw new PhotoProcessingError('That image has no pixels to store.');
    }

    // The kept part, in upright pixels; the whole photo when nothing is cropped.
    const region = crop ?? { x: 0, y: 0, width: bitmap.width, height: bitmap.height };
    if (
      region.width < 1 ||
      region.height < 1 ||
      region.x < 0 ||
      region.y < 0 ||
      region.x + region.width > bitmap.width ||
      region.y + region.height > bitmap.height
    ) {
      throw new PhotoProcessingError('That crop falls outside the photo. Try cropping again.');
    }

    const size = targetDimensions(region.width, region.height);
    const canvas = createCanvas(size.width, size.height);
    const context = canvas.getContext('2d');
    if (!context) {
      throw new PhotoProcessingError('This browser could not open a canvas to process the photo.');
    }

    // JPEG has no alpha; a transparent source would otherwise composite against black.
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, size.width, size.height);
    context.drawImage(
      bitmap,
      region.x,
      region.y,
      region.width,
      region.height,
      0,
      0,
      size.width,
      size.height,
    );

    const blob = await encode(canvas);
    if (blob.size === 0) throw new PhotoProcessingError('That image produced an empty file.');

    return {
      blob,
      previewUrl: URL.createObjectURL(blob),
      width: size.width,
      height: size.height,
      sourceName: file.name,
      original: file,
      crop,
    };
  } catch (error) {
    if (error instanceof PhotoProcessingError) throw error;
    throw new PhotoProcessingError(undefined, { cause: error });
  } finally {
    bitmap.close();
  }
}

/**
 * The whole upright photo, for the crop view to show, with its size in the same pixels a
 * {@link PhotoCrop} is measured in. Release `url` with `URL.revokeObjectURL` when done.
 */
export async function loadForCropping(
  file: File,
): Promise<{ url: string; width: number; height: number }> {
  const bitmap = await decode(file);
  try {
    // Shown no larger than a stored photo; the crop itself is always cut from the full original.
    const size = targetDimensions(bitmap.width, bitmap.height);
    const canvas = createCanvas(size.width, size.height);
    const context = canvas.getContext('2d');
    if (!context) {
      throw new PhotoProcessingError('This browser could not open a canvas to show the photo.');
    }
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, size.width, size.height);
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    const blob = await encode(canvas);
    return { url: URL.createObjectURL(blob), width: bitmap.width, height: bitmap.height };
  } finally {
    bitmap.close();
  }
}

/** The stored photo as a file, so it can be cropped like a newly chosen one. */
export async function fetchStoredPhoto(url: string): Promise<File> {
  let response: Response;
  try {
    response = await fetch(url, { credentials: 'same-origin' });
  } catch (error) {
    throw new PhotoProcessingError('The stored photo could not be loaded. Check your connection.', {
      cause: error,
    });
  }
  if (!response.ok) {
    throw new PhotoProcessingError('The stored photo could not be loaded. Try again.');
  }
  const blob = await response.blob();
  return new File([blob], 'the stored photo', { type: blob.type || CANONICAL_MIME_TYPE });
}

/** Revokes the preview URL. Call it when replacing a selection and when the form unmounts. */
export function releaseSelectedPhoto(photo: SelectedPhoto): void {
  URL.revokeObjectURL(photo.previewUrl);
}
