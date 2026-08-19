/**
 * Filesystem plumbing for `spa/index.ts`: safe path resolution inside the client dist, content
 * types, and one file responder.
 *
 * No header *policy* is decided here — the caller passes the `Cache-Control` value it owes the
 * path, and the security headers come from `lib/security-headers.ts`, which stays the single
 * place they are decided (`architecture/10-security-and-privacy.md` § Response headers).
 */

import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import type { Stats } from 'node:fs';
import type { FastifyReply, FastifyRequest } from 'fastify';

/** Hashed bundles: the name changes when the bytes change, so they can be cached forever. */
export const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';
/** Files whose URL is stable and whose content is not: the shell, the worker, the manifest. */
export const NO_CACHE = 'no-cache';
/** Unhashed but rarely changing files, mainly icons. Short enough that a swap lands the same day. */
export const STATIC_CACHE_CONTROL = 'public, max-age=3600';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
};

export function contentTypeFor(path: string): string {
  return CONTENT_TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream';
}

/**
 * A path whose last segment carries an extension is a file request, not a client route. The
 * distinction matters: a missing bundle must 404 rather than fall through to the shell, or the
 * browser receives HTML where it expected JavaScript and fails somewhere far from the cause.
 *
 * Client routes are safe from this rule because no route segment contains a dot and usernames are
 * `[A-Za-z0-9_-]` only (`shared/src/validation` § USERNAME_PATTERN).
 */
export function looksLikeFileRequest(path: string): boolean {
  const lastSlash = path.lastIndexOf('/');
  return path.slice(lastSlash + 1).includes('.');
}

/**
 * Map a URL path onto a file inside `root`, or `null` when it escapes.
 *
 * Percent-encoding is decoded first, so `%2e%2e%2f` is caught by the same containment check as a
 * literal `../`; a NUL byte or an undecodable sequence is refused outright.
 */
export function resolveWithinRoot(root: string, urlPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;

  const rootPath = resolve(root);
  const candidate = resolve(rootPath, `.${decoded.startsWith('/') ? decoded : `/${decoded}`}`);
  if (candidate !== rootPath && !candidate.startsWith(rootPath + sep)) return null;
  return candidate;
}

/** `stat` narrowed to regular files; a directory or a missing path is simply "no file". */
export async function statFile(path: string): Promise<Stats | null> {
  try {
    const stats = await stat(path);
    return stats.isFile() ? stats : null;
  } catch {
    return null;
  }
}

/** Size and mtime identify a build output uniquely enough to revalidate against. */
function etagFor(stats: Stats): string {
  return `W/"${stats.size.toString(16)}-${Math.floor(stats.mtimeMs).toString(16)}"`;
}

function matchesEtag(header: string | string[] | undefined, etag: string): boolean {
  if (typeof header !== 'string') return false;
  const value = header.trim();
  if (value === '') return false;
  if (value === '*') return true;
  const bare = etag.replace(/^W\//, '');
  return value.split(',').some((candidate) => candidate.trim().replace(/^W\//, '') === bare);
}

/**
 * Stream one file with its caching headers, answering `304` when the client already has it.
 * The body is a stream: a client bundle is not held in memory just to be copied out again.
 */
export function sendFile(
  request: FastifyRequest,
  reply: FastifyReply,
  path: string,
  stats: Stats,
  cacheControl: string,
): FastifyReply {
  const etag = etagFor(stats);
  reply.header('Cache-Control', cacheControl).header('ETag', etag);

  if (matchesEtag(request.headers['if-none-match'], etag)) {
    return reply.status(304).send();
  }

  return reply
    .type(contentTypeFor(path))
    .header('Content-Length', String(stats.size))
    .send(createReadStream(path));
}

/** Non-API 404s are plain text: there is no error envelope outside `/api`. */
export function sendNotFound(reply: FastifyReply): FastifyReply {
  return reply
    .status(404)
    .header('Cache-Control', 'no-store')
    .type('text/plain; charset=utf-8')
    .send('Not Found');
}
