-- Sprint 4: safe to use. Schema `inspections` (DB-02): schedules built from the kinds'
-- rules, the append-only inspection record (passed or failed, by a named person), the
-- quarantine a defect opens, certificates with their expiry, and a log of reminders sent.
--
-- The boundary (K5, ADR 0003) is in the data: NorthKit records an inspection and the
-- certificate a competent person issued. It never performs, certifies or signs one off.
-- Every record is made by a signed-in person and names who inspected (a user, or an
-- external person and company). Nothing here lets software record a result.
--
-- The rules live here, not in screens (DB-05, DB-07):
--  * a failed record quarantines the item: its status becomes quarantined while it is in
--    a store, and an open quarantine row waits for kit that is out, in transit or missing,
--    so it is quarantined the moment it comes back (a trigger after the movement);
--  * a quarantined item can't be checked out (the movement trigger already refuses it,
--    migration 0006) and the status is changed only by the record trigger: a guard on
--    register.items refuses any other change to or from quarantined (retiring excepted);
--  * only a passed record that is not a pre-use check clears a quarantine; nothing else
--    does (A12);
--  * a record is evidence: never updated or deleted; a correction is a new row pointing at
--    the one it corrects;
--  * a schedule's due date moves only when a passed record is made, forward by the rule's
--    interval from the inspection date; an older record doesn't move it back;
--  * with the setting on, an item whose certificate has expired can't be checked out.

CREATE SCHEMA inspections AUTHORIZATION northkit_owner;
COMMENT ON SCHEMA inspections IS 'Whether kit is safe and in date: inspection schedules, the append-only inspection record, quarantines, certificates and reminders sent (Sprint 4).';
GRANT USAGE ON SCHEMA inspections TO northkit_app;
ALTER DEFAULT PRIVILEGES FOR ROLE northkit_owner IN SCHEMA inspections
  GRANT SELECT, INSERT, UPDATE ON TABLES TO northkit_app;

-- ---------------------------------------------------------------- settings
INSERT INTO core.settings (key, value, description) VALUES
  ('inspections.block_expired_certificate', 'false',
   'When true, an item whose latest certificate has expired can''t be checked out until a current one is recorded against it.');

-- ---------------------------------------------------------------- pre-use checklists
ALTER TABLE register.kind_rules ADD COLUMN checklist text[] NOT NULL DEFAULT '{}'
  CONSTRAINT kind_rules_checklist_size CHECK (cardinality(checklist) <= 20);
COMMENT ON COLUMN register.kind_rules.checklist IS 'For a pre_use rule: the lines of the quick check asked at check-out, one per entry, up to 20. The customer''s own wording.';
UPDATE register.kind_rules r SET checklist = v.lines
  FROM register.kinds k, (VALUES
    ('Power tool', ARRAY['Cable and plug undamaged', 'Guards and handles secure', 'Switch and trigger work', 'No cracks in the casing']),
    ('Lifting gear', ARRAY['No cuts, wear or deformation', 'Markings and safe working load legible', 'Hooks and safety latches work', 'Thorough examination in date']),
    ('Access equipment', ARRAY['Guardrails and toe boards fitted', 'Locking pins and brakes work', 'No damaged or missing parts', 'Ground firm and level']),
    ('Ladder', ARRAY['Stiles straight and undamaged', 'Rungs all present and tight', 'Feet present and not worn', 'No loose rivets or fixings']),
    ('Harness', ARRAY['Webbing free of cuts, burns and fraying', 'Stitching intact', 'Buckles and D-rings undamaged', 'Lanyard and energy absorber intact']),
    ('PAT item', ARRAY['Plug and cable undamaged', 'Casing intact', 'Test label present and in date']),
    ('Test instrument', ARRAY['Leads and probes undamaged', 'Calibration label in date', 'Self-test passes']),
    ('Plant', ARRAY['Walk-round: no leaks or damage', 'Guards and covers fitted', 'Controls and brakes work', 'Lights, horn and beacon work'])
  ) AS v (kind_name, lines)
 WHERE r.kind_id = k.id AND k.name = v.kind_name AND r.rule_type = 'pre_use';

-- ---------------------------------------------------------------- helpers
CREATE FUNCTION inspections.add_interval(d date, v integer, unit text) RETURNS date
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE unit WHEN 'days' THEN d + v ELSE (d + make_interval(months => v))::date END
$$;
COMMENT ON FUNCTION inspections.add_interval(date, integer, text) IS 'A date plus a rule''s interval (days or months).';

