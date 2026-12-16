/**
 * `@ravifi/shared` — the single public entry point of the shared domain core.
 *
 * Every rule both the browser and the server must agree on lives in this
 * workspace exactly once. Other workspaces import from `@ravifi/shared` only:
 * deep imports into `shared/src/...` are not part of the contract
 * (`architecture/03-shared-domain-core.md` § Rules).
 *
 * The module is pure: no I/O, no randomness, no ambient clock, no `Date`, no
 * `node:` builtins, no DOM. Functions that need "now" take it as a parameter.
 */

// calendar/ — YYYY-MM-DD strings and proleptic Gregorian epoch-day arithmetic.
export * from './calendar/index.js';

// notifications/ — which calendar days a reminder is sent on, per frequency.
export * from './notifications/index.js';

// metrics/ — per-field codecs, exact decimal arithmetic and display formatters.
export * from './metrics/index.js';

// api/ — DTO types, error vocabulary and client constants. Types and constants only.
export * from './api/index.js';

// validation/ — the zod schemas that are the single authority for accept/reject.
export * from './validation/index.js';

// progress/ — pure projections: ordering, comparison deltas and the five charts.
export * from './progress/index.js';

// csv/ — the Version 1 CSV column source of truth and its row codecs.
export * from './csv/index.js';
