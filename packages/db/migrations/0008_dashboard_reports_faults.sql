-- Sprint 5: the dashboard, the reports area, exports and people's data, and the no-login
-- fault report. Six things, each in the schema of the module it belongs to (DB-02):
--
--  * core.user_preferences: a person's own appearance choice (theme, density), readable
--    and changeable by that person alone (RLS on app.user_id), cleared by Reset to defaults.
--  * core.saved_views: a report's filters kept under a name, for the person who saved it or
--    for everyone holding a role they share it to (K54 revisits K42).
--  * core.daily_figures: one row per depot per day with the figures the Overview's delta
--    chips compare against ("vs same day last week"). Written by the worker each evening
--    and reconstructed from the movement record for the demo. No row, no chip (standard 16,
--    12.1: never a delta without history).
--  * faults: the fault report. Anyone who scans a label can say what is wrong with an item,
--    with no login; the report waits for a Kit Manager. A FAULT REPORT NEVER CHANGES AN
--    ITEM'S STATUS: nothing in this schema touches register.items. The Kit Manager decides:
--    Quarantine records a failed inspection through the existing rule (migration 0007), so
--    clearing it still needs a passed inspection by a person; No fault found needs a note;
--    Linked points at an inspection record. Every public attempt, accepted or refused, is
--    an audit event, and those events are what the rate limits count (10 a label an hour,
--    20 an IP address an hour). A depot can turn public reporting off.
--  * reporting: the views the reports screens read (K13). They now run with
--    security_invoker, so the app reads them within its own row-level security and the
--    Power BI login reads them as before; new views for fault reports, days out, stocktake
--    lines, last counts, daily figures and the audit log.
--  * core.anonymise_user: a person's record is replaced by "Former user N" (UK GDPR). The
--    database refuses while they still hold kit, and says what to return first.
--  * retention: settings for fault-report photos and the audit log (0 = keep), applied by
--    the worker through owner functions that drop whole months or name the photos to remove.

-- ================================================================ appearance (S5-0b)
CREATE TABLE core.user_preferences (
  id           uuid PRIMARY KEY DEFAULT public.uuid_v7(),
  user_id      uuid NOT NULL UNIQUE REFERENCES core.users (id) ON DELETE CASCADE,
  theme        text NOT NULL DEFAULT 'system' CHECK (theme IN ('system', 'light', 'dark')),
  density      text NOT NULL DEFAULT 'comfortable' CHECK (density IN ('comfortable', 'compact')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  created_by   uuid REFERENCES core.users (id),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  updated_by   uuid REFERENCES core.users (id),
  row_version  integer NOT NULL DEFAULT 1 CHECK (row_version > 0)
);
SELECT public.apply_standard_columns('core.user_preferences');
SELECT audit.track('core.user_preferences');
ALTER TABLE core.user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.user_preferences FORCE ROW LEVEL SECURITY;
CREATE POLICY own_preferences ON core.user_preferences TO northkit_app
  USING (user_id = public.current_user_id()) WITH CHECK (user_id = public.current_user_id());
CREATE POLICY owner_access ON core.user_preferences TO northkit_owner USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON core.user_preferences TO northkit_app;
COMMENT ON TABLE core.user_preferences IS 'A person''s own appearance choice (S5-0b): the theme and density NorthKit uses for them on every device. One row a person, made when they first choose and removed by Reset to defaults. Row-level security lets only that person read or change it.';
COMMENT ON COLUMN core.user_preferences.id IS 'Row id, a UUIDv7.';
COMMENT ON COLUMN core.user_preferences.user_id IS 'The person the choice belongs to.';
COMMENT ON COLUMN core.user_preferences.theme IS 'system (follow the device), light or dark.';
COMMENT ON COLUMN core.user_preferences.density IS 'comfortable (52 px rows) or compact (40 px rows).';
COMMENT ON COLUMN core.user_preferences.created_at IS 'When first chosen (UTC).';
COMMENT ON COLUMN core.user_preferences.created_by IS 'Who chose: the person themselves.';
COMMENT ON COLUMN core.user_preferences.updated_at IS 'When last changed (UTC).';
COMMENT ON COLUMN core.user_preferences.updated_by IS 'Who last changed it.';
COMMENT ON COLUMN core.user_preferences.row_version IS 'Optimistic lock, +1 on every update.';

-- ================================================================ saved views (S5-2, K54)
CREATE TABLE core.saved_views (
  id             uuid PRIMARY KEY DEFAULT public.uuid_v7(),
  owner_user_id  uuid REFERENCES core.users (id) ON DELETE CASCADE,
  role_id        uuid REFERENCES core.roles (id) ON DELETE CASCADE,
  list_path      text NOT NULL CHECK (list_path ~ '^/[a-z0-9/_-]{0,120}$'),
  name           text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 40),
  query          text NOT NULL CHECK (length(query) <= 2000),
  created_at     timestamptz NOT NULL DEFAULT now(),
  created_by     uuid REFERENCES core.users (id),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  updated_by     uuid REFERENCES core.users (id),
  row_version    integer NOT NULL DEFAULT 1 CHECK (row_version > 0),
  CONSTRAINT saved_views_one_home CHECK ((owner_user_id IS NULL) <> (role_id IS NULL))
);
SELECT public.apply_standard_columns('core.saved_views');
SELECT audit.track('core.saved_views');
CREATE UNIQUE INDEX saved_views_name ON core.saved_views (coalesce(owner_user_id, role_id), list_path, lower(btrim(name)));
ALTER TABLE core.saved_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE core.saved_views FORCE ROW LEVEL SECURITY;
-- Read: your own, and those shared to a role you hold. Write: your own, or shared to a role
-- you hold. Remove: your own, or a shared one you made.
CREATE POLICY saved_views_read ON core.saved_views FOR SELECT TO northkit_app
  USING (owner_user_id = public.current_user_id()
         OR created_by = public.current_user_id()
         OR role_id IN (SELECT ur.role_id FROM core.user_roles ur WHERE ur.user_id = public.current_user_id()));
CREATE POLICY saved_views_write ON core.saved_views FOR INSERT TO northkit_app
  WITH CHECK (owner_user_id = public.current_user_id()
              OR (role_id IS NOT NULL AND EXISTS (
                    SELECT 1 FROM core.user_roles ur JOIN core.roles r ON r.id = ur.role_id
                     WHERE ur.user_id = public.current_user_id()
                       AND (r.full_access OR 'reports.create' = ANY (r.permissions)))));
CREATE POLICY saved_views_remove ON core.saved_views FOR DELETE TO northkit_app
  USING (owner_user_id = public.current_user_id() OR created_by = public.current_user_id());