-- ---------------------------------------------------------------- schedules
-- One per item per rule of its kind (pre-use rules excepted: they are a check at check-out,
-- not a date). Kept in step with the kind's rules by triggers; the due date is the last
-- passed record plus the interval, or until there is one, the purchase date (or the day the
-- item was registered) plus the interval, marked as assumed.
CREATE TABLE inspections.schedules (
  id                uuid PRIMARY KEY DEFAULT public.uuid_v7(),
  site_id           uuid NOT NULL REFERENCES core.sites (id),
  item_id           uuid NOT NULL,
  rule_id           uuid REFERENCES register.kind_rules (id) ON DELETE SET NULL,
  rule_type         text NOT NULL CHECK (rule_type IN ('loler', 'puwer', 'pat', 'calibration', 'other')),
  title             text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 100),
  interval_value    integer NOT NULL CHECK (interval_value BETWEEN 1 AND 1200),
  interval_unit     text NOT NULL CHECK (interval_unit IN ('days', 'months')),
  required          boolean NOT NULL DEFAULT false,
  due_on            date NOT NULL,
  basis             text NOT NULL DEFAULT 'registered' CHECK (basis IN ('record', 'purchase', 'registered')),
  last_record_id    uuid,
  last_inspected_on date,
  active            boolean NOT NULL DEFAULT true,
  created_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid REFERENCES core.users (id),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  updated_by        uuid REFERENCES core.users (id),
  row_version       integer NOT NULL DEFAULT 1 CHECK (row_version > 0),
  UNIQUE (site_id, id),
  UNIQUE (item_id, rule_id),
  FOREIGN KEY (site_id, item_id) REFERENCES register.items (site_id, id) ON UPDATE CASCADE
);
SELECT public.apply_standard_columns('inspections.schedules');
SELECT audit.track('inspections.schedules');
SELECT public.enable_site_isolation('inspections.schedules');
CREATE INDEX schedules_due ON inspections.schedules (site_id, due_on) WHERE active;
CREATE INDEX schedules_item ON inspections.schedules (item_id);
COMMENT ON TABLE inspections.schedules IS 'When each item''s next inspection of each kind falls due: one row per item per rule of its kind (pre-use rules excepted). Built and kept in step by triggers; the due date moves only when a passed record is made.';
COMMENT ON COLUMN inspections.schedules.site_id IS 'The item''s depot (row-level security key, DB-06); follows the item when it is transferred.';
COMMENT ON COLUMN inspections.schedules.item_id IS 'The item.';
COMMENT ON COLUMN inspections.schedules.rule_id IS 'The kind rule this schedule comes from; null once the rule is removed (the schedule is then inactive).';
COMMENT ON COLUMN inspections.schedules.rule_type IS 'loler (thorough examination), puwer (inspection), pat, calibration or other; copied from the rule.';
COMMENT ON COLUMN inspections.schedules.title IS 'What the inspection is called on screens, copied from the rule.';
COMMENT ON COLUMN inspections.schedules.interval_value IS 'How many days or months between occurrences, copied from the rule.';
COMMENT ON COLUMN inspections.schedules.interval_unit IS 'days or months.';
COMMENT ON COLUMN inspections.schedules.required IS 'True if the customer treats the rule as required for this kind.';
COMMENT ON COLUMN inspections.schedules.due_on IS 'The date the next inspection falls due, in the depot''s calendar.';
COMMENT ON COLUMN inspections.schedules.basis IS 'What the due date is counted from: record (the last passed inspection), purchase (the purchase date, assumed) or registered (the day the item was registered, assumed).';
COMMENT ON COLUMN inspections.schedules.last_record_id IS 'The passed record the due date is counted from (inspections.records.id; no foreign key, the records table is partitioned).';
COMMENT ON COLUMN inspections.schedules.last_inspected_on IS 'The date of that record.';
COMMENT ON COLUMN inspections.schedules.active IS 'False once the rule is removed or the item retired; kept for history.';

-- ---------------------------------------------------------------- records
-- The evidence. Partitioned by the month it was recorded (DB-08), like movements; the
-- inspection date itself may be long past (a certificate from last year being entered).
CREATE TABLE inspections.records (
  id                 uuid NOT NULL DEFAULT public.uuid_v7(),
  site_id            uuid NOT NULL REFERENCES core.sites (id),
  item_id            uuid NOT NULL REFERENCES register.items (id),
  schedule_id        uuid REFERENCES inspections.schedules (id),
  rule_type          text NOT NULL CHECK (rule_type IN ('loler', 'puwer', 'pat', 'calibration', 'pre_use', 'other')),
  title              text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 100),
  result             text NOT NULL CHECK (result IN ('passed', 'failed')),
  inspected_on       date NOT NULL,
  inspector_user_id  uuid REFERENCES core.users (id),
  inspector_name     text CHECK (length(btrim(inspector_name)) BETWEEN 1 AND 100),
  inspector_company  text CHECK (length(inspector_company) <= 100),
  notes              text CHECK (length(notes) <= 2000),
  defect_notes       text CHECK (length(defect_notes) <= 2000),
  checklist          jsonb,
  movement_id        uuid,
  corrects_record_id uuid,
  item_status_before text NOT NULL DEFAULT 'available'
                     CHECK (item_status_before IN ('available', 'out', 'in_transit', 'quarantined', 'missing', 'retired')),
  created_at         timestamptz NOT NULL DEFAULT now(),
  created_by         uuid REFERENCES core.users (id),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  updated_by         uuid REFERENCES core.users (id),
  row_version        integer NOT NULL DEFAULT 1 CHECK (row_version > 0),
  PRIMARY KEY (id, created_at),
  CONSTRAINT records_named_inspector CHECK (inspector_user_id IS NOT NULL OR inspector_name IS NOT NULL),
  CONSTRAINT records_one_inspector CHECK (inspector_user_id IS NULL OR inspector_name IS NULL),
  CONSTRAINT records_failed_says_why CHECK (result = 'passed' OR length(btrim(coalesce(defect_notes, ''))) > 0),
  CONSTRAINT records_pre_use_has_checklist CHECK (rule_type <> 'pre_use' OR (checklist IS NOT NULL AND jsonb_typeof(checklist) = 'array')),
  CONSTRAINT records_checklist_is_list CHECK (checklist IS NULL OR jsonb_typeof(checklist) = 'array')
) PARTITION BY RANGE (created_at);
SELECT public.apply_standard_columns('inspections.records');
SELECT audit.track('inspections.records');
CREATE INDEX records_item ON inspections.records (item_id, inspected_on DESC);
CREATE INDEX records_site_time ON inspections.records (site_id, inspected_on DESC);
CREATE INDEX records_id ON inspections.records (id);
COMMENT ON TABLE inspections.records IS 'Evidence: every inspection, examination, test and pre-use check recorded, with its result and who inspected. Never updated or deleted (DB-04); a correction is a new row that points at the one it corrects. Recorded by a signed-in person; the result is theirs or the named competent person''s, never NorthKit''s.';
COMMENT ON COLUMN inspections.records.id IS 'Record id, a UUIDv7; a phone supplies its own so a replay is recognised and applied once. With created_at forms the primary key.';
COMMENT ON COLUMN inspections.records.site_id IS 'The item''s depot when it was recorded (row-level security key, DB-06).';
COMMENT ON COLUMN inspections.records.item_id IS 'The item inspected. A plain foreign key, because an item''s depot can change later; the trigger checks the depot matches at the time.';
COMMENT ON COLUMN inspections.records.schedule_id IS 'The schedule it answers, if any; null for a pre-use check or an inspection outside the schedule.';
COMMENT ON COLUMN inspections.records.rule_type IS 'loler, puwer, pat, calibration, pre_use or other.';
COMMENT ON COLUMN inspections.records.title IS 'What the inspection is called, as on the schedule or the rule.';
COMMENT ON COLUMN inspections.records.result IS 'passed or failed, as the inspector found it.';
COMMENT ON COLUMN inspections.records.inspected_on IS 'The date of the inspection, in the depot''s calendar. Not in the future.';
COMMENT ON COLUMN inspections.records.inspector_user_id IS '[personal] The signed-in person who inspected, when it was one of the organisation''s own people.';
COMMENT ON COLUMN inspections.records.inspector_name IS '[personal] The external competent person''s name, when the inspection was theirs.';
COMMENT ON COLUMN inspections.records.inspector_company IS 'The external competent person''s company.';
COMMENT ON COLUMN inspections.records.notes IS 'What was found or done.';
COMMENT ON COLUMN inspections.records.defect_notes IS 'For a failed result: the defect, in the inspector''s words. Required.';
COMMENT ON COLUMN inspections.records.checklist IS 'For a pre-use check: the lines asked and the answer to each, as [{"line": "...", "ok": true}].';
COMMENT ON COLUMN inspections.records.movement_id IS 'For a pre-use check made at check-out: the check-out it belonged to (movements.movements.id), once made.';
COMMENT ON COLUMN inspections.records.corrects_record_id IS 'When this record corrects an earlier one: that record''s id. The earlier record stays.';
COMMENT ON COLUMN inspections.records.item_status_before IS 'The item''s status when the record was made; filled in by the trigger, never typed.';
COMMENT ON COLUMN inspections.records.created_at IS 'When it was recorded (UTC). Also the partition key.';

