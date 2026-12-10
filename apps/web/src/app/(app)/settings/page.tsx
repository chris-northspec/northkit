import type { Metadata } from 'next';
import Link from 'next/link';
import {
  can,
  getOrganisation,
  PRODUCT_VERSION,
  listSettings,
  mailStatus,
  trustedProxies,
} from '@northkit/core';
import { ukDate } from '@northkit/licence';
import { ActionForm, CheckField, Field, SelectField } from '@/components/form/action-form';
import { StatusPill } from '@/components/badges';
import { orDash } from '@/components/states';
import { Described } from '@/components/described';
import { db } from '@/lib/server/db';
import { requirePermission } from '@/lib/server/session';
import { timeZoneOptions } from '@/lib/time-zones';
import {
  installLicenceAction,
  setTrustedProxiesAction,
  updateOrganisationAction,
  updateSettingAction,
} from './actions';

export const metadata: Metadata = { title: 'Settings' };

const STATE_LABELS = {
  valid: { text: 'Valid', tone: 'success' },
  expiring: { text: 'Expiring soon', tone: 'warning' },
  grace: { text: 'Expired, in grace period', tone: 'danger' },
  lapsed: { text: 'Expired: read-only', tone: 'danger' },
  evaluation: { text: 'Evaluation', tone: 'warning' },
  unlicensed: { text: 'No licence: read-only', tone: 'danger' },
  invalid: { text: 'Not usable: read-only', tone: 'danger' },
} as const;

