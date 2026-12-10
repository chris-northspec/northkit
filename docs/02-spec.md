# NorthKit specification, version 1

Status: **working draft, built from Chris's brief of 17 Nov 2026** (`northkit-setup.md`). Requirement IDs are stable: tests, sprint prompts and the CHANGELOG refer to them. "Sprint" says when each lands (`prompts/roadmap.md`).

## 1. Buyer and problem

**Buyers:** contractors with 10 to 200 staff, plant hire depots, facilities contractors and manufacturers' maintenance teams. They own hundreds or thousands of tools and bits of kit: power tools, access equipment, ladders, lifting gear, generators, test meters.

**Problem:** they need to know **where each item is, who has it, and whether it is safe and in date to use**: LOLER thorough examinations, PUWER inspections, PAT tests, calibration, ladder and harness checks. Today that lives in spreadsheets, paper tags and memory. Kit goes missing, or gets used out of date.

**What NorthKit is:** the owner's register. Every item carries a QR label; it is checked out to a person, van or site in two taps; inspections are scheduled and recorded; defective kit is quarantined so it can't be issued; certificates are kept against the item. It runs on the customer's own server (Route A: NorthSpec never hosts it and the product never contacts NorthSpec).

**What NorthKit is not:** an inspector's tool (Lolerflow and CertFlow serve the examiner, not the kit owner), a brand-tied fleet tool (Hilti, Milwaukee), a hire-out invoicing system, or a GPS tracker. See `docs/research/competitors.md`.

## 2. The boundary (read before writing any wording)

NorthKit **records** inspections and certificates. It **never performs, certifies or signs off** a statutory examination. A thorough examination under LOLER is carried out by a competent person; NorthKit stores their report and the due date. NorthKit can stop an item being issued while it is marked defective, but a person marks the defect and a person records the passed inspection that clears it. Wording everywhere (screens, emails, reports, labels, README, website) says "recorded", "due", "in date", "reported by". It never says NorthKit "certifies", "approves" or "makes compliant". ADR 0003.

## 3. User types

| User | What they do | Default role | Sprint |
| --- | --- | --- | --- |
| Administrator | Owns the install: set-up, people and roles, depots, licence, settings, exports. Two-factor sign-in required. | Administrator | 1 |
| Kit Manager | Runs the register: items, locations, check-outs, inspections, imports, reports; clears quarantined kit after a passed inspection recorded by a person. | Kit Manager | 1 |
| Supervisor | Runs a depot, crew or job: issues and receives kit for the team, records inspections and pre-use checks. | Supervisor | 1 |
| Operative | Phone-first: checks kit out and in and does pre-use checks. Nothing else. | Operative | 1 |
| Viewer | Read-only. | Viewer | 1 |
| Anyone with a phone (no login) | Scans a label: sees only "report a fault". | none | 5 |

Per-depot scoping: each person works at all depots or only the ones listed, and the database refuses to show them any other (DB-06).

## 4. Modules and requirements

### Foundation (Sprint 1)
- **AC-1** Self-hosted sign-in (Argon2id), database sessions, idle timeout warning, lockout after repeated failures.
- **AC-2** Two-factor (TOTP) required for Administrators; any role can require it.
- **AC-3** First-run set-up with a one-time set-up code, single use, no default password anywhere.
- **AC-4** Roles: Administrator, Kit Manager, Supervisor, Operative, Viewer; permission switches by area (overview, locations, items, check-outs, inspections, imports, reports, users, settings) × View, Create, Edit, Approve; roles editable except the locked Administrator.
- **AC-5** Site isolation by row-level security on every site-owned table (DB-06).
- **AC-6** Audit log of admin and record changes (who, when, before, after), filterable, exported as CSV.
- **AC-7** Offline signed licence: 30-day evaluation from set-up, then read-only; never locks reading or export (ADR 0005).
- **ES-1** Depots (sites): code, name, address, time zone, manager. Archived, never deleted.
- **ES-2** Locations per depot: store, van, yard, job site; nested; reference (registration or job number).
- **ST-1** Organisation-wide settings: reminder days, default days out, timeout warning.
- **DE-1** Docker Compose install (db, web, worker), backup and restore scripts, demo-link support.
- **UI-1** The NorthSpec house style app shell; light and dark; WCAG 2.2 AA at 1280 and 390 × 844.

