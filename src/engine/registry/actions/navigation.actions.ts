import { z } from 'zod';

import { defineAction } from '@/engine/registry/registry';
import { PAGE_RESET, V } from '@/engine/state/facts';
import { urls } from '@/engine/state/urls';
import { paramsToRange } from '@/lib/dates';
import { listOrders } from '@/services/orders.service';
import { getPayment, listPayments } from '@/services/payments.service';
import { listProducts } from '@/services/products.service';
import { buildSalesSummary } from '@/services/reports.service';
import contractJson from '../../../../prisma/contract.json' with { type: 'json' };
import type { Models } from '../../../../prisma/contract.d';
import { nonEmpty, ymd } from './shared';

const orderStatus = (s?: string): OrderStatus | undefined =>
  ORDER_STATUSES.find((v) => v === s);
const paymentStatus = (s?: string): PaymentStatus | undefined =>
  PAYMENT_STATUSES.find((v) => v === s);


type OrderStatus = Models.public_Order['status'];
type PaymentStatus = Models.public_Payment['status'];

const valueSets = contractJson.storage.namespaces.public.entries.valueSet;
const ORDER_STATUSES = valueSets.OrderStatus.values as readonly OrderStatus[];
const PAYMENT_STATUSES = valueSets.PaymentStatus
  .values as readonly PaymentStatus[];

export const navProducts = defineAction({
  name: 'nav.products',
  description: 'Open the Products page.',
  params: z.object({}),
  requires: ['products:read'],
  risk: 'low',
  mutates: false,
  label: () => 'Open Products',
  bind: () => ({}),
  pre: () => ({}),
  eff: () => ({ view: V.products, ...PAGE_RESET }),
  run: async () => ({ ui: { type: 'navigate', url: urls.products() } }),
  verify: async () => {
    const n = (await listProducts()).length;
    return { ok: n > 0, message: `${n} products available`, observed: n };
  },
});

export const navOrders = defineAction({
  name: 'nav.orders',
  description:
    'Open the Orders page with optional date range and status filters.',
  params: z.object({
    from: ymd.optional(),
    to: ymd.optional(),
    status: z.string().optional(),
  }),
  requires: ['orders:read'],
  risk: 'low',
  mutates: false,
  label: (p) => (p.status || p.from ? 'Open Orders (filtered)' : 'Open Orders'),
  bind: (e) => ({
    from: e.range?.from,
    to: e.range?.to,
    status: e.orderStatus,
  }),
  pre: () => ({}),
  eff: (p) => ({ view: V.orders(p), ...PAGE_RESET }),
  run: async (_ctx, p) => ({ ui: { type: 'navigate', url: urls.orders(p) } }),
  verify: async (_ctx, p) => {
    const orders = await listOrders({
      ...paramsToRange(p.from, p.to),
      status: orderStatus(p.status),
    });
    return {
      ok: true,
      message: `${orders.length} orders match the filters`,
      observed: orders.length,
    };
  },
});

export const navPayments = defineAction({
  name: 'nav.payments',
  description: 'Open the Payments page, optionally filtered by status.',
  params: z.object({ status: z.string().optional() }),
  requires: ['payments:read'],
  risk: 'low',
  mutates: false,
  label: (p) =>
    p.status ? `Open Payments (${p.status.toLowerCase()})` : 'Open Payments',
  bind: (e) => ({ status: e.paymentStatus }),
  pre: () => ({}),
  eff: (p) => ({ view: V.payments(p.status), ...PAGE_RESET }),
  run: async (_ctx, p) => ({
    ui: { type: 'navigate', url: urls.payments(p.status) },
  }),
  verify: async (_ctx, p) => {
    const rows = await listPayments({ status: paymentStatus(p.status) });
    return {
      ok: true,
      message: `${rows.length} payments match the filter`,
      observed: rows.length,
    };
  },
});

export const navPayment = defineAction({
  name: 'nav.payment',
  description: 'Open the detail page of one payment.',
  params: z.object({ ref: nonEmpty }),
  requires: ['payments:read'],
  risk: 'low',
  mutates: false,
  label: (p) => `Open payment ${p.ref}`,
  bind: (e) => (e.paymentRef ? { ref: e.paymentRef } : null),
  pre: () => ({}),
  eff: (p) => ({ view: V.payment(p.ref), ...PAGE_RESET }),
  run: async (_ctx, p) => ({
    ui: { type: 'navigate', url: urls.payment(p.ref) },
  }),
  verify: async (_ctx, p) => {
    const payment = await getPayment(p.ref);
    return payment
      ? {
          ok: true,
          message: `Payment ${payment.reference} exists`,
          observed: payment.status,
        }
      : { ok: false, message: `Payment ${p.ref} not found` };
  },
});

export const navReports = defineAction({
  name: 'nav.reports',
  description: 'Open the Reports page for a date range.',
  params: z.object({ from: ymd, to: ymd }),
  requires: ['reports:read'],
  risk: 'low',
  mutates: false,
  label: (p) => `Open Reports (${p.from} to ${p.to})`,
  bind: (e) => (e.range ? { from: e.range.from, to: e.range.to } : null),
  pre: () => ({}),
  eff: (p: { from: string; to: string }) => ({
    view: V.reports(p),
    ...PAGE_RESET,
  }),
  run: async (_ctx, p: { from: string; to: string }) => ({
    ui: { type: 'navigate', url: urls.reports(p) },
  }),
  verify: async (_ctx, p) => {
    const range = paramsToRange(p.from, p.to);
    if (!range.from || !range.to || range.from >= range.to) {
      return { ok: false, message: 'The date range is invalid' };
    }
    const summary = await buildSalesSummary({ from: range.from, to: range.to });
    return {
      ok: true,
      message: `Summary ready: ${summary.orderCount} orders`,
      observed: summary.orderCount,
    };
  },
});

export const navigationActions = [
  navProducts,
  navOrders,
  navPayments,
  navPayment,
  navReports,
];