export default async function SettingsPage() {
  const session = await requirePermission('settings.view');
  const organisation = await getOrganisation(db(), session.actor);
  const licence = session.licence;
  const label = STATE_LABELS[licence.state];
  const edit = can(session.actor, 'settings.edit');
  const proxies = await trustedProxies(db());
  const rules = await listSettings(db(), session.actor);
  const mail = mailStatus();

  return (
    <>
      <div className="page-head">
        <div className="page-head-text">
          <p className="page-head-meta">Administration</p>
          <h1>Settings</h1>
        </div>
        <div className="page-head-actions">
          <Link className="button" href="/settings/reporting">
            Reporting login for Power BI or Excel
          </Link>
          {session.actor.administrator ? (
            <>
              <Link className="button" href="/settings/appearance/preview">
                Appearance
              </Link>
              <Link className="button" href="/settings/exports">
                Exports and people’s data
              </Link>
            </>
          ) : null}
        </div>
      </div>
      <Described
        id="organisation"
        headingId="org-heading"
        title="Organisation"
        about="The name shown at the top of every page, and the country and time zone new depots start with."
      >
        {edit ? (
          <ActionForm
            submitClassName="button"
            action={updateOrganisationAction}
            submitLabel="Save organisation"
          >
            <Field
              name="name"
              label="Organisation name"
              defaultValue={organisation.name}
              hint="Shown at the top of every page."
              required
            />
            <div className="form-grid">
              <Field
                name="countryCode"
                label="Country code"
                defaultValue={organisation.country_code}
                maxLength={2}
                autoCapitalize="characters"
              />
              <SelectField
                name="defaultTimeZone"
                label="Time zone for new sites"
                options={timeZoneOptions()}
                defaultValue={organisation.default_time_zone}
              />
            </div>
          </ActionForm>
        ) : (
          <p>{organisation.name}</p>
        )}
      </Described>

      <Described
        id="working-rules"
        headingId="rules-heading"
        title="Working rules"
        about="How reminders and check-outs behave. Reminder days are separated by commas, longest first or in any order."
      >
        <ul className="plain stack">
          {rules.map((r) => (
            <li key={r.key}>
              {edit ? (
                <ActionForm
                  submitClassName="button"
                  action={updateSettingAction}
                  submitLabel={`Save: ${r.label}`}
                >
                  <input type="hidden" name="key" value={r.key} />
                  {typeof r.value === 'boolean' ? (
                    <CheckField
                      name="value"
                      label={r.label}
                      defaultChecked={r.value}
                      hint={r.description}
                    />
                  ) : (
                    <Field
                      name="value"
                      label={r.label}
                      defaultValue={Array.isArray(r.value) ? r.value.join(', ') : String(r.value)}
                      hint={r.description}
                    />
                  )}
                </ActionForm>
              ) : (
                <p>
                  <strong>{r.label}:</strong>{' '}
                  {typeof r.value === 'boolean'
                    ? r.value
                      ? 'On'
                      : 'Off'
                    : Array.isArray(r.value)
                      ? r.value.join(', ')
                      : String(r.value)}
                </p>
              )}
            </li>
          ))}
        </ul>
      </Described>

      <Described
        id="email"
        headingId="email-heading"
        title="Email"
        about="Reminders (inspections and certificates at 30, 14 and 3 days; overdue returns) go through your own mail server, set in the server’s environment. Nothing is ever sent to NorthSpec."
      >
        {mail.mode === 'smtp' ? (
          <p>
            <StatusPill label="Mail server set" tone="success" /> Sending through{' '}
            <span className="code">{mail.host}</span> as {mail.from}.
          </p>
        ) : (
          <>
            <p>
              <StatusPill label="No mail server" tone="warning" /> Reminders are written to the
              outbox folder on the files volume instead, one file per message, so none is lost.
            </p>
            <p className="muted small">
              To send them, set <span className="code">NORTHKIT_SMTP_URL</span> and{' '}
              <span className="code">NORTHKIT_MAIL_FROM</span> for the worker and restart it. See
              the install guide.
            </p>
          </>
        )}
      </Described>

      <Described
        id="licence"
        headingId="licence-heading"
        title="Licence"
        about="Who this install is licensed to and how long it runs. It is checked on this server only: NorthKit never contacts NorthSpec."
      >
        <p>
          <StatusPill label={label.text} tone={label.tone} />
        </p>
        <dl className="details">
          <dt>Licensed to</dt>
          <dd>{orDash(licence.payload?.licensee)}</dd>
          <dt>Reference</dt>
          <dd>{orDash(licence.payload?.licenceRef)}</dd>
          <dt>Runs to</dt>
          <dd>
            {licence.payload
              ? licence.payload.expiresOn
                ? ukDate(licence.payload.expiresOn)
                : 'No end date'
              : '—'}
          </dd>
          <dt>Sites covered</dt>
          <dd>{licence.payload ? (licence.payload.maxSites ?? 'No limit') : '—'}</dd>
          <dt>This version</dt>
          <dd>{PRODUCT_VERSION}</dd>
        </dl>
        {licence.message ? <p>{licence.message}</p> : null}
        <p className="muted small">
          The licence is checked on this server only: NorthKit never contacts NorthSpec. If it
          lapses, nothing is deleted or locked: everything stays visible and exportable, and new
          work pauses until a renewal is installed.
        </p>
        {session.actor.administrator ? (
          <ActionForm
            submitClassName="button"
            action={installLicenceAction}
            submitLabel="Install licence"
          >
            <div className="field">
              <label htmlFor="licence-file">Licence file</label>
              <input
                id="licence-file"
                name="file"
                type="file"
                accept=".licence,.json,application/json,text/plain"
              />
            </div>
            <Field
              name="licence"
              label="Or paste the licence text"
              hint="Everything from the first { to the last }."
              autoComplete="off"
              spellCheck={false}
            />
          </ActionForm>
        ) : (
          <p className="muted">Only an administrator can install a licence.</p>
        )}
      </Described>

      <Described
        id="network"
        headingId="network-heading"
        title="Reverse proxy"
        about="Public report limits count reports per connecting address. If NorthKit sits behind your own reverse proxy, every request seems to come from the proxy: name it here so the client address it forwards is used instead. Leave it blank if there is no proxy; forwarded addresses are then ignored, because anyone can send one."
      >
        <p>
          {proxies.length
            ? `Trusted now: ${proxies.join(', ')}.`
            : 'No proxy named: the connecting address is used.'}
        </p>
        {session.actor.administrator ? (
          <ActionForm
            submitClassName="button"
            action={setTrustedProxiesAction}
            submitLabel="Save reverse proxy"
          >
            <Field
              name="trustedProxies"
              label="Reverse proxy addresses"
              hint="For example 10.0.0.5, or a range like 10.0.0.0/24. Separate several with commas."
              defaultValue={proxies.map((p) => p.replace(/\/(32|128)$/, '')).join(', ')}
              autoComplete="off"
              spellCheck={false}
            />
          </ActionForm>
        ) : (
          <p className="muted">Only an administrator can change this.</p>
        )}
      </Described>
    </>
  );
}
