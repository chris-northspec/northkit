import { withScope, type Db, type Density, type Theme } from '@northkit/db';
export type { Density, Theme } from '@northkit/db';
import { z } from 'zod';
import { scopeOf, type ActorContext } from '../context';
import { parse } from './validation';

// A person's own appearance choice (S5-0b, K56): theme and density, kept on the server so
// it follows them to every device, loaded with the session and set on the page before it
// draws. The database lets only that person read or change their row (migration 0008), so
// the service needs no permission beyond being signed in. Reset to defaults removes the row.

export const THEMES = ['system', 'light', 'dark'] as const;
export const DENSITIES = ['comfortable', 'compact'] as const;

export interface Appearance {
  theme: Theme;
  density: Density;
}

export const DEFAULT_APPEARANCE: Appearance = { theme: 'system', density: 'comfortable' };

export const appearanceSchema = z.object({
  theme: z.enum(THEMES, { message: 'Choose system, light or dark.' }),
  density: z.enum(DENSITIES, { message: 'Choose comfortable or compact.' }),
});
export type AppearanceInput = z.input<typeof appearanceSchema>;

/** The person's saved choice, or null when they use the defaults. */
export async function getAppearance(db: Db, actor: ActorContext): Promise<Appearance | null> {
  const row = await withScope(db, { ...scopeOf(actor), readOnly: true }, (tx) =>
    tx
      .selectFrom('core.user_preferences')
      .select(['theme', 'density'])
      .where('user_id', '=', actor.userId)
      .executeTakeFirst(),
  );
  return row ?? null;
}

export async function saveAppearance(
  db: Db,
  actor: ActorContext,
  input: AppearanceInput,
): Promise<Appearance> {
  const v = parse(appearanceSchema, input);
  await withScope(db, scopeOf(actor), async (tx) => {
    const updated = await tx
      .updateTable('core.user_preferences')
      .set({ theme: v.theme, density: v.density })
      .where('user_id', '=', actor.userId)
      .executeTakeFirst();
    if (updated.numUpdatedRows === 0n)
      await tx
        .insertInto('core.user_preferences')
        .values({ user_id: actor.userId, theme: v.theme, density: v.density })
        .execute();
  });
  return v;
}

/** Reset to defaults: the row goes, and the device's own settings apply again. */
export async function resetAppearance(db: Db, actor: ActorContext): Promise<void> {
  await withScope(db, scopeOf(actor), (tx) =>
    tx.deleteFrom('core.user_preferences').where('user_id', '=', actor.userId).execute(),
  );
}
