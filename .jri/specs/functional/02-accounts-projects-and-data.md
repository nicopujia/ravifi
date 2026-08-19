---
summary: Specifies open registration, verification, authentication, one-project setup and editing, username changes, ownership, deletion, and backup-retention outcomes.
---

# Accounts, projects, and data lifecycle

## Registration and verification

Registration is open to anyone and does not require an invitation.

A new account supplies:

- a unique username;
- an email address; and
- a password.

The username is the account's public display identifier and the basis of its public-profile URL. Registration must reject a username already assigned to another account.

Ravifi sends an email-verification message after registration. Until verification succeeds, the account may authenticate for verification-related purposes but must not create or store a project, snapshots, or snapshot photos. The verification flow must support requesting another verification message when necessary.

Email is used only for essential transactional account messages, including email verification, password recovery, and necessary account-security messages. It is not used for reminders, marketing, or promotional mail.

## Authentication

Ravifi provides:

- email-and-password sign-in;
- secure password recovery through the account email;
- sign-out; and
- invalid or expired recovery-link handling that does not change the password.

Private application pages and private media require authentication. Signing into one account must never expose another account's project, snapshots, photos, exports, or account controls.

The only exception to private account access is the deliberately enabled public profile described in `06-public-experience-and-pwa.md`.

## Project setup

After email verification, an account with no active project must complete project setup before entering snapshots. Setup asks for project name, start date, and positive whole-number duration.

A compatible Ravifi CSV or ZIP import may establish the project during setup instead of manual entry, as defined in `07-import-export.md`.

An account has only one active project. Ravifi does not present a project switcher or create additional concurrent projects.

## Editing the active project

The owner may edit the active project's name, start date, and duration.

Before accepting a changed start date or duration, Ravifi calculates the proposed inclusive date range. The change is rejected if any existing snapshot date would fall outside that range. The rejection must explain that existing snapshots block the change and identify the affected dates.

After a successful start-date or duration change:

- every snapshot's displayed project-day number is recalculated from its unchanged calendar date;
- chart x-coordinates are recalculated;
- comparison and timeline labels are recalculated;
- future 50-day reminder dates are recalculated; and
- already elapsed reminder dates do not generate retroactive notifications.

Changing only the project name does not alter snapshots or reminder dates.

## Username changes

An account owner may change the username to another available username.

Before confirmation, Ravifi warns that:

- the public-profile URL will change; and
- the previous URL will stop working.

After the change, the old public-profile URL must not redirect to the new one. If the profile is public, it becomes available at the new username-based URL. The account email is never exposed by this process.

## Server-backed data behavior

Project, snapshot, note, metric, and photo data are durably persisted by the hosted service and associated with the owning account. The browser or installed PWA is not the authoritative store.

Creating, editing, deleting, importing, exporting, or loading current account data requires connectivity. Ravifi must not report success until the server-backed operation succeeds.

## Account deletion

An authenticated user may permanently delete their own account from account settings.

Deletion uses a dedicated destructive flow that:

1. explains that the account, active project, snapshots, notes, and photos will be removed;
2. warns that the action is irreversible through the live service;
3. requires recent authentication by entering the current password;
4. requires typing the current username exactly; and
5. requires a final explicit destructive confirmation.

A successful deletion immediately:

- invalidates the account's active sessions;
- removes the account and its project, snapshots, notes, and photos from the live service;
- removes public access to the profile and photo URLs; and
- prevents further sign-in to that deleted account.

## Backups and deletion retention

Automated disaster-recovery backups must cover both structured application data and snapshot photos and must permit practical recovery of the service.

Deleting an account does not require historical backup archives to be surgically rewritten. Deleted data may remain in disaster-recovery backups until it ages out under the configured retention cycle. Backup schedule, retention length, and backup tools are operationally delegated, but the retention policy must be documented.

A retained backup must never be used to selectively reactivate or recover a deleted account. A disaster-recovery event must not make a previously deleted account available again as an active account.

User-requested ZIP exports are independent portable backups and are not deleted by Ravifi after the user downloads them.
