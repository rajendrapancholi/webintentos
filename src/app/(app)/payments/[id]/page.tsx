import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { GatewayLogsPanel } from '@/components/domain/gateway-logs-panel';
import {
  OrderStatusBadge,
  PaymentStatusBadge,
} from '@/components/domain/status-badges';
import { PageHeader } from '@/components/shell/page-header';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatDateTime, formatInr } from '@/lib/format';
import { getPayment } from '@/services/payments.service';

export const metadata: Metadata = { title: 'Payment' };
export const dynamic = 'force-dynamic';

export default async function PaymentPage({
  params,
}: {
  params: Promise<{ reference: string }>;
}) {
  const { reference } = await params;
  const payment = await getPayment(reference);
  if (!payment) notFound();

  const rows: [string, React.ReactNode][] = [
    ['Amount', formatInr(payment.amountPaise)],
    ['Refunded', formatInr(payment.refundedPaise)],
    ['Method', payment.method],
    ['Created', formatDateTime(payment.createdAt)],
    [
      'Order',
      payment.order ? (
        <span key="o" className="inline-flex items-center gap-2">
          <span className="font-mono text-xs">{payment.order.number}</span>
          <OrderStatusBadge status={payment.order.status} />
        </span>
      ) : (
        '—'
      ),
    ],
    ['Customer', payment.order?.customerName ?? '—'],
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={payment.reference}
        description={
          payment.order
            ? `Order ${payment.order.number} · ${payment.order.customerName}`
            : 'No associated order'
        }
        actions={<PaymentStatusBadge status={payment.status} />}
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Summary</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
              {rows.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="tabular">{value}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>

        {payment.status === 'FAILED' ? (
          <Card>
            <CardHeader>
              <CardTitle>Failure (local record)</CardTitle>
            </CardHeader>
            <CardContent className="text-sm">
              <p>
                <code className="text-xs">{payment.failureCode}</code>
              </p>
              <p className="mt-1">{payment.failureReason}</p>
              <p className="mt-3 text-muted-foreground">
                This is the short record saved on our side. Fetch the gateway
                logs for the full trace.
              </p>
            </CardContent>
          </Card>
        ) : null}
      </div>

      <GatewayLogsPanel paymentId={payment.id} />
    </div>
  );
}
