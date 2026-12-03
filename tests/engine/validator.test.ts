import { describe, expect, it } from 'vitest';

import { planWorkflow } from '@/engine/planner/planner';
import { validatePlan } from '@/engine/planner/validator';
import { factsFromUrl } from '@/engine/state/facts';
import type { Plan } from '@/engine/types';

function makePlan(): Plan {
  const r = planWorkflow({
    kind: 'explain_payment_failure',
    entities: { paymentRef: 'PAY-1042' },
    current: factsFromUrl('/dashboard'),
  });
  if (!r.ok) throw new Error('setup failed');
  return structuredClone(r.plan);
}

const codes = (p: Plan) => validatePlan(p).issues.map((i) => i.code);

describe('validator', () => {
  it('accepts what the planner produces and traces facts after every step', () => {
    const plan = makePlan();
    const v = validatePlan(plan);
    expect(v.ok).toBe(true);
    expect(v.trace).toHaveLength(plan.steps.length);
    expect(v.trace.at(-1)).toMatchObject({ 'failure.explained': 'PAY-1042' });
  });

  it('rejects an action that is not in the registry', () => {
    const plan = makePlan();
    plan.steps[1].action = 'payments.deleteEverything';
    expect(codes(plan)).toContain('unknown_action');
  });

  it('rejects invalid parameters', () => {
    const plan = makePlan();
    plan.steps[0].params = { ref: '' };
    expect(codes(plan)).toContain('bad_params');
  });

  it('catches steps that run before their preconditions', () => {
    const plan = makePlan();
    [plan.steps[0], plan.steps[1]] = [plan.steps[1], plan.steps[0]];
    expect(codes(plan)).toContain('precondition_failed');
  });

  it('catches a plan that stops short of the goal', () => {
    const plan = makePlan();
    plan.steps.pop();
    expect(codes(plan)).toContain('goal_not_reached');
  });

  it('flags steps that change nothing', () => {
    const plan = makePlan();
    plan.steps.splice(1, 0, { ...plan.steps[0], index: 1 });
    expect(codes(plan)).toContain('noop_step');
  });

  it("does not trust the plan's own pre/eff/risk: tampering is detected", () => {
    const refund = planWorkflow({
      kind: 'refund_payment',
      entities: { paymentRef: 'PAY-1' },
      current: factsFromUrl('/dashboard'),
    });
    if (!refund.ok) throw new Error('setup failed');
    const plan = structuredClone(refund.plan);
    plan.steps[1].risk = 'low';
    plan.steps[1].requires = [];
    expect(codes(plan)).toContain('tampered_metadata');
  });

  it('rejects overly long plans', () => {
    const plan = makePlan();
    expect(
      validatePlan(plan, undefined, { maxSteps: 2 }).issues.map((i) => i.code),
    ).toContain('too_long');
  });
});
