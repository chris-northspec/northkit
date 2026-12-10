import type { Metadata } from 'next';
import Link from 'next/link';
import { getItem, PROBLEM_LABELS, problemsForKind } from '@northkit/core';
import { ActionForm, SelectField, TextAreaField } from '@/components/form/action-form';
import { ItemStatusPill } from '@/components/badges';
import { firstValues } from '@/lib/list-filters';
import { db } from '@/lib/server/db';
import { isUuid, orNotFound } from '@/lib/server/load';
import { requirePermission } from '@/lib/server/session';
import { reportFaultAction } from '../actions';

export const metadata: Metadata = { title: 'Report a fault' };

/**
 * Staff report a fault on an item (S5-4): the same short form as the label, signed in, so the
 * report carries their name. It does not change the item; a Kit Manager decides.
 */
export default async function NewFaultPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requirePermission('inspections.create');
  const { item: itemId } = firstValues(await searchParams);
  if (!itemId || !isUuid(itemId))
    return (
      <>
        <p className="breadcrumbs">
          <Link href="/faults">Fault reports</Link>
        </p>
        <h1>Report a fault</h1>
        <p className="notice notice-info">Open the item first, then choose Report a fault.</p>
      </>
    );
  const detail = await orNotFound(getItem(db(), session.actor, itemId));
  const problems = problemsForKind(detail.kindName);
  return (
    <>
      <p className="breadcrumbs">
        <Link href="/items">Items</Link> ·{' '}
        <Link href={`/items/${itemId}`}>{detail.item.asset_number}</Link>
      </p>
      <div className="page-head">
        <div className="page-head-text">
          <p className="page-head-meta">
            {detail.kindName} · {detail.siteCode}
          </p>
          <h1>Report a fault on {detail.item.asset_number}</h1>
          <p>
            <ItemStatusPill status={detail.item.status} />
          </p>
        </div>
      </div>
      <section className="panel form-panel">
        <ActionForm action={reportFaultAction.bind(null, itemId)} submitLabel="Send the report">
          <SelectField
            name="problem"
            label="What’s wrong?"
            options={problems.map((p) => ({ value: p, label: PROBLEM_LABELS[p] }))}
            defaultValue={problems[0]}
          />
          <TextAreaField
            name="details"
            label="Tell us more"
            hint="What you saw, where, and when. Needed if you chose Other."
            maxLength={2000}
          />
        </ActionForm>
        <p className="muted small">
          The report goes to the depot’s Kit Managers. The item stays as it is until one of them
          records a decision. If it is unsafe, don’t use it and tell your supervisor now.
        </p>
      </section>
    </>
  );
}
