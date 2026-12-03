import { NextResponse } from 'next/server';

import { fetchGatewayLogs, getPayment } from '@/services/payments.service';

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const payment = await getPayment(id);

    if (!payment) {
      return NextResponse.json(
        { error: `Payment not found: ${id}` },
        { status: 404 },
      );
    }

    const logs = await fetchGatewayLogs(payment.id);
    return NextResponse.json({ logs });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to fetch gateway logs';
    const isTimeout = /timeout|timed out|abort/i.test(message);

    return NextResponse.json(
      { error: message },
      { status: isTimeout ? 504 : 502 },
    );
  }
}
