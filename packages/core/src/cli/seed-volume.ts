import { createPool, optionalEnv, requireEnv } from '@northkit/db';
import { createFreshDatabase } from '@northkit/db/migrate';
import { hashPassword, passwordProblem } from '../auth/password';
import { sealSecret } from '../auth/secret-box';
import { generateTotpSecret } from '../auth/totp';
import { fail, say } from './output';

// pnpm db:seed-volume — development only (S6-3, standard 08: the volume seed). A made-up
// contractor at roughly ten times a large buyer's two-year volume: 10 depots, 20,000 items
// (2,000 kit sets of four parts), about 500,000 movements over two years, 100,000
// inspection records, 5,000 fault reports and two years of daily figures. Every name and
// figure is invented. The rows go in with plain SQL in bulk, in time order, so every rule
// the database enforces (only available kit goes out, kits move together, a failed result
// quarantines) applies exactly as it does to the screens; the superuser is trusted by the
// triggers as it is for the demo seed. Lopsided like real life: the first depot holds a
// third of the kit, one depot has almost nothing out, and the movements bunch on weekdays.
//
// Rebuilds the database from nothing each run, so it only runs on one named
// northkit_*test* (northkit_volume_test). Everyone signs in with SEED_DEMO_PASSWORD; the
// Administrator's two-factor secret is printed once so the measurement scripts can sign in.

const DEPOTS = 10;
const ITEMS_PER_DEPOT = 2_000;
const KITS_PER_DEPOT = 200;
const PARTS_PER_KIT = 4;
const PAIRS = 11;
const RECORDS_PER_ITEM = 5;
const FAULTS_PER_DEPOT = 500;
const DAYS = 730;

