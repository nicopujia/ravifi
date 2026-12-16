# Backups and what deletion means

Ravifi keeps automated disaster-recovery backups so the service can be rebuilt if the server fails.
This page is the written statement of what those backups cover, how long they are kept, and what
happens to your data when you delete your account.

## What is backed up

A backup runs once a day, at 03:30 server local time. It covers:

- the database — accounts, snapshots, measurements, notes, and the devices you turned notifications
  on for; and
- the snapshot photo files.

Backups exist to restore the whole service after a failure. They are not a per-user undo feature.

## How long backups are kept

- the last 14 daily backups;
- a weekly backup for the last 8 weeks; and
- a monthly backup for the last 6 months.

Anything older is deleted. In practice that means data can persist in backup archives for up to
roughly six months after it is removed from the live service.

## Deleting your account

Deleting your account removes your account, your snapshots, your notes, and your photos from the
live service immediately. Your sessions are invalidated, your public profile and photo links stop
working, notifications stop, and you cannot sign in again.

Historical backup archives are not rewritten to erase you from them. Your data ages out of those
archives on the retention cycle above and is then gone.

A retained backup is never used to bring a deleted account back. If the service ever has to be
restored from a backup, the restore replays the whole service, and any account deleted after that
backup was taken is deleted again as part of the restore procedure. There is no procedure for
extracting one account out of an archive, and none will be written.

## Your own backups

The ZIP export in **Settings → Import and export** is yours to keep. It contains every snapshot and
every photo, in a documented format you can read without Ravifi. Ravifi never deletes a copy you
have downloaded, and deleting your account does not affect it.

Exporting regularly is the reliable way to keep a copy of your own journal.
