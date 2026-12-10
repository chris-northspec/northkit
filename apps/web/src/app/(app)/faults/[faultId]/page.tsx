import type { Metadata } from 'next';
import Link from 'next/link';
import { canDecideFaults, getFault, PROBLEM_LABELS } from '@northkit/core';
import { ItemStatusPill } from '@/components/badges';
import { ActionForm, SelectField, TextAreaField } from '@/components/form/action-form';
import { RecordHeader } from '@/components/record-header';
import { KindChip } from '@/components/ui/kind-icon';
import { ukDay, ukMoment } from '@/lib/format';
import { db } from '@/lib/server/db';
import { orNotFound, routeId } from '@/lib/server/load';
import { requirePermission } from '@/lib/server/session';
import { FaultStatusPill } from '@/components/fault-status-pill';
import { decideFaultAction } from '../actions';

export const metadata: Metadata = { title: 'Fault report' };

/**
 * One fault report (S5-4, A44): what was said, by whom, the photo, the item as it stands, and
 * the Kit Manager's decision: Quarantine (a failed inspection recorded by them, so the
 * database's rule stops the item going out until a passed one is recorded), No fault found
 * (with a note), or Linked to an inspection already recorded. The report never changes the
 * item by itself, and a decision is made once.
 */
export default async function FaultPage({ params }: { params: Promise<{ faultId: string }> }) {
  const session = await requirePermission('inspections.view');
  const fault = await orNotFound(getFault(db(), session.actor, routeId((await params).faultId)));
  const decide = canDecideFaults(session.actor) && fault.status === 'open';

  return (
    <>
      <p className="breadcrumbs">
        <Link href="/faults">Fault reports</Link>
      </p>
      <RecordHeader
        code={fault.reference}
        context={fault.source === 'public' ? 'Reported from a scanned label' : 'Reported by staff'}
        title={`${PROBLEM_LABELS[fault.problem]}: ${fault.assetNumber}`}
        flags={
          <>
            <FaultStatusPill status={fault.status} />
            <ItemStatusPill status={fault.itemStatus as never} />
          </>
        }
        facts={[
          {
            label: 'Item',
            value: (
              <>
                <Link href={`/items/${fault.itemId}`} className="code">
                  {fault.assetNumber}
                </Link>{' '}
                <KindChip kindName={fault.kindName} /> · {fault.siteCode}
              </>
            ),
          },
          { label: 'Reported', value: ukMoment(fault.reportedAt) },
          {
            label: 'Reported by',
            value: fault.reporterName
              ? `${fault.reporterName}${fault.reporterPhone ? ` · ${fault.reporterPhone}` : ''}`
              : 'Not given',
          },
          {
            label: 'Decision',
            value: fault.decidedAt ? `${ukMoment(fault.decidedAt)}` : 'Waiting',
          },
        ]}
      />

      <div className="record-grid">
        <section className="card" aria-labelledby="said-heading">
          <h2 id="said-heading">What was reported</h2>
          <p className="fault-details">
            {fault.details ?? <span className="muted">No further words.</span>}
          </p>
          {fault.hasPhoto ? (
            <figure className="fault-photo">
              {/* The photo route checks the session and the depot; the file's metadata was removed on upload. */}
              {/* eslint-disable-next-line @next/next/no-img-element -- served by our own route, not optimisable */}
              <img src={`/faults/${fault.id}/photo`} alt={`Photo sent with ${fault.reference}`} />
            </figure>
          ) : fault.photoRemovedAt ? (
            <p className="muted small">
              The photo was removed on {ukDay(fault.photoRemovedAt.toISOString().slice(0, 10))}{' '}
              under the retention rule.
            </p>
          ) : null}
          <p className="muted small">
            A fault report is what someone told you. It does not change the item: a person decides
            below, and the database applies the quarantine rule from their decision.
          </p>
        </section>

        <section className="card" aria-labelledby="decision-heading">
          <h2 id="decision-heading">Decision</h2>
          {fault.status !== 'open' ? (
            <dl className="details">
              <dt>Outcome</dt>
              <dd>
                <FaultStatusPill status={fault.status} />
              </dd>
              {fault.decisionNote ? (
                <>
                  <dt>Note</dt>
                  <dd>{fault.decisionNote}</dd>
                </>
              ) : null}
              {fault.decisionRecordId ? (
                <>
                  <dt>Inspection record</dt>
                  <dd>
                    <Link href={`/items/${fault.itemId}#safe-heading`}>
                      On the item’s Safe to use card
                    </Link>
                  </dd>
                </>
              ) : null}
            </dl>
          ) : decide ? (
            <ActionForm
              action={decideFaultAction.bind(null, fault.id)}
              submitLabel="Record the decision"
            >
              <SelectField
                name="kind"
                label="What have you decided?"
                options={[
                  {
                    value: 'quarantine',
                    label:
                      'Quarantine: record a failed inspection; nobody can check it out until a passed one is recorded',
                  },
                  { value: 'no_fault', label: 'No fault found: say what you checked' },
                  ...(fault.records.length
                    ? [{ value: 'link', label: 'Link to an inspection already recorded' }]
                    : []),
                ]}
                defaultValue="quarantine"
              />
              <TextAreaField
                name="note"
                label="Note"
                hint="For No fault found, say what you checked. For Quarantine, anything to add to what was reported."
                maxLength={2000}
              />
              {fault.records.length ? (
                <SelectField
                  name="recordId"
                  label="Inspection record to link"
                  options={[
                    { value: '', label: 'Choose a record' },
                    ...fault.records.map((r) => ({
                      value: r.id,
                      label: `${ukDay(r.inspectedOn)} · ${r.title} · ${r.result}`,
                    })),
                  ]}
                  defaultValue=""
                />
              ) : null}
            </ActionForm>
          ) : (
            <p className="muted">A Kit Manager or Administrator decides what happens next.</p>
          )}
        </section>
      </div>
    </>
  );
}
