import type { Metadata } from 'next';
import Link from 'next/link';
import { faultTarget, organisationName } from '@northkit/core';
import { db } from '@/lib/server/db';
import { firstValues } from '@/lib/list-filters';

export const metadata: Metadata = { title: 'Report sent', robots: { index: false, follow: false } };

/** After a no-login fault report (S5-4): what happens next, and not to use the item if unsafe. */
export default async function ThanksPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { code } = await params;
  const { ref } = firstValues(await searchParams);
  const [target, owner] = await Promise.all([faultTarget(db(), code), organisationName(db())]);
  const reference = ref && /^FR-\d{6}$/.test(ref) ? ref : null;
  return (
    <div className="portal">
      <header className="portal-bar">
        <p className="portal-org">{owner ?? 'The kit’s owner'}</p>
      </header>
      <main className="portal-main" id="main">
        <div className="panel portal-card stack">
          <h1>Thank you. Your report has been sent.</h1>
          {reference ? (
            <p>
              Its reference is <span className="code">{reference}</span>
              {target ? (
                <>
                  , for <span className="code">{target.assetNumber}</span>
                </>
              ) : null}
              .
            </p>
          ) : null}
          <h2>What happens next</h2>
          <p>
            The people who look after this kit have been told. One of them will look at the item and
            decide what to do; if you gave a name and number, they may call you.
          </p>
          <p className="notice notice-warning" role="note">
            <strong>If the item looks unsafe, don’t use it.</strong> Put it aside where nobody else
            will pick it up and tell whoever is in charge where you are.
          </p>
          <p>
            <Link href={`/i/${encodeURIComponent(code)}`}>Back to the label</Link>
          </p>
        </div>
      </main>
      <footer className="foot powered-by">Powered by NorthSpec</footer>
    </div>
  );
}
