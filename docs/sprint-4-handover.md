# Sprint 4 handover: Safe to use

Branch `sprint-4/inspections` (PR #11), cut from `industrial-d/everywhere` after PR #10, so Sprint 4 is built in the Industrial look from the start. Written for Chris and for whoever starts Sprint 5.

## Done

- **IN-1, IN-2 (schedules and records):** migration `0007_inspections`: the `inspections` schema with schedules (one per item and scheduled kind rule, kept in step by triggers), append-only month-partitioned records (result, inspector as a user or a named external person with their company, date, notes, defect, checklist answers, a correction link), quarantines, certificates and reminders; the owner-run record trigger that applies the rules; reporting views; every table and column commented; RLS forced with the three policies and isolation tests.
- **IN-3 (quarantine in the database, A11, A12):** a failed result opens a quarantine and sets the item `quarantined`; only a passed scheduled inspection recorded by a person clears it; a direct status change is refused; check-out of a quarantined item is refused with the reason, including by a direct insert as the app role; a quarantined item out with someone is quarantined when it returns.
- **IN-4 (reminders, A13, A20):** the worker's daily `reminders-daily` job; one email a person a day to each depot's Kit Managers and Administrators for what falls due or expires in 30, 14 and 3 days; the holder told when kit falls overdue; each sent once (the `inspections.reminders` table is the record); mail through the customer's own server (`NORTHKIT_SMTP_URL`, `NORTHKIT_MAIL_FROM`, nodemailer MIT-0) or the outbox folder on the files volume.
- **IN-5 (pre-use checks):** the checklist on each pre-use kind rule (starter lines for the eight kinds; the kind page edits them); the check-out scanner's pre-use step with 56 px OK and Problem answers; a Problem records a failed check, quarantines the item and leaves it behind while the rest go; offline through the phone's copy and the one `/api/sync`.
- **IN-6 (certificates):** a PDF or photo (metadata removed) kept against the item with issuer, reference, issue and expiry dates, hashed, downloadable by a signed-in person with access to the depot; a newer one replaces an older; an expired one shows Expired and, with the setting on, stops a check-out.
- **Screens (standard 16):** `/inspections`, `/inspections/record`, the item page's Safe to use card, the kind page's checklist field, Settings' tick box and Email section, the Overview's Safe to use area; the quality bar covers the two new screen types.
- **Demo:** about 900 inspection records over three years through the services (33 overdue, 8 quarantined, 44 thorough-examination reports, two expired).
- **Fixed:** the settings screen could not save any number rule since Sprint 2 (`/^d+$/`).

## Counts

- Vitest: 31 files, 383 passed, 26 skipped (18 new db tests, 21 new service tests).
- Playwright at 1280 and 390 × 844 with axe: 79 passed, 7 skipped by design, three clean full runs in a row (6 new tests).
- Tables: 5 new, and 4 reporting views (39 documented in `docs/data-dictionary/`).

## Decisions (Proposed (built), Chris to confirm)

K49 pre-use checks are records of rule type `pre_use`; K50 who gets reminder emails; K51 the expired-certificate block is off by default; K52 mail from the environment only, with an outbox; K53 who may record what. Recorded in `docs/01-status-and-gates.md`.

## Not yet met (follow-ups)

- A correction form on a record (the link column exists; the screen writes new records only).
- An in-app reminder notice per person (the Overview and the Inspections tabs carry what is due on screen; IN-4's "in NorthKit" is read as that for now).
- A certificates-expired tab on the Inspections list, and download from the list.
- Sprint 5 (dashboard, reports, exports, the no-login fault report) and Sprint 6 (hardening) follow in the new look, as Chris asked on 9 Dec 2026.
