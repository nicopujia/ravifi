/**
 * `/settings/reminders` — measurement-day reminders (`functional/05-reminders.md`).
 *
 * The whole view is driven by the six-state enum of `lib/push.ts`. That matters: `enabled` is the
 * only state that means a notification would actually arrive, and it is true only when the browser
 * granted permission *and* the server holds an enabled subscription for this installation. Every
 * other state gets its own honest instruction here, and none of them says reminders are on.
 *
 * The cadence is explained whatever the state, because a person deciding whether to enable
 * reminders needs to know what they are agreeing to receive: 8:00 AM local time on every 50th
 * project day, per installation, whether or not a snapshot for that day already exists.
 */

import { useEffect, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  QUERY_KEYS,
  dateForProjectDay,
  milestoneDays,
  type PushSubscriptionDto,
} from '@ravifi/shared';
import { Banner, Button, ConfirmDialog, LinkButton } from '../../ui';
import { RouteFallback } from '../../app/RouteFallback';
import { api } from '../../lib/api';
import { useConnectivity } from '../../lib/connectivity';
import { formatCalendarDate } from '../../lib/format';
import { useInstallPrompt } from '../../lib/install';
import { messageForApiError } from '../../lib/messages';
import { usePushEnablement, type PushState } from '../../lib/push';
import { useProject, usePushSubscriptions } from '../../lib/queries';
import { SettingsPage, SettingsSection } from './SettingsPage';
import { formatInstantDay } from './format-instant';
import styles from './RemindersSettingsRoute.module.css';

/**
 * The endpoint of this browser's push subscription, read for labelling only: it is what lets the
 * installation list say "this installation" instead of showing five anonymous rows. Whether
 * reminders are on is decided by `usePushEnablement`, never by this.
 */
function useCurrentEndpoint(state: PushState): string | null {
  const [endpoint, setEndpoint] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function read(): Promise<void> {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
      try {
        const registration = await navigator.serviceWorker.getRegistration();
        const subscription = registration ? await registration.pushManager.getSubscription() : null;
        if (!cancelled) setEndpoint(subscription?.endpoint ?? null);
      } catch {
        if (!cancelled) setEndpoint(null);
      }
    }

    void read();
    return () => {
      cancelled = true;
    };
  }, [state]);

  return endpoint;
}

interface StateCopy {
  /** The plain-text answer to "are reminders on?" — never colour, never an icon alone. */
  status: string;
  title: string;
  body: ReactNode;
}

function copyFor(state: PushState, timeZone: string): StateCopy {
  switch (state) {
    case 'unsupported':
      return {
        status: 'Reminders are not available in this browser.',
        title: 'This browser cannot receive reminders',
        body: (
          <p>
            Ravifi reminders use the Web Push standard, and this browser does not offer it. Nothing
            is wrong with your account: open Ravifi in a browser that supports installed web apps
            and enable reminders there. Each installation is enabled separately, so an installation
            elsewhere keeps working.
          </p>
        ),
      };
    case 'not_installed':
      return {
        status: 'Reminders are off: Ravifi is running in a browser tab.',
        title: 'Install Ravifi first',
        body: (
          <p>
            Measurement-day reminders are delivered to an installed copy of Ravifi, not to a browser
            tab. Install Ravifi, open it from your home screen or app list, then come back to this
            page and enable reminders.
          </p>
        ),
      };
    case 'permission_default':
      return {
        status: 'Reminders are off: this device has not been asked for permission yet.',
        title: 'Allow notifications',
        body: (
          <p>
            Enabling asks this device for notification permission. Reminders are on only once you
            allow it <em>and</em> Ravifi has stored this installation on the server — until both are
            true, this page will keep saying they are off.
          </p>
        ),
      };
    case 'permission_denied':
      return {
        status: 'Reminders are off: notifications are blocked for Ravifi on this device.',
        title: 'Notifications are blocked',
        body: (
          <p>
            Ravifi cannot ask again once permission has been denied — only you can change it, in the
            device or browser settings. Follow the steps for your platform below, then choose
            &ldquo;Check again&rdquo;.
          </p>
        ),
      };
    case 'enabled':
      return {
        status: `Reminders are on for this installation, in the ${timeZone} time zone.`,
        title: 'Reminders are on',
        body: (
          <p>
            This installation will receive a notification at 8:00 AM local time on each of your
            remaining measurement days. Other installations are unaffected by this setting.
          </p>
        ),
      };
    case 'disabled':
      return {
        status: 'Reminders are off for this installation.',
        title: 'Reminders are off',
        body: (
          <p>
            Ravifi is installed and this device can receive notifications, but no reminder
            subscription is registered for it. Enabling registers one and reports the{' '}
            {timeZone} time zone the schedule uses.
          </p>
        ),
      };
  }
}

