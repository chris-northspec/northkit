# Releasing NorthKit

How a NorthKit version is numbered, tagged, packaged, checked and signed (standard 10, versioning and upgrades; standard 09, licensing and distribution). Written for whoever cuts the release; the buyer's side of upgrading is in the administrator guide.

## The version

NorthKit uses semantic versioning, `MAJOR.MINOR.PATCH`, with a pre-release suffix for a release candidate: `1.0.0-rc1`, then `1.0.0`.

- **PATCH** (1.0.0 to 1.0.1): bug fixes, no schema change, nothing the buyer must do. Always safe to apply.
- **MINOR** (1.0.1 to 1.1.0): new features, additive migrations, new settings with safe defaults.
- **MAJOR** (1.1.0 to 2.0.0): a change the buyer must act on. The CHANGELOG's upgrade notes say what.

The version lives in two places that a test keeps equal (`packages/core/test/licence.test.ts`): the root `package.json` (the workspace packages carry the same number) and `PRODUCT_VERSION` in `packages/core/src/product.ts`. It shows in Settings under Licence ("This version") and in the footer of every signed-in page, so support starts from a known point, and it goes into the licence check (a licence names the version band it covers).

To bump it: change the root `package.json` and the five workspace `package.json` files, change `PRODUCT_VERSION`, run `pnpm test`.

## Before the tag

Every step in `CI` locally, in CI's order, then the full Playwright suite at both sizes; `pnpm db:docs` current; the CHANGELOG's release section written for the buyer (Added, Changed, Fixed, Security, Upgrade notes) with the test counts; the release audit (Gate 2) recorded in `docs/01-status-and-gates.md`; the clean install, upgrade and licence-lapse tests passed from the docs alone. Nothing is tagged while a check is red or pending.

## The tag plan for v1.0.0-rc1

1. The release PR merges to `main` (`gh pr merge --merge --delete-branch`).
2. On an up-to-date `main`: `git tag -a v1.0.0-rc1 -m "NorthKit 1.0.0-rc1"` and `git push origin v1.0.0-rc1`. An annotated tag, a plain message, no sign-off of any kind (standard 14).
3. Build the artefacts from that commit (below) and record the checksum in the CHANGELOG's release section.
4. `1.0.0` follows the same way once the release candidate has been installed and used, with the fixes that showed up as PATCH-sized changes on top.

## The artefacts

```sh
pnpm release:build
```

`scripts/release.mjs` writes:

