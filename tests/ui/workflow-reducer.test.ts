import { describe, expect, it } from 'vitest';

import type { EventInput, WorkflowEvent } from '@/engine/executor/events';
import type { WorkflowDoc } from '@/engine/executor/types';
import { evaluatePlan } from '@/engine/permissions/guard';
import { planWorkflow } from '@/engine/planner/planner';
import { factsFromUrl } from '@/engine/state/facts';
import type { IntentKind, Role } from '@/engine/types';
import {
  describeUi,
  emptyRun,
  reduceEvent,
  stepsFromPlan,
  viewFromWorkflow,
  type RunView,
} from '@/hooks/workflow-reducer';

type E = EventInput;
const play = (events: E[], start: RunView = emptyRun()) =>
  events.reduce(
    (s, e) =>
      reduceEvent(s, { ...e, workflowId: 'w', at: 't' } as WorkflowEvent),
    start,
  );
const statuses = (r: RunView) => r.steps.map((s) => `${s.index}:${s.status}`);

const brief = (index: number, action: string, mutates = false) => ({
  index,
  action,
  label: action,
  risk: 'low' as const,
  mutates,
});

function planFor(kind: IntentKind, entities: object, role: Role = 'ADMIN') {
  const r = planWorkflow({
    kind,
    entities,
    current: factsFromUrl('/dashboard'),
  });
  if (!r.ok) throw new Error('setup');
  return { plan: r.plan, verdict: evaluatePlan(role, r.plan) };
}

