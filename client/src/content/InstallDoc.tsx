/**
 * `/docs/install`.
 *
 * The written instructions come from `docs/install.md` and cover every platform. Where the browser
 * has offered a native install prompt, the captured event is presented as a real action above them
 * — that is the whole procedure on those platforms — and the instructions stay visible for anyone
 * whose browser never offers one (`functional/06-public-experience-and-pwa.md` § PWA installation
 * guidance).
 *
 * The outcome is reported in text and never assumed: pressing Install does not mean installed.
 */

import { useState } from 'react';
import type { ReactElement } from 'react';
import source from '../../../docs/install.md?raw';
import { Button } from '../ui';
import { useInstallPrompt } from '../lib/install';
import { DocPage } from './DocPage';

type Outcome = 'accepted' | 'dismissed' | 'unavailable' | null;

function InstallAction(): ReactElement | null {
  const { canPrompt, installed, prompt } = useInstallPrompt();
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [busy, setBusy] = useState(false);

  if (installed) {
    return <p>Ravifi is already installed on this device. Open it from your home screen or app list.</p>;
  }

  if (!canPrompt) {
    return (
      <p>
        This browser has not offered an install prompt for Ravifi. Follow the steps below for your
        device instead.
      </p>
    );
  }

  return (
    <>
      <p>This browser can install Ravifi directly.</p>
      <div>
        <Button
          variant="primary"
          loading={busy}
          onClick={() => {
            setBusy(true);
            void prompt()
              .then(setOutcome)
              .finally(() => {
                setBusy(false);
              });
          }}
        >
          Install Ravifi
        </Button>
      </div>
      {outcome === 'dismissed' ? (
        <p>Installation was dismissed. You can start it again at any time.</p>
      ) : null}
      {outcome === 'unavailable' ? (
        <p>The install prompt is no longer available. Use the steps below for your device.</p>
      ) : null}
      {outcome === 'accepted' ? (
        <p>Your browser accepted the installation. Ravifi should now appear with your other apps.</p>
      ) : null}
    </>
  );
}

export default function InstallDoc(): ReactElement {
  return <DocPage source={source} documentTitle="Installing Ravifi" action={<InstallAction />} />;
}
