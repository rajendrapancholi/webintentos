import { z } from 'zod';

import { defineAction } from '@/engine/registry/registry';
import { V } from '@/engine/state/facts';
import { urls } from '@/engine/state/urls';
import { paramsToRange } from '@/lib/dates';
import {
  buildSalesSummary,
  deleteReport,
  getReport,
  reportToCsv,
  saveReport,
  type SalesSummary,
} from '@/services/reports.service';
import { rangeKey, ymd } from './shared';

const rangeSchema = z.object({ from: ymd, to: ymd });

function toRange(p: { from: string; to: string }) {
  const r = paramsToRange(p.from, p.to);
  if (!r.from || !r.to || r.from >= r.to)
    throw new Error('The date range is invalid');
  return { from: r.from, to: r.to };
}

export const reportsSave = defineAction({
  name: 'reports.save',
  description:
    'Save a snapshot of the sales report for the date range that is open.',
  params: rangeSchema,
  requires: ['reports:create'],
  risk: 'low',
  mutates: true,
  label: (p) => `Save report (${p.from} to ${p.to})`,
  bind: (e) => (e.range ? { from: e.range.from, to: e.range.to } : null),
  pre: (p) => ({ view: V.reports(p) }),
  eff: (p) => ({ 'report.saved': rangeKey(p) }),
  run: async (ctx, p) => {
    const range = toRange(p);
    const summary = await buildSalesSummary(range);
    const report = await saveReport({
      title: `Sales report ${p.from} to ${p.to}`,
      ...range,
      summary,
    });
    ctx.memory[`report:${rangeKey(p)}`] = report.id;
    return {
      data: { reportId: report.id, orderCount: summary.orderCount },
      before: null,
      after: { reportId: report.id },
    };
  },
  verify: async (_ctx, p, result) => {
    const { reportId, orderCount } = result.data as {
      reportId: string;
      orderCount: number;
    };
    const stored = await getReport(reportId);
    const range = toRange(p);
    const sameRange =
      stored?.rangeFrom.getTime() === range.from.getTime() &&
      stored.rangeTo.getTime() === range.to.getTime();
    const stats = stored?.data as SalesSummary | undefined;
    return stored && sameRange && stats?.orderCount === orderCount
      ? {
          ok: true,
          message: `Report saved with ${orderCount} orders`,
          observed: reportId,
        }
      : {
          ok: false,
          message: 'The saved report does not match the requested range',
        };
  },
  compensate: async (_ctx, _p, result) => {
    await deleteReport((result.data as { reportId: string }).reportId);
  },
});

export const reportsExport = defineAction({
  name: 'reports.export',
  description: 'Export the saved report as a CSV download.',
  params: rangeSchema,
  requires: ['reports:export'],
  risk: 'low',
  mutates: false,
  label: (p) => `Export report as CSV (${p.from} to ${p.to})`,
  bind: (e) => (e.range ? { from: e.range.from, to: e.range.to } : null),
  pre: (p) => ({ 'report.saved': rangeKey(p) }),
  eff: (p) => ({ 'report.exported': rangeKey(p) }),
  run: async (ctx, p) => {
    const id = ctx.memory[`report:${rangeKey(p)}`] as string | undefined;
    if (!id)
      throw new Error('No saved report found for this range in this workflow');
    return {
      ui: { type: 'download', url: urls.reportExport(id) },
      data: { reportId: id },
    };
  },
  verify: async (_ctx, _p, result) => {
    const report = await getReport(
      (result.data as { reportId: string }).reportId,
    );
    if (!report)
      return { ok: false, message: 'The saved report no longer exists' };
    const lines = reportToCsv(report.data as SalesSummary).split('\n').length;
    return lines > 1
      ? {
          ok: true,
          message: `CSV ready with ${lines - 1} data rows`,
          observed: lines - 1,
        }
      : { ok: false, message: 'The CSV is empty' };
  },
});

export const reportsActions = [reportsSave, reportsExport];
