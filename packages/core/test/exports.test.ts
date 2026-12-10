import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ActorContext } from '../src/context';
import { ConflictError, ForbiddenError } from '../src/errors';
import { crc32, textChunks, zip, type ExportManifest } from '../src';
import { anonymiseUser, fullExport, personExport, personSummary } from '../src/services/exports';
import { createItem } from '../src/services/items';
import { listKinds } from '../src/services/kinds';
import { checkIn, checkOut } from '../src/services/movements';
import { fixtures, type Fixtures } from './fixtures';

// S5-3 (A45, A46): the full export is one ZIP of every table, streamed, with a manifest whose
// row counts and SHA-256 checksums match the files; a person's data can be exported and the
// person anonymised, but not while they hold kit. Administrators only; every run audited.

let f: Fixtures;
let siteA: string;
let storeA: string;
let admin: ActorContext;
let manager: ActorContext;
let kindId: string;

async function collect(gen: AsyncGenerator<Uint8Array>): Promise<Buffer> {
  const parts: Uint8Array[] = [];
  for await (const p of gen) parts.push(p);
  return Buffer.concat(parts);
}

/** Reads a ZIP made by zip(): local headers with data descriptors, deflate, then a central directory. */
function unzip(buf: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  // Walk the central directory for sizes and offsets.
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  expect(eocd).toBeGreaterThan(0);
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i += 1) {
    expect(buf.readUInt32LE(p)).toBe(0x02014b50);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const compressed = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const offset = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    // Local header: fixed 30 bytes + name + extra.
    expect(buf.readUInt32LE(offset)).toBe(0x04034b50);
    const lName = buf.readUInt16LE(offset + 26);
    const lExtra = buf.readUInt16LE(offset + 28);
    const start = offset + 30 + lName + lExtra;
    const data = buf.subarray(start, start + compressed);
    const bytes = method === 8 ? inflateRawSync(data) : Buffer.from(data);
    expect(crc32(bytes) >>> 0).toBe(crc);
    files.set(name, bytes);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

beforeAll(async () => {
  f = fixtures();
  siteA = await f.site(`XA${f.tag}`, 'Exports depot');
  storeA = (
    await f.admin.query<{ id: string }>(
      `INSERT INTO core.locations (site_id, kind, code, name) VALUES ($1, 'store', 'STORE', 'Store') RETURNING id`,
      [siteA],
    )
  ).rows[0]!.id;
  const adm = await f.user({ roles: ['admin'], allSites: true, mfa: true });
  const mgr = await f.user({ roles: ['kit_manager'], siteIds: [siteA] });
  admin = await f.actor(adm.id);
  manager = await f.actor(mgr.id);
  kindId = (await listKinds(f.db, manager)).find((k) => k.name === 'Power tool')!.id;
});
afterAll(async () => f.close());

describe('the ZIP writer', () => {
  it('writes a readable archive with correct checksums', async () => {
    const buf = await collect(
      zip([
        { name: 'a.txt', chunks: textChunks(['hello ', 'world\n']) },
        { name: 'dir/b.csv', chunks: textChunks(['x,y\n', '1,2\n']) },
      ]),
    );
    const files = unzip(buf);
    expect(files.get('a.txt')!.toString()).toBe('hello world\n');
    expect(files.get('dir/b.csv')!.toString()).toBe('x,y\n1,2\n');
  });
});

describe('the full export (A45)', () => {
  it('is for Administrators only', async () => {
    await expect(collect(fullExport(f.db, manager))).rejects.toThrow(ForbiddenError);
  });

  it(
    'holds every table as CSV with a manifest whose counts and checksums match, and leaves secrets out',
    { timeout: 60_000 },
    async () => {
      const item = await createItem(f.db, manager, {
        siteId: siteA,
        kindId,
        assetNumber: `XP1${f.tag}`,
        locationId: storeA,
      });
      const buf = await collect(fullExport(f.db, admin));
      const files = unzip(buf);
      const manifest = JSON.parse(files.get('manifest.json')!.toString()) as ExportManifest;
      expect(manifest.kind).toBe('full');
      const names = manifest.files.map((x) => x.name);
      for (const must of [
        'core/users.csv',
        'core/sites.csv',
        'register/items.csv',
        'movements/movements.csv',
        'inspections/records.csv',
        'faults/reports.csv',
        'audit/audit_events.csv',
      ])
        expect(names).toContain(must);
      expect(names).not.toContain('core/sessions.csv');
      expect(names.some((x) => /_y\d{4}m\d{2}/.test(x))).toBe(false);
      for (const entry of manifest.files) {
        const bytes = files.get(entry.name)!;
        expect(bytes, entry.name).toBeTruthy();
        expect(createHash('sha256').update(bytes).digest('hex'), entry.name).toBe(entry.sha256);
        expect(bytes.length, entry.name).toBe(entry.bytes);
        const lines = bytes
          .toString('utf8')
          .split('\n')
          .filter((l) => l.length);
        // A header plus one line per row (no field in these tables holds a newline).
        if (!['register/items.csv', 'audit/audit_events.csv'].includes(entry.name))
          expect(lines.length - 1, entry.name).toBe(entry.rows);
      }
      const users = files.get('core/users.csv')!.toString();
      expect(users.split('\n')[0]).not.toMatch(/password_hash|mfa_secret_encrypted/);
      expect(users).not.toContain('$argon2');
      expect(files.get('register/items.csv')!.toString()).toContain(item.asset_number);
      const { rows } = await f.admin.query<{ n: string }>(
        `SELECT count(*) AS n FROM audit.audit_events WHERE action = 'exports.full' AND created_by = $1`,
        [admin.userId],
      );
      expect(Number(rows[0]!.n)).toBeGreaterThanOrEqual(1);
    },
  );
});

describe('a person’s data (A46)', () => {
  it('exports everything held about them, and anonymising is refused while they hold kit', async () => {
    const person = await f.user({ roles: ['operative'], siteIds: [siteA] });
    const actor = await f.actor(person.id);
    const item = await createItem(f.db, manager, {
      siteId: siteA,
      kindId,
      assetNumber: `XP2${f.tag}`,
      locationId: storeA,
    });
    await checkOut(f.db, actor, { itemId: item.id, destination: { kind: 'me' } });

    const summary = await personSummary(f.db, admin, person.id);
    expect(summary).toMatchObject({ email: person.email, holding: 1 });
    expect(summary.movements).toBeGreaterThanOrEqual(1);

    const files = unzip(await collect(personExport(f.db, admin, person.id)));
    const manifest = JSON.parse(files.get('manifest.json')!.toString()) as ExportManifest;
    expect(manifest.kind).toBe('person');
    const users = files.get('core/users.csv')!.toString();
    expect(users).toContain(person.email);
    expect(users).not.toContain('$argon2');
    expect(manifest.files.find((x) => x.name === 'core/users.csv')!.rows).toBe(1);
    expect(files.get('movements/movements.csv')!.toString()).toContain(item.id);
    expect(files.get('register/items.csv')!.toString()).toContain(item.asset_number);

    await expect(anonymiseUser(f.db, manager, person.id)).rejects.toThrow(ForbiddenError);
    const err = await anonymiseUser(f.db, admin, person.id).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect((err as Error).message).toContain('still holds 1 item');
    expect((err as Error).message).toContain(item.asset_number);
    expect((err as Error).message).toMatch(/Check it in/);

    // After the kit is back, the person becomes "Former user N" and history reads that name.
    await checkIn(f.db, actor, { itemId: item.id });
    const name = await anonymiseUser(f.db, admin, person.id);
    expect(name).toMatch(/^Former user \d+$/);
    const { rows } = await f.admin.query<{
      display_name: string;
      email: string;
      archived_at: Date | null;
    }>('SELECT display_name, email, archived_at FROM core.users WHERE id = $1', [person.id]);
    expect(rows[0]).toMatchObject({ display_name: name });
    expect(rows[0]!.email).toMatch(/^former-user-\d+@anonymised\.invalid$/);
    expect(rows[0]!.archived_at).not.toBeNull();
    const audit = await f.admin.query<{ action: string }>(
      `SELECT action FROM audit.audit_events WHERE action IN ('users.anonymised', 'exports.person') AND entity_id = $1`,
      [person.id],
    );
    expect(audit.rows.map((r) => r.action).sort()).toEqual(['exports.person', 'users.anonymised']);
  });

  it('refuses to anonymise the signed-in Administrator', async () => {
    await expect(anonymiseUser(f.db, admin, admin.userId)).rejects.toThrow(ConflictError);
  });
});
