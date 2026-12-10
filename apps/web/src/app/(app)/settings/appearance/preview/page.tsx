import type { Metadata } from 'next';
import Link from 'next/link';
import { ClipboardCheck } from 'lucide-react';
import { DEFAULT_APPEARANCE, getAppearance } from '@northkit/core';
import { ItemStatusPill, StatusPill } from '@/components/badges';
import { ActionForm, SelectField } from '@/components/form/action-form';
import { AppearanceTry, ColourSwatches } from '@/components/appearance-preview';
import { DeltaChip } from '@/components/overview/kpi-band';
import { ShareBar } from '@/components/overview/share-bar';
import { SummaryStrip } from '@/components/summary-strip';
import { Tabs } from '@/components/tabs';
import { TimeChip } from '@/components/time-chip';
import { CardHead, Person } from '@/components/ui/primitives';
import { KindChip } from '@/components/ui/kind-icon';
import { db } from '@/lib/server/db';
import { requireSession } from '@/lib/server/session';
import { resetAppearanceAction, saveAppearanceAction } from '../actions';

export const metadata: Metadata = { title: 'Appearance' };

/**
 * The appearance preview (S5-0b; standard 16, section 17): every token and component on one
 * page, with the colours read from the page itself so the preview can never drift from the
 * app, and a way to try light, dark and compact before saving the choice as your own.
 * Administrators only: it is the review surface for the look, not a setting for everyone.
 */
