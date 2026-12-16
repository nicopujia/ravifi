import type { CSSProperties, ReactElement } from 'react';
import styles from './Photo.module.css';
import { cx } from './cx';
import { ImageIcon } from './icons';

export interface PhotoProps {
  src: string;
  /** Stored intrinsic pixel size. Both are required: they are what reserves the box. */
  width: number;
  height: number;
  alt: string;
  sizes?: string;
  className?: string;
  loading?: 'eager' | 'lazy';
}

function ratioStyle(width: number, height: number): CSSProperties {
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 3;
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 4;
  // A custom property keeps the actual `aspect-ratio` declaration in the stylesheet.
  return { '--photo-ratio': `${safeWidth} / ${safeHeight}` } as CSSProperties;
}

export function Photo({ src, width, height, alt, sizes, className, loading = 'lazy' }: PhotoProps): ReactElement {
  return (
    <div className={cx(styles.frame, className)} style={ratioStyle(width, height)}>
      <img
        className={styles.image}
        src={src}
        width={width}
        height={height}
        alt={alt}
        sizes={sizes}
        loading={loading}
        decoding="async"
      />
    </div>
  );
}

/** The clear, calm placeholder an imported photo-less snapshot shows. */
export function MissingPhoto({
  label = 'No photo',
  className,
}: {
  label?: string;
  className?: string;
}): ReactElement {
  return (
    <div className={cx(styles.frame, styles.missing, className)}>
      <ImageIcon size={24} />
      <p className={styles.missingLabel}>{label}</p>
    </div>
  );
}
