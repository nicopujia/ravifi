/**
 * `/docs/data-retention` — the written backup-retention and deletion statement, straight from
 * `docs/data-retention.md`.
 */

import type { ReactElement } from 'react';
import source from '../../../docs/data-retention.md?raw';
import { DocPage } from './DocPage';

export default function DataRetentionDoc(): ReactElement {
  return <DocPage source={source} documentTitle="Backups and deletion" />;
}
