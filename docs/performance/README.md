# Performance at volume (S6-3)

What NorthKit 1.0.0-rc1 does on a database the size of a large multi-depot estate, measured on
one machine on 10 December 2026. The figures are the whole response over the loopback
interface, so an upper bound on the server's own time. Raw results: `pages.json` and
`jobs.json` beside this file.

## The database

`pnpm db:seed-volume` (K69) builds it in about 27 minutes:

| What | Rows |
| --- | ---: |
| Depots | 10 |
| Items (of which kit sets) | 23,400 (2,340) |
| Movements, two years | 501,182 |
| Inspection records | 116,415 |
| Inspection schedules | 33,993 |
| Fault reports | 4,898 |
| Daily figures, two years | 7,300 |
| Audit events | 1,310,566 |

Every audit event carries the seed's own timestamp, so "the last 7 days" on the audit report
covers all 1.3 million events: the worst case, not a typical week.

## The machine

Intel Core i5-13500T, 16 GB RAM, Windows 11 Pro 10.0.26300. Postgres 16 in Docker Desktop
(engine 29.9.2) on the same machine, default `postgresql.conf` (`work_mem` 4 MB, two parallel
workers). Node 26.13.1, Next 16.4.6, the standalone production build started by
`node scripts/serve-standalone.mjs`. The buyer's server will differ; the shape of the
results will not.

## Method