CREATE POLICY owner_access ON core.saved_views TO northkit_owner USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, DELETE ON core.saved_views TO northkit_app;
REVOKE UPDATE ON core.saved_views FROM northkit_app;
COMMENT ON TABLE core.saved_views IS 'A report''s filters kept under a name (S5-2, K54): for the person who saved it (owner_user_id) or for everyone holding a role (role_id). A view is the report''s address; it is never edited, only saved again or removed. Row-level security shows a person their own and their roles'' views.';
COMMENT ON COLUMN core.saved_views.id IS 'View id, a UUIDv7.';
COMMENT ON COLUMN core.saved_views.owner_user_id IS 'The person it belongs to; null when shared to a role.';
COMMENT ON COLUMN core.saved_views.role_id IS 'The role it is shared to; null when personal.';
COMMENT ON COLUMN core.saved_views.list_path IS 'The report it belongs to, as its path (/reports/kit-register).';
COMMENT ON COLUMN core.saved_views.name IS 'What the person called it, up to 40 characters.';
COMMENT ON COLUMN core.saved_views.query IS 'The filters, as the query part of the report''s address.';
COMMENT ON COLUMN core.saved_views.created_at IS 'When saved (UTC).';
COMMENT ON COLUMN core.saved_views.created_by IS 'Who saved it.';
COMMENT ON COLUMN core.saved_views.updated_at IS 'Same as created_at: a view is never edited.';
COMMENT ON COLUMN core.saved_views.updated_by IS 'Same as created_by.';
COMMENT ON COLUMN core.saved_views.row_version IS 'Always 1: a view is never edited.';

-- ================================================================ daily figures (S5-1)
CREATE TABLE core.daily_figures (
  id               uuid PRIMARY KEY DEFAULT public.uuid_v7(),
  site_id          uuid NOT NULL REFERENCES core.sites (id),
  day              date NOT NULL,
  items_out        integer NOT NULL CHECK (items_out >= 0),
  overdue_returns  integer NOT NULL CHECK (overdue_returns >= 0),
  due_30           integer NOT NULL CHECK (due_30 >= 0),
  quarantined      integer NOT NULL CHECK (quarantined >= 0),
  missing          integer NOT NULL CHECK (missing >= 0),
  reconstructed    boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid REFERENCES core.users (id),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  updated_by       uuid REFERENCES core.users (id),
  row_version      integer NOT NULL DEFAULT 1 CHECK (row_version > 0),
  UNIQUE (site_id, day),
  UNIQUE (site_id, id)
);
SELECT public.apply_standard_columns('core.daily_figures');
SELECT public.enable_site_isolation('core.daily_figures');
SELECT audit.track('core.daily_figures');
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON core.daily_figures FROM northkit_app;
COMMENT ON TABLE core.daily_figures IS 'The Overview''s history (S5-1): for each depot and day, the five KPI figures as they stood at the end of that day. The worker writes today''s row each evening (core.snapshot_figures); the demo seed reconstructs past days from the movement record. A delta chip compares today''s live figure with the row from seven days ago; with no row there is no chip (standard 16, 12.1).';
COMMENT ON COLUMN core.daily_figures.id IS 'Row id, a UUIDv7.';
COMMENT ON COLUMN core.daily_figures.site_id IS 'The depot (row-level security key, DB-06).';
COMMENT ON COLUMN core.daily_figures.day IS 'The day, in the depot''s calendar.';
COMMENT ON COLUMN core.daily_figures.items_out IS 'Items out (checked out to a person or place) at the end of the day.';
COMMENT ON COLUMN core.daily_figures.overdue_returns IS 'Items out and past their due-back date at the end of the day.';
COMMENT ON COLUMN core.daily_figures.due_30 IS 'Scheduled inspections due within the next 30 days from that day.';
COMMENT ON COLUMN core.daily_figures.quarantined IS 'Items quarantined at the end of the day.';
COMMENT ON COLUMN core.daily_figures.missing IS 'Items reported missing and not yet found at the end of the day.';
COMMENT ON COLUMN core.daily_figures.reconstructed IS 'True when worked out later from the movement record (the demo seed), false when recorded on the day by the worker.';
COMMENT ON COLUMN core.daily_figures.created_at IS 'When written (UTC).';
COMMENT ON COLUMN core.daily_figures.created_by IS 'Null: written by the worker or the seed.';
COMMENT ON COLUMN core.daily_figures.updated_at IS 'When last refreshed (UTC).';
COMMENT ON COLUMN core.daily_figures.updated_by IS 'Null: refreshed by the worker.';
COMMENT ON COLUMN core.daily_figures.row_version IS 'Optimistic lock, +1 on every refresh.';

-- Today's figures for every live depot, as they stand now. The worker calls it each
-- evening; calling it twice in a day refreshes the row. Owner-run, because the worker acts
-- for no one depot.
CREATE FUNCTION core.snapshot_figures(p_now timestamptz DEFAULT now()) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  written integer := 0;
  s record;
  d date;
BEGIN
  FOR s IN SELECT id, time_zone FROM core.sites WHERE archived_at IS NULL LOOP
    d := (p_now AT TIME ZONE s.time_zone)::date;
    INSERT INTO core.daily_figures (site_id, day, items_out, overdue_returns, due_30, quarantined, missing, reconstructed)
    SELECT s.id, d,
           count(*) FILTER (WHERE i.status = 'out'),
           count(*) FILTER (WHERE i.status = 'out' AND i.overdue_at <= p_now),
           (SELECT count(*) FROM inspections.schedules sc
             WHERE sc.site_id = s.id AND sc.active AND sc.due_on BETWEEN d AND d + 30),
           count(*) FILTER (WHERE i.status = 'quarantined'),
           count(*) FILTER (WHERE i.status = 'missing'),
           false
      FROM register.items i
     WHERE i.site_id = s.id
    ON CONFLICT (site_id, day) DO UPDATE
      SET items_out = EXCLUDED.items_out, overdue_returns = EXCLUDED.overdue_returns,
          due_30 = EXCLUDED.due_30, quarantined = EXCLUDED.quarantined, missing = EXCLUDED.missing,
          reconstructed = false;
    written := written + 1;
  END LOOP;
  RETURN written;
END
$$;
ALTER FUNCTION core.snapshot_figures(timestamptz) OWNER TO northkit_owner;
REVOKE EXECUTE ON FUNCTION core.snapshot_figures(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.snapshot_figures(timestamptz) TO northkit_app;
COMMENT ON FUNCTION core.snapshot_figures(timestamptz) IS 'Writes (or refreshes) today''s daily_figures row for every live depot, from the register as it stands. The worker''s figures-daily job; returns how many depots were written.';

-- Past days from the movement record, for the demo and for an install that wants history
-- before the worker started. The item's status is changed only by movements (migration
-- 0006), so its status at the end of a day is the to_status of its last movement by then;
-- overdue is read from that movement's due-back date. Quarantines are counted from their
-- open and clear times, and due-in-30 from the schedules as they stand plus the passed
-- records made in the window. Marked reconstructed. Never overwrites a day the worker wrote.
CREATE FUNCTION core.backfill_figures(p_from date, p_to date DEFAULT current_date - 1) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  written integer := 0;
  s record;
  d date;
  day_end timestamptz;
