# Sprint 6 handover: the release candidate

Branch `sprint-6/release`, on top of Sprint 5 (PR #12). Written for whoever picks NorthKit up next, and for Chris's merge and tag. The CHANGELOG's `1.0.0-rc1` section is the buyer's view; this is the builder's.

## What was done

**S6-0.** K39 to K63 recorded as Approved (Chris, 10 Dec 2026). BrandCentre `northkit/screens/` holds eleven Sprint 5 demo-company shots (Overview light, dark and phone; a report light and dark; the fault form at 1280 and on a phone; the appearance preview light and dark; an item page; the check-out scanner) with `SHA256SUMS`; the README's colour table follows standard 16 and gains Screens and Brochure sections.

**S6-1 accessibility.** `apps/web/e2e/a11y.spec.ts`: ten keyboard-only journeys (sign-in with two-factor; check-out of two items with the pre-use check and a check-in; a transfer; a stocktake; an inspection with a certificate; a fault report from a label and the decision; a report, filter and saved view; an import; the full export and anonymising a leaver; settings and appearance), a Tab through every focusable element on 22 pages at both sizes (focus ring present, nothing obscured), 200% zoom, 320 px reflow, three tablet widths with axe, reduced motion, 44 and 56 px targets, screen-reader names. `docs/accessibility-statement.md` (K70) is written for the buyer to republish. Fixed on the way: reduced-motion left the duration tokens at their values; breadcrumb links could be narrower than 44 px; a token name in the appearance preview pushed a 320 px page sideways; "1 items stored".

**S6-2 security.** `apps/web/e2e/security.spec.ts` (headers and the nonce on every script, nothing from the repo over HTTP, signed-out refusals, an operative's refusals and another depot's item, the session cookie and sign-out). `apps/web/src/proxy.ts` now sets a per-request nonce with `'strict-dynamic'` (Next 16.4's render-timing probe is allowed by hash, the one inline script without a nonce), HSTS when cookies are secure, and a 307 to sign in for any page opened with no session cookie; `next.config.ts` adds X-Robots-Tag; `/.well-known/security.txt` is published. `docs/security-review.md` records the OWASP Top 10 and ASVS L1 review, the findings and the residual risk. The isolation probe reran at volume. gitleaks ran over the whole history. The K18 picomatch advisory was withdrawn, so PR #13 removes the only allow-list entry for Chris to merge (K64); the release branch changes no allow-list.

**S6-3 performance.** `pnpm db:seed-volume` (K69): 10 depots, 23,400 items (2,340 kit sets), 501,182 movements, 116,415 inspection records, 4,898 fault reports, 7,300 daily figures, 1.3 million audit events, in about 27 minutes. `pnpm perf:measure` times every page and the sync API in a browser; `pnpm perf:jobs` times the daily figures, reminders and retention jobs, a 2,000-row import and the full export, and probes isolation at scale. Results and the machine spec: `docs/performance/`. Measured twice. The first run put every signed-in page at about 500 ms and four reports far over: the notices bell ran eight inspection queries a page, row-level security read the depot scope once a row, the reporting views did the same, "Out and overdue" sorted every movement (17 s), and the audit report compared a timestamptz with a date so the planner estimated one row (13 s). After migration 0009 and the service fixes, every page and report but one sits between 104 and 310 ms (Overview over all depots the slowest), the audit report at 160 ms, movements out at 115 ms, 200 offline changes at a 23 ms median. The one exception is utilisation (0.8 to 1.0 s a pass at 500,000 movements, a window over every movement); it is documented, ceilinged in the perf run, and a precomputed table of spells is proposed for 1.1. Jobs: reminders-daily 17 s to 60 ms, the full export 8 minutes to 69 s (138 MB, 341 MB peak memory) with keyset paging instead of OFFSET. The isolation probe as a one-depot user saw 0 rows from any other depot in 17 tables. Full tables in `docs/performance/README.md`.

**S6-4 install, upgrade, licence.** `scripts/release/clean-install-check.sh`: two fresh Ubuntu 24.04 containers with their own Docker; the README's commands and nothing else; a browser does the first customer's journey (`apps/web/e2e/release/clean-install.spec.ts`); backup on A, install and restore on B, the same data checked on B. The restore failed first: B's own `NORTHKIT_SECRET_KEY` could not open the two-factor secrets in the dump and the code step gave a 500. Fixed in the product (a clear message, counted against nobody, on the audit log), in the backup script, README and admin guide (`deploy/.env` travels with the backups and goes on the new server before `install.sh`), and in the check, which then passed; the runbook's reset-mfa command now names the worker container. The upgrade from `091d8f1` (seven migrations) to this build: one migration applied, every count and sample identical. The licence lapse on an aged install: read-only banner, reading and export work, a write refused by the database. All recorded in `docs/release/README.md`. Doc fixes found by the checks: the once-per-step two-factor code (user guide), `NORTHKIT_COOKIE_SECURE=false` for a test machine (already in the admin guide, confirmed), the reporting-login page's link.

**S6-5 versioning and documents.** `1.0.0-rc1` in every `package.json` and `PRODUCT_VERSION`, shown in the footer (K66). `pnpm release:build` makes `dist/northkit-1.0.0-rc1.tar.gz` and `SHA256SUMS`; the signing step is documented for Chris and makes no key (K67). The documents set (K71): user guide, administrator guide, compliance pack, what NorthKit does and does not do, `LICENCES.md` (78 packages, kept current by `scripts/write-licences.mjs --check`), the handover checklist, the EULA placeholder flagged. The sales kit (`docs/sales/`): positioning, features, FAQ, website highlights, demo video script, one-page brochure text, and the eight-page PDF brochure built by `pnpm brochure:build` with title-only metadata (K68 for the licence wording).

**S6-6 Gate 2.** The quality bar over every page in one run (`QBAR_ALL=1`, 37 screen types, 1,767 checks, five widths, light and dark), the rc1 screenshot set in `docs/screens/quality-bar/rc1/` and `C:\Northspec\screenshots\northkit-rc1-2026-12-10\`, every acceptance test A1 to A48 recorded under Gate 2 in `docs/01-status-and-gates.md`. It found two primary buttons on the empty Items and Kinds lists and, looked at by eye, the wordmark clipped to "N" in the icon rail; both fixed. The three full browser runs found a race in Finish scanning (a queued scan could be missing from the result), fixed in the sync queue and the button.

**Brochure and website.** The brochure PDF is in `docs/product/`, BrandCentre `northkit/` and the website repo's `public/downloads/` (branch `site/northkit-brochure`, with the site's checks extended to it); the website highlights handoff is `C:\Northspec\repos\website-northkit-highlights.md`. There is no NorthKit page until K3.

## Counts

Vitest: 38 files, 445 passed, 30 skipped (475 tests on PostgreSQL 16; 5 new for Sprint 6: the once-a-query policy form and the volume indexes, out-and-overdue from each item's latest movement, the audit type list, the two-factor key mismatch, the sync queue's fresh pass). Playwright: 146 passed, 12 skipped by design (158 tests; 46 new: the keyboard-only journeys and the other accessibility checks, the security spec, the whole-app quality bar), three clean full runs in a row. Quality bar: 37 screen types, 1,767 checks, no problems. Lint, typecheck, migrate twice, RLS check, data dictionary, build, audit, gitleaks (on this machine and in CI) and the licence check all exit 0 locally in CI's order.

## Decisions (K64 to K71, Proposed (built), Chris to confirm)

K64 the empty audit allow-list (PR #13 waits for Chris); K65 the security headers and security.txt; K66 versioning and support; K67 the release artefact and signing step; K68 the licence's sales wording; K69 the volume seed and perf tools; K70 the accessibility statement's scope; K71 the documents set. Details in `docs/01-status-and-gates.md`.

## What Chris must do himself before Ready for sale

1. **K7**: make the licence signing key pair (outside every repo), put the public key in `packages/licence`, issue the first licence file, and cut the build that carries the key. Until then every install, including an upgraded one, goes read-only after 30 days.
2. **K3**: buy northkit.co.uk, then the website page (the highlights handoff and the brochure are ready).
3. **EULA**: a solicitor's draft to replace the placeholder in `LICENCES.md` and the handover checklist.
4. **Merchant of record and pricing**: nothing in the repo names a price; the sales kit says "a licence per organisation per year, hosting on request" (K68).
5. **Signing**: a release signing key and the detached signature over `SHA256SUMS` (`docs/release/README.md`).
6. **K8**: buyer conversations, optional and not a blocker.
7. **PR #13**: merge the allow-list removal (K64) when happy.
8. **BrandCentre and the sales kit** outside the repo: the screens folder and README are done in the working copy; check them in to wherever BrandCentre lives.

## What is not done, and why

- The licence key list is empty (K7 is Chris's).
- The EULA is a placeholder (legal drafting is not ours).
- The screen-reader and magnifier checks by hand covered the named journeys, not every page in every state (`docs/accessibility-statement.md` says so).
- `style-src 'unsafe-inline'` remains for the few style attributes the components set (`docs/security-review.md`, residual risk).

## Next

Tag `v1.0.0-rc1` after the merge (the plan is in `docs/release/README.md`), then the Ready-for-sale list above. After that, the first buyers' feedback decides 1.0.0.

Follow-ups for 1.1, none of them blocking: a table of custody spells kept up by the movement rules, so the utilisation report drops under 500 ms at volume (`docs/performance/README.md`); ZIP64 for the full export once a single table could pass 4 GB; item-list saved views on the server (K42 keeps them in the browser).
