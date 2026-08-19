/**
 * Real binary fixtures: `sharp` is exercised by the tests, not stubbed
 * (`architecture/13-testing-strategy.md` § Layer 2).
 */

import sharp from 'sharp';
import yazl from 'yazl';

export interface ZipEntry {
  name: string;
  data: Buffer | string;
}

/** A small but genuinely decodable JPEG; the colour varies with the size so images differ. */
export async function fixtureJpeg(width = 640, height = 480): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: width % 256, g: height % 256, b: (width + height) % 256 },
    },
  })
    .jpeg({ quality: 85 })
    .toBuffer();
}

/** A real ZIP archive built with the same library the exporter uses. */
export function fixtureZip(entries: ZipEntry[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const zip = new yazl.ZipFile();
    for (const entry of entries) {
      const data = typeof entry.data === 'string' ? Buffer.from(entry.data, 'utf8') : entry.data;
      zip.addBuffer(data, entry.name);
    }
    const chunks: Buffer[] = [];
    zip.outputStream.on('data', (chunk: Buffer) => chunks.push(chunk));
    zip.outputStream.on('error', reject);
    zip.outputStream.on('end', () => resolve(Buffer.concat(chunks)));
    zip.end();
  });
}
