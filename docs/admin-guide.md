# NorthKit administrator guide

For the person who installs and runs NorthKit on your own server, and for the Administrator role in the app. Version 1.0.0-rc1. NorthKit runs entirely on your server: it sends nothing to NorthSpec, needs no account with anyone, and checks its licence offline.

## Contents

1. [What you need](#1-what-you-need)
2. [Install](#2-install)
3. [First-run set-up](#3-first-run-set-up)
4. [The reverse proxy and HTTPS](#4-the-reverse-proxy-and-https)
5. [Settings](#5-settings)
6. [Users and roles](#6-users-and-roles)
7. [Mail](#7-mail)
8. [Backups and restore](#8-backups-and-restore)
9. [Upgrades](#9-upgrades)
10. [The licence](#10-the-licence)
11. [The reporting login](#11-the-reporting-login)
12. [Export, people's data and retention](#12-export-peoples-data-and-retention)
13. [Security updates and support](#13-security-updates-and-support)
14. [security.txt](#14-securitytxt)
15. [Runbook](#15-runbook)

## 1. What you need

- A Linux server (Ubuntu LTS is what NorthSpec tests on) with **Docker Engine 24 or later** and **Docker Compose v2**. A Windows or Mac machine with Docker Desktop will do for a trial.
- About 2 GB of free memory and a few GB of disk for the database, photos and backups.
- A DNS name for it (for example `kit.example.co.uk`) and an HTTPS certificate on your own reverse proxy (section 4). NorthKit assumes HTTPS: its session cookies are only sent over HTTPS unless you turn that off for a test machine.
- Your own mail server if you want reminder emails (section 7).

Nothing else: no external database, no object store, no account with NorthSpec.

## 2. Install

1. Copy the NorthKit folder to the server, for example to `/opt/northkit`, and go there. (A release package is a `.tar.gz` with a `SHA256SUMS` file beside it; check the sum before unpacking.)
2. Make the settings file. This writes `deploy/.env` with fresh random passwords and keys, readable by you only, and prints the **set-up code once**:

   ```sh
   sh deploy/install.sh
   ```

   Note the code down. There is no default password anywhere in NorthKit.

3. Start it:

   ```sh
   docker compose -f deploy/docker-compose.yml up -d --build --wait
   ```

   The first start builds the images, which takes a few minutes. Four services: `db` (PostgreSQL 16), `migrate` (sets up the database and exits), `web` and `worker`.

4. Open `http://<server>:3030`. You are sent to **Set up** (section 3).
5. Put NorthKit behind your HTTPS reverse proxy before anyone else uses it (section 4).
6. Set `NORTHKIT_PUBLIC_URL` in `deploy/.env` to the address people will use, then restart (`docker compose -f deploy/docker-compose.yml up -d`). Label QR codes and email links use it.

Every setting is in `deploy/.env`, each with a comment. Keep that file safe: it holds the database passwords, the key that encrypts two-factor secrets, and the set-up code. Never put it in version control or send it to anyone.

The database listens on `127.0.0.1:5450` of the server only. Remove that port mapping from `deploy/docker-compose.yml` if nothing outside Docker needs it.

On Windows with Docker Desktop, if `up --build` stops with *additional privileges requested: --allow=fs.read*, run it with `BUILDX_BAKE_ENTITLEMENTS_FS=0` set (a Docker Compose build check, not a NorthKit setting).

## 3. First-run set-up

The first visit opens **Set up**. It asks for the **Set-up code** from the install, your **Organisation name** and **Time zone**, **Your name**, **Email** and a **Password** (12 characters or more; common passwords and ones that contain your name or the organisation's are refused), and your first depot (**Depot reference**, **Depot name**, **Town**, **Postcode**). Press **Finish set-up**.

The set-up code works once and stops working the moment the first administrator exists; five wrong codes lock set-up for 15 minutes. You are then signed in as the first Administrator and taken to **set up two-factor sign-in**: scan the key into an authenticator app (any TOTP app) and enter a code. Administrators cannot use NorthKit until two-factor is on.

Lost the set-up code before using it? `sh deploy/install.sh --new-setup-code`, then `docker compose -f deploy/docker-compose.yml up -d web`.

## 4. The reverse proxy and HTTPS

Run NorthKit behind your own reverse proxy (Caddy, nginx, Traefik, IIS: whichever you already run) that terminates HTTPS with your certificate and forwards to port 3030 on the server. The proxy should:

- Send everything to `http://<server>:3030` with the `Host` header of the public name and `X-Forwarded-For` carrying the visitor's address.
- Redirect HTTP to HTTPS.
- Allow uploads of at least 10 MB (photos and certificate files).

**HSTS.** NorthKit itself sends `Strict-Transport-Security: max-age=31536000` on every page while `NORTHKIT_COOKIE_SECURE` is `true` (the default), so browsers keep using HTTPS for a year. If your proxy also sets HSTS, keep the two in step. Do not add `includeSubDomains` at the proxy unless every subdomain of that name serves HTTPS.

**Headers the app sets itself** (you need not add them at the proxy): a `Content-Security-Policy` with a fresh nonce on every page, so only the app's own scripts run; `X-Frame-Options: DENY` and `frame-ancestors 'none'`, so NorthKit cannot be framed; `Referrer-Policy: same-origin`; `X-Content-Type-Options: nosniff`; `X-Robots-Tag: noindex, nofollow` (a staff system is never indexed); and a `Permissions-Policy` that allows the camera (for the scanner) and refuses location and microphone.

**Trusted proxies.** The limits on public fault reports (section 12 of the user guide) count reports per visitor address. Behind a proxy every request appears to come from the proxy, so name it in **Settings → Reverse proxy** (an address such as `10.0.0.5`, or a range such as `10.0.0.0/24`; several separated by commas). Only then is `X-Forwarded-For` believed, and only from those addresses.

**Test machines.** With no HTTPS, set `NORTHKIT_COOKIE_SECURE=false` in `deploy/.env`. Browsers also accept `http://localhost` with the default.

## 5. Settings

Under **Settings** (Administrators only):

| Section | What it holds |
| --- | --- |
| Organisation | Name, country code, time zone for new depots |
| Working rules | Prefix for generated asset numbers; reminder days before something falls due (default 30, 14, 3); default days out offered at check-out when a kind has none of its own; days before a location needs counting again (default 30); refuse a check-out while the item's current certificate has expired (off by default; a person still records the new one); days a fault report's photo is kept (0 keeps photos); days of audit log kept (0 keeps everything, otherwise 30 or more); minutes of warning before an idle session ends |
| Email | Whether a mail server is set (section 7) |
| Licence | State, licensee, reference, runs to, sites covered, this version; install a file or paste its text (section 10) |
| Reverse proxy | The addresses believed for the visitor's address (section 4) |
| Exports and people's data | Section 12 |
| Reporting login | Section 11 |
| Appearance | Every colour, type size and component in the live look; try and save a theme and density |

Depots (**Sites**) and their locations (stores, cages, yards, vans, job sites) are under Set up in the menu. A depot has a code, name, address, time zone and manager. Due dates and reminders use the depot's time zone.

Session lengths are in `deploy/.env`: `NORTHKIT_SESSION_IDLE_MINUTES` (default 720, one shift) and `NORTHKIT_SESSION_ABSOLUTE_HOURS` (default 24).

## 6. Users and roles

**Users → Add a user**: name, email, role and the depots they work at (every depot, or the depots listed). Give them a temporary password; they must change it at first sign-in. On a user's page: **Save details**, **Save access**, **Give them a temporary password**, **Reset two-factor sign-in** (when someone has lost their phone), archive. An archived person cannot sign in but stays in every record that names them; to remove their name, see anonymising in section 12.

**Roles** shipped: Administrator (locked: always full access at every depot, two-factor required, at least one active one must exist), Kit Manager, Supervisor, Operative, Viewer. A role is switches by area (view, create, edit, approve), whether two-factor sign-in is required, and whether it covers every depot or only the depots listed on the user. Changing a role changes what every holder can do at once, without them signing in again. Add roles of your own.

What a person sees is decided in the database by the depots on their account: lists, pages opened by id, search, exports and the audit log show nothing from any other depot.

Passwords are hashed with Argon2id. Five failed sign-ins lock an account for 15 minutes; the sign-in page says the same thing for an unknown email and a wrong password. Two-factor is TOTP (any authenticator app); its secrets are encrypted at rest with `NORTHKIT_SECRET_KEY`. Changing that key turns off everyone's two-factor sign-in, so back it up with `deploy/.env`.

## 7. Mail

Reminders (inspections and certificates due in 30, 14 and 3 days, or the days you set; overdue returns on the day) are sent by the worker at 07:00 server time through **your own mail server**. In `deploy/.env`:

```
NORTHKIT_SMTP_URL=smtp://user:password@mail.example.co.uk:587
NORTHKIT_MAIL_FROM="NorthKit <northkit@example.co.uk>"
```

Use `smtps://` for port 465. Restart the worker after changing them (`docker compose -f deploy/docker-compose.yml up -d worker`). With neither set, each message is written as a `.eml` file to an outbox folder on the files volume (`/data/files/outbox` inside the containers) instead, so nothing is lost; **Settings → Email** shows which is in force. NorthKit never sends mail through anyone else's server, and each reminder is sent once.

Reminders go to every live account with inspection rights at the depot (Kit Managers and Administrators) and, for overdue returns, to the holder.

## 8. Backups and restore

Two things hold your data: the PostgreSQL database and the files volume (photos, certificate files, the mail outbox).

```sh
sh deploy/backup.sh
```

writes a compressed database dump (`deploy/backups/northkit-<time>.dump`) and an archive of the files volume beside it, checks the dump can be read, and deletes dumps older than `NORTHKIT_BACKUP_KEEP_DAYS` (default 14) from `NORTHKIT_BACKUP_DIR` (default `deploy/backups`). The dumps hold personal data and are readable by the user who ran the script only.

Run it nightly from cron:

```
30 2 * * * cd /opt/northkit && sh deploy/backup.sh >> deploy/backups/backup.log 2>&1
```

**Copy the dumps off the server** (another disk, another site, your backup service), **and a copy of `deploy/.env` with them**, held as tightly as the dumps. A backup on the same server does not survive losing the server, and a dump without the server's `NORTHKIT_SECRET_KEY` cannot check anyone's two-factor codes (the script reminds you each run).

To restore, on the same server or on a fresh install made with `deploy/install.sh`:

```sh
sh deploy/restore.sh deploy/backups/northkit-<time>.dump
```

It checks the dump, stops the web app and worker, replaces the database, loads the dump, then runs the migrate step, which sets the role passwords from this server's `deploy/.env` and applies any newer migrations (so a backup from an older version upgrades on the way in). Type `RESTORE` to confirm, or pass `--yes` from a script. The files archive beside the dump is restored onto the files volume with it. Test a restore onto a spare machine before you need one.

**Moving to a new server.** Everyone's two-factor secrets are sealed under the old server's `NORTHKIT_SECRET_KEY`, so the new server needs that key. Copy the folder (section 2), put the old `deploy/.env` into `deploy/` **before** `sh deploy/install.sh` (it leaves an existing file alone), start NorthKit, copy the dump and files archive over and run `deploy/restore.sh`. If you ran `install.sh` first, put the old `NORTHKIT_SECRET_KEY` value into the new file and restart. Without the old key nobody whose two-factor sign-in is on can get in: the sign-in screen says so, and two-factor has to be reset for each of them (section 15).

## 9. Upgrades

NorthKit uses semantic version numbers: a patch (1.0.1) is fixes only; a minor (1.1.0) adds features and only ever adds to the database; a major (2.0.0) may need a step from you, and `CHANGELOG.md` will say so under **Upgrade notes**.

1. Read `CHANGELOG.md` for the version you are moving to.
2. Take a backup (section 8).
3. Replace the folder's contents with the new version, keeping `deploy/.env`, `deploy/backups/` and the Docker volumes. Compare `deploy/.env.example` for any new setting; every new setting has a safe default, so nothing stops if you leave it.
4. `docker compose -f deploy/docker-compose.yml up -d --build --wait`. The migrate step applies every migration not yet applied, in order, forward only; nothing is dropped or rewritten in place.
5. Check **Settings → Licence → This version** shows the new number, and open the Overview.

Skipping versions is fine: every migration in between runs in order. A backup from an older version restores into a newer one.

## 10. The licence

The licence is a signed file from NorthSpec, checked on this server only: NorthKit never contacts NorthSpec and needs no internet connection to verify it. Install it under **Settings → Licence** (choose the file, or paste its text), or from the server with `pnpm licence:install --file <path>` inside the tools container.

States shown in Settings and on the banner:

| State | What it means |
| --- | --- |
| Evaluation | No licence installed. Everything works for 30 days from set-up; the banner says how many days are left |
| Valid | A licence is installed and in date |
| Expiring | 60, 30 and 7 days before the end: a reminder to renew |
| Grace | Up to 30 days after the end date: still fully working |
| Lapsed, No licence, or Invalid | Read-only |

**Read-only never locks anyone out.** Everyone can still sign in, read everything, print, download reports and run the exports. Nothing is deleted. What stops is adding and changing: the database itself refuses writes, so it cannot be worked around from a screen. Installing a new licence file brings it back at once, with no reinstall and no data touched. A renewal is simply a newer file.

A licence names the licensee, a reference, the versions it covers and, if any, an end date and the number of depots it allows; adding a depot beyond that number is refused.

**Until NorthSpec issues licence keys, no licence file can be verified.** The list of trusted signing keys built into this release is empty, so every install, including yours, runs the 30-day evaluation and then goes read-only. NorthSpec will issue the keys and your licence file before the first general release; a version carrying the keys will be a normal upgrade.

## 11. The reporting login

For Power BI, Excel or any SQL tool: **Settings → Reporting login** turns on the read-only database role `northkit_readonly`, sets its password (also `NORTHKIT_READONLY_DB_PASSWORD` in `deploy/.env`; blank means it cannot sign in) and turns it off. It can read the documented views in the `reporting` schema and nothing else: no password hashes, no two-factor secrets, no sessions, no raw tables. Each view is documented in `docs/data-dictionary/reporting.md`.

It sees **every depot's data**, so give it to your own staff only. Reach it on the database port (5450 on the server by default, bound to the server itself; open it to your network deliberately and over TLS if the reporting tool runs elsewhere).

## 12. Export, people's data and retention

**Settings → Exports and people's data** (Administrators only; every use is written to the audit log):

- **Full export**: one ZIP of every table as CSV, streamed table by table, with a `manifest.json` of row counts, sizes and SHA-256 checksums. Password hashes, two-factor secrets, session tokens and the sessions table are left out. For your own records, an auditor, or moving away.
- **One person's data**: a ZIP of everything that names a person, for a subject access request.
- **Anonymise a person who has left**: replaces their name with "Former user N" everywhere, including the audit log, and removes their sign-in. Refused while they hold kit (it names the kit: check it in first). Type `ANONYMISE` to confirm. It cannot be undone.

**Retention** (Working rules): days a fault report's photo is kept, and days of audit log kept. Both default to 0, meaning keep. The worker applies them once a day at 02:00 server time: photos past their period are removed (the report's words stay, and the row records when the photo went); whole months of audit log older than the period are dropped. Everything else is kept for as long as you keep NorthKit: the register is your record. See `docs/compliance/` for the data map, the DPIA template and the retention note written for your own paperwork.

## 13. Security updates and support

- Version numbers are semantic (section 9). A **security fix is released as a patch** (for example 1.0.1) and is flagged **Security** in `CHANGELOG.md`, so you can take it without taking a feature upgrade. NorthSpec tells licence holders when one is released; check the changelog of each release before upgrading.
- The dependency list and every third-party licence are in `LICENCES.md`.
- Support is a separate, optional arrangement with NorthSpec: NorthKit works without it. Bugs and security problems in the product are NorthSpec's; your server, network, proxy and backups are yours.
- When asking NorthSpec for help, send the version (Settings → Licence) and, for an error page, the reference it shows. Never send a backup, an export or a screenshot with personal data.

## 14. security.txt

NorthKit serves `/.well-known/security.txt` on your install. It names NorthSpec's security contact (`security@northspec.co.uk`) and an expiry date, so a researcher who finds a problem **in the product** can tell the people who can fix it. It is a static file in the app and needs nothing from you.

A problem with **your server or your data** (a lost password, a mis-set proxy, a suspected breach of your install) is for your own IT team and, where the law requires it, your own data protection officer. NorthSpec holds none of your data and cannot see your install. If you want researchers to reach you as well, put your own contact in front of the app at the proxy for that path.

## 15. Runbook

**Something is wrong.** `docker compose -f deploy/docker-compose.yml ps` shows which services are running; `docker compose -f deploy/docker-compose.yml logs --no-color web worker` shows their logs. Logs hold no passwords, tokens or personal records. Error pages show a reference you can search the logs for.

**Restore from backup.** Section 8. On a replacement server: copy the folder, put the old server's `deploy/.env` in place (or at least its `NORTHKIT_SECRET_KEY`) before `deploy/install.sh`, start NorthKit, copy the dump and files archive over and run `deploy/restore.sh`. With a different key nobody's two-factor codes can be checked: the sign-in screen says so.

**Rotate a secret.** All in `deploy/.env`; restart after each (`docker compose -f deploy/docker-compose.yml up -d --build --wait`):

| Secret | How |
| --- | --- |
| `POSTGRES_PASSWORD` (database superuser) | Change it in `deploy/.env`, then inside the db container run `ALTER USER postgres PASSWORD '<new>'` |
| `NORTHKIT_APP_DB_PASSWORD`, `NORTHKIT_READONLY_DB_PASSWORD` | Change in `deploy/.env` and restart: the migrate step sets them in the database |
| `NORTHKIT_SECRET_KEY` | Every two-factor secret is sealed under it, so after a change nobody's codes can be checked (the sign-in screen says so) until two-factor is reset for each person (their user page, or `admin:reset-mfa` below for an Administrator) and they set it up again. Do it only if the key may have leaked |
| `NORTHKIT_SETUP_CODE` | Only matters before the first administrator exists: `sh deploy/install.sh --new-setup-code` |
| Mail password in `NORTHKIT_SMTP_URL` | Change at your mail server, update the URL, restart the worker |
| The reporting login password | Settings → Reporting login |

**A person is locked out.** Five failed sign-ins lock for 15 minutes; wait, or an Administrator gives them a temporary password. Lost phone: **Reset two-factor sign-in** on their user page. Every Administrator locked out: `docker compose -f deploy/docker-compose.yml exec worker pnpm admin:reset-mfa --email <address>` (the worker container carries the command-line tools) resets that administrator's two-factor; they set it up again at their next sign-in.

**The licence has lapsed.** Everything is readable and exportable; install the renewed file (section 10).

**Disk filling.** Backups (`NORTHKIT_BACKUP_KEEP_DAYS`), the files volume (photos and certificates: 10 MB each at most) and the database. Set the retention periods (section 12) if the audit log or fault photos are the cause.

**Taking NorthKit offline for maintenance.** `docker compose -f deploy/docker-compose.yml stop web worker`; phones that were mid-task keep their queued movements and send them when it is back.
