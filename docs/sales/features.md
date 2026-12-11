# NorthKit: features and highlights

The one catalogue the brochure, the FAQ, the website highlights and the demo script are written from. Everything here is built and tested in v1.0.0-rc1; the last section says what not to claim. Wording follows `positioning.md`: NorthKit records inspections and certificates; it never performs, certifies or signs off a statutory examination.

## The register

- **Kinds of item** (power tool, lifting gear, access equipment, ladder, harness, PAT item, test instrument, plant) each with editable inspection rules: the type (thorough examination, inspection, PAT test, calibration, pre-use check, other), the interval, whether it's required, and a note saying who should confirm it. The shipped intervals are defaults to confirm with your competent person, and each one says so until you review it.
- **Items** with a kind, an asset number (typed, or generated from the kind's prefix), serial, make, model, purchase date and cost, owned or hired in (with the hire company, reference and off-hire date), a location, notes, up to 10 photos (location and camera details removed before they're stored), and a kit set: a kit holds items that move with it.
- **QR labels**: a single 100 × 50 mm label, or A4 sheets of 21 or 65, for one item or everything a filter matches. The code is an opaque signed token, never the item's id. A replaced label retires the old print.
- **Import** from CSV or Excel: every problem listed by row and column before anything is stored, all or nothing; 2,000 rows in one go. Every list downloads as CSV, formula-safe, for Excel.
- **Retiring**: only an available item can be retired, with a reason; it stays in the register for its history.

## Where it is

- **Check out and check in** by scanning the label: to a person, a van or a site, in two taps, with a due-back date from the kind's default. The database refuses an item that is out, quarantined, missing, in transit or retired, and says why.
- **Bulk check-out** of several items to the same person or van in one go, told which one can't go and why.
- **Offline on the phone**: the phone keeps a copy of the kit it may see; check-outs, check-ins, missing reports and a stocktake made with no signal are queued and sent when it returns. The server is the record of truth; a clash (kit someone else took first) is kept and shown to both people.
- **Who has what**: by person, van, site and store, with the overdue filter and a CSV.
- **My kit**: what's out to me and when it's due back, with notices for what needs me.
- **Missing and found**: report an item missing from the phone; it needs action until it's found.
- **Transfers between depots**: sent, in transit, received at the other depot; visible only to the depots involved; a late transfer needs action.
- **Stocktake** of a store, a cage, a yard or a van: scan everything there; the result shows found, not found and found elsewhere, and only the choices you make are applied. Each location shows when it was last counted.
- **Every movement is evidence**: never edited or deleted; the item's position, holder and status change only by a movement.

## Safe to use

- **Schedules** from the kind's rules: every item of a kind has a due date for each scheduled rule, from its purchase date or from when it was added, moved on by each passed result.
- **Records** of what was found, by whom (a named person, or an external competent person with their company), when, with the report attached. Never edited: a correction is a new record linked to the first.
- **Quarantine in the database**: a failed result quarantines the item, and it can't be checked out by any screen or any direct insert until a passed inspection is recorded by a person. The item page says what the defect is and who recorded it.
- **Pre-use checks**: a kind's pre-use rule carries a short checklist in your own words; check-out asks it for each item; a Problem on any line records a failed check, quarantines the item and leaves it behind.
- **Certificates**: a PDF or photo kept against the item with issuer, reference and expiry; an expired one shows Expired everywhere; a setting (off by default) stops a check-out until the new one is recorded. Every download is in the audit log.
- **Reminders** by email, through your own mail server, to each depot's Kit Managers for what falls due or expires in 30, 14 and 3 days, and to the holder of kit on the day it falls overdue.
- **Fault reports from a scanned label, with no login**: anyone who scans an item's label sees the kind, the asset number and a short form (the problem, a few words, an optional photo, an optional name and phone), and nothing else about the item. The report reaches the Overview, the item page, the bell and the Kit Managers' email. It never changes the item by itself: a Kit Manager decides Quarantine (recorded as a failed inspection in their name), No fault found (with a note) or Linked to an inspection. Limits of 10 reports a label and 20 an address an hour; a depot can switch public reporting off.

## Seeing it

- **The Overview**: Needs action now, in a fixed order (quarantined kit, overdue inspections, overdue returns, missing kit, transfers not received, fault reports waiting), each row saying what to do and naming the oldest, and one all-clear line when there's nothing. Five key figures with a change against the same day last week once there's a week of history, a share bar of items by state, check-outs against check-ins by week, and a pill for each depot.
- **Reports**: thirteen, in five sections (Kit, Movements, Safe to use, Stocktakes, Audit): the item register, hired-in and off-hire dates, utilisation as days out, out and overdue by person, van and site, missing and found, transfers, inspections due and overdue by kind and depot, quarantined with reason and age, certificates expiring and expired, pre-use check failures, stocktake differences, last counted, and the audit log. Each filters by depot, kind and date range, pages, sorts, prints, and downloads as CSV. Views can be saved for yourself or shared to a role.
- **The audit log**: every create, change, delete, download and export, with who, when, before and after, never a secret; downloadable as CSV.
- **A reporting login**: a read-only database role that reads documented views for Power BI or Excel, and nothing else.

## People and access

- **Roles**: Administrator (everything, two-step sign-in required), Kit Manager (runs the register and records results), Supervisor (issues and receives kit for a depot, records inspections and pre-use checks), Operative (checks kit out and in to themselves and their own van, and does pre-use checks), Viewer (read-only). Each role's switches can be changed by an Administrator.
- **Depots**: each person works at every depot or only the depots listed; the database shows them nothing of any other.
- **Sign-in**: passwords of at least 12 characters checked against breached and common lists; lockout after five failures; two-step sign-in with an authenticator app, required for Administrators; no default accounts or passwords, ever. First-run set-up needs the one-time code printed at install.
- **Appearance**: light, dark or follow the device, and comfortable or compact rows, saved per person.
- **Accessibility**: built to WCAG 2.2 AA, at desktop, tablet and phone sizes, with 44 px targets (56 px on the scanner) for gloved hands.

## Your server, your data

- **Runs on your own server** with Docker: three containers and a database. Nothing is sent to NorthSpec, ever; the licence is checked on your server.
- **Exports**: every list and report as CSV; the whole register as one ZIP of every table with a manifest and checksums; one person's data as its own ZIP; anonymise a person who has left (refused while they still hold kit).
- **Retention** periods you set for fault-report photos and the audit log; nothing is deleted until you set one.
- **Backups**: a one-line script for the database and the files, and a restore that works on a fresh install of the same or a newer version.
- **An annual licence**, checked offline; 30 days' full use with none installed; a lapsed one turns NorthKit read-only, never dark, with everything there to read and export.

## What not to claim

- That NorthKit certifies, approves or signs off anything, or that using it makes a firm compliant with LOLER, PUWER or any regulation. It records what your people and your competent person did, and reminds you.
- A native app from an app store (it is a web app that works on a phone, offline included), scanners other than the phone's camera, SMS, a public API, links that share a record with a customer or an insurer, integration with accounts or hire-desk software.
- Pound figures or percentages for losses or savings.
- Hosting as a live option: it is on request.
