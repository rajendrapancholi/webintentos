import { describe, expect, it } from 'vitest';

import { prepareWorkflow } from '@/engine/pipeline';
import type { Entities, IntentKind, Role } from '@/engine/types';

const prepare = (
  kind: IntentKind,
  entities: Entities,
  role: Role,
  currentUrl = '/dashboard',
) => prepareWorkflow({ kind, entities, role, currentUrl });

const refund = { paymentRef: 'PAY-1044' };

describe('prepareWorkflow: intent -> plan -> validate -> permissions', () => {
  it('admin refund is ready', () => {
    const r = prepare('refund_payment', refund, 'ADMIN');
    expect(r.status).toBe('ready');
    expect(r.plan?.steps.map((s) => s.action)).toEqual([
      'nav.payment',
      'payments.refund',
    ]);
    expect(r.validation?.ok).toBe(true);
  });

  it('support refund needs approval', () => {
    const r = prepare('refund_payment', refund, 'SUPPORT');
    expect(r.status).toBe('needs_approval');
    expect(r.message).toContain('approval');
  });

  it('viewer refund is denied and no alternative exists', () => {
    const r = prepare('refund_payment', refund, 'VIEWER');
    expect(r.status).toBe('denied');
    expect(r.message).toContain('payments:refund');
    expect(r.plan?.steps.map((s) => s.action)).toContain('payments.refund');
    expect(r.replannedFrom).toBeUndefined();
  });

  it('viewer asking why a payment failed gets a plan around the denied logs step', () => {
    const r = prepare(
      'explain_payment_failure',
      { paymentRef: 'PAY-1042' },
      'VIEWER',
    );
    expect(r.status).toBe('ready');
    expect(r.plan?.steps.map((s) => s.action)).toEqual([
      'nav.payment',
      'payments.explainFromRecord',
    ]);
    expect(r.replannedFrom?.decision).toBe('deny');
    expect(
      r.replannedFrom?.steps.find((s) => s.decision === 'deny')?.action,
    ).toBe('payments.fetchLogs');
  });

  it('support gets the full gateway-log plan without any replanning', () => {
    const r = prepare(
      'explain_payment_failure',
      { paymentRef: 'PAY-1042' },
      'SUPPORT',
    );
    expect(r.plan?.steps.map((s) => s.action)).toEqual([
      'nav.payment',
      'payments.fetchLogs',
      'payments.explainFailure',
    ]);
    expect(r.replannedFrom).toBeUndefined();
  });

  it('viewer cannot prepare a report', () => {
    const r = prepare(
      'prepare_report',
      { range: { from: '2026-10-01', to: '2026-10-31' } },
      'VIEWER',
    );
    expect(r.status).toBe('denied');
  });

  it('support cancel-and-refund: cancel allowed, refund waits for approval', () => {
    const r = prepare(
      'cancel_and_refund',
      { orderNumber: 'ORD-2044', paymentRef: 'PAY-1044' },
      'SUPPORT',
    );
    expect(r.status).toBe('needs_approval');
    expect(r.verdict?.steps.map((s) => s.decision)).toEqual([
      'allow',
      'allow',
      'needs_approval',
    ]);
  });

  it('asks for missing entities', () => {
    const r = prepare('explain_payment_failure', {}, 'ADMIN');
    expect(r).toMatchObject({
      status: 'missing_entities',
      missing: ['paymentRef'],
    });
  });

  it('says so when the app is already in the requested state', () => {
    const r = prepare(
      'show_payments',
      { paymentStatus: 'FAILED' },
      'VIEWER',
      '/payments?status=FAILED',
    );
    expect(r.status).toBe('ready');
    expect(r.plan?.steps).toHaveLength(0);
    expect(r.message).toContain('already');
  });

  it('viewers can compare products', () => {
    expect(
      prepare('compare_products', { productIds: ['a', 'b'] }, 'VIEWER').status,
    ).toBe('ready');
  });
});

describe('prepareWorkflow: cancel order', () => {
  it('support can cancel, viewer cannot', () => {
    expect(
      prepare('cancel_order', { orderNumber: 'ORD-2044' }, 'SUPPORT').status,
    ).toBe('ready');
    expect(
      prepare('cancel_order', { orderNumber: 'ORD-2044' }, 'VIEWER').status,
    ).toBe('denied');
  });
});
