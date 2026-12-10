'use server';

import { revalidatePath } from 'next/cache';
import { resetAppearance, saveAppearance, type Density, type Theme } from '@northkit/core';
import type { FormState } from '@/lib/form-state';
import { formAction, text } from '@/lib/server/actions';
import { db } from '@/lib/server/db';
import { requireSession } from '@/lib/server/session';

// A person's appearance choice (S5-0b, K56): theme and density, saved for them alone and
// applied on sign-in. Reset to defaults clears the row, so the browser's own setting applies.

export async function saveAppearanceAction(_s: FormState, form: FormData): Promise<FormState> {
  const { actor } = await requireSession();
  return formAction(form, async () => {
    const saved = await saveAppearance(db(), actor, {
      theme: text(form, 'theme') as Theme,
      density: text(form, 'density') as Density,
    });
    revalidatePath('/', 'layout');
    return {
      message: `Saved: ${saved.theme === 'system' ? 'follow the device' : saved.theme} theme, ${saved.density} rows. It applies every time you sign in.`,
    };
  });
}

export async function resetAppearanceAction(_s: FormState, form: FormData): Promise<FormState> {
  const { actor } = await requireSession();
  return formAction(form, async () => {
    await resetAppearance(db(), actor);
    revalidatePath('/', 'layout');
    return {
      message: 'Back to the defaults: the theme follows your device and rows are comfortable.',
    };
  });
}
