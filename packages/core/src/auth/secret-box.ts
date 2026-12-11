import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { requireEnv } from '@northkit/db';

// AES-256-GCM for secrets stored in the database (TOTP seeds). Format:
// v1.<iv>.<tag>.<ciphertext>, each part base64url.
function key(): Buffer {
  const raw = Buffer.from(requireEnv('NORTHKIT_SECRET_KEY'), 'base64');
  if (raw.length !== 32) throw new Error('NORTHKIT_SECRET_KEY must be 32 bytes, base64-encoded.');
  return raw;
}

export function sealSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv, cipher.getAuthTag(), body]
    .map((p) => (typeof p === 'string' ? p : p.toString('base64url')))
    .join('.');
}

/**
 * The sealed secret was made under a different NORTHKIT_SECRET_KEY: a backup restored onto a
 * server with its own fresh key, or a rotated key (admin guide, sections 8 and 15). The codes
 * cannot be checked until the old key is back or the person's two-factor sign-in is reset.
 */
export class SecretKeyMismatchError extends Error {
  constructor() {
    super('The secret was sealed under a different NORTHKIT_SECRET_KEY.');
    this.name = 'SecretKeyMismatchError';
  }
}

/** What a person sees when their two-factor code cannot be checked for that reason. */
export const SECRET_KEY_MISMATCH_MESSAGE =
  'This server can’t check two-factor codes: its secret key isn’t the one the codes were set up with. Tell your administrator.';

export function openSecret(sealed: string): string {
  const [version, iv, tag, body] = sealed.split('.');
  if (version !== 'v1' || !iv || !tag || !body) throw new Error('Unrecognised sealed secret.');
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  try {
    return Buffer.concat([
      decipher.update(Buffer.from(body, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    // AES-GCM refuses the tag: the key is not the one that sealed it.
    throw new SecretKeyMismatchError();
  }
}
