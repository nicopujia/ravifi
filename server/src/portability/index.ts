/**
 * The portability adapter (`architecture/05-server-runtime.md` § Layering rules): CSV/ZIP
 * mechanics only. It owns no invariants, opens no transaction and touches no repository — the
 * service above it does that.
 */

export {
  openContainer,
  sniffKind,
  normalizeEntryName,
  SNAPSHOTS_CSV_ENTRY,
  type ContainerFailureReason,
  type ContainerResult,
  type ImportContainer,
  type ImportKind,
} from './container.js';
export { decodeCsv, type DecodeFailureReason, type DecodeResult, type PhysicalRow } from './decode.js';
export { resolveImportHeaders, type HeaderIndex, type HeaderResult } from './headers.js';
export {
  DUPLICATE_DATE_ISSUE,
  extractProjectRow,
  invalidateDuplicateDates,
  validateSnapshotRows,
  type InvalidImportRow,
  type ParsedSnapshotRow,
  type ProjectRowFailureReason,
  type ProjectRowResult,
} from './rows.js';
export {
  PHOTO_ISSUE_CODES,
  isSafeArchivePath,
  resolvePhotoReferences,
  type PhotoResolutionOptions,
  type ResolvedImportRow,
} from './photos.js';
export { classifyConflicts, survivorRangeCheck, type ConflictSplit } from './conflicts.js';
export {
  buildPreview,
  validateUpload,
  type ImportFileFailure,
  type ValidatedImport,
  type ValidationInput,
  type ValidationOutcome,
} from './validate.js';
export {
  buildExportArchive,
  exportFilename,
  serializeSnapshotsCsv,
  type ExportSource,
} from './export.js';
