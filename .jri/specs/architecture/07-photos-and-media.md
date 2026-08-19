---
summary: Canonical processed JPEG definition, client and server processing paths with sharp as the mandatory gate, filesystem storage and write protocol, per-request media authorization, and import/export byte handling.
---

# Photos and media

Requirements are in `functional/03-snapshots.md` § Photo selection and processing, `functional/07-import-export.md` § Photo references, and `functional/08-visual-design-and-theming.md` § Legibility and accessibility. What follows is the representation and plumbing, which must be identical for interactive uploads, imports, exports, and public views.

## Canonical processed representation

One stored representation per snapshot photo, used by timeline, detail, compare, charts pages, public profiles, and ZIP export:

| Property | Value |
| --- | --- |
| Container | JPEG (baseline, progressive encoding allowed) |
| Colour | sRGB, ICC profile stripped after conversion |
| Orientation | EXIF orientation applied to pixels; no orientation tag retained |
| Geometry | full frame, aspect ratio preserved, no crop |
| Bound | longest edge <= 1600 px, downscale only (never enlarge) |
| Quality | encoder quality 82 (`mozjpeg` on the server) |
| Metadata | all EXIF/XMP/GPS removed |

JPEG is forced by `functional/07-import-export.md` § Serialization rules, which fixes exported photo paths as `photos/<date>.jpg`; storing WebP would either break that path contract or require a second transcode on every export. The 1600 px bound and quality 82 are the tuning knobs: they are configuration constants in one module (`server/src/media/canonical.ts`, mirrored by `client/src/lib/photo.ts`), so revisiting them later is a constant change plus an optional re-encode script.

## Two processing paths, one result

1. **Interactive (client).** `lib/photo.ts` decodes with `createImageBitmap(file, { imageOrientation: 'from-image' })`, draws to a canvas bounded by the long-edge limit, and encodes JPEG at quality 0.92. The higher client quality exists because the server re-encodes; it keeps the double compression invisible. Failure to decode throws `PhotoProcessingError`, which the form renders as a photo-specific error and stays unsaved.
2. **Server (always).** `media/processor.ts` uses `sharp`: `.rotate()`, `.resize({ width: MAX, height: MAX, fit: 'inside', withoutEnlargement: true })`, `.jpeg({ quality: 82, mozjpeg: true })`, metadata stripped. Every byte stream that reaches the DB passes here, whether it came from the client or from a ZIP entry, so the canonical representation cannot be bypassed by a crafted upload.

Decode acceptance on the server is `sharp`-decodable still JPEG, PNG, or WebP; animated inputs are read as their first frame, and anything else is rejected with `photo_unprocessable` (interactive) or a row-level photo issue (import).

The client path is an optimization of upload size and preview latency, not a security or correctness boundary.

## Storage

- Bytes on the local filesystem, never in SQLite: `$RAVIFI_DATA_DIR/photos/<xx>/<PHOTO_ULID>.jpg` with `xx` the first two id characters, keeping directories small.
- Write protocol: process to `tmp/photos/<ULID>.jpg`, `fsync`, `rename` into the final path, insert the `photos` row, commit. Deleting or replacing follows the commit-then-unlink order of `architecture/02-data-model.md`; the `photo-gc` job removes anything the process missed.
- `photos.sha256`, `width`, `height`, `byte_size` are recorded at write time; `width`/`height` let the client reserve aspect-ratio boxes so photos are never distorted or reflowed.
- Photo ids are immutable: replacing a photo creates a new id and a new URL, which is why media responses need no cache-busting query.

## Serving and authorization

Single endpoint `GET /api/photos/:photoId`, streamed by the Node process (`reply.send(createReadStream(...))`), with `ETag` from the sha256 and `Cache-Control: private, max-age=0, must-revalidate`.

Authorization order, evaluated per request so a visibility change takes effect on the next request (`functional/06-public-experience-and-pwa.md` § Profile privacy):

1. photo row exists, else `404`;
2. the requester's session owns `photos.account_id`, else
3. the owning account has `profile_public = 1` **and** the photo is referenced by a snapshot of that account's project, else `404`.

A `404` is returned for private, deleted, and unreferenced cases alike; no branch reveals which. Because responses are `private` and revalidated, no proxy or CDN layer may be introduced in front of `/api/photos` without revisiting this section.

## Import and export

- **Import** resolves a `photo_file` entry inside the archive, streams it to a temp file, checks the safe-relative-path rule before opening it, and runs the server processor; the resulting file is written and only linked to a snapshot when the import transaction commits (`architecture/08-import-export-pipeline.md`).
- **Export** streams the stored file bytes unchanged into the archive as `photos/<snapshot_date>.jpg`. No re-encode, so re-importing a Ravifi archive is a byte-identical restore, which is how "without a visible loss of comparison quality" is guaranteed rather than measured.
