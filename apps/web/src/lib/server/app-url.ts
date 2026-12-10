import 'server-only';
import { headers } from 'next/headers';

/**
 * This install's own address, for links in emails (the fault report sent to Kit Managers):
 * the scheme and host the browser used, or the NORTHKIT_APP_URL the operator set. Never a
 * NorthSpec address: NorthKit does not phone home.
 */
export async function appUrl(): Promise<string | null> {
  const fixed = process.env.NORTHKIT_APP_URL?.trim().replace(/\/+$/, '');
  if (fixed) return fixed;
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host');
  if (!host) return null;
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}
