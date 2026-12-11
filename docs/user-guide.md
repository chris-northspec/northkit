# NorthKit user guide

NorthKit is your register of plant, tools and equipment: where each item is, who has it, and whether it is in date to use. This guide is by role. Find your role below and read that section; the shared parts (signing in, the phone, notices) are at the end. Your administrator may have renamed roles or changed what each one can do, so a screen described here may not show for you.

NorthKit records inspections and certificates. It never performs, certifies or signs off a statutory examination: a competent person does that, and NorthKit keeps their report and reminds you when the next one is due.

## Contents

1. [Operative](#operative)
2. [Supervisor](#supervisor)
3. [Kit Manager](#kit-manager)
4. [Administrator](#administrator)
5. [For everyone](#for-everyone): signing in, your account, notices, appearance, the phone and working offline

## Operative

An Operative checks kit out and in, does pre-use checks, and can report a fault. The menu shows **Overview**, **Items**, **My kit** and, under Movements, **Check out** and **Check in**.

### Check out

1. Open **Check out** (or tap **Check out and in** on a phone and choose Check out).
2. Scan the QR label on each item with the phone camera, or type the asset number. Each scan is answered full screen: **Right** with a tone, or **Stop** with the reason (already out, quarantined, missing, in transit, retired, or an expired certificate where your organisation has turned that rule on). Only kit that is available can go out.
3. A kit set goes out as one: scan the set's label and every part comes with it.
4. Choose where it is going: **to me**, or **to my van** if a van is assigned to you. An Operative cannot check kit out to anyone else.
5. If the kind of item has a pre-use check, NorthKit asks it now, one line at a time. Answer each line. A **Problem** on any line records a failed check: the item is quarantined on the spot, stays behind, and the rest of the check-out carries on.
6. The due-back date is offered from the kind's own default (for example 7 days for a power tool); change it if you have been told to.
7. Confirm. The item's page and **Who has what** now show it with you.

### Check in

1. Open **Check in**.
2. Scan or type each item. Anything out to you (or anyone, if you are receiving kit at the store) is listed.
3. Choose where it is being put back: a store, cage, yard or van at the depot.
4. Confirm. A defect recorded against an item while it was out quarantines it the moment it comes back.

### My kit

**My kit** lists what is out to you and to your van, with the due-back date and anything overdue first. Use it at the end of the day to see what still needs to come back.

### Report a fault

Anyone can report a fault by scanning the item's label with any phone, signed in or not: the label page shows the kind and asset number and a **Report a fault** form (what is wrong, a few words, an optional photo, your name and phone if you want to give them). Press **Send the report**. If it looks unsafe, do not use it. A report never changes an item by itself: a Kit Manager reads it and decides.

Signed in, you can also open the item and press **Report a fault**.

### Pre-use checks

A pre-use check is recorded as an inspection record in your name with every line and your answer. It never clears a quarantine; only a passed scheduled inspection recorded by a Kit Manager or Supervisor does.

## Supervisor

A Supervisor runs a depot, crew or job: everything an Operative does, plus issuing and receiving kit for other people, transfers, stocktakes and recording inspection results. The menu adds **Who has what**, **Transfers**, **Stocktake** and **Inspections**.

### Issue kit to someone else

In **Check out**, choose the person or van the kit is going to. A Supervisor can issue to anyone at their own depots and receive kit back from anyone.

### Who has what

**Who has what** groups the kit that is out by person, van, site or store, with a filter for overdue only, and downloads as CSV. Use it to chase overdue returns and to see what each van is carrying.

### Report missing and found

On an item's page, press **Report missing** and say where it was last seen. The item shows as Missing everywhere and appears in **Needs action now**. When it turns up, open it and press **Record it as found**, saying **Where it was found**. A stocktake can also find it (below).

### Transfers

To move an item to another depot: open it, choose **Send it** and the **Depot**. The item is in transit and cannot be checked out. At the other depot, **Transfers** lists what is on its way; press **Receive it here** and say where it is being put. The sending depot can press **Take it back** to cancel while it is still in transit. A kit set transfers as one. Only people at the two depots involved can see the transfer.

### Stocktake

1. Open **Stocktake**. It lists each store, cage, yard and van, when it was last counted, and which are due a count (your organisation sets how many days before a location needs counting again; the default is 30).
2. Press **Count** on a location, then scan every item you find there. Scan the ones that should not be there too.
3. **Review result** shows three lists: **Found**, **Not found** and **Not expected** (found here but recorded somewhere else). For each not-found item choose whether to mark it missing; for each not-expected item choose whether to move it here.
4. Press **Close the stocktake and apply these choices**. Only the choices you made are applied; nothing moves by itself.

### Record an inspection result

**Inspections** lists what is due this month, overdue, due in 30 days, quarantined, and everything. Press **Record result** on a row, or open **Record an inspection** from an item:

- **Type**: the scheduled rule (thorough examination, inspection, PAT test, calibration) or a one-off.
- **Result**: passed or failed. A failed result needs the **Defect** written down, and it quarantines the item.
- **Date of inspection**, and **Notes**.
- Who inspected: you, or an external competent person by **Their name** and **Their company**.
- The report: attach the **File** (PDF or photo), **What it is**, the **Reference on it** and when it **Expires on**. NorthKit stores it against the item as a certificate and reminds the depot before it expires.

Press **Record the result**. A record is never edited: if something was wrong, open the record on the item and press **Correct this record**, which makes a new record linked to the first and leaves the first as it was.

### Quarantine

A failed result, a failed pre-use check or a Kit Manager's decision on a fault report quarantines an item. The item page says why and who recorded it. Nothing can check it out until a passed scheduled inspection is recorded by a named person. There is no override.

## Kit Manager

A Kit Manager runs the register: everything a Supervisor does at every depot they are assigned, plus items, kinds and their rules, locations, labels, imports, reports, and decisions on fault reports. The menu adds **Kinds**, **Reports**, **Fault reports** and **Import items**.

### The item register

**Items** lists every item at your depots with search, filters as tokens (kind, depot, status, owned or hired in, kit sets) and a CSV download of everything the filters match. Saved views keep a filter set under a name in this browser.

**Add an item**: the kind, an asset number (typed, or generated from the kind's prefix), serial, make, model, description, purchase date and cost, owned or hired in (with the hire company, reference and off-hire date), and the location it is stored at.

An item's page shows its custody (in store, out, overdue, missing), the status pill, due-back time, facts, photos (**Add photos**: up to 10 JPEG, PNG or WebP; where and when a photo was taken is removed before it is stored), its history, the inspection rules for its kind with their due dates, every record and certificate, open fault reports, the kit it is in or holds, and its label.

**Kit sets**: an item can be a kit (**In this kit** lists its parts). Open a part and use **Put in a kit** with **Kit at this depot**, or **Take it out of the kit**. A kit moves as one.

**Retire**: only an available item can be retired, with a reason, under **Retire this item**. A retired item stays in the register for its history and cannot be edited or moved.

### Kinds and rules

**Kinds** (power tool, lifting gear, access equipment, ladder, harness, PAT item, test instrument, plant, and your own) each carry editable rules under **Inspection rules**: the type, interval, whether it is required and a note. The defaults shipped are your organisation's own schedule settings to confirm with a competent person, and each one says so until it has been reviewed. A pre-use rule carries a short checklist in your own wording. Each kind also has a default days-out for check-outs and a prefix for generated asset numbers. A kind in use cannot be deleted.

### Labels

From an item's page or the item list, print a single 100 × 50 mm label or A4 sheets of 21 or 65 labels for everything the filters match. Print at 100%, never "fit to page". The QR holds a signed code, never the item id. **Replace the label** retires the old print: a scan of the old label shows Label not recognised.

### Import items

**Import items** takes a CSV or Excel file on the template (download it from the page). Press **Check the file**: every problem is listed by row and column before anything is stored, and the import is all or nothing. When **No problems found** shows, store it. Kinds and depots are matched by name; a `parent_asset_number` column puts items into kit sets. Past imports are listed with what was done.

### Fault reports and the decision

**Fault reports** lists every report, from a scanned label or from staff, with what was reported, by whom and when. Open one and record the **Decision**:

- **Quarantine**: records a failed inspection in your name with the report's words as the defect, and the database quarantines the item.
- **No fault found**: say what you checked. The item is unchanged.
- **Linked**: the problem is already covered by an open quarantine or record.

Press **Record the decision**. A report never changes an item until a person decides. New reports show in **Needs action now**, on the item, in the bell and in your notices.

### Reports and saved views

**Reports** has five sections: Kit (item register, hired-in kit, utilisation), Movements (out and overdue, missing and found, transfers), Safe to use (inspections due and overdue, quarantined kit, certificates expiring and expired, pre-use check failures), Stocktakes (differences, last counted) and the Audit log. Each filters by depot, kind and date range, pages and sorts, downloads as CSV (the download is recorded in the audit log) and prints. **Save view** keeps the filters under a name for you, or shared to a role so everyone with that role sees it. A view is never edited: save a new one and delete the old.

### Overview

**Overview** opens on **Needs action now**, in a fixed order: quarantined kit, overdue inspections, overdue returns, missing kit, transfers not received, fault reports waiting. Each row says what to do and names the oldest. Below it the key figures (items out, overdue returns, inspections due in 30 days, quarantined, missing) with a change against the same day last week once a week of history exists, the share of kit by state, and check-outs against check-ins by week. Depot pills narrow it to one depot.

## Administrator

An Administrator has every permission at every depot, and alone can change settings, users and roles, the licence, exports and people's data. Two-factor sign-in is required. The menu adds **Settings**, **Users**, **Roles and access**, **Audit log** and **Depots and locations** under Set up.

### Settings

- **Organisation**: name, country, time zone for new depots.
- **Working rules**: the prefix for generated asset numbers; reminder days before something falls due (30, 14, 3 by default); default days out at check-out; days before a location needs counting again; whether an expired certificate refuses a check-out (off by default; a person still records the new certificate); minutes of warning before an idle session ends; and the two retention periods (below).
- **Email**: whether a mail server is set. The address and password live in the server's settings file, not here; with none set, reminders are written to an outbox folder on the server.
- **Licence**: the state, who it is licensed to, when it runs to, the sites covered and this version. Install a licence file here, or paste its text.
- **Reverse proxy**: the addresses of your own proxy, so the limits on public fault reports count the visitor's address rather than the proxy's.
- **Appearance** (under Settings, Administrators only): every colour, type size and component in the live look, and a **Try it** switch for theme and density that changes the whole app. **Save as my choice** keeps it for you; **Reset to defaults** clears it.
- **Exports and people's data** and **Reporting login**: below.

### Depots and locations

**Depots and locations** lists each depot; depots each have a code, name, address, time zone and a manager; **Locations** at each depot are stores, cages, yards, vans (a van can be assigned to a person, so "to my van" means theirs) and job sites. A location can be archived once it holds nothing.

### Users and roles

**Users**: **Add a user** with their name, email, role and depots (every depot, or the depots listed). Give them a temporary password; they must change it at first sign-in. On a user's page you can **Save details**, **Save access**, **Give them a temporary password**, **Reset two-factor sign-in** (if they lost their phone) and archive them. A user's own depots decide what the database shows them; nothing from another depot is visible, even by a direct link.

**Roles and access**: Administrator (locked), Kit Manager, Supervisor, Operative and Viewer are shipped; add your own. A role is switches by area (view, create, edit, approve), whether two-factor is required, and whether it works at every depot or only the depots listed. Switching a role's switch changes what every holder can do at once. At least one active Administrator must always exist.

### The audit log

**Audit log** records every sign-in and failed sign-in, every create, change and delete, every export and download, and every public fault report attempt: who, when, before and after, never a secret. It filters and downloads as CSV. Entries are never changed or deleted one by one; retention can drop whole months older than a period you set.

### Exports and people's data

- **Full export**: one ZIP of every table as CSV with a manifest of row counts and checksums, streamed as it is made. Password hashes, two-factor secrets and session tokens are left out. For your own backups, migration or an auditor. Recorded in the audit log.
- **One person's data**: a ZIP of everything that names a person, for a subject access request.
- **Anonymise a person who has left**: their name becomes "Former user N" everywhere, and their sign-in is removed. NorthKit refuses while they still hold kit and names it: check it in first. Type ANONYMISE to confirm.

### Reporting login

**Reporting login for Power BI or Excel** turns on a read-only database login that sees the documented reporting views for every depot (and nothing else), sets its password, and turns it off. Give it to your own staff only: it is not limited by depot.

### Retention

Two periods, both "keep everything" until you set them: days a fault report's photo is kept (the report's words stay), and days of audit log kept (whole months older are dropped). The worker applies them once a day. Backups are yours and keep whatever they held when taken.

## For everyone

### Signing in

Sign in with your email and password. If your role requires two-factor sign-in, or you have turned it on, the sign-in asks for the six-digit code from your authenticator app. Each code works once: if you have just used one (for example to finish setting two-factor up), wait for your app to show the next one. Five wrong passwords or codes lock the account for 15 minutes. The sign-in page says the same thing for an unknown email and a wrong password. Change your password under **Your account**; set up two-factor sign-in under **Your account** → two-factor, by scanning the key into an authenticator app and entering a code. If you lose your phone, an Administrator can reset it.

A session ends after a period without activity (your organisation sets it; a warning appears a few minutes before) and in any case after 24 hours. Sign out from the menu.

### Your account

**Your account** shows your name, email and roles; the depots you work at; **Open on**, the depot the app opens on; your password; and two-factor sign-in.

### Notices

The bell in the top bar counts what needs you: your own kit overdue, inspections falling due at your depots, fault reports waiting for a decision. **Notices** lists them with links.

### Appearance

Administrators can open **Settings → Appearance** and choose light, dark or follow the device, and comfortable or compact rows. **Save as my choice** keeps it for them alone; it applies at sign-in before the first screen. Everyone else gets the browser's own light or dark setting.

### On the phone

Every screen works on a phone at arm's length with gloves on: large targets, and the scanner screens larger still. The scanner uses the phone camera; allow it when asked. Each scan is answered full screen so you do not need to read a list. Add NorthKit to your home screen from the browser menu for a full-screen app.

### Working offline

Check-outs, check-ins, missing reports and stocktake scans keep working with no signal. The phone keeps a copy of the kit you may see (asset numbers, kinds, statuses and label codes) and queues each movement with the time you made it. When the signal returns, the queue is sent and the server is the record of truth: a movement the server refuses (for example, kit someone else checked out while you were offline) is kept on the phone, shown to you with the reason, and shown to the other person too. **Saved on this phone** means it has not been sent yet; **Changes not sent yet** in the menu lists the queue. The queue and the copy are yours alone and are cleared when you sign out.

### What NorthKit does not do

NorthKit stores your records and reminds you when they are due. You remain responsible for having examinations done by a competent person, for deciding whether an item is safe to use, and for recording the result. No screen, report or email from NorthKit says an item is certified, compliant or approved.
