/**
 * The mail transport's TLS posture.
 *
 * Registration is gated on a verification message, so a transport that cannot connect takes the
 * whole sign-up flow down with a 500. That is exactly what happened the first time this was
 * deployed: the loopback MTA presents a self-signed certificate and nodemailer rejects it by
 * default, so `POST /api/auth/register` failed with ESOCKET before the account was ever created.
 *
 * The relaxation is scoped to loopback and must stay that way — a real remote SMTP host has to
 * keep full certificate verification, or outbound mail could be intercepted.
 */
import { describe, expect, it } from 'vitest';
import { isLoopbackSmtp, smtpTransportOptions } from '../src/mail/index.js';

describe('isLoopbackSmtp', () => {
  it.each([
    'smtp://127.0.0.1:25',
    'smtp://127.0.0.1',
    'smtp://localhost:25',
    'smtp://127.0.1.1:587',
    'smtp://[::1]:25',
    'smtps://localhost:465',
  ])('treats %s as loopback', (url) => {
    expect(isLoopbackSmtp(url)).toBe(true);
  });

  it.each([
    'smtp://smtp.mail.me.com:587',
    'smtp://smtp.gmail.com:587',
    'smtps://mail.example.com:465',
    'smtp://192.168.1.10:25',
    'smtp://10.0.0.5:25',
    // Not a URL at all, and the sink/memory schemes never reach this code path.
    'memory:',
    'sink:/tmp/mail',
    '',
  ])('does not treat %s as loopback', (url) => {
    expect(isLoopbackSmtp(url)).toBe(false);
  });

  it('is not fooled by a hostname that merely contains a loopback address', () => {
    expect(isLoopbackSmtp('smtp://127.0.0.1.evil.example.com:25')).toBe(false);
    expect(isLoopbackSmtp('smtp://localhost.evil.example.com:25')).toBe(false);
  });
});

describe('smtpTransportOptions', () => {
  it('builds explicit host/port options rather than handing nodemailer the URL', () => {
    // Passing `{ url, tls }` makes nodemailer DROP the tls option, which is the bug this exists to
    // prevent: the loopback certificate is rejected and registration 500s.
    const options = smtpTransportOptions('smtp://127.0.0.1:25');
    expect(options.host).toBe('127.0.0.1');
    expect(options.port).toBe(25);
    expect(options.secure).toBe(false);
    expect(options.tls).toEqual({ rejectUnauthorized: false });
  });

  it('keeps certificate verification on for a remote host', () => {
    const options = smtpTransportOptions('smtp://smtp.mail.me.com:587');
    expect(options.host).toBe('smtp.mail.me.com');
    expect(options.port).toBe(587);
    expect(options.tls).toBeUndefined();
  });

  it('defaults the port from the scheme', () => {
    expect(smtpTransportOptions('smtp://mail.example.com').port).toBe(25);
    expect(smtpTransportOptions('smtps://mail.example.com').port).toBe(465);
    expect(smtpTransportOptions('smtps://mail.example.com').secure).toBe(true);
  });

  it('carries percent-encoded credentials through undecoded-safe', () => {
    const options = smtpTransportOptions('smtp://user%40example.com:p%40ss@mail.example.com:587');
    expect(options.auth).toEqual({ user: 'user@example.com', pass: 'p@ss' });
  });

  it('omits auth when the URL carries none', () => {
    expect(smtpTransportOptions('smtp://127.0.0.1:25').auth).toBeUndefined();
  });

  it('unwraps a bracketed IPv6 host', () => {
    expect(smtpTransportOptions('smtp://[::1]:25').host).toBe('::1');
  });
});
