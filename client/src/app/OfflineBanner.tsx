/**
 * The single connectivity surface of the product
 * (`functional/06-public-experience-and-pwa.md` § Connectivity and offline state).
 *
 * Two distinct facts, never merged:
 *
 * - the browser reports no connection, so nothing can be loaded or saved at all;
 * - the browser thinks it is online but a request got no answer, so what is on screen may be stale.
 *
 * Both are stated in words. Neither ever claims something was saved, and neither presents what is
 * cached as confirmed current data — that is why the second one says "may be out of date" rather
 * than hiding itself.
 *
 * One instance lives in the app frame. Views do not render their own; they read
 * `useConnectivity()` to disable server-dependent actions.
 */

import type { ReactElement } from 'react';
import { Banner, Button } from '../ui';
import { useConnectivity } from '../lib/connectivity';
import styles from './OfflineBanner.module.css';

export function OfflineBanner(): ReactElement | null {
  const { online, recentFailure, clearFailure } = useConnectivity();

  if (!online) {
    return (
      <div className={styles.slot}>
        <Banner kind="offline" title="You are offline">
          <p>
            Ravifi needs a connection to load current data and to save anything. Whatever you have
            already typed stays in its form, and you can try again once you are back online. Nothing
            is queued and nothing is saved until the server confirms it.
          </p>
        </Banner>
      </div>
    );
  }

  if (recentFailure) {
    return (
      <div className={styles.slot}>
        <Banner
          kind="warning"
          title="Could not reach the server"
          action={
            <Button size="sm" onClick={clearFailure}>
              Dismiss
            </Button>
          }
        >
          <p>
            The last request got no answer. Anything already on screen may be out of date, and the
            request that failed was not saved. Try it again.
          </p>
        </Banner>
      </div>
    );
  }

  return null;
}

export default OfflineBanner;
