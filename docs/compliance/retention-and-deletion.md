# Retention and deletion in NorthKit

What NorthKit keeps, what it deletes by itself, what you can delete, and what it will not delete. Written for your retention schedule and for answering a request.

## What is kept, and why

Custody and inspection records are the register's evidence: a movement says who had an item and when; an inspection record says who found what and when. They are never edited or deleted from the product, by anyone. A mistake is corrected by a new record linked to the first. Keep them for as long as your own retention rule for work-equipment and health and safety records says; NorthKit does not shorten that for you.

Items, kinds, locations, depots, users and roles are kept while they exist. A retired item, an archived location or user, stays for the history that names it.

## What NorthKit deletes by itself

The worker runs retention once a day at 02:00 server time, by the two periods under **Settings → Working rules**. Both default to 0, meaning keep everything, until an Administrator sets them.

| Setting | What happens when set |
| --- | --- |
| Days a fault report's photo is kept | A report's photo older than the period is removed from the files volume; the report, with what was said and who decided, stays, and the row records when the photo went |
| Days of audit log kept (30 or more) | Whole months of the audit log older than the period are dropped. Rows are never deleted one by one: the log is append-only |

Also by itself, with no setting: ended sign-in sessions are deleted daily; a replaced label code stops working at once; the offline copy and queue on a phone are cleared at sign-out.

## What an Administrator can delete or remove

| Action | Where | Effect |
| --- | --- | --- |
| Anonymise a person who has left | Settings → Exports and people's data | Their name becomes "Former user N" everywhere, including the audit log and the reporting views; email, phone, password and two-factor are removed; their records of custody and inspection stay without the name. Refused while they hold kit. Cannot be undone |
| Archive a user | Their user page | They cannot sign in; everything that names them is unchanged |
| Remove a photo from an item | The item page | The file is deleted from the files volume; the change is audited |
| Delete a kind | The kind page | Only a kind with no items |
| Archive a location or depot | Its page | Only when it holds no kit |

Nothing else is deletable from a screen, and the application's own database role cannot update or delete movements, inspection records or audit rows even if a screen tried.

## Backups

Backups are files you make and keep (`deploy/backup.sh`), so they keep whatever they held when taken, including a person later anonymised. Your backup retention (`NORTHKIT_BACKUP_KEEP_DAYS`, default 14 days on the server, plus wherever you copy them) is part of your retention schedule. Restoring an old backup brings back what it held.

## Closing the register down

The **Full export** gives you every table as CSV with a manifest of checksums. To end processing entirely: take the export if you need the records, then remove the Docker volumes (`docker compose -f deploy/docker-compose.yml down -v`) and delete the backups and the files archive. Nothing is held anywhere else.
