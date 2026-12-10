import { withScope, type Db } from '@northkit/db';
import { z } from 'zod';
import { can, requirePermission, scopeOf, type ActorContext } from '../context';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors';
import { isUniqueViolation, parse } from './validation';

// Saved views on the server (S5-2, K54): a report's filters under a name, for the person
// who saved it or shared to a role. The database shows a person their own views and those
// of the roles they hold, lets them share only to a role they hold, and lets them remove
// their own and the shared ones they made (migration 0008). Saving needs reports.view;
// sharing to a role needs reports.create.

export const MAX_VIEWS_PER_LIST = 20;

export interface SavedView {
  id: string;
  name: string;
  /** The query part of the report's address, without `?`. */
  query: string;
  /** The role it is shared to, or null for a personal view. */
  roleName: string | null;
  /** The person may remove it. */
  removable: boolean;
}

const saveSchema = z.object({
  listPath: z.string().regex(/^\/[a-z0-9/_-]{0,120}$/, 'Not a report.'),
  name: z
    .string()
    .trim()
    .min(1, 'Give the view a name.')
    .max(40, 'Keep the name to 40 characters or fewer.'),
  query: z.string().max(2000, 'Too many filters to save.'),
  roleId: z.string().uuid().nullable().optional(),
});
export type SaveViewInput = z.input<typeof saveSchema>;

/** Filters in a fixed order, so the same filters always make the same view. */
export function normaliseQuery(query: string): string {
  const params = new URLSearchParams(query);
  params.delete('page');
  params.delete('panel');
  params.sort();
  return params.toString();
}

export async function listSavedViews(
  db: Db,
  actor: ActorContext,
  listPath: string,
): Promise<SavedView[]> {
  requirePermission(actor, 'reports.view');
  return withScope(db, { ...scopeOf(actor), readOnly: true }, async (tx) => {
    const rows = await tx
      .selectFrom('core.saved_views as v')
      .leftJoin('core.roles as r', 'r.id', 'v.role_id')
      .select([
        'v.id',
        'v.name',
        'v.query',
        'r.name as roleName',
        'v.owner_user_id',
        'v.created_by',
      ])
      .where('v.list_path', '=', listPath)
      .orderBy('v.role_id', 'asc')
      .orderBy('v.name')
      .execute();
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      query: r.query,
      roleName: r.roleName ?? null,
      removable: r.owner_user_id === actor.userId || r.created_by === actor.userId,
    }));
  });
}

export async function saveView(
  db: Db,
  actor: ActorContext,
  input: SaveViewInput,
): Promise<SavedView> {
  requirePermission(actor, 'reports.view');
  const v = parse(saveSchema, input);
  if (v.roleId && !can(actor, 'reports.create'))
    throw new ForbiddenError(
      'You can save views for yourself; sharing one needs Create on Reports.',
    );
  const query = normaliseQuery(v.query);
  if (!query)
    throw new ValidationError('Choose a filter first: a report with no filters is not a view.', {});
  return withScope(db, scopeOf(actor), async (tx) => {
    const count = await tx
      .selectFrom('core.saved_views')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .where('list_path', '=', v.listPath)
      .executeTakeFirstOrThrow();
    if (Number(count.n) >= MAX_VIEWS_PER_LIST)
      throw new ConflictError(
        `You can keep ${MAX_VIEWS_PER_LIST} views for a report. Remove one first.`,
      );
    try {
      const row = await tx
        .insertInto('core.saved_views')
        .values({
          owner_user_id: v.roleId ? null : actor.userId,
          role_id: v.roleId ?? null,
          list_path: v.listPath,
          name: v.name,
          query,
        })
        .returning(['id'])
        .executeTakeFirstOrThrow();
      const role = v.roleId
        ? await tx
            .selectFrom('core.roles')
            .select('name')
            .where('id', '=', v.roleId)
            .executeTakeFirst()
        : null;
      return { id: row.id, name: v.name, query, roleName: role?.name ?? null, removable: true };
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ValidationError('There is already a view with that name here.', {
          name: 'Choose another name.',
        });
      const code = (error as { code?: string }).code;
      if (code === '42501')
        throw new ForbiddenError('You don’t have permission to share views with a role.');
      throw error;
    }
  });
}

export async function removeView(db: Db, actor: ActorContext, id: string): Promise<void> {
  requirePermission(actor, 'reports.view');
  const result = await withScope(db, scopeOf(actor), (tx) =>
    tx.deleteFrom('core.saved_views').where('id', '=', id).executeTakeFirst(),
  );
  if (result.numDeletedRows === 0n)
    throw new NotFoundError('That view isn’t yours to remove, or has already gone.');
}
