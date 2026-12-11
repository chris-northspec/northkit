# Security configuration checklist

What NorthKit does by itself, and what only you can do on your server. Tick each line before the install is used for real, and again after each upgrade. The administrator guide says how.

## Done by NorthKit (no action, but worth knowing)

- [x] No default password: first-run set-up needs the one-time code and creates the first Administrator.
- [x] Passwords hashed with Argon2id; 12 characters or more; common passwords refused; five failures lock for 15 minutes.
- [x] Two-factor sign-in (TOTP) available to everyone, required for Administrators; secrets encrypted at rest.
- [x] Every depot's data separated in the database by row-level security on every depot-owned table; the application's database role cannot bypass it.
- [x] Movements, inspection records and the audit log are append-only in the database.
- [x] Session cookies HTTPS-only, HttpOnly, SameSite; sessions end on idle and after 24 hours.
- [x] Security headers on every page: a per-request nonce Content-Security-Policy, no framing, same-origin referrer policy, no sniffing, no indexing, HSTS when HTTPS is on.
- [x] Uploads checked by content and size, stored outside the web root, served through permission checks; photo metadata stripped.
- [x] Public label page: signed codes, 10 reports per label and 20 per address an hour, every attempt logged; a depot can turn public reporting off.
- [x] No telemetry, no outbound connection except the mail server you name, no vendor login.
- [x] The database port is bound to the server itself (127.0.0.1) by default.
- [x] `/.well-known/security.txt` names NorthSpec's security contact for problems in the product.

## Yours to do

**Network and HTTPS**

- [ ] NorthKit sits behind your own reverse proxy with a valid HTTPS certificate; HTTP redirects to HTTPS.
- [ ] `NORTHKIT_COOKIE_SECURE` is `true` (the default) on the live install.
- [ ] `NORTHKIT_PUBLIC_URL` is the public HTTPS address, so labels and email links point at it.
- [ ] The proxy's addresses are entered under Settings → Reverse proxy, so public-report limits count the visitor, not the proxy.
- [ ] HSTS: NorthKit sends it; if the proxy also does, the two agree.
- [ ] The firewall allows only the proxy's port from the network; port 3030 and the database port are not reachable from outside the server.
- [ ] The database port mapping (`127.0.0.1:5450`) is removed from `deploy/docker-compose.yml` unless a reporting tool on the server needs it; if a reporting tool elsewhere needs it, it is opened deliberately, to known addresses, over TLS.

**Secrets**

- [ ] `deploy/.env` was made by `deploy/install.sh` (fresh random values), is readable by one account only, and is backed up somewhere safe. It is never committed, emailed or pasted anywhere.
- [ ] The set-up code was used once and is not kept anywhere else.
- [ ] `NORTHKIT_SECRET_KEY` is in your secrets store: losing it resets everyone's two-factor sign-in.
- [ ] The mail server credentials in `NORTHKIT_SMTP_URL` belong to a sending-only account.

**Accounts**

- [ ] Every Administrator has two-factor sign-in on (NorthKit enforces it) and there are at least two, so one lost phone is not a lock-out.
- [ ] Each person has their own account; no shared logins. Roles give the least access needed; Operatives need nothing beyond check out and in.
- [ ] Each person's depots are set to the depots they work at, not "every depot", unless their job needs it.
- [ ] Leavers are archived or anonymised the day they leave.

**Reporting login**

- [ ] The read-only reporting login is off unless it is used; when on, its password is strong and given to named staff only (it sees every depot).

**Backups**

- [ ] `deploy/backup.sh` runs nightly from cron, and the dumps and files archive are copied off the server, encrypted at rest.
- [ ] A restore onto a spare machine has been tested, and the date is noted here: `[date]`.
- [ ] Backup retention matches your retention schedule.

**Retention**

- [ ] The two retention periods (fault photos, audit log) are set, or 0 (keep) is a deliberate choice.

**Upgrades and watching**

- [ ] Someone checks `CHANGELOG.md` for new releases, and a release flagged **Security** is applied promptly after a backup.
- [ ] Docker Engine and the server's operating system receive security updates.
- [ ] The audit log is looked at now and then for failed sign-ins and refused public reports.

**Paperwork**

- [ ] The data map and the retention note (`docs/compliance/`) are in your records of processing; the DPIA template is completed if you need one.
- [ ] Staff know the register names who holds kit and who recorded inspections.