BEGIN
  IF p_to - p_from > 400 THEN
    RAISE EXCEPTION 'backfill_figures covers at most 400 days at a time';
  END IF;
  FOR s IN SELECT id, time_zone FROM core.sites WHERE archived_at IS NULL LOOP
    d := p_from;
    WHILE d <= p_to LOOP
      day_end := ((d + 1)::timestamp AT TIME ZONE s.time_zone);
      INSERT INTO core.daily_figures (site_id, day, items_out, overdue_returns, due_30, quarantined, missing, reconstructed)
      SELECT s.id, d,
             count(*) FILTER (WHERE st.status = 'out'),
             count(*) FILTER (WHERE st.status = 'out' AND st.due_back_on < d),
             (SELECT count(*) FROM inspections.schedules sc
               WHERE sc.site_id = s.id AND sc.active
                 AND ((sc.due_on BETWEEN d AND d + 30 AND (sc.last_inspected_on IS NULL OR sc.last_inspected_on <= d))
                      OR EXISTS (SELECT 1 FROM inspections.records r
                                  WHERE r.schedule_id = sc.id AND r.result = 'passed'
                                    AND r.inspected_on > d AND r.inspected_on <= d + 30))),
             (SELECT count(*) FROM inspections.quarantines q
               WHERE q.site_id = s.id AND q.opened_at < day_end AND (q.cleared_at IS NULL OR q.cleared_at >= day_end)),
             count(*) FILTER (WHERE st.status = 'missing'),
             true
        FROM register.items i
        LEFT JOIN LATERAL (
          SELECT m.to_status AS status, m.due_back_on
            FROM movements.movements m
           WHERE m.item_id = i.id AND m.occurred_at < day_end
           ORDER BY m.occurred_at DESC, m.created_at DESC
           LIMIT 1
        ) st ON true
       WHERE i.site_id = s.id AND i.created_at < day_end AND i.status <> 'retired'
      ON CONFLICT (site_id, day) DO NOTHING;
      IF FOUND THEN written := written + 1; END IF;
      d := d + 1;
    END LOOP;
  END LOOP;
  RETURN written;
