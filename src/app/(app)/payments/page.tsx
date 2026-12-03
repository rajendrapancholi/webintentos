import type { Metadata } from "next";
import Link from "next/link";

import {
  PaymentStatusBadge,
  PAYMENT_STATUSES,
} from "@/components/domain/status-badges";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Label, Select } from "@/components/ui/form-controls";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime, formatInr } from "@/lib/format";
import { first, type SearchParams } from "@/lib/params";
import { listPayments } from "@/services/payments.service";
import { connection } from 'next/server';

export const metadata: Metadata = { title: "Payments" };

// State URL: ?status=FAILED
export default async function PaymentsPage({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const sp = await searchParams;
  const status = PAYMENT_STATUSES.find((s) => s === first(sp.status));
  const payments = await listPayments({ status });

  return (
    <div>
      <PageHeader title="Payments" description={`${payments.length} ${payments.length === 1 ? "payment" : "payments"} found`} />

      <form className="mb-4 flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="status">Status</Label>
          <Select id="status" name="status" defaultValue={status ?? ""} className="w-44">
            <option value="">All statuses</option>
            {PAYMENT_STATUSES.map((s) => (
              <option key={s} value={s}>{s.toLowerCase()}</option>
            ))}
          </Select>
        </div>
        <Button type="submit" variant="secondary">Apply</Button>
      </form>

      <Card className="overflow-hidden">
        {payments.length === 0 ? (
          <EmptyState title="No payments found" description="Clear the status filter to see all payments." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Payment</TableHead>
                <TableHead>Order</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Method</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payments.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>
                    <Link href={`/payments/${p.reference}`} className="font-mono text-xs font-medium text-primary hover:underline">
                      {p.reference}
                    </Link>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{p.order?.number}</TableCell>
                  <TableCell>{p.order?.customerName}</TableCell>
                  <TableCell className="text-muted-foreground">{p.method}</TableCell>
                  <TableCell className="tabular text-right">{formatInr(p.amountPaise)}</TableCell>
                  <TableCell className="tabular text-muted-foreground">{formatDateTime(p.createdAt)}</TableCell>
                  <TableCell><PaymentStatusBadge status={p.status} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}