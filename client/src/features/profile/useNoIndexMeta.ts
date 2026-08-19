/**
 * The page-level half of "public profiles are not discoverable"
 * (`functional/06-public-experience-and-pwa.md` § Public-profile URL and discovery).
 *
 * Ravifi marks a public profile `noindex` in three independent layers: `robots.txt` disallows
 * `/u/`, the server sends `X-Robots-Tag` on the profile response, and this hook puts the tag in
 * the document itself. The third layer is the one that survives a crawler that fetched the shell
 * from a cache and rendered it, so it is required rather than decorative.
 *
 * There is no meta framework in this client, so the tag is managed by hand: it is created on
 * entry and removed on exit, and an existing `robots` tag is overridden and then restored, so
 * leaving a profile can never leave the rest of the app marked `noindex`.
 */

import { useEffect } from 'react';

const CONTENT = 'noindex, nofollow';

export function useNoIndexMeta(): void {
  useEffect(() => {
    const existing = document.head.querySelector<HTMLMetaElement>('meta[name="robots"]');

    if (existing !== null) {
      const previous = existing.content;
      existing.content = CONTENT;
      return () => {
        existing.content = previous;
      };
    }

    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = CONTENT;
    document.head.appendChild(meta);
    return () => {
      meta.remove();
    };
  }, []);
}
