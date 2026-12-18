#!/usr/bin/env python3
"""Move bounce notices for Ravifi's own emails out of the inbox and into Trash.

Ravifi sends through iCloud as nicolas@pujia.ar, and Apple only lets an account send from its
own addresses, all of which land in one inbox. So when someone signs up with an address that
cannot receive mail, iCloud's "Undelivered Mail Returned to Sender" notice lands in Nico's
inbox. This job, run every few minutes by ravifi-bounce-cleanup.timer, moves exactly those
notices (from Apple's mailer daemon, about a message that left ravifi.pujia.ar) to Trash.
Nothing is deleted permanently; anything else in the inbox is left alone.

Reads ICLOUD_APP_PASSWORD from the environment or from ~/.env.
"""
import imaplib
import os
import re
import sys
from datetime import date, timedelta
from pathlib import Path

HOST = "imap.mail.me.com"
USER = os.environ.get("RAVIFI_BOUNCE_IMAP_USER", "nicolaspujia@icloud.com")
TRASH = "Deleted Messages"
MARKER = b"ravifi.pujia.ar"


def password() -> str:
    value = os.environ.get("ICLOUD_APP_PASSWORD")
    if not value:
        env = Path.home() / ".env"
        for line in env.read_text().splitlines():
            m = re.match(r"\s*(?:export\s+)?ICLOUD_APP_PASSWORD=(.*)", line)
            if m:
                value = m.group(1).strip().strip("'\"")
    if not value:
        sys.exit("ICLOUD_APP_PASSWORD not found")
    return re.sub(r"\s", "", value)


def main() -> None:
    since = (date.today() - timedelta(days=3)).strftime("%d-%b-%Y")
    imap = imaplib.IMAP4_SSL(HOST)
    imap.login(USER, password())
    imap.select("INBOX")
    _, data = imap.uid("SEARCH", None, f'(FROM "mailer-daemon" SINCE {since})')
    moved = 0
    for uid in (data[0] or b"").split():
        _, parts = imap.uid("FETCH", uid, "(BODY.PEEK[])")
        raw = b"".join(p[1] for p in parts if isinstance(p, tuple))
        if MARKER not in raw:
            continue
        status, _ = imap.uid("MOVE", uid, f'"{TRASH}"')
        if status != "OK":
            imap.uid("COPY", uid, f'"{TRASH}"')
            imap.uid("STORE", uid, "+FLAGS", r"(\Deleted)")
            imap.expunge()
        moved += 1
    imap.logout()
    print(f"moved {moved} Ravifi bounce notice(s) to {TRASH}")


if __name__ == "__main__":
    main()
