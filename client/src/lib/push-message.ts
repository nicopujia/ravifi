/**
 * Reading a push message, for the service worker.
 *
 * Kept apart from `sw.ts` so the rules can be tested without a worker. The fallback matters: a
 * browser that receives a push and shows nothing may withdraw the permission, so a message that
 * cannot be read still becomes a notification, with nothing in it taken from the message.
 */

export interface PushNotification {
  title: string;
  body: string;
  /** Same-origin path, query included. */
  path: string;
  tag: string;
}

const FALLBACK: PushNotification = {
  title: 'Ravifi',
  body: 'Open Ravifi to see your journal.',
  path: '/timeline',
  tag: 'ravifi',
};

/** `value` as a path inside the app, or `null`. An absolute or protocol-relative URL is refused. */
export function inAppPath(value: unknown, origin: string): string | null {
  if (typeof value !== 'string' || !value.startsWith('/')) return null;
  let url: URL;
  try {
    // Resolving is what catches `//host` and `/\host`, which a browser reads as another site.
    url = new URL(value, origin);
  } catch {
    return null;
  }
  return url.origin === origin ? `${url.pathname}${url.search}` : null;
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

export function readPushMessage(text: string | undefined, origin: string): PushNotification {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text ?? '');
  } catch {
    return FALLBACK;
  }
  if (typeof parsed !== 'object' || parsed === null) return FALLBACK;

  const { title, body, url, tag } = parsed as Record<string, unknown>;
  const path = inAppPath(url, origin);
  if (!isText(title) || !isText(body) || !isText(tag) || path === null) return FALLBACK;
  return { title, body, path, tag };
}
