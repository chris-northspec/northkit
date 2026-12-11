# NorthKit data map

What personal data NorthKit stores, where, why, for how long, and who can see it. For your records of processing under UK GDPR. You are the controller: NorthKit runs on your own server, and NorthSpec holds none of your data and cannot see your install.

The full list of tables and columns is in `docs/data-dictionary/`; every column holding personal data is marked **[personal]** there, and this page is drawn from those marks. Everything else NorthKit stores is about kit (items, kinds, locations, movements, inspection records, certificates, settings) and names people only through the columns below.

## Categories

| Category | What | Where (table and columns) | Why it is stored | Default retention | Who can see it |
| --- | --- | --- | --- | --- | --- |
| Staff accounts | Name, sign-in email, phone number (optional) | `core.users`: `display_name`, `email`, `phone` | To sign in, to be named in records, to be reached | Kept while the account exists; **anonymise** (below) replaces the name and removes the sign-in | Everyone signed in sees names; Administrators see email and phone on the user page |
| Sign-in security | Password hash (Argon2id), encrypted two-factor secret, failed sign-in count, lock-out time, last sign-in time | `core.users` | To sign in safely | As the account | Nobody: hashes and secrets are never shown, exported or readable by the reporting login |
| Sessions | Session token (hashed), IP address and browser user agent at sign-in, times | `core.sessions`: `ip_address`, `user_agent` | To keep someone signed in and to end sessions | Ended sessions are deleted by the worker daily; a session ends after the idle time and 24 hours at most | Nobody from a screen; left out of the full export |
| Van assignment | Which person a van is assigned to | `core.locations.assigned_user_id` | So "to my van" means theirs | While the location exists | Everyone who can see the depot |
| Custody of kit | Who holds an item now; who it went to and from on each movement; who scanned in a stocktake; who closed a stocktake or transfer | `register.items.holder_user_id`; `movements.movements.from_user_id`, `to_user_id`; `movements.stocktake_lines.scanned_by`; `movements.stocktakes.closed_by`; `movements.transfers.closed_by` | The register's purpose: where kit is and who has it | Kept: movements are the evidence of custody and are never edited or deleted | People at the depot (row-level security); the reporting login |
| Inspections | Who recorded or carried out an inspection; an external competent person's name and company | `inspections.records.inspector_user_id`, `inspector_name`, `inspector_company`; `created_by` | Who found what, when: the record a competent person's report is kept against | Kept: inspection records are evidence and never edited or deleted (corrections are new records) | People at the depot; the reporting login |
| Fault reports | A reporter's name and phone if they chose to give them (public reports); the signed-in reporter (staff reports); who decided; an optional photo | `faults.reports`: `reporter_name`, `reporter_phone`, `reporter_user_id`, `decided_by`, photo columns | To follow up a report and record the decision | The report is kept; the **photo** is removed after the days you set in `retention.fault_photo_days` (0 keeps it) | People at the depot who can see inspections; the reporting login (names, not the photo) |
| Audit log | Who did what and when, the record before and after (without secrets), the IP address for sign-in events, and each public fault-report attempt by address | `audit.audit_events`: `actor`, `before`, `after`, `ip_address` | Accountability: every create, change, delete, export and sign-in | Kept; whole months older than `retention.audit_days` are dropped (0 keeps everything) | Administrators (and roles with user rights); the reporting login |
| Reminder emails | Addresses the worker sends reminders to | Sent through your own mail server, or written to the outbox folder on the files volume when none is set | Reminders | Outbox files stay until you clear them | Whoever can read the server's files volume |
| Backups | Everything above, as it stood | `deploy/backups/` and the files archive | Recovery | `NORTHKIT_BACKUP_KEEP_DAYS` (default 14), and whatever you copied elsewhere | Whoever holds the backups |

## What is not stored

- No location tracking of people or phones. Where and when a photo was taken is stripped before it is stored.
- No usage analytics, no error reporting to anyone, no telemetry of any kind. NorthKit makes no outbound connection except to the mail server you name.
- No personal data in URLs or logs. Log lines carry ids and error references, never names, passwords, tokens or records.
- The public label page (`/i/<code>`) shows only the kind of item and its asset number and takes a fault report. It never shows who holds the item, where it is, or any history.

## Rights requests, from the product's own screens

| Request | Where |
| --- | --- |
| Access: everything that names a person | Settings → Exports and people's data → **One person's data** (a ZIP) |
| Erasure of a leaver | Settings → Exports and people's data → **Anonymise a person who has left**: the name becomes "Former user N" everywhere, including the audit log; sign-in removed. Refused while they still hold kit |
| Rectification | Their user page (name, email, phone) |
| Portability of the whole register | **Full export** (every table as CSV with a manifest) |

Custody and inspection records are kept after a person leaves because they are evidence of who had what and who found what; anonymising keeps the record and removes the name.

## Where it lives

On your server only: the PostgreSQL database and the files volume, both inside Docker volumes on the machine you installed on; the backups wherever you keep them. Access is by the application's own database role (which can never bypass row-level security), the superuser for backups and migrations, and the optional read-only reporting role. There is no NorthSpec account, support login or back door.
