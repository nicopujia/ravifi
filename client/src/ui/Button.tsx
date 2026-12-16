import type { ButtonHTMLAttributes, ReactElement } from 'react';
import styles from './Button.module.css';
import { cx } from './cx';
import { Spinner } from './Spinner';

export type ButtonVariant = 'primary' | 'quiet' | 'danger';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'md' | 'sm';
  /** Shows a pending mark and blocks further presses. A success state is never derived from it. */
  loading?: boolean;
  fullWidth?: boolean;
}

/**
 * The one button. `quiet` is the default because almost every control in Ravifi is secondary;
 * `primary` is the one filled, ink-colored button of a view, and `danger` appears only inside a confirmation
 * dialog (architecture/11-visual-system.md § UI primitives).
 */
export function Button({
  variant = 'quiet',
  size = 'md',
  loading = false,
  fullWidth = false,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps): ReactElement {
  return (
    <button
      {...rest}
      type={type}
      className={cx(
        styles.button,
        styles[variant],
        size === 'sm' && styles.sm,
        fullWidth && styles.fullWidth,
        className,
      )}
      disabled={disabled === true || loading}
      aria-busy={loading ? true : undefined}
    >
      {loading ? <Spinner /> : null}
      <span className={styles.label}>{children}</span>
    </button>
  );
}
