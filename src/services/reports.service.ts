import { db } from '@/lib/db';

const orm = () => db.orm.public;

export type SalesSummary = {
  range: { from: string; to: string }; // ISO, to exclusive
  orderCount: number;
  revenuePaise: number; // only captured payments
  refundedPaise: number;
  byStatus: Record<string, number>;
  topProducts: { name: string; units: number; revenuePaise: number }[];
  byDay: { date: string; orders: number; revenuePaise: number }[];
};

export async function buildSalesSummary(range: {
  from: Date;
  to: Date;
}): Promise<SalesSummary> {
  const orders = await orm()
    .Order.where((o) => o.createdAt.gte(range.from))
    .where((o) => o.createdAt.lt(range.to))
    .include('items')
    .include('payment')
    .orderBy((o) => o.createdAt.asc())
    .all();

  const productIds = [
    ...new Set(orders.flatMap((o) => o.items.map((i) => i.productId))),
  ];
  const productRows =
    productIds.length === 0
      ? []
      : await orm()
          .Product.where((p) => p.id.in(productIds))
          .select('id', 'name')
          .all();
  const productName = new Map(productRows.map((p) => [p.id, p.name]));

  const byStatus: Record<string, number> = {};
  const products = new Map<string, { units: number; revenuePaise: number }>();
  const days = new Map<string, { orders: number; revenuePaise: number }>();
  let revenuePaise = 0;
  let refundedPaise = 0;

  for (const order of orders) {
    byStatus[order.status] = (byStatus[order.status] ?? 0) + 1;
    refundedPaise += order.payment?.refundedPaise ?? 0;

    const counted =
      order.payment &&
      order.payment.status !== 'FAILED' &&
      order.payment.status !== 'PENDING';
    if (!counted || !order.payment) continue;

    revenuePaise += order.payment.amountPaise;

    for (const item of order.items) {
      const name = productName.get(item.productId) ?? 'Unknown product';
      const p = products.get(name) ?? { units: 0, revenuePaise: 0 };
      p.units += item.quantity;
      p.revenuePaise += item.quantity * item.unitPricePaise;
      products.set(name, p);
    }

    const day = order.createdAt.toISOString().slice(0, 10);
    const d = days.get(day) ?? { orders: 0, revenuePaise: 0 };
    d.orders += 1;
    d.revenuePaise += order.payment.amountPaise;
    days.set(day, d);
  }

  return {
    range: { from: range.from.toISOString(), to: range.to.toISOString() },
    orderCount: orders.length,
    revenuePaise,
    refundedPaise,
    byStatus,
    topProducts: [...products]
      .map(([name, v]) => ({ name, ...v }))
      .sort((a, b) => b.revenuePaise - a.revenuePaise)
      .slice(0, 5),
    byDay: [...days].map(([date, v]) => ({ date, ...v })),
  };
}

export async function saveReport(input: {
  title: string;
  from: Date;
  to: Date;
  summary: SalesSummary;
}) {
  return orm().Report.create({
    title: input.title,
    rangeFrom: input.from,
    rangeTo: input.to,
    data: input.summary,
  });
}

export async function getReport(id: string) {
  return orm().Report.first({ id });
}

export async function deleteReport(id: string) {
  await orm().Report.where({ id }).deleteAndCount();
}

export async function listReports() {
  return orm()
    .Report.orderBy((r) => r.createdAt.desc())
    .all();
}

const inr = (paise: number) => (paise / 100).toFixed(2);
const csv = (v: string) =>
  /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;

export function reportToCsv(s: SalesSummary): string {
  return [
    'section,label,orders_or_units,revenue_inr',
    `summary,orders,${s.orderCount},`,
    `summary,revenue,,${inr(s.revenuePaise)}`,
    `summary,refunded,,${inr(s.refundedPaise)}`,
    ...s.topProducts.map(
      (p) => `top_product,${csv(p.name)},${p.units},${inr(p.revenuePaise)}`,
    ),
    ...s.byDay.map((d) => `day,${d.date},${d.orders},${inr(d.revenuePaise)}`),
  ].join('\n');
}
