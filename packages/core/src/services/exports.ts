import { createHash } from 'node:crypto';
import { sql, withScope, type Db, type Tx } from '@northkit/db';
import { scopeOf, type ActorContext } from '../context';
import { ConflictError, ForbiddenError, NotFoundError } from '../errors';
import { textChunks, zip, type ZipEntry } from '../files/zip';
import { toCsv } from './csv';

// Exports and people's data (S5-3, X-1; UK GDPR). Administrators only, every run audited.
//   * The full export: one ZIP with every table as a CSV, streamed a thousand rows at a time
//     (never built in memory), and a manifest naming each file with its row count and the
//     SHA-256 of its bytes, so a copy can be checked. Secrets never leave: password hashes,
//     two-factor secrets and session tokens are not columns in the export, and the sessions
//     table (transient sign-in state) is left out whole.
//   * A person's data: the same ZIP shape, holding everything NorthKit holds that names them.
//   * Anonymising: the database replaces them with "Former user N" (core.anonymise_user), or
//     refuses while they hold kit and says what to return first.

const SECRET_COLUMNS = new Set(['password_hash', 'mfa_secret_encrypted', 'token_hash']);
const SKIPPED_TABLES = new Set(['core.sessions', 'public.schema_migrations']);
const EXPORT_SCHEMAS = ['core', 'register', 'movements', 'inspections', 'faults', 'audit'];
const PAGE = 1000;

export interface ExportFile {
  name: string;
  rows: number;
  bytes: number;
  sha256: string;
}

export interface ExportManifest {
  product: 'NorthKit';
  kind: 'full' | 'person';
  madeAt: string;
  madeBy: string;
  /** Depots the export covers (the Administrator's scope). */
  notes: string[];
  files: ExportFile[];
}

function requireAdministrator(actor: ActorContext): void {
  if (!actor.administrator) throw new ForbiddenError('Only an Administrator can export data.');
}

interface TableRef {
  schema: string;
  name: string;
  columns: string[];
}

async function exportableTables(tx: Tx): Promise<TableRef[]> {
  const { rows } = await sql<{ schema: string; name: string; column: string }>`
    SELECT c.table_schema AS schema, c.table_name AS name, c.column_name AS column
      FROM information_schema.columns c
      JOIN pg_class pc ON pc.relname = c.table_name
      JOIN pg_namespace pn ON pn.oid = pc.relnamespace AND pn.nspname = c.table_schema
     WHERE c.table_schema = ANY (${EXPORT_SCHEMAS})
       AND pc.relkind IN ('r', 'p') AND NOT pc.relispartition
     ORDER BY c.table_schema, c.table_name, c.ordinal_position`.execute(tx);
  const tables = new Map<string, TableRef>();
  for (const r of rows) {
    const key = `${r.schema}.${r.name}`;
    if (SKIPPED_TABLES.has(key) || SECRET_COLUMNS.has(r.column)) continue;
    let t = tables.get(key);
    if (!t) tables.set(key, (t = { schema: r.schema, name: r.name, columns: [] }));
    t.columns.push(r.column);
  }
  return [...tables.values()];
}

function csvValue(v: unknown): string | number | boolean | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') return JSON.stringify(v);
  return v as string | number | boolean;
}

/** A table as CSV chunks, a page at a time, in a scoped read-only transaction per page. */
async function* tableCsv(
  db: Db,
  actor: ActorContext,
  table: TableRef,
  where: ReturnType<typeof sql> | null,
  counter: { rows: number; hash: ReturnType<typeof createHash>; bytes: number },
): AsyncGenerator<Uint8Array> {
  const encoder = new TextEncoder();
  const emit = (text: string) => {
    const bytes = encoder.encode(text);
    counter.hash.update(bytes);
    counter.bytes += bytes.length;
    return bytes;
  };
  yield emit(toCsv([table.columns]));
  const cols = sql.join(
    table.columns.map((c) => sql.ref(c)),
    sql`, `,
  );
  const from = sql`${sql.ref(table.schema)}.${sql.ref(table.name)}`;
  // Every table has a UUIDv7 id, so id order is time order. Pages follow the id (keyset):
  // each page is one index range however deep into the table, where OFFSET paging re-read
  // everything before it (S6-3: 8 minutes for 1.3 million audit events).
  let last: string | null = null;
  for (;;) {
    const after = last === null ? null : sql`id > ${last}`;
    const conditions = [where, after].filter(
      (x): x is NonNullable<typeof x> => x !== null && x !== undefined,
    );
    const filter = conditions.length ? sql`WHERE ${sql.join(conditions, sql` AND `)}` : sql``;
    const { rows } = await withScope(db, { ...scopeOf(actor), readOnly: true }, (tx) =>
      sql<
        Record<string, unknown>
      >`SELECT ${cols}, id AS __id FROM ${from} ${filter} ORDER BY id LIMIT ${PAGE}`.execute(tx),
    );
    if (!rows.length) break;
    counter.rows += rows.length;
    last = rows[rows.length - 1]!.__id as string;
    yield emit(toCsv(rows.map((r) => table.columns.map((c) => csvValue(r[c])))));
    if (rows.length < PAGE) break;
  }
}

