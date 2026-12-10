import Link from 'next/link';
import { X } from 'lucide-react';
import { listRoles, type SavedView } from '@northkit/core';
import { ActionForm, Field, SelectField } from '@/components/form/action-form';
import { removeViewButtonAction, saveViewAction } from '@/app/(app)/reports/actions';
import { db } from '@/lib/server/db';
import { requireSession } from '@/lib/server/session';

// Saved views for a report (S5-2, K54; standard 16, 11.2): each view a pill link that applies
// its filters, "Shared" in its name when it belongs to a role, a remove button on the ones the
// person may remove, and Save view for the current filters, for yourself or for a role.

export async function ReportViews({
  listPath,
  query,
  views,
  canShare,
}: {
  listPath: string;
  /** The current filters as the address's search part, without the page. */
  query: string;
  views: SavedView[];
  canShare: boolean;
}) {
  const roles = canShare ? await listRoles(db(), (await requireSession()).actor) : [];
  const current = query
    .split('&')
    .filter((p) => p && !p.startsWith('page='))
    .sort()
    .join('&');
  return (
    <div className="saved-views">
      {views.length ? (
        <ul className="plain saved-views-list" aria-label="Saved views">
          {views.map((v) => (
            <li key={v.id} className="saved-view">
              <Link
                className="pill-filter"
                href={`${listPath}${v.query ? `?${v.query}` : ''}`}
                aria-current={v.query === current ? 'true' : undefined}
              >
                {v.name}
                {v.roleName ? <span className="saved-view-shared"> · {v.roleName}s</span> : null}
              </Link>
              {v.removable ? (
                <form action={removeViewButtonAction} className="saved-view-remove">
                  <input type="hidden" name="id" value={v.id} />
                  <input type="hidden" name="listPath" value={listPath} />
                  <button
                    type="submit"
                    className="icon-button"
                    aria-label={`Remove view: ${v.name}`}
                  >
                    <X size={14} className="icon" aria-hidden="true" />
                  </button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {current ? (
        <details className="saved-view-save">
          <summary className="button">Save view</summary>
          <ActionForm
            action={saveViewAction}
            submitLabel="Save"
            submitClassName="button"
            className="stack form saved-view-form"
          >
            <input type="hidden" name="listPath" value={listPath} />
            <input type="hidden" name="query" value={current} />
            <Field
              name="name"
              label="Name"
              hint="Up to 40 characters, for example Overdue at Ash."
              maxLength={40}
              required
            />
            {canShare ? (
              <SelectField
                name="share"
                label="Who sees it"
                options={[
                  { value: '', label: 'Just me' },
                  ...roles.map((r) => ({ value: r.id, label: `Everyone who is a ${r.name}` })),
                ]}
                defaultValue=""
              />
            ) : null}
          </ActionForm>
        </details>
      ) : null}
    </div>
  );
}
