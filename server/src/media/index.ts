/**
 * Image processing and the photo file store (`architecture/07-photos-and-media.md`), composed
 * into the `MediaService` the container injects.
 */

import { photoPath } from '../lib/paths.js';
import type { Deps, MediaService, ProcessedImage } from '../types.js';
import { processImage } from './processor.js';
import { photoExists, photoReadStream, unlinkPhoto, writePhoto } from './store.js';

export function createMediaService(deps: Deps): MediaService {
  const { config } = deps;
  return {
    process(input: Buffer): Promise<ProcessedImage> {
      return processImage(input);
    },
    writeToStore(photoId: string, image: ProcessedImage): Promise<void> {
      return writePhoto(config, photoId, image);
    },
    pathFor(photoId: string): string {
      return photoPath(config, photoId);
    },
    readStream(photoId: string): NodeJS.ReadableStream {
      return photoReadStream(config, photoId);
    },
    exists(photoId: string): Promise<boolean> {
      return photoExists(config, photoId);
    },
    unlink(photoId: string): Promise<void> {
      return unlinkPhoto(config, photoId);
    },
  };
}

export {
  ACCEPTED_INPUT_FORMATS,
  ACCEPTED_INPUT_MIME_TYPES,
  CANONICAL_EXTENSION,
  CANONICAL_FORMAT,
  CANONICAL_MIME_TYPE,
  CLIENT_JPEG_QUALITY,
  JPEG_QUALITY,
  MAX_LONG_EDGE,
  type AcceptedInputFormat,
} from './canonical.js';
export { processImage } from './processor.js';
export {
  listStoredPhotos,
  photoExists,
  photoReadStream,
  sweepOrphans,
  unlinkPhoto,
  writePhoto,
  type StoredPhotoFile,
  type SweepOrphansOptions,
} from './store.js';
