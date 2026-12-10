'use server';

import { redirect } from 'next/navigation';
import {
  FaultReportRefused,
  MAX_FAULT_PHOTO_BYTES,
  submitPublicFault,
  ValidationError,
  type FaultProblem,
} from '@northkit/core';
import { db } from '@/lib/server/db';
import { requestInfo } from '@/lib/server/session';
import { appUrl } from '@/lib/server/app-url';

// The no-login fault report (S5-4). A plain form post, so it works without JavaScript: on
// success it redirects to the thank-you page; on a problem, back to the form with the message
// and what was typed (never the photo) in the address. The service checks the code's signature,
// the depot's switch and the limits, and logs every attempt with the caller's address.

function text(form: FormData, name: string, max: number): string {
  const v = form.get(name);
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

export async function publicFaultAction(code: string, form: FormData): Promise<void> {
  const problem = text(form, 'problem', 40) as FaultProblem;
  const details = text(form, 'details', 2000);
  const name = text(form, 'name', 120);
  const phone = text(form, 'phone', 40);
  const back = (error: string, field?: string) => {
    const q = new URLSearchParams({ error, problem, details, name, phone });
    if (field) q.set('field', field);
    redirect(`/i/${encodeURIComponent(code)}?${q.toString()}#main`);
  };
  const file = form.get('photo');
  let photo: { bytes: Buffer } | null = null;
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_FAULT_PHOTO_BYTES)
      back('The photo is over 5 MB. Choose a smaller one, or send the report without it.', 'photo');
    photo = { bytes: Buffer.from(await file.arrayBuffer()) };
  }
  const { ipAddress } = await requestInfo();
  let reference: string;
  try {
    const made = await submitPublicFault(db(), code, { problem, details, name, phone }, photo, {
      ipAddress,
      appUrl: await appUrl(),
    });
    reference = made.reference;
  } catch (error) {
    if (error instanceof FaultReportRefused) {
      if (error.reason === 'invalid' || error.reason === 'unavailable')
        redirect(`/i/${encodeURIComponent(code)}`);
      back(error.message);
    }
    if (error instanceof ValidationError) {
      const [field] = Object.keys(error.fields);
      back(Object.values(error.fields)[0] ?? error.message, field);
    }
    throw error;
  }
  redirect(`/i/${encodeURIComponent(code)}/thanks?ref=${encodeURIComponent(reference)}`);
}
