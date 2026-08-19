import type { ReactElement, ReactNode } from 'react';
import { Button } from './Button';
import { Banner } from './Banner';
import { Dialog } from './Dialog';
import styles from './ConfirmDialog.module.css';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** Destructive confirmations are the ONE place `variant="danger"` is used. */
  danger?: boolean;
  busy?: boolean;
  error?: string;
  onConfirm(): void;
  onCancel(): void;
}

/** Every confirmation flow in the product is this component: the destructive button lives here
 *  and nowhere else, and a failure is shown as text inside the dialog instead of dismissing it. */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel = 'Cancel',
  danger = false,
  busy = false,
  error,
  onConfirm,
  onCancel,
}: ConfirmDialogProps): ReactElement {
  return (
    <Dialog
      open={open}
      // A request in flight is not dismissed by Escape or the backdrop: the outcome has to be seen.
      onClose={busy ? () => undefined : onCancel}
      title={title}
      footer={
        <>
          <Button variant="quiet" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={busy}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className={styles.body}>
        {error === undefined || error.length === 0 ? null : <Banner kind="error">{error}</Banner>}
        {typeof body === 'string' ? <p>{body}</p> : body}
      </div>
    </Dialog>
  );
}