describe('reduceEvent', () => {
  it('follows a normal run: pending -> running -> verified -> completed', () => {
    const run = play([
      {
        type: 'workflow.started',
        steps: [brief(0, 'nav.payment'), brief(1, 'payments.fetchLogs')],
      },
      { type: 'step.started', index: 0, label: 'x', attempt: 1 },
      {
        type: 'step.ui',
        index: 0,
        effect: { type: 'navigate', url: '/payments/PAY-1042' },
      },
      {
        type: 'step.verified',
        index: 0,
        message: 'Payment exists',
        durationMs: 12,
        diff: [],
      },
      { type: 'step.started', index: 1, label: 'y', attempt: 1 },
      {
        type: 'step.verified',
        index: 1,
        message: 'ok',
        durationMs: 5,
        diff: [],
        data: { count: 4 },
      },
      {
        type: 'workflow.completed',
        summary: { steps: 2, replans: 0, durationMs: 50 },
      },
    ]);
    expect(statuses(run)).toEqual(['0:verified', '1:verified']);
    expect(run.steps[0].ui).toBe('Opened /payments/PAY-1042');
    expect(run.steps[1].data).toEqual({ count: 4 });
    expect(run.outcome).toMatchObject({ type: 'completed' });
  });

  it('shows a retry, then clears it when the step succeeds', () => {
    const base = play([
      { type: 'workflow.started', steps: [brief(0, 'payments.fetchLogs')] },
      { type: 'step.started', index: 0, label: 'x', attempt: 1 },
      {
        type: 'step.retrying',
        index: 0,
        attempt: 1,
        error: 'Gateway timed out',
        delayMs: 400,
      },
    ]);
    expect(base.steps[0]).toMatchObject({
      status: 'retrying',
      note: 'Retrying after: Gateway timed out',
    });
    const done = play(
      [
        { type: 'step.started', index: 0, label: 'x', attempt: 2 },
        {
          type: 'step.verified',
          index: 0,
          message: 'ok',
          durationMs: 1,
          diff: [],
        },
      ],
      base,
    );
    expect(done.steps[0]).toMatchObject({
      status: 'verified',
      attempts: 2,
      note: undefined,
    });
  });

  it('replanning keeps the failed step and swaps the pending tail for the alternative', () => {
    const run = play([
      {
        type: 'workflow.started',
        steps: [
          brief(0, 'nav.payment'),
          brief(1, 'payments.fetchLogs'),
          brief(2, 'payments.explainFailure'),
        ],
      },
      { type: 'step.started', index: 0, label: 'x', attempt: 1 },
      {
        type: 'step.verified',
        index: 0,
        message: 'ok',
        durationMs: 1,
        diff: [],
      },
      { type: 'step.started', index: 1, label: 'x', attempt: 1 },
      {
        type: 'step.failed',
        index: 1,
        error: 'Gateway timed out',
        attempts: 2,
      },
      {
        type: 'workflow.replanned',
        failedAction: 'payments.fetchLogs',
        error: 'Gateway timed out',
        fromIndex: 2,
        steps: [brief(2, 'payments.explainFromRecord')],
      },
      { type: 'step.started', index: 2, label: 'x', attempt: 1 },
      {
        type: 'step.verified',
        index: 2,
        message: 'ok',
        durationMs: 1,
        diff: [],
      },
      {
        type: 'workflow.completed',
        summary: { steps: 3, replans: 1, durationMs: 5 },
      },
    ]);
    expect(run.steps.map((s) => `${s.index}:${s.action}:${s.status}`)).toEqual([
      '0:nav.payment:verified',
      '1:payments.fetchLogs:failed',
      '2:payments.explainFromRecord:verified',
    ]);
    expect(run.steps[2].viaFallback).toBe(true);
    expect(run.replans).toEqual([
      {
        failedAction: 'payments.fetchLogs',
        error: 'Gateway timed out',
        fromIndex: 2,
      },
    ]);
  });

  it('rollback marks only the undone steps and records the outcome', () => {
    const run = play([
      {
        type: 'workflow.started',
        steps: [
          brief(0, 'nav.payment'),
          brief(1, 'orders.cancel', true),
          brief(2, 'payments.refund', true),
        ],
      },
      {
        type: 'step.verified',
        index: 0,
        message: 'ok',
        durationMs: 1,
        diff: [],
      },
      {
        type: 'step.verified',
        index: 1,
        message: 'cancelled',
        durationMs: 1,
        diff: [{ path: 'orderStatus', from: 'PAID', to: 'CANCELLED' }],
      },
      {
        type: 'step.failed',
        index: 2,
        error: 'Gateway declined the refund request',
        attempts: 1,
      },
      {
        type: 'rollback.started',
        reason: 'Gateway declined the refund request',
      },
      { type: 'step.rolled_back', index: 1 },
      {
        type: 'workflow.failed',
        reason: 'Gateway declined the refund request',
        rolledBack: true,
        needsManualReview: false,
      },
    ]);
    expect(statuses(run)).toEqual(['0:verified', '1:rolled_back', '2:failed']);
    expect(run.rollbackReason).toContain('declined');
    expect(run.outcome).toMatchObject({ type: 'failed', rolledBack: true });
  });

  it('a failed undo is shown on the step', () => {
    const run = play([
      { type: 'workflow.started', steps: [brief(0, 'orders.cancel', true)] },
      { type: 'step.rollback_failed', index: 0, error: 'cannot undo' },
    ]);
    expect(run.steps[0].note).toBe('Undo failed: cannot undo');
  });

  it('a rejected run carries the reason', () => {
    expect(
      play([
        {
          type: 'workflow.rejected',
          reason: "Waiting for an admin's approval",
        },
      ]).outcome,
    ).toEqual({ type: 'rejected', reason: "Waiting for an admin's approval" });
  });

  it('does not change the previous state object', () => {
    const before = play([{ type: 'workflow.started', steps: [brief(0, 'a')] }]);
    const snapshot = JSON.stringify(before);
    reduceEvent(before, {
      type: 'step.started',
      index: 0,
      label: 'x',
      attempt: 1,
      workflowId: 'w',
      at: 't',
    });
    expect(JSON.stringify(before)).toBe(snapshot);
  });
});

describe('describeUi', () => {
  it('keeps short URLs whole and shortens long ones so the panel does not overflow', () => {
    expect(describeUi({ type: 'navigate', url: '/payments/PAY-1042' })).toBe(
      'Opened /payments/PAY-1042',
    );
    const long = describeUi({
      type: 'navigate',
      url: `/products?selected=${'a'.repeat(120)}`,
    });
    expect(long.length).toBeLessThan(60);
    expect(long.endsWith('…')).toBe(true);
    expect(describeUi({ type: 'download', url: '/api/reports/x/export' })).toBe(
      'Download started',
    );
  });
});

