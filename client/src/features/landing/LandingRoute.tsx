/**
 * `/` — the public landing page (`functional/06-public-experience-and-pwa.md` § Public landing
 * page).
 *
 * The page is descriptive and nothing else. It says what Ravifi is, what a snapshot holds, what
 * the three views show, how privacy works, and where the data goes. It carries no hype, no
 * testimonials, no pricing rhetoric, no persuasion copy and no fitness slogans, and "Sign in" and
 * "Create account" are ordinary navigation links rather than buttons competing for a conversion.
 *
 * The register is the one used in `docs/`: calm, factual, second person, short sentences.
 */

import type { ReactElement } from 'react';
import { Link } from 'react-router-dom';
import { useDocumentTitle } from '../../app/useDocumentTitle';
import styles from './LandingRoute.module.css';

/** The one support address of the product (`functional/06` § Public landing page). */
const SUPPORT_EMAIL = 'nicolas+ravifi@pujia.ar';

export default function LandingRoute(): ReactElement {
  // The landing page is the product's front door, so its title is the product name alone.
  useDocumentTitle('');

  return (
    <div className={styles.page}>
      <div className={styles.intro}>
        <h1>Ravifi</h1>
        <p className={styles.lede}>
          Ravifi is an occasional journal for physical progress. One entry — a snapshot — is a body
          photo taken on one day, together with whichever of a fixed set of measurements you tested
          that day. A timeline, side-by-side comparisons and charts are what you look at afterwards.
        </p>
        <p>
          It is meant for entries made now and then rather than every day. There are no streaks, no
          missing-day warnings and no daily reminders.
        </p>
      </div>

      <nav className={styles.accountNav} aria-label="Account">
        <ul className={styles.accountLinks}>
          <li>
            <Link to="/sign-in">Sign in</Link>
          </li>
          <li>
            <Link to="/create-account">Create account</Link>
          </li>
        </ul>
      </nav>

      <section className={styles.section} aria-labelledby="landing-snapshot">
        <h2 id="landing-snapshot">What a snapshot holds</h2>
        <p>The fields are the same every time, so logging asks you for no decisions:</p>
        <ul className={styles.list}>
          <li>a body photo;</li>
          <li>weight in kilograms;</li>
          <li>chest-to-bar pull-ups;</li>
          <li>strict floor push-ups;</li>
          <li>pistol squats, counted separately for the left and right leg;</li>
          <li>a 1 km run time; and</li>
          <li>optional notes, written in Markdown.</li>
        </ul>
        <p>
          A test you did not do is left blank. Blank means “not tested”, never zero: it produces no
          chart point and no comparison difference. A tested zero is recorded as zero and stays
          different from a blank everywhere.
        </p>
      </section>

      <section className={styles.section} aria-labelledby="landing-views">
        <h2 id="landing-views">What Ravifi shows</h2>
        <ul className={styles.list}>
          <li>
            <span className={styles.term}>Timeline.</span> Every snapshot, newest first, each
            labelled with its project day and its calendar date.
          </li>
          <li>
            <span className={styles.term}>Comparison.</span> Two snapshots side by side, with the
            difference in each measurement both of them recorded.
          </li>
          <li>
            <span className={styles.term}>Charts.</span> One chart per measurement, drawn against
            the project day.
          </li>
        </ul>
      </section>

      <section className={styles.section} aria-labelledby="landing-project">
        <h2 id="landing-project">Projects and day numbers</h2>
        <p>
          A project is a name, a start date and a duration in whole days. The start date is Day 1,
          so every snapshot carries its position in the project — Day 237 of 1000 — beside its
          calendar date. An account has one project at a time.
        </p>
      </section>

      <section className={styles.section} aria-labelledby="landing-privacy">
        <h2 id="landing-privacy">Privacy</h2>
        <p>
          A new profile is private. You can make yours public, which gives it a link anyone can
          open; that link exposes your photos, measurements, notes and project progress. Making it
          private again takes effect immediately.
        </p>
        <p>
          There is no user directory, no profile search and no feed. A public profile is shareable
          by link, not discoverable.
        </p>
      </section>

      <section className={styles.section} aria-labelledby="landing-reminders">
        <h2 id="landing-reminders">Reminders</h2>
        <p>
          Ravifi can remind you once every 50 project days, and that is the only reminder it sends.
          Reminders arrive as notifications from the installed app, so they need Ravifi installed
          and notification permission granted. Installing is optional — the site works in an
          ordinary browser tab. <Link to="/docs/install">Installing Ravifi</Link> has the steps for
          each platform.
        </p>
      </section>

      <section className={styles.section} aria-labelledby="landing-data">
        <h2 id="landing-data">Your data</h2>
        <p>
          Your project, snapshots, notes and photos are stored on the server, which is where they
          are read from; the browser holds no separate copy. You can export the lot as a ZIP archive
          holding a CSV file and your photos, and import that archive back. The format is written
          down at <Link to="/docs/csv-format">CSV and ZIP format</Link>.
        </p>
        <p>
          Deleting your account removes it, your project, your snapshots, your notes and your photos
          from the live service.{' '}
          <Link to="/docs/data-retention">Backups and deletion</Link> explains how long deleted data
          can remain in disaster-recovery backups.
        </p>
      </section>

      <p className={styles.support}>
        Questions, problems and feedback:{' '}
        <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
      </p>
    </div>
  );
}
