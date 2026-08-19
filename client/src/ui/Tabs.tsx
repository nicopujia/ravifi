import type { ReactElement } from 'react';
import { Link } from 'react-router-dom';
import styles from './Tabs.module.css';
import { cx } from './cx';

export interface TabItem {
  id: string;
  label: string;
  to: string;
}

export interface TabsProps {
  items: TabItem[];
  activeId: string;
  ariaLabel: string;
}

/** Router links styled as a segmented control. They stay links: each tab is a real URL that can be
 *  bookmarked, shared and opened in a new tab. */
export function Tabs({ items, activeId, ariaLabel }: TabsProps): ReactElement {
  return (
    <nav className={styles.tabs} aria-label={ariaLabel}>
      <ul className={styles.list}>
        {items.map((item) => {
          const selected = item.id === activeId;
          return (
            <li className={styles.item} key={item.id}>
              <Link
                to={item.to}
                className={cx(styles.tab, selected && styles.selected)}
                aria-current={selected ? 'page' : undefined}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