`pnpm perf:measure` (Playwright, `apps/web/e2e/perf/measure.spec.ts`) signs in as an
Administrator over all ten depots and fetches every list (first page and a filtered search),
the Overview, each report and every settings and record page three times each; the median
and the fastest are kept. Then, as a Kit Manager at one depot (the phone's user), it takes
the offline copy of the kit and sends 200 queued check-outs one at a time as the phone
does, then 200 check-ins. `pnpm perf:jobs` times the worker's jobs, a 2,000-row import,
the full export, and probes every site-owned table as a one-depot user to show that scale
changes nothing about isolation.

Budget (standard 08): 500 ms a page for lists, the Overview and reports.

## Pages and reports: before and after

The first run found every signed-in page at about 500 ms and four reports far over. The
causes and fixes are below; the second table is the run after them. All times in
milliseconds, medians of three.

| Page | Before | After |
| --- | ---: | ---: |
| Overview, all depots | 868 | 310 |
| Overview, the largest depot | 505 | 145 |
| Items, first page | 525 | 140 |
| Items, search | 530 | 157 |
| Item record | 459 | 142 |
| Who has what, by person | 509 | 208 |
| My kit | 456 | 113 |
| Inspections, due this month | 806 | 150 |
| Inspections, overdue | 752 | 160 |
| Inspections, all with a search | 794 | 174 |
| Fault reports, all | 657 | 121 |
| Audit log, first page | 612 | 164 |
| Audit log, movements in 30 days | 611 | 166 |
| Notices | 758 | 136 |
| Settings | 520 | 124 |
| Report: kit register | 604 | 117 |
| Report: utilisation (90 days, the default) | 1,277 | 991 |
| Report: utilisation, one year | 2,324 | 812 |
| Report: movements out | 529 | 115 |
| Report: movements out, 90 days by van | 547 | 130 |
| Report: audit | 5,726 | 158 |
| Report: audit, 7 days | 13,593 | 162 |

The other 27 pages and reports measured between 104 and 200 ms after the fixes; the full
list is in `pages.json`. The measured floor of about 100 ms is the signed-in shell: session,
licence, depot picker and the notices bell.

**Over budget, by design for rc1: the utilisation report.** Days out needs each spell an
item was out, from the movement that put it out to the next movement, which is a window over
every movement the caller may see: about half a second a pass at 500,000 movements, however
the period is set. The count and the page now share one pass. The report stays correct and
usable (under a second) and is the one documented exception; the fix is a table of spells
kept up by the movement rules, a follow-up for 1.1 (`docs/sprint-6-handover.md`). The
perf run lists it under `KNOWN_OVER` with a ceiling, so a regression still fails.

## Offline sync

| What | Result |
| --- | ---: |
| Offline copy of the kit, one depot (1,990 items) | 426 ms |
| 200 queued check-outs sent one at a time | 5,162 ms in all; median 23 ms, slowest 96 ms |

## Jobs, import, export and isolation

| What | Before | After |
| --- | ---: | ---: |
| figures-daily, 10 depots | 153 ms | 42 ms |
| reminders-daily | 17,250 ms | 60 ms |
| retention-daily (nothing to remove) | 4 ms | 2 ms |
| Import: check 2,000 rows | 329 ms | 93 ms |
| Import: load 2,000 rows | 7,900 ms | 3,273 ms |
| Full export, every table as CSV in one ZIP (138 MB) | 488,859 ms | 68,950 ms |

The export streams: memory was 124 MB before and peaked at 341 MB. The first figure is the OFFSET-paged export once the machine stayed up for it; the first attempt took Docker Desktop down with it. The isolation probe read
all 17 site-owned tables as a Kit Manager scoped to one depot: 393,819 audit events, 152,534
movements, 7,000 items and so on visible, and 0 rows from any other depot in any table.

## What was wrong, and what changed (migration 0009 and the services)

1. **Row-level security read the scope once a row.** Every `site_isolation` policy compared
   `site_id` with `public.current_site_ids()`, and Postgres evaluated that call, a setting
   read and a text-to-`uuid[]` parse, for every row it scanned: about 3 microseconds a row,
   200 ms on a join of 34,000 schedules with 25,000 items. Written as
   `= ANY ((SELECT public.current_site_ids())::uuid[])` it is evaluated once a query, and the
   same join takes 16 ms. All 82 policies were rewritten in place, the policy template and
   the audit partition helper changed for future tables and partitions, and
   `pnpm db:check-rls` fails on the old form. What a depot may see is unchanged: the
   isolation tests and the probe above say so.
2. **The reporting views did the same** through `reporting.visible_site()`, which also had a
   `SET search_path` clause that stops Postgres inlining a SQL function. The views now test
   `site_id = ANY ((SELECT public.current_site_ids())::uuid[]) OR (SELECT reporting.reads_every_depot())`,
   two sub-selects each run once a query. Kit register 152 to 90 ms on the database alone.
3. **"Out and overdue" sorted every movement** to find each item's latest. It now starts from
   the items that are out and takes each one's latest movement through the item index, with
   `item_id` added to `reporting.movements`: 17 s to under 100 ms.
4. **The audit log had no index in the order it is read.** `audit_events_time` and
   `audit_events_type_time` (on the partitioned parent, so every month gets them): the first
   page 3.7 s to 3 ms.
5. **Report date windows were cast to `date`** while the audit column is `timestamptz`.
   Postgres cannot estimate a cross-type comparison and planned the audit report as if one
   row matched, hashing 1.3 million rows under a LIMIT. The bounds are typed to the column:
   13 s to under a millisecond on the database.
6. **A report counted every row for its heading.** The total now comes from the page's own
   pass for grouped reports, needs no count when the first page is short, and otherwise
   stops at 10,000 (K72: the heading says "10,000+ rows" and points to the filters and the
   export).
7. **The notices bell ran eight inspection queries on every page**, and the due lists
   compared dates as text so no index served them. One statement counts overdue, due this
   month, due soon, quarantined and expired certificates for the bell and the Overview, and
   the lists compare dates as dates through the `(site_id, due_on)` index.
8. **An item's history** read every item event through an OR on a JSON field; it reads two
   indexed halves instead (1.2 s to 2 ms).
9. **The full export paged with OFFSET**, re-reading everything before each page; it follows
   the id instead.

## Running it again

```
pnpm db:seed-volume                      # NORTHKIT_DB_NAME=northkit_volume_test, about 27 minutes
pnpm build
NORTHKIT_DB_NAME=northkit_volume_test NORTHKIT_COOKIE_SECURE=false node apps/web/scripts/serve-standalone.mjs 3240
PERF_PASSWORD=... PERF_TOTP=... pnpm perf:measure    # the seed prints both; never write them down
NORTHKIT_DB_NAME=northkit_volume_test pnpm perf:jobs
```

Stop the server before `pnpm build`: a running server holds the native argon2 module and the
build fails to replace it.