/** Practical, per-platform instructions for a denied permission. */
function DeniedGuidance(): ReactElement {
  return (
    <div className={styles.guidance}>
      <h3>iPhone and iPad</h3>
      <p>
        Open the Settings app, choose Notifications, find Ravifi in the list, and turn Allow
        Notifications on. If Ravifi is not listed, delete the home-screen icon, add it again from
        Safari&rsquo;s Share menu with &ldquo;Add to Home Screen&rdquo;, open it from the home
        screen and enable reminders again.
      </p>
      <h3>Android</h3>
      <p>
        Press and hold the Ravifi icon, choose App info, then Notifications, and allow them. In
        Chrome you can also open Settings, then Site settings, then Notifications, find Ravifi and
        set it to Allow.
      </p>
      <h3>Chrome or Edge on a computer</h3>
      <p>
        Open the Ravifi window&rsquo;s menu, choose App info (or click the icon at the left of the
        address bar in a tab), find Notifications and set it to Allow.
      </p>
      <h3>Firefox on a computer</h3>
      <p>
        Open Settings, then Privacy &amp; Security, scroll to Permissions, choose Settings next to
        Notifications, find Ravifi and set it to Allow.
      </p>
      <p>
        More detail on installing Ravifi, per platform, is on the{' '}
        <Link to="/docs/install">installation page</Link>.
      </p>
    </div>
  );
}

