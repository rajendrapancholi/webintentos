import type { Metadata } from 'next';
import Link from 'next/link';

import {
  OrderStatusBadge,
  ORDER_STATUSES,
} from '@/components/domain/status-badges';
import { PageHeader } from '@/components/shell/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input, Label, Select } from '@/components/ui/form-controls';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { paramsToRange } from '@/lib/dates';
import { formatDate, formatInr } from '@/lib/format';
import { first, type SearchParams } from '@/lib/params';
import { listOrders } from '@/services/orders.service';

export const metadata: Metadata = { title: 'Orders' };
export const dynamic = 'force-dynamic';

// State URL : ?from=2026-10-01&to=2026-10-31&status=PAID
export default async function OrdersPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const sp = await searchParams;
  const from = first(sp.from);
  const to = first(sp.to);
  const status = ORDER_STATUSES.find((s) => s === first(sp.status));

  const orders = await listOrders({ ...paramsToRange(from, to), status });

  return (
    <div>
      <PageHeader
        title="Orders"
        description={`${orders.length} ${orders.length === 1 ? 'order' : 'orders'} found`}
      />

      <form className="mb-4 flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="from">From</Label>
          <Input
            id="from"
            name="from"
            type="date"
            defaultValue={from}
            className="w-40"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="to">To</Label>
          <Input
            id="to"
            name="to"
            type="date"
            defaultValue={to}
            className="w-40"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="status">Status</Label>
          <Select
            id="status"
            name="status"
            defaultValue={status ?? ''}
            className="w-44"
          >
            <option value="">All statuses</option>
            {ORDER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s.replace('_', ' ').toLowerCase()}
              </option>
            ))}
          </Select>
        </div>
        <Button type="submit" variant="secondary">
          Apply
        </Button>
      </form>

      <Card className="overflow-hidden">
        {orders.length === 0 ? (
          <EmptyState
            title="No orders in this range"
            description="Widen the dates or clear the status filter."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Order</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Items</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Payment</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders.map((o) => (
                <TableRow key={o.id}>
                  <TableCell className="font-mono text-xs">
                    {o.number}
                  </TableCell>
                  <TableCell>{o.customerName}</TableCell>
                  <TableCell className="tabular text-muted-foreground">
                    {formatDate(o.createdAt)}
                  </TableCell>
                  <TableCell
                    className="text-muted-foreground"
                    title={o.items
                      .map((i) => `${i.quantity} x ${i.product?.name}`)
                      .join(', ')}
                  >
                    {o.items.length} {o.items.length === 1 ? 'item' : 'items'}
                  </TableCell>
                  <TableCell className="tabular text-right">
                    {formatInr(o.totalPaise)}
                  </TableCell>
                  <TableCell>
                    {o.payment ? (
                      <Link
                        href={`/payments/${o.payment.reference}`}
                        className="font-mono text-xs text-primary hover:underline"
                      >
                        {o.payment.reference}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </TableCell>
                  <TableCell>
                    <OrderStatusBadge status={o.status} />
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