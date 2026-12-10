import Link from 'next/link';
import { Download, FileCheck2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { RULE_LABELS, type ItemSafety, type ScheduleRow } from '@northkit/core';
import { ActionForm, DocumentField, Field, SelectField } from '@/components/form/action-form';
import { StatusPill } from '@/components/badges';
import { StageRail } from '@/components/stage-rail';
import { TimeChip } from '@/components/time-chip';
import { CardHead, Person } from '@/components/ui/primitives';
import { stagesAt, type Stage } from '@/lib/record-stages';
import { n, plural, ukDay, ukMoment } from '@/lib/format';
import { addCertificateAction } from '@/app/(app)/inspections/actions';

// The item page's Safe to use card (S4, IN-1 to IN-6): what people recorded about the item,
// what is due and when, any defect standing against it, and the certificates kept for it.
// The words are "recorded", "due", "in date", "reported by"; never "certified" or
// "compliant" as NorthKit's own verdict (CLAUDE.md, the boundary).

/** The inspection rail: where the item is between one recorded inspection and the next. */
export function inspectionStages(safety: ItemSafety): Stage[] {
  const order = [
    { key: 'recorded', label: 'Recorded' },
    { key: 'in_date', label: 'In date' },
    { key: 'due_soon', label: 'Due soon' },
    { key: 'due', label: 'Due' },
  ];
  if (safety.quarantine)
    return stagesAt(
      [
        { key: 'defect', label: 'Defect recorded' },
        { key: 'quarantined', label: 'Quarantined' },
        { key: 'cleared', label: 'Passed inspection recorded' },
      ],
      'quarantined',
      { problem: true, note: 'can’t be issued' },
    );
  if (!safety.schedules.length) return stagesAt(order, 'recorded', { note: 'no schedule' });
  const worst = safety.schedules.reduce((a, b) => (a.daysLeft < b.daysLeft ? a : b));
  if (worst.state === 'overdue')
    return stagesAt(order, 'due', {
      problem: true,
      note: `${plural(-worst.daysLeft, 'day')} overdue`,
    });
  if (worst.state === 'due_soon')
    return stagesAt(order, 'due_soon', { note: `in ${plural(worst.daysLeft, 'day')}` });
  return stagesAt(order, 'in_date');
}

function StatePill({ state }: { state: ScheduleRow['state'] }) {
  if (state === 'overdue') return <StatusPill label="Overdue" tone="danger" />;
  if (state === 'due_soon') return <StatusPill label="Due soon" tone="warning" />;
  return <StatusPill label="In date" tone="success" />;
}

export function SafeToUse({
  safety,
  itemId,
  assetNumber,
  canRecord,
  retired,
  now,
}: {
  safety: ItemSafety;
  itemId: string;
  assetNumber: string;
  canRecord: boolean;
  retired: boolean;
  now: Date;
}) {
  const q = safety.quarantine;
  const overdue = safety.schedules.filter((s) => s.state === 'overdue');
  const soon = safety.schedules.filter((s) => s.state === 'due_soon');
  const title = q
    ? 'Quarantined: a defect is recorded'
    : overdue.length
      ? `${overdue.length === 1 ? 'An inspection is' : `${n(overdue.length)} inspections are`} overdue`
      : soon.length
        ? `${soon.length === 1 ? 'An inspection is' : `${n(soon.length)} inspections are`} due soon`
        : safety.schedules.length
          ? 'In date'
          : 'No inspection schedule';
  const current = safety.certificates.filter((c) => c.current);
  return (
    <section className="card safe-card" aria-labelledby="safe-heading">
      <CardHead
        icon={q || overdue.length ? ShieldAlert : ShieldCheck}
        eyebrow="Safe to use"
        headingId="safe-heading"
        title={title}
        meta="What people recorded about this item. NorthKit keeps the records and the due dates; the competent person decides the result."
      />
      <StageRail label="Inspection" stages={inspectionStages(safety)} />

      {q ? (
        <div className="notice notice-critical" role="status">
          <p>
            <strong>Defect:</strong> {q.defectNotes}
          </p>
          <p>
            Reported by <Person name={q.reportedBy} /> {ukMoment(q.openedAt, now)}. It can’t be
            checked out until a passed inspection is recorded.
          </p>
        </div>
      ) : null}
      {safety.certificateExpired ? (
        <p className="notice notice-warning">
          A current certificate has <strong>expired</strong>: this item shows as out of date until
          the new one is recorded.
        </p>
      ) : null}

      {canRecord && !retired ? (
        <p className="row">
          <Link
            className={`button${q || overdue.length ? ' button-primary' : ''}`}
            href={`/inspections/record?item=${itemId}`}
          >
            Record inspection
          </Link>
        </p>
      ) : null}

      <h3 className="card-subtitle">Due</h3>
      {safety.schedules.length === 0 ? (
        <p className="muted">
          This kind has no scheduled inspection rules, so nothing falls due. Pre-use checks, if the
          kind asks for them, are recorded at check-out.
        </p>
      ) : (
        <div className="table-wrap" role="region" aria-label="Inspections due" tabIndex={0}>
          <table className="table table-cards">
            <thead>
              <tr>
                <th scope="col">Inspection</th>
                <th scope="col">Due</th>
                <th scope="col">Last recorded</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {safety.schedules.map((s) => (
                <tr key={s.id}>
                  <td className="cell-first">
                    <span className="cell-main">{s.title}</span>
                    <span className="cell-sub">
                      {s.ruleType === 'other' ? 'Other inspection' : RULE_LABELS[s.ruleType]}
                      {s.required ? ' · required' : ''}
                    </span>
                  </td>
                  <td data-label="Due">
                    <span className="num">{ukDay(s.dueOn)}</span> <StatePill state={s.state} />{' '}
                    {s.state !== 'in_date' ? <TimeChip dueOn={s.dueOn} now={now} /> : null}
                  </td>
                  <td data-label="Last recorded" className="num">
                    {s.lastInspectedOn
                      ? ukDay(s.lastInspectedOn)
                      : `Not yet (from ${s.basis === 'purchase' ? 'the purchase date' : 'when it was added'})`}
                  </td>
                  <td data-label="Actions" className="row-menu-cell">
                    {canRecord && !retired ? (
                      <div className="row-actions">
                        <Link
                          className="button"
                          href={`/inspections/record?item=${itemId}&schedule=${s.id}`}
                        >
                          Record result
                        </Link>
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h3 className="card-subtitle">
        <FileCheck2 size={16} className="icon" aria-hidden="true" /> Certificates and reports
      </h3>
      {safety.certificates.length === 0 ? (
        <p className="muted">None kept yet.</p>
      ) : (
        <ul className="plain stack cert-list">
          {safety.certificates.map((c) => (
            <li key={c.id} className="row">
              <span className="grow">
                <strong>{c.title}</strong>
                {c.issuer ? <> · {c.issuer}</> : null}
                {c.reference ? (
                  <>
                    {' '}
                    · <span className="code">{c.reference}</span>
                  </>
                ) : null}
                <br />
                <span className="muted small">
                  Issued {ukDay(c.issuedOn)}
                  {c.expiresOn ? <>, expires {ukDay(c.expiresOn)}</> : ', no expiry'}
                </span>{' '}
                {!c.current ? (
                  <StatusPill label="Replaced" />
                ) : c.expired ? (
                  <StatusPill label="Expired" tone="danger" />
                ) : (
                  <StatusPill label="Current" tone="success" />
                )}
              </span>
              <a className="button" href={`/certificates/${c.id}`}>
                <Download size={16} className="icon" aria-hidden="true" />
                Download
              </a>
            </li>
          ))}
        </ul>
      )}
      {canRecord && !retired ? (
        <details className="space-above">
          <summary>Add a certificate or report</summary>
          <ActionForm
            submitClassName="button"
            action={addCertificateAction.bind(null, itemId)}
            submitLabel="Keep it against the item"
            pendingLabel="Uploading…"
          >
            <DocumentField
              name="certificate"
              label="File"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              multiple={false}
              hint="PDF, JPEG, PNG or WebP, up to 20 MB. Where and when a photo was taken is removed."
            />
            <div className="form-grid">
              <Field name="title" label="What it is" required maxLength={100} />
              <Field name="issuer" label="Issued by" maxLength={100} />
              <Field name="reference" label="Reference on it" maxLength={100} />
              <Field name="issuedOn" label="Issued on" type="date" required />
              <Field name="expiresOn" label="Expires on" type="date" />
              {current.length ? (
                <SelectField
                  name="replacesId"
                  label="Replaces"
                  options={[
                    { value: '', label: 'Nothing: it is an extra one' },
                    ...current.map((c) => ({
                      value: c.id,
                      label: `${c.title}, issued ${ukDay(c.issuedOn)}`,
                    })),
                  ]}
                />
              ) : null}
            </div>
          </ActionForm>
        </details>
      ) : null}

      <h3 className="card-subtitle">Recorded</h3>
      {safety.records.length === 0 ? (
        <p className="muted">No inspection recorded yet.</p>
      ) : (
        <ol className="timeline">
          {safety.records.map((r) => (
            <li key={r.id}>
              <span className="timeline-when num">{ukDay(r.inspectedOn)}</span>
              <span className="timeline-what">
                <strong>{r.title}</strong>{' '}
                {r.result === 'passed' ? (
                  <StatusPill label="Passed" tone="success" />
                ) : (
                  <StatusPill label="Failed" tone="danger" />
                )}{' '}
                · reported by {r.inspector}
                {r.checklist ? (
                  <>
                    {' '}
                    · {n(r.checklist.filter((a) => a.ok).length)} of {n(r.checklist.length)} OK
                    {r.checklist.some((a) => !a.ok) ? (
                      <>
                        {' '}
                        (
                        {r.checklist
                          .filter((a) => !a.ok)
                          .map((a) => a.line)
                          .join(', ')}
                        )
                      </>
                    ) : null}
                  </>
                ) : null}
                {r.correctsRecordId ? ' · corrects an earlier record' : null}
                {canRecord ? (
                  <>
                    {' · '}
                    <Link href={`/inspections/record?item=${itemId}&corrects=${r.id}`}>
                      Correct this record
                    </Link>
                  </>
                ) : null}
                {r.defectNotes ? (
                  <span className="timeline-note">Defect: {r.defectNotes}</span>
                ) : null}
                {r.notes ? <span className="timeline-note">“{r.notes}”</span> : null}
              </span>
            </li>
          ))}
        </ol>
      )}
      {safety.preUse ? (
        <details className="space-above">
          <summary>Pre-use check this kind asks for at check-out</summary>
          <ul>
            {safety.preUse.lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </details>
      ) : null}
      <p className="muted small">
        Submitted records are never edited; a correction is a new record linked to the first. The
        asset {assetNumber} is quarantined by a failed result and released only by a passed one,
        both recorded by a person.
      </p>
    </section>
  );
}
