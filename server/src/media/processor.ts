/**
 * The server-side image processor of `architecture/07-photos-and-media.md`
 * § Two processing paths, one result.
 *
 * EVERY byte stream that reaches the database passes through here — interactive uploads and ZIP
 * entries alike — so the canonical representation cannot be bypassed by a crafted upload. The
 * client pipeline is an upload-size and preview-latency optimisation, not a correctness or
 * security boundary.
 */

import sharp from 'sharp';
import { PhotoUnprocessableError } from '../lib/errors.js';
import { sha256 } from '../lib/crypto.js';
import type { ProcessedImage } from '../types.js';
import { ACCEPTED_INPUT_FORMATS, JPEG_QUALITY, MAX_LONG_EDGE } from './canonical.js';

/**
 * `'error'` tolerates the warning-level quirks that phone JPEGs routinely carry while still
 * refusing input whose pixel data cannot be decoded. Invalid metadata always aborts.
 */
const FAIL_ON = 'error';

/**
 * libvips' default decompression-bomb guard (~268 megapixels). Named here so the limit is visible
 * next to the rest of the acceptance policy.
 */
const MAX_INPUT_PIXELS = 268_402_689;

const ACCEPTED: readonly string[] = ACCEPTED_INPUT_FORMATS;

/** Every rejection reaching a route or the importer is the same code, with a reason for the log. */
function unprocessable(reason: string): PhotoUnprocessableError {
  return new PhotoUnprocessableError({
    message: `That image could not be processed (${reason}).`,
    details: { reason },
  });
}

/**
 * Decode, apply EXIF orientation to the pixels, bound the long edge, re-encode as the canonical
 * JPEG with every scrap of metadata dropped.
 *
 * - `.rotate()` with no angle bakes the EXIF orientation in, so no orientation tag is needed (or
 *   kept) on the way out.
 * - `fit: 'inside'` preserves the aspect ratio and never crops; `withoutEnlargement` makes the
 *   bound a downscale-only rule.
 * - `toColourspace('srgb')` lands CMYK/greyscale/wide-gamut input in sRGB; sharp has already run
 *   the ICC transform from any embedded profile by then, and no `keepMetadata`/`withIccProfile`
 *   call is made, so the output carries no EXIF, XMP, IPTC, GPS or ICC payload.
 *
 * @throws PhotoUnprocessableError for anything sharp cannot decode as a still JPEG, PNG or WebP.
 */
export async function processImage(input: Buffer): Promise<ProcessedImage> {
  if (input.byteLength === 0) throw unprocessable('empty input');

  // `pages: 1` (the default, stated for the record) reads an animated input as its first frame.
  const pipeline = sharp(input, {
    failOn: FAIL_ON,
    limitInputPixels: MAX_INPUT_PIXELS,
    pages: 1,
    animated: false,
  });

  let format: string | undefined;
  try {
    format = (await pipeline.metadata()).format;
  } catch {
    throw unprocessable('undecodable input');
  }
  if (format === undefined || !ACCEPTED.includes(format)) {
    throw unprocessable(`unsupported format: ${format ?? 'unknown'}`);
  }

  let data: Buffer;
  let info: sharp.OutputInfo;
  try {
    const result = await pipeline
      .rotate()
      .resize({
        width: MAX_LONG_EDGE,
        height: MAX_LONG_EDGE,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .toColourspace('srgb')
      .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    data = result.data;
    info = result.info;
  } catch {
    throw unprocessable('decode or encode failed');
  }

  if (data.byteLength === 0 || info.width <= 0 || info.height <= 0) {
    throw unprocessable('empty output');
  }

  return {
    data,
    width: info.width,
    height: info.height,
    byteSize: data.byteLength,
    sha256: sha256(data),
  };
}
