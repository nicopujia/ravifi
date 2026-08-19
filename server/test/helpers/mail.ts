/**
 * `MemoryMailer` — records messages instead of opening an SMTP connection. Verification and reset
 * flows read their tokens from here rather than from the database
 * (`architecture/13-testing-strategy.md` § Layer 2).
 */

import type { MailMessage, Mailer } from '../../src/types.js';

const TOKEN_PATTERN = /[?&]token=([A-Za-z0-9_-]+)/;

export class MemoryMailer implements Mailer {
  readonly sent: MailMessage[] = [];

  async send(message: MailMessage): Promise<void> {
    this.sent.push(message);
  }

  /** The most recent message addressed to `email`. */
  lastFor(email: string): MailMessage | undefined {
    for (let index = this.sent.length - 1; index >= 0; index -= 1) {
      const message = this.sent[index];
      if (message && message.to.toLowerCase() === email.toLowerCase()) return message;
    }
    return undefined;
  }

  /** The single-use token carried by the most recent link sent to `email`. */
  tokenFor(email: string): string | undefined {
    const message = this.lastFor(email);
    if (!message) return undefined;
    const source = message.tokenLink ?? message.text;
    const match = TOKEN_PATTERN.exec(source);
    if (match?.[1]) return match[1];
    if (!message.tokenLink) return undefined;
    const tail = message.tokenLink.split('/').pop();
    return tail === '' ? undefined : tail;
  }

  clear(): void {
    this.sent.length = 0;
  }
}
