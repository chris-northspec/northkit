import { withScope } from '@northkit/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ActorContext } from '../src/context';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../src/errors';
import {
  DEFAULT_APPEARANCE,
  getAppearance,
  resetAppearance,
  saveAppearance,
} from '../src/services/preferences';
import {
  MAX_VIEWS_PER_LIST,
  listSavedViews,
  normaliseQuery,
  removeView,
  saveView,
} from '../src/services/saved-views';
import { fixtures, type Fixtures } from './fixtures';

// S5-0b (A39): a person's appearance choice is saved for them, loaded on sign-in and cleared by
// Reset to defaults; only they can change it. S5-2 (A47): saved report views belong to one
// person or are shared to a role, and nobody sees another person's.

let f: Fixtures;
let siteA: string;
let manager: ActorContext;
let other: ActorContext;
let viewer: ActorContext;
let supervisorRoleId: string;

beforeAll(async () => {
  f = fixtures();
  siteA = await f.site(`PA${f.tag}`, 'Preferences depot');
  const mgr = await f.user({ roles: ['kit_manager'], siteIds: [siteA] });
  const oth = await f.user({ roles: ['supervisor'], siteIds: [siteA] });
  const view = await f.user({ roles: ['viewer'], siteIds: [siteA] });
  manager = await f.actor(mgr.id);
  other = await f.actor(oth.id);
  viewer = await f.actor(view.id);
  supervisorRoleId = (
    await f.admin.query<{ id: string }>(`SELECT id FROM core.roles WHERE code = 'supervisor'`)
  ).rows[0]!.id;
});
afterAll(async () => f.close());

describe('appearance (A39)', () => {
  it('is nothing until saved, then loads for the same person and is cleared by reset', async () => {
    expect(await getAppearance(f.db, manager)).toBeNull();
    const saved = await saveAppearance(f.db, manager, { theme: 'dark', density: 'compact' });
    expect(saved).toEqual({ theme: 'dark', density: 'compact' });
    expect(await getAppearance(f.db, manager)).toEqual({ theme: 'dark', density: 'compact' });
    // Saving again updates the one row.
    await saveAppearance(f.db, manager, { theme: 'light', density: 'compact' });
    expect(await getAppearance(f.db, manager)).toEqual({ theme: 'light', density: 'compact' });
    const { rows } = await f.admin.query<{ n: string }>(
      'SELECT count(*) AS n FROM core.user_preferences WHERE user_id = $1',
      [manager.userId],
    );
    expect(Number(rows[0]!.n)).toBe(1);
    // Someone else sees their own (none), not the manager's.
    expect(await getAppearance(f.db, other)).toBeNull();
    await resetAppearance(f.db, manager);
    expect(await getAppearance(f.db, manager)).toBeNull();
    expect(DEFAULT_APPEARANCE).toEqual({ theme: 'system', density: 'comfortable' });
  });

  it('refuses a theme or density that is not offered', async () => {
    await expect(
      saveAppearance(f.db, manager, { theme: 'sepia' as never, density: 'compact' }),
    ).rejects.toThrow(ValidationError);
  });

  it('a person cannot write another person’s row (the database keeps them to their own)', async () => {
    await expect(
      withScope(f.db, { siteIds: [siteA], userId: manager.userId }, (tx) =>
        tx
          .insertInto('core.user_preferences')
          .values({ user_id: other.userId, theme: 'dark', density: 'compact' })
          .execute(),
      ),
    ).rejects.toThrow(/row-level security/);
  });
});

describe('saved report views (A47)', () => {
  const list = '/reports/kit-register';

  it('normalises a query so the same filters save once', () => {
    expect(normaliseQuery('status=out&kind=Power+tool&page=3')).toBe('kind=Power+tool&status=out');
    expect(normaliseQuery('?page=1')).toBe('');
  });

  it('is personal unless shared to a role, and visible accordingly', async () => {
    const mine = await saveView(f.db, manager, {
      listPath: list,
      name: 'Out at Ash',
      query: 'status=out&page=2',
    });
    expect(mine).toMatchObject({
      name: 'Out at Ash',
      query: 'status=out',
      roleName: null,
      removable: true,
    });
    const shared = await saveView(f.db, manager, {
      listPath: list,
      name: 'Hired-in only',
      query: 'ownership=hired_in',
      roleId: supervisorRoleId,
    });
    expect(shared.roleName).toBe('Supervisor');
    const managerSees = await listSavedViews(f.db, manager, list);
    expect(managerSees.map((v) => v.name)).toContain('Out at Ash');
    // The person who shared it sees it too, so they can take it back.
    expect(managerSees.find((v) => v.name === 'Hired-in only')).toMatchObject({
      roleName: 'Supervisor',
      removable: true,
    });
    const supervisorSees = await listSavedViews(f.db, other, list);
    expect(supervisorSees.map((v) => v.name)).toEqual(['Hired-in only']);
    expect(supervisorSees[0]!.removable).toBe(false);
    await expect(removeView(f.db, other, shared.id)).rejects.toThrow(NotFoundError);
    await removeView(f.db, manager, shared.id);
    expect(await listSavedViews(f.db, other, list)).toEqual([]);
  });

  it('refuses a duplicate name, an empty query, sharing without reports.create and too many views', async () => {
    const path = '/reports/quarantined';
    await saveView(f.db, manager, { listPath: path, name: 'Old ones', query: 'from=2026-01-01' });
    await expect(
      saveView(f.db, manager, { listPath: path, name: ' old ones ', query: 'to=2026-02-01' }),
    ).rejects.toThrow(ValidationError);
    await expect(
      saveView(f.db, manager, { listPath: path, name: 'Nothing', query: 'page=2' }),
    ).rejects.toThrow(ValidationError);
    await expect(
      saveView(f.db, other, {
        listPath: path,
        name: 'Shared by a supervisor',
        query: 'kind=x',
        roleId: supervisorRoleId,
      }),
    ).rejects.toThrow(ForbiddenError);
    await expect(listSavedViews(f.db, viewer, path)).resolves.toBeDefined();
    for (let i = 1; i < MAX_VIEWS_PER_LIST; i += 1)
      await saveView(f.db, manager, { listPath: path, name: `View ${i}`, query: `page=1&n=${i}` });
    await expect(
      saveView(f.db, manager, { listPath: path, name: 'One too many', query: 'n=99' }),
    ).rejects.toThrow(ConflictError);
  });
});
