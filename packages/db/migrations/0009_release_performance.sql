-- Sprint 6 (S6-3): what the volume run found and how the database answers it. Measured on
-- ten depots, 23,400 items, 501,182 movements, 116,415 inspection records and 1.3 million
-- audit events (docs/performance/README.md). Nothing a person sees changes; no new tables.
--
--  1. Row-level security read the scope once a row. Every site_isolation policy compared
--     site_id with public.current_site_ids(), and Postgres evaluated that call (a setting
--     read and a text-to-uuid[] parse) for every row it scanned: about 3 microseconds a
--     row, so 200 ms on a join of 34,000 schedules with 25,000 items. Written as
--     (SELECT public.current_site_ids()) the planner evaluates it once a query (an
--     InitPlan) and the same join takes 16 ms. The policy template and the audit partition
--     helper change so every future table and partition gets the new form, and
--     pnpm db:check-rls fails on the old form. What a depot may see is exactly as before:
--     the isolation tests run unchanged.
--  2. The reporting views did the same through reporting.visible_site(), which also carried
--     a SET search_path clause that stopped Postgres inlining it, so each view called the
--     function once a row. The views now test site_id against (SELECT public.current_site_ids()) or
--     (SELECT reporting.reads_every_depot()): the caller's scope, read once a query, or
--     every depot for the reporting login. visible_site() stays for anyone who wrote their own queries on it.
--  3. reporting.movements gains item_id (appended, so nothing that reads it by position
--     changes). "Out and overdue" takes each out item's latest movement through the item
--     index instead of sorting every movement: 17 s to under 100 ms.
--  4. The audit log had no index in the order it is read (newest first), nor one for the
--     record-type filter, so the first page sorted the whole log: 3.7 s to 3 ms. Both go on
--     the partitioned parent, so every month's partition, present and future, gets them.

-- ================================================================ 1. the scope, once a query
CREATE OR REPLACE FUNCTION public.enable_site_isolation(target regclass, site_column name DEFAULT 'site_id')
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', target);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', target);
  -- (SELECT ...) so the scope is read once a query, not once a row (S6-3).
  EXECUTE format(
    'CREATE POLICY site_isolation ON %s TO northkit_app USING (%I = ANY ((SELECT public.current_site_ids())::uuid[])) WITH CHECK (%I = ANY ((SELECT public.current_site_ids())::uuid[]))',
    target, site_column, site_column);
  EXECUTE format('CREATE POLICY owner_access ON %s TO northkit_owner USING (true) WITH CHECK (true)', target);
  EXECUTE format('CREATE POLICY reporting_read ON %s FOR SELECT TO northkit_readonly USING (true)', target);
END
$$;
COMMENT ON FUNCTION public.enable_site_isolation(regclass, name) IS 'Policy template: enables and forces RLS on a site-owned table and adds site_isolation (app, on app.site_ids read once a query), owner_access (owner) and reporting_read (SELECT for the reporting login). Used by every site-owned table and by the partition helpers.';

CREATE OR REPLACE FUNCTION audit.apply_audit_policies(target regclass) RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', target);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', target);
  EXECUTE format(
    'CREATE POLICY site_isolation ON %s TO northkit_app USING (site_id IS NULL OR site_id = ANY ((SELECT public.current_site_ids())::uuid[])) WITH CHECK (site_id IS NULL OR site_id = ANY ((SELECT public.current_site_ids())::uuid[]))',
    target);
  EXECUTE format('CREATE POLICY owner_access ON %s TO northkit_owner USING (true) WITH CHECK (true)', target);
  EXECUTE format('CREATE POLICY reporting_read ON %s FOR SELECT TO northkit_readonly USING (true)', target);
END
$$;

-- Every existing policy that compares with the scope, on every table and partition, is
-- rewritten in place to the once-a-query form. The policies' meaning does not change.
DO $$
DECLARE
  p record;
  q text;
  wc text;
