'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import {
  addCertificate,
  recordInspection,
  ValidationError,
  type RecordInspectionInput,
} from '@northkit/core';
import type { FormState } from '@/lib/form-state';
import { formAction, optionalText, text } from '@/lib/server/actions';
import { db } from '@/lib/server/db';
import { requireSession } from '@/lib/server/session';

// Server actions for Safe to use (S4). A person records what was found; the services check
// who may, and the database applies the rules (quarantine, clearing, due dates) and keeps
// every record for good. Nothing here decides a result.

async function fileBytes(form: FormData, name: string): Promise<Uint8Array | null> {
  const file = form.get(name);
  if (!(file instanceof File) || file.size === 0) return null;
  return new Uint8Array(await file.arrayBuffer());
}

/** Records an inspection result, with the report or certificate attached if one was chosen. */
export async function recordInspectionAction(_s: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  let itemId = '';
  const result = await formAction(form, async () => {
    itemId = text(form, 'itemId');
    const inspectorKind = text(form, 'inspector') === 'external' ? 'external' : 'me';
    const input: RecordInspectionInput = {
      itemId,
      scheduleId: optionalText(form, 'scheduleId'),
      ruleType: text(form, 'ruleType') as RecordInspectionInput['ruleType'],
      title: optionalText(form, 'title') ?? undefined,
      result: text(form, 'result') as RecordInspectionInput['result'],
      inspectedOn: text(form, 'inspectedOn'),
      inspector:
        inspectorKind === 'external'
          ? {
              kind: 'external',
              name: text(form, 'inspectorName'),
              company: optionalText(form, 'inspectorCompany'),
            }
          : { kind: 'me' },
      notes: optionalText(form, 'notes'),
      defectNotes: optionalText(form, 'defectNotes'),
      correctsRecordId: optionalText(form, 'correctsRecordId'),
    };
    const upload = await fileBytes(form, 'certificate');
    const certTitle = optionalText(form, 'certificateTitle');
    if (upload && !certTitle)
      throw new ValidationError('Say what the attached file is.', {
        certificateTitle: 'For example Thorough examination report.',
      });
    const recorded = await recordInspection(db(), session.actor, input);
    if (upload && certTitle)
      await addCertificate(
        db(),
        session.actor,
        {
          itemId,
          recordId: recorded.recordId,
          title: certTitle,
          issuer: input.inspector.kind === 'external' ? input.inspector.company : null,
          reference: optionalText(form, 'certificateReference'),
          issuedOn: input.inspectedOn,
          expiresOn: optionalText(form, 'certificateExpiresOn'),
        },
        upload,
      );
    revalidatePath(`/items/${itemId}`);
    revalidatePath('/inspections');
    revalidatePath('/');
    return { message: recorded.message };
  });
  if (result.message && itemId) redirect(`/items/${itemId}?recorded=1#safe-heading`);
  return result;
}

/** Keeps a certificate or report against the item, outside an inspection record. */
export async function addCertificateAction(
  itemId: string,
  _s: FormState,
  form: FormData,
): Promise<FormState> {
  const session = await requireSession();
  return formAction(form, async () => {
    const upload = await fileBytes(form, 'certificate');
    if (!upload)
      throw new ValidationError('Choose the certificate file.', {
        certificate: 'A PDF or a photo of it.',
      });
    const cert = await addCertificate(
      db(),
      session.actor,
      {
        itemId,
        title: text(form, 'title'),
        issuer: optionalText(form, 'issuer'),
        reference: optionalText(form, 'reference'),
        issuedOn: text(form, 'issuedOn'),
        expiresOn: optionalText(form, 'expiresOn'),
        replacesId: optionalText(form, 'replacesId'),
      },
      upload,
    );
    revalidatePath(`/items/${itemId}`);
    revalidatePath('/inspections');
    return { message: `${cert.title} kept against the item.` };
  });
}
