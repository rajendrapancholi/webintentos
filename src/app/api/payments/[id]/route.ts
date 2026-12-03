import { GatewayTimeoutError } from '@/services/gateway.mock';
import {
  explainFailure,
  fetchGatewayLogs,
  getPayment,
} from '@/services/payments.service';

// both work reference (PAY-1042) or internal-id in id
export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const payment = await getPayment(id);
  if (!payment)
    return Response.json(
      { error: 'NOT_FOUND', message: 'Payment not found' },
      { status: 404 },
    );

  try {
    const logs = await fetchGatewayLogs(payment.id);
    const explanation =
      payment.status === 'FAILED' ? explainFailure(payment, logs) : null;
    return Response.json({ logs, explanation });
  } catch (e) {
    if (e instanceof GatewayTimeoutError) {
      return Response.json(
        { error: e.code, message: e.message },
        { status: 504 },
      );
    }
    throw e;
  }
}
