import type { Metadata } from 'next';
import Link from 'next/link';

import { PaymentStatusBadge } from '@/components/domain/status-badges';
import { StatCard } from '@/components/domain/stat-card';
import { PageHeader } from '@/components/shell/page-header';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { lastMonthRange, rangeToParams } from '@/lib/dates';
import { formatDate, formatInr } from '@/lib/format';
import { listPayments } from '@/services/payments.service';
import { buildSalesSummary } from '@/services/reports.service';
import { connection } from 'next/server';
import { Suspense } from 'react';

export const metadata: Metadata = { title: 'Dashboard' };

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-sm text-muted-foreground">
          Loading dashboard...
        </div>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}

async function DashboardContent() {
  await connection();
  const range = lastMonthRange();
  const label = rangeToParams(range);
  const [summary, failed] = await Promise.all([
    buildSalesSummary(range),
    listPayments({ status: 'FAILED' }),
  ]);

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description={`Last month: ${formatDate(range.from)} to ${formatDate(label.to)}`}
      />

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
          hint="Orders with a failed payment"
        />
      </div>

      <Card className="mt-6 overflow-hidden">
        <CardHeader className="pb-3">
          <CardTitle>Recent failed payments</CardTitle>
        </CardHeader>
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Payment</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {failed.slice(0, 5).map((p) => (
              <TableRow key={p.id}>
                <TableCell>
                  <Link
                    href={`/payments/${p.reference}`}
                    className="font-mono text-xs font-medium text-primary hover:underline"
                  >
                    {p.reference}
                  </Link>
                </TableCell>
                <TableCell>{p.order?.customerName ?? '—'}</TableCell>
                <TableCell className="tabular text-right">
                  {formatInr(p.amountPaise)}
                </TableCell>
                <TableCell>
                  <PaymentStatusBadge status={p.status} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
