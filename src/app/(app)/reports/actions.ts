'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { paramsToRange } from '@/lib/dates';
import { buildSalesSummary, saveReport } from '@/services/reports.service';

export async function saveReportAction(formData: FormData) {
  const from = String(formData.get('from') ?? '');
  const to = String(formData.get('to') ?? '');
  const range = paramsToRange(from, to);
  if (!range.from || !range.to) redirect('/reports');

  const summary = await buildSalesSummary({ from: range.from, to: range.to });
  await saveReport({
    title: `Sales report ${from} to ${to}`,
    from: range.from,
    to: range.to,
    summary,
  });

  revalidatePath('/reports');
  redirect(`/reports?from=${from}&to=${to}`);
}
