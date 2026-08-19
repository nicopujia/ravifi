import { useEffect, useId, useRef } from 'react';
import type { ReactElement, ReactNode } from 'react';
import styles from './Dialog.module.css';
import { IconButton } from './IconButton';
import { CloseIcon } from './icons';

export interface DialogProps {
  open: boolean;
  onClose(): void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  /** Points the dialog's accessible name at an element the caller renders instead of the title. */
  labelledBy?: string;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * A modal dialog built on the native element, so focus really is trapped, the background really is
 * inert, and Escape really does close — none of it emulated. Focus returns to whatever opened it.
 */
export function Dialog({ open, onClose, title, description, children, footer, labelledBy }: DialogProps): ReactElement {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const generatedId = useId();
  const titleId = `${generatedId}-title`;
  const descriptionId = `${generatedId}-description`;

  useEffect(() => {
    const element = dialogRef.current;
    if (element === null) return;

    if (open) {
      if (!element.open) {
        const active = document.activeElement;
        returnFocusRef.current = active instanceof HTMLElement ? active : null;
        element.showModal();
        const target =
          element.querySelector<HTMLElement>('[autofocus]') ?? element.querySelector<HTMLElement>(FOCUSABLE);
        (target ?? element).focus();
      }
      return;
    }

    if (element.open) element.close();
    return;
  }, [open]);

  // Focus goes back to the trigger when the dialog closes or unmounts while open.
  useEffect(() => {
    if (!open) return;
    return () => {
      const target = returnFocusRef.current;
      returnFocusRef.current = null;
      if (target !== null && target.isConnected) target.focus();
    };
  }, [open]);

  useEffect(() => {
    const lockClass = styles.scrollLocked;
    if (!open || lockClass === undefined || lockClass.length === 0) return;
    document.body.classList.add(lockClass);
    return () => document.body.classList.remove(lockClass);
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby={labelledBy ?? titleId}
      aria-describedby={description === undefined ? undefined : descriptionId}
      onCancel={(event) => {
        // Escape: the parent owns `open`, so the close is requested rather than performed here.
        event.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (open) onClose();
      }}
    >
      <div className={styles.panel}>
        <div className={styles.header}>
          <h2 className={styles.heading} id={titleId}>
            {title}
          </h2>
          <IconButton label="Close" onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </div>
        <div className={styles.body}>
          {description === undefined ? null : (
            <p className={styles.description} id={descriptionId}>
              {description}
            </p>
          )}
          {children}
        </div>
        {footer === undefined ? null : <div className={styles.footer}>{footer}</div>}
      </div>
    </dialog>
  );
}
