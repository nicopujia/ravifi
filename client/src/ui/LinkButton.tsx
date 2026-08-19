import type { ReactElement, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { ButtonVariant } from './Button';
import buttonStyles from './Button.module.css';
import styles from './LinkButton.module.css';
import { cx } from './cx';

export interface LinkButtonProps {
  to: string;
  variant?: ButtonVariant;
  size?: 'md' | 'sm';
  fullWidth?: boolean;
  children: ReactNode;
  replace?: boolean;
}

/** A navigation that looks exactly like a Button but stays a real link: middle-click, copy
 *  link address and "open in new tab" all keep working. */
export function LinkButton({
  to,
  variant = 'quiet',
  size = 'md',
  fullWidth = false,
  replace = false,
  children,
}: LinkButtonProps): ReactElement {
  return (
    <Link
      to={to}
      replace={replace}
      className={cx(
        buttonStyles.button,
        buttonStyles[variant],
        size === 'sm' && buttonStyles.sm,
        fullWidth && buttonStyles.fullWidth,
        styles.link,
      )}
    >
      <span className={buttonStyles.label}>{children}</span>
    </Link>
  );
}
