import { z } from 'zod';

import { defineAction } from '@/engine/registry/registry';
import type { OrderStatus } from '@/types/db';
import {
  cancelOrder,
  getOrderByNumber,
  setOrderStatus,
} from '@/services/orders.service';
import { nonEmpty } from './shared';

export const ordersCancel = defineAction({
  name: 'orders.cancel',
  description: 'Cancel an order that has not been delivered yet.',
  params: z.object({ orderNumber: nonEmpty }),
  requires: ['orders:cancel'],
  risk: 'medium',
  mutates: true,
  label: (p) => `Cancel order ${p.orderNumber}`,
  bind: (e) => (e.orderNumber ? { orderNumber: e.orderNumber } : null),
  pre: () => ({}),
  eff: (p) => ({ 'order.cancelled': p.orderNumber }),
  run: async (_ctx, p) => {
    const { before, after } = await cancelOrder(p.orderNumber);
    return {
      data: { orderNumber: p.orderNumber },
      before: { orderStatus: before },
      after: { orderStatus: after },
    };
  },
  verify: async (_ctx, p) => {
    const order = await getOrderByNumber(p.orderNumber);
    return order?.status === 'CANCELLED'
      ? {
          ok: true,
          message: `Order ${p.orderNumber} is cancelled`,
          observed: order.status,
        }
      : {
          ok: false,
          message: `Order ${p.orderNumber} is ${order?.status ?? 'missing'}, not cancelled`,
        };
  },
  compensate: async (_ctx, p, result) => {
    const before = result.before as { orderStatus: OrderStatus };
    await setOrderStatus(p.orderNumber, before.orderStatus);
  },
});

export const ordersActions = [ordersCancel];
