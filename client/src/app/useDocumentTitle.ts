/**
 * Sets the document title for a route.
 *
 * The title is what a browser tab, a bookmark and an installed-app window label show, so a route
 * that is a document — the docs pages, the not-found page — names itself. It is presentation only:
 * nothing reads it back.
 */

import { useEffect } from 'react';

const SUFFIX = 'Ravifi';

export function useDocumentTitle(title: string): void {
  useEffect(() => {
    const previous = document.title;
    document.title = title.trim() === '' ? SUFFIX : `${title} · ${SUFFIX}`;
    return () => {
      document.title = previous;
    };
  }, [title]);
}
