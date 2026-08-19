/**
 * The Ravifi service worker (`architecture/06-client-architecture.md` § PWA shell,
 * `architecture/09-reminders-and-push.md` § Service worker).
 *
 * It does exactly four things, and deliberately nothing else:
 *
 * 1. **Precaches the app shell.** The build injects its manifest at `self.__WB_MANIFEST`; those
 *    files — `index.html`, the hashed JS and CSS, the icons and the web manifest — are the only
 *    things ever stored. The cache is named after a fingerprint of that manifest, so a new release
 *    fills a new cache and the old one is deleted on activation: an update is atomic, never a mix
 *    of two builds.
 * 2. **Never caches data.** `/api/*`, which includes `/api/photos/*`, is network-only and is not
 *    even inspected here. Ravifi is online-backed: showing a stale measurement as if it were
 *    current is the one thing the offline rules forbid
 *    (`functional/06-public-experience-and-pwa.md` § Connectivity and offline state).
 * 3. **Serves the shell to navigations when the network fails**, so an installed app opens offline
 *    and the client can say so in its own words instead of showing a browser error page.
 * 4. **Shows milestone notifications and handles their activation.**
 *
 * It is written against the platform rather than a caching library, so the whole policy is visible
 * in this file and the client workspace carries no dependency it does not declare.
 */

export {};

interface PrecacheEntry {
  url: string;
  revision?: string | null;
}

/**
 * `self.__WB_MANIFEST` is replaced at build time by `injectManifest`; the literal reference must
 * survive bundling, which is why the global is redeclared here rather than aliased.
 */
declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: PrecacheEntry[] };

const MANIFEST: PrecacheEntry[] = self.__WB_MANIFEST;

const CACHE_PREFIX = 'ravifi-precache-';

/** The document every client route is served from, and the offline fallback for navigations. */
const SHELL_URL = new URL('index.html', self.location.href).href;

/** Where a notification goes when its payload does not say. */
const DEFAULT_NOTIFICATION_URL = '/timeline';

const NOTIFICATION_ICON = '/icons/icon-192.png';

/* ------------------------------------------------------------------ *
 * Precache
 * ------------------------------------------------------------------ */

/**
 * A stable, order-independent name for one build's file set. Any change to a URL or a revision
 * changes the cache name, which is what makes activation delete the previous build wholesale.
 */
function fingerprint(entries: PrecacheEntry[]): string {
  const source = entries
    .map((entry) => `${entry.url}@${entry.revision ?? ''}`)
    .sort()
    .join('|');
  let hash = 0x811c9dc5;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16);
}

const CACHE_NAME = `${CACHE_PREFIX}${fingerprint(MANIFEST)}`;

const PRECACHE_URLS: string[] = [
  ...new Set([SHELL_URL, ...MANIFEST.map((entry) => new URL(entry.url, self.location.href).href)]),
];

async function precache(): Promise<void> {
  const cache = await caches.open(CACHE_NAME);

  const results = await Promise.allSettled(
    PRECACHE_URLS.map(async (url) => {
      // `cache: 'reload'` keeps a stale HTTP-cache entry from being precached as this build's copy.
      const response = await fetch(new Request(url, { cache: 'reload', credentials: 'same-origin' }));
      if (!response.ok) throw new Error(`Precache request for ${url} answered ${String(response.status)}.`);
      await cache.put(url, response);
      return url;
    }),
  );

  // One missing asset must not stop the worker from installing — it would leave the app with no
  // worker at all. The shell is the exception: without it there is no offline story to tell.
  const shellIndex = PRECACHE_URLS.indexOf(SHELL_URL);
  const shellResult = results[shellIndex];
  if (shellResult === undefined || shellResult.status === 'rejected') {
    throw new Error('The app shell could not be precached.');
  }
}

async function dropOtherCaches(): Promise<void> {
  const names = await caches.keys();
  await Promise.all(
    names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME).map((name) => caches.delete(name)),
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      await dropOtherCaches();
      await self.clients.claim();
    })(),
  );
});

/**
 * `registerType: 'prompt'` means a new worker waits instead of replacing a running tab. This is
 * how the page tells it to take over once the person (or the next launch) allows it.
 */