END
$$;
ALTER FUNCTION core.backfill_figures(date, date) OWNER TO northkit_owner;
REVOKE EXECUTE ON FUNCTION core.backfill_figures(date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.backfill_figures(date, date) TO northkit_app;
COMMENT ON FUNCTION core.backfill_figures(date, date) IS 'Reconstructs daily_figures for past days from the movement record (status at the end of each day is the last movement''s to_status), the quarantine times and the schedules; marks them reconstructed and never overwrites a day the worker wrote. Used by the demo seed. Returns rows written.';

-- ================================================================ faults (S5-4)
CREATE SCHEMA faults AUTHORIZATION northkit_owner;
COMMENT ON SCHEMA faults IS 'Fault reports (S5-4): what someone said is wrong with an item, from the no-login label page or from a signed-in person, and what the Kit Manager decided. A report never changes an item''s status by itself.';
GRANT USAGE ON SCHEMA faults TO northkit_app;
ALTER DEFAULT PRIVILEGES FOR ROLE northkit_owner IN SCHEMA faults
  GRANT SELECT, INSERT, UPDATE ON TABLES TO northkit_app;

ALTER TABLE core.sites ADD COLUMN public_reporting_enabled boolean NOT NULL DEFAULT true;
COMMENT ON COLUMN core.sites.public_reporting_enabled IS 'True if the no-login label page accepts fault reports for this depot''s items (S5-4). Off: the page says reporting is switched off and every attempt is refused and logged.';

CREATE SEQUENCE faults.report_numbers AS integer;
ALTER SEQUENCE faults.report_numbers OWNER TO northkit_owner;
GRANT USAGE ON SEQUENCE faults.report_numbers TO northkit_app;
COMMENT ON SEQUENCE faults.report_numbers IS 'Fault report numbers, one up each time, shown as FR-000123 on screen and in the confirmation.';

CREATE TABLE faults.reports (
  id                  uuid PRIMARY KEY DEFAULT public.uuid_v7(),
  site_id             uuid NOT NULL REFERENCES core.sites (id),
  item_id             uuid NOT NULL,
  number              integer NOT NULL UNIQUE DEFAULT nextval('faults.report_numbers'),
  source              text NOT NULL CHECK (source IN ('public', 'staff')),
  problem             text NOT NULL CHECK (problem IN ('damaged', 'not_working', 'missing_parts', 'unsafe', 'label_or_cert', 'other')),
  details             text CHECK (length(details) <= 2000),
  reporter_name       text CHECK (length(reporter_name) <= 100),
  reporter_phone      text CHECK (length(reporter_phone) <= 40),
  reporter_user_id    uuid REFERENCES core.users (id),
  photo_key           text UNIQUE CHECK (length(photo_key) BETWEEN 1 AND 200),
  photo_content_type  text CHECK (photo_content_type IN ('image/jpeg', 'image/png')),
  photo_byte_size     integer CHECK (photo_byte_size BETWEEN 1 AND 5242880),
  photo_sha256        text CHECK (photo_sha256 ~ '^[0-9a-f]{64}$'),
  photo_removed_at    timestamptz,
  status              text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'quarantined', 'no_fault_found', 'linked')),
  decision_note       text CHECK (length(decision_note) <= 2000),
  decision_record_id  uuid,
  decided_at          timestamptz,
  decided_by          uuid REFERENCES core.users (id),
  reported_at         timestamptz NOT NULL DEFAULT now(),
  created_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid REFERENCES core.users (id),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  updated_by          uuid REFERENCES core.users (id),
  row_version         integer NOT NULL DEFAULT 1 CHECK (row_version > 0),
  UNIQUE (site_id, id),
  FOREIGN KEY (site_id, item_id) REFERENCES register.items (site_id, id) ON UPDATE CASCADE,
  CONSTRAINT reports_details_or_problem CHECK (problem <> 'other' OR length(btrim(coalesce(details, ''))) > 0),
  CONSTRAINT reports_photo_whole CHECK (
    (photo_key IS NULL) = (photo_content_type IS NULL)
    AND (photo_key IS NULL) = (photo_byte_size IS NULL)
    AND (photo_key IS NULL) = (photo_sha256 IS NULL)),
  CONSTRAINT reports_photo_removed_once CHECK (photo_removed_at IS NULL OR photo_key IS NULL),
  CONSTRAINT reports_decision_whole CHECK (
    (status = 'open') = (decided_at IS NULL)
    AND (status = 'open') = (decided_by IS NULL)),
  CONSTRAINT reports_no_fault_says_why CHECK (status <> 'no_fault_found' OR length(btrim(coalesce(decision_note, ''))) > 0),
  CONSTRAINT reports_record_when_linked CHECK ((status IN ('quarantined', 'linked')) = (decision_record_id IS NOT NULL)),
  CONSTRAINT reports_staff_is_a_user CHECK (source <> 'staff' OR reporter_user_id IS NOT NULL),
  CONSTRAINT reports_public_is_not_a_user CHECK (source <> 'public' OR reporter_user_id IS NULL)
);
SELECT public.apply_standard_columns('faults.reports');
SELECT audit.track('faults.reports');
SELECT public.enable_site_isolation('faults.reports');
CREATE INDEX reports_site_status ON faults.reports (site_id, status, reported_at DESC);
CREATE INDEX reports_item ON faults.reports (item_id, reported_at DESC);
REVOKE DELETE, TRUNCATE ON faults.reports FROM northkit_app;
COMMENT ON TABLE faults.reports IS 'What someone said is wrong with an item (S5-4) and what the Kit Manager decided. Made from the no-login label page (source public) or by a signed-in person (staff). The report itself never changes the item: Quarantine records a failed inspection through migration 0007''s rule, No fault found needs a note, Linked points at an inspection record. What was reported is never edited; a decision is made once.';
COMMENT ON COLUMN faults.reports.id IS 'Report id, a UUIDv7.';
COMMENT ON COLUMN faults.reports.site_id IS 'The item''s depot when reported (row-level security key, DB-06); follows the item when it is transferred.';
COMMENT ON COLUMN faults.reports.item_id IS 'The item reported.';
COMMENT ON COLUMN faults.reports.number IS 'The report number, shown as FR-000123.';
COMMENT ON COLUMN faults.reports.source IS 'public (the no-login label page) or staff (a signed-in person).';
COMMENT ON COLUMN faults.reports.problem IS 'What kind of problem: damaged, not_working, missing_parts, unsafe, label_or_cert or other.';
COMMENT ON COLUMN faults.reports.details IS 'What is wrong, in the reporter''s words. Required when the problem is "other".';
COMMENT ON COLUMN faults.reports.reporter_name IS '[personal] The reporter''s name, if they gave one (public reports).';
COMMENT ON COLUMN faults.reports.reporter_phone IS '[personal] The reporter''s phone number, if they gave one (public reports).';
COMMENT ON COLUMN faults.reports.reporter_user_id IS '[personal] The signed-in person who reported it (staff reports).';
COMMENT ON COLUMN faults.reports.photo_key IS 'Where the photo is on the files volume, if one was sent; null once removed by retention.';
COMMENT ON COLUMN faults.reports.photo_content_type IS 'image/jpeg or image/png, as sniffed from the bytes.';
COMMENT ON COLUMN faults.reports.photo_byte_size IS 'Size of the stored photo in bytes (at most 5 MB), metadata removed.';
COMMENT ON COLUMN faults.reports.photo_sha256 IS 'SHA-256 of the stored photo.';
COMMENT ON COLUMN faults.reports.photo_removed_at IS 'When the retention job removed the photo (UTC); null while it is kept or there was none.';
COMMENT ON COLUMN faults.reports.status IS 'open (waiting for a Kit Manager), quarantined (a failed inspection was recorded), no_fault_found (with a note) or linked (to an inspection record).';
COMMENT ON COLUMN faults.reports.decision_note IS 'The Kit Manager''s note with the decision. Required for No fault found.';
COMMENT ON COLUMN faults.reports.decision_record_id IS 'The inspection record the decision made or pointed at (inspections.records.id).';
COMMENT ON COLUMN faults.reports.decided_at IS 'When the decision was recorded (UTC).';
COMMENT ON COLUMN faults.reports.decided_by IS 'Who decided: a signed-in person with inspections.edit.';
COMMENT ON COLUMN faults.reports.reported_at IS 'When the report was made (UTC).';
COMMENT ON COLUMN faults.reports.created_at IS 'When the row was written (UTC).';
COMMENT ON COLUMN faults.reports.created_by IS 'The signed-in reporter, or null for a public report.';
COMMENT ON COLUMN faults.reports.updated_at IS 'When last changed (UTC): the decision, or the photo''s removal.';
COMMENT ON COLUMN faults.reports.updated_by IS 'Who last changed it.';
COMMENT ON COLUMN faults.reports.row_version IS 'Optimistic lock, +1 on every update.';

-- What was reported stays as reported; a decision is made once. Only the decision columns
-- may be filled in (once), and the photo may be removed by retention.
CREATE FUNCTION faults.guard_report_change() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.item_id <> OLD.item_id OR NEW.number <> OLD.number OR NEW.source <> OLD.source
     OR NEW.problem <> OLD.problem OR NEW.details IS DISTINCT FROM OLD.details
     OR NEW.reporter_name IS DISTINCT FROM OLD.reporter_name
     OR NEW.reporter_phone IS DISTINCT FROM OLD.reporter_phone
     OR NEW.reporter_user_id IS DISTINCT FROM OLD.reporter_user_id
     OR NEW.reported_at <> OLD.reported_at OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'A fault report can''t be edited: what was reported stays as reported.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.status <> 'open' AND (NEW.status <> OLD.status OR NEW.decision_note IS DISTINCT FROM OLD.decision_note
      OR NEW.decision_record_id IS DISTINCT FROM OLD.decision_record_id
      OR NEW.decided_at IS DISTINCT FROM OLD.decided_at OR NEW.decided_by IS DISTINCT FROM OLD.decided_by) THEN
    RAISE EXCEPTION 'This fault report has already been decided.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.photo_key IS NULL AND NEW.photo_key IS NOT NULL THEN
    RAISE EXCEPTION 'A photo can''t be added to a fault report after it was made.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.photo_key IS NOT NULL AND NEW.photo_key IS NULL AND NEW.photo_removed_at IS NULL THEN
    RAISE EXCEPTION 'Removing a fault report''s photo records when it was removed.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
COMMENT ON FUNCTION faults.guard_report_change() IS 'Trigger: a fault report''s content is never edited, a decision is recorded once, and a photo is only ever removed (with the time).';
CREATE TRIGGER guard_change BEFORE UPDATE ON faults.reports
  FOR EACH ROW EXECUTE FUNCTION faults.guard_report_change();

-- The decision must point at a record of the same item.
CREATE FUNCTION faults.check_decision_record() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.decision_record_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM inspections.records r WHERE r.id = NEW.decision_record_id AND r.item_id = NEW.item_id) THEN
    RAISE EXCEPTION 'The inspection record must be one of this item''s own.' USING ERRCODE = 'foreign_key_violation';
  END IF;
  RETURN NEW;
