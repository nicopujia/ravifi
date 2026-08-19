/**
 * The seam every non-push service uses to say "this account's reminder schedule may have moved"
 * (`architecture/09-reminders-and-push.md` § Materialized schedule,
 * `architecture/14-increment-plan.md` § Ordering constraints).
 *
 * Call it after a project create, a project edit or an import apply. It exists so those services
 * never import the scheduler's internals — and so their call sites were already correct while the
 * reminders increment was still a stub.
 *
 * Account deletion needs no call: the rows cascade with the account
 * (`architecture/10-security-and-privacy.md` § Account deletion).
 */

import type { Deps } from '../types.js';
import { recomputeSchedule as recompute } from './reminders.js';

/**
 * Idempotent, transaction-safe — it joins an open transaction — and a no-op for an account with
 * no installations, so callers reconcile rather than reason about what changed.
 */
export function recomputeSchedule(deps: Deps, accountId: string): void {
  recompute(deps, accountId);
}