self.addEventListener('message', (event) => {
  const data: unknown = event.data;
  if (typeof data === 'object' && data !== null && (data as { type?: unknown }).type === 'SKIP_WAITING') {
    void self.skipWaiting();
  }
});

/* ------------------------------------------------------------------ *
 * Fetch
 * ------------------------------------------------------------------ */

function isApiRequest(url: URL): boolean {
  return url.pathname === '/api' || url.pathname.startsWith('/api/');
}

async function cacheFirst(request: Request, url: string): Promise<Response> {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(url);
  if (cached) return cached;
  return fetch(request);
}

async function navigateOrShell(request: Request): Promise<Response> {
  try {
    return await fetch(request);
  } catch (error) {
    const cache = await caches.open(CACHE_NAME);
    const shell = await cache.match(SHELL_URL);
    if (shell) return shell;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Network only, and not stored under any condition: account data, public-profile data and photos
  // all live here.
  if (isApiRequest(url)) return;

  if (request.mode === 'navigate') {
    event.respondWith(navigateOrShell(request));
    return;
  }

  if (PRECACHE_URLS.includes(url.href)) {
    event.respondWith(cacheFirst(request, url.href));
  }
});

/* ------------------------------------------------------------------ *
 * Push
 * ------------------------------------------------------------------ */

interface MilestonePayload {
  milestoneDay: number;
  url: string;
  tag: string;
}

/**
 * Reads the payload of `server/src/push/payload.ts`. Anything else — no data, non-JSON, a missing
 * field, an off-origin URL — is ignored rather than guessed at: an empty or wrong notification is
 * worse than none.
 */
function readPayload(data: PushMessageData | null): MilestonePayload | null {
  if (data === null) return null;

  let parsed: unknown;
  try {
    parsed = data.json();
  } catch {
    return null;
  }

  if (typeof parsed !== 'object' || parsed === null) return null;
  const candidate = parsed as Record<string, unknown>;

  if (candidate['type'] !== 'milestone') return null;

  const milestoneDay = candidate['milestoneDay'];
  const url = candidate['url'];
  const tag = candidate['tag'];

  if (typeof milestoneDay !== 'number' || !Number.isInteger(milestoneDay) || milestoneDay <= 0) return null;
  // Only an in-app path may be opened; an absolute URL from a push message is never followed.
  if (typeof url !== 'string' || !url.startsWith('/') || url.startsWith('//')) return null;
  if (typeof tag !== 'string' || tag === '') return null;

  return { milestoneDay, url, tag };
}

self.addEventListener('push', (event) => {
  const payload = readPayload(event.data);
  if (payload === null) return;

  const day = String(payload.milestoneDay);
  event.waitUntil(
    self.registration.showNotification(`Ravifi — day ${day}`, {
      body: `Today is day ${day} of your project. It is a measurement day whenever you are ready.`,
      // One tag per milestone, so a re-delivery replaces the notification instead of stacking one.
      tag: payload.tag,
      data: { url: payload.url },
      icon: NOTIFICATION_ICON,
      badge: NOTIFICATION_ICON,
    }),
  );
});

/* ------------------------------------------------------------------ *
 * Notification activation
 * ------------------------------------------------------------------ */

function targetUrl(notification: Notification): string {
  const data: unknown = notification.data;
  const raw =
    typeof data === 'object' && data !== null && typeof (data as { url?: unknown }).url === 'string'
      ? (data as { url: string }).url
      : DEFAULT_NOTIFICATION_URL;
  const resolved = new URL(raw, self.location.origin);
  // Same-origin or nothing: a notification never navigates a client off the app.
  if (resolved.origin !== self.location.origin) return new URL(DEFAULT_NOTIFICATION_URL, self.location.origin).href;
  return resolved.href;
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = targetUrl(event.notification);

  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });

      for (const client of clients) {
        if (new URL(client.url).origin !== self.location.origin) continue;
        // An already-open Ravifi is reused and taken to the milestone date, so activating a
        // reminder never leaves two copies of the app open.
        await client.focus();
        if ('navigate' in client) await client.navigate(url);
        return;
      }

      await self.clients.openWindow(url);
    })(),
  );
});