async function auditExport(
  db: Db,
  actor: ActorContext,
  kind: 'full' | 'person',
  details: Record<string, unknown>,
) {
  await withScope(db, scopeOf(actor), (tx) =>
    tx
      .insertInto('audit.audit_events')
      .values({
        created_by: actor.userId,
        action: `exports.${kind}`,
        entity_type: kind === 'person' ? 'core.users' : 'core.organisations',
        entity_id: (details.userId as string | undefined) ?? null,
        site_id: null,
        after: JSON.stringify(details),
      })
      .execute(),
  );
}

function manifestEntry(manifest: ExportManifest): ZipEntry {
  return { name: 'manifest.json', chunks: textChunks([`${JSON.stringify(manifest, null, 2)}\n`]) };
}

/**
 * The full export (Administrator only): every table in every module as CSV, in one ZIP,
 * with manifest.json last. The audit event is written before the first byte, so a run that
 * stops part-way is still on record.
 */
export async function* fullExport(
  db: Db,
  actor: ActorContext,
  now = new Date(),
): AsyncGenerator<Uint8Array> {
  requireAdministrator(actor);
  const tables = await withScope(db, { ...scopeOf(actor), readOnly: true }, exportableTables);
  await auditExport(db, actor, 'full', { tables: tables.map((t) => `${t.schema}.${t.name}`) });
  const manifest: ExportManifest = {
    product: 'NorthKit',
    kind: 'full',
    madeAt: now.toISOString(),
    madeBy: actor.userId,
    notes: [
      'One CSV per table, UTF-8, header row first, every value as stored (timestamps in UTC).',
      'Not included: password hashes, two-factor secrets, session tokens and the sessions table.',
      'Each file is listed with its row count and the SHA-256 of its bytes before compression.',
      'Plain ZIP (not ZIP64): a single file over 4 GB would need splitting; none here is.',
    ],
    files: [],
  };
  function* entries(): Generator<ZipEntry> {
    for (const t of tables) {
      const counter = { rows: 0, hash: createHash('sha256'), bytes: 0 };
      const name = `${t.schema}/${t.name}.csv`;
      yield {
        name,
        chunks: tableCsv(db, actor, t, null, counter),
        onDone: () =>
          manifest.files.push({
            name,
            rows: counter.rows,
            bytes: counter.bytes,
            sha256: counter.hash.digest('hex'),
          }),
      };
    }
    yield manifestEntry(manifest);
  }
  yield* zip(entries(), now);
}

export interface PersonSummary {
  id: string;
  name: string;
  email: string;
  archived: boolean;
  /** Items they hold now (anonymising is refused while this is above 0). */
  holding: number;
  movements: number;
  inspections: number;
  auditEvents: number;
}

/** Who a person is and how much NorthKit holds about them (Administrator only). */
export async function personSummary(
  db: Db,
  actor: ActorContext,
  userId: string,
): Promise<PersonSummary> {
  requireAdministrator(actor);
  return withScope(db, { ...scopeOf(actor), readOnly: true }, async (tx) => {
    const user = await tx
      .selectFrom('core.users')
      .select(['id', 'display_name', 'email', 'archived_at'])
      .where('id', '=', userId)
      .executeTakeFirst();
    if (!user) throw new NotFoundError('User not found.');
    const counts = await sql<{
      holding: number;
      movements: number;
      inspections: number;
      audit: number;
    }>`
      SELECT (SELECT count(*) FROM register.items WHERE holder_user_id = ${userId} AND status = 'out')::int AS holding,
             (SELECT count(*) FROM movements.movements WHERE from_user_id = ${userId} OR to_user_id = ${userId} OR created_by = ${userId})::int AS movements,
             (SELECT count(*) FROM inspections.records WHERE inspector_user_id = ${userId} OR created_by = ${userId})::int AS inspections,
             (SELECT count(*) FROM audit.audit_events WHERE created_by = ${userId} OR entity_id = ${userId})::int AS audit`.execute(
      tx,
    );
    const c = counts.rows[0]!;
    return {
      id: user.id,
      name: user.display_name,
      email: user.email,
      archived: user.archived_at !== null,
      holding: c.holding,
      movements: c.movements,
      inspections: c.inspections,
      auditEvents: c.audit,
    };
  });
}

