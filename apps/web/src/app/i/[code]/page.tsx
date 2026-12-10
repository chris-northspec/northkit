import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  can,
  faultTarget,
  getItem,
  incomingTransferFor,
  organisationName,
  PROBLEM_LABELS,
  problemsForKind,
} from '@northkit/core';
import { db } from '@/lib/server/db';
import { currentSession } from '@/lib/server/session';
import { firstValues } from '@/lib/list-filters';
import { publicFaultAction } from './actions';

export const metadata: Metadata = { title: 'Label', robots: { index: false, follow: false } };

/**
 * What a QR label opens (S2-4, LB-2; S5-4, A41 and A42).
 *   - Signed in, with access to the item's depot: the item page.
 *   - Anyone else: ONLY the item's kind and asset number, and the fault report form (unless
 *     the depot has turned public reporting off). Nothing else about the item is shown, and
 *     nothing can be learned by guessing: a changed, forged, shortened or replaced code, and a
 *     code for an item the visitor can't see, all get "Label not recognised" with no details.
 * The form works without JavaScript: a plain POST to a server action, which redirects to the
 * thank-you page or back here with what went wrong. Limits: 10 reports a label an hour, 20 an
 * address an hour, every attempt logged. On the client portal surface (standard 16, 16): the
 * owner's name leads a light bar, one card, plain words, "Powered by NorthSpec" at the foot.
 */
export default async function ScanPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { code } = await params;
  const p = firstValues(await searchParams);
  const [target, session, owner] = await Promise.all([
    faultTarget(db(), code),
    currentSession(),
    organisationName(db()),
  ]);
  if (
    target &&
    session &&
    !session.user.mustChangePassword &&
    !session.user.mfaSetupRequired &&
    can(session.actor, 'items.view')
  ) {
    let visible = false;
    try {
      await getItem(db(), session.actor, target.itemId);
      visible = true;
    } catch {
      // Not an item this person can see: they get the public page, like anyone else.
    }
    if (visible) redirect(`/items/${target.itemId}`);
    const incoming = await incomingTransferFor(db(), session.actor, target.itemId).catch(
      () => null,
    );
    if (incoming) redirect(`/transfers#transfer-${incoming.id}`);
  }
  const problems = target ? problemsForKind(target.kindName) : [];
  const error = p.error;
  const field = p.field;

  return (
    <div className="portal">
      <header className="portal-bar">
        <p className="portal-org">{owner ?? 'The kit’s owner'}</p>
      </header>
      <main className="portal-main" id="main">
        <div className="panel portal-card stack">
          {target && !target.retired ? (
            <>
              <p className="muted">{target.kindName}</p>
              <h1 className="code">{target.assetNumber}</h1>
              {target.publicReportingEnabled ? (
                <>
                  <h2>Report a fault</h2>
                  <p>
                    Tell the owner what’s wrong with this item. If it looks unsafe, don’t use it.
                  </p>
                  {error ? (
                    <p className="form-error" role="alert" tabIndex={-1}>
                      {error}
                    </p>
                  ) : null}
                  <form
                    action={publicFaultAction.bind(null, code)}
                    method="post"
                    encType="multipart/form-data"
                    className="stack form"
                  >
                    <div className="field">
                      <label htmlFor="problem">What’s wrong?</label>
                      <select
                        id="problem"
                        name="problem"
                        defaultValue={p.problem ?? problems[0]}
                        required
                      >
                        {problems.map((pr) => (
                          <option key={pr} value={pr}>
                            {PROBLEM_LABELS[pr]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className={`field${field === 'details' ? ' field-invalid' : ''}`}>
                      <label htmlFor="details">Tell us more</label>
                      <p className="hint" id="details-hint">
                        What you saw, where it is now, and when. Needed if you chose Other.
                      </p>
                      <textarea
                        id="details"
                        name="details"
                        rows={4}
                        maxLength={2000}
                        defaultValue={p.details ?? ''}
                        aria-describedby="details-hint"
                        aria-invalid={field === 'details' ? 'true' : undefined}
                      />
                    </div>
                    <div className={`field${field === 'photo' ? ' field-invalid' : ''}`}>
                      <label htmlFor="photo">Photo (optional)</label>
                      <p className="hint" id="photo-hint">
                        JPEG or PNG up to 5 MB. Location and camera details are removed.
                      </p>
                      <input
                        id="photo"
                        name="photo"
                        type="file"
                        accept="image/jpeg,image/png"
                        capture="environment"
                        aria-describedby="photo-hint"
                        aria-invalid={field === 'photo' ? 'true' : undefined}
                      />
                    </div>
                    <div className="form-grid">
                      <div className="field">
                        <label htmlFor="name">Your name (optional)</label>
                        <input
                          id="name"
                          name="name"
                          type="text"
                          maxLength={120}
                          autoComplete="name"
                          defaultValue={p.name ?? ''}
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="phone">Phone (optional)</label>
                        <p className="hint" id="phone-hint">
                          So the owner can ask you more.
                        </p>
                        <input
                          id="phone"
                          name="phone"
                          type="tel"
                          maxLength={40}
                          autoComplete="tel"
                          aria-describedby="phone-hint"
                          defaultValue={p.phone ?? ''}
                        />
                      </div>
                    </div>
                    <div className="form-actions">
                      <button type="submit" className="button button-primary">
                        Send the report
                      </button>
                    </div>
                  </form>
                  <p className="muted small">
                    Your report goes to the people who look after this kit. It is kept with the
                    item, with your name and number if you gave them, so they can follow it up.
                  </p>
                </>
              ) : (
                <p className="muted">To report a fault with this item, tell the owner directly.</p>
              )}
            </>
          ) : (
            <>
              <h1>Label not recognised</h1>
              <p>
                This label isn’t recognised. It may have been replaced, or damaged. Ask the owner of
                the kit.
              </p>
            </>
          )}
          <p>
            <Link href="/login">Sign in</Link>
            {' · '}
            <span className="muted">Works here? Signing in opens the item.</span>
          </p>
        </div>
      </main>
      <footer className="foot powered-by">Powered by NorthSpec</footer>
    </div>
  );
}
