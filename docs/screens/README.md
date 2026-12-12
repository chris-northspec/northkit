# Screens

**The current look** is standard 16 Industrial: the product shots are `sprint-5/after/` (the demo company: the Overview with Needs action now, the KPI band and the chart; the Reports area and three reports; the fault reports list and a report; the no-login fault form; the Certificates expired tab; Notices; the Appearance preview and Exports for an Administrator) beside `sprint-5/before/` (the same script on `main` after PR #11), and `quality-bar/sprint-5/` (one screen of each Sprint 5 type at 1440, 1024, 768 and 360, light and dark, from `apps/web/e2e/s5-quality-bar.spec.ts`). Sets from earlier sprints stay as taken (K48).

## `sprint-5/` (Sprint 5: dashboard, reports, exports, fault reports)

`before/` is a build of `main` at `091d8f1` (Sprint 4 merged), `after/` is `sprint-5/reports`, both on the demo company. Files are `light-*` and `dark-*` at 1280 wide and `phone-*` at 390 × 844. New in this set: `report-a-fault` (the no-login form, for a real demo label), `inspections-certificates`, `reports`, `report-kit-register`, `report-quarantined`, `report-utilisation`, `fault-reports`, `fault-report`, `notices`, `appearance-preview` and `exports` (the last two as the Administrator). To retake: serve the demo build as for `visual-v2/`, then `SHOTS_DIR=sprint-5 SHOTS_SET=after SCREENS_LABEL_CODE=<a signed code from the demo database> node apps/web/scripts/visual-v2-shots.mjs`. The quality-bar set: `S5_SHOTS=quality-bar/sprint-5 pnpm --filter @northkit/web exec playwright test e2e/s5-quality-bar.spec.ts --project=desktop` from a build on the e2e database (the suite's own set-up makes it).

**Sprint 4's shots** (standard 16 Industrial, before Sprint 5) are `sprint-4/after/` (the demo company, with Safe to use: the Inspections list, the record form, a quarantined item’s page, the kind page’s checklist and the pre-use step on the scanner) and `quality-bar/sprint-4/` (one screen of each type at four widths). `sprint-4/before/` is the same set from the Industrial D build, for the before-and-after. `industrial/pr-c/after/` and `quality-bar/pr-c/` are the look before Sprint 4. The earlier sets below are the record of their own sprint, kept as taken and not retaken (K48): each shows what the product looked like when that sprint's PR was reviewed.

## `house-style-check/` (Sprint 2, S2-8)

**Closed (K30, Chris, 12 Dec 2026).** The side-by-side check with NorthSlot was superseded by the Standard 16 quality bar, which passed on every screen type at 1.0.0-rc1 (`quality-bar/rc1/` below). The set and the script stay as a record of the Sprint 2 look; nobody needs to run the NorthSlot half.

NorthKit's screens beside NorthSlot's, at **1280** wide and **390 × 844**, in **light and dark**, as the NorthSpec visual standard (section 6) asks. All from made-up data: the demo company (`pnpm db:seed-demo`), plus an empty database for the empty-register screen.

| File (prefix is size and theme, for example `1280-light-`) | What it is |
| --- | --- |
| `…northkit-sign-in` and `…northslot-sign-in` | The sign-in screens side by side. NorthSlot's is its public page |
| `…northkit-item-list` | The item register: filters, chips, the table with status pills and thumbnails (cards on a phone) |
| `…northkit-item-page` | One item: details, photos, kit, label, rules, history. On a phone the item leads, before any panel |
| `…northkit-item-form` | The add-an-item form |
| `…northkit-empty-register` | The empty state with the pack's picture |
| `…northkit-overview` | The overview (Sprint 1) |

**What is not here, and why.** NorthSlot's signed-in screens (day board, list, detail, form) need a NorthSlot login, which the script never asks Claude for. Chris runs it once with his own login, from environment variables only (never printed, and it adds nothing to NorthSlot's database):

```sh
NORTHSLOT_EMAIL=... NORTHSLOT_PASSWORD=... SCREENS_URL=http://localhost:3205 SCREENS_PASSWORD=... \
  node apps/web/scripts/house-style-check.mjs
```

That adds `…northslot-day-board` for each size and theme. **What the pairs show:** the same Ink sidebar, Paper page, page-header pattern (muted context line, large Space Grotesk title, one primary button on the right), card radius, table heads and status pills. The accent is Hi-Vis Yellow with the BrandCentre mark (K9, retaken 18 Nov 2026 after the brand release); every colour goes through the tokens, so a change of accent is one token file.

To retake them: seed the demo database (`NORTHKIT_DB_NAME=northkit_demo_test SEED_DEMO_PASSWORD=... pnpm db:seed-demo`), serve the production build on it (`node apps/web/scripts/serve-standalone.mjs 3205`, with `NORTHKIT_DB_NAME=northkit_demo_test NORTHKIT_COOKIE_SECURE=false`), optionally a second server on an empty database for `SCREENS_EMPTY_URL`, and run the script above with `SCREENS_PASSWORD` set to the demo password.

## `visual-v2/` (Sprint 3, S3-1: House style v2, NorthKit as the pilot)

Before and after the v2 uplift, as standard 13 section 7 asks: `before/` is a build of `main` at `756f46d`, `after/` is `sprint-3/movements`, both on the demo company. Files are `light-*` and `dark-*` at 1280 wide and `phone-*` at 390 × 844: `sign-in`, `scan-page`, `overview`, `item-list`, `item-page`, `kinds`, `import`, `settings`; and, in `after/` only (the screens are new), `who-has-what`, `transfers`, `stocktake`, `stocktake-result`, `my-kit`, `check-out-scan` and `check-out-destination`. The S3-7 retake (the overview, who has what, a phone check-out, the stocktake result, My kit) is the `after/` set. The evaluation banner is removed, as a licensed install would show it.

To retake them: seed the demo database (`NORTHKIT_DB_NAME=northkit_demo_test SEED_DEMO_PASSWORD=... pnpm db:seed-demo`), serve the production build on it (`NORTHKIT_DB_NAME=northkit_demo_test node apps/web/scripts/serve-standalone.mjs 3205`), then `SCREENS_URL=http://localhost:3205 SCREENS_PASSWORD=... SHOTS_SET=after node apps/web/scripts/visual-v2-shots.mjs`. For `before`, build `main` in a worktree and serve it the same way with `SHOTS_SET=before`.

## `industrial/` (standard 16 "Industrial", December 2026)

One folder per Industrial PR, each with `before/` and `after/` sets of the same 45 shots as `visual-v2/` (`light-*` and `dark-*` at 1280 wide, `phone-*` at 390 × 844; sign-in, scan page, overview, item list, item page, kinds, import, settings, who has what, transfers, stocktake, stocktake result, My kit, check-out scan and destination), all from the demo company. `pr-a/before/` is a build of `main` at `a6f6c24`, `pr-a/after/` is `industrial-a/tokens-shell`: the yellow buttons go, muted teal is the one interactive colour, the page is warm off-white with charcoal, and the type is Figtree. `pr-b/` is the components PR (`before/` is A, `after/` is `industrial-b/components`): one table with upper-case heads and alternate rows, pills with a mark, the "⋯" row menu and an outlined row action on the items list, filter tokens with Save view, the tabs on who has what, and no eyebrow ticks, dashed footers or tinted icon squares. PR C (screens) and D (documents) add `pr-c/` and `pr-d/` the same way, and PR D retakes the product sets.

To retake: serve the demo build as for `visual-v2/`, then `SHOTS_DIR=industrial/pr-a SHOTS_SET=after node apps/web/scripts/visual-v2-shots.mjs` (`SHOTS_SET=before` from a worktree of `main`).

`pr-c/before/` is PR B's `after/` set and `pr-c/after/` is `industrial-c/screens`: the Overview as Needs action now and a metric list, the item page with the record header and custody rail, the stocktake tables, the scanner's display choices, settings as described sections and the label page on the portal surface.

## `quality-bar/` (standard 16, section 17)

What `apps/web/e2e/quality-bar.spec.ts` keeps when run with `QBAR_SHOTS=<set>`: four JPEG shots a screen type (1440 light, 1024 dark, 768 light, 360 dark; the scanner at 768 and 360) and `quality-bar.json` with every check's result, on the e2e database. `pr-c/` is the first set. `rc1/` is the release-candidate run over the whole app (`QBAR_ALL=1`, 10 December 2026): 37 screen types, 1,767 checks, no problems, four shots a type, with `sprint-5-screens/` from the Sprint 5 quality bar beside it; the same set is at `C:\Northspec\screenshots\northkit-rc1-2026-12-10\quality-bar\`. To retake: `QBAR_SHOTS=<set> pnpm --filter @northkit/web exec playwright test quality-bar --project=desktop` (add `QBAR_ALL=1` for the whole app).
