# Data protection impact assessment: NorthKit

A template, pre-filled with what NorthKit does. Replace every `[...]` with your own details and strike out anything that does not apply to you. Whether a DPIA is required is your decision; the ICO's guidance says one is needed where processing is likely to result in a high risk to individuals. A kit register of your own staff is normally low risk, but the template is here so the questions are answered once.

## 1. The parties

| | |
| --- | --- |
| Controller | `[Your organisation's legal name and address]` |
| Data protection officer or contact | `[Name and contact]` |
| Processor | None for the data in NorthKit. NorthKit runs on your own server; NorthSpec (the software's author) holds no data, has no access to your install and makes no connection to it. If you ask NorthSpec or anyone else to work on your install (a support session, a managed upgrade), that activity needs its own agreement |
| Sub-processors | Your own hosting (if the server is hosted for you): `[provider]`. Your own mail server for reminder emails: `[provider]` |
| Assessment date and owner | `[date]`, `[name]` |

## 2. What the processing is

NorthKit is a register of plant, tools and equipment: where each item is, who has it, and whether it is in date to use. Personal data is incidental to that purpose: staff are named so that kit can be checked out to them, so that records say who inspected what, and so that changes are accountable.

**Data subjects:** your staff and contractors who sign in; external competent persons named on inspection records; members of the public or site staff who report a fault from a label and choose to give a name or phone number.

**Categories:** see `data-map.md`: names, sign-in emails, optional phone numbers, sign-in security data, session addresses, custody of kit, inspection records, fault reports (with an optional photo), the audit log, reminder emails, backups. No special category data is collected; a fault-report photo or free-text note could contain some only if a person typed or photographed it.

**Volume:** `[number of users]` users across `[number of depots]` depots; `[number]` items.

## 3. Purpose and lawful basis

| Processing | Purpose | Lawful basis (your choice) |
| --- | --- | --- |
| Staff accounts and sign-in | Running the register and controlling access | `[Legitimate interests / contract of employment]` |
| Custody of kit | Knowing who has what, chasing returns, insurance | `[Legitimate interests]` |
| Inspection records and certificates | Keeping the records of examinations and inspections of work equipment, and showing they were done | `[Legal obligation under health and safety law / legitimate interests]` |
| Fault reports | Taking defects out of use and following them up | `[Legitimate interests]` |
| Audit log | Accountability and security | `[Legitimate interests]` |
| Reminder emails | Telling the right people what is due | `[Legitimate interests]` |

NorthKit records inspections and certificates; it never performs, certifies or signs off a statutory examination. The duty to have examinations done by a competent person remains yours.

## 4. Necessity and proportionality

- **Minimisation.** NorthKit asks for a name and email to sign in and nothing else about a person; phone is optional. Fault reporters are not required to give a name. Photos have their location and camera details removed before storage.
- **Accuracy.** People edit their own details; Administrators can correct any account. Records of custody and inspection are evidence and are corrected by a new linked record, never rewritten.
- **Retention.** Custody and inspection records are kept for as long as you keep the register (your retention decision for health and safety records applies). Two periods are yours to set in Settings: how long a fault-report photo is kept, and how many months of audit log are kept. Backups follow your own backup retention. A leaver's name can be removed by anonymising.
- **Rights.** Access (one person's data as a ZIP), erasure (anonymise), rectification (the user page) and portability (the full export) are all done from the product's own screens by an Administrator, with no developer.
- **Transparency.** Tell staff in your privacy notice that the register records who holds kit and who recorded inspections, and tell fault reporters on the label page that a name and phone are optional (the page says so).

## 5. Security measures

Built into the product:

- Every person sees only the depots on their account; the database enforces it (row-level security) on every table that belongs to a depot, so no screen or link can show another depot's data.
- Passwords hashed with Argon2id; two-factor sign-in available to everyone and required for Administrators; five failed sign-ins lock an account for 15 minutes.
- Sessions end after an idle period and after 24 hours; cookies are HTTPS-only by default.
- Every change, export and sign-in is in an append-only audit log, without secrets.
- Public endpoints (the label page) are signed, rate-limited and logged; a forged or old label shows nothing.
- Uploaded files are checked by content, limited in size and stored outside the web root, served only through permission checks; photo metadata is stripped.
- Security headers set on every page: a nonce-based Content-Security-Policy, no framing, strict referrer policy, HSTS, no indexing.
- No outbound connections except to the mail server you name; no telemetry; no vendor access.
- Exports and anonymising are Administrator-only and audited.

Yours to provide (see `security-configuration-checklist.md`): the HTTPS proxy and certificate, firewall rules, who holds the server's settings file, backups kept off the server and encrypted, and the reporting login's password.

## 6. Risks and measures

| Risk | Likelihood | Severity | Measure | Residual |
| --- | --- | --- | --- | --- |
| Someone at one depot sees another depot's staff and kit | Low | Low | Row-level security in the database; depots on each account | Low |
| A lost or stolen phone with NorthKit open | `[...]` | Low | Sessions end on idle; sign-out clears the offline copy and queue; two-factor for Administrators; an Administrator can reset two-factor | Low |
| A backup is lost or read by the wrong person | `[...]` | Medium | Dumps are readable by one user only; you encrypt and store them off the server | `[...]` |
| A fault reporter's name and phone are seen by more staff than needed | Low | Low | Reporter details show only to staff with inspection rights at that depot | Low |
| A leaver's name stays in records | Low | Low | Anonymise from Settings; custody and inspection history kept without the name | Low |
| Free text or a photo contains something sensitive | Low | `[...]` | Guidance to staff; the photo retention period; Administrators can remove a photo | `[...]` |
| The server is breached | `[...]` | High | Your perimeter controls; secrets in one file outside the repo; passwords hashed; two-factor secrets encrypted at rest; audit log | `[...]` |

## 7. Consultation and sign-off

| | |
| --- | --- |
| Consulted | `[staff representatives, DPO, IT]` |
| Decision | `[Proceed / proceed with measures / do not proceed]` |
| Signed | `[name, role, date]` |
| Review date | `[date]` |
