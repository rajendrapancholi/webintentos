import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { decideStep, evaluatePlan } from '@/engine/permissions/guard';
import { planWorkflow } from '@/engine/planner/planner';
import { ActionRegistry, defineAction } from '@/engine/registry/registry';
import { factsFromUrl } from '@/engine/state/facts';
import type { Entities, IntentKind, Role } from '@/engine/types';

const step = (action: string) => ({ index: 0, action });
const decision = (role: Role, action: string) =>
  decideStep(role, step(action)).decision;

function plan(kind: IntentKind, entities: Entities) {
  const r = planWorkflow({
    kind,
    entities,
    current: factsFromUrl('/dashboard'),
  });
  if (!r.ok) throw new Error('setup failed');
  return r.plan;
}

describe('permission matrix', () => {
  it('refund: admin allowed, support needs approval, viewer denied', () => {
    expect(decision('ADMIN', 'payments.refund')).toBe('allow');
    expect(decision('SUPPORT', 'payments.refund')).toBe('needs_approval');
    expect(decision('VIEWER', 'payments.refund')).toBe('deny');
  });

  it('gateway logs: support allowed, viewer denied', () => {
    expect(decision('SUPPORT', 'payments.fetchLogs')).toBe('allow');
    expect(decision('VIEWER', 'payments.fetchLogs')).toBe('deny');
  });

  it('cancel order: support allowed, viewer denied', () => {
    expect(decision('SUPPORT', 'orders.cancel')).toBe('allow');
    expect(decision('VIEWER', 'orders.cancel')).toBe('deny');
  });

  it('viewers can browse but not create or export reports', () => {
    expect(decision('VIEWER', 'nav.reports')).toBe('allow');
    expect(decision('VIEWER', 'reports.save')).toBe('deny');
    expect(decision('VIEWER', 'reports.export')).toBe('deny');
  });

  it('explains the decision in words', () => {
    expect(decideStep('VIEWER', step('payments.refund')).reason).toContain(
      'payments:refund',
    );
    expect(decideStep('SUPPORT', step('payments.refund')).reason).toContain(
      'approval',
    );
  });

  it('denies unknown actions', () => {
    expect(decision('ADMIN', 'payments.deleteEverything')).toBe('deny');
  });

  it('high-risk steps need approval for non-admins even if the permission was granted', () => {
    const risky = defineAction({
      name: 'test.risky',
      description: '',
      params: z.object({}),
      requires: ['payments:read'], 
      risk: 'high',
      mutates: false,
      label: () => 'Risky',
      bind: () => ({}),
      pre: () => ({}),
      eff: () => ({}),
      run: async () => ({}),
      verify: async () => ({ ok: true, message: '' }),
    });
    const reg = new ActionRegistry([risky]);
    expect(decideStep('SUPPORT', step('test.risky'), reg).decision).toBe(
      'needs_approval',
    );
    expect(decideStep('ADMIN', step('test.risky'), reg).decision).toBe('allow');
  });
});

describe('plan verdict', () => {
  it('support refund plan needs approval', () => {
    const v = evaluatePlan(
      'SUPPORT',
      plan('refund_payment', { paymentRef: 'PAY-1044' }),
    );
    expect(v.decision).toBe('needs_approval');
    expect(v.steps.map((s) => s.decision)).toEqual(['allow', 'needs_approval']);
  });

  it('a denied step blocks the whole plan and says which one', () => {
    const v = evaluatePlan(
      'VIEWER',
      plan('prepare_report', {
        range: { from: '2026-10-01', to: '2026-10-31' },
      }),
    );
    expect(v.decision).toBe('deny');
    expect(v.blockedAt).toBe(1);
  });

  it("uses the registry's permissions, not the ones written in the plan", () => {
    const p = plan('refund_payment', { paymentRef: 'PAY-1044' });
    p.steps[1].requires = [];
    p.steps[1].risk = 'low';
    expect(evaluatePlan('VIEWER', p).decision).toBe('deny');
  });
});
