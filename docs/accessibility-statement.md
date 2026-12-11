# Accessibility statement for NorthKit

This statement covers the NorthKit web application, version 1.0.0-rc1, as NorthSpec supplies it. It is written so that an organisation running NorthKit can republish it under its own name, with its own contact details, as the Public Sector Bodies (Websites and Mobile Applications) Accessibility Regulations 2018 and good practice ask. Replace the bracketed parts before you publish it.

## How accessible NorthKit is

NorthKit is designed to meet the Web Content Accessibility Guidelines (WCAG) 2.2 at level AA. On the evidence below, we believe it does, with the limits listed under "What does not work well yet".

You should be able to:

- use every part of it with a keyboard alone, in a sensible order, always seeing which control has focus and never losing it under a sticky bar or an open menu;
- zoom to 200% or use a 320 px wide window without losing content or scrolling sideways;
- read every status in words as well as colour, with text that meets the AA contrast ratios in the light and dark themes;
- use it with a screen reader: every control has a name, every figure and chart has a text description, every table has headers, and live changes are announced;
- turn off motion in your operating system and have NorthKit stop every animation;
- tap every control on a phone with a target at least 44 px high and wide, and 56 px on the scanner screens meant for gloved hands.

## What does not work well yet

- **The QR scanner needs a camera.** Everything the camera does can also be done by typing the asset number into the field beside it, which is the first control on each scanner screen.
- **The appearance preview** is a page for Administrators to see every colour and component in one place. Its sample table scrolls sideways inside its own box on a narrow screen, as data tables do throughout; the page itself does not.
- **PDF labels** are print files for a label printer, not documents for reading: the same information is on the item's page.
- **Charts** on the Overview carry a text description of what they show, not the figure for every week; the report behind each chart has the figures as a table.
- **The scanner's destination step** offers five big choices (to me, my van, a site, a store, a person) as buttons with the radio role. Tab moves between them and Enter or Space chooses; the arrow keys of a native radio group do not move between them.

## What we tested, and how

The checks run on every change in the project's continuous integration, at 1280 px and at 390 × 844 px (a phone), in the light and dark themes:

- **Automated checks (axe-core, WCAG 2.0, 2.1 and 2.2 at A and AA)** on every screen type, at five widths from 360 to 1440 px, light and dark, with the rule that no screen scrolls sideways, has more than one page title or more than one primary action, or sets text below 13 px (`apps/web/e2e/quality-bar.spec.ts`, `s5-quality-bar.spec.ts`).
- **Keyboard-only journeys** (`apps/web/e2e/a11y.spec.ts`): signing in with two-factor; checking two items out with the pre-use check, and one back in; a transfer sent and received; a stocktake counted, finished and closed; an inspection result with a certificate; a fault report from a label and the Kit Manager's decision on it; a report, its filter and a saved view; an import; the full export and anonymising a leaver; settings and the appearance choice. Every step is a Tab, Enter, Space, arrow key or typed text. The two exceptions are the file chooser and the native date picker, whose dialogs no browser lets a script drive: the test reaches each field by Tab and then sets its value directly.
- **Focus order and visibility**: on every main page the test tabs through every focusable element until the order wraps, and fails if any stop has no visible focus ring or sits under another element (2.4.11 Focus not obscured), at both sizes.
- **Reflow and zoom**: every main page at a 640 × 400 viewport at 2× (200% zoom of a 1280 window) and at 320 px wide, with no sideways scrolling; tablet widths 768, 900 and 1023 px with axe.
- **Reduced motion**: with the operating-system setting on, every duration token is zero and no animation runs.
- **Target size**: every button, input, select, menu link, breadcrumb and table link at least 44 × 44 px on the main pages; 56 px on the scanner.
- **Names for assistive technology**: every chart, the share bar and the sparklines are `role="img"` with a description; decorative icons are hidden; the compact stage rails are hidden and the full one is named.

Checked by hand for this release, on Windows 11 with Chromium: the keyboard journeys above with the screen magnified to 200%; the Overview, item page and scanner with Windows high-contrast mode; the sign-in, check-out and fault-report flows with a screen reader (NVDA), listening for each control's name, each status, and the announcements after a scan and after a save.

## What was found and fixed for this release

- Reduced motion set every transition to none but left the duration tokens at their values, so a script timing a panel could still wait. The tokens now go to zero with the setting.
- Breadcrumb links were tall enough but could be narrower than 44 px. They now meet the size both ways.
- A long token name in the appearance preview's colour list could push a 320 px page sideways. It now wraps.
- "1 items stored." after an import of one row. The wording now matches the count.

## Known limits of the evidence

- The automated checks find what automated checks can find. The keyboard and screen-reader checks by hand covered the journeys named above, not every page in every state.
- Testing was with Chromium (Playwright's build), and by hand with Chromium and NVDA. Other browsers and screen readers were not tested for this release.
- Content that users add (item descriptions, notes, fault reports, imported spreadsheets, photos without descriptions) is theirs; NorthKit asks for a description with each photo but cannot write it for them.

## Feedback and contact

[Your organisation] runs this copy of NorthKit. If you cannot use part of it, or need information in another format, contact [name, email, phone]. We aim to reply within [n] working days.

If you are not happy with the reply, the Equality Advisory and Support Service (EASS) handles complaints about the accessibility regulations in Great Britain.

Problems in NorthKit itself can also be reported to NorthSpec through the contact your organisation has, and are fixed in a patch release.

## Preparation of this statement

Prepared by NorthSpec on 10 December 2026 for NorthKit 1.0.0-rc1, from the automated and manual checks described above. [Your organisation] reviewed it on [date].
