'use server';

import { revalidatePath } from 'next/cache';
import { removeView, saveView } from '@northkit/core';
import type { FormState } from '@/lib/form-state';
import { formAction, text } from '@/lib/server/actions';
import { db } from '@/lib/server/db';
import { requireSession } from '@/lib/server/session';

// Saved report views on the server (S5-2, K54): a person's own, or shared to a role by someone
// with Create on Reports. The service and the database's policies check again.

export async function saveViewAction(_s: FormState, form: FormData): Promise<FormState> {
  const { actor } = await requireSession();
  return formAction(form, async () => {
    const listPath = text(form, 'listPath');
    const share = text(form, 'share');
    const view = await saveView(db(), actor, {
      listPath,
      name: text(form, 'name'),
      query: text(form, 'query'),
      roleId: share || undefined,
    });
    revalidatePath(listPath);
    return {
      message: view.roleName
        ? `“${view.name}” saved for every ${view.roleName}.`
        : `“${view.name}” saved.`,
    };
  });
}

/** The remove button on a view: a plain form, so it works as a button. */
export async function removeViewButtonAction(form: FormData): Promise<void> {
  const { actor } = await requireSession();
  try {
    await removeView(db(), actor, text(form, 'id'));
  } catch {
    // Already gone, or not theirs: the list below shows what is there.
  }
  revalidatePath(text(form, 'listPath'));
}

export async function removeViewAction(_s: FormState, form: FormData): Promise<FormState> {
  const { actor } = await requireSession();
  return formAction(form, async () => {
    await removeView(db(), actor, text(form, 'id'));
    revalidatePath(text(form, 'listPath'));
    return { message: 'View removed.' };
  });
}