REVOKE UPDATE, DELETE, TRUNCATE ON inspections.records FROM northkit_app;
CREATE FUNCTION inspections.refuse_record_change() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'An inspection record can''t be changed or deleted: record a correction.'
    USING ERRCODE = 'insufficient_privilege';
END
$$;
COMMENT ON FUNCTION inspections.refuse_record_change() IS 'Trigger that blocks UPDATE and DELETE on inspection records: they are evidence, corrected only by a new row.';
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON inspections.records
  FOR EACH ROW EXECUTE FUNCTION inspections.refuse_record_change();

CREATE FUNCTION inspections.ensure_partitions(months_back integer DEFAULT 6, months_ahead integer DEFAULT 3)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  month_start date := date_trunc('month', now() AT TIME ZONE 'UTC')::date;
  part_start date;
  part_name text;
  created integer := 0;
BEGIN
  IF months_back < 0 OR months_back > 120 OR months_ahead < 0 OR months_ahead > 24 THEN
    RAISE EXCEPTION 'months_back must be 0 to 120 and months_ahead 0 to 24';
  END IF;
  FOR i IN -months_back..months_ahead LOOP
    part_start := (month_start + make_interval(months => i))::date;
    part_name := format('records_y%sm%s', to_char(part_start, 'YYYY'), to_char(part_start, 'MM'));
    CONTINUE WHEN to_regclass(format('inspections.%I', part_name)) IS NOT NULL;
    EXECUTE format(
      'CREATE TABLE inspections.%I PARTITION OF inspections.records FOR VALUES FROM (%L) TO (%L)',
      part_name,
      (part_start::timestamp AT TIME ZONE 'UTC'),
      ((part_start + interval '1 month')::timestamp AT TIME ZONE 'UTC'));
    EXECUTE format('REVOKE ALL ON inspections.%I FROM northkit_app, northkit_readonly', part_name);
    PERFORM public.enable_site_isolation(format('inspections.%I', part_name)::regclass);
    EXECUTE format('COMMENT ON TABLE inspections.%I IS %L', part_name,
      format('Inspection records made in %s (partition of inspections.records).', to_char(part_start, 'FMMonth YYYY')));
    created := created + 1;
  END LOOP;
  RETURN created;