/** Everything held about one person, as a ZIP of CSVs with a manifest (Administrator only). */
export async function* personExport(
  db: Db,
  actor: ActorContext,
  userId: string,
  now = new Date(),
): AsyncGenerator<Uint8Array> {
  requireAdministrator(actor);
  const person = await personSummary(db, actor, userId);
  await auditExport(db, actor, 'person', { userId });
  const id = sql`${userId}::uuid`;
  const parts: { table: TableRef; where: ReturnType<typeof sql> }[] = [
    { table: { schema: 'core', name: 'users', columns: [] }, where: sql`id = ${id}` },
    { table: { schema: 'core', name: 'user_roles', columns: [] }, where: sql`user_id = ${id}` },
    { table: { schema: 'core', name: 'user_sites', columns: [] }, where: sql`user_id = ${id}` },
    {
      table: { schema: 'core', name: 'user_preferences', columns: [] },
      where: sql`user_id = ${id}`,
    },
    {
      table: { schema: 'core', name: 'saved_views', columns: [] },
      where: sql`owner_user_id = ${id} OR created_by = ${id}`,
    },
    {
      table: { schema: 'core', name: 'locations', columns: [] },
      where: sql`assigned_user_id = ${id}`,
    },
    {
      table: { schema: 'register', name: 'items', columns: [] },
      where: sql`holder_user_id = ${id}`,
    },
    {
      table: { schema: 'movements', name: 'movements', columns: [] },
      where: sql`from_user_id = ${id} OR to_user_id = ${id} OR created_by = ${id}`,
    },
    {
      table: { schema: 'inspections', name: 'records', columns: [] },
      where: sql`inspector_user_id = ${id} OR created_by = ${id}`,
    },
    {
      table: { schema: 'inspections', name: 'reminders', columns: [] },
      where: sql`to_user_id = ${id}`,
    },
    {
      table: { schema: 'faults', name: 'reports', columns: [] },
      where: sql`reporter_user_id = ${id} OR decided_by = ${id}`,
    },
    {
      table: { schema: 'audit', name: 'audit_events', columns: [] },
      where: sql`created_by = ${id} OR entity_id = ${id}`,
    },
  ];
  const all = await withScope(db, { ...scopeOf(actor), readOnly: true }, exportableTables);
  for (const p of parts) {
    const found = all.find((t) => t.schema === p.table.schema && t.name === p.table.name);
    p.table.columns = found?.columns ?? [];
  }
  const manifest: ExportManifest = {
    product: 'NorthKit',
    kind: 'person',
    madeAt: now.toISOString(),
    madeBy: actor.userId,
    notes: [
      `Everything NorthKit holds that names ${person.name} (${person.email}): their account without secrets, their roles and depots, their appearance choice and saved views, the van assigned to them, the kit they hold, every movement and inspection record they are part of, reminders sent to them, fault reports they made or decided, and audit events by them or about them.`,
      'Not included: password hash and two-factor secret (never exported) and session tokens.',
    ],
    files: [],
  };
  function* entries(): Generator<ZipEntry> {
    for (const p of parts) {
      if (!p.table.columns.length) continue;
      const counter = { rows: 0, hash: createHash('sha256'), bytes: 0 };
      const name = `${p.table.schema}/${p.table.name}.csv`;
      yield {
        name,
        chunks: tableCsv(db, actor, p.table, p.where, counter),
        onDone: () =>
          manifest.files.push({
            name,
            rows: counter.rows,
            bytes: counter.bytes,
            sha256: counter.hash.digest('hex'),
          }),
      };
    }
    yield manifestEntry(manifest);
  }
  yield* zip(entries(), now);
}

/**
 * Replaces a person with "Former user N" (Administrator only). The database refuses while
 * they hold kit and names it; that message is passed on as it is. Audited as users.anonymised.
 */
export async function anonymiseUser(db: Db, actor: ActorContext, userId: string): Promise<string> {
  requireAdministrator(actor);
  if (userId === actor.userId)
    throw new ConflictError('You can’t anonymise your own account while signed in to it.');
  const before = await personSummary(db, actor, userId);
  let name: string;
  try {
    const { rows } = await withScope(db, scopeOf(actor), (tx) =>
      sql<{ name: string }>`SELECT core.anonymise_user(${userId}::uuid) AS name`.execute(tx),
    );
    name = rows[0]!.name;
  } catch (error) {
    const e = error as { code?: string; message?: string };
    if (e.code === '23514') throw new ConflictError(e.message ?? 'This person still holds kit.');
    if (e.code === 'P0002') throw new NotFoundError('User not found.');
    throw error;
  }
  await withScope(db, scopeOf(actor), (tx) =>
    tx
      .insertInto('audit.audit_events')
      .values({
        created_by: actor.userId,
        action: 'users.anonymised',
        entity_type: 'core.users',
        entity_id: userId,
        site_id: null,
        after: JSON.stringify({
          formerUser: name,
          movements: before.movements,
          inspections: before.inspections,
        }),
      })
      .execute(),
  );
  return name;
}

export type { TableRef as ExportTable };
