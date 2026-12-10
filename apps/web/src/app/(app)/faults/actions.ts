'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import {
  decideFault,
  reportFault,
  type FaultDecisionInput,
  type FaultProblem,
} from '@northkit/core';
import type { FormState } from '@/lib/form-state';
import { formAction, optionalText, text } from '@/lib/server/actions';
import { db } from '@/lib/server/db';
import { requireSession, requestInfo } from '@/lib/server/session';
import { appUrl } from '@/lib/server/app-url';

export async function reportFaultAction(
  itemId: string,
  _s: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireSession();
  let faultId = '';
  const result = await formAction(form, async () => {
    const made = await reportFault(
      db(),
      session.actor,
      {
        itemId,
        problem: text(form, 'problem') as FaultProblem,
        details: optionalText(form, 'details') ?? '',
      },
      await appUrl(),
    );
    faultId = made.reportId;
  });
  if (faultId) {
    revalidatePath(`/items/${itemId}`);
    redirect(`/faults/${faultId}`);
  }
  return result;
}

export async function decideFaultAction(
  faultId: string,
  _s: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireSession();
  await requestInfo();
  return formAction(form, async () => {
    const kind = text(form, 'kind');
    const input: FaultDecisionInput =
      kind === 'no_fault'
        ? { kind: 'no_fault', note: text(form, 'note') }
        : kind === 'link'
          ? { kind: 'link', recordId: text(form, 'recordId') }
          : { kind: 'quarantine', note: optionalText(form, 'note') ?? undefined };
    const decided = await decideFault(db(), session.actor, faultId, input);
    revalidatePath(`/faults/${faultId}`);
    revalidatePath('/faults');
    revalidatePath('/');
    return { message: decided.message };
  });
}
