/**
 * A documentation page: one Markdown file from `docs/`, rendered through the product's single
 * Markdown pipeline (`architecture/06-client-architecture.md` § Documentation pages).
 *
 * The source of these pages is the repository's own documentation, so the published page and the
 * file a maintainer edits cannot drift. It still goes through `renderMarkdown`, which is the only
 * function in the client whose output may be injected as HTML.
 */

import type { ReactElement, ReactNode } from 'react';
import { useMemo } from 'react';
import { renderMarkdown } from '../lib/markdown';
import { useDocumentTitle } from '../app/useDocumentTitle';
import styles from './DocPage.module.css';

export interface DocPageProps {
  /** Raw Markdown, imported from `docs/*.md` with Vite's `?raw`. */
  source: string;
  /** The browser-tab title for this page. */
  documentTitle: string;
  /** Optional interactive area rendered above the prose, such as the native install action. */
  action?: ReactNode;
}

export function DocPage({ source, documentTitle, action }: DocPageProps): ReactElement {
  useDocumentTitle(documentTitle);
  const html = useMemo(() => renderMarkdown(source), [source]);

  return (
    <div className={styles.page}>
      {action === undefined ? null : <div className={styles.action}>{action}</div>}
      {/* The only injection point in the client, and the string was produced by renderMarkdown. */}
      <article className={styles.prose} dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}

export default DocPage;
