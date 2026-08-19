/**
 * Outbound transactional mail.
 *
 * Mail is limited to the four essential account messages of `functional/02` § Registration and
 * verification: verification, password reset, password changed, email verified. There is no list,
 * no unsubscribe machinery, no marketing template, no tracking pixel and no remote image — adding
 * one would contradict `functional/02` ("not used for reminders, marketing, or promotional mail")
 * and `architecture/12` § Mail.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import type SMTPTransport from 'nodemailer/lib/smtp-transport/index.js';
import type { Config, Logger, MailMessage, Mailer } from '../types.js';

/** `sink:<directory>` swaps SMTP for files on disk; used by the end-to-end harness. */
export const SINK_URL_PREFIX = 'sink:';
/** `memory:` discards messages; the default in `testConfig`. */
export const MEMORY_URL = 'memory:';

export type MailTemplateInput =
  | { template: 'email_verification'; to: string; username: string; tokenLink: string }
  | { template: 'password_reset'; to: string; username: string; tokenLink: string }
  | { template: 'password_changed'; to: string; username: string }
  | { template: 'email_verified'; to: string; username: string };

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** One plain wrapper for every message: no images, no styles beyond the browser default. */
function htmlDocument(title: string, paragraphs: string[], link?: { href: string; label: string }): string {
  const body = paragraphs.map((line) => `<p>${escapeHtml(line)}</p>`).join('\n');
  const anchor = link
    ? `\n<p><a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a></p>\n<p>${escapeHtml(link.href)}</p>`
    : '';
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>
<body>
<h1>${escapeHtml(title)}</h1>
${body}${anchor}
</body>
</html>`;
}

function textDocument(paragraphs: string[], link?: string, footer?: string): string {
  const parts = [...paragraphs];
  if (link) parts.push(link);
  if (footer) parts.push(footer);
  return `${parts.join('\n\n')}\n`;
}

/** Render one of the four templates into the transport-independent {@link MailMessage}. */
export function renderMail(config: Config, input: MailTemplateInput): MailMessage {
  const support = `Questions? Write to ${config.supportEmail}.`;

  switch (input.template) {
    case 'email_verification': {
      const paragraphs = [
        `Hi ${input.username},`,
        'Confirm this address to finish setting up your Ravifi account. Until you do, Ravifi cannot store a project, snapshots, or photos for you.',
        'This link is valid for 24 hours.',
      ];
      return {
        to: input.to,
        template: input.template,
        subject: 'Confirm your Ravifi email address',
        text: textDocument(paragraphs, input.tokenLink, support),
        html: htmlDocument('Confirm your Ravifi email address', [...paragraphs, support], {
          href: input.tokenLink,
          label: 'Confirm my email address',
        }),
        tokenLink: input.tokenLink,
      };
    }
    case 'password_reset': {
      const paragraphs = [
        `Hi ${input.username},`,
        'Use the link below to choose a new Ravifi password. This link is valid for 1 hour and can be used once.',
        'If you did not ask for this, you can ignore this message: nothing changes until the link is used.',
      ];
      return {
        to: input.to,
        template: input.template,
        subject: 'Reset your Ravifi password',
        text: textDocument(paragraphs, input.tokenLink, support),
        html: htmlDocument('Reset your Ravifi password', [...paragraphs, support], {
          href: input.tokenLink,
          label: 'Choose a new password',
        }),
        tokenLink: input.tokenLink,
      };
    }
    case 'password_changed': {
      const paragraphs = [
        `Hi ${input.username},`,
        'Your Ravifi password was changed just now, and every other signed-in session was signed out.',
        'If this was not you, reply to this message immediately.',
      ];
      return {
        to: input.to,
        template: input.template,
        subject: 'Your Ravifi password was changed',
        text: textDocument(paragraphs, undefined, support),
        html: htmlDocument('Your Ravifi password was changed', [...paragraphs, support]),
      };
    }
    case 'email_verified': {
      const paragraphs = [
        `Hi ${input.username},`,
        'Your email address is confirmed. You can now set up your project and start recording snapshots.',
      ];
      return {
        to: input.to,
        template: input.template,
        subject: 'Your Ravifi email address is confirmed',
        text: textDocument(paragraphs, config.publicOrigin, support),
        html: htmlDocument('Your Ravifi email address is confirmed', [...paragraphs, support], {
          href: config.publicOrigin,
          label: 'Open Ravifi',
        }),
      };
    }
  }
}

/**
 * True when the SMTP URL points at this machine. Only a loopback hop may skip certificate
 * verification; see the constructor of {@link SmtpMailer}.
 */
export function isLoopbackSmtp(smtpUrl: string): boolean {
  let host: string;
  try {
    host = new URL(smtpUrl).hostname;
  } catch {
    return false;
  }
  const bare = host.replace(/^\[|\]$/g, '');
  // Anchored: `startsWith('127.')` would also match `127.0.0.1.evil.example.com`, handing an
  // attacker-chosen host a transport with certificate verification switched off.
  return bare === 'localhost' || bare === '::1' || /^127(?:\.\d{1,3}){3}$/.test(bare);
}

/**
 * Explicit transport options for an SMTP URL.
 *
 * Nodemailer is given host/port/auth rather than the URL itself, because passing
 * `{ url, tls }` silently DROPS the `tls` option — the options parsed out of the URL win, and the
 * transport keeps rejecting the loopback MTA's self-signed certificate. That failure surfaces only
 * as a 500 on registration, since the verification message is what sign-up depends on.
 *
 * Certificate verification is relaxed for a loopback hop ONLY. That connection never leaves the
 * machine, and the MTA performs its own verified TLS on the hop that does reach the internet, so
 * outbound transport security is unchanged. A remote SMTP host keeps full verification.
 */
export function smtpTransportOptions(smtpUrl: string): SMTPTransport.Options {
  const parsed = new URL(smtpUrl);
  const secure = parsed.protocol === 'smtps:';
  const options: SMTPTransport.Options = {
    host: parsed.hostname.replace(/^\[|\]$/g, ''),
    port: parsed.port ? Number(parsed.port) : secure ? 465 : 25,
    secure,
  };
  if (parsed.username) {
    options.auth = {
      user: decodeURIComponent(parsed.username),
      pass: decodeURIComponent(parsed.password),
    };
  }
  if (isLoopbackSmtp(smtpUrl)) {
    options.tls = { rejectUnauthorized: false };
  }
  return options;
}

/** Real SMTP transport. The application knows only `RAVIFI_SMTP_URL` (`architecture/12` § Mail). */
export class SmtpMailer implements Mailer {
  private readonly transporter: Transporter;

  constructor(
    private readonly config: Config,
    private readonly logger: Logger,
  ) {
    this.transporter = nodemailer.createTransport(smtpTransportOptions(config.smtpUrl));
  }

  async send(message: MailMessage): Promise<void> {
    await this.transporter.sendMail({
      from: this.config.mailFrom,
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
    // The recipient address is deliberately absent: `architecture/05` § Errors and logging.
    this.logger.info({ template: message.template }, 'mail sent');
  }
}

/** Writes each message to a file instead of opening a connection; used by the e2e harness. */
export class SinkMailer implements Mailer {
  private counter = 0;

  constructor(private readonly directory: string) {}

  async send(message: MailMessage): Promise<void> {
    await mkdir(this.directory, { recursive: true });
    this.counter += 1;
    const name = `${String(this.counter).padStart(4, '0')}-${message.template}.json`;
    await writeFile(join(this.directory, name), `${JSON.stringify(message, null, 2)}\n`, 'utf8');
  }
}

/** Discards everything; the default for `testConfig` when no fake is injected. */
export class NullMailer implements Mailer {
  async send(): Promise<void> {
    // intentionally empty
  }
}

export function createMailer(config: Config, logger: Logger): Mailer {
  if (config.smtpUrl === MEMORY_URL) return new NullMailer();
  if (config.smtpUrl.startsWith(SINK_URL_PREFIX)) {
    return new SinkMailer(config.smtpUrl.slice(SINK_URL_PREFIX.length));
  }
  return new SmtpMailer(config, logger);
}
