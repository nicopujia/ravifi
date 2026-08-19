---
summary: Defines the plain public landing page, support and install guidance, private-by-default link-public profiles, no-discovery rules, exposed profile content, and explicit offline behavior.
---

# Landing page, public profiles, PWA installation, and connectivity

## Public landing page

The unauthenticated page at `https://ravifi.pujia.ar` is concise and descriptive. It explains in plain language that Ravifi is an occasional journal combining body photos with a fixed set of fitness measurements, a timeline, comparisons, and charts.

The page must not use:

- hype or exaggerated claims;
- testimonials;
- pricing rhetoric;
- persuasion-oriented copy;
- stereotypical fitness slogans; or
- sales-style calls to action.

It includes understated navigation links labeled `Sign in` and `Create account`.

It also displays `nicolas+ravifi@pujia.ar` as a plain `mailto:` support and feedback link.

## PWA installation guidance

The landing or accessible help content includes concise instructions for installing Ravifi as a PWA.

- Where the browser exposes a native install prompt, Ravifi may present an `Install` action that invokes it.
- Where no native prompt is available, Ravifi explains the device-appropriate add-to-home-screen procedure.
- Instructions distinguish platforms or browsers where their steps differ, including the applicable share-menu or browser-menu route.
- The explanation is practical rather than promotional.

Ravifi remains usable in a normal browser tab; installation is not required for account access. Installation is required for the defined reminder experience.

After installation, Ravifi explains how to enable reminders and grant notification permission. It must not claim permission has been granted before the browser or operating system confirms it.

## Profile privacy

A new account's profile is private by default.

The account owner may explicitly switch the profile between private and public in settings. The control explains that making the profile public exposes body photos, measurements, notes, and project progress to anyone with the link.

Switching from public back to private takes effect immediately for subsequent requests. Signed-out visitors and other accounts must no longer be able to load the profile data or its protected photo resources.

## Public-profile URL and discovery

A public profile has a stable URL based on the account's unique username. Ravifi presents that URL to the owner for copying or sharing.

The URL is accessible without authentication only while the profile is public. A private, deleted, or obsolete username URL returns a generic unavailable result without exposing private data.

After a username change, the old URL stops working and does not redirect to the new URL.

Public means shareable by link, not discoverable. Ravifi provides no:

- public-user directory;
- username or profile search;
- featured-profile list;
- public profile feed; or
- promotional discovery surface.

Public profiles are marked `noindex` for search engines. This applies both through page metadata and, where applicable, response-level robot directives.

## Public-profile content

A public profile exposes all of the following in read-only form:

- username;
- project name, start date, end date, and duration;
- complete newest-first snapshot timeline;
- snapshot body photos;
- project-day and calendar-date labels;
- every filled measurement;
- rendered Markdown notes;
- automatic charts; and
- side-by-side snapshot comparison, including selectors and deltas.

A photo-less imported snapshot appears with a clear no-photo state rather than being hidden.

The following are never public:

- account email;
- password or recovery data;
- notification settings;
- privacy controls;
- project-edit controls;
- snapshot create, edit, import, export, or delete actions; and
- account deletion or other account settings.

## Connectivity and offline state

Ravifi is online-backed rather than offline-first.

The installed PWA shell and static explanatory content may open without a network connection. Loading current account or public-profile data requires connectivity.

When offline, Ravifi:

- shows a clear offline state;
- does not present cached data as confirmed current data;
- disables or fails server-dependent creates, edits, deletes, imports, and exports visibly;
- does not queue snapshot changes for later synchronization; and
- does not claim an operation was saved.

If connectivity is lost while a form is dirty, entered values remain in the current form when possible and can be retried after reconnection. They are not considered persisted until the server confirms success.
