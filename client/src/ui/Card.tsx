import { createElement } from 'react';
import type { ReactElement, ReactNode } from 'react';
import styles from './Card.module.css';
import { cx } from './cx';

export interface CardProps {
  children: ReactNode;
  emphasis?: 'normal' | 'primary';
  as?: 'div' | 'article' | 'li';
}

export function Card({ children, emphasis = 'normal', as = 'div' }: CardProps): ReactElement {
  return createElement(
    as,
    { className: cx(styles.card, emphasis === 'primary' && styles.primary) },
    children,
  );
}
