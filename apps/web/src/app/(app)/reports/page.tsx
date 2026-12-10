import type { Metadata } from 'next';
import Link from 'next/link';
import { BarChart3 } from 'lucide-react';
import { REPORTS, SECTION_LABELS, type ReportSection } from '@northkit/core';
import { CardHead } from '@/components/ui/primitives';
import { requirePermission } from '@/lib/server/session';

export const metadata: Metadata = { title: 'Reports' };

const ORDER: ReportSection[] = ['kit', 'movements', 'safe', 'stocktakes', 'audit'];

/**
 * The reports area (S5-2, DR-2): every report by section, each one sentence on what it
 * answers. Reports read the same reporting views as Power BI (K13), so a screen and a
 * spreadsheet never disagree. NorthKit reports what people recorded; it never certifies.
 */
export default async function ReportsPage() {
  await requirePermission('reports.view');
  return (
    <>
      <div className="page-head">
        <div className="page-head-text">
          <p className="page-head-meta">Reports</p>
          <h1>Reports</h1>
        </div>
        <div className="page-head-actions">
          <Link className="button" href="/settings/reporting">
            Reporting login for Power BI or Excel
          </Link>
        </div>
      </div>
      <section className="panel reports-index" aria-labelledby="reports-heading">
        <h2 id="reports-heading" className="visually-hidden">
          Reports by section
        </h2>
        {ORDER.map((section) => {
          const list = REPORTS.filter((r) => r.section === section);
          return (
            <section key={section} className="reports-section" aria-labelledby={`sec-${section}`}>
              <CardHead
                icon={BarChart3}
                title={SECTION_LABELS[section]}
                headingId={`sec-${section}`}
              />
              <ul className="plain reports-list">
                {list.map((r) => (
                  <li key={r.slug}>
                    <Link href={`/reports/${r.slug}`} className="reports-link">
                      <span className="reports-title">{r.title}</span>
                      <span className="reports-about">{r.about}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
        <p className="muted small">
          Every report can be filtered by depot, kind and dates, saved as a view, downloaded as CSV
          and printed. Reports show what people recorded and the dates that follow from it.
        </p>
      </section>
    </>
  );
}
