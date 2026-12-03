import { z } from 'zod';

import type { OrderStatus } from '@/types/db';
import { defineAction } from '@/engine/registry/registry';
import { V } from '@/engine/state/facts';
import { formatInr } from '@/lib/format';
import {
  explainFailure,
  fetchGatewayLogs,
  getPayment,
  listStoredLogs,
  refundPayment,
  reverseRefund,
  type FailureExplanation,
} from '@/services/payments.service';
import { nonEmpty } from './shared';

async function mustGetPayment(ref: string) {
  const payment = await getPayment(ref);
  if (!payment) throw new Error(`Payment ${ref} not found`);
  if (!payment.order) throw new Error(`Payment ${ref} has no order`);
  return { ...payment, order: payment.order };
}

export const paymentsFetchLogs = defineAction({
  name: 'payments.fetchLogs',
  description:
    'Fetch the detailed transaction logs of a payment from the payment gateway.',
  params: z.object({ ref: nonEmpty }),
  requires: ['payments:read_logs'],
  risk: 'low',
  mutates: false,
  label: (p) => `Fetch gateway logs for ${p.ref}`,
  bind: (e) => (e.paymentRef ? { ref: e.paymentRef } : null),
  pre: (p) => ({ view: V.payment(p.ref) }),
  eff: (p) => ({ 'logs.loaded': p.ref }),
  run: async (ctx, p) => {
    const payment = await mustGetPayment(p.ref);
    const logs = await fetchGatewayLogs(payment.id);
    ctx.memory[`logs:${p.ref}`] = logs;
    return { data: { paymentId: payment.id, count: logs.length, logs } };
  },
  verify: async (_ctx, p, result) => {
    const payment = await mustGetPayment(p.ref);
    const stored = await listStoredLogs(payment.id);
    const got = (result.data as { count: number }).count;
    return stored.length === got && got > 0
      ? {
          ok: true,
          message: `${got} log entries match the stored trace`,
          observed: got,
        }
      : {
          ok: false,
          message: `Gateway returned ${got} entries but ${stored.length} are stored`,
        };
  },
});

export const paymentsExplainFailure = defineAction({
  name: 'payments.explainFailure',
  description:
    'Explain why a payment failed, using the gateway logs that were just fetched.',
  params: z.object({ ref: nonEmpty }),
  requires: ['payments:read'],
  risk: 'low',
  mutates: false,
  label: (p) => `Explain why ${p.ref} failed`,
  bind: (e) => (e.paymentRef ? { ref: e.paymentRef } : null),
  pre: (p) => ({ view: V.payment(p.ref), 'logs.loaded': p.ref }),
  eff: (p) => ({ 'failure.explained': p.ref }),
  run: async (ctx, p) => {
    const logs = ctx.memory[`logs:${p.ref}`] as
      Awaited<ReturnType<typeof fetchGatewayLogs>> | undefined;
    if (!logs)
      throw new Error('Gateway logs were not loaded in an earlier step');
    const payment = await mustGetPayment(p.ref);
    if (payment.status !== 'FAILED')
      throw new Error(
        `Payment ${p.ref} did not fail (it is ${payment.status.toLowerCase()})`,
      );
    return { data: explainFailure(payment, logs) };
  },
  verify: async (_ctx, p, result) => {
    const payment = await mustGetPayment(p.ref);
    const expected = explainFailure(payment, await listStoredLogs(payment.id));
    const got = result.data as FailureExplanation;
    return got.code === expected.code
      ? {
          ok: true,
          message: `Cause confirmed against stored logs: ${got.code}`,
          observed: got.code,
        }
      : {
          ok: false,
          message: `Explained as ${got.code} but stored logs say ${expected.code}`,
        };
  },
});

export const paymentsExplainFromRecord = defineAction({
  name: 'payments.explainFromRecord',
  description:
    'Fallback: explain a failed payment from our own record when the gateway is unreachable.',
  params: z.object({ ref: nonEmpty }),
  requires: ['payments:read'],
  risk: 'low',
  mutates: false,
  fallbackFor: 'payments.explainFailure',
  label: (p) => `Explain ${p.ref} from local record`,
  bind: (e) => (e.paymentRef ? { ref: e.paymentRef } : null),
  pre: (p) => ({ view: V.payment(p.ref) }),
  eff: (p) => ({ 'failure.explained': p.ref }),
  run: async (_ctx, p) => {
    const payment = await mustGetPayment(p.ref);
    if (payment.status !== 'FAILED')
      throw new Error(
        `Payment ${p.ref} did not fail (it is ${payment.status.toLowerCase()})`,
      );
    return { data: explainFailure(payment) };
  },
  verify: async (_ctx, p, result) => {
    const payment = await mustGetPayment(p.ref);
    const got = result.data as FailureExplanation;
    return got.code === payment.failureCode
      ? {
          ok: true,
          message: `Matches the stored failure code ${got.code}`,
          observed: got.code,
        }
      : {
          ok: false,
          message: 'Explanation does not match the stored failure code',
        };
  },
});

export const paymentsRefund = defineAction({
  name: 'payments.refund',
  description: 'Refund a captured payment (fully, or a given amount in paise).',
  params: z.object({
    ref: nonEmpty,
    amountPaise: z.number().int().positive().optional(),
  }),
  requires: ['payments:refund'],
  risk: 'high',
  mutates: true,
  label: (p) =>
    `Refund ${p.ref}${p.amountPaise ? ` (${formatInr(p.amountPaise)})` : ''}`,
  bind: (e) =>
    e.paymentRef ? { ref: e.paymentRef, amountPaise: e.amountPaise } : null,
  pre: (p) => ({ view: V.payment(p.ref) }),
  eff: (p) => ({ 'payment.refunded': p.ref }),
  run: async (_ctx, p) => {
    const payment = await mustGetPayment(p.ref);
    const before = {
      paymentStatus: payment.status,
      refundedPaise: payment.refundedPaise,
      orderStatus: payment.order.status,
    };
    const { refundId, payment: updated } = await refundPayment(
      payment.id,
      p.amountPaise,
    );
    const amountPaise = updated.refundedPaise - payment.refundedPaise;
    return {
      data: { refundId, paymentId: payment.id, amountPaise },
      before,
      after: {
        paymentStatus: updated.status,
        refundedPaise: updated.refundedPaise,
        orderStatus:
          updated.status === 'REFUNDED' ? 'REFUNDED' : payment.order.status,
      },
    };
  },
  verify: async (_ctx, p, result) => {
    const payment = await mustGetPayment(p.ref);
    const before = result.before as { refundedPaise: number };
    const { amountPaise } = result.data as { amountPaise: number };
    return payment.refundedPaise === before.refundedPaise + amountPaise
      ? {
          ok: true,
          message: `${formatInr(amountPaise)} refunded; payment is ${payment.status.toLowerCase()}`,
          observed: payment.status,
        }
      : {
          ok: false,
          message: `Expected ${formatInr(before.refundedPaise + amountPaise)} refunded but found ${formatInr(payment.refundedPaise)}`,
        };
  },
  compensate: async (_ctx, _p, result) => {
    const { paymentId, amountPaise } = result.data as {
      paymentId: string;
      amountPaise: number;
    };
    const before = result.before as { orderStatus: OrderStatus };
    await reverseRefund(paymentId, amountPaise, before.orderStatus);
  },
});

export const paymentsActions = [
  paymentsFetchLogs,
  paymentsExplainFailure,
  paymentsExplainFromRecord,
  paymentsRefund,
];
