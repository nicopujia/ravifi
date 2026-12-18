/**
 * The Share button of the comparison: it sends a picture of the two chosen photos.
 *
 * The picture is made as soon as the pair is chosen, not on the press. A phone opens its share
 * sheet only straight after a tap, and waiting for two photos to load and be drawn can take long
 * enough that the phone no longer counts it as one.
 *
 * Where the device has a share sheet, the press opens it with the picture attached. Where it has
 * none (most computers), the button says "Save picture" and downloads it instead, so the press
 * always does what its label says.
 */

import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, DownloadIcon, ShareIcon } from '../../ui';
import type { PhotoSnapshot } from '../timeline/photoEntries';
import { canShareFile, downloadFile, drawComparisonPicture } from './comparisonPicture';
import styles from './CompareView.module.css';

type Picture =
  | { state: 'drawing'; key: string }
  | { state: 'ready'; key: string; file: File; shareable: boolean }
  | { state: 'failed'; key: string };

interface Props {
  earlier: PhotoSnapshot;
  later: PhotoSnapshot;
}

export function ShareComparisonButton({ earlier, later }: Props): ReactElement {
  const key = `${earlier.photo.url} ${later.photo.url}`;
  const [picture, setPicture] = useState<Picture>({ state: 'drawing', key });
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    setPicture({ state: 'drawing', key });
    setMessage(null);
    drawComparisonPicture(earlier, later).then(
      (file) => {
        if (current) setPicture({ state: 'ready', key, file, shareable: canShareFile(file) });
      },
      () => {
        if (current) setPicture({ state: 'failed', key });
      },
    );
    return () => {
      current = false;
    };
    // The key holds both photo addresses, which is all the picture depends on besides the dates.
  }, [key, earlier.date, later.date]);

  // A picture of the previous pair is never sent for the new one.
  const ready = picture.key === key && picture.state === 'ready' ? picture : null;
  const failed = picture.key === key && picture.state === 'failed';

  function save(file: File): void {
    downloadFile(file);
    setMessage('The picture was saved to your downloads.');
  }

  function press(): void {
    if (ready === null) return;
    const { file } = ready;
    setMessage(null);
    if (!ready.shareable) {
      save(file);
      return;
    }
    navigator.share({ files: [file], title: 'Ravifi comparison' }).catch((caught: unknown) => {
      // Closing the share sheet is a choice, not a failure.
      if (caught instanceof DOMException && caught.name === 'AbortError') return;
      save(file);
    });
  }

  const shareable = ready?.shareable ?? true;

  return (
    <div className={styles.share}>
      <Button size="sm" loading={!failed && ready === null} disabled={failed} onClick={press}>
        {shareable ? <ShareIcon size={16} /> : <DownloadIcon size={16} />}{' '}
        {shareable ? 'Share' : 'Save picture'}
      </Button>
      <p className={styles.shareStatus} role="status">
        {failed ? 'The picture could not be made, so there is nothing to share.' : message}
      </p>
    </div>
  );
}
