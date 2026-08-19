/**
 * The unsaved-changes guard (`architecture/06-client-architecture.md` § Forms and the dirty guard,
 * `functional/03-snapshots.md` § Explicit save and unsaved changes).
 *
 * One hook covers all three ways a person can walk away from a dirty form:
 *
 * - closing or reloading the tab, via `beforeunload`;
 * - navigating with the router, via a React Router blocker;
 * - an in-app jump the form itself initiates — "open the existing snapshot for this date",
 *   "discard and go back" — via {@link DirtyGuard.confirmDiscard}.
 *
 * All three end at the same confirmation, so the product asks the same question in the same words
 * whichever exit was taken. Nothing here saves anything: discarding is discarding.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useBlocker } from 'react-router-dom';
import type { BlockerFunction } from 'react-router-dom';
import type { ConfirmDialogProps } from '../ui';

export interface DirtyGuard {
  /** Resolves `true` when the user chose to discard, `false` when they went back to the form. */
  confirmDiscard(): Promise<boolean>;
  /** Render `<ConfirmDialog {...dialogProps} />` while this is non-null. */
  dialogProps: ConfirmDialogProps | null;
}

const TITLE = 'Discard unsaved changes?';
const BODY = 'This snapshot has changes that have not been saved. Leaving now discards them.';
const CONFIRM_LABEL = 'Discard changes';
const CANCEL_LABEL = 'Keep editing';

type PendingResolver = (discard: boolean) => void;

export function useDirtyGuard(isDirty: boolean): DirtyGuard {
  const [pending, setPending] = useState<PendingResolver | null>(null);

  // The blocker predicate runs outside React's render, so it reads the latest value from a ref
  // rather than closing over a stale `isDirty`.
  const dirtyRef = useRef(isDirty);
  dirtyRef.current = isDirty;

  /**
   * Requires a data router (`createBrowserRouter`), which is what the route table uses. A same-URL
   * navigation is never blocked: replacing a search parameter is not leaving the form.
   */
  const blocker = useBlocker(
    useCallback<BlockerFunction>(
      ({ currentLocation, nextLocation }) =>
        dirtyRef.current && currentLocation.pathname !== nextLocation.pathname,
      [],
    ),
  );

  /** The native dialog: text is the browser's, presence is ours. */
  useEffect(() => {
    if (!isDirty) return;
    const handler = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => {
      window.removeEventListener('beforeunload', handler);
    };
  }, [isDirty]);

  // A form that saved (or reverted) while the blocker was waiting has nothing left to discard.
  useEffect(() => {
    if (!isDirty && blocker.state === 'blocked') blocker.proceed();
  }, [isDirty, blocker]);

  const confirmDiscard = useCallback(async (): Promise<boolean> => {
    if (!dirtyRef.current) return true;
    return new Promise<boolean>((resolve) => {
      setPending(() => resolve);
    });
  }, []);

  const resolvePending = useCallback(
    (discard: boolean) => {
      if (pending) pending(discard);
      setPending(null);
    },
    [pending],
  );

  const blocked = blocker.state === 'blocked';
  const open = blocked || pending !== null;

  const onConfirm = useCallback(() => {
    resolvePending(true);
    if (blocker.state === 'blocked') blocker.proceed();
  }, [blocker, resolvePending]);

  const onCancel = useCallback(() => {
    resolvePending(false);
    if (blocker.state === 'blocked') blocker.reset();
  }, [blocker, resolvePending]);

  const dialogProps: ConfirmDialogProps | null = open
    ? {
        open: true,
        title: TITLE,
        body: BODY,
        confirmLabel: CONFIRM_LABEL,
        cancelLabel: CANCEL_LABEL,
        danger: true,
        onConfirm,
        onCancel,
      }
    : null;

  return { confirmDiscard, dialogProps };
}
