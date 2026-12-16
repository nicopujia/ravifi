/**
 * `/settings/notifications` — reminders to take a progress photo.
 *
 * Two questions and nothing more: does this device get them, and how often. The first belongs to
 * the device and is answered by `lib/push.ts` from what is actually true; the second belongs to
 * the account and applies to every device that has them on.
 */

import { useState } from 'react';
import type { ReactElement } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { QUERY_KEYS, type NotificationsResponse, type ReminderFrequency } from '@ravifi/shared';
import { Banner, Button } from '../../ui';
import { RouteFallback } from '../../app/RouteFallback';
import { api } from '../../lib/api';
import { useConnectivity } from '../../lib/connectivity';
import { formatCalendarDateLong } from '../../lib/format';
import { messageForApiError } from '../../lib/messages';
import { usePushDevice, type PushDevice } from '../../lib/push';
import { useNotifications } from '../../lib/queries';
import { SettingsPage, SettingsSection } from './SettingsPage';
import styles from './NotificationsRoute.module.css';

const FREQUENCIES: { value: ReminderFrequency; label: string; days: string }[] = [
  { value: 'weekly', label: 'Every week', days: 'On Sundays' },
  { value: 'twice_monthly', label: 'Twice a month', days: 'On the 1st and the 15th' },
  { value: 'monthly', label: 'Every month', days: 'On the 1st' },
  {
    value: 'quarterly',
    label: 'Every 3 months',
    days: 'On the 1st of January, April, July, and October',
  },
];

function DeviceStatus({ push }: { push: PushDevice }): ReactElement {
  switch (push.state) {
    case null:
      return <RouteFallback label="Checking this device" />;
    case 'unavailable':
      return <p>This server is not set up to send notifications.</p>;
    case 'unsupported':
      return <p>This browser cannot show notifications. Try Ravifi in another browser.</p>;
    case 'not_installed':
      return (
        <p>
          Notifications do not work in this browser tab.{' '}
          <Link to="/docs/install">Install Ravifi</Link>, open it from your home screen, and come
          back to this page.
        </p>
      );
    case 'blocked':
      return (
        <p>
          Notifications are <strong>blocked</strong> for Ravifi on this device. Allow them in the
          settings of your phone or browser, then come back to this page.
        </p>
      );
    case 'off':
      return (
        <p>
          Notifications are <strong>off</strong> on this device.
        </p>
      );
    case 'on':
      return (
        <p>
          Notifications are <strong>on</strong> for this device.
          {push.device?.nextReminder
            ? ` The next one comes on ${formatCalendarDateLong(push.device.nextReminder)}.`
            : null}
        </p>
      );
  }
}

function DeviceSection({ push }: { push: PushDevice }): ReactElement {
  const { online } = useConnectivity();

  return (
    <SettingsSection id="notifications-device" title="This device">
      {push.error === null ? null : <Banner kind="error">{push.error}</Banner>}
      <DeviceStatus push={push} />

      {push.state === 'off' ? (
        <div>
          <Button
            variant="primary"
            loading={push.busy === 'switch'}
            disabled={!online}
            onClick={() => {
              void push.turnOn();
            }}
          >
            Turn on notifications
          </Button>
        </div>
      ) : null}

      {push.state === 'on' ? (
        <div className={styles.actions}>
          <Button
            loading={push.busy === 'switch'}
            disabled={!online || push.busy !== null}
            onClick={() => {
              void push.turnOff();
            }}
          >
            Turn off notifications
          </Button>
          <Button
            loading={push.busy === 'test'}
            disabled={!online || push.busy !== null}
            onClick={() => {
              void push.sendTest();
            }}
          >
            Send a test notification
          </Button>
        </div>
      ) : null}

      {push.testSent && push.state === 'on' ? (
        <Banner kind="success">
          The test is on its way. If it does not appear within a minute, check that this device
          allows notifications from Ravifi.
        </Banner>
      ) : null}
    </SettingsSection>
  );
}

function FrequencySection({ saved }: { saved: ReminderFrequency }): ReactElement {
  const queryClient = useQueryClient();
  const { online } = useConnectivity();
  /** The choice being saved. It is shown at once, and goes back to `saved` if saving fails. */
  const [saving, setSaving] = useState<ReminderFrequency | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function choose(frequency: ReminderFrequency): Promise<void> {
    setSaving(frequency);
    setError(null);
    try {
      const response = await api.patch<NotificationsResponse>('/api/notifications', { frequency });
      queryClient.setQueryData(QUERY_KEYS.notifications, response);
    } catch (caught) {
      setError(messageForApiError(caught));
    } finally {
      setSaving(null);
    }
  }

  return (
    <SettingsSection
      id="notifications-frequency"
      title="How often"
      description={<p>The same for all your devices.</p>}
    >
      {error === null ? null : <Banner kind="error">{error}</Banner>}
      <div role="radiogroup" aria-labelledby="notifications-frequency">
        {FREQUENCIES.map(({ value, label, days }) => (
          <label className={styles.choice} key={value}>
            <input
              className={styles.radio}
              type="radio"
              name="frequency"
              value={value}
              checked={value === (saving ?? saved)}
              disabled={!online || saving !== null}
              onChange={() => {
                void choose(value);
              }}
            />
            <span className={styles.choiceText}>
              <span>{label}</span>
              <span className={styles.days}>{days}</span>
            </span>
          </label>
        ))}
      </div>
    </SettingsSection>
  );
}

function Sections({ notifications }: { notifications: NotificationsResponse }): ReactElement {
  const push = usePushDevice(notifications);
  return (
    <>
      <DeviceSection push={push} />
      {push.state === 'unavailable' ? null : <FrequencySection saved={notifications.frequency} />}
    </>
  );
}

export default function NotificationsRoute(): ReactElement {
  const notifications = useNotifications();

  return (
    <SettingsPage
      title="Notifications"
      lead={<p>A reminder to take a progress photo, at about 10 in the morning.</p>}
    >
      {notifications.isPending ? <RouteFallback label="Loading your settings" /> : null}
      {notifications.data === undefined ? null : <Sections notifications={notifications.data} />}
      {notifications.isError && notifications.data === undefined ? (
        <Banner
          kind="error"
          action={
            <Button
              onClick={() => {
                void notifications.refetch();
              }}
            >
              Try again
            </Button>
          }
        >
          {messageForApiError(notifications.error)}
        </Banner>
      ) : null}
    </SettingsPage>
  );
}