describe('stepsFromPlan', () => {
  it('carries the permission decision of every step', () => {
    const { plan, verdict } = planFor(
      'refund_payment',
      { paymentRef: 'PAY-1044' },
      'SUPPORT',
    );
    const steps = stepsFromPlan(plan, verdict);
    expect(steps.map((s) => [s.action, s.decision, s.status])).toEqual([
      ['nav.payment', 'allow', 'pending'],
      ['payments.refund', 'needs_approval', 'awaiting_approval'],
    ]);
    expect(steps[1]).toMatchObject({ risk: 'high', mutates: true });
    expect(steps[1].decisionReason).toContain('approval');
  });

  it('shows a denied step', () => {
    const { plan, verdict } = planFor(
      'refund_payment',
      { paymentRef: 'PAY-1044' },
      'VIEWER',
    );
    expect(stepsFromPlan(plan, verdict)[1].decision).toBe('deny');
  });
});

describe('viewFromWorkflow (restoring from the database)', () => {
  const doc = (
    role: Role = 'ADMIN',
    extra: Partial<WorkflowDoc> = {},
  ): WorkflowDoc => {
    const { plan, verdict } = planFor(
      'refund_payment',
      { paymentRef: 'PAY-1044' },
      role,
    );
    return {
      version: 1,
      text: 'refund PAY-1044',
      currentUrl: '/dashboard',
      kind: 'refund_payment',
      entities: { paymentRef: 'PAY-1044' },
      assumptions: [],
      source: 'rules',
      plan,
      verdict,
      steps: [],
      replans: [],
      ...extra,
    };
  };

  it('maps each saved status to the matching phase', () => {
    expect(viewFromWorkflow('PLANNED', doc()).phase).toBe('planned');
    expect(viewFromWorkflow('AWAITING_APPROVAL', doc('SUPPORT')).phase).toBe(
      'awaiting_approval',
    );
    expect(viewFromWorkflow('RUNNING', doc()).phase).toBe('running');
    expect(viewFromWorkflow('COMPLETED', doc()).run.outcome).toMatchObject({
      type: 'completed',
    });
  });

  it('a denied request is shown as denied, not as a generic failure', () => {
    const v = viewFromWorkflow(
      'FAILED',
      doc('VIEWER', {
        outcome: 'denied',
        error: 'Viewer does not have permission: payments:refund',
      }),
    );
    expect(v.phase).toBe('denied');
    expect(v.run.outcome).toMatchObject({
      type: 'failed',
      reason: expect.stringContaining('permission'),
    });
  });

  it('rebuilds the step history of a finished run, including a rollback', () => {
    const d = doc('ADMIN', {
      error: 'Gateway declined the refund request',
      steps: [
        {
          index: 0,
          action: 'nav.payment',
          label: 'Open payment PAY-1044',
          params: {},
          mutates: false,
          status: 'verified',
          attempts: 1,
          verifyMessage: 'exists',
        },
        {
          index: 1,
          action: 'payments.refund',
          label: 'Refund PAY-1044',
          params: {},
          mutates: true,
          status: 'rolled_back',
          attempts: 1,
          result: {
            before: { paymentStatus: 'CAPTURED' },
            after: { paymentStatus: 'REFUNDED' },
          },
        },
      ],
    });
    const v = viewFromWorkflow('ROLLED_BACK', d);
    expect(statuses(v.run)).toEqual(['0:verified', '1:rolled_back']);
    expect(v.run.steps[1].diff).toEqual([
      { path: 'paymentStatus', from: 'CAPTURED', to: 'REFUNDED' },
    ]);
    expect(v.run.outcome).toMatchObject({ type: 'failed', rolledBack: true });
  });

  it('a manual undo (no error) is shown as rolled back', () => {
    const d = doc('ADMIN', {
      steps: [
        {
          index: 1,
          action: 'payments.refund',
          label: 'x',
          params: {},
          mutates: true,
          status: 'rolled_back',
          attempts: 1,
        },
      ],
    });
    expect(viewFromWorkflow('ROLLED_BACK', d).run.outcome).toEqual({
      type: 'rolled_back',
      undone: 1,
    });
  });
});
