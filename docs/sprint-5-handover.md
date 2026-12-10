# Sprint 5 handover: dashboard, reports, exports, fault reports

Branch `sprint-5/reports`, cut from `main` at `091d8f1` (Sprint 4 merged, PR #11), built in the Industrial look (standard 16, with the 9 Dec 2026 freshness revision) from the start. Written for Chris and for whoever starts Sprint 6.

## Done

- **S5-0 (Sprint 4 follow-ups; K49 to K53 accepted as built, Chris, 10 Dec 2026):** a correction form on an inspection record (Correct this record on the item page opens the record form with the record named; the result is a new record linked to the first, never an edit; needs `inspections.edit`; audited); an in-app notice per person (the bell in the top bar counts what needs them: their own kit overdue or due within 7 days and, for Kit Managers, what is overdue, quarantined, expiring or waiting for a decision; `/notices` lists it); the Certificates expired tab on the Inspections list with Download from the list (needs depot access; the download is an audit event, K63).
- **S5-0b (appearance, K56):** `/settings/appearance/preview` (Administrators, Appearance in the settings menu): the colours in use read from the page, the type scale, every component and state in the live tokens, and Try it (theme and density) that changes the whole app at once. Save as my choice keeps it in `core.user_preferences` (one row a person, RLS: only they can read or write it), applied on `<html>` as the page is served so there is no flash; Reset to defaults clears it.
- **S5-1 (Overview, K57, K58):** one focal point, Needs action now, in a fixed order (quarantined kit, overdue inspections, overdue returns, missing kit, transfers not received, fault reports waiting), each row saying what to do and naming the oldest, and one all-clear sentence when empty. A calm KPI band of five real figures (items out, overdue returns, inspections due in 30 days, quarantined, missing) with a delta chip against the same day last week and a sparkline only where `core.daily_figures` has the history (the worker's `figures-daily` job writes it at 23:30 UTC; a fresh install shows plain figures). A share bar of items by state and out against in by week (12 weeks, dashed previous period, a table behind "Show as a table", an honest empty state). Depot pills and My depots. The person's page and My kit use the same parts with the person's figures. Copper time chips for due-back times and inspection due dates within 7 days.
- **S5-2 (Reports, K54, K55):** `/reports` in five sections: Kit (register, hired-in and off-hire dates, utilisation as days out by item and kind over a period), Movements (out and overdue by person, van and site; missing and found; transfers), Safe to use (inspections due and overdue by kind and depot; quarantined with reason and age; certificates expiring and expired; pre-use check failures), Stocktakes (differences by location, last-counted dates) and Audit (the log). Thirteen reports, each with depot, kind and date-range filters as tokens, sorted and paged (50 rows), a formula-safe CSV streamed and audited (`reports.export`), a print layout, and saved views (per person, or shared to a role by anyone with `reports.create`). Every report reads only from `reporting` views: six were added (fault reports, item days out, stocktake lines, location counts, daily figures, audit events), all commented and readable by `northkit_readonly`, scoped through `reporting.visible_site()`.
- **S5-3 (exports and people's data, K61, K62):** `/settings/exports` (Administrators): the full export as one ZIP of every table as CSV, streamed table by table, with `manifest.json` (row counts, byte sizes, SHA-256 of each file; password hashes, two-factor secrets, session tokens and the sessions table left out); one person's data as a ZIP of everything that names them; anonymise a person who has left (type ANONYMISE; name, email and phone become "Former user N" everywhere, their history keeps its records; the database refuses while they still hold kit and the message names what to return first). All audited. Retention periods for fault-report photos and the audit log (settings, default 0 = keep), applied by the worker's `retention-daily` job.
- **S5-4 (no-login fault report, K59, K60):** the label page (`/i/<code>`) shows the kind, the asset number and the Report a fault form: a short list of problems by kind plus free text, an optional photo (JPEG or PNG up to 5 MB, checked by content, metadata removed), optional name and phone; it works without JavaScript; the thank-you page says what happens next and not to use the item if it looks unsafe. Forged, shortened, invented or replaced codes get the same Label not recognised page. Limits counted in the database from the audit log: 10 reports a label an hour, 20 an address an hour; a depot can switch public reporting off; every attempt is logged with the address. A report is a row in `faults.reports` against the item: on the item page, in Needs action now, in the bell, and emailed to the depot's Kit Managers and Administrators (K52 mail). It changes nothing about the item by itself. A Kit Manager opens it and decides: Quarantine (a failed inspection in their name; the existing rule quarantines; only a passed inspection clears it), No fault found (with a note) or Linked to an inspection record of the item. Decided once; what was reported is never edited (triggers). Staff can report a fault from the item page too.
- **S5-5 (demo):** `pnpm db:seed-demo` adds 25 fault reports over three months (7 open, 4 quarantined, 6 no fault found, 8 linked), 4 saved views (one shared to Supervisors) and 300 days of daily figures reconstructed from the movement record, so the delta chips and sparklines show real figures. Running it twice gives the same result; names are fictional.
- **S5-6 (quality bar):** `apps/web/e2e/s5-quality-bar.spec.ts` checks eleven Sprint 5 screen types (dashboard, person view, reports index, report results, fault reports, fault record, fault form, the public fault form, Appearance preview, Exports, Notices) at 1440, 1280, 1024, 768 and 360, light and dark: one `<h1>`, at most one primary per area, no sideways scroll, axe clean (contrast included), nothing below 13 px, codes in the code face, figures tabular, a visible focus ring on the first Tab.

## Counts

- Vitest: 37 files, 440 passed, 30 skipped (470 tests on PostgreSQL 16; 61 new for Sprint 5: 10 db, 36 service, the audit coverage test now includes the daily figures)
- Playwright at 1280 and 390 × 844 with axe: 104 passed, 8 skipped by design, three clean full runs in a row (26 new: 15 journeys in sprint5.spec.ts at both sizes, the Sprint 5 quality bar once)
- Tables: 4 new (`core.user_preferences`, `core.saved_views`, `core.daily_figures`, `faults.reports`) and 6 reporting views (49 documented objects in `docs/data-dictionary/`).

## Report timings (demo company, server time per page of 50 rows, three runs each)

Measured on 10 Dec 2026 against `northkit_demo_test` (600 items, 750 movements, about 900 inspection records, 5,819 audit events) as the demo Administrator with every depot, `page 1`, no filters. The ceiling is 500 ms.

| Report | Rows | Fastest (ms) | Slowest (ms) |
| --- | --- | --- | --- |
| kit-register | 600 | 12 | 16 |
| hired-in | 13 | 6 | 7 |
| utilisation | 344 | 15 | 20 |
| movements-out | 38 | 31 | 34 |
| missing-found | 3 | 14 | 15 |
| transfers | 2 | 5 | 7 |
| inspections-due | 876 | 13 | 14 |
| quarantined | 12 | 28 | 38 |
| certificates | 44 | 76 | 79 |
| pre-use-failures | 1 | 16 | 19 |
| stocktake-differences | 24 | 7 | 9 |
| last-counted | 17 | 5 | 6 |
| audit | 5,819 | 49 | 58 |

The report page prints its own server time in the footer, so a customer can read it on their data.

## Decisions (Proposed (built), Chris to confirm)

K54 saved report views on the server; K55 reports read only from `reporting` views; K56 appearance is a choice per person; K57 dashboard history is a daily snapshot; K58 Needs action now has a fixed order; K59 a fault report never changes an item by itself; K60 the no-login fault form and its limits; K61 exports and a person's data; K62 retention is off until set; K63 certificate downloads are audited. Recorded in `docs/01-status-and-gates.md`.

## Not yet met (follow-ups)

- Saved views for the item list are still in the browser (K42); K54 moves only report views to the server.
- The full export is a plain ZIP, not ZIP64: a single table over 4 GB would need splitting (none is near it).
- The staff fault form takes words only; a photo from staff goes on the item's photos.
- Sprint 6 (compliance pack, security and accessibility review, install and upgrade guides, release audit, `v1.0.0-rc1`) follows in the same look.
