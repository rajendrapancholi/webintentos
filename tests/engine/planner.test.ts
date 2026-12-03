import { describe, expect, it } from 'vitest';

import { planWorkflow, type PlanOptions } from '@/engine/planner/planner';
import { factsFromUrl } from '@/engine/state/facts';
import type { Entities, IntentKind } from '@/engine/types';

const NOW = new Date('2026-11-15T10:00:00Z'); // "last month" = October 2026
const run = (
  kind: IntentKind,
  entities: Entities,
  url = '/dashboard',
  options?: PlanOptions,
) => planWorkflow({ kind, entities, current: factsFromUrl(url, NOW), options });
const steps = (r: ReturnType<typeof run>) =>
  r.ok ? r.plan.steps.map((s) => s.action) : [];

const products = { productIds: ['p1', 'p2', 'p3'] };

describe('planner: compare products', () => {
  it('plans three steps from the dashboard', () => {
    expect(steps(run('compare_products', products))).toEqual([
      'nav.products',
      'products.select',
      'products.compare',
    ]);
  });

  it('skips navigation when already on Products (shortest depends on current state)', () => {
    expect(steps(run('compare_products', products, '/products'))).toEqual([
      'products.select',
      'products.compare',
    ]);
  });

  it('needs one step when the products are already selected', () => {
    expect(
      steps(run('compare_products', products, '/products?selected=p3,p1,p2')),
    ).toEqual(['products.compare']);
  });

  it('returns an empty plan when the comparison is already open', () => {
    const r = run(
      'compare_products',
      products,
      '/products/compare?ids=p3&ids=p2&ids=p1',
    );
    expect(r.ok && r.plan.alreadySatisfied).toBe(true);
    expect(steps(r)).toEqual([]);
  });

  it('asks for entities instead of guessing', () => {
    const r = run('compare_products', { productIds: ['p1'] });
    expect(r).toMatchObject({
      ok: false,
      reason: 'missing_entities',
      missing: ['productIds'],
    });
  });
});

describe('planner: payments', () => {
  const e = { paymentRef: 'PAY-1042' };

  it('explains a failure via the gateway logs', () => {
    expect(steps(run('explain_payment_failure', e))).toEqual([
      'nav.payment',
      'payments.fetchLogs',
      'payments.explainFailure',
    ]);
  });

  it('skips opening the payment when it is already open', () => {
    expect(
      steps(run('explain_payment_failure', e, '/payments/PAY-1042')),
    ).toEqual(['payments.fetchLogs', 'payments.explainFailure']);
  });

  it('never uses fallbacks in normal planning, but can when asked', () => {
    const noFallback = run('explain_payment_failure', e, '/dashboard', {
      excludeActions: ['payments.fetchLogs'],
    });
    expect(noFallback).toMatchObject({ ok: false, reason: 'no_path' });

    const withFallback = run('explain_payment_failure', e, '/dashboard', {
      excludeActions: ['payments.fetchLogs'],
      allowFallbacks: true,
    });
    expect(steps(withFallback)).toEqual([
      'nav.payment',
      'payments.explainFromRecord',
    ]);
  });

  it('plans a refund', () => {
    expect(steps(run('refund_payment', e))).toEqual([
      'nav.payment',
      'payments.refund',
    ]);
  });

  it('does the cheaper reversible step first: cancel before refund', () => {
    const r = run('cancel_and_refund', {
      orderNumber: 'ORD-2044',
      paymentRef: 'PAY-1044',
    });
    expect(steps(r)).toEqual([
      'nav.payment',
      'orders.cancel',
      'payments.refund',
    ]);
  });
});

describe('planner: reports and listings', () => {
  const range = { from: '2026-10-01', to: '2026-10-31' };

  it('plans open, save, export for a report', () => {
    expect(steps(run('prepare_report', { range }))).toEqual([
      'nav.reports',
      'reports.save',
      'reports.export',
    ]);
  });

  it('starts from the default Reports range (last month) without navigating', () => {
    expect(steps(run('prepare_report', { range }, '/reports'))).toEqual([
      'reports.save',
      'reports.export',
    ]);
  });

  it('navigates again when the open range differs', () => {
    expect(
      steps(
        run(
          'prepare_report',
          { range },
          '/reports?from=2026-09-01&to=2026-09-30',
        ),
      )[0],
    ).toBe('nav.reports');
  });

  it('plans filtered listings in one step', () => {
    expect(
      steps(run('show_orders', { range, orderStatus: 'PAYMENT_FAILED' })),
    ).toEqual(['nav.orders']);
    expect(steps(run('show_payments', { paymentStatus: 'FAILED' }))).toEqual([
      'nav.payments',
    ]);
  });
});

describe('planner: limits', () => {
  it('reports no_path when the needed action is excluded', () => {
    const r = run('refund_payment', { paymentRef: 'PAY-1' }, '/dashboard', {
      excludeActions: ['payments.refund'],
    });
    expect(r).toMatchObject({
      ok: false,
      reason: 'no_path',
      unmet: ['payment.refunded'],
    });
  });

  it('respects maxSteps', () => {
    expect(
      run('compare_products', products, '/dashboard', { maxSteps: 2 }),
    ).toMatchObject({ ok: false, reason: 'no_path' });
  });

  it('is deterministic', () => {
    const a = JSON.stringify(
      run('cancel_and_refund', { orderNumber: 'O', paymentRef: 'P' }),
    );
    const b = JSON.stringify(
      run('cancel_and_refund', { orderNumber: 'O', paymentRef: 'P' }),
    );
    expect(a).toBe(b);
  });
});

describe('planner: cancel order', () => {
  it('plans a single cancel step', () => {
    expect(steps(run('cancel_order', { orderNumber: 'ORD-2044' }))).toEqual([
      'orders.cancel',
    ]);
  });

  it('asks for the order number', () => {
    expect(run('cancel_order', {})).toMatchObject({
      ok: false,
      reason: 'missing_entities',
      missing: ['orderNumber'],
    });
  });
});
