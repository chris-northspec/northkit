# NorthKit: positioning and wording guide

On the pattern of NorthFend's guide (`C:\Northspec\repos\northfend-positioning.md`) and NorthSlot's, with the delivery model Chris set for the suite on 29 Nov and 9 Dec 2026: the customer's own server, or hosting on request, both under an **annual** licence. It applies to the product (in-app copy, the install and admin guides, the README), the brochure, the sales kit, the website and all marketing. Where it conflicts with older NorthKit copy, this guide wins.

## 1. The core message

- **Category:** the kit register: plant, tool and equipment tracking and inspections.
- **Tagline:** Know where it is. Know it's safe.
- **One line:** NorthKit is a register of your plant, tools and equipment: every item labelled with a QR code, checked out to a person, van or site in two taps, its inspections scheduled and recorded, and defective kit quarantined so it can't be issued. Run it on your own server, or ask us about hosting.
- **Who it's for:** contractors, maintenance firms, plant hire depots and manufacturers with a few hundred to tens of thousands of items across one depot or several, who track kit on a spreadsheet, a whiteboard and memory today.
- **Who buys and uses it (role names to use):** the plant or tool manager, the depot or yard manager, the health and safety manager, the operations director, and the supervisor on site.
  - The **plant or tool manager** wants to know where every item is, who has it, and what's due for inspection this month.
  - The **depot or yard manager** wants kit issued and returned in seconds, stocktakes that take an hour not a weekend, and no defective item going out of the gate.
  - The **health and safety manager** wants every thorough examination, inspection and pre-use check recorded by a named person, with the report attached, before anyone asks for it.
  - The **operations director** wants fewer lost tools, less hired-in kit sitting on a job after it's finished, and a figure for both.
  - The **supervisor on site** wants to scan a label and know, there and then, whether the item is in date and safe to use.

### The problem and its cost

Most firms track kit on a spreadsheet, in a book at the stores, or in people's heads.

- **Nobody knows where it is.** A drill went out in a van three weeks ago. Which van, which job, and is it back?
- **Kit goes missing.** Tools that were never signed out are never chased, and the firm buys them again.
- **Inspections are found late.** The lifting gear's thorough examination is overdue and nobody noticed until the item was on site.
- **The paperwork is everywhere.** The competent person's report is in an email; the PAT labels are on the items; the harness inspection sheet is in a folder at the depot.
- **Defective kit gets issued.** A ladder somebody reported as damaged last week is in a van this morning, because the report never reached the stores.

Describe the cost in time, in lost kit and in hired-in kit left on a job. **Never put a pound figure or a percentage on losses or savings:** we have no measured figures of our own.

## 2. Wording rules

1. **Lead with the job, in the buyer's own words.** Kit, plant, tools and equipment; depots, yards, stores and vans; checked out and checked in; a stocktake; an inspection, a thorough examination, a pre-use check, a certificate. Say "kit" where a depot would; say "equipment" in formal copy.
2. **Record, never certify (ADR 0003).** NorthKit records inspections and certificates. It never performs, certifies or signs off a statutory examination. Say "recorded", "recorded by", "due", "overdue", "in date", "reported by", "kept against the item". Never "certified", "certifies", "compliant", "LOLER compliant", "makes you compliant", "approved", "passed by NorthKit", or that HSE, a regulator or an inspectorate approves or recommends it. Name no regulator or guidance as endorsing NorthKit. The standard line: **"NorthKit stores your records and reminds you when they are due. You remain responsible for having examinations done by a competent person."**
3. **Say what the database enforces, as a rule, not a promise.** "A quarantined item can't be checked out until a passed inspection is recorded by a person" is true and checkable. Never "no defective kit will ever go out", "zero losses" or "never lose a tool again".
4. **Claim only what exists.** Say what NorthKit does today. Not built, so never mentioned in marketing: a native app store app (it is a web app that works on the phone, offline included); barcode scanners other than the phone's camera; integration with accounts or hire-desk software; SMS; a public API; sharing records with a customer or an insurer by link.
5. **Your own server, or hosting on request.** Use these lines as written:
   - **"Runs on your own server, so your data stays with you, and you can export everything any time."**
   - **"Don't want to run it yourself? Ask us about hosting."** (a heading can say **"Hosting on request."**)
   - Close the pitch with **"Run it on your own server, or ask us about hosting."**

   No hosting partner is agreed, so hosting is an offer to talk, never a live option: never "or hosted", "hosted, your choice" or "a managed partner runs it". Never imply NorthSpec hosts NorthKit or runs servers.
