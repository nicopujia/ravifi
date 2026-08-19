/**
 * Installation state and the deferred install prompt
 * (`architecture/06-client-architecture.md` § PWA shell, `functional/06` § Installation).
 *
 * `beforeinstallprompt` fires once, early, and often before React has mounted, so the event is
 * captured at module scope and replayed to whichever component asks for it. Browsers that never
 * fire it (every iOS browser, and desktop browsers that decline) simply report `canPrompt: false`
 * and `/docs/install` shows platform instructions instead.
 */

import { useCallback, useEffect, useState } from 'react';

export type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: readonly string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

interface IosNavigator extends Navigator {
  /** Safari's pre-standard installed flag. */
  standalone?: boolean;
}

/** True when this document is running as an installed app rather than in a browser tab. */
export function isInstalledDisplayMode(): boolean {
  if (typeof window === 'undefined') return false;
  const standalone =
    typeof window.matchMedia === 'function' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      window.matchMedia('(display-mode: minimal-ui)').matches);
  const ios = (navigator as IosNavigator).standalone === true;
  return standalone || ios;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let sawInstalledEvent = false;

const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of [...listeners]) listener();
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    // Preventing the default is what keeps the prompt ours to trigger from a real user action.
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    notify();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    sawInstalledEvent = true;
    notify();
  });
}

export interface InstallPrompt {
  /** A native install prompt is available right now. */
  canPrompt: boolean;
  /** The app is already installed, or was installed during this session. */
  installed: boolean;
  prompt(): Promise<InstallOutcome>;
}

export function useInstallPrompt(): InstallPrompt {
  const [canPrompt, setCanPrompt] = useState(() => deferredPrompt !== null);
  const [installed, setInstalled] = useState(() => sawInstalledEvent || isInstalledDisplayMode());

  useEffect(() => {
    const sync = (): void => {
      setCanPrompt(deferredPrompt !== null);
      setInstalled(sawInstalledEvent || isInstalledDisplayMode());
    };
    listeners.add(sync);
    sync();
    return () => {
      listeners.delete(sync);
    };
  }, []);

  const prompt = useCallback(async (): Promise<InstallOutcome> => {
    const event = deferredPrompt;
    if (!event) return 'unavailable';
    try {
      await event.prompt();
      const choice = await event.userChoice;
      return choice.outcome;
    } catch {
      return 'unavailable';
    } finally {
      // The captured event is single-use whatever the answer was.
      deferredPrompt = null;
      notify();
    }
  }, []);

  return { canPrompt, installed, prompt };
}