END
$$;
ALTER FUNCTION inspections.ensure_partitions(integer, integer) OWNER TO northkit_owner;
REVOKE EXECUTE ON FUNCTION inspections.ensure_partitions(integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION inspections.ensure_partitions(integer, integer) TO northkit_app;
COMMENT ON FUNCTION inspections.ensure_partitions(integer, integer) IS 'Creates missing monthly partitions of inspection records from months_back months ago to months_ahead months ahead; returns how many it made. Run daily by the worker.';
SELECT inspections.ensure_partitions(6, 3);
SELECT public.enable_site_isolation('inspections.records');

-- ---------------------------------------------------------------- quarantines
-- One open row per item while a defect stands. Opened and cleared only by the record
-- trigger (a direct insert or update is refused).
CREATE TABLE inspections.quarantines (
  id                   uuid PRIMARY KEY DEFAULT public.uuid_v7(),
  site_id              uuid NOT NULL REFERENCES core.sites (id),
  item_id              uuid NOT NULL,
  opened_by_record_id  uuid NOT NULL,
  opened_at            timestamptz NOT NULL DEFAULT now(),
  defect_notes         text NOT NULL CHECK (length(btrim(defect_notes)) BETWEEN 1 AND 2000),
  cleared_by_record_id uuid,
  cleared_at           timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  created_by           uuid REFERENCES core.users (id),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  updated_by           uuid REFERENCES core.users (id),
  row_version          integer NOT NULL DEFAULT 1 CHECK (row_version > 0),
  UNIQUE (site_id, id),
  FOREIGN KEY (site_id, item_id) REFERENCES register.items (site_id, id) ON UPDATE CASCADE,
  CONSTRAINT quarantines_cleared_together CHECK ((cleared_by_record_id IS NULL) = (cleared_at IS NULL))
);
SELECT public.apply_standard_columns('inspections.quarantines');
SELECT audit.track('inspections.quarantines');
SELECT public.enable_site_isolation('inspections.quarantines');
CREATE UNIQUE INDEX quarantines_one_open ON inspections.quarantines (item_id) WHERE cleared_at IS NULL;
CREATE INDEX quarantines_open_site ON inspections.quarantines (site_id, opened_at DESC) WHERE cleared_at IS NULL;
REVOKE DELETE, TRUNCATE ON inspections.quarantines FROM northkit_app;
COMMENT ON TABLE inspections.quarantines IS 'Each time an item was quarantined by a defect and, once a passed inspection is recorded, cleared. One open row per item. Opened and cleared only by the inspection record trigger, so the register and the record can''t disagree.';
COMMENT ON COLUMN inspections.quarantines.site_id IS 'The item''s depot (row-level security key, DB-06); follows the item when it is transferred.';
COMMENT ON COLUMN inspections.quarantines.item_id IS 'The item.';
COMMENT ON COLUMN inspections.quarantines.opened_by_record_id IS 'The failed record that opened it (inspections.records.id).';
COMMENT ON COLUMN inspections.quarantines.opened_at IS 'When it was opened (UTC).';
COMMENT ON COLUMN inspections.quarantines.defect_notes IS 'The defect, copied from the record, so the list can show why.';
COMMENT ON COLUMN inspections.quarantines.cleared_by_record_id IS 'The passed record that cleared it (inspections.records.id); null while it stands.';
COMMENT ON COLUMN inspections.quarantines.cleared_at IS 'When it was cleared (UTC); null while it stands.';

CREATE FUNCTION inspections.guard_quarantine() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'A quarantine is opened by recording a defect and cleared by recording a passed inspection.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'quarantines_by_record';
  END IF;
  IF TG_OP = 'UPDATE' AND (OLD.cleared_at IS NOT NULL
     OR NEW.item_id <> OLD.item_id OR NEW.opened_by_record_id <> OLD.opened_by_record_id
     OR NEW.opened_at <> OLD.opened_at OR NEW.defect_notes <> OLD.defect_notes) THEN
    RAISE EXCEPTION 'A quarantine record can''t be changed once cleared.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'quarantines_append_only';
  END IF;
  RETURN NEW;
END
$$;
COMMENT ON FUNCTION inspections.guard_quarantine() IS 'Trigger: a quarantine row is made and cleared only from inside the inspection record trigger, and never changed after.';
CREATE TRIGGER guard_quarantine BEFORE INSERT OR UPDATE ON inspections.quarantines
  FOR EACH ROW EXECUTE FUNCTION inspections.guard_quarantine();

-- ---------------------------------------------------------------- certificates
CREATE TABLE inspections.certificates (
  id             uuid PRIMARY KEY DEFAULT public.uuid_v7(),
  site_id        uuid NOT NULL REFERENCES core.sites (id),
  item_id        uuid NOT NULL,
  record_id      uuid,
  title          text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 100),
  issuer         text CHECK (length(issuer) <= 100),
  reference      text CHECK (length(reference) <= 100),
  issued_on      date NOT NULL,
  expires_on     date,
  content_type   text NOT NULL CHECK (content_type IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  byte_size      integer NOT NULL CHECK (byte_size BETWEEN 1 AND 20971520),
  sha256         text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  storage_key    text NOT NULL UNIQUE CHECK (length(storage_key) BETWEEN 1 AND 200),
  replaced_by_id uuid REFERENCES inspections.certificates (id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  created_by     uuid REFERENCES core.users (id),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  updated_by     uuid REFERENCES core.users (id),
  row_version    integer NOT NULL DEFAULT 1 CHECK (row_version > 0),
  UNIQUE (site_id, id),
  FOREIGN KEY (site_id, item_id) REFERENCES register.items (site_id, id) ON UPDATE CASCADE,
  CONSTRAINT certificates_expiry_after_issue CHECK (expires_on IS NULL OR expires_on >= issued_on)
);
SELECT public.apply_standard_columns('inspections.certificates');
SELECT audit.track('inspections.certificates');
SELECT public.enable_site_isolation('inspections.certificates');
CREATE INDEX certificates_item ON inspections.certificates (item_id, issued_on DESC);
CREATE INDEX certificates_expiry ON inspections.certificates (site_id, expires_on) WHERE replaced_by_id IS NULL AND expires_on IS NOT NULL;
REVOKE DELETE, TRUNCATE ON inspections.certificates FROM northkit_app;
COMMENT ON TABLE inspections.certificates IS 'Certificates and reports kept against an item (a competent person''s report, a test certificate, a calibration certificate): the file on the files volume and its dates. Kept as evidence; a newer one marks the old as replaced rather than removing it.';
COMMENT ON COLUMN inspections.certificates.site_id IS 'The item''s depot (row-level security key, DB-06); follows the item when it is transferred.';
COMMENT ON COLUMN inspections.certificates.item_id IS 'The item it belongs to.';
COMMENT ON COLUMN inspections.certificates.record_id IS 'The inspection record it was attached to, if any (inspections.records.id).';
COMMENT ON COLUMN inspections.certificates.title IS 'What it is, for example "Thorough examination report".';
COMMENT ON COLUMN inspections.certificates.issuer IS 'Who issued it: the competent person''s company or the test house.';
COMMENT ON COLUMN inspections.certificates.reference IS 'The issuer''s reference or certificate number.';
COMMENT ON COLUMN inspections.certificates.issued_on IS 'The date on the certificate.';
COMMENT ON COLUMN inspections.certificates.expires_on IS 'When it runs out, if it does. After this date the item shows "certificate out of date".';
COMMENT ON COLUMN inspections.certificates.content_type IS 'application/pdf, image/jpeg, image/png or image/webp, as sniffed from the bytes.';
COMMENT ON COLUMN inspections.certificates.byte_size IS 'Size of the stored file in bytes (at most 20 MB).';
COMMENT ON COLUMN inspections.certificates.sha256 IS 'SHA-256 of the stored bytes, hex.';
COMMENT ON COLUMN inspections.certificates.storage_key IS 'Where the file is on the files volume (certificates/<item>/<id>.<ext>).';
COMMENT ON COLUMN inspections.certificates.replaced_by_id IS 'The newer certificate that superseded this one; null while it is current.';

CREATE FUNCTION inspections.guard_certificate() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.replaced_by_id IS NOT NULL OR NEW.replaced_by_id IS NULL
     OR (to_jsonb(NEW) - 'replaced_by_id' - 'updated_at' - 'updated_by' - 'row_version')
        <> (to_jsonb(OLD) - 'replaced_by_id' - 'updated_at' - 'updated_by' - 'row_version') THEN
    RAISE EXCEPTION 'A certificate is evidence: add the new one, which marks this one as replaced.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'certificates_append_only';
  END IF;
  RETURN NEW;
END
$$;
COMMENT ON FUNCTION inspections.guard_certificate() IS 'Trigger: the only change allowed to a certificate is marking it replaced, once.';
CREATE TRIGGER guard_certificate BEFORE UPDATE ON inspections.certificates
  FOR EACH ROW EXECUTE FUNCTION inspections.guard_certificate();

-- ---------------------------------------------------------------- reminders sent
-- The worker's reminders run has no signed-in person and no depot of its own, so it needs the
-- list of every live depot to set its scope. Only the ids: nothing else about a depot leaks
-- past row-level security through this.
CREATE FUNCTION core.all_site_ids() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(array_agg(id ORDER BY code), '{}'::uuid[]) FROM core.sites WHERE archived_at IS NULL
$$;
ALTER FUNCTION core.all_site_ids() OWNER TO northkit_owner;
REVOKE EXECUTE ON FUNCTION core.all_site_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.all_site_ids() TO northkit_app;
COMMENT ON FUNCTION core.all_site_ids() IS 'Ids of every live depot, for the worker''s daily reminders run (IN-4), which acts for no one person. Ids only.';

CREATE TABLE inspections.reminders (
  id          uuid PRIMARY KEY DEFAULT public.uuid_v7(),
  site_id     uuid NOT NULL REFERENCES core.sites (id),
  subject     text NOT NULL CHECK (subject IN ('inspection', 'certificate', 'overdue_return')),
  subject_id  uuid NOT NULL,
  due_on      date NOT NULL,
  days_before integer NOT NULL CHECK (days_before BETWEEN -3650 AND 365),
  channel     text NOT NULL CHECK (channel IN ('email')),
  to_user_id  uuid NOT NULL REFERENCES core.users (id),
  sent_at     timestamptz NOT NULL DEFAULT now(),
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  uuid REFERENCES core.users (id),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  uuid REFERENCES core.users (id),
  row_version integer NOT NULL DEFAULT 1 CHECK (row_version > 0),
  UNIQUE (subject, subject_id, due_on, days_before, channel, to_user_id)
);
SELECT public.apply_standard_columns('inspections.reminders');
SELECT audit.track('inspections.reminders');
SELECT public.enable_site_isolation('inspections.reminders');
REVOKE UPDATE, DELETE, TRUNCATE ON inspections.reminders FROM northkit_app;
COMMENT ON TABLE inspections.reminders IS 'Reminders sent: which person was told about which due date, how many days before, by which channel. The unique key is what makes a reminder go once. Written by the worker''s daily job.';
COMMENT ON COLUMN inspections.reminders.site_id IS 'The depot the subject belongs to (row-level security key, DB-06).';
COMMENT ON COLUMN inspections.reminders.subject IS 'inspection (a schedule), certificate (its expiry) or overdue_return (an item out past its due-back date).';
COMMENT ON COLUMN inspections.reminders.subject_id IS 'The schedule, certificate or item the reminder was about.';
COMMENT ON COLUMN inspections.reminders.due_on IS 'The due date the reminder was about.';
COMMENT ON COLUMN inspections.reminders.days_before IS 'How many days before the due date it went (negative once overdue).';
COMMENT ON COLUMN inspections.reminders.channel IS 'email (the customer''s own mail server).';
COMMENT ON COLUMN inspections.reminders.to_user_id IS '[personal] Who it went to.';
COMMENT ON COLUMN inspections.reminders.sent_at IS 'When it was sent (UTC).';

-- ---------------------------------------------------------------- the quarantine guard on items
-- 0006's guard covers out, in transit and missing. Quarantine is entered and left only by
-- the record trigger (nested, so pg_trigger_depth() is 2 there); retiring is still allowed.
CREATE FUNCTION register.guard_item_quarantine() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF pg_trigger_depth() < 2 AND NEW.status IS DISTINCT FROM OLD.status
     AND (NEW.status = 'quarantined' OR (OLD.status = 'quarantined' AND NEW.status <> 'retired')) THEN
    RAISE EXCEPTION 'An item is quarantined by recording a defect and cleared by recording a passed inspection.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'items_quarantine_by_record';
  END IF;
  RETURN NEW;
END
$$;
COMMENT ON FUNCTION register.guard_item_quarantine() IS 'Trigger: refuses a direct change of an item''s status to or from quarantined (retiring excepted). Only the inspection record trigger may make it, so a defect can''t be cleared without a passed inspection recorded by a person (A12).';
CREATE TRIGGER guard_item_quarantine BEFORE UPDATE OF status ON register.items
  FOR EACH ROW EXECUTE FUNCTION register.guard_item_quarantine();

-- ---------------------------------------------------------------- the record trigger
CREATE FUNCTION inspections.apply_record() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  it register.items%ROWTYPE;
  sch inspections.schedules%ROWTYPE;
  q inspections.quarantines%ROWTYPE;
  zone text;
  today date;
BEGIN
  -- Recorded by a signed-in person, never by software with no one behind it. The owner and
  -- the superuser (migrations, seeding, repair) are trusted, as for movements.
  IF session_user = 'northkit_app' AND public.current_user_id() IS NULL THEN
    RAISE EXCEPTION 'An inspection is recorded by a signed-in person.'
      USING ERRCODE = 'insufficient_privilege', CONSTRAINT = 'records_by_a_person';
  END IF;
  IF session_user = 'northkit_app' AND NOT (NEW.site_id = ANY (public.current_site_ids())) THEN
    RAISE EXCEPTION 'You can''t record inspections at that depot.' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO it FROM register.items WHERE id = NEW.item_id FOR UPDATE;
  IF NOT FOUND OR it.site_id <> NEW.site_id THEN
    RAISE EXCEPTION 'Item not found.' USING ERRCODE = 'no_data_found';
  END IF;
  IF it.status = 'retired' THEN
    RAISE EXCEPTION '% is retired: there is nothing to inspect.', it.asset_number
      USING ERRCODE = 'check_violation', CONSTRAINT = 'records_item_retired';
  END IF;
  zone := coalesce((SELECT time_zone FROM core.sites WHERE id = NEW.site_id), 'UTC');
  today := (now() AT TIME ZONE zone)::date;
  IF NEW.inspected_on > today THEN
    RAISE EXCEPTION 'The inspection date can''t be in the future.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'records_not_future';
  END IF;
  IF NEW.schedule_id IS NOT NULL THEN
    SELECT * INTO sch FROM inspections.schedules WHERE id = NEW.schedule_id;
    IF NOT FOUND OR sch.item_id <> it.id THEN
      RAISE EXCEPTION 'That schedule isn''t this item''s.' USING ERRCODE = 'check_violation', CONSTRAINT = 'records_schedule_item';
    END IF;
    IF NEW.rule_type = 'pre_use' THEN
      RAISE EXCEPTION 'A pre-use check has no schedule.' USING ERRCODE = 'check_violation', CONSTRAINT = 'records_pre_use_unscheduled';
    END IF;
  END IF;
  IF NEW.corrects_record_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM inspections.records r WHERE r.id = NEW.corrects_record_id AND r.item_id = it.id) THEN
    RAISE EXCEPTION 'The record being corrected isn''t this item''s.' USING ERRCODE = 'check_violation', CONSTRAINT = 'records_corrects_item';
  END IF;
  NEW.item_status_before := it.status;
  -- Checked here, before the quarantine row is made (a BEFORE trigger runs ahead of the table's own CHECKs).
  IF NEW.result = 'failed' AND length(btrim(coalesce(NEW.defect_notes, ''))) = 0 THEN
    RAISE EXCEPTION 'Say what the defect is.' USING ERRCODE = 'check_violation', CONSTRAINT = 'records_failed_says_why';
  END IF;

  SELECT * INTO q FROM inspections.quarantines WHERE item_id = it.id AND cleared_at IS NULL;

  IF NEW.result = 'failed' THEN
    IF NOT FOUND THEN
      INSERT INTO inspections.quarantines (site_id, item_id, opened_by_record_id, opened_at, defect_notes)
        VALUES (it.site_id, it.id, NEW.id, now(), NEW.defect_notes);
    END IF;
    -- In a store it is quarantined now; kit that is out, in transit or missing is
    -- quarantined the moment it comes back (inspections.after_movement).
    IF it.status = 'available' THEN
      UPDATE register.items SET status = 'quarantined' WHERE id = it.id;
    END IF;
  ELSIF NEW.rule_type <> 'pre_use' THEN
    -- A passed inspection, by a named person, clears a quarantine. A pre-use check never does.
    IF FOUND THEN
      UPDATE inspections.quarantines SET cleared_by_record_id = NEW.id, cleared_at = now() WHERE id = q.id;
      IF it.status = 'quarantined' THEN
        UPDATE register.items SET status = 'available' WHERE id = it.id;
      END IF;
    END IF;
    IF NEW.schedule_id IS NOT NULL AND NEW.inspected_on >= coalesce(sch.last_inspected_on, DATE '0001-01-01') THEN
      UPDATE inspections.schedules
         SET due_on = inspections.add_interval(NEW.inspected_on, interval_value, interval_unit),
             basis = 'record', last_record_id = NEW.id, last_inspected_on = NEW.inspected_on
       WHERE id = sch.id;
    END IF;
  END IF;
  RETURN NEW;
END
$$;
ALTER FUNCTION inspections.apply_record() OWNER TO northkit_owner;
COMMENT ON FUNCTION inspections.apply_record() IS 'Trigger on inspection records: checks the depot scope and the item; a failed result opens a quarantine and, for kit in a store, sets the item quarantined; a passed result (not a pre-use check) clears the quarantine, by a named person, and moves the schedule''s due date forward. Owner-run so the item and the quarantine row can be changed from here and nowhere else.';
CREATE TRIGGER apply_record BEFORE INSERT ON inspections.records
  FOR EACH ROW EXECUTE FUNCTION inspections.apply_record();

-- Kit that comes back with a defect standing against it is quarantined on arrival.
CREATE FUNCTION inspections.after_movement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.to_status = 'available'
     AND EXISTS (SELECT 1 FROM inspections.quarantines q WHERE q.item_id = NEW.item_id AND q.cleared_at IS NULL) THEN
    UPDATE register.items SET status = 'quarantined' WHERE id = NEW.item_id AND status = 'available';
  END IF;
  RETURN NULL;
END
$$;
ALTER FUNCTION inspections.after_movement() OWNER TO northkit_owner;
COMMENT ON FUNCTION inspections.after_movement() IS 'Trigger after a movement: an item that becomes available (checked in, received, found) while a defect stands against it is quarantined at once.';
CREATE TRIGGER quarantine_on_return AFTER INSERT ON movements.movements
  FOR EACH ROW EXECUTE FUNCTION inspections.after_movement();

-- With the setting on, an expired certificate blocks a check-out. Named to run before
-- apply_movement (triggers fire in name order).
CREATE FUNCTION inspections.guard_issue() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  cert inspections.certificates%ROWTYPE;
  zone text;
BEGIN
  IF NEW.movement_type <> 'check_out' OR current_setting('northkit.cascade', true) = 'on' THEN
    RETURN NEW;
  END IF;
  IF coalesce((SELECT value = 'true'::jsonb FROM core.settings WHERE key = 'inspections.block_expired_certificate'), false) THEN
    zone := coalesce((SELECT time_zone FROM core.sites WHERE id = NEW.site_id), 'UTC');
    SELECT c.* INTO cert FROM inspections.certificates c
     WHERE c.item_id = NEW.item_id AND c.replaced_by_id IS NULL AND c.expires_on IS NOT NULL
       AND c.expires_on < (NEW.occurred_at AT TIME ZONE zone)::date
     ORDER BY c.expires_on LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION '% can''t be checked out: its % expired on %. Record the current one first.',
        (SELECT asset_number FROM register.items WHERE id = NEW.item_id), cert.title, to_char(cert.expires_on, 'DD Mon YYYY')
        USING ERRCODE = 'check_violation', CONSTRAINT = 'movements_certificate_expired';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
ALTER FUNCTION inspections.guard_issue() OWNER TO northkit_owner;
COMMENT ON FUNCTION inspections.guard_issue() IS 'Trigger before a check-out: with inspections.block_expired_certificate on, refuses an item whose current certificate has expired, and says which and when.';
CREATE TRIGGER a_guard_issue BEFORE INSERT ON movements.movements
  FOR EACH ROW EXECUTE FUNCTION inspections.guard_issue();

-- ---------------------------------------------------------------- building schedules
CREATE FUNCTION inspections.sync_item_schedules(p_item_id uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  it register.items%ROWTYPE;
  r register.kind_rules%ROWTYPE;
  changed integer := 0;
  start_on date;
  start_basis text;
BEGIN
  SELECT * INTO it FROM register.items WHERE id = p_item_id;
  IF NOT FOUND THEN RETURN 0; END IF;
  IF it.status = 'retired' THEN
    UPDATE inspections.schedules SET active = false WHERE item_id = it.id AND active;
    GET DIAGNOSTICS changed = ROW_COUNT;
    RETURN changed;
  END IF;
  start_on := coalesce(it.purchase_date, (it.created_at AT TIME ZONE 'UTC')::date);
  start_basis := CASE WHEN it.purchase_date IS NOT NULL THEN 'purchase' ELSE 'registered' END;
  FOR r IN SELECT * FROM register.kind_rules WHERE kind_id = it.kind_id AND rule_type <> 'pre_use' LOOP
    INSERT INTO inspections.schedules
      (site_id, item_id, rule_id, rule_type, title, interval_value, interval_unit, required, due_on, basis)
    VALUES (it.site_id, it.id, r.id, r.rule_type, r.title, r.interval_value, r.interval_unit, r.required,
            inspections.add_interval(start_on, r.interval_value, r.interval_unit), start_basis)
    ON CONFLICT (item_id, rule_id) DO UPDATE
      SET rule_type = EXCLUDED.rule_type, title = EXCLUDED.title, required = EXCLUDED.required,
          interval_value = EXCLUDED.interval_value, interval_unit = EXCLUDED.interval_unit, active = true,
          due_on = CASE WHEN inspections.schedules.basis = 'record'
                        THEN inspections.add_interval(inspections.schedules.last_inspected_on, EXCLUDED.interval_value, EXCLUDED.interval_unit)
                        ELSE EXCLUDED.due_on END,
          basis = CASE WHEN inspections.schedules.basis = 'record' THEN 'record' ELSE EXCLUDED.basis END
      WHERE inspections.schedules.rule_type <> EXCLUDED.rule_type OR inspections.schedules.title <> EXCLUDED.title
         OR inspections.schedules.required <> EXCLUDED.required OR NOT inspections.schedules.active
         OR inspections.schedules.interval_value <> EXCLUDED.interval_value
         OR inspections.schedules.interval_unit <> EXCLUDED.interval_unit
         OR (inspections.schedules.basis <> 'record' AND inspections.schedules.due_on <> EXCLUDED.due_on);
    changed := changed + 1;
  END LOOP;
  UPDATE inspections.schedules s SET active = false
   WHERE s.item_id = it.id AND s.active
     AND (s.rule_id IS NULL OR NOT EXISTS (SELECT 1 FROM register.kind_rules kr WHERE kr.id = s.rule_id AND kr.kind_id = it.kind_id));
  RETURN changed;
END
$$;
ALTER FUNCTION inspections.sync_item_schedules(uuid) OWNER TO northkit_owner;
REVOKE EXECUTE ON FUNCTION inspections.sync_item_schedules(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION inspections.sync_item_schedules(uuid) TO northkit_app;
COMMENT ON FUNCTION inspections.sync_item_schedules(uuid) IS 'Makes or refreshes an item''s schedules from its kind''s rules (pre-use rules excepted) and deactivates the ones whose rule is gone; a retired item''s are all deactivated. Called by triggers on items and kind rules.';

CREATE FUNCTION inspections.sync_item_trigger() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM inspections.sync_item_schedules(NEW.id);
  RETURN NULL;
END
$$;
COMMENT ON FUNCTION inspections.sync_item_trigger() IS 'Trigger after an item is registered or its kind, status or purchase date changes: its schedules follow.';
CREATE TRIGGER sync_schedules AFTER INSERT OR UPDATE OF kind_id, status, purchase_date, site_id ON register.items
  FOR EACH ROW EXECUTE FUNCTION inspections.sync_item_trigger();

CREATE FUNCTION inspections.sync_rule_trigger() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  k uuid := coalesce(NEW.kind_id, OLD.kind_id);
BEGIN
  PERFORM inspections.sync_item_schedules(i.id) FROM register.items i WHERE i.kind_id = k AND i.status <> 'retired';
  RETURN NULL;
END
$$;
COMMENT ON FUNCTION inspections.sync_rule_trigger() IS 'Trigger after a kind''s rule is added, changed or removed: every item of the kind has its schedules refreshed.';
CREATE TRIGGER sync_schedules AFTER INSERT OR UPDATE OR DELETE ON register.kind_rules
  FOR EACH ROW EXECUTE FUNCTION inspections.sync_rule_trigger();

-- Items already on the register get their schedules now.
SELECT count(inspections.sync_item_schedules(id)) FROM register.items WHERE status <> 'retired';

-- ---------------------------------------------------------------- reporting
CREATE VIEW reporting.inspection_schedules AS
  SELECT sc.id AS schedule_id, s.code AS site_code, i.asset_number, k.name AS kind_name, sc.rule_type, sc.title,
         sc.interval_value, sc.interval_unit, sc.required, sc.due_on, sc.basis, sc.last_inspected_on, sc.active
    FROM inspections.schedules sc
    JOIN core.sites s ON s.id = sc.site_id
    JOIN register.items i ON i.id = sc.item_id
    JOIN register.kinds k ON k.id = i.kind_id;
COMMENT ON VIEW reporting.inspection_schedules IS 'When each item''s next inspection of each kind falls due, for Power BI and Excel.';
COMMENT ON COLUMN reporting.inspection_schedules.schedule_id IS 'Schedule id.';
COMMENT ON COLUMN reporting.inspection_schedules.site_code IS 'The item''s depot.';
COMMENT ON COLUMN reporting.inspection_schedules.asset_number IS 'The item''s asset number.';
COMMENT ON COLUMN reporting.inspection_schedules.kind_name IS 'The item''s kind.';
COMMENT ON COLUMN reporting.inspection_schedules.rule_type IS 'loler, puwer, pat, calibration or other.';
COMMENT ON COLUMN reporting.inspection_schedules.title IS 'What the inspection is called.';
COMMENT ON COLUMN reporting.inspection_schedules.interval_value IS 'How many days or months between occurrences.';
COMMENT ON COLUMN reporting.inspection_schedules.interval_unit IS 'days or months.';
COMMENT ON COLUMN reporting.inspection_schedules.required IS 'Whether the customer treats it as required.';
COMMENT ON COLUMN reporting.inspection_schedules.due_on IS 'The next due date.';
COMMENT ON COLUMN reporting.inspection_schedules.basis IS 'record, purchase or registered: what the due date is counted from.';
COMMENT ON COLUMN reporting.inspection_schedules.last_inspected_on IS 'The date of the last passed inspection, if any.';
COMMENT ON COLUMN reporting.inspection_schedules.active IS 'False once the rule is removed or the item retired.';

CREATE VIEW reporting.inspections AS
  SELECT r.id AS record_id, s.code AS site_code, i.asset_number, r.rule_type, r.title, r.result, r.inspected_on,
         r.inspector_user_id, r.inspector_name, r.inspector_company, r.notes, r.defect_notes,
         r.corrects_record_id, r.created_at AS recorded_at, r.created_by AS recorded_by
    FROM inspections.records r
    JOIN core.sites s ON s.id = r.site_id
    JOIN register.items i ON i.id = r.item_id;
COMMENT ON VIEW reporting.inspections IS 'Every inspection, examination, test and pre-use check recorded, with its result and who inspected, for Power BI and Excel.';
COMMENT ON COLUMN reporting.inspections.record_id IS 'Record id (inspections.records.id).';
COMMENT ON COLUMN reporting.inspections.site_code IS 'The depot it was recorded at.';
COMMENT ON COLUMN reporting.inspections.asset_number IS 'The item''s asset number.';
COMMENT ON COLUMN reporting.inspections.rule_type IS 'loler, puwer, pat, calibration, pre_use or other.';
COMMENT ON COLUMN reporting.inspections.title IS 'What the inspection is called.';
COMMENT ON COLUMN reporting.inspections.result IS 'passed or failed.';
COMMENT ON COLUMN reporting.inspections.inspected_on IS 'The date of the inspection.';
COMMENT ON COLUMN reporting.inspections.inspector_user_id IS '[personal] The organisation''s own inspector (a user id), if one.';
COMMENT ON COLUMN reporting.inspections.inspector_name IS '[personal] The external competent person''s name, if one.';
COMMENT ON COLUMN reporting.inspections.inspector_company IS 'The external competent person''s company.';
COMMENT ON COLUMN reporting.inspections.notes IS 'What was found or done.';
COMMENT ON COLUMN reporting.inspections.defect_notes IS 'For a failed result: the defect.';
COMMENT ON COLUMN reporting.inspections.corrects_record_id IS 'The earlier record this one corrects, if any.';
COMMENT ON COLUMN reporting.inspections.recorded_at IS 'When it was recorded (UTC).';
COMMENT ON COLUMN reporting.inspections.recorded_by IS '[personal] Who recorded it (a user id).';

CREATE VIEW reporting.quarantines AS
  SELECT q.id AS quarantine_id, s.code AS site_code, i.asset_number, q.opened_at, q.defect_notes, q.cleared_at
    FROM inspections.quarantines q
    JOIN core.sites s ON s.id = q.site_id
    JOIN register.items i ON i.id = q.item_id;
COMMENT ON VIEW reporting.quarantines IS 'Each time an item was quarantined by a defect and when it was cleared, for Power BI and Excel.';
COMMENT ON COLUMN reporting.quarantines.quarantine_id IS 'Quarantine id.';
COMMENT ON COLUMN reporting.quarantines.site_code IS 'The item''s depot.';
COMMENT ON COLUMN reporting.quarantines.asset_number IS 'The item''s asset number.';
COMMENT ON COLUMN reporting.quarantines.opened_at IS 'When the defect was recorded (UTC).';
COMMENT ON COLUMN reporting.quarantines.defect_notes IS 'The defect.';
COMMENT ON COLUMN reporting.quarantines.cleared_at IS 'When a passed inspection cleared it (UTC); null while it stands.';

CREATE VIEW reporting.certificates AS
  SELECT c.id AS certificate_id, s.code AS site_code, i.asset_number, c.title, c.issuer, c.reference,
         c.issued_on, c.expires_on, (c.replaced_by_id IS NULL) AS current
    FROM inspections.certificates c
    JOIN core.sites s ON s.id = c.site_id
    JOIN register.items i ON i.id = c.item_id;
COMMENT ON VIEW reporting.certificates IS 'Certificates and reports kept against items, with their dates, for Power BI and Excel.';
COMMENT ON COLUMN reporting.certificates.certificate_id IS 'Certificate id.';
COMMENT ON COLUMN reporting.certificates.site_code IS 'The item''s depot.';
COMMENT ON COLUMN reporting.certificates.asset_number IS 'The item''s asset number.';
COMMENT ON COLUMN reporting.certificates.title IS 'What it is.';
COMMENT ON COLUMN reporting.certificates.issuer IS 'Who issued it.';
COMMENT ON COLUMN reporting.certificates.reference IS 'The issuer''s reference.';
COMMENT ON COLUMN reporting.certificates.issued_on IS 'The date on the certificate.';
COMMENT ON COLUMN reporting.certificates.expires_on IS 'When it runs out, if it does.';
COMMENT ON COLUMN reporting.certificates.current IS 'True unless a newer certificate replaced it.';

GRANT SELECT ON reporting.inspection_schedules, reporting.inspections, reporting.quarantines, reporting.certificates TO northkit_readonly;