- `dist/northkit-1.0.0-rc1.tar.gz`: what a buyer installs from, with every path under `northkit-1.0.0-rc1/`. It holds `deploy/` (the install, backup and restore scripts, the Compose file and the Dockerfile), the source packages the Docker build compiles (`apps/`, `packages/`), the root package files (`package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, the two root `tsconfig` files and `.dockerignore`, which the Docker build needs), `LICENCES/` and `LICENCES.md`, `LICENSE.md`, `SECURITY.md`, `README.md`, `CHANGELOG.md`, and the buyer docs: `docs/user-guide.md`, `docs/admin-guide.md`, `docs/compliance/`, `docs/what-northkit-does-and-does-not-do.md`, `docs/handover-checklist.md` and `docs/accessibility-statement.md`.
- Nothing else: no `.git`, `node_modules`, tests or `e2e`, no `docs/screens`, `docs/research`, `docs/decisions`, sprint handovers or `docs/sales`, no `CLAUDE.md`, no `prompts`, no `.env` file, no `*.pem` or `*.key`.
- `dist/SHA256SUMS`: the archive's SHA-256, in the format `sha256sum` reads.

A buyer doc listed above that does not exist in the repo is named on the console and left out; `--strict` makes that a failure, which is how the release build should run.

`dist/` is ignored by git. The archive is a build output, never committed.

## How a buyer verifies the download

With `northkit-1.0.0-rc1.tar.gz` and `SHA256SUMS` in the same folder:

- **Linux:** `sha256sum -c SHA256SUMS` prints `northkit-1.0.0-rc1.tar.gz: OK`.
- **macOS:** `shasum -a 256 -c SHA256SUMS`.
- **Windows (PowerShell):** `(Get-FileHash .\northkit-1.0.0-rc1.tar.gz -Algorithm SHA256).Hash` and compare it, ignoring case, with the first field of `SHA256SUMS`.

A checksum that does not match means the download is damaged or has been altered: do not install it.

## The signing step (Chris)

A checksum proves the file is whole; a signature proves who published it. Not done in this repo, and no keys are made by any script here.

1. Keep a signing key outside every repo and every synced folder (the same rule as the licence key, `docs/admin/licence-keys.md`). This is a separate key from the licence key pair: the licence key signs customers' licence files; the release key signs the release's checksum file. Never use one for the other.
2. After `pnpm release:build`, sign `dist/SHA256SUMS` with that key and publish the signature beside the archive and the checksum file (for example `SHA256SUMS.sig`). The admin guide tells the buyer how to verify it once a public key is published.
3. Record the release (version, date, checksum, where the archive went) in the product register in the standards repo.

The licence key pair (K7, ADR 0005) is the other thing only Chris makes, and `NORTHSPEC_PUBLIC_KEYS` in `packages/licence/src/keys.ts` stays empty until it exists: with no key, every install runs the 30-day evaluation and then goes read-only. That is said plainly in the admin guide.

## Support policy

Security fixes go out as a PATCH on the current MINOR. A buyer who cannot take a feature upgrade can take the fix. A security-flagged release is the one NorthSpec tells every licence holder about.

## Checks done for 1.0.0-rc1 (S6-4)

### Upgrade from the Sprint 4 release (`091d8f1`)

Done on 10 December 2026 on the release machine, with a `git worktree` of `091d8f1` and a fresh database `northkit_upgrade_test`:

1. The old build's `pnpm db:migrate` applied its seven migrations (`0001` to `0007`), then its `pnpm db:seed-demo` stored the demo company: 3 depots, 9 people, 600 items, 803 movements, 904 inspection records, 5,728 audit events.
2. A sample was taken as text: the first twelve items (asset number, status, kind, depot, location), the twelve latest movements, the twelve latest inspection records, every user's email and two-factor flag, and the row counts above.
3. This build's `pnpm db:migrate` on the same database applied `0008_dashboard_reports_faults` and nothing else ("1 applied, 7 already up to date"); run again it applied nothing.
4. The sample and counts were taken again and compared with `diff`: identical, apart from two new audit events (`core.settings.create`) for the two settings rows the migration adds. `core.daily_figures` and `faults.reports` exist and are empty until the worker and the users fill them.
5. `pnpm db:check-rls` against the upgraded database: passed (every site-owned table has forced RLS, the isolation policy and the reporting policy; no product role can bypass RLS).

The same path is what `deploy/restore.sh` takes when an older dump is restored into a newer install: load, then migrate forward.

### Clean install from the README, on a fresh machine

Done on 10 December 2026 with `scripts/release/clean-install-check.sh`: a fresh `ubuntu:24.04` container running its own Docker Engine (29.10.1, Compose 5.8.1), given nothing but a read-only copy of this folder. Inside it, the README's commands and no others: copy the folder (3,006 files, no `node_modules`, builds or `.env`), `sh deploy/install.sh`, `docker compose -f deploy/docker-compose.yml up -d --build --wait`. The one change for a machine without HTTPS was `NORTHKIT_COOKIE_SECURE=false`, which the admin guide names in section 1.

- The images built and every service was healthy in 990 s on the release machine (an i5-13500T; the build is most of it). `http://localhost:3030/manifest.webmanifest` answered 200.
- A browser then did what a new customer does (`apps/web/e2e/release/clean-install.spec.ts`): the first visit went to **Set up**; the set-up code from the install, an organisation, the first administrator and the first depot were entered; two-factor set-up followed and could not be skipped; the set-up code was refused afterwards. Then a three-row CSV import (checked, then stored), a check-out of one item to the administrator with the pre-use check, and a passed inspection recorded on another item.
- One thing the check taught: a two-factor code is good once a time step, so a sign-in straight after set-up must wait for the next code. The user guide now says so in the two-factor section.

### Backup, then restore onto a second fresh machine

Done on 10 December 2026, the same script: machine A was backed up with `deploy/backup.sh` (the dump, the files archive and, as the admin guide's section 8 asks, a copy of `deploy/.env`), and a second fresh `ubuntu:24.04` container was installed the same way, with the old `deploy/.env` put in place before `sh deploy/install.sh` (which left it alone), then `sh deploy/restore.sh <dump> --yes`. Every service was healthy in 579 s; the restore took 23 s.

- The first visit to the second machine was sign-in, not Set up: the administrator came across. They signed in with their password and a code from the two-factor secret set up on the first machine; the three imported items were in the register, the ladder was still out to them on Who has what, and the harness still showed its passed inspection.
- The first attempt failed, and that is the point of the check. Run before the guide said to carry `deploy/.env` across, the second machine had its own `NORTHKIT_SECRET_KEY`, could not open the two-factor secrets in the dump, and the code step answered with a 500 and a reference. Three things changed: the sign-in and settings screens now say the key is not the one the codes were set up with (counted against nobody, on the audit log with its reason), `deploy/backup.sh`, the README and the admin guide keep `deploy/.env` with the backups and put it on the new server first, and the runbook's reset command now names the worker container, which carries the tools, not the web one, which does not.

### The licence lapse

Done on 10 December 2026 on the upgraded demo database above, served by this build (`apps/web/e2e/release/licence-lapse.spec.ts`, `RELEASE_MODE=lapsed`). With no licence installed, the organisation's set-up date was moved back 31 days (the row trigger that keeps `created_at` was paused for that one statement, as a superuser; nothing in the product can do it), which is what the licence check sees when the clock passes the thirtieth day.

- The banner read "read-only" for a Kit Manager who signed in with password alone; the Overview, the item list, an item's page and the Item register report opened; the item list's CSV download returned 200 with every row.
- Adding an item was refused with a plain message naming the licence, and the item was not stored (its asset number is absent from the export afterwards). The refusal comes from the database (every write runs in a READ ONLY transaction while the licence is lapsed), so no screen can get round it.
- Before the date was moved, the same banner read "Evaluation: 30 days left" with the end date, so a buyer sees the lapse coming.