const pool = createPool('admin', { max: 2 });
const started = Date.now();
const since = () => `${((Date.now() - started) / 1000).toFixed(0)}s`;
try {
  const database = optionalEnv('NORTHKIT_DB_NAME') ?? 'northkit';
  if (!/^northkit_[a-z0-9_]*test[a-z0-9_]*$/.test(database))
    throw new Error(
      `NORTHKIT_DB_NAME is "${database}". The volume seed rebuilds its database from nothing, so it only runs on one named northkit_*test*, such as northkit_volume_test.`,
    );
  const password = requireEnv('SEED_DEMO_PASSWORD');
  const problem = passwordProblem(password, 'volume.admin@northkit.test');
  if (problem) throw new Error(`SEED_DEMO_PASSWORD: ${problem}`);
  requireEnv('NORTHKIT_SECRET_KEY');

  await createFreshDatabase(database);
  say(`rebuilt ${database} and ran every migration (${since()})`);
  const q = <T = Record<string, unknown>>(text: string, values: unknown[] = []) =>
    pool.query<T & Record<string, unknown>>(text, values);
  const count = async (sql: string) => Number((await q<{ n: string }>(sql)).rows[0]!.n);

  await q(
    `INSERT INTO core.organisations (name) VALUES ('Volume Test Contracting Ltd (fictional)')`,
  );

  // ---- depots, places and people
  for (let d = 1; d <= DEPOTS; d++) {
    const code = `V${String(d).padStart(2, '0')}`;
    await q(`INSERT INTO core.sites (code, name, town) VALUES ($1, $2, $3)`, [
      code,
      `Volume depot ${d}`,
      `Town ${d}`,
    ]);
    for (const [kind, suffix, name] of [
      ['store', 'STORE', 'Main store'],
      ['store', 'CAGE', 'Cage'],
      ['yard', 'YARD', 'Yard'],
      ['van', 'VAN1', 'Van 1'],
      ['van', 'VAN2', 'Van 2'],
      ['site', 'SITE1', 'Job site 1'],
      ['site', 'SITE2', 'Job site 2'],
    ])
      await q(
        `INSERT INTO core.locations (site_id, kind, code, name)
         SELECT id, $2, $3, $4 FROM core.sites WHERE code = $1`,
        [code, kind, `${code}-${suffix}`, name],
      );
  }
  const hash = await hashPassword(password);
  const totpSecret = generateTotpSecret();
  await q(
    `INSERT INTO core.users (email, display_name, password_hash, all_sites, mfa_secret_encrypted, mfa_enabled_at)
     VALUES ('volume.admin@northkit.test', 'Volume Admin', $1, true, $2, now())`,
    [hash, sealSecret(totpSecret)],
  );
  await q(
    `INSERT INTO core.user_roles (user_id, role_id)
     SELECT u.id, r.id FROM core.users u, core.roles r WHERE u.email = 'volume.admin@northkit.test' AND r.code = 'admin'`,
  );
  await q(
    `INSERT INTO core.users (email, display_name, password_hash, all_sites)
     VALUES ('volume.manager@northkit.test', 'Volume Manager', $1, true)`,
    [hash],
  );
  await q(
    `INSERT INTO core.user_roles (user_id, role_id)
     SELECT u.id, r.id FROM core.users u, core.roles r WHERE u.email = 'volume.manager@northkit.test' AND r.code = 'kit_manager'`,
  );
  // One kit manager and ten operatives a depot, each listed at their depot only.
  await q(
    `INSERT INTO core.users (email, display_name, password_hash, all_sites)
     SELECT format('volume.%s.%s@northkit.test', lower(s.code), p.n), format('%s person %s', s.name, p.n), $1, false
       FROM core.sites s, generate_series(0, 10) p(n)`,
    [hash],
  );
  await q(
    `INSERT INTO core.user_sites (user_id, site_id)
     SELECT u.id, s.id FROM core.users u JOIN core.sites s ON u.email LIKE format('volume.%s.%%', lower(s.code))`,
  );
  await q(
    `INSERT INTO core.user_roles (user_id, role_id)
     SELECT u.id, r.id FROM core.users u, core.roles r
      WHERE u.email ~ '^volume\\.v[0-9]+\\.0@' AND r.code = 'kit_manager'`,
  );
  await q(
    `INSERT INTO core.user_roles (user_id, role_id)
     SELECT u.id, r.id FROM core.users u, core.roles r
      WHERE u.email ~ '^volume\\.v[0-9]+\\.([1-9]|10)@' AND r.code = 'operative'`,
  );
  say(`${DEPOTS} depots, ${DEPOTS * 7} places, ${DEPOTS * 11 + 2} people (${since()})`);

  // ---- items: kits first, then their parts, then the rest. Depot 1 holds a third of the kit.
  const perDepot = (d: number) =>
    d === 1 ? Math.round(ITEMS_PER_DEPOT * 3.5) : d === 10 ? 400 : ITEMS_PER_DEPOT;
  const kitsAt = (d: number) => Math.round((KITS_PER_DEPOT * perDepot(d)) / ITEMS_PER_DEPOT);
  for (let d = 1; d <= DEPOTS; d++) {
    const code = `V${String(d).padStart(2, '0')}`;
    const total = perDepot(d);
    const kits = kitsAt(d);
    const parts = kits * PARTS_PER_KIT;
    // n = 1..kits are kits; kits+1..kits+parts are parts; the rest stand alone.
    await q(
      `WITH k AS (SELECT array_agg(id ORDER BY name) AS ids FROM register.kinds),
            s AS (SELECT id, code FROM core.sites WHERE code = $1),
            st AS (SELECT id FROM core.locations WHERE code = $1 || '-STORE')
       INSERT INTO register.items (site_id, kind_id, asset_number, serial_number, make, model, description,
                                   purchase_date, cost_pence, ownership, hire_company, hire_reference, off_hire_date,
                                   location_id, status, retired_at, retired_reason, is_kit, parent_id)
       SELECT s.id,
              k.ids[1 + (n % 8)],
              s.code || '-' || lpad(n::text, 6, '0'),
              'SN' || lpad((n * 7919 % 1000000)::text, 7, '0'),
              (ARRAY['Makita', 'DeWalt', 'Hilti', 'Bosch', 'Stihl', 'Werner', 'Petzl', 'Fluke'])[1 + (n % 8)],
              'Model ' || (100 + n % 37),
              CASE WHEN n <= $2 THEN 'Kit set ' || n ELSE 'Item ' || n END,
              current_date - (400 + (n * 37) % 1800)::int,
              10000 + (n * 97) % 500000,
              CASE WHEN n > $2 + $3 AND n % 50 = 1 THEN 'hired_in' ELSE 'owned' END,
              CASE WHEN n > $2 + $3 AND n % 50 = 1 THEN 'Example Plant Hire Ltd (fictional)' END,
              CASE WHEN n > $2 + $3 AND n % 50 = 1 THEN 'H-' || n END,
              CASE WHEN n > $2 + $3 AND n % 50 = 1 THEN current_date + 90 END,
              st.id,
              CASE WHEN n > $2 + $3 AND n % 100 = 0 THEN 'retired' ELSE 'available' END,
              CASE WHEN n > $2 + $3 AND n % 100 = 0 THEN now() - interval '30 days' END,
              CASE WHEN n > $2 + $3 AND n % 100 = 0 THEN 'Beyond economic repair' END,
              n <= $2,
              NULL
         FROM s, k, st, generate_series(1, $4::int) AS g(n)
        WHERE n <= $2 OR n > $2 + $3`,
      [code, kits, parts, total],
    );
    await q(
      `WITH k AS (SELECT array_agg(id ORDER BY name) AS ids FROM register.kinds),
            s AS (SELECT id, code FROM core.sites WHERE code = $1),
            st AS (SELECT id FROM core.locations WHERE code = $1 || '-STORE')
       INSERT INTO register.items (site_id, kind_id, asset_number, serial_number, make, model, description,
                                   purchase_date, cost_pence, location_id, status, is_kit, parent_id)
       SELECT s.id, p.kind_id, s.code || '-' || lpad(n::text, 6, '0'), 'SN' || lpad((n * 7919 % 1000000)::text, 7, '0'),
              p.make, p.model, 'Part of ' || p.asset_number, p.purchase_date, 2000 + (n * 31) % 40000,
              st.id, 'available', false, p.id
         FROM s, k, st, generate_series($2::int + 1, $2::int + $3::int) AS g(n)
         JOIN register.items p ON p.asset_number = $1 || '-' || lpad((1 + (n - $2 - 1) / $4)::text, 6, '0')`,
      [code, kits, parts, PARTS_PER_KIT],
    );
    say(`${code}: ${total} items, ${kits} kit sets (${since()})`);
  }
  const items = await count(`SELECT count(*) AS n FROM register.items`);
  say(
    `${items} items, ${await count(`SELECT count(*) AS n FROM register.items WHERE is_kit`)} kit sets (${since()})`,
  );

  // ---- movements: ten check-out and check-in pairs a movable item over two years, in time order.
  await q(`SELECT movements.ensure_partitions(${Math.ceil(DAYS / 30) + 1}, 3)`);
  await q(`SELECT inspections.ensure_partitions(${Math.ceil(DAYS / 30) + 1}, 3)`);
  await q(`CREATE TEMP TABLE plan AS
    WITH movable AS (
      SELECT i.id, i.site_id, i.asset_number, s.code AS site_code,
             row_number() OVER (ORDER BY i.asset_number) AS r
        FROM register.items i JOIN core.sites s ON s.id = i.site_id
       WHERE i.parent_id IS NULL AND i.status <> 'retired' AND s.code <> 'V10'),
    people AS (
      SELECT us.site_id, array_agg(u.id ORDER BY u.email) AS ids
        FROM core.user_sites us JOIN core.users u ON u.id = us.user_id
       WHERE u.email ~ '\\.([1-9]|10)@' GROUP BY us.site_id),
    vans AS (SELECT site_id, id FROM core.locations WHERE code LIKE '%-VAN1'),
    stores AS (SELECT site_id, id FROM core.locations WHERE code LIKE '%-STORE'),
    pairs AS (
      SELECT m.*, p.n AS pair,
             -- Out between 1 and 100 days before the pair's slot, so the history is uneven; the
             -- last pair of one item in ten is recent and still out.
             CASE WHEN p.n = ${PAIRS - 1} AND m.r % 10 = 0
                  THEN now() - make_interval(days => (1 + (m.r * 7) % 20)::int, hours => (8 + m.r % 9)::int)
                  ELSE now() - make_interval(days => (${DAYS} - p.n * ${Math.floor(DAYS / PAIRS)} + (m.r * 13 + p.n * 7) % 60)::int, hours => (7 + (m.r + p.n) % 10)::int)
             END AS out_at,
             1 + (m.r * 3 + p.n) % 13 AS days_out,
             p.n = ${PAIRS - 1} AND m.r % 10 = 0 AS still_out
        FROM movable m, generate_series(0, ${PAIRS - 1}) p(n))
    SELECT pr.id AS item_id, pr.site_id, 'check_out' AS movement_type,
           CASE WHEN (pr.r + pr.pair) % 3 = 0 THEN NULL ELSE pp.ids[1 + (pr.r + pr.pair) % array_length(pp.ids, 1)] END AS to_user_id,
           CASE WHEN (pr.r + pr.pair) % 3 = 0 THEN v.id END AS to_location_id,
           (pr.out_at + interval '7 days')::date AS due_back_on,
           pr.out_at AS occurred_at, pr.pair * 2 AS seq
      FROM pairs pr JOIN people pp ON pp.site_id = pr.site_id JOIN vans v ON v.site_id = pr.site_id
    UNION ALL
    SELECT pr.id, pr.site_id, 'check_in', NULL, st.id, NULL,
           pr.out_at + make_interval(days => pr.days_out::int, hours => 1), pr.pair * 2 + 1
      FROM pairs pr JOIN stores st ON st.site_id = pr.site_id
     WHERE NOT pr.still_out`);
  // Weekday bunching: anything that lands on a weekend moves to the Monday.
  await q(`UPDATE plan SET occurred_at = occurred_at + make_interval(days => (8 - extract(isodow FROM occurred_at))::int)
            WHERE extract(isodow FROM occurred_at) >= 6 AND occurred_at + interval '2 days' < now()`);
  await q(`CREATE INDEX ON plan (occurred_at, seq)`);
  const planned = await count(`SELECT count(*) AS n FROM plan`);
  say(`${planned} movements planned (${since()})`);
  const first = (
    await q<{ d: string }>(`SELECT date_trunc('month', min(occurred_at))::text AS d FROM plan`)
  ).rows[0]!.d;
  for (let m = 0; ; m++) {
    const { rowCount } = await q(
      `INSERT INTO movements.movements (site_id, item_id, movement_type, to_user_id, to_location_id, due_back_on, occurred_at,
                                        from_status, to_status)
       SELECT site_id, item_id, movement_type, to_user_id, to_location_id,
              CASE WHEN movement_type = 'check_out' THEN due_back_on END, occurred_at, 'available', 'available'
         FROM plan
        WHERE occurred_at >= $1::timestamptz + make_interval(months => $2::int)
          AND occurred_at < $1::timestamptz + make_interval(months => $2::int + 1)
        ORDER BY occurred_at, seq`,
      [first, m],
    );
    if (rowCount) say(`  month ${m + 1}: ${rowCount} movements (${since()})`);
    const left = await count(
      `SELECT count(*) AS n FROM plan WHERE occurred_at >= '${first}'::timestamptz + make_interval(months => ${m + 1})`,
    );
    if (left === 0) break;
  }
  const movements = await count(`SELECT count(*) AS n FROM movements.movements`);
  say(
    `${movements} movements stored, ${await count(`SELECT count(*) AS n FROM register.items WHERE status = 'out'`)} items out, ${await count(`SELECT count(*) AS n FROM register.items WHERE overdue_at < now()`)} overdue (${since()})`,
  );

  // ---- inspection records: five an item over two years; one in a hundred failed last time.
  await q(`CREATE TEMP TABLE rplan AS
    WITH it AS (
      SELECT i.id, i.site_id, row_number() OVER (ORDER BY i.asset_number) AS r,
             sc.id AS schedule_id, sc.rule_type, sc.title,
             (SELECT u.id FROM core.users u JOIN core.user_sites us ON us.user_id = u.id
               WHERE us.site_id = i.site_id AND u.email LIKE '%.0@%' LIMIT 1) AS inspector
        FROM register.items i
        LEFT JOIN LATERAL (SELECT s.id, s.rule_type, s.title FROM inspections.schedules s
                            WHERE s.item_id = i.id AND s.active ORDER BY s.rule_type LIMIT 1) sc ON true
       WHERE i.status <> 'retired')
    SELECT it.id AS item_id, it.site_id, it.schedule_id,
           coalesce(it.rule_type, 'other') AS rule_type, coalesce(it.title, 'Inspection') AS title,
           CASE WHEN (k = ${RECORDS_PER_ITEM - 1} AND r % 100 = 0) OR (k = 2 AND r % 50 = 1) THEN 'failed' ELSE 'passed' END AS result,
           current_date - (${DAYS} - 30 - k * ${Math.floor((DAYS - 60) / RECORDS_PER_ITEM)} - (r * 11 + k * 3) % 25)::int AS inspected_on,
           it.inspector, k
      FROM it, generate_series(0, ${RECORDS_PER_ITEM - 1}) g(k)`);
  await q(`CREATE INDEX ON rplan (inspected_on, k)`);
  const rfirst = (
    await q<{ d: string }>(`SELECT date_trunc('month', min(inspected_on))::text AS d FROM rplan`)
  ).rows[0]!.d;
  for (let m = 0; ; m++) {
    const { rowCount } = await q(
      `INSERT INTO inspections.records (site_id, item_id, schedule_id, rule_type, title, result, inspected_on,
                                        inspector_user_id, defect_notes, notes, created_at)
       SELECT site_id, item_id, schedule_id, rule_type, title, result, inspected_on, inspector,
              CASE WHEN result = 'failed' THEN 'Defect found at inspection (volume seed).' END,
              CASE WHEN result = 'passed' THEN 'No defects found.' END,
              inspected_on::timestamp AT TIME ZONE 'UTC' + interval '10 hours'
         FROM rplan
        WHERE inspected_on >= ($1::date + make_interval(months => $2::int))::date
          AND inspected_on < ($1::date + make_interval(months => $2::int + 1))::date
        ORDER BY inspected_on, k`,
      [rfirst, m],
    );
    if (rowCount) say(`  month ${m + 1}: ${rowCount} inspection records (${since()})`);
    const left = await count(
      `SELECT count(*) AS n FROM rplan WHERE inspected_on >= ('${rfirst}'::date + make_interval(months => ${m + 1}))::date`,
    );
    if (left === 0) break;
  }
  say(
    `${await count(`SELECT count(*) AS n FROM inspections.records`)} inspection records, ${await count(`SELECT count(*) AS n FROM register.items WHERE status = 'quarantined'`)} items quarantined (${since()})`,
  );

  // ---- fault reports: 500 a depot over two years; most decided.
  await q(
    `WITH it AS (
       SELECT i.id, i.site_id, s.code, row_number() OVER (PARTITION BY i.site_id ORDER BY i.asset_number) AS r,
              (SELECT u.id FROM core.users u JOIN core.user_sites us ON us.user_id = u.id
                WHERE us.site_id = i.site_id AND u.email LIKE '%.0@%' LIMIT 1) AS manager,
              (SELECT u.id FROM core.users u JOIN core.user_sites us ON us.user_id = u.id
                WHERE us.site_id = i.site_id AND u.email LIKE '%.1@%' LIMIT 1) AS staff,
              (SELECT rec.id FROM inspections.records rec WHERE rec.item_id = i.id ORDER BY rec.inspected_on DESC LIMIT 1) AS last_record
         FROM register.items i JOIN core.sites s ON s.id = i.site_id WHERE i.status <> 'retired'),
     pick AS (SELECT * FROM it WHERE r <= $1)
     INSERT INTO faults.reports (site_id, item_id, source, problem, details, reporter_name, reporter_phone, reporter_user_id,
                                 status, decision_note, decision_record_id, decided_at, decided_by, reported_at)
     SELECT site_id, id,
            CASE WHEN r % 5 < 3 THEN 'public' ELSE 'staff' END,
            (ARRAY['damaged', 'not_working', 'missing_parts', 'unsafe', 'label_or_cert'])[1 + r % 5],
            'Reported in the volume seed (fictional).',
            CASE WHEN r % 5 < 3 THEN 'A visitor' END,
            CASE WHEN r % 5 < 3 THEN '07700 900000' END,
            CASE WHEN r % 5 >= 3 THEN staff END,
            CASE WHEN r % 10 = 0 THEN 'open' WHEN r % 5 = 4 AND last_record IS NOT NULL THEN 'linked' ELSE 'no_fault_found' END,
            CASE WHEN r % 10 = 0 THEN NULL WHEN r % 5 = 4 AND last_record IS NOT NULL THEN NULL ELSE 'Checked the item: nothing wrong was found.' END,
            CASE WHEN r % 10 <> 0 AND r % 5 = 4 AND last_record IS NOT NULL THEN last_record END,
            CASE WHEN r % 10 = 0 THEN NULL ELSE now() - make_interval(days => ((r * 17) % 700)::int, hours => 2) END,
            CASE WHEN r % 10 = 0 THEN NULL ELSE manager END,
            now() - make_interval(days => ((r * 17) % 700)::int, hours => 6)
       FROM pick`,
    [FAULTS_PER_DEPOT],
  );
  say(
    `${await count(`SELECT count(*) AS n FROM faults.reports`)} fault reports, ${await count(`SELECT count(*) AS n FROM faults.reports WHERE status = 'open'`)} open (${since()})`,
  );

  // ---- two years of daily figures a depot, reconstructed.
  await q(
    `INSERT INTO core.daily_figures (site_id, day, items_out, overdue_returns, due_30, quarantined, missing, reconstructed)
     SELECT s.id, current_date - d, 120 + (d * 7 + n) % 90, 8 + (d * 3 + n) % 14, 30 + (d + n * 5) % 40, 1 + (d + n) % 5, (d * n) % 3, true
       FROM (SELECT id, row_number() OVER (ORDER BY code) AS n FROM core.sites) s, generate_series(1, ${DAYS}) g(d)`,
  );
  await q(`ANALYZE`);
  say(
    `${await count(`SELECT count(*) AS n FROM core.daily_figures`)} daily figures; ANALYZE done (${since()})`,
  );
  say(
    `seeded: ${items} items, ${movements} movements, ${await count(`SELECT count(*) AS n FROM inspections.records`)} inspection records, ${await count(`SELECT count(*) AS n FROM faults.reports`)} fault reports, ${await count(`SELECT count(*) AS n FROM audit.audit_events`)} audit events`,
  );
  say(
    `sign in as volume.admin@northkit.test (two-factor secret: ${totpSecret}) or volume.manager@northkit.test with SEED_DEMO_PASSWORD`,
  );
} catch (error) {
  fail(error);
} finally {
  await pool.end();
}
