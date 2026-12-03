import type { OrderStatus } from '@/types/db';
import { db } from '@/lib/db';

const orm = db.orm.public;

export type OrderFilter = {
  from?: Date; // inclusive
  to?: Date; // exclusive
  status?: OrderStatus;
};

export async function listOrders(filter: OrderFilter = {}) {
  const { from, to, status } = filter;

  const base = orm.Order.include('items', (items) =>
    items.include('product', (p) => p.select('name', 'category')),
  ).include('payment', (p) => p.select('reference', 'status'));

  const byStatus = status ? base.where({ status }) : base;
  const byFrom = from ? byStatus.where((o) => o.createdAt.gte(from)) : byStatus;
  const byTo = to ? byFrom.where((o) => o.createdAt.lt(to)) : byFrom;

  return byTo.orderBy((o) => o.createdAt.desc()).all();
}

const CANCELLABLE: OrderStatus[] = ['PENDING', 'PAID', 'SHIPPED'];

export async function getOrderByNumber(number: string) {
  return orm.Order.first({ number });
}

export async function cancelOrder(number: string) {
  const order = await getOrderByNumber(number);
  if (!order) throw new Error(`Order ${number} not found`);
  if (!CANCELLABLE.includes(order.status)) {
    throw new Error(
      `Order ${number} is ${order.status.toLowerCase().replace('_', ' ')} and cannot be cancelled`,
    );
  }
  const updated = await orm.Order.where({ id: order.id }).update({
    status: 'CANCELLED',
  });
  if (!updated) throw new Error(`Order ${number} not found`);
  return { number, before: order.status, after: updated.status };
}

export async function setOrderStatus(number: string, status: OrderStatus) {
  const updated = await orm.Order.where({ number }).update({ status });
  if (!updated) throw new Error(`Order ${number} not found`);
  return updated;
}

export async function listCancellableOrders(limit = 6) {
  const captured = await orm.Payment.where({ status: 'CAPTURED' })
    .select('orderId')
    .all();
  const orderIds = captured.map((p) => p.orderId);
  if (orderIds.length === 0) return [];

  return orm.Order.where((o) => o.status.in(CANCELLABLE))
    .where((o) => o.id.in(orderIds))
    .include('payment', (p) => p.select('reference'))
    .orderBy((o) => o.createdAt.desc())
    .limit(limit)
    .all();
}