6. **The licence is annual.** Self-hosted and hosted are both an annual licence, bought for a year and renewed. Frame self-hosting on **data staying with the buyer** ("your server, your data, export any time"), never on ownership: no "yours to keep", "own it", "buy it once", "perpetual", "lifetime" or "no monthly fees". No prices, price figures or tier names anywhere until Chris sets them.
7. **On a lapse.** NorthKit checks its licence on the customer's server only, and a lapsed one turns it read-only, never dark: everything stays there to read and export, and installing the renewed licence brings it back. Say: **"A lapsed licence never locks you out: NorthKit goes read-only, nothing is deleted, and everything stays there to read and export."** With no licence installed it runs fully for 30 days, then goes read-only the same way.
8. **Data stays put.** "Your data stays on your server; NorthKit sends nothing to NorthSpec." Don't say "secure" on its own: say what is done (passwords of at least 12 characters checked against breached lists, two-step sign-in with an authenticator app and required for administrators, roles and per-depot access enforced in the database, every change in the audit log, no default accounts).
9. **Exports, exactly.** Every list and report downloads as CSV for Excel; an Administrator can export the whole register as one file, and one person's data on its own. Say "export everything any time". Backups are the customer's one-line script.
10. **The same plain English as the rest of NorthSpec:** short sentences, "you" and "we", UK spelling, no jargon. "Check out", not "issue" (the app says check out); "depot"; "kind of item", not "asset class"; "thorough examination" where LOLER uses it, "inspection" otherwise.

| Use | Not |
| --- | --- |
| recorded by a named person; the report kept against the item | certified, signed off by NorthKit, compliant |
| shows what's due and overdue; reminds you | makes you compliant, keeps you legal |
| a quarantined item can't be checked out until a passed inspection is recorded | no defective kit will ever go out |
| fewer lost tools; hired-in kit off-hired on time | zero losses, never lose a tool again |
| runs on your own server; ask us about hosting | or hosted; your choice of hosting |
| an annual licence | buy once, yours to keep, perpetual |
| export everything any time | (nothing to avoid: this one is true) |

## 3. Ready-to-use copy

**Hero:** Know where it is. Know it's safe.

**Sub:** A register of your plant, tools and equipment. Every item labelled with a QR code, checked out in two taps, inspections recorded and kept in date, and defective kit quarantined so it can't be issued. Run it on your own server, or ask us about hosting.

**Who it's for (strip):** Built for contractors, maintenance firms, plant hire depots and manufacturers with a few hundred items or tens of thousands, at one depot or several.

**Three pillars:**
- **Know where it is.** Every item wears a QR label. Scan it to check it out to a person, a van or a site in two taps, and back in the same way, on a phone, with or without a signal. Who has what, what's overdue back and what's missing are one screen, and a stocktake of a store or a van is a walk round with the phone.
- **Know it's safe.** Each kind of item carries its own inspection rules, in your words and at your intervals. Every thorough examination, inspection, PAT test and pre-use check is recorded by a named person, with the report or certificate kept against the item, and reminders go out at 30, 14 and 3 days. A defect, from an inspection or a scanned-label fault report, quarantines the item, and the database refuses to check it out until a passed inspection is recorded.
- **See it at a glance.** The Overview lists what needs action now, in order: quarantined kit, overdue inspections, overdue returns, missing kit, transfers not received, fault reports waiting. Thirteen reports, each filtered and downloadable as CSV, and an audit log of every change.

**Your own server:** Runs on your own server, so your data stays with you, and you can export everything any time. Don't want to run it yourself? Ask us about hosting.

**If a licence lapses:** A lapsed licence never locks you out: NorthKit goes read-only, nothing is deleted, and everything stays there to read and export.

**The boundary (always near any compliance wording):** NorthKit stores your records and reminds you when they are due. You remain responsible for having examinations done by a competent person.

**Close:** Run it on your own server, or ask us about hosting.

**Example lines to rotate:**
- "A chain sling's thorough examination falls due on the 14th. The Kit Manager had the email on the 1st, and the competent person's report is against the item by the 10th."
- "An operative scans a ladder in the yard at 7 am. It's quarantined since Tuesday, so the check-out is refused and the screen says why."
- "A delivery driver finds a drill with a cracked casing on site, scans the label and reports it. No login, no app. The depot sees it within the minute."
- "Who has what: 38 items out, 12 overdue back, three in a van that hasn't been seen since Friday."
- "The stocktake of Van 2 takes eleven minutes. Two items weren't there, and one that was belongs in the Brookfield store."

## 4. Where this applies

| Place | Change | Who |
| --- | --- | --- |
| Brochure (`docs/product/brochure/`, `apps/web/scripts/brochure-build.mjs`) | Written from this guide; 8 pages, tagged PDF; copies in BrandCentre `northkit\` and the website's downloads folder | Claude Code (Sprint 6) |
| Features list, FAQ, sales kit, demo video script (`docs/sales/`) | Written to this guide | Claude Code (Sprint 6) |
| README | The one line and the boundary paragraph, as it already reads | Claude Code |
| BrandCentre `northkit\README.md` | The one line, the delivery rule, the brochure and the screens | Claude Code (Sprint 6) |
| Website `/northkit` | Highlights from `website-highlights.md`, once K3 (the domain) is decided | Website chat (handoff in `C:\Northspec\repos\website-northkit-highlights.md`) |
| In-app copy | Already in standard 15's wording, with the A19 wording test over the app's text | Claude Code |

## 5. Decisions for Chris

1. **Contact on the brochure and site.** The brochure's last page uses `hello@northspec.co.uk` and `northspec.co.uk/northkit`, as NorthFend's and NorthSlot's do, until `northkit.co.uk` is bought (K3).
2. **Hosting.** As for the rest of the suite: hosting stays "ask us" until a partner is agreed with a written data-processing arrangement.
3. **Pricing.** None published; the FAQ says so.
