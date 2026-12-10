import type { Metadata } from 'next';
import Link from 'next/link';
import { Download } from 'lucide-react';
import { listUsers } from '@northkit/core';
import { ActionForm, Field, SelectField } from '@/components/form/action-form';
import { Described } from '@/components/described';
import { db } from '@/lib/server/db';
import { requireSession } from '@/lib/server/session';
import { anonymiseAction } from './actions';

export const metadata: Metadata = { title: 'Exports and people’s data' };

/**
 * Exports and people's data (S5-3, X-1; UK GDPR): the full export as one ZIP of every table,
 * a person's data as a ZIP, and anonymising a person who has left. Administrators only; every
 * run is on the audit log. The database refuses to anonymise someone still holding kit.
 */
export default async function ExportsPage() {
  const session = await requireSession();
  if (!session.actor.administrator)
    return (
      <>
        <h1>Exports and people’s data</h1>
        <p className="notice notice-info">
          Only an Administrator can export data or anonymise a person.
        </p>
      </>
    );
  const users = await listUsers(db(), session.actor, { includeArchived: true });
  const people = users
    .filter((u) => !/@anonymised\.invalid$/.test(u.email))
    .map((u) => ({
      value: u.id,
      label: `${u.display_name} · ${u.email}${u.archived_at ? ' (archived)' : ''}`,
    }));

  return (
    <>
      <p className="breadcrumbs">
        <Link href="/settings">Settings</Link>
      </p>
      <div className="page-head">
        <div className="page-head-text">
          <p className="page-head-meta">Administration</p>
          <h1>Exports and people’s data</h1>
        </div>
      </div>

      <Described
        headingId="full-heading"
        title="Full export"
        about="Every table in every module as CSV, in one ZIP, with a manifest listing each file’s row count and SHA-256 checksum. Password hashes, two-factor secrets and session tokens are never included. Streamed table by table, so a large register downloads without holding it all in memory. The export is recorded on the audit log."
      >
        <p>
          <a className="button button-primary" href="/settings/exports/full">
            <Download size={16} className="icon" aria-hidden="true" />
            Download the full export
          </a>
        </p>
        <p className="muted small">
          Keep the file somewhere only Administrators can read: it holds everyone’s names and
          contact details and every record.
        </p>
      </Described>

      <Described
        headingId="person-heading"
        title="One person’s data"
        about="Everything NorthKit holds that names a person, as a ZIP of CSVs with a manifest: their account without secrets, roles and depots, the kit they hold, every movement and inspection record they are part of, reminders sent to them, fault reports they made or decided, and audit events by or about them."
      >
        <form action="/settings/exports/person" method="get" className="stack form">
          <SelectField
            name="user"
            label="Person"
            options={[{ value: '', label: 'Choose a person' }, ...people]}
            defaultValue=""
          />
          <div className="form-actions">
            <button type="submit" className="button">
              <Download size={16} className="icon" aria-hidden="true" />
              Download their data
            </button>
          </div>
        </form>
      </Described>

      <Described
        headingId="anon-heading"
        title="Anonymise a person who has left"
        about="Replaces their name and contact details with “Former user N” everywhere, removes their roles, depots, saved views and sessions, and archives the account. Movement and inspection history keeps its dates and records, now pointing at the former user. Refused while they still hold kit: check it in or move it to someone else first. This cannot be undone."
      >
        <ActionForm
          action={anonymiseAction}
          submitLabel="Anonymise this person"
          submitClassName="button button-danger"
        >
          <SelectField
            name="user"
            label="Person"
            options={[{ value: '', label: 'Choose a person' }, ...people]}
            defaultValue=""
          />
          <Field
            name="confirm"
            label="Type ANONYMISE to confirm"
            hint="The history stays; the person’s name and contact details do not. Nothing can bring them back."
            autoComplete="off"
            required
          />
        </ActionForm>
      </Described>
    </>
  );
}