BEGIN
  FOR p IN
    SELECT pol.polname, pol.polrelid::regclass AS tbl,
           pg_get_expr(pol.polqual, pol.polrelid) AS using_expr,
           pg_get_expr(pol.polwithcheck, pol.polrelid) AS check_expr
      FROM pg_policy pol
     -- The per-row form only: anything already written as a sub-select is left alone, so the
     -- block can run again (and skips partitions the replaced functions above have just made).
     WHERE (pg_get_expr(pol.polqual, pol.polrelid) ~ 'current_site_ids\(\)'
            AND pg_get_expr(pol.polqual, pol.polrelid) !~ 'SELECT (public\.)?current_site_ids\(\)')
        OR (pg_get_expr(pol.polwithcheck, pol.polrelid) ~ 'current_site_ids\(\)'
            AND pg_get_expr(pol.polwithcheck, pol.polrelid) !~ 'SELECT (public\.)?current_site_ids\(\)')
  LOOP
    q := regexp_replace(p.using_expr, '(public\.)?current_site_ids\(\)', '((SELECT public.current_site_ids())::uuid[])', 'g');
    wc := regexp_replace(p.check_expr, '(public\.)?current_site_ids\(\)', '((SELECT public.current_site_ids())::uuid[])', 'g');
    IF q IS NOT NULL AND wc IS NOT NULL THEN
      EXECUTE format('ALTER POLICY %I ON %s USING (%s) WITH CHECK (%s)', p.polname, p.tbl, q, wc);
    ELSIF q IS NOT NULL THEN
      EXECUTE format('ALTER POLICY %I ON %s USING (%s)', p.polname, p.tbl, q);
    ELSE
      EXECUTE format('ALTER POLICY %I ON %s WITH CHECK (%s)', p.polname, p.tbl, wc);
    END IF;
  END LOOP;
END
$$;

-- ================================================================ 2. the reporting views
-- Whether the caller is the reporting login (or a member of its role), which reads every
-- depot through the views. Views test (site_id = ANY ((SELECT public.current_site_ids())::uuid[])
-- OR (SELECT reporting.reads_every_depot())): two sub-selects, each run once a query.
CREATE FUNCTION reporting.reads_every_depot() RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT pg_catalog.pg_has_role(current_user, 'northkit_readonly', 'MEMBER');
$$;
ALTER FUNCTION reporting.reads_every_depot() OWNER TO northkit_owner;
REVOKE EXECUTE ON FUNCTION reporting.reads_every_depot() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION reporting.reads_every_depot() TO northkit_app, northkit_readonly;
COMMENT ON FUNCTION reporting.reads_every_depot() IS 'True for the reporting login (northkit_readonly and its members), which reads every depot through the reporting views. Each view calls it once a query, in a sub-select.';

CREATE OR REPLACE FUNCTION reporting.visible_site(p_site_id uuid) RETURNS boolean
LANGUAGE sql STABLE
AS $$
  SELECT p_site_id = ANY (public.current_site_ids()) OR pg_catalog.pg_has_role(current_user, 'northkit_readonly', 'MEMBER');
$$;
COMMENT ON FUNCTION reporting.visible_site(uuid) IS 'Whether the caller may see a depot through a reporting view: the reporting login sees every depot; the app sees the depots in its scope (app.site_ids), as its row-level security allows. For ad-hoc queries; the views themselves use the sub-select form, once a query.';

CREATE OR REPLACE VIEW reporting.sites AS
SELECT s.id AS site_id, s.code AS site_code, s.name AS site_name, s.town, s.postcode,
       s.country_code, s.time_zone, s.archived_at IS NOT NULL AS archived
  FROM core.sites s
 WHERE (s.id = ANY ((SELECT public.current_site_ids())::uuid[]) OR (SELECT reporting.reads_every_depot()));

CREATE OR REPLACE VIEW reporting.locations AS
SELECT l.id AS location_id, s.code AS site_code, p.code AS parent_code, l.code AS location_code,
       l.name AS location_name, l.kind, nlevel(l.path) AS depth, l.archived_at IS NOT NULL AS archived
  FROM core.locations l
  JOIN core.sites s ON s.id = l.site_id
  LEFT JOIN core.locations p ON p.id = l.parent_id
 WHERE (l.site_id = ANY ((SELECT public.current_site_ids())::uuid[]) OR (SELECT reporting.reads_every_depot()));

CREATE OR REPLACE VIEW reporting.items AS
SELECT i.id AS item_id, s.code AS site_code, i.asset_number, k.name AS kind_name, i.serial_number, i.make, i.model,
       i.purchase_date, i.cost_pence, i.ownership, i.hire_company, i.off_hire_date, l.code AS location_code,
       i.status, p.asset_number AS kit_asset_number, i.created_at
  FROM register.items i
  JOIN core.sites s ON s.id = i.site_id
  JOIN register.kinds k ON k.id = i.kind_id
  LEFT JOIN core.locations l ON l.id = i.location_id
  LEFT JOIN register.items p ON p.id = i.parent_id
 WHERE (i.site_id = ANY ((SELECT public.current_site_ids())::uuid[]) OR (SELECT reporting.reads_every_depot()));

