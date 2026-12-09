import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { optionalEnv } from '@northkit/db';
import nodemailer, { type Transporter } from 'nodemailer';
import { filesDir } from '../files/storage';
import { uuidv7 } from '../ids';

// Email (IN-4, K52): NorthKit sends through the CUSTOMER'S OWN mail server, named by two
// environment variables, and through nothing else. It never calls a NorthSpec server
// (CLAUDE.md, never phone home). With no server named, each message is written to an outbox
// folder on the files volume instead, so an install without email still has every reminder
// on disk and nothing is lost; the settings screen says which of the two is happening.
//
//   NORTHKIT_SMTP_URL   smtp://user:pass@mail.example.co.uk:587  (or smtps://... for 465)
//   NORTHKIT_MAIL_FROM  "NorthKit <northkit@example.co.uk>"
//
// The address may carry a password, so it is never logged or shown: the settings screen gets
// the host name only.

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface MailStatus {
  /** 'smtp' when a server is named; 'outbox' when messages go to the files volume. */
  mode: 'smtp' | 'outbox';
  /** The mail server's host name, never its credentials. */
  host: string | null;
  from: string | null;
  /** Where outbox messages are written. */
  outboxDir: string;
}

export interface SentMail {
  mode: 'smtp' | 'outbox';
  /** The message id (SMTP) or the file name (outbox). */
  ref: string;
}

export function outboxDir(): string {
  return path.join(filesDir(), 'outbox');
}

export function mailStatus(): MailStatus {
  const url = optionalEnv('NORTHKIT_SMTP_URL');
  const from = optionalEnv('NORTHKIT_MAIL_FROM') ?? null;
  let host: string | null = null;
  if (url) {
    try {
      host = new URL(url).hostname || null;
    } catch {
      host = null;
    }
  }
  return {
    mode: url && from && host ? 'smtp' : 'outbox',
    host,
    from,
    outboxDir: outboxDir(),
  };
}

const CRLF = '\r\n';
const fold = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();

/** The message as an RFC 5322 file: what the outbox keeps, readable by any mail client. */
export function renderEml(message: MailMessage, from: string, id: string, at: Date): string {
  return [
    `From: ${fold(from)}`,
    `To: ${fold(message.to)}`,
    `Subject: ${fold(message.subject)}`,
    `Date: ${at.toUTCString()}`,
    `Message-ID: <${id}@northkit.local>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    '',
    message.text.replace(/\r?\n/g, CRLF),
    '',
  ].join(CRLF);
}

let transport: Transporter | null = null;

/** Sends one plain-text message through the customer's server, or files it in the outbox. */
export async function sendMail(message: MailMessage, now = new Date()): Promise<SentMail> {
  const status = mailStatus();
  const id = uuidv7();
  if (status.mode === 'smtp') {
    transport ??= nodemailer.createTransport(optionalEnv('NORTHKIT_SMTP_URL'));
    const info = await transport.sendMail({
      from: status.from!,
      to: message.to,
      subject: message.subject,
      text: message.text,
      messageId: `<${id}@northkit.local>`,
    });
    return { mode: 'smtp', ref: String(info.messageId ?? id) };
  }
  const dir = outboxDir();
  await mkdir(dir, { recursive: true });
  const name = `${now.toISOString().replace(/[:.]/g, '-')}-${id}.eml`;
  await writeFile(
    path.join(dir, name),
    renderEml(message, status.from ?? 'NorthKit <northkit@localhost>', id, now),
    'utf8',
  );
  return { mode: 'outbox', ref: name };
}

/** For tests: forget a cached transport after the environment changes. */
export function resetMailTransport(): void {
  transport = null;
}
