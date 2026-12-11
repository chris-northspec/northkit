# NorthKit sales kit

For the NorthKit page on northspec.co.uk and for outreach to contractors, maintenance firms, plant hire depots and manufacturers: the plant or tool manager, the depot or yard manager, the health and safety manager and the operations director. Everything here follows the positioning guide. NorthSpec's own material: it is left out of the release archive a customer installs from.

| File | What it is |
| --- | --- |
| [`positioning.md`](positioning.md) | The positioning and wording guide: category, tagline, one line, who it's for, the problem, the pillars, example lines, the delivery model and the careful-claims rules (ADR 0003). Start here |
| [`features.md`](features.md) | The features and highlights list: the one catalogue everything else is written from, and what not to claim |
| [`../product/NorthKit-brochure.pdf`](../product/NorthKit-brochure.pdf) | The 8-page brochure (A4, tagged for screen readers), built from [`../product/brochure/`](../product/brochure/) by `apps/web/scripts/brochure-build.mjs`. Copies in BrandCentre `northkit\NorthKit-brochure.pdf` and the website's `public/downloads/northkit-brochure.pdf` |
| [`one-page-brochure.md`](one-page-brochure.md) | The one-page text version, for an email or a print-out |
| [`faq.md`](faq.md) | Questions buyers ask: does it certify?, your own intervals, no signal, what stops damaged kit going out, faults without an account, hosting, data protection, what you get, a lapsed licence |
| [`website-highlights.md`](website-highlights.md) | The `/northkit` page's highlights in plain words, written to pass the website's own word check; handed to the website chat (copy at `C:\Northspec\repos\website-northkit-highlights.md`). The page waits for the domain decision (K3) |
| [`demo-video-script.md`](demo-video-script.md) | The two-minute demo video script and shot list |
| `screens/` | The screenshots the brochure uses (below) |

## Keeping it up to date

The "update everywhere" rule (`CLAUDE.md`): a change to a feature, a screen or the wording lands in the app, `features.md`, the brochure, this kit, BrandCentre and the website handoff in the same pull request.

Rebuilding the brochure:

```sh
pnpm brochure:build
pnpm brochure:build -- --brandcentre "C:\Northspec\repos\BrandCentre\northkit"
```

It renders `docs/product/brochure/brochure.html` with the Chromium that Playwright already installs for the browser tests, writes `docs/product/NorthKit-brochure.pdf`, checks it is 8 pages, tagged, in `en-GB` and titled, checks the text for the words the positioning guide forbids, and copies it to BrandCentre when asked.

## The screenshots and their captions

`screens/` holds copies of real NorthKit screens in the Industrial look (standard 16), taken 10 Dec 2026 on the fictional demo company, on `localhost`, so no demo banner shows: desktop at 1280 wide (saved at twice the size) and phone at 390 wide. Seven are copies of `docs/screens/sprint-5/after/`; the other six (the inspections list, recording an inspection, a fault record, My kit, who has what and the pre-use check on a phone) were taken from the Sprint 6 build for the brochure. The copies for the website are in BrandCentre `northkit\screens\` (with `SHA256SUMS`), beside the rc1 quality-bar set under `screens\rc1\`.

| File | Caption |
| --- | --- |
| `northkit-dashboard-light-1280.png` (also `-dark-1280`) | The Overview: what needs action now, in order, and the key figures. |
| `northkit-check-out-phone-light.png` | Check out: scan the label, pick who's taking it. |
| `northkit-pre-use-check-phone-light.png` | The pre-use check at check-out, in your own words. |
| `northkit-item-light-1280.png` | An item: where it is, who has it, its inspections and certificates. |
| `northkit-who-has-what-light-1280.png` | Who has what, by person, van, site and store. |
| `northkit-my-kit-light-1280.png` | My kit: what's out to me and when it's due back. |
| `northkit-inspections-light-1280.png` | Inspections: due this month, overdue, quarantined. |
| `northkit-record-inspection-light-1280.png` | Record a result: who inspected, what was found, the report attached. |
| `northkit-fault-report-phone-light.png` | Report a fault from a scanned label, with no login. |
| `northkit-fault-record-light-1280.png` | The fault report at the depot: what was reported, and the Kit Manager's decision. |
| `northkit-report-light-1280.png` | A report: the item register, filtered, with a CSV download. |
| `northkit-appearance-preview-light-1280.png` | Every token and component in the live look. |

## Before using them

- Every name, depot, person and asset number is invented: Fernbrook Contracting Ltd, the Ashgrove, Brookfield and Clayhill depots. Never show a real customer, site or person.
- The shots show Thursday 10 Dec 2026; the demo history runs three months back. Retake them when a screen changes.
- No prices and no tier names, until Chris sets them. Nothing that says NorthKit certifies or approves anything.