CREATE OR REPLACE VIEW reporting.movements AS
  SELECT m.id AS movement_id, s.code AS site_code, i.asset_number, m.movement_type,
         m.from_user_id, fl.code AS from_location_code, m.to_user_id, tl.code AS to_location_code,
         m.due_back_on, m.note, m.occurred_at, m.created_at AS recorded_at, m.created_by AS recorded_by,
         m.item_id
    FROM movements.movements m
    JOIN core.sites s ON s.id = m.site_id
    JOIN register.items i ON i.id = m.item_id
    LEFT JOIN core.locations fl ON fl.id = m.from_location_id
    LEFT JOIN core.locations tl ON tl.id = m.to_location_id
   WHERE (m.site_id = ANY ((SELECT public.current_site_ids())::uuid[]) OR (SELECT reporting.reads_every_depot()));

CREATE OR REPLACE VIEW reporting.transfers AS
  SELECT t.id AS transfer_id, f.code AS from_site_code, d.code AS to_site_code, t.asset_number, t.kind_name,
         t.carrier, t.expected_on, t.sent_at, t.status, t.closed_at
    FROM movements.transfers t
    JOIN core.sites f ON f.id = t.site_id
    JOIN core.sites d ON d.id = t.to_site_id
   WHERE (t.site_id = ANY ((SELECT public.current_site_ids())::uuid[]) OR (SELECT reporting.reads_every_depot())) OR (t.to_site_id = ANY ((SELECT public.current_site_ids())::uuid[]) OR (SELECT reporting.reads_every_depot()));

CREATE OR REPLACE VIEW reporting.stocktakes AS
  SELECT st.id AS stocktake_id, s.code AS site_code, l.code AS location_code, st.status, st.started_at,
         st.closed_at, st.expected_count, st.found_count, st.not_found_count, st.unexpected_count
    FROM movements.stocktakes st
    JOIN core.sites s ON s.id = st.site_id
    JOIN core.locations l ON l.id = st.location_id
   WHERE (st.site_id = ANY ((SELECT public.current_site_ids())::uuid[]) OR (SELECT reporting.reads_every_depot()));

CREATE OR REPLACE VIEW reporting.inspection_schedules AS
  SELECT sc.id AS schedule_id, s.code AS site_code, i.asset_number, k.name AS kind_name, sc.rule_type, sc.title,
         sc.interval_value, sc.interval_unit, sc.required, sc.due_on, sc.basis, sc.last_inspected_on, sc.active
    FROM inspections.schedules sc
    JOIN core.sites s ON s.id = sc.site_id
    JOIN register.items i ON i.id = sc.item_id
    JOIN register.kinds k ON k.id = i.kind_id
   WHERE (sc.site_id = ANY ((SELECT public.current_site_ids())::uuid[]) OR (SELECT reporting.reads_every_depot()));

CREATE OR REPLACE VIEW reporting.inspections AS
  SELECT r.id AS record_id, s.code AS site_code, i.asset_number, r.rule_type, r.title, r.result, r.inspected_on,
         r.inspector_user_id, r.inspector_name, r.inspector_company, r.notes, r.defect_notes,
         r.corrects_record_id, r.created_at AS recorded_at, r.created_by AS recorded_by
    FROM inspections.records r
    JOIN core.sites s ON s.id = r.site_id
    JOIN register.items i ON i.id = r.item_id
   WHERE (r.site_id = ANY ((SELECT public.current_site_ids())::uuid[]) OR (SELECT reporting.reads_every_depot()));

CREATE OR REPLACE VIEW reporting.quarantines AS
  SELECT q.id AS quarantine_id, s.code AS site_code, i.asset_number, q.opened_at, q.defect_notes, q.cleared_at
    FROM inspections.quarantines q
    JOIN core.sites s ON s.id = q.site_id
    JOIN register.items i ON i.id = q.item_id
   WHERE (q.site_id = ANY ((SELECT public.current_site_ids())::uuid[]) OR (SELECT reporting.reads_every_depot()));

CREATE OR REPLACE VIEW reporting.certificates AS
  SELECT c.id AS certificate_id, s.code AS site_code, i.asset_number, c.title, c.issuer, c.reference,
         c.issued_on, c.expires_on, (c.replaced_by_id IS NULL) AS current
    FROM inspections.certificates c
    JOIN core.sites s ON s.id = c.site_id
    JOIN register.items i ON i.id = c.item_id
   WHERE (c.site_id = ANY ((SELECT public.current_site_ids())::uuid[]) OR (SELECT reporting.reads_every_depot()));

