/**
 * SPA shell and static serving (`architecture/05-server-runtime.md` § SPA and static serving,
 * `architecture/10-security-and-privacy.md` § Response headers).
 *
 * The point of serving these from Node is that the header policy varies per path, so that is what
 * these tests assert: the three noindex layers of `functional/06-public-experience-and-pwa.md`,
 * the caching split between hashed and unhashed files, the refusal to answer a missing file with
 * HTML, and a CSP with no inline escape hatch.
 */

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ROBOTS_TAG } from '../src/lib/security-headers.js';
import { createTestApp, seedAccount, seedProject, type TestApp } from './helpers/index.js';

const SHELL_HTML =
  '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
  '<link rel="manifest" href="/manifest.webmanifest">' +
  '<link rel="stylesheet" href="/assets/app-abc123.css">' +
  '<script type="module" src="/assets/app-abc123.js"></script>' +
  '</head><body><div id="root"></div></body></html>';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const cleanup = cleanups.pop();
    if (cleanup) await cleanup();
  }
});

/** A stand-in for `client/dist`: the file names the Vite build actually emits. */
async function makeClientDist(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'ravifi-dist-'));
  cleanups.push(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'assets'), { recursive: true });
  await mkdir(join(dir, 'icons'), { recursive: true });
  await writeFile(join(dir, 'index.html'), SHELL_HTML);
  await writeFile(join(dir, 'assets', 'app-abc123.js'), 'export const ravifi = 1;\n');
  await writeFile(join(dir, 'assets', 'app-abc123.css'), ':root{color-scheme:light dark}\n');
  await writeFile(join(dir, 'sw.js'), 'self.addEventListener("install", () => {});\n');
  await writeFile(join(dir, 'manifest.webmanifest'), JSON.stringify({ name: 'Ravifi', scope: '/' }));
  await writeFile(join(dir, 'icons', 'icon-192.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  return dir;
}

async function makeApp(clientDist: string): Promise<TestApp> {
  const t = await createTestApp({ config: { clientDist } });
  cleanups.push(() => t.cleanup());
  return t;
}

async function appWithDist(): Promise<TestApp> {
  return makeApp(await makeClientDist());
}

describe('the SPA shell', () => {
  it('serves index.html for the root, a deep app route and an unknown client route', async () => {
    const t = await appWithDist();

    const paths = ['/', '/index.html', '/timeline', '/snapshots/2025-01-01/compare', '/no-such-route'];
    for (const path of paths) {
      const response = await t.app.inject({ method: 'GET', url: path });
      expect(response.statusCode, path).toBe(200);
      expect(response.headers['content-type'], path).toBe('text/html; charset=utf-8');
      expect(response.body, path).toBe(SHELL_HTML);
      expect(response.headers['cache-control'], path).toBe('no-cache');
    }
  });

  it('serves the shell with a query string and revalidates with an ETag', async () => {
    const t = await appWithDist();

    const first = await t.app.inject({ method: 'GET', url: '/timeline?snapshot=2025-01-01' });
    expect(first.statusCode).toBe(200);
    const etag = first.headers.etag;
    expect(etag).toBeTruthy();

    const second = await t.app.inject({
      method: 'GET',
      url: '/timeline?snapshot=2025-01-01',
      headers: { 'if-none-match': String(etag) },
    });
    expect(second.statusCode).toBe(304);
    expect(second.body).toBe('');
  });

  it('carries the full CSP with no inline escape hatch', async () => {
    const t = await appWithDist();

    const response = await t.app.inject({ method: 'GET', url: '/' });
    const csp = String(response.headers['content-security-policy']);

    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("style-src 'self'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("img-src 'self' blob: data:");
    // No inline script or style may be permitted anywhere in the policy.
    expect(csp).not.toContain('unsafe-inline');
    expect(csp).not.toContain('unsafe-eval');
    // And the baseline headers ride along with it.
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(response.headers['cross-origin-opener-policy']).toBe('same-origin');
  });
});

describe('the three noindex layers', () => {
  it('sets X-Robots-Tag on every /api response', async () => {
    const t = await appWithDist();
    const owner = await seedAccount(t, { username: 'nico', profilePublic: true });
    await seedProject(t, owner.id);

    const health = await t.app.inject({ method: 'GET', url: '/api/health' });
    const profile = await t.app.inject({ method: 'GET', url: '/api/public/profiles/nico' });

    expect(health.headers['x-robots-tag']).toBe(ROBOTS_TAG);
    expect(profile.headers['x-robots-tag']).toBe(ROBOTS_TAG);
  });

  it('sets X-Robots-Tag on the shell under /u/ and nowhere else', async () => {
    const t = await appWithDist();

    const profileShell = await t.app.inject({ method: 'GET', url: '/u/nico' });
    const deepProfileShell = await t.app.inject({ method: 'GET', url: '/u/nico/compare?a=1' });
    const appShell = await t.app.inject({ method: 'GET', url: '/timeline' });

    expect(profileShell.statusCode).toBe(200);
    expect(profileShell.headers['x-robots-tag']).toBe(ROBOTS_TAG);
    expect(deepProfileShell.headers['x-robots-tag']).toBe(ROBOTS_TAG);
    expect(appShell.headers['x-robots-tag']).toBeUndefined();
  });

  it('disallows the public-profile prefix in robots.txt', async () => {
    const t = await appWithDist();

    const response = await t.app.inject({ method: 'GET', url: '/robots.txt' });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('text/plain; charset=utf-8');
    expect(response.body).toContain('User-agent: *');
    expect(response.body).toContain('Disallow: /u/');
    expect(response.body).toContain('Disallow: /api/');
    // Public means shareable by link, not discoverable: nothing may advertise a listing.
    expect(response.body).not.toContain('Sitemap');
  });

  it('serves robots.txt from a string even when the client bundle is missing', async () => {
    const t = await makeApp(join(tmpdir(), 'ravifi-never-built-dist'));

    const response = await t.app.inject({ method: 'GET', url: '/robots.txt' });

    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('Disallow: /u/');
  });
});

describe('static files', () => {
  it('caches hashed bundles immutably and types them correctly', async () => {
    const t = await appWithDist();

    const script = await t.app.inject({ method: 'GET', url: '/assets/app-abc123.js' });
    const style = await t.app.inject({ method: 'GET', url: '/assets/app-abc123.css' });

    expect(script.statusCode).toBe(200);
    expect(script.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(script.headers['content-type']).toBe('text/javascript; charset=utf-8');
    expect(script.body).toContain('export const ravifi');
    expect(style.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(style.headers['content-type']).toBe('text/css; charset=utf-8');
  });

  it('serves the worker and the manifest with no-cache', async () => {
    const t = await appWithDist();

    const worker = await t.app.inject({ method: 'GET', url: '/sw.js' });
    const manifest = await t.app.inject({ method: 'GET', url: '/manifest.webmanifest' });

    expect(worker.statusCode).toBe(200);
    expect(worker.headers['cache-control']).toBe('no-cache');
    expect(worker.headers['content-type']).toBe('text/javascript; charset=utf-8');
    expect(manifest.statusCode).toBe(200);
    expect(manifest.headers['cache-control']).toBe('no-cache');
    expect(manifest.headers['content-type']).toBe('application/manifest+json');
  });

  it('serves icons directly with their real type', async () => {
    const t = await appWithDist();

    const icon = await t.app.inject({ method: 'GET', url: '/icons/icon-192.png' });

    expect(icon.statusCode).toBe(200);
    expect(icon.headers['content-type']).toBe('image/png');
  });

  it('404s a missing file instead of falling through to the shell', async () => {
    const t = await appWithDist();

    const missingBundle = await t.app.inject({ method: 'GET', url: '/assets/app-deadbee.js' });
    const missingIcon = await t.app.inject({ method: 'GET', url: '/icons/icon-64.png' });
    const missingWorker = await makeApp(join(tmpdir(), 'ravifi-never-built-dist')).then((bare) =>
      bare.app.inject({ method: 'GET', url: '/sw.js' }),
    );

    for (const response of [missingBundle, missingIcon, missingWorker]) {
      expect(response.statusCode).toBe(404);
      expect(response.headers['content-type']).toBe('text/plain; charset=utf-8');
      expect(response.body).not.toContain('<!doctype');
      expect(response.body).not.toContain('<div id="root">');
    }
  });

  it('refuses to escape the client dist, however the traversal is encoded', async () => {
    const t = await appWithDist();

    // Percent-encoded traversals reach the handler intact — the router does not decode them —
    // so containment is decided by `resolveWithinRoot`, not by the router.
    const encoded = [
      '/assets/..%2f..%2f..%2fetc%2fpasswd',
      '/assets/%2e%2e%2f%2e%2e%2fpackage.json',
      '/icons/..%2f..%2f..%2f..%2fpackage.json',
    ];
    for (const url of encoded) {
      const response = await t.app.inject({ method: 'GET', url });
      expect(response.statusCode, url).toBe(404);
      expect(response.body, url).not.toContain('root:');
      expect(response.body, url).not.toContain('"workspaces"');
    }

    // A literal `../` is collapsed by the router before the handler sees it, so this one arrives
    // as the client route `/etc/passwd` and gets the shell. Either way nothing outside the dist
    // is ever read.
    const literal = await t.app.inject({ method: 'GET', url: '/assets/../../../etc/passwd' });
    expect(literal.body).toBe(SHELL_HTML);
    expect(literal.body).not.toContain('root:');
  });
});

describe('the wildcard route', () => {
  it('leaves unmatched /api paths to the JSON error envelope', async () => {
    const t = await appWithDist();

    const response = await t.app.inject({ method: 'GET', url: '/api/not-a-real-endpoint' });

    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe('not_found');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['x-robots-tag']).toBe(ROBOTS_TAG);
  });

  it('degrades to 503 rather than crashing when the client bundle is not built', async () => {
    const t = await makeApp(join(tmpdir(), 'ravifi-never-built-dist'));

    const shell = await t.app.inject({ method: 'GET', url: '/timeline' });
    const health = await t.app.inject({ method: 'GET', url: '/api/health' });

    expect(shell.statusCode).toBe(503);
    expect(shell.headers['content-type']).toBe('text/plain; charset=utf-8');
    expect(shell.headers['cache-control']).toBe('no-store');
    // The API is unaffected by a missing client bundle.
    expect(health.statusCode).toBe(200);
  });
});
