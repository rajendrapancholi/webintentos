import { or } from '@prisma/orm-postgres/orm-client';
import type { OrderStatus, PaymentStatus } from '@/types/db';
import { db } from '@/lib/db';
import { gateway } from './gateway.mock';

// Lazy: DB client is not created on import, only on the first query.
const payments = () => db.orm.public.Payment;

// Only the order fields needed by the UI
const withOrder = () =>
  payments().include('order', (o) =>
    o.select('number', 'customerName', 'status'),
  );

export async function listPayments(filter: { status?: PaymentStatus } = {}) {
  const base = payments().include('order', (o) =>
    o.select('number', 'customerName'),
  );
  const filtered = filter.status ? base.where({ status: filter.status }) : base;
  return filtered.orderBy((p) => p.createdAt.desc()).all();
}

// Accepts either "PAY-1042" (reference) or internal ID
export async function getPayment(refOrId: string) {
  const normalized = refOrId.trim();
  const upperRef = normalized.toUpperCase();
  return withOrder()
    .where((p) =>
      or(
        p.reference.eq(normalized),
        p.reference.eq(upperRef),
        p.id.eq(normalized),
      ),
    )
    .first();
}

export async function getPaymentByOrderNumber(number: string) {
  const order = await db.orm.public.Order.first({ number });
  if (!order) return null;
  return withOrder().where({ orderId: order.id }).first();
}

// Detailed trace from the gateway. Can time out in chaos mode
export async function fetchGatewayLogs(paymentId: string) {
  return gateway.fetchLogs(paymentId);
}

// Reads directly from the DB, bypassing the gateway. Used only for verification.
export async function listStoredLogs(paymentId: string) {
  return db.orm.public.GatewayLog.where({ paymentId })
    .orderBy((l) => l.createdAt.asc())
    .all();
}

export type FailureExplanation = {
  source: 'gateway_logs' | 'local_record';
  code: string;
  cause: string;
  suggestion: string;
  evidence: string[];
};

const KNOWN_FAILURES: Record<string, { cause: string; suggestion: string }> = {
  '3DS_TIMEOUT': {
    cause: "The customer's bank did not complete the 3-D Secure check in time.",
    suggestion: 'Ask the customer to retry, or offer UPI instead of card.',
  },
  INSUFFICIENT_FUNDS: {
    cause: 'The account did not have enough balance for this payment.',
    suggestion: 'Ask the customer to use another payment method.',
  },
  CARD_DECLINED: {
    cause: 'The card issuer declined the transaction.',
    suggestion: 'Ask the customer to contact their bank or try another card.',
  },
};

type PaymentFailureInfo = {
  failureCode: string | null;
  failureReason: string | null;
};
type LogInfo = { level: string; code: string | null; message: string };

/**
 * Determines the failure reason using deterministic rules (no LLM).
 * Gives a detailed answer if logs are available (gateway_logs), otherwise falls back to a less detailed answer from the local record.
 */
export function explainFailure(
  payment: PaymentFailureInfo,
  logs?: LogInfo[],
): FailureExplanation {
  const trouble = logs?.filter((l) => l.level !== 'INFO') ?? [];
  const lastTrouble = trouble[trouble.length - 1];
  const code = lastTrouble?.code ?? payment.failureCode ?? 'UNKNOWN';
  const known = KNOWN_FAILURES[code];

  return {
    source: logs ? 'gateway_logs' : 'local_record',
    code,
    cause:
      known?.cause ??
      payment.failureReason ??
      'The gateway did not give a reason.',
    suggestion:
      known?.suggestion ?? 'Check the gateway dashboard or retry the payment.',
    evidence: logs
      ? trouble.map((l) => l.message)
      : payment.failureReason
        ? [payment.failureReason]
        : [],
  };
}

export async function refundPayment(paymentId: string, amountPaise?: number) {
  const payment = await payments().firstOrThrow({ id: paymentId });

  if (payment.status !== 'CAPTURED') {
    throw new Error(
      `Payment ${payment.reference} is ${payment.status.toLowerCase()}; only captured payments can be refunded`,
    );
  }
  const refundable = payment.amountPaise - payment.refundedPaise;
  const amount = amountPaise ?? refundable;
  if (amount <= 0 || amount > refundable) {
    throw new Error('Refund amount exceeds the refundable balance');
  }

  const { refundId } = await gateway.refund(payment.id, amount); // Timeout or decline can happen here

  const updated = await db.transaction(async (tx) => {
    const current = await tx.orm.public.Payment.firstOrThrow({
      id: payment.id,
    });
    const newRefunded = current.refundedPaise + amount;
    const fullyRefunded = newRefunded >= current.amountPaise;

    const p = await tx.orm.public.Payment.where({ id: current.id }).update({
      refundedPaise: newRefunded,
      status: fullyRefunded ? 'REFUNDED' : current.status,
    });
    if (!p) throw new Error(`Payment ${current.reference} disappeared`);

    if (fullyRefunded) {
      await tx.orm.public.Order.where({ id: current.orderId }).update({
        status: 'REFUNDED',
      });
    }
    return p;
  });

  return { refundId, payment: updated };
}

/** Compensation for rollback: undoes a refund. */
export async function reverseRefund(
  paymentId: string,
  amountPaise: number,
  restoreOrderStatus: OrderStatus,
) {
  return db.transaction(async (tx) => {
    const current = await tx.orm.public.Payment.firstOrThrow({ id: paymentId });

    const payment = await tx.orm.public.Payment.where({ id: paymentId }).update(
      {
        refundedPaise: current.refundedPaise - amountPaise,
        status: 'CAPTURED',
      },
    );
    if (!payment) throw new Error(`Payment ${current.reference} disappeared`);

    await tx.orm.public.Order.where({ id: payment.orderId }).update({
      status: restoreOrderStatus,
    });
    return payment;
  });
}
