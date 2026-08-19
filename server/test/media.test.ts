/**
 * The canonical processed representation and the photo write protocol of
 * `architecture/07-photos-and-media.md`.
 *
 * Every fixture is a REAL image produced by `sharp`: the point of these tests is that the bytes
 * that reach the store are the canonical ones, which a stubbed processor could not show.
 */

import { createHash } from 'node:crypto';
import { readFile, stat, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { JPEG_QUALITY, MAX_LONG_EDGE } from '../src/media/canonical.js';
import { processImage } from '../src/media/processor.js';
import { listStoredPhotos, sweepOrphans } from '../src/media/store.js';
import { PhotoUnprocessableError } from '../src/lib/errors.js';
import { ensurePhotoDir, photoPath, tmpPhotoPath } from '../src/lib/paths.js';
import { createTestApp, type TestApp } from './helpers/index.js';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const cleanup = cleanups.pop();
    if (cleanup) await cleanup();
  }
});

async function makeApp(): Promise<TestApp> {
  const t = await createTestApp();
  cleanups.push(() => t.cleanup());
  return t;
}

/** A solid-colour source image in the requested format; nothing here is a stub. */
function source(width: number, height: number): sharp.Sharp {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: width % 256, g: height % 256, b: (width + height) % 256 },
    },
  });
}

function hashOf(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

async function fileExists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}

describe('canonical constants', () => {
  it('pin the single place the tuning knobs live', () => {
    expect(MAX_LONG_EDGE).toBe(1600);
    expect(JPEG_QUALITY).toBe(82);
  });
});

describe('processImage geometry', () => {
  it('bounds the long edge at 1600 and preserves the aspect ratio', async () => {
    const input = await source(3000, 2000).jpeg().toBuffer();

    const processed = await processImage(input);

    expect(processed.width).toBe(MAX_LONG_EDGE);
    expect(processed.height).toBe(Math.round((2000 * MAX_LONG_EDGE) / 3000));
    // 3:2 in, 3:2 out, to within the one pixel that rounding can cost.
    expect(processed.width / processed.height).toBeCloseTo(3000 / 2000, 2);

    const meta = await sharp(processed.data).metadata();
    expect(meta.width).toBe(processed.width);
    expect(meta.height).toBe(processed.height);
  });

  it('bounds a portrait image on its own long edge', async () => {
    const processed = await processImage(await source(1200, 2400).jpeg().toBuffer());

    expect(processed.height).toBe(MAX_LONG_EDGE);
    expect(processed.width).toBe(800);
  });

  it('never enlarges a smaller source', async () => {
    const processed = await processImage(await source(400, 300).jpeg().toBuffer());

    expect(processed.width).toBe(400);
    expect(processed.height).toBe(300);
  });
});

describe('processImage metadata', () => {
  it('applies EXIF orientation 6 to the pixels and keeps no orientation tag', async () => {
    const input = await source(800, 400).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const inputMeta = await sharp(input).metadata();
    expect(inputMeta.orientation).toBe(6);
    expect(inputMeta.width).toBe(800);
    expect(inputMeta.height).toBe(400);

    const processed = await processImage(input);

    // Orientation 6 is a quarter turn: the stored pixels are portrait, with no tag left to apply.
    expect(processed.width).toBe(400);
    expect(processed.height).toBe(800);
    const meta = await sharp(processed.data).metadata();
    expect(meta.orientation === undefined || meta.orientation === 1).toBe(true);
    expect(meta.exif).toBeUndefined();
  });

  it('strips EXIF, GPS, XMP and ICC payloads present on the input', async () => {
    const input = await source(900, 600)
      .jpeg()
      .withExif({
        IFD0: { Copyright: 'ravifi-exif-marker', Software: 'ravifi-test' },
        IFD3: {
          GPSLatitudeRef: 'N',
          GPSLatitude: '51/1 30/1 0/1',
          GPSLongitudeRef: 'W',
          GPSLongitude: '0/1 7/1 0/1',
        },
      })
      .toBuffer();
    const inputMeta = await sharp(input).metadata();
    expect(inputMeta.exif).toBeDefined();
    expect(input.toString('latin1')).toContain('ravifi-exif-marker');

    const processed = await processImage(input);

    const meta = await sharp(processed.data).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
    expect(meta.icc).toBeUndefined();
    expect(meta.iptc).toBeUndefined();
    expect(processed.data.toString('latin1')).not.toContain('ravifi-exif-marker');
    expect(processed.data.toString('latin1')).not.toContain('GPS');
  });
});