END
$$;
ALTER FUNCTION faults.check_decision_record() OWNER TO northkit_owner;
COMMENT ON FUNCTION faults.check_decision_record() IS 'Trigger: a fault report''s decision points at an inspection record of the same item (records are partitioned, so no plain foreign key).';
CREATE TRIGGER decision_record BEFORE INSERT OR UPDATE OF decision_record_id ON faults.reports
  FOR EACH ROW EXECUTE FUNCTION faults.check_decision_record();

-- What the no-login page may learn from a label: the kind and asset number (as
-- register.resolve_label), and whether the depot takes public reports. Owner-run, because
-- the visitor has no depot. Nothing else about the item leaves the database.
CREATE FUNCTION faults.report_target(p_item_id uuid, p_version smallint)
RETURNS TABLE (item_id uuid, site_id uuid, kind_id uuid, asset_number text, kind_name text,
               public_reporting_enabled boolean, retired boolean)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT i.id, i.site_id, i.kind_id, i.asset_number, k.name, s.public_reporting_enabled AND s.archived_at IS NULL,
         i.status = 'retired'
    FROM register.items i
    JOIN register.kinds k ON k.id = i.kind_id
    JOIN core.sites s ON s.id = i.site_id
   WHERE i.id = p_item_id AND i.label_version = p_version;
