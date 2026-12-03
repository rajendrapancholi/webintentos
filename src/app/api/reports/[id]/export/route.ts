import {
  getReport,
  reportToCsv,
  type SalesSummary,
} from '@/services/reports.service';

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const report = await getReport(id);
  if (!report) return new Response('Report not found', { status: 404 });

  return new Response(reportToCsv(report.data as SalesSummary), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="report-${id}.csv"`,
    },
  });
}