export default function RemindersSettingsRoute(): ReactElement {
  const push = usePushEnablement();
  const subscriptionsQuery = usePushSubscriptions();
  const projectQuery = useProject();
  const install = useInstallPrompt();
  const queryClient = useQueryClient();
  const { online } = useConnectivity();
  const currentEndpoint = useCurrentEndpoint(push.state);

  const [pendingRemoval, setPendingRemoval] = useState<PushSubscriptionDto | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removalError, setRemovalError] = useState<string | null>(null);

  const copy = copyFor(push.state, push.timeZone);
  const project = projectQuery.data ?? null;
  const milestones =
    project === null
      ? []
      : milestoneDays(project.durationDays).map((day) => ({
          day,
          date: dateForProjectDay(day, project),
        }));

  async function removeSubscription(subscription: PushSubscriptionDto): Promise<void> {
    setRemoving(true);
    setRemovalError(null);
    try {
      await api.del(`/api/push/subscriptions/${subscription.id}`);
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.pushSubscriptions });
      await push.refresh();
      setPendingRemoval(null);
    } catch (error) {
      setRemovalError(messageForApiError(error));
    } finally {
      setRemoving(false);
    }
  }

  return (
    <SettingsPage
      title="Reminders"
      lead={<p className={styles.status}>{copy.status}</p>}
    >
      {push.error === null ? null : <Banner kind="error">{push.error}</Banner>}
      {online ? null : (
        <Banner kind="offline">
          Enabling or turning off reminders needs the server, and this device reports no connection.
          The subscription lives on the server, so nothing changes until you are back online.
        </Banner>
      )}

      <SettingsSection id="reminders-state" title={copy.title} description={copy.body}>
        {push.state === 'permission_denied' ? <DeniedGuidance /> : null}

        <div className={styles.actions}>
          {push.state === 'enabled' ? (
            <Button
              variant="quiet"
              loading={push.busy}
              disabled={!online}
              onClick={() => {
                void push.disable();
              }}
            >
              Turn off reminders on this installation
            </Button>
          ) : null}

          {push.state === 'disabled' || push.state === 'permission_default' ? (
            <Button
              variant="primary"
              loading={push.busy}
              disabled={!online}
              onClick={() => {
                void push.enable();
              }}
            >
              Enable reminders on this installation
            </Button>
          ) : null}

          {push.state === 'permission_denied' ? (
            <Button
              variant="quiet"
              loading={push.busy}
              onClick={() => {
                void push.refresh();
              }}
            >
              Check again
            </Button>
          ) : null}

          {push.state === 'not_installed' && install.canPrompt ? (
            <Button
              variant="primary"
              onClick={() => {
                void install.prompt();
              }}
            >
              Install Ravifi
            </Button>
          ) : null}

          {push.state === 'not_installed' || push.state === 'unsupported' ? (
            <LinkButton to="/docs/install">How to install Ravifi</LinkButton>
          ) : null}
        </div>
      </SettingsSection>

      <SettingsSection
        id="reminders-cadence"
        title="What a reminder is, and when it arrives"
        description={
          <ul>
            <li>
              One notification on every 50th project day — Day 50, Day 100, Day 150 and so on, up to
              the last day inside your project. A project shorter than 50 days has none.
            </li>
            <li>
              Delivered at 8:00 AM in the local time zone the installation reports. This one reports{' '}
              <strong>{push.timeZone}</strong>, and reports it again every time you open Ravifi, so
              travelling or moving keeps the 8:00 AM promise.
            </li>
            <li>
              Enabled per installation. Your phone and your laptop each hold their own permission
              and their own subscription, and turning one off leaves the others alone.
            </li>
            <li>
              Sent whether or not a snapshot for that day already exists. The reminder marks the
              measurement ritual; it is not a check for missing data, and it is never suppressed
              because you measured early.
            </li>
            <li>
              Opening the notification takes you to that day&rsquo;s snapshot — the existing one if
              you already made it, a new one if you have not.
            </li>
            <li>
              There is no email fallback. Ravifi emails only about verification, password recovery
              and account security.
            </li>
            <li>
              Editing your project&rsquo;s start date or duration recalculates every future reminder
              date. Dates whose 8:00 AM has already passed are never re-sent.
            </li>
          </ul>
        }
      >
        {projectQuery.isPending ? <RouteFallback label="Loading your schedule" /> : null}
        {project === null ? null : milestones.length === 0 ? (
          <p>
            This project runs {String(project.durationDays)} days, which is shorter than 50, so it
            has no measurement days and no reminders.
          </p>
        ) : (
          <>
            <p>
              Your {String(project.durationDays)}-day project has{' '}
              {String(milestones.length)} measurement days:
            </p>
            <ul className={styles.schedule}>
              {milestones.map((milestone) => (
                <li className={styles.scheduleItem} key={milestone.day}>
                  <span className={styles.scheduleDay}>Day {String(milestone.day)}</span>
                  <span className={styles.scheduleDate}>{formatCalendarDate(milestone.date)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </SettingsSection>

      <SettingsSection
        id="reminders-installations"
        title="Installations registered for reminders"
        description={
          <p>
            Each installed copy of Ravifi that has ever enabled reminders is listed here. Removing
            one stops its notifications immediately; that installation can enable itself again from
            its own copy of this page.
          </p>
        }
      >
        {removalError === null ? null : <Banner kind="error">{removalError}</Banner>}
        {subscriptionsQuery.isPending ? <RouteFallback label="Loading installations" /> : null}
        {subscriptionsQuery.isError ? (
          <Banner kind="error">{messageForApiError(subscriptionsQuery.error)}</Banner>
        ) : null}
        {subscriptionsQuery.data !== undefined && subscriptionsQuery.data.length === 0 ? (
          <p>No installation has reminders registered yet.</p>
        ) : null}
        {subscriptionsQuery.data === undefined ? null : (
          <ul className={styles.installations}>
            {subscriptionsQuery.data.map((subscription) => {
              const isCurrent =
                currentEndpoint !== null && subscription.endpoint === currentEndpoint;
              return (
                <li className={styles.installation} key={subscription.id}>
                  <div className={styles.installationText}>
                    <p className={styles.installationTitle}>
                      {subscription.timeZone}
                      {isCurrent ? ' — this installation' : ''}
                    </p>
                    <p className={styles.installationMeta}>
                      {subscription.enabled ? 'Reminders on' : 'Reminders off'} · registered{' '}
                      {formatInstantDay(subscription.createdAt)}
                    </p>
                  </div>
                  {isCurrent ? null : (
                    <Button
                      variant="quiet"
                      size="sm"
                      disabled={!online}
                      onClick={() => {
                        setRemovalError(null);
                        setPendingRemoval(subscription);
                      }}
                    >
                      Remove
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </SettingsSection>

      <ConfirmDialog
        open={pendingRemoval !== null}
        title="Remove this installation?"
        confirmLabel="Remove installation"
        busy={removing}
        error={removalError ?? undefined}
        body={
          <>
            <p>
              The installation reporting{' '}
              <strong>{pendingRemoval?.timeZone ?? 'this time zone'}</strong> will stop receiving
              measurement-day reminders straight away.
            </p>
            <p>
              Nothing else changes: your project, snapshots and photos are untouched, and that
              installation can enable reminders again from its own settings.
            </p>
          </>
        }
        onCancel={() => {
          setPendingRemoval(null);
        }}
        onConfirm={() => {
          if (pendingRemoval !== null) void removeSubscription(pendingRemoval);
        }}
      />
    </SettingsPage>
  );
}