CREATE OR REPLACE VIEW reporting.fault_reports AS
  SELECT r.id AS report_id, 'FR-' || lpad(r.number::text, 6, '0') AS reference, s.code AS site_code,
         i.asset_number, k.name AS kind_name, r.source, r.problem, r.details, r.reporter_name,
         r.photo_key IS NOT NULL AS has_photo, r.status, r.decision_note, r.decision_record_id,
         r.reported_at, r.decided_at, r.decided_by, r.item_id
    FROM faults.reports r
    JOIN core.sites s ON s.id = r.site_id
    JOIN register.items i ON i.id = r.item_id
    JOIN register.kinds k ON k.id = i.kind_id
   WHERE (r.site_id = ANY ((SELECT public.current_site_ids())::uuid[]) OR (SELECT reporting.reads_every_depot()));

CREATE OR REPLACE VIEW reporting.item_days_out AS
  SELECT s.code AS site_code, i.asset_number, k.name AS kind_name, m.occurred_at AS out_from, m.next_at AS out_until,
         m.to_user_id, tl.code AS to_location_code
    FROM (SELECT mm.*, lead(mm.occurred_at) OVER (PARTITION BY mm.item_id ORDER BY mm.occurred_at, mm.created_at) AS next_at
            FROM movements.movements mm) m
    JOIN core.sites s ON s.id = m.site_id
    JOIN register.items i ON i.id = m.item_id
    JOIN register.kinds k ON k.id = i.kind_id
    LEFT JOIN core.locations tl ON tl.id = m.to_location_id
   WHERE m.to_status = 'out' AND (m.site_id = ANY ((SELECT public.current_site_ids())::uuid[]) OR (SELECT reporting.reads_every_depot()));

CREATE OR REPLACE VIEW reporting.stocktake_lines AS
  SELECT sl.id AS line_id, sl.stocktake_id, s.code AS site_code, l.code AS location_code, i.asset_number, k.name AS kind_name,
         sl.expected, sl.outcome, sl.decision, sl.reason, sl.scanned_at, st.started_at, st.closed_at, st.status AS stocktake_status
    FROM movements.stocktake_lines sl
    JOIN movements.stocktakes st ON st.id = sl.stocktake_id
    JOIN core.sites s ON s.id = sl.site_id
    JOIN core.locations l ON l.id = st.location_id
    JOIN register.items i ON i.id = sl.item_id
    JOIN register.kinds k ON k.id = i.kind_id
   WHERE (sl.site_id = ANY ((SELECT public.current_site_ids())::uuid[]) OR (SELECT reporting.reads_every_depot()));

CREATE OR REPLACE VIEW reporting.location_counts AS
  SELECT l.id AS location_id, s.code AS site_code, l.code AS location_code, l.name AS location_name, l.kind,
         l.last_counted_at,
         (SELECT count(*) FROM register.items i WHERE i.location_id = l.id AND i.status <> 'retired')::integer AS items_here
    FROM core.locations l
    JOIN core.sites s ON s.id = l.site_id
   WHERE l.archived_at IS NULL AND (l.site_id = ANY ((SELECT public.current_site_ids())::uuid[]) OR (SELECT reporting.reads_every_depot()));

CREATE OR REPLACE VIEW reporting.daily_figures AS
  SELECT s.code AS site_code, f.day, f.items_out, f.overdue_returns, f.due_30, f.quarantined, f.missing, f.reconstructed
    FROM core.daily_figures f
    JOIN core.sites s ON s.id = f.site_id
   WHERE (f.site_id = ANY ((SELECT public.current_site_ids())::uuid[]) OR (SELECT reporting.reads_every_depot()));

CREATE OR REPLACE VIEW reporting.audit_events AS
  SELECT e.id AS event_id, e.created_at, e.action, e.entity_type, e.entity_id, s.code AS site_code,
         e.created_by AS actor_user_id, u.display_name AS actor_name
    FROM audit.audit_events e
    LEFT JOIN core.sites s ON s.id = e.site_id
    LEFT JOIN core.users u ON u.id = e.created_by
   WHERE e.site_id IS NULL OR (e.site_id = ANY ((SELECT public.current_site_ids())::uuid[]) OR (SELECT reporting.reads_every_depot()));

COMMENT ON COLUMN reporting.movements.item_id IS 'The item (register.items.id, reporting.items.item_id), for joins that follow one item''s movements through its index.';

-- ================================================================ 4. the audit log, newest first
CREATE INDEX audit_events_time ON audit.audit_events (created_at DESC, id DESC);
CREATE INDEX audit_events_type_time ON audit.audit_events (entity_type, created_at DESC, id DESC);