export default async function AppearancePreviewPage() {
  const session = await requireSession();
  if (!session.actor.administrator)
    return (
      <>
        <h1>Appearance</h1>
        <p className="notice notice-info">Only an Administrator can open the appearance preview.</p>
      </>
    );
  const mine = (await getAppearance(db(), session.actor)) ?? DEFAULT_APPEARANCE;
  const now = new Date();
  const soon = new Date(now.getTime() + 3 * 3_600_000);

  return (
    <>
      <p className="breadcrumbs">
        <Link href="/settings">Settings</Link>
      </p>
      <div className="page-head">
        <div className="page-head-text">
          <p className="page-head-meta">Administration</p>
          <h1>Appearance</h1>
          <p>
            Standard 16, Industrial: the tokens in use and every component, as this page draws them.
          </p>
        </div>
      </div>

      <section className="panel described" aria-labelledby="try-heading">
        <div className="described-inner">
          <div className="described-head">
            <h2 id="try-heading">Try it</h2>
            <p>
              Switch the theme and density here to see the whole app change. Save to keep it for
              yourself; Reset clears your choice.
            </p>
          </div>
          <div className="described-body stack">
            <AppearanceTry theme={mine.theme} density={mine.density} />
            <ActionForm
              action={saveAppearanceAction}
              submitLabel="Save as my choice"
              submitClassName="button button-primary"
            >
              <div className="form-grid">
                <SelectField
                  name="theme"
                  label="Theme"
                  options={[
                    { value: 'system', label: 'Follow the device' },
                    { value: 'light', label: 'Light' },
                    { value: 'dark', label: 'Dark' },
                  ]}
                  defaultValue={mine.theme}
                />
                <SelectField
                  name="density"
                  label="Rows"
                  options={[
                    { value: 'comfortable', label: 'Comfortable (52 px)' },
                    { value: 'compact', label: 'Compact (40 px)' },
                  ]}
                  defaultValue={mine.density}
                />
              </div>
            </ActionForm>
            {/* Its own form, beside the save form, never inside it: a form can't hold a form. */}
            <ActionForm
              action={resetAppearanceAction}
              submitLabel="Reset to defaults"
              submitClassName="button"
              className="inline-form"
            />
          </div>
        </div>
      </section>

      <section className="panel preview" aria-labelledby="tokens-heading">
        <h2 id="tokens-heading">Colours in use</h2>
        <p className="muted">
          Read from this page’s computed styles, so what you see is what every screen uses.
        </p>
        <ColourSwatches />
      </section>

      <section className="panel preview" aria-labelledby="type-heading">
        <h2 id="type-heading">Type</h2>
        <div className="preview-grid">
          <div>
            <p className="page-head-meta">Eyebrow · Figtree 13 px</p>
            <p className="preview-h1">Page title · Figtree semibold</p>
            <h2>Section heading</h2>
            <h3>Card heading</h3>
            <p>Body text at 16 px, Figtree. Plain words, UK spelling, nothing below 13 px.</p>
            <p className="muted small">Muted small text at 13 px: the smallest on any screen.</p>
          </div>
          <div>
            <p className="code">ASH-0042 · code face</p>
            <p className="num preview-big">1,284</p>
            <p className="muted">Big figure in Space Grotesk, tabular figures</p>
          </div>
        </div>
      </section>

      {/* preview-samples: these are samples of every component, so the quality bar's one-primary rule reads past them. */}
      <section className="panel preview preview-samples" aria-labelledby="components-heading">
        <h2 id="components-heading">Components</h2>
        <div className="stack">
          <h3>Buttons and pills</h3>
          <p className="preview-row">
            <button type="button" className="button button-primary">
              Primary
            </button>
            <button type="button" className="button">
              Secondary
            </button>
            <button type="button" className="button button-danger">
              Danger
            </button>
            <button type="button" className="button" disabled>
              Disabled
            </button>
          </p>
          <p className="preview-row">
            <ItemStatusPill status="available" />
            <ItemStatusPill status="out" />
            <ItemStatusPill status="in_transit" />
            <ItemStatusPill status="quarantined" />
            <ItemStatusPill status="missing" />
            <StatusPill label="Overdue" tone="danger" />
            <StatusPill label="Due soon" tone="warning" />
            <StatusPill label="In date" tone="success" />
            <KindChip kindName="Lifting gear" />
            <TimeChip due={soon} now={now} />
            <DeltaChip delta={3} />
            <DeltaChip delta={-2} />
            <DeltaChip delta={0} />
          </p>
          <h3>Pill filters and tabs</h3>
          <nav className="pill-row" aria-label="Example depots">
            <span className="pill-filter" aria-current="true">
              My depots
            </span>
            <span className="pill-filter">
              <span className="code">ASH</span> Ashgrove
            </span>
            <span className="pill-filter">
              <span className="code">BRK</span> Brookfield
            </span>
          </nav>
          <Tabs
            label="Example tabs"
            tabs={[
              { href: '#components-heading', label: 'Due this month', current: true, count: 12 },
              {
                href: '#components-heading',
                label: 'Overdue',
                current: false,
                count: 3,
                attention: true,
              },
              { href: '#components-heading', label: 'All', current: false },
            ]}
          />
          <h3>Summary strip</h3>
          <SummaryStrip
            label="Example summary"
            figures={[
              { label: 'Overdue', figure: '3', attention: 'Past the due date' },
              { label: 'Due this month', figure: '12' },
              { label: 'Quarantined', figure: '1', attention: 'Defect recorded' },
            ]}
          />
          <h3>Share bar</h3>
          <ShareBar
            label="Example kit by state"
            parts={[
              { key: 'available', label: 'In store', value: 212 },
              { key: 'out', label: 'Out', value: 96 },
              { key: 'in_transit', label: 'In transit', value: 4 },
              { key: 'quarantined', label: 'Quarantined', value: 3 },
              { key: 'missing', label: 'Missing', value: 2 },
            ]}
          />
          <h3>Card head, person and table</h3>
          <div className="table-card">
            <div className="table-toolbar">
              <CardHead
                icon={ClipboardCheck}
                title="Inspections due"
                headingId="preview-table"
                meta="Example rows"
              />
            </div>
            <div
              className="table-wrap"
              role="region"
              aria-label="Example inspections due"
              tabIndex={0}
            >
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Item</th>
                    <th scope="col">With</th>
                    <th scope="col">Due</th>
                    <th scope="col" className="num">
                      Days
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <span className="code">ASH-0042</span>
                    </td>
                    <td>
                      <Person name="Sam Okafor" />
                    </td>
                    <td>
                      <StatusPill label="Overdue" tone="danger" />
                    </td>
                    <td className="num">-4</td>
                  </tr>
                  <tr>
                    <td>
                      <span className="code">BRK-0117</span>
                    </td>
                    <td>
                      <Person name="Priya Nair" />
                    </td>
                    <td>
                      <StatusPill label="Due soon" tone="warning" />
                    </td>
                    <td className="num">12</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
          <h3>Notices and form states</h3>
          <p className="notice notice-info">
            An information notice: something to know, nothing to do.
          </p>
          <p className="notice notice-warning">
            A warning notice: look at this before you carry on.
          </p>
          <p className="notice notice-critical">
            A critical notice: something is wrong and here is what to do.
          </p>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="pv-ok">A field</label>
              <input id="pv-ok" type="text" defaultValue="Typed value" readOnly />
            </div>
            <div className="field field-invalid">
              <label htmlFor="pv-bad">A field with an error</label>
              <input
                id="pv-bad"
                type="text"
                defaultValue=""
                aria-invalid="true"
                aria-describedby="pv-bad-err"
                readOnly
              />
              <p className="field-error" id="pv-bad-err">
                Enter the asset number as it is on the label.
              </p>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
