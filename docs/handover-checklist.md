# Handover checklist for a new NorthKit install

What you set up and own yourselves. NorthKit includes nothing of NorthSpec's: no hosting, no accounts, no keys, no access. Everything below is yours, so decide who holds each one before the install is used.

| Yours to set up | Notes | Who holds it |
| --- | --- | --- |
| **A server** | Linux with Docker Engine 24+ and Compose v2 (a Windows or Mac machine for a trial). About 2 GB of memory. Operating system and Docker updates are yours | `[name]` |
| **A DNS name and HTTPS certificate** | For example `kit.example.co.uk`, on your own reverse proxy in front of NorthKit. NorthKit assumes HTTPS | `[name]` |
| **The settings file `deploy/.env`** | Made by `deploy/install.sh` with fresh secrets: database passwords, the key that encrypts two-factor secrets, the one-time set-up code. Readable by one account; backed up in your secrets store; never shared | `[name]` |
| **The set-up code** | Printed once by the install; used once on the Set up screen by the person who becomes the first Administrator; then it stops working | `[name]` |
| **The first Administrator, and a second** | Each with two-factor sign-in on their own phone, so one lost phone is not a lock-out | `[names]` |
| **A mail server** | Your own SMTP account for reminder emails (`NORTHKIT_SMTP_URL`, `NORTHKIT_MAIL_FROM`). Without one, reminders go to an outbox folder on the server | `[name]` |
| **Backup storage** | `deploy/backup.sh` nightly from cron; dumps and the files archive copied off the server, encrypted; a restore tested on a spare machine | `[name]` |
| **The licence file** | From NorthSpec, installed under Settings → Licence. Until NorthSpec issues keys, every install runs a 30-day evaluation then goes read-only (reading and export always work). Keep the file with the settings file | `[name]` |
| **The reporting login** (optional) | Settings → Reporting login, for Power BI or Excel. Sees every depot; named staff only | `[name]` |
| **The reverse proxy addresses** | Settings → Reverse proxy, so public-report limits count the visitor's address | `[name]` |
| **Your paperwork** | The data map, retention note, DPIA template and security checklist in `docs/compliance/`, completed with your own details | `[name]` |
| **Who reads the changelog** | Someone watches for releases, applies security patches after a backup | `[name]` |

## First week

- [ ] Depots and their locations (stores, cages, yards, vans, job sites) entered under Depots and locations.
- [ ] Kinds reviewed: each kind's inspection rules and intervals confirmed with your competent person, and the note on each rule updated to say so.
- [ ] Items imported from the spreadsheet template (Import items), or added by hand; labels printed and fitted.
- [ ] Users added with the right role and depots; each has changed their temporary password.
- [ ] Existing inspection records and certificates recorded against items, so due dates are right from day one.
- [ ] A test check-out and check-in from a phone, a test fault report from a label, and a test reminder (set a rule due soon, or read the outbox).
- [ ] `NORTHKIT_PUBLIC_URL` set, so printed labels point at the public address.

## What NorthSpec gives you

The release package with its checksum, this documentation, `CHANGELOG.md`, `LICENCES.md`, the licence agreement, and your licence file. Nothing is hosted or held by NorthSpec; support, if you take it, is a separate arrangement.
