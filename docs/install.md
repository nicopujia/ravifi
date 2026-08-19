# Installing Ravifi

Ravifi works as an ordinary website. You do not need to install it to create an account, log
snapshots, or look at your progress.

Installing it does two things: it opens Ravifi in its own window instead of a browser tab, and it
makes measurement-day reminders possible. Reminders are delivered as notifications from the
installed app, so they only work once Ravifi is installed and you have granted notification
permission.

## If your browser offers to install it

Some browsers show an install button in the address bar, or offer an **Install** action on this
page. If you see one, use it — that is the whole procedure.

## iPhone and iPad (Safari)

1. Open `https://ravifi.pujia.ar` in Safari. The steps below do not appear in Chrome or Firefox on
   iOS, because on iOS only Safari can install a web app.
2. Tap the **Share** button — the square with an arrow pointing up, in the bottom toolbar.
3. Scroll down the share sheet and tap **Add to Home Screen**.
4. Tap **Add**.

Ravifi now appears on your home screen. Open it from there rather than from Safari; notifications
are only delivered to the installed copy.

## Android (Chrome)

1. Open `https://ravifi.pujia.ar` in Chrome.
2. Tap the **⋮** menu in the top right.
3. Tap **Add to Home screen**, then **Install**.

Chrome often shows an install prompt on its own after you have used the site once.

## Android (Firefox)

1. Tap the **⋮** menu.
2. Tap **Add to Home screen**.

## Desktop (Chrome, Edge, Brave)

Look for the install icon at the right-hand end of the address bar, or open the **⋮** menu and
choose **Install Ravifi**. Desktop Safari uses **File → Add to Dock**.

Desktop Firefox does not support installing web apps. Ravifi still works normally in a Firefox tab,
but reminders will not be delivered there.

## Turning on reminders

After installing, open Ravifi from the home screen or app list and go to **Settings → Reminders**.

Ravifi asks the browser for notification permission when you enable reminders. Your device shows
its own permission prompt — Ravifi cannot grant permission on your behalf, and it will not claim
reminders are on until the browser confirms permission and the server has stored the subscription.

A reminder is scheduled for 8:00 AM local time on every 50th day of your project. Each installation
you enable reminders on receives them separately, so enabling on your phone does not enable them on
your laptop.

### If you denied permission

Once you deny notification permission, the browser stops asking, and Ravifi cannot re-prompt. You
have to change it in the browser's own settings:

- **iOS Safari**: Settings → Notifications → Ravifi.
- **Android Chrome**: long-press the Ravifi icon → App info → Notifications; and in Chrome,
  Settings → Site settings → Notifications.
- **Desktop Chrome/Edge**: click the icon at the left of the address bar → Site settings →
  Notifications.
- **Desktop Safari**: Safari → Settings → Websites → Notifications.

## Working offline

The installed app opens without a connection, and these help pages stay readable. Everything else
needs the network: Ravifi stores your project on the server, so loading your snapshots and creating,
editing, or deleting them all require connectivity. When you are offline Ravifi says so and disables
those actions rather than pretending a change was saved.
