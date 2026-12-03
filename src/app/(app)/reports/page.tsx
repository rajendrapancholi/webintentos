import type { Metadata } from 'next';

import { StatCard } from '@/components/domain/stat-card';
import { PageHeader } from '@/components/shell/page-header';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input, Label } from '@/components/ui/form-controls';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { lastMonthRange, paramsToRange, rangeToParams } from '@/lib/dates';
import { formatDate, formatDateTime, formatInr } from '@/lib/format';
import { first, type SearchParams } from '@/lib/params';
import {
  buildSalesSummary,
  listReports,
  type SalesSummary,
} from '@/services/reports.service';
import { saveReportAction } from './actions';

export const metadata: Metadata = { title: 'Reports' };
export const dynamic = 'force-dynamic';

function DailyBars({ data }: { data: SalesSummary['byDay'] }) {
  const max = Math.max(...data.map((d) => d.revenuePaise), 1);
  return (
    <div>
      <div
        className="flex h-40 items-end gap-1"
        role="img"
        aria-label="Daily revenue for the selected range"
      >
        {data.map((d) => (
          <div
            key={d.date}
            title={`${formatDate(d.date)}: ${formatInr(d.revenuePaise)}`}
            className="min-w-1 flex-1 rounded-t-sm bg-chart-1"
            style={{ height: `${Math.max((d.revenuePaise / max) * 100, 2)}%` }}
          />
        ))}
      </div>
      <div className="mt-2 flex justify-between text-xs text-muted-foreground">
        <span>{formatDate(data[0].date)}</span>
        <span>{formatDate(data[data.length - 1].date)}</span>
      </div>
    </div>
  );
}

// State URL : ?from=2026-10-01&to=2026-10-31 (default: last month)
export default async function ReportsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const sp = await searchParams;
  const fallback = lastMonthRange();
  const requested = paramsToRange(first(sp.from), first(sp.to));
  const range = {
    from: requested.from ?? fallback.from,
    to: requested.to ?? fallback.to,
  };
  const params = rangeToParams(range);

  const [summary, saved] = await Promise.all([
    buildSalesSummary(range),
    listReports(),
  ]);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Reports"
        description="Sales summary for a date range. Save it to keep a snapshot you can export."
      />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <form className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="from">From</Label>
            <Input
              id="from"
              name="from"
              type="date"
              defaultValue={params.from}
              className="w-40"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="to">To</Label>
            <Input
              id="to"
              name="to"
              type="date"
              defaultValue={params.to}
              className="w-40"
            />
          </div>
          <Button type="submit" variant="secondary">
            Update
          </Button>
        </form>

        <form action={saveReportAction}>
          <input type="hidden" name="from" value={params.from} />
          <input type="hidden" name="to" value={params.to} />
          <Button type="submit">Save report</Button>
        </form>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Revenue"
          value={formatInr(summary.revenuePaise)}
          hint="Captured payments"
        />
        <StatCard label="Orders" value={String(summary.orderCount)} />
        <StatCard label="Refunded" value={formatInr(summary.refundedPaise)} />
        <StatCard
          label="Failed payments"
          value={String(summary.byStatus.PAYMENT_FAILED ?? 0)}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Daily revenue</CardTitle>
          </CardHeader>
          <CardContent>
            {summary.byDay.length === 0 ? (
              <EmptyState
                title="No captured sales"
                description="There are no captured payments in this range."
              />
            ) : (
              <DailyBars data={summary.byDay} />
            )}
          </CardContent>
        </Card>

        <Card className="overflow-hidden">
          <CardHeader className="pb-3">
            <CardTitle>Top products</CardTitle>
          </CardHeader>
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Product</TableHead>
                <TableHead className="text-right">Units</TableHead>
                <TableHead className="text-right">Revenue</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {summary.topProducts.map((p) => (
                <TableRow key={p.name}>
                  <TableCell className="font-medium">{p.name}</TableCell>
                  <TableCell className="tabular text-right">
                    {p.units}
                  </TableCell>
                  <TableCell className="tabular text-right">
                    {formatInr(p.revenuePaise)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <CardHeader className="pb-3">
          <CardTitle>Saved reports</CardTitle>
          <CardDescription>
            Snapshots you saved. Export downloads a CSV.
          </CardDescription>
        </CardHeader>
        {saved.length === 0 ? (
          <EmptyState
            title="No saved reports yet"
            description="Choose Save report to keep a snapshot of the range above."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Report</TableHead>
                <TableHead>Saved</TableHead>
                <TableHead className="text-right">
                  <span className="sr-only">Export</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {saved.slice(0, 8).map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-medium">{r.title}</TableCell>
                  <TableCell className="tabular text-muted-foreground">
                    {formatDateTime(r.createdAt)}
                  </TableCell>
                  <TableCell className="text-right">
                    <a
                      href={`/api/reports/${r.id}/export`}
                      download
                      className="text-sm font-medium text-primary hover:underline"
                    >
                      Export CSV
                    </a>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
