import type { Metadata } from 'next';
import Link from 'next/link';
import { getItem, itemSafety, RULE_LABELS, RULE_TYPES, today } from '@northkit/core';
import {
  ActionForm,
  CheckField,
  DocumentField,
  Field,
  SelectField,
  TextAreaField,
} from '@/components/form/action-form';
import { ItemStatusPill } from '@/components/badges';
import { Described } from '@/components/described';
import { firstValues } from '@/lib/list-filters';
import { ukDay } from '@/lib/format';
import { db } from '@/lib/server/db';
import { isUuid, orNotFound } from '@/lib/server/load';
import { requirePermission } from '@/lib/server/session';
import { recordInspectionAction } from '../actions';

export const metadata: Metadata = { title: 'Record an inspection' };

const TYPE_OPTIONS = RULE_TYPES.filter((t) => t !== 'pre_use').map((t) => ({
  value: t,
  label: t === 'other' ? 'Other inspection' : RULE_LABELS[t],
}));

/**
 * Record an inspection, examination, test or calibration (IN-2, A12): the result a
 * competent person found, who they were, when, and their report if there is one. One
 * primary action. The database quarantines on a failed result, clears a quarantine on a
 * passed one and moves the due date; this screen only writes down what happened.
 */
export default async function RecordInspectionPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requirePermission('inspections.edit');
  const { item: itemId, schedule: scheduleId, corrects } = firstValues(await searchParams);
  if (!itemId || !isUuid(itemId))
    return (
      <>
        <p className="breadcrumbs">
          <Link href="/inspections">Inspections</Link>
        </p>
        <h1>Record an inspection</h1>
        <p className="notice notice-info">
          Open the item first, then choose Record inspection, or pick a row on the{' '}
          <Link href="/inspections">Inspections</Link> list.
        </p>
      </>
    );
  const [detail, safety] = await Promise.all([
    orNotFound(getItem(db(), session.actor, itemId)),
    orNotFound(itemSafety(db(), session.actor, itemId)),
  ]);
  const { item } = detail;
  const schedule = scheduleId ? safety.schedules.find((s) => s.id === scheduleId) : undefined;
  const corrected = corrects ? safety.records.find((r) => r.id === corrects) : undefined;
  const zone = 'Europe/London';
  const todayHere = today(new Date(), zone);

  return (
    <>
      <p className="breadcrumbs">
        <Link href="/inspections">Inspections</Link> ·{' '}
        <Link href={`/items/${item.id}`}>{item.asset_number}</Link>
      </p>
      <div className="page-head">
        <div className="page-head-text">
          <p className="page-head-meta">
            {detail.kindName} · {detail.siteCode} · <ItemStatusPill status={item.status} />
          </p>
          <h1>
            Record an inspection of <span className="code">{item.asset_number}</span>
          </h1>
        </div>
      </div>
      {safety.quarantine ? (
        <p className="notice notice-warning">
          <strong>Quarantined</strong> since {ukDay(safety.quarantine.openedAt.toISOString())}:{' '}
          {safety.quarantine.defectNotes} (reported by {safety.quarantine.reportedBy}). A passed
          result here puts it back in use; a failed one keeps it out.
        </p>
      ) : null}

      <ActionForm
        action={recordInspectionAction}
        submitLabel="Record the result"
        submitClassName="button button-primary"
        pendingLabel="Recording…"
      >
        <input type="hidden" name="itemId" value={item.id} />
        {schedule ? <input type="hidden" name="scheduleId" value={schedule.id} /> : null}
        {corrected ? <input type="hidden" name="correctsRecordId" value={corrected.id} /> : null}
        {corrected ? (
          <p className="notice notice-info">
            <strong>Correcting the record of {ukDay(corrected.inspectedOn)}</strong> (
            {corrected.title}, {corrected.result}). The first record stays as it was; this one is
            linked to it as the correction, and the item’s status and due dates follow the new
            result.
          </p>
        ) : null}

        <Described
          headingId="what-heading"
          title="What was inspected"
          about={
            schedule
              ? `${schedule.title}, due ${ukDay(schedule.dueOn)}${schedule.lastInspectedOn ? `, last recorded ${ukDay(schedule.lastInspectedOn)}` : ''}. A passed result moves the due date on by the kind’s interval.`
              : 'An inspection outside the schedule, or for a kind with no rule. Choose a schedule from the item page to move its due date on.'
          }
        >
          {schedule ? (
            <>
              <input type="hidden" name="ruleType" value={schedule.ruleType} />
              <p>
                <strong>{schedule.title}</strong>{' '}
                <span className="muted">
                  (
                  {schedule.ruleType === 'other'
                    ? 'Other inspection'
                    : RULE_LABELS[schedule.ruleType]}
                  )
                </span>
              </p>
            </>
          ) : (
            <div className="form-grid">
              <SelectField
                name="ruleType"
                label="Type"
                options={TYPE_OPTIONS}
                defaultValue="puwer"
              />
              <Field
                name="title"
                label="Name"
                hint="Leave blank to use the type’s usual name."
                maxLength={100}
              />
            </div>
          )}
          <Field
            name="inspectedOn"
            label="Date of inspection"
            type="date"
            defaultValue={todayHere}
            max={todayHere}
            required
          />
        </Described>

        <Described
          headingId="result-heading"
          title="The result"
          about="What the competent person found. A failed result quarantines the item until a passed inspection is recorded; say what the defect is, so the next person knows what to look for."
        >
          <fieldset className="field">
            <legend>Result</legend>
            <div className="choice-row">
              <label className="choice">
                <input type="radio" name="result" value="passed" required />
                <span>Passed</span>
              </label>
              <label className="choice">
                <input type="radio" name="result" value="failed" />
                <span>Failed: defect found</span>
              </label>
            </div>
          </fieldset>
          <TextAreaField
            name="defectNotes"
            label="Defect (needed for a failed result)"
            rows={3}
            maxLength={2000}
          />
          <TextAreaField name="notes" label="Notes" rows={3} maxLength={2000} />
        </Described>

        <Described
          headingId="who-heading"
          title="Who inspected"
          about="You, or an external competent person named with their company. Their name goes on the record as the person who reported the result; NorthKit records it, it never certifies."
        >
          <fieldset className="field">
            <legend>Inspector</legend>
            <div className="choice-row">
              <label className="choice">
                <input type="radio" name="inspector" value="me" defaultChecked />
                <span>Me, {session.user.displayName}</span>
              </label>
              <label className="choice">
                <input type="radio" name="inspector" value="external" />
                <span>An external competent person</span>
              </label>
            </div>
          </fieldset>
          <div className="form-grid">
            <Field name="inspectorName" label="Their name" maxLength={100} />
            <Field name="inspectorCompany" label="Their company" maxLength={100} />
          </div>
        </Described>

        <Described
          headingId="report-heading"
          title="Report or certificate"
          about="Optional. A PDF or a photo of the report, kept against the item with its expiry so an out-of-date one shows. Where and when a photo was taken is removed."
        >
          <DocumentField
            name="certificate"
            label="File"
            accept="application/pdf,image/jpeg,image/png,image/webp"
            multiple={false}
            hint="PDF, JPEG, PNG or WebP, up to 20 MB."
          />
          <div className="form-grid">
            <Field
              name="certificateTitle"
              label="What it is"
              hint="For example Thorough examination report."
              maxLength={100}
            />
            <Field name="certificateReference" label="Reference on it" maxLength={100} />
            <Field name="certificateExpiresOn" label="Expires on" type="date" />
          </div>
          <CheckField
            name="confirm"
            label="This is what the inspector reported, written down as they gave it"
            hint="Submitted records are never changed; a correction is a new record linked to this one."
          />
        </Described>
      </ActionForm>
    </>
  );
}
