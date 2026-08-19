import type { ButtonHTMLAttributes, ReactElement } from 'react';
import type { ButtonVariant } from './Button';
import styles from './IconButton.module.css';
import { cx } from './cx';

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** The accessible name. An icon alone never names a control. */
  label: string;
  variant?: ButtonVariant;
}

export function IconButton({
  label,
  variant = 'quiet',
  className,
  children,
  type = 'button',
  ...rest
}: IconButtonProps): ReactElement {
  return (
    <button
      {...rest}
      type={type}
      aria-label={label}
      title={label}
      className={cx(styles.button, styles[variant], className)}
    >
      {children}
    </button>
  );
}
