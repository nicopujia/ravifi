/**
 * Structured logging (`architecture/05-server-runtime.md` § Errors and logging).
 *
 * The redaction list is the enforcement mechanism for "never logged: passwords, password hashes,
 * session or reset tokens, email addresses, note text, photo bytes, push keys". It is applied by
 * path at every nesting level a request/response serializer can produce, so an accidental
 * `logger.info({ account })` cannot leak an address.
 */

import { pino, type DestinationStream } from 'pino';
import type { AccountRow, Config, Logger } from '../types.js';

/** Property names that must never reach stdout, in any casing the codebase or SQL rows can use. */
const SECRET_KEYS = [
  'password',
  'passwordConfirmation',
  'newPassword',
  'password_hash',
  'passwordHash',
  'token',
  'tokenHash',
  'token_hash',
  'tokenLink',
  'sessionToken',
  'resetToken',
  'email',
  'emailLower',
  'email_lower',
  'to',
  'notes',
  'notesMarkdown',
  'notes_markdown',
  'photo',
  'photoBytes',
  'buffer',
  'bytes',
  'keys',
  'p256dh',
  'p256dh_key',
  'p256dhKey',
  'auth',
  'auth_key',
  'authKey',
  'endpoint',
  'cookie',
  'authorization',
  'vapidPrivateKey',
  'vapidPublicKey',
  'smtpUrl',
];

/** `a`, `*.a`, `*.*.a`, `*.*.*.a` — deep enough for any serializer shape the server produces. */
function pathsFor(key: string): string[] {
  return [key, `*.${key}`, `*.*.${key}`, `*.*.*.${key}`];
}

export const REDACT_PATHS: string[] = [
  ...SECRET_KEYS.flatMap(pathsFor),
  'req.headers.cookie',
  'req.headers.authorization',
  'request.headers.cookie',
  'res.headers["set-cookie"]',
  'headers.cookie',
  '*.headers.cookie',
];

export const REDACT_CENSOR = '[redacted]';

/**
 * The only account projection allowed in a log line: an opaque id plus two booleans. Username and
 * email are deliberately absent — `accountId` is enough to correlate a journald line with a row.
 */
export function safeAccount(account: AccountRow | null | undefined): Record<string, unknown> | null {
  if (!account) return null;
  return {
    accountId: account.id,
    emailVerified: account.emailVerifiedAt !== null,
    profilePublic: account.profilePublic,
  };
}

/**
 * pino JSON to stdout (journald collects it). `destination` exists for tests, which assert the
 * redaction list actually fires rather than trusting the configuration.
 */
export function createLogger(config: Config, destination?: DestinationStream): Logger {
  const options = {
    level: config.logLevel,
    redact: { paths: REDACT_PATHS, censor: REDACT_CENSOR },
    base: { env: config.env },
    /** ISO instants read better than epoch millis in journald. */
    timestamp: pino.stdTimeFunctions.isoTime,
    serializers: {
      req(request: { id?: string; method?: string; url?: string }) {
        return { reqId: request.id, method: request.method, path: request.url };
      },
      res(reply: { statusCode?: number }) {
        return { status: reply.statusCode };
      },
    },
  };
  return destination ? pino(options, destination) : pino(options);
}
