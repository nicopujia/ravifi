/**
 * `/settings/project` — editing the active project
 * (`functional/02-accounts-projects-and-data.md` § Editing the active project).
 *
 * The form itself is `features/project/ProjectEditForm`, shared with `/setup`. What this view adds
 * is the consequence: a range change renumbers every project day and moves every future reminder,
 * and it never moves a snapshot's calendar date. That is stated before the fields, not discovered
 * afterwards, and the live summary inside the form shows the new Day 1 and last day as they are
 * typed.
 *
 * A rejected range is not an error message: the server answers `project_range_conflict` with the
 * dates that block it, and the form lists them.
 */

import type { ReactElement } from 'react';
import type { ProjectInput, ProjectResponse } from '@ravifi/shared';
import { api } from '../../lib/api';
import { Banner, LinkButton } from '../../ui';
import { RouteFallback } from '../../app/RouteFallback';
import { useConnectivity } from '../../lib/connectivity';
import { formatCalendarDate } from '../../lib/format';
import { messageForApiError } from '../../lib/messages';
import { useInvalidateProgress, useProject } from '../../lib/queries';
import { ProjectEditForm } from '../project/ProjectEditForm';
import { SettingsPage, SettingsSection } from './SettingsPage';

export default function ProjectSettingsRoute(): ReactElement {
  const projectQuery = useProject();
  const invalidateProgress = useInvalidateProgress();
  const { online } = useConnectivity();

  async function save(input: ProjectInput): Promise<void> {
    await api.patch<ProjectResponse>('/api/project', input);
    // Day numbers, chart x-coordinates and comparison labels all derive from the project, so the
    // whole progress cache is refreshed as a pair (`architecture/06` § Data layer).
    await invalidateProgress();
  }

  if (projectQuery.isPending) {
    return (
      <SettingsPage title="Project">
        <RouteFallback label="Loading your project" />
      </SettingsPage>
    );
  }

  if (projectQuery.isError) {
    return (
      <SettingsPage title="Project">
        <Banner kind="error" title="Could not load your project">
          <p>{messageForApiError(projectQuery.error)}</p>
        </Banner>
      </SettingsPage>
    );
  }

  const project = projectQuery.data;

  if (project === null) {
    return (
      <SettingsPage title="Project">
        <Banner kind="info" title="No active project">
          <p>This account has no active project yet.</p>
        </Banner>
        <LinkButton to="/setup" variant="primary">
          Set up a project
        </LinkButton>
      </SettingsPage>
    );
  }

  return (
    <SettingsPage
      title="Project"
      lead={
        <p>
          One project is active at a time. It currently runs from{' '}
          {formatCalendarDate(project.firstDate)} to {formatCalendarDate(project.lastDate)},{' '}
          {String(project.durationDays)} days in all.
        </p>
      }
    >
      <SettingsSection
        id="project-change-effects"
        title="What a change to the range does"
        description={
          <>
            <p>Changing the start date or the duration recalculates labels, not history:</p>
            <ul>
              <li>every snapshot keeps the calendar date it was taken on — nothing moves;</li>
              <li>
                each snapshot&rsquo;s project-day number is recalculated from that unchanged date,
                so timeline, comparison and chart labels renumber;
              </li>
              <li>future measurement-day reminders move to the recalculated dates; and</li>
              <li>
                reminder dates that have already passed are not re-sent — Ravifi never delivers a
                catch-up notification.
              </li>
            </ul>
            <p>
              Changing only the name leaves snapshots and reminder dates exactly as they are. A
              range that would leave an existing snapshot outside the project is refused, and the
              blocking dates are listed.
            </p>
          </>
        }
      >
        <ProjectEditForm
          project={project}
          submitLabel="Save project"
          onSubmit={save}
          successMessage="Project saved. Day numbers and future reminder dates now use these values."
          disabledReason={
            online
              ? undefined
              : 'Saving needs the server, and this device reports no connection. Nothing is stored locally, so try again once you are back online.'
          }
          secondaryAction={<LinkButton to="/settings">Back to settings</LinkButton>}
        />
      </SettingsSection>
    </SettingsPage>
  );
}
