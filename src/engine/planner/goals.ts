import { rangeKey } from '@/engine/registry/actions/shared';
import { V } from '@/engine/state/facts';
import type { Entities, Facts, IntentKind } from '@/engine/types';

export type GoalResult =
  { ok: true; goal: Facts } | { ok: false; missing: string[] };

/**
 * Defines what an intent means: the target state the app needs to reach.
 * The interpreter (rule parser or LLM) only provides the kind and entities; the goal is built here.
 */
export function goalFor(kind: IntentKind, e: Entities): GoalResult {
  const need = (ok: boolean, name: string) => (ok ? [] : [name]);

  switch (kind) {
    case 'compare_products': {
      const missing = need((e.productIds?.length ?? 0) >= 2, 'productIds');
      return missing.length
        ? { ok: false, missing }
        : { ok: true, goal: { view: V.compare(e.productIds!) } };
    }
    case 'explain_payment_failure':
      return e.paymentRef
        ? { ok: true, goal: { 'failure.explained': e.paymentRef } }
        : { ok: false, missing: ['paymentRef'] };
    case 'prepare_report':
      return e.range
        ? { ok: true, goal: { 'report.exported': rangeKey(e.range) } }
        : { ok: false, missing: ['range'] };
    case 'refund_payment':
      return e.paymentRef
        ? { ok: true, goal: { 'payment.refunded': e.paymentRef } }
        : { ok: false, missing: ['paymentRef'] };
    case 'cancel_order':
      return e.orderNumber
        ? { ok: true, goal: { 'order.cancelled': e.orderNumber } }
        : { ok: false, missing: ['orderNumber'] };
    case 'cancel_and_refund': {
      const missing = [
        ...need(!!e.orderNumber, 'orderNumber'),
        ...need(!!e.paymentRef, 'paymentRef'),
      ];
      return missing.length
        ? { ok: false, missing }
        : {
            ok: true,
            goal: {
              'order.cancelled': e.orderNumber!,
              'payment.refunded': e.paymentRef!,
            },
          };
    }
    case 'show_orders':
      return {
        ok: true,
        goal: {
          view: V.orders({
            from: e.range?.from,
            to: e.range?.to,
            status: e.orderStatus,
          }),
        },
      };
    case 'show_payments':
      return { ok: true, goal: { view: V.payments(e.paymentStatus) } };
  }
}