describe('processImage acceptance', () => {
  it('turns a PNG into the canonical JPEG', async () => {
    const processed = await processImage(await source(500, 250).png().toBuffer());

    expect((await sharp(processed.data).metadata()).format).toBe('jpeg');
    expect(processed.width).toBe(500);
    expect(processed.height).toBe(250);
  });

  it('turns a WebP into the canonical JPEG', async () => {
    const processed = await processImage(await source(640, 480).webp().toBuffer());

    expect((await sharp(processed.data).metadata()).format).toBe('jpeg');
    expect(processed.width).toBe(640);
    expect(processed.height).toBe(480);
  });

  it('rejects a buffer that is not an image', async () => {
    const error = await processImage(Buffer.from('this is definitely not an image')).catch(
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(PhotoUnprocessableError);
    expect((error as PhotoUnprocessableError).code).toBe('photo_unprocessable');
  });

  it('rejects an empty buffer', async () => {
    await expect(processImage(Buffer.alloc(0))).rejects.toBeInstanceOf(PhotoUnprocessableError);
  });

  it('rejects a decodable image outside the accepted formats', async () => {
    const tiff = await source(300, 200).tiff().toBuffer();

    await expect(processImage(tiff)).rejects.toBeInstanceOf(PhotoUnprocessableError);
  });
});

describe('processImage result', () => {
  it('reports the sha256 and byte size of the bytes it returns', async () => {
    const processed = await processImage(await source(1000, 800).jpeg().toBuffer());

    expect(processed.byteSize).toBe(processed.data.byteLength);
    expect(processed.sha256).toBe(hashOf(processed.data));
    expect(processed.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('is deterministic for the same input bytes', async () => {
    const input = await source(1000, 800).jpeg().toBuffer();

    const first = await processImage(input);
    const second = await processImage(input);

    expect(second.sha256).toBe(first.sha256);
  });
});

describe('write protocol', () => {
  it('lands the file at the sharded path with the reported bytes', async () => {
    const t = await makeApp();
    const photoId = t.deps.ids.ulid();
    const processed = await t.deps.media.process(await source(2400, 1600).jpeg().toBuffer());

    await t.deps.media.writeToStore(photoId, processed);

    const expected = join(t.dataDir, 'photos', photoId.slice(0, 2), `${photoId}.jpg`);
    expect(t.deps.media.pathFor(photoId)).toBe(expected);
    expect(expected).toBe(photoPath(t.deps.config, photoId));

    const onDisk = await readFile(expected);
    expect(onDisk.byteLength).toBe(processed.byteSize);
    expect((await stat(expected)).size).toBe(processed.byteSize);
    expect(hashOf(onDisk)).toBe(processed.sha256);
    expect(onDisk.equals(processed.data)).toBe(true);

    // The staging file is renamed, not copied: nothing is left behind in tmp/photos.
    expect(await fileExists(tmpPhotoPath(t.deps.config, photoId))).toBe(false);
    expect(await t.deps.media.exists(photoId)).toBe(true);
  });

  it('reports a missing photo as absent and unlinks idempotently', async () => {
    const t = await makeApp();
    const photoId = t.deps.ids.ulid();

    expect(await t.deps.media.exists(photoId)).toBe(false);
    await expect(t.deps.media.unlink(photoId)).resolves.toBeUndefined();

    const processed = await t.deps.media.process(await source(320, 240).jpeg().toBuffer());
    await t.deps.media.writeToStore(photoId, processed);
    expect(await t.deps.media.exists(photoId)).toBe(true);

    await t.deps.media.unlink(photoId);
    expect(await t.deps.media.exists(photoId)).toBe(false);
    // Deletion is commit-then-unlink, so a second pass must not turn into an error.
    await expect(t.deps.media.unlink(photoId)).resolves.toBeUndefined();
  });

  it('streams back exactly the stored bytes', async () => {
    const t = await makeApp();
    const photoId = t.deps.ids.ulid();
    const processed = await t.deps.media.process(await source(800, 600).jpeg().toBuffer());
    await t.deps.media.writeToStore(photoId, processed);

    const chunks: Buffer[] = [];
    const stream = t.deps.media.readStream(photoId);
    await new Promise<void>((resolve, reject) => {
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.on('end', resolve);
      stream.on('error', reject);
    });

    expect(hashOf(Buffer.concat(chunks))).toBe(processed.sha256);
  });
});

describe('sweepOrphans', () => {
  it('unlinks aged files with no photos row and spares rows and recent writes', async () => {
    const t = await makeApp();
    const processed = await t.deps.media.process(await source(200, 150).jpeg().toBuffer());
    const kept = t.deps.ids.ulid();
    const orphan = t.deps.ids.ulid();
    const inFlight = t.deps.ids.ulid();
    for (const id of [kept, orphan, inFlight]) {
      await t.deps.media.writeToStore(id, processed);
    }
    const old = new Date(t.clock.now().getTime() - 4 * 60 * 60_000);
    await utimes(photoPath(t.deps.config, orphan), old, old);
    await utimes(photoPath(t.deps.config, kept), old, old);

    const removed = await sweepOrphans(t.deps.config, {
      hasPhotoRow: (photoId) => photoId === kept,
      modifiedBefore: new Date(t.clock.now().getTime() - 60 * 60_000),
    });

    expect(removed).toEqual([orphan]);
    expect(await t.deps.media.exists(orphan)).toBe(false);
    expect(await t.deps.media.exists(kept)).toBe(true);
    // Written inside the grace window: it may be an in-flight write whose row is not inserted yet.
    expect(await t.deps.media.exists(inFlight)).toBe(true);
  });

  it('lists stored photos by id and ignores non-photo entries', async () => {
    const t = await makeApp();
    const photoId = t.deps.ids.ulid();
    await t.deps.media.writeToStore(
      photoId,
      await t.deps.media.process(await source(120, 120).jpeg().toBuffer()),
    );
    await ensurePhotoDir(t.deps.config, photoId);
    await writeFile(join(t.dataDir, 'photos', photoId.slice(0, 2), 'notes.txt'), 'ignore me');

    const stored = await listStoredPhotos(t.deps.config);

    expect(stored.map((entry) => entry.photoId)).toEqual([photoId]);
  });
});
