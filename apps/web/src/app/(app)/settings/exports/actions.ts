'use server';

import { revalidatePath } from 'next/cache';
import { anonymiseUser, ValidationError } from '@northkit/core';
import type { FormState } from '@/lib/form-state';
import { formAction, text } from '@/lib/server/actions';
import { db } from '@/lib/server/db';
import { requireSession } from '@/lib/server/session';

export async function anonymiseAction(_s: FormState, form: FormData): Promise<FormState> {
  const { actor } = await requireSession();
  return formAction(form, async () => {
    const userId = text(form, 'user');
    if (!userId) throw new ValidationError('Choose the person.', { user: 'Choose a person.' });
    if (text(form, 'confirm') !== 'ANONYMISE')
      throw new ValidationError('Type ANONYMISE in capitals to confirm.', {
        confirm: 'Type ANONYMISE.',
      });
    const name = await anonymiseUser(db(), actor, userId);
    revalidatePath('/users');
    return {
      message: `Done. That person is now “${name}” everywhere; their history keeps its records.`,
    };
  });
}