### Items and kinds (Sprint 2)
- **IT-1** Item register with kinds: power tool, lifting gear, access equipment, ladder, harness, PAT item, test instrument, plant. Each kind carries its own inspection rules (a default, editable).
- **IT-2** Per item: serial, make, model, purchase date and cost, owned or hired-in, photos, kind-specific attributes (DB-16), home depot.
- **IT-3** Parent and child items (kit sets): a set is checked out as one, its parts are listed.
- **LB-1** QR labels and printable sheets; a label never carries personal data.
- **LB-2** Scan with a phone camera: signed-in staff open the item; **no-login scan shows only "report a fault"**, with signed codes and rate limits (reusing NorthKeep's design).
- **IM-1** Spreadsheet import with row-by-row checks, all or nothing (reusing ClearRate's importer); a template per kind.

### Where it is (Sprint 3)
- **CO-1** Check out and in to a person, van, site or store in two taps; due-back dates (a default per kind, K33).
- **CO-2** Transfers between depots; who-has-what lists per person, van and depot.
- **CO-3** Overdue returns, with a reminder.
- **CO-4** Missing and lost flow: report missing, find again, or write off (with approval).
- **CO-5** Stocktake by scanning a location: found, not found, found elsewhere.
- **OF-1** Check-out and in and pre-use checks work offline on a phone and sync later (reusing NorthKeep's offline runner); conflicts are kept and shown, never overwritten.

### Safe to use (Sprint 4)
- **IN-1** Inspection schedules by kind: LOLER thorough examination at 6 or 12 months (as the competent person's scheme sets it), PUWER inspections, PAT (risk-based interval), calibration, pre-use checks. All intervals are editable defaults marked "confirm with a competent person".
- **IN-2** Inspection records: result, inspector (a named person, or an external competent person's name and company), date, attached report or certificate (a PDF or a photo).
- **IN-3** **Quarantine.** A defect recorded against an item quarantines it; a quarantined item cannot be checked out until a passed inspection is recorded; enforced in the database (DB-05).
- **IN-4** Reminders at 30, 14 and 3 days before due (setting ST-1), in NorthKit and by the customer's own email; a "due this month" list.
- **IN-5** Pre-use checks: a short checklist at check-out, a fail quarantines.
- **IN-6** Certificates kept against the item, with expiry; an item with an expired certificate shows "out of date" and can be blocked from issue by a setting.

### Dashboard, reports, exports (Sprint 5)
- **DR-1** Dashboard: items out, overdue returns, inspections due and overdue, quarantined, missing; per depot and per person. Every figure opens the list behind it.
- **DR-2** CSV exports of everything; spreadsheet reports for the customer's own use.
- **DR-3** The no-login "report a fault" page (LB-2) lands here with notifications to the Kit Manager.

### Hardening (Sprint 6)
- **X-1** Compliance pack: data map, retention, personal-data export and anonymisation (UK GDPR), security and accessibility review, install and upgrade guides, release audit, tag `v1.0.0-rc1`.

### Out of version 1
GPS and Bluetooth trackers, hire-out invoicing, purchase orders, depreciation. (Chris, 17 Nov 2026.)

## 5. Data held

- **Organisation:** name, country, default time zone, trusted proxy.
- **Depots:** code, name, address, time zone, phone and email (business), manager, notes.
- **Locations:** kind, code, name, reference (a vehicle registration or job number), parent.
- **People:** name, email, phone, password hash, two-factor secret (encrypted), role and depot scope. Personal columns are tagged `[personal]` (DB-13).
- **Items (Sprint 2):** kind, tag, serial, make, model, purchase date, cost, owner or hired-in, photos, attributes, home depot.
- **Movements (Sprint 3):** item, from, to, who, when, due back. Append-only.
- **Inspections (Sprint 4):** item, kind of inspection, due date, result, inspector name, certificate file, defect notes. Append-only; corrections are new rows.
- **No** payment details, no location tracking of people, no photographs of people (photos are of kit, and are stripped of metadata).

## 6. Compliance flags

| Flag | What it means for NorthKit |
| --- | --- |
| LOLER 1998 | Thorough examination by a competent person, 6 months for equipment lifting people and for lifting accessories, 12 months otherwise (or per a written scheme). NorthKit stores the report and the due date. Source: `docs/research/compliance-sources.md`. |
| PUWER 1998 | Work equipment is inspected where its safety depends on installation or conditions; NorthKit schedules and records inspections. |
| PAT | No legal annual requirement; risk-based intervals (IET Code of Practice). NorthKit schedules by an interval the customer sets and records results. |
| Work at Height | Ladder and harness checks recorded; harness thorough examinations per manufacturer. |
| UK GDPR | People data minimal; personal columns tagged; export and anonymisation in Sprint 6. |
| Accessibility | WCAG 2.2 AA; axe clean at 1280 and 390 × 844. |
| Security | OWASP ASVS L1; Argon2id; MFA for Administrators; RLS; rate-limited public endpoints. |

NorthKit is a record-keeping tool. The customer's competent person decides intervals and results.

## 7. User journeys

1. **First day.** An Administrator runs the installer, opens NorthKit, enters the set-up code, names the organisation, creates themselves and the first depot, sets up two-factor, adds locations (a store, vans) and people.
2. **Register the kit.** A Kit Manager imports a spreadsheet of 600 items, prints labels, sticks them on.
3. **Issue kit.** A supervisor scans a drill's label and taps Van 3. Two taps. (Offline in a basement: it syncs later.)
4. **Daily use.** An operative does a pre-use check on a ladder at check-out. It fails (a cracked rung). The ladder is quarantined; it can't be issued to anyone.
5. **Safe to use.** The Kit Manager sees "due this month": 14 harnesses. An external competent person examines them; the Kit Manager records each result and attaches the report; the due dates move.
6. **Lost kit.** A generator is reported missing; a stocktake of Van 2 finds it in the yard.
7. **Audit.** An auditor asks "who had this sling on 3 March and when was it last examined?" The register answers.

## 8. Acceptance tests

Numbered for the QA sheet. "Sprint" is when each first passes.

| # | Test | Sprint |
| --- | --- | --- |
| A1 | A user at depot A sees nothing of depot B: lists, pages by id, search, exports, the audit log. | 1 |
| A2 | An Administrator without two-factor is held at set-up from every page; any role can require it; a reset by an Administrator returns it. | 1 |
| A3 | First-run set-up needs the one-time code, works once, and leaves no default password. | 1 |
| A4 | Sign-in locks after five failures and unlocks after 15 minutes; the same message for an unknown email and a wrong password. | 1 |
| A5 | Switching a role's switch on or off changes what its holders can do at once. | 1 |
| A6 | The audit log records every create, change and delete with who, when, before and after, never a secret, and exports as CSV with the same filters. | 1 |
| A7 | With no licence, NorthKit runs fully for 30 days then goes read-only; read-only never blocks reading, exporting or signing in. | 1 |
| A8 | A clean install from the README steps works on a fresh machine; a backup then restore round trip returns the data. | 1 |
| A9 | The main screens pass axe (WCAG 2.2 AA) at 1280 and 390 × 844 with no sideways scrolling. | 1 onwards |
| A10 | An item is checked out to a person in two taps and checked back in; the history shows who, when and from where. | 3 |
| A11 | A quarantined item **cannot be checked out**, including by a direct database insert as the app role. | 4 |
| A12 | A recorded defect quarantines the item; a passed inspection, recorded by a named person, clears it; nothing else does. | 4 |
| A13 | A LOLER item due in 6 or 12 months shows its due date, reminders arrive at 30, 14 and 3 days, and it appears in "due this month". | 4 |
| A14 | A no-login scan of a label shows only "report a fault" and nothing about the item's owner, location or history; it is rate-limited. | 5 |
| A15 | A spreadsheet import with one bad row imports nothing and says which row and why. | 2 |
| A16 | A check-out made offline syncs later; a clash is kept and shown to both people. | 3 |
| A17 | A stocktake of a location reports found, not found and found elsewhere. | 3 |
| A18 | A transfer between depots moves the item and is visible only to people at the depots involved. | 3 |
| A19 | No screen, email, report or label says NorthKit certifies or approves an examination (a wording test over the app's text). | 2 onwards |
| A20 | Overdue returns appear on the dashboard and in a reminder. | 3 |

## 9. Sprint 2 acceptance tests and where each is tested

New tests added in Sprint 2 are A21 to A27; the ones from section 8 that Sprint 2 touches are mapped too. "unit" is Vitest on a real PostgreSQL 16; "browser" is Playwright at 1280 and 390 × 844 with axe.

| # | Test | Sprint | Where |
| --- | --- | --- | --- |
| A1 | A user at depot A sees nothing of depot B (now including items, photos, history, exports) | 1, 2 | `packages/db/test/site-isolation.test.ts` (items, photos), `packages/core/test/items.test.ts` (services), `packages/core/test/photos.test.ts`, `apps/web/e2e/access.spec.ts` |
| A15 | A spreadsheet import with one bad row imports nothing and says which row and column; 2,000 rows succeed; duplicates are caught in the file and against the register | 2 | `packages/core/test/item-import.test.ts`, `apps/web/e2e/items.spec.ts` (errors, then a clean import) |
| A19 | No screen, email, report or label says NorthKit certifies or approves an examination | 2 | `apps/web/test/wording.test.ts` (scans the app's text), and the notice on every rules screen |
| A21 | Photos: a wrong type is refused, an oversize photo is refused, EXIF and GPS are removed from what is stored, at most 10 per item, another depot's photo is a 404 | 2 | `packages/core/test/media.test.ts`, `packages/core/test/photos.test.ts`, `packages/db/test/register.test.ts` (10 and 10 MB limits), `apps/web/e2e/items.spec.ts` (phone upload) |
| A22 | A label's QR holds an opaque signed token, never the item id; a signed-in scan opens the item; a scan with no login shows only the kind and asset number and "Report a fault: coming soon"; a forged, shortened or replaced code gets the same page; the QR decodes from the printed PDF | 2 | `packages/core/test/labels.test.ts` (decodes the QR from the PDF at all three layouts), `apps/web/e2e/items.spec.ts` |
| A23 | Kinds carry editable inspection rules; only a Kit Manager or Administrator can change them; a kind in use can't be deleted (the database refuses) and a deactivated kind takes no new items | 2 | `packages/core/test/items.test.ts`, `packages/db/test/register.test.ts` |
| A24 | The database refuses what screens must not allow: a status change that isn't permitted, a retired item without a reason, hire details on an owned item, an item in another depot's location, a kit inside a kit, a duplicate asset number | 2 | `packages/db/test/register.test.ts` |
| A25 | The item list searches, filters (kind, depot, status, owned or hired in, kits) and pages; its CSV is formula-safe and holds every match, not one page | 2 | `packages/core/test/items.test.ts`, `apps/web/e2e/items.spec.ts` |
| A26 | `pnpm db:seed-demo` stores the whole fictional company (about 600 items, 15 to 20 kit sets) and running it twice gives the same result | 2 | `packages/core/test/demo-company.test.ts` |
| A27 | Every colour goes through the design tokens: no hard-coded hex or colour function outside `tokens.css`, and text on an accent fill uses `--colour-on-accent` | 2 | `apps/web/test/tokens.test.ts` |
| A9 | The main screens pass axe at 1280 and 390 × 844 with no sideways scrolling (now including items, kinds, import, the item page and the scan page) | 1 onwards | `apps/web/e2e/shell.spec.ts`, `apps/web/e2e/items.spec.ts` |

## 10. Sprint 3 acceptance tests and where each is tested

New tests added in Sprint 3 are A28 to A33; the ones from section 8 that Sprint 3 delivers (A10, A16, A17, A18, A20) are mapped too. "db" is Vitest as the app's own database role against the real triggers; "service" is Vitest through the services as a person would use them; "browser" is Playwright at 1280 and 390 × 844 with axe in light and dark.

| # | Test | Sprint | Where |
| --- | --- | --- | --- |
| A10 | An item is checked out to a person in two taps and checked back in; the history shows who, when and from where | 3 | `packages/db/test/movements.test.ts` (check-out, check-in, "from" filled in by the trigger), `packages/core/test/movements.test.ts` (two taps, the history), `apps/web/e2e/movements.spec.ts` (the phone flow, both sizes) |
| A16 | A check-out made offline syncs later; a clash is kept and shown | 3 | `packages/core/test/movements.test.ts` (a replay applies once; a change that no longer fits is refused with the reason), `apps/web/e2e/offline.spec.ts` (five movements and a stocktake offline, the phone closed and reopened, synced in order; the clash kept and shown; 20 of 20 runs) |
| A17 | A stocktake of a location reports found, not found and found elsewhere | 3 | `packages/db/test/movements.test.ts` (one count per location, a closed count never changes, a decision fits its outcome), `packages/core/test/movements.test.ts` (the three lists and only the choices made applied), `apps/web/e2e/movements.spec.ts` |
| A18 | A transfer between depots moves the item and is visible only to people at the depots involved | 3 | `packages/db/test/movements.test.ts` and `packages/db/test/site-isolation.test.ts` (both depots see the transfer, a third sees nothing, neither sees the other's items), `packages/core/test/movements.test.ts`, `apps/web/e2e/movements.spec.ts` |
| A20 | Overdue returns appear on the dashboard (the reminder follows in Sprint 4) | 3 | `packages/core/test/movements.test.ts` (overdue lists, My kit, who has what), `apps/web/e2e/movements.spec.ts` (the Overview card and the who-has-what filter); the reminder email: `packages/core/test/reminders.test.ts` (Sprint 4) |
| A28 | The movement record is evidence: never updated or deleted, by the app or the owner; the item's position, holder and status change only by inserting a movement, so the two can't drift; a kit moves with its parts and a part out on its own blocks the kit by name | 3 | `packages/db/test/movements.test.ts` |
| A29 | Only an available item can be checked out, and the refusal says why (out, quarantined, missing, in transit, retired); two phones at the same moment check an item out once | 3 | `packages/db/test/movements.test.ts`, `packages/core/test/movements.test.ts` (the reason reaches the screen) |
| A30 | Operatives check out and in to themselves and their own van only; Supervisors for anyone at their depot; Kit Managers anything (K37); another depot's kit and places are not found | 3 | `packages/core/test/movements.test.ts`, `apps/web/e2e/movements.spec.ts` |
| A31 | Every site-owned table added in Sprint 3 (movements and their partitions, transfers, stocktakes, stocktake lines) has forced RLS, the three policies and an isolation test | 3 | `packages/db/test/site-isolation.test.ts` |
| A32 | `pnpm db:seed-demo` stores three months of movement history (10 to 15 overdue, 3 missing, 2 in transit, a stocktake per depot) and running it twice gives the same result | 3 | `packages/core/test/demo-company.test.ts` |
| A33 | Every colour, radius and shadow goes through the tokens; every v2 token pair (surfaces, neutrals, the accent ramp, charts, the focus ring) meets WCAG AA in light and dark; the primary button is white on muted teal, and Hi-Vis Yellow is identity only (standard 16, from 9 Dec 2026) | 2 onwards | `apps/web/test/tokens.test.ts`, `apps/web/test/contrast.test.ts`, `apps/web/e2e/themes.spec.ts` |
| A34 | Every screen type meets the quality bar (standard 16, section 17) at 1440, 1280, 1024, 768 and 360 px in light and dark: one title, at most one primary, no sideways scroll, codes in code type, figures tabular, axe WCAG 2.2 AA | 3.5 | `apps/web/e2e/quality-bar.spec.ts` (CI, desktop project; `QBAR_SHOTS` keeps the shots in `docs/screens/quality-bar/`) |
| A9 | The main screens pass axe at 1280 and 390 × 844 (now including who has what, My kit, transfers, stocktake, the check-out, check-in and missing flows, and the result screen) | 1 onwards | `apps/web/e2e/shell.spec.ts`, `apps/web/e2e/themes.spec.ts`, `apps/web/e2e/movements.spec.ts` |
| A21 | Photos: a WebP upload now gets a thumbnail from the worker (K22); one the worker cannot decode is marked as having none | 2, 3 | `packages/core/test/media.test.ts`, `packages/core/test/photos.test.ts` |

## 11. Sprint 4 acceptance tests and where each is tested

The ones from section 8 that Sprint 4 delivers (A11, A12, A13, and A20's reminder) are mapped, with the new tests A35 to A38. "db" is Vitest as the app's own database role against the real triggers; "service" is Vitest through the services as a person would use them; "browser" is Playwright at 1280 and 390 × 844 with axe.

| # | Test | Sprint | Where |
| --- | --- | --- | --- |
| A11 | A quarantined item cannot be checked out, including by a direct database insert as the app role | 4 | `packages/db/test/inspections.test.ts` (a failed record quarantines; the movement insert is refused with the reason; a direct quarantine row and a direct status change are refused), `packages/core/test/inspections.test.ts`, `apps/web/e2e/inspections.spec.ts` (the failed pre-use check at check-out) |
| A12 | A recorded defect quarantines the item; a passed inspection, recorded by a named person, clears it; nothing else does | 4 | `packages/db/test/inspections.test.ts` (only a passed scheduled result clears; a passed pre-use check does not; a record needs a person behind it; an item out with someone is quarantined when it returns), `packages/core/test/inspections.test.ts`, `apps/web/e2e/inspections.spec.ts` (the Kit Manager's two records on the item page) |
| A13 | A LOLER item due in 6 or 12 months shows its due date, reminders arrive at 30, 14 and 3 days, and it appears in "due this month" | 4 | `packages/db/test/inspections.test.ts` (the schedule from the purchase date; a passed result moves it on; an older or failed result does not; rule changes follow), `packages/core/test/inspections.test.ts` (the due list's windows, filters and CSV; the figures), `packages/core/test/reminders.test.ts` (the 30-day email to the depot's Kit Manager, once, not to the Operative), `apps/web/e2e/inspections.spec.ts` (the Overdue tab, the Quarantined tab, the Overview) |
| A35 | Inspection records are evidence: never updated or deleted, by the app or the owner; a correction is a new record linked to the first; the inspector is a user or a named external person, never neither or both; a failed result says what the defect is; the date is never in the future | 4 | `packages/db/test/inspections.test.ts` |
| A36 | A pre-use check at check-out records every line as answered; a Problem on any line is a failed result that quarantines the item and the item is not checked out, while the rest go; it works from the phone's offline copy through the one sync endpoint | 4 | `packages/core/test/inspections.test.ts`, `apps/web/e2e/inspections.spec.ts` |
| A37 | A certificate is a PDF or a photo (checked by content, metadata removed), hashed and kept on the files volume, served only to a signed-in person with access to the depot; a newer one replaces an older; with the setting on, an expired current certificate refuses a check-out with the date in the message | 4 | `packages/db/test/inspections.test.ts`, `packages/core/test/inspections.test.ts` |
| A38 | Every site-owned table added in Sprint 4 (schedules, records and their partitions, quarantines, certificates, reminders) has forced RLS, the three policies and an isolation test; every table and column is commented | 4 | `packages/db/test/site-isolation.test.ts`, `packages/db/test/data-dictionary.test.ts` |

## 12. Sprint 5 acceptance tests and where each is tested

The ones from section 8 that Sprint 5 delivers (A14 and A20's dashboard) are mapped, with the new tests A39 to A48. "db" is Vitest as the app's own database role against the real triggers and policies; "service" is Vitest through the services as a person would use them; "browser" is Playwright at 1280 and 390 × 844 with axe, light and dark. A22's "Report a fault: coming soon" (Sprint 2) is superseded: the label page now carries the form (A44).

| # | Test | Sprint | Where |
| --- | --- | --- | --- |
| A14 | A no-login scan of a label shows only the kind, the asset number and "Report a fault", nothing about the owner, location or history; it is rate-limited | 5 | `packages/core/test/faults.test.ts` (the target function returns two fields; the limits), `apps/web/e2e/sprint5.spec.ts` (the page shows no description or depot) |
| A20 | Overdue returns appear on the dashboard, in Needs action now and the KPI band, and in the holder's notices | 5 | `packages/core/test/dashboard-and-reports.test.ts`, `apps/web/e2e/sprint5.spec.ts` (the notices bell) |
| A39 | A person's appearance choice (theme, density) is saved for them alone, applied at sign-in before the first screen, and cleared by Reset to defaults; nobody else can read or change it | 5 | `packages/db/test/sprint5.test.ts` (RLS: own row only), `packages/core/test/preferences-and-views.test.ts` (save, load, reset), `apps/web/e2e/sprint5.spec.ts` (try, save, a fresh sign-in, reset) |
| A40 | Every report filters by depot, kind and date range, pages and sorts, downloads as a formula-safe CSV (an audit event says who and what) and prints; it reads only from `reporting` views; a page is under 500 ms server time on the demo company | 5 | `packages/core/test/dashboard-and-reports.test.ts` (every slug runs, filters, the CSV and its audit event, a bad date is refused), `apps/web/e2e/sprint5.spec.ts`, the timings in `docs/sprint-5-handover.md` |
| A41 | A saved view is the owner's alone or shared to a role; sharing needs `reports.create`; a view is never edited; a view saved as someone else is refused | 5 | `packages/db/test/sprint5.test.ts` (the policies), `packages/core/test/preferences-and-views.test.ts`, `apps/web/e2e/sprint5.spec.ts` (a Kit Manager shares to Supervisors, who see it) |
| A42 | A fault report from a label creates a report against the item that reaches Needs action now, the item page, the bell and the Kit Managers' email, and changes nothing about the item by itself; No fault found needs a note and leaves the item as it was | 5 | `packages/db/test/sprint5.test.ts` (status untouched by an insert; a report is never edited; decided once), `packages/core/test/faults.test.ts`, `apps/web/e2e/sprint5.spec.ts` |
| A43 | Quarantine is the Kit Manager's decision: it records a failed inspection in their name, the existing rule quarantines the item, and only a passed inspection clears it; Linked points at an inspection record of the same item | 5 | `packages/core/test/faults.test.ts`, `packages/db/test/sprint5.test.ts` (a record of another item is refused), `apps/web/e2e/sprint5.spec.ts` |
| A44 | A forged, shortened, invented or replaced code gets one and the same Label not recognised page; a depot with public reporting off shows no form; the form works without JavaScript; a photo is checked by content and its metadata removed; every attempt is logged with the address | 5 | `packages/core/test/faults.test.ts` (invalid, retired, disabled, a GIF refused, EXIF gone), `apps/web/e2e/sprint5.spec.ts` (three bad codes, a quiet depot) |
| A45 | The eleventh report on one label in an hour and the twenty-first from one address in an hour are refused with a plain message and logged as refused | 5 | `packages/core/test/faults.test.ts` (both limits), `apps/web/e2e/sprint5.spec.ts` (both, through the trusted-proxy address) |
| A46 | The full export is one ZIP of every table as CSV with a manifest whose row counts and SHA-256 checksums match, without password hashes, two-factor secrets or session tokens; one person's export holds everything that names them; anonymising replaces their name and contact everywhere, keeps their history, is refused while they hold kit (the message names it) and is audited; all Administrator only | 5 | `packages/core/test/exports.test.ts` (the ZIP writer, checksums, secrets out, refusal while holding kit, a Kit Manager refused), `apps/web/e2e/sprint5.spec.ts` |
| A47 | The Overview has one Needs action now list in a fixed order with what to do on each row; a KPI band of five real figures with a delta chip only where a week of history exists; a share bar of items by state; out against in by week with an honest empty state; depot pills; the person's page and My kit use the same parts | 5 | `packages/core/test/dashboard-and-reports.test.ts` (no chip without history; the snapshot and backfill; the person's figures), `apps/web/e2e/sprint5.spec.ts`, `apps/web/e2e/s5-quality-bar.spec.ts` |
| A48 | Sprint 4's follow-ups: a correction is a new record linked to the first and the first is unchanged; the Certificates expired tab lists expired certificates and a download from it is audited; the bell counts what needs the person and the Notices page lists it; retention removes fault photos and drops audit months only when a period is set; every Sprint 5 table has forced RLS, the policies and an isolation test, and every table and column is commented | 5 | `packages/core/test/retention.test.ts`, `packages/core/test/inspections.test.ts`, `packages/db/test/site-isolation.test.ts`, `packages/db/test/data-dictionary.test.ts`, `apps/web/e2e/sprint5.spec.ts` |
