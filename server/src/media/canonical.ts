/**
 * The canonical processed representation of `architecture/07-photos-and-media.md`
 * § Canonical processed representation.
 *
 * PURE CONSTANTS MODULE — no imports, no logic, no Node built-ins. `client/src/lib/photo.ts`
 * mirrors these values so both processing paths agree on the same geometry and quality; keeping
 * them here means revisiting the tuning is a constant change (plus an optional re-encode script)
 * rather than a hunt through two pipelines.
 */

/** Longest edge of a stored photo, in pixels. Downscale only: a smaller image is never enlarged. */
export const MAX_LONG_EDGE = 1600;

/** Server encoder quality for the stored JPEG (`mozjpeg` on the server). */
export const JPEG_QUALITY = 82;

/**
 * Client-side encoder quality, on the 0–1 canvas scale. Deliberately higher than
 * {@link JPEG_QUALITY}: the server re-encodes every upload, and the headroom keeps the double
 * compression invisible (`architecture/07` § Two processing paths, one result).
 */
export const CLIENT_JPEG_QUALITY = 0.92;

/** Stored container. Fixed by the `photos/<date>.jpg` export path of `functional/07`. */
export const CANONICAL_FORMAT = 'jpeg';

/** Stored media type, for `Content-Type` on `GET /api/photos/:photoId`. */
export const CANONICAL_MIME_TYPE = 'image/jpeg';

/** Filename extension of a stored photo, including the dot. */
export const CANONICAL_EXTENSION = '.jpg';

/**
 * Decode acceptance: still JPEG, PNG or WebP. Animated inputs in these formats are read as their
 * first frame; anything else is `photo_unprocessable`.
 */
export const ACCEPTED_INPUT_FORMATS = ['jpeg', 'png', 'webp'] as const;

export type AcceptedInputFormat = (typeof ACCEPTED_INPUT_FORMATS)[number];

/** The same acceptance set as media types, for the client's file picker and upload guard. */
export const ACCEPTED_INPUT_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
