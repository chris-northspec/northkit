# NorthKit: questions buyers ask

For the website, outreach emails and first conversations with a plant or tool manager, a depot manager or a health and safety manager. Written to the positioning guide (`positioning.md`). The answers are short enough to paste; the detail behind each is in `features.md` and the admin guide.

## The product

**What does NorthKit do?**
It's the register of your plant, tools and equipment. Every item wears a QR label. Scan it to check it out to a person, a van or a site, and back in the same way. Each kind of item carries its own inspection rules; every inspection, thorough examination, PAT test and pre-use check is recorded by a named person with the report kept against the item, and reminders go out before anything falls due. A defect quarantines the item so it can't be issued until a passed inspection is recorded.

**Does NorthKit certify our kit, or make us LOLER compliant?**
No, and nothing can. NorthKit records inspections and certificates; it never performs, certifies or signs off a statutory examination. A thorough examination under LOLER is done by a competent person; NorthKit stores their report and the due date, and reminds you. You remain responsible for having examinations done by a competent person.

**Can we use our own inspection intervals and checklists?**
Yes. Each kind of item has its own rules: the type, the interval, whether it's required, and a pre-use checklist in your own words. NorthKit ships sensible defaults, each marked as something to confirm with your competent person until you've reviewed it.

**Does it work on a phone, on site, with no signal?**
Yes. The scanner screens are built for a phone in a gloved hand: big targets, one instruction at a time, a full-screen answer to each scan. With no signal, check-outs, check-ins, missing reports and stocktakes are queued on the phone and sent when it comes back. If someone else took the item first, the clash is kept and shown to both of you.

**What stops a damaged item going out?**
The database. A failed inspection or pre-use check quarantines the item, and a quarantined item can't be checked out by any screen or by anyone with database access, until a passed inspection is recorded by a named person. A fault report from a scanned label reaches the Kit Manager, who decides; the report never changes the item by itself.

**Can someone report a fault without an account?**
Yes. Anyone who scans an item's label sees its kind and asset number and a short form: what's wrong, a few words, an optional photo. Nothing else about the item is shown. Reports are limited to ten a label and twenty an address an hour, and each depot can switch public reporting off.

**Can we track hired-in kit?**
Yes. An item can be owned or hired in, with the hire company, reference and off-hire date, and a report lists what's hired in and when it's due back to the hirer.

## Hosting and your data

**Who hosts it?**
You do, by default: it runs on your own server, so your data stays with you, and you can export everything any time. NorthKit runs with Docker, on a server in your building or one you rent. Don't want to run it yourself? Ask us about hosting.

**Where does our data live?**
In your own database, on your own server. NorthKit sends nothing to NorthSpec: no usage figures, no error reports, no licence calls. The licence is checked on your server.

**How is our data protected?**
- Everyone signs in with a password of at least 12 characters, checked against lists of breached and common passwords; five wrong tries lock the account for 15 minutes.
- Two-step sign-in with an authenticator app, required for administrators.
- Roles (Administrator, Kit Manager, Supervisor, Operative, Viewer), and people limited to their own depots: the database itself shows them nothing of any other.
- Every change, download and export goes in an audit log: who, when, before and after.
- There are no default accounts or passwords: first-run set-up needs the one-time code printed at install.

**What about UK GDPR?**
NorthKit holds little personal data: your staff's sign-ins and names, who holds which item, and the optional name and phone on a fault report. You're the controller, and the data stays on your server. An administrator can export one person's data, anonymise someone who has left, and set retention periods, from the screens. The compliance pack that ships with it has a data map and a DPIA template to complete.

**Is it accessible?**
It's built to WCAG 2.2 AA, in light and dark, at desktop, tablet and phone sizes, with 44 px targets and 56 px on the scanner, and checked with automated accessibility tests on every screen and a keyboard walk-through of every journey.

## What you get

**What do we get?**
An annual licence to run NorthKit, renewed each year, with the installation pack, the user guide by role, the administrator guide and the compliance pack. It covers the register, the labels, the scanner screens, the inspections and certificates, the reports and the exports, for all your people and depots. Runs on your own server, so your data stays with you, and you can export everything any time. Don't want to run it yourself? Ask us about hosting.

**What happens if the licence lapses?**
A lapsed licence never locks you out: NorthKit goes read-only, nothing is deleted, and everything stays there to read and export. Installing the renewed licence brings it back.

**How many people can use it?**
NorthKit itself doesn't limit the number of people or items. Ask us how the licence works for your depots.

**What does it cost?**
Pricing isn't published yet. Ask us and we'll talk it through with you.

**What if we stop using it?**
Your data stays on your server. Every list and report downloads as CSV, and an administrator can export the whole register as one file.

## Getting started

**How long does it take to set up?**
The installation itself is quick: Docker, then first-run set-up in the browser, which creates your first administrator and your first depot. The real work is the import of your items from a spreadsheet (every problem is listed before anything is stored) and printing the labels.

**Can we see it first?**
Yes. We can show it to you on fictional demo data: a contractor with three depots, about 600 items, three months of movements and a year of inspections.

**How do we get in touch?**
Email hello@northspec.co.uk.

Run it on your own server, or ask us about hosting.