$$;
ALTER FUNCTION faults.report_target(uuid, smallint) OWNER TO northkit_owner;
REVOKE EXECUTE ON FUNCTION faults.report_target(uuid, smallint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION faults.report_target(uuid, smallint) TO northkit_app;
COMMENT ON FUNCTION faults.report_target(uuid, smallint) IS 'For the no-login fault report: the item a current label names, its depot and kind, and whether that depot takes public reports. Reveals the kind and asset number only, as the label itself does.';

-- The rate limits (S5-4): attempts in the last hour for one label and for one address.
-- Counted from the audit trail, where every attempt is written.
CREATE INDEX audit_events_public ON audit.audit_events (action, created_at) WHERE action LIKE 'public.%';
CREATE FUNCTION audit.public_report_counts(p_item_id uuid, p_ip inet, p_since timestamptz)
RETURNS TABLE (by_item integer, by_ip integer)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT count(*) FILTER (WHERE entity_id = p_item_id)::integer,
         count(*) FILTER (WHERE p_ip IS NOT NULL AND ip_address = p_ip)::integer
    FROM audit.audit_events
   WHERE action LIKE 'public.fault.%' AND created_at >= p_since;
$$;
ALTER FUNCTION audit.public_report_counts(uuid, inet, timestamptz) OWNER TO northkit_owner;
REVOKE EXECUTE ON FUNCTION audit.public_report_counts(uuid, inet, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION audit.public_report_counts(uuid, inet, timestamptz) TO northkit_app;
COMMENT ON FUNCTION audit.public_report_counts(uuid, inet, timestamptz) IS 'No-login fault report attempts since a time, for one item''s label and for one IP address: the rate limits (S5-4). Reveals only two counts.';

-- Photos past the retention period, for the worker to remove (it acts for no one depot).
CREATE FUNCTION faults.photos_to_remove(p_before timestamptz, p_limit integer DEFAULT 200)
RETURNS TABLE (report_id uuid, site_id uuid, photo_key text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT r.id, r.site_id, r.photo_key
    FROM faults.reports r
   WHERE r.photo_key IS NOT NULL AND r.reported_at < p_before
   ORDER BY r.reported_at
   LIMIT greatest(1, least(p_limit, 1000));
$$;
ALTER FUNCTION faults.photos_to_remove(timestamptz, integer) OWNER TO northkit_owner;
REVOKE EXECUTE ON FUNCTION faults.photos_to_remove(timestamptz, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION faults.photos_to_remove(timestamptz, integer) TO northkit_app;
COMMENT ON FUNCTION faults.photos_to_remove(timestamptz, integer) IS 'For the worker''s retention job: fault reports older than a time that still hold a photo, with the depot to act in.';

-- ================================================================ retention settings (S5-3)
INSERT INTO core.settings (key, value, description) VALUES
  ('retention.fault_photo_days', '0',
   'Days a fault report''s photo is kept before the worker removes it (the report stays). 0 keeps photos.'),
  ('retention.audit_days', '0',
   'Days of audit log kept. The worker drops whole months once every day in them is older than this. 0 keeps everything.');

-- Drops audit partitions whose every day is older than the period. Whole months only: a
-- partition is dropped, never rows deleted (the table is append-only). Owner-run.
CREATE FUNCTION audit.drop_partitions_before(p_keep_days integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  cutoff date := (now() AT TIME ZONE 'UTC')::date - p_keep_days;
  part record;
  upper_bound date;
  dropped integer := 0;
BEGIN
  IF p_keep_days < 30 THEN
    RAISE EXCEPTION 'The audit log is kept for at least 30 days';
  END IF;
  FOR part IN
    SELECT c.relname, pg_get_expr(c.relpartbound, c.oid) AS bound
      FROM pg_inherits i
      JOIN pg_class c ON c.oid = i.inhrelid
     WHERE i.inhparent = 'audit.audit_events'::regclass
  LOOP
    -- FOR VALUES FROM ('2026-01-01 00:00:00+00') TO ('2026-02-01 00:00:00+00')
    upper_bound := (substring(part.bound FROM 'TO \(''([^'']+)''')::timestamptz AT TIME ZONE 'UTC')::date;
    IF upper_bound IS NOT NULL AND upper_bound <= cutoff THEN
      EXECUTE format('DROP TABLE audit.%I', part.relname);
      dropped := dropped + 1;
    END IF;
  END LOOP;
  RETURN dropped;
END
$$;
ALTER FUNCTION audit.drop_partitions_before(integer) OWNER TO northkit_owner;
REVOKE EXECUTE ON FUNCTION audit.drop_partitions_before(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION audit.drop_partitions_before(integer) TO northkit_app;
COMMENT ON FUNCTION audit.drop_partitions_before(integer) IS 'Audit retention (S5-3): drops each monthly partition whose last day is older than the given number of days (at least 30). Whole months only; returns how many were dropped.';

-- ================================================================ a person's data (S5-3)
CREATE SEQUENCE core.former_user_numbers AS integer;
ALTER SEQUENCE core.former_user_numbers OWNER TO northkit_owner;
COMMENT ON SEQUENCE core.former_user_numbers IS 'Numbers for anonymised people: "Former user 12".';

-- Replaces a person's name and contact details with "Former user N", removes their sign-in,
-- access and preferences, and leaves every record that names them pointing at the
-- anonymised row. Refused while they hold kit: the message names what to return first.
CREATE FUNCTION core.anonymise_user(p_user_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  held text[];
  n integer;
  new_name text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM core.users WHERE id = p_user_id) THEN
    RAISE EXCEPTION 'User not found.' USING ERRCODE = 'no_data_found';
  END IF;
  SELECT array_agg(i.asset_number ORDER BY i.asset_number) INTO held
    FROM register.items i WHERE i.holder_user_id = p_user_id AND i.status = 'out';
  IF held IS NOT NULL THEN
    RAISE EXCEPTION 'This person still holds % (%). Check it in or move it to someone else first.',
      CASE WHEN cardinality(held) = 1 THEN '1 item' ELSE cardinality(held) || ' items' END,
      array_to_string(held[1:5], ', ') || CASE WHEN cardinality(held) > 5 THEN ' and more' ELSE '' END
      USING ERRCODE = 'check_violation';
  END IF;
  n := nextval('core.former_user_numbers');
  new_name := 'Former user ' || n;
  UPDATE core.users
     SET email = 'former-user-' || n || '@anonymised.invalid',
         display_name = new_name,
         phone = NULL,
         password_hash = NULL,
         must_change_password = false,
         mfa_secret_encrypted = NULL,
         mfa_enabled_at = NULL,
         mfa_last_used_step = NULL,
         all_sites = false,
         home_site_id = NULL,
         archived_at = coalesce(archived_at, now())
   WHERE id = p_user_id;
  UPDATE core.sessions SET revoked_at = now() WHERE user_id = p_user_id AND revoked_at IS NULL;
  DELETE FROM core.user_roles WHERE user_id = p_user_id;
  DELETE FROM core.user_sites WHERE user_id = p_user_id;
  DELETE FROM core.user_preferences WHERE user_id = p_user_id;
  DELETE FROM core.saved_views WHERE owner_user_id = p_user_id;
  UPDATE core.locations SET assigned_user_id = NULL WHERE assigned_user_id = p_user_id;
  UPDATE core.sites SET manager_user_id = NULL WHERE manager_user_id = p_user_id;
  RETURN new_name;
END
$$;
ALTER FUNCTION core.anonymise_user(uuid) OWNER TO northkit_owner;
REVOKE EXECUTE ON FUNCTION core.anonymise_user(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.anonymise_user(uuid) TO northkit_app;
COMMENT ON FUNCTION core.anonymise_user(uuid) IS 'UK GDPR (S5-3): replaces a person''s name, email and phone with "Former user N", removes their password, two-factor, roles, depots, sessions, preferences and personal saved views, and archives them; movements and inspection records keep pointing at the row, so history reads "Former user N". Refused while they still hold kit, naming it. The caller (the Administrator''s service) checks permission and writes the audit event.';

-- ================================================================ reporting views (S5-2, K13, K55)
-- The screens read the same views Power BI does. A view runs as its owner, which would let
-- the app see every depot through it, so each view keeps to the depots the caller may see:
-- reporting.visible_site() is true for the reporting login (which reads every depot, as
-- before) and, for the app, only within app.site_ids. The app may now read the views.
CREATE FUNCTION reporting.visible_site(p_site_id uuid) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT pg_has_role(current_user, 'northkit_readonly', 'MEMBER') OR p_site_id = ANY (public.current_site_ids());
$$;
ALTER FUNCTION reporting.visible_site(uuid) OWNER TO northkit_owner;
GRANT EXECUTE ON FUNCTION reporting.visible_site(uuid) TO northkit_app, northkit_readonly;
COMMENT ON FUNCTION reporting.visible_site(uuid) IS 'Whether the caller may see a depot through a reporting view: the reporting login sees every depot; the app sees the depots in its scope (app.site_ids), as its row-level security allows.';

CREATE OR REPLACE VIEW reporting.sites AS
SELECT s.id AS site_id, s.code AS site_code, s.name AS site_name, s.town, s.postcode,
       s.country_code, s.time_zone, s.archived_at IS NOT NULL AS archived
  FROM core.sites s
 WHERE reporting.visible_site(s.id);

CREATE OR REPLACE VIEW reporting.locations AS
SELECT l.id AS location_id, s.code AS site_code, p.code AS parent_code, l.code AS location_code,
       l.name AS location_name, l.kind, nlevel(l.path) AS depth, l.archived_at IS NOT NULL AS archived
  FROM core.locations l
  JOIN core.sites s ON s.id = l.site_id
  LEFT JOIN core.locations p ON p.id = l.parent_id
 WHERE reporting.visible_site(l.site_id);

CREATE OR REPLACE VIEW reporting.items AS
SELECT i.id AS item_id, s.code AS site_code, i.asset_number, k.name AS kind_name, i.serial_number, i.make, i.model,
       i.purchase_date, i.cost_pence, i.ownership, i.hire_company, i.off_hire_date, l.code AS location_code,
       i.status, p.asset_number AS kit_asset_number, i.created_at
  FROM register.items i
  JOIN core.sites s ON s.id = i.site_id
  JOIN register.kinds k ON k.id = i.kind_id
  LEFT JOIN core.locations l ON l.id = i.location_id
  LEFT JOIN register.items p ON p.id = i.parent_id
 WHERE reporting.visible_site(i.site_id);

CREATE OR REPLACE VIEW reporting.movements AS
  SELECT m.id AS movement_id, s.code AS site_code, i.asset_number, m.movement_type,
         m.from_user_id, fl.code AS from_location_code, m.to_user_id, tl.code AS to_location_code,
         m.due_back_on, m.note, m.occurred_at, m.created_at AS recorded_at, m.created_by AS recorded_by
    FROM movements.movements m
    JOIN core.sites s ON s.id = m.site_id
    JOIN register.items i ON i.id = m.item_id
    LEFT JOIN core.locations fl ON fl.id = m.from_location_id
    LEFT JOIN core.locations tl ON tl.id = m.to_location_id
   WHERE reporting.visible_site(m.site_id);

CREATE OR REPLACE VIEW reporting.transfers AS
  SELECT t.id AS transfer_id, f.code AS from_site_code, d.code AS to_site_code, t.asset_number, t.kind_name,
         t.carrier, t.expected_on, t.sent_at, t.status, t.closed_at
    FROM movements.transfers t
    JOIN core.sites f ON f.id = t.site_id
    JOIN core.sites d ON d.id = t.to_site_id
   WHERE reporting.visible_site(t.site_id) OR reporting.visible_site(t.to_site_id);

CREATE OR REPLACE VIEW reporting.stocktakes AS
  SELECT st.id AS stocktake_id, s.code AS site_code, l.code AS location_code, st.status, st.started_at,
         st.closed_at, st.expected_count, st.found_count, st.not_found_count, st.unexpected_count
    FROM movements.stocktakes st
    JOIN core.sites s ON s.id = st.site_id
    JOIN core.locations l ON l.id = st.location_id
   WHERE reporting.visible_site(st.site_id);

CREATE OR REPLACE VIEW reporting.inspection_schedules AS
  SELECT sc.id AS schedule_id, s.code AS site_code, i.asset_number, k.name AS kind_name, sc.rule_type, sc.title,
         sc.interval_value, sc.interval_unit, sc.required, sc.due_on, sc.basis, sc.last_inspected_on, sc.active
    FROM inspections.schedules sc
    JOIN core.sites s ON s.id = sc.site_id
    JOIN register.items i ON i.id = sc.item_id
    JOIN register.kinds k ON k.id = i.kind_id
   WHERE reporting.visible_site(sc.site_id);

CREATE OR REPLACE VIEW reporting.inspections AS
  SELECT r.id AS record_id, s.code AS site_code, i.asset_number, r.rule_type, r.title, r.result, r.inspected_on,
         r.inspector_user_id, r.inspector_name, r.inspector_company, r.notes, r.defect_notes,
         r.corrects_record_id, r.created_at AS recorded_at, r.created_by AS recorded_by
    FROM inspections.records r
    JOIN core.sites s ON s.id = r.site_id
    JOIN register.items i ON i.id = r.item_id
   WHERE reporting.visible_site(r.site_id);

CREATE OR REPLACE VIEW reporting.quarantines AS
  SELECT q.id AS quarantine_id, s.code AS site_code, i.asset_number, q.opened_at, q.defect_notes, q.cleared_at
    FROM inspections.quarantines q
    JOIN core.sites s ON s.id = q.site_id
    JOIN register.items i ON i.id = q.item_id
   WHERE reporting.visible_site(q.site_id);

CREATE OR REPLACE VIEW reporting.certificates AS
  SELECT c.id AS certificate_id, s.code AS site_code, i.asset_number, c.title, c.issuer, c.reference,
         c.issued_on, c.expires_on, (c.replaced_by_id IS NULL) AS current
    FROM inspections.certificates c
    JOIN core.sites s ON s.id = c.site_id
    JOIN register.items i ON i.id = c.item_id
   WHERE reporting.visible_site(c.site_id);

GRANT SELECT ON ALL TABLES IN SCHEMA reporting TO northkit_app;

CREATE VIEW reporting.fault_reports AS
  SELECT r.id AS report_id, 'FR-' || lpad(r.number::text, 6, '0') AS reference, s.code AS site_code,
         i.asset_number, k.name AS kind_name, r.source, r.problem, r.details, r.reporter_name,
         r.photo_key IS NOT NULL AS has_photo, r.status, r.decision_note, r.decision_record_id,
         r.reported_at, r.decided_at, r.decided_by, r.item_id
    FROM faults.reports r
    JOIN core.sites s ON s.id = r.site_id
    JOIN register.items i ON i.id = r.item_id
    JOIN register.kinds k ON k.id = i.kind_id
   WHERE reporting.visible_site(r.site_id);
COMMENT ON VIEW reporting.fault_reports IS 'Every fault report, what was reported and what was decided, for the Fault reports screen, Power BI and Excel.';
COMMENT ON COLUMN reporting.fault_reports.report_id IS 'Report id (faults.reports.id).';
COMMENT ON COLUMN reporting.fault_reports.reference IS 'The report number as shown, FR-000123.';
COMMENT ON COLUMN reporting.fault_reports.site_code IS 'The item''s depot.';
COMMENT ON COLUMN reporting.fault_reports.asset_number IS 'The item''s asset number.';
COMMENT ON COLUMN reporting.fault_reports.kind_name IS 'The item''s kind.';
COMMENT ON COLUMN reporting.fault_reports.source IS 'public or staff.';
COMMENT ON COLUMN reporting.fault_reports.problem IS 'damaged, not_working, missing_parts, unsafe, label_or_cert or other.';
COMMENT ON COLUMN reporting.fault_reports.details IS 'What is wrong, in the reporter''s words.';
COMMENT ON COLUMN reporting.fault_reports.reporter_name IS '[personal] The reporter''s name, if given.';
COMMENT ON COLUMN reporting.fault_reports.has_photo IS 'True while a photo is kept with the report.';
COMMENT ON COLUMN reporting.fault_reports.status IS 'open, quarantined, no_fault_found or linked.';
COMMENT ON COLUMN reporting.fault_reports.decision_note IS 'The Kit Manager''s note.';
COMMENT ON COLUMN reporting.fault_reports.decision_record_id IS 'The inspection record the decision made or pointed at.';
COMMENT ON COLUMN reporting.fault_reports.reported_at IS 'When reported (UTC).';
COMMENT ON COLUMN reporting.fault_reports.decided_at IS 'When decided (UTC); null while open.';
COMMENT ON COLUMN reporting.fault_reports.decided_by IS '[personal] Who decided (a user id).';
COMMENT ON COLUMN reporting.fault_reports.item_id IS 'The item (register.items.id).';

CREATE VIEW reporting.item_days_out AS
  SELECT s.code AS site_code, i.asset_number, k.name AS kind_name, m.occurred_at AS out_from, m.next_at AS out_until,
         m.to_user_id, tl.code AS to_location_code
    FROM (SELECT mm.*, lead(mm.occurred_at) OVER (PARTITION BY mm.item_id ORDER BY mm.occurred_at, mm.created_at) AS next_at
            FROM movements.movements mm) m
    JOIN core.sites s ON s.id = m.site_id
    JOIN register.items i ON i.id = m.item_id
    JOIN register.kinds k ON k.id = i.kind_id
    LEFT JOIN core.locations tl ON tl.id = m.to_location_id
   WHERE m.to_status = 'out' AND reporting.visible_site(m.site_id);
COMMENT ON VIEW reporting.item_days_out IS 'Utilisation: each spell an item was out, from the movement that put it out to the next movement (or still out when out_until is null). Sum the overlap with a period for days out, for the Utilisation report, Power BI and Excel.';
COMMENT ON COLUMN reporting.item_days_out.site_code IS 'The depot the movement happened at.';
COMMENT ON COLUMN reporting.item_days_out.asset_number IS 'The item''s asset number.';
COMMENT ON COLUMN reporting.item_days_out.kind_name IS 'The item''s kind.';
COMMENT ON COLUMN reporting.item_days_out.out_from IS 'When the item went out, or was moved while out (UTC).';
COMMENT ON COLUMN reporting.item_days_out.out_until IS 'When the next movement happened (UTC); null if that spell is still running.';
COMMENT ON COLUMN reporting.item_days_out.to_user_id IS '[personal] The person it went to (a user id), if a person.';
COMMENT ON COLUMN reporting.item_days_out.to_location_code IS 'The van or site it went to, if a place.';

CREATE VIEW reporting.stocktake_lines AS
  SELECT sl.id AS line_id, sl.stocktake_id, s.code AS site_code, l.code AS location_code, i.asset_number, k.name AS kind_name,
         sl.expected, sl.outcome, sl.decision, sl.reason, sl.scanned_at, st.started_at, st.closed_at, st.status AS stocktake_status
    FROM movements.stocktake_lines sl
    JOIN movements.stocktakes st ON st.id = sl.stocktake_id
    JOIN core.sites s ON s.id = sl.site_id
    JOIN core.locations l ON l.id = st.location_id
    JOIN register.items i ON i.id = sl.item_id
    JOIN register.kinds k ON k.id = i.kind_id
   WHERE reporting.visible_site(sl.site_id);
COMMENT ON VIEW reporting.stocktake_lines IS 'Every line of every stocktake: what was expected, what was found, and what was decided about each difference, for the Stocktake differences report, Power BI and Excel.';
COMMENT ON COLUMN reporting.stocktake_lines.line_id IS 'Line id (movements.stocktake_lines.id).';
COMMENT ON COLUMN reporting.stocktake_lines.stocktake_id IS 'The stocktake (movements.stocktakes.id).';
COMMENT ON COLUMN reporting.stocktake_lines.site_code IS 'The depot.';
COMMENT ON COLUMN reporting.stocktake_lines.location_code IS 'The location counted.';
COMMENT ON COLUMN reporting.stocktake_lines.asset_number IS 'The item''s asset number.';
COMMENT ON COLUMN reporting.stocktake_lines.kind_name IS 'The item''s kind.';
COMMENT ON COLUMN reporting.stocktake_lines.expected IS 'True if the item was expected at the location.';
COMMENT ON COLUMN reporting.stocktake_lines.outcome IS 'found, not_found or unexpected.';
COMMENT ON COLUMN reporting.stocktake_lines.decision IS 'missing, ignored, moved_here or note_only, for a difference.';
COMMENT ON COLUMN reporting.stocktake_lines.reason IS 'The note recorded with the decision.';
COMMENT ON COLUMN reporting.stocktake_lines.scanned_at IS 'When the item was scanned (UTC), if it was.';
COMMENT ON COLUMN reporting.stocktake_lines.started_at IS 'When the stocktake began (UTC).';
COMMENT ON COLUMN reporting.stocktake_lines.closed_at IS 'When the stocktake was closed (UTC).';
COMMENT ON COLUMN reporting.stocktake_lines.stocktake_status IS 'counting or closed.';

CREATE VIEW reporting.location_counts AS
  SELECT l.id AS location_id, s.code AS site_code, l.code AS location_code, l.name AS location_name, l.kind,
         l.last_counted_at,
         (SELECT count(*) FROM register.items i WHERE i.location_id = l.id AND i.status <> 'retired')::integer AS items_here
    FROM core.locations l
    JOIN core.sites s ON s.id = l.site_id
   WHERE l.archived_at IS NULL AND reporting.visible_site(l.site_id);
COMMENT ON VIEW reporting.location_counts IS 'Each live location with when it was last counted and how many items are there now, for the Last counted report, Power BI and Excel.';
COMMENT ON COLUMN reporting.location_counts.location_id IS 'Location id (core.locations.id).';
COMMENT ON COLUMN reporting.location_counts.site_code IS 'The depot.';
COMMENT ON COLUMN reporting.location_counts.location_code IS 'The location''s code.';
COMMENT ON COLUMN reporting.location_counts.location_name IS 'The location''s name.';
COMMENT ON COLUMN reporting.location_counts.kind IS 'site, van, store or yard.';
COMMENT ON COLUMN reporting.location_counts.last_counted_at IS 'When a stocktake of it was last closed (UTC); null if never.';
COMMENT ON COLUMN reporting.location_counts.items_here IS 'Items whose position is this location now.';

CREATE VIEW reporting.daily_figures AS
  SELECT s.code AS site_code, f.day, f.items_out, f.overdue_returns, f.due_30, f.quarantined, f.missing, f.reconstructed
    FROM core.daily_figures f
    JOIN core.sites s ON s.id = f.site_id
   WHERE reporting.visible_site(f.site_id);
COMMENT ON VIEW reporting.daily_figures IS 'The Overview''s KPI figures for each depot and day, for trend reports in Power BI and Excel.';
COMMENT ON COLUMN reporting.daily_figures.site_code IS 'The depot.';
COMMENT ON COLUMN reporting.daily_figures.day IS 'The day, in the depot''s calendar.';
COMMENT ON COLUMN reporting.daily_figures.items_out IS 'Items out at the end of the day.';
COMMENT ON COLUMN reporting.daily_figures.overdue_returns IS 'Items overdue at the end of the day.';
COMMENT ON COLUMN reporting.daily_figures.due_30 IS 'Inspections due within 30 days from that day.';
COMMENT ON COLUMN reporting.daily_figures.quarantined IS 'Items quarantined at the end of the day.';
COMMENT ON COLUMN reporting.daily_figures.missing IS 'Items missing at the end of the day.';
COMMENT ON COLUMN reporting.daily_figures.reconstructed IS 'True when worked out later from the movement record.';

CREATE VIEW reporting.audit_events AS
  SELECT e.id AS event_id, e.created_at, e.action, e.entity_type, e.entity_id, s.code AS site_code,
         e.created_by AS actor_user_id, u.display_name AS actor_name
    FROM audit.audit_events e
    LEFT JOIN core.sites s ON s.id = e.site_id
    LEFT JOIN core.users u ON u.id = e.created_by
   WHERE e.site_id IS NULL OR reporting.visible_site(e.site_id);
COMMENT ON VIEW reporting.audit_events IS 'The audit log without the before and after images: who did what to which record and when, for the Audit report, Power BI and Excel. The images stay on the Audit log screen.';
COMMENT ON COLUMN reporting.audit_events.event_id IS 'Event id (audit.audit_events.id).';
COMMENT ON COLUMN reporting.audit_events.created_at IS 'When it happened (UTC).';
COMMENT ON COLUMN reporting.audit_events.action IS 'What happened, dotted lower case.';
COMMENT ON COLUMN reporting.audit_events.entity_type IS 'Kind of record affected.';
COMMENT ON COLUMN reporting.audit_events.entity_id IS 'Id of the record affected.';
COMMENT ON COLUMN reporting.audit_events.site_code IS 'The depot, or null for an organisation-level event.';
COMMENT ON COLUMN reporting.audit_events.actor_user_id IS '[personal] Who did it (a user id); null for system jobs and public visitors.';
COMMENT ON COLUMN reporting.audit_events.actor_name IS '[personal] Their name now (an anonymised person reads "Former user N").';

GRANT SELECT ON reporting.fault_reports, reporting.item_days_out, reporting.stocktake_lines,
                reporting.location_counts, reporting.daily_figures, reporting.audit_events
   TO northkit_readonly, northkit_app;
