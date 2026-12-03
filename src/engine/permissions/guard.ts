import { registry as defaultRegistry } from '@/engine/registry';
import type { ActionRegistry } from '@/engine/registry/registry';
import type {
  Decision,
  Permission,
  Plan,
  PlanStep,
  Role,
} from '@/engine/types';
import { POLICY, ROLE_LABEL } from './policy';

export interface StepDecision {
  stepIndex: number;
  action: string;
  decision: Decision;
  reason: string;
  missing: Permission[];
  needsApproval: Permission[];
}

export interface PlanVerdict {
  decision: Decision;
  steps: StepDecision[];
  blockedAt?: number;
}

export function decideStep(
  role: Role,
  step: Pick<PlanStep, 'index' | 'action'>,
  reg: ActionRegistry = defaultRegistry,
): StepDecision {
  const action = reg.get(step.action);
  const base = { stepIndex: step.index, action: step.action };
  if (!action) {
    return {
      ...base,
      decision: 'deny',
      reason: `Unknown action "${step.action}"`,
      missing: [],
      needsApproval: [],
    };
  }

  const policy = POLICY[role];
  const missing = action.requires.filter(
    (p) => !policy.allow.includes(p) && !policy.approval.includes(p),
  );
  const needsApproval = action.requires.filter((p) =>
    policy.approval.includes(p),
  );
  const who = ROLE_LABEL[role];

  if (missing.length) {
    return {
      ...base,
      decision: 'deny',
      missing,
      needsApproval,
      reason: `${who} does not have permission: ${missing.join(', ')}`,
    };
  }
  if (needsApproval.length) {
    return {
      ...base,
      decision: 'needs_approval',
      missing,
      needsApproval,
      reason: `${who} needs an admin's approval for: ${needsApproval.join(', ')}`,
    };
  }
  if (action.risk === 'high' && role !== 'ADMIN') {
    return {
      ...base,
      decision: 'needs_approval',
      missing,
      needsApproval,
      reason: `High-risk step: ${who} needs an admin's approval`,
    };
  }
  return {
    ...base,
    decision: 'allow',
    missing,
    needsApproval,
    reason: `${who} is allowed`,
  };
}

export function evaluatePlan(
  role: Role,
  plan: Plan,
  reg: ActionRegistry = defaultRegistry,
): PlanVerdict {
  const steps = plan.steps.map((s) => decideStep(role, s, reg));
  const denied = steps.find((s) => s.decision === 'deny');
  const decision: Decision = denied
    ? 'deny'
    : steps.some((s) => s.decision === 'needs_approval')
      ? 'needs_approval'
      : 'allow';
  return denied
    ? { decision, steps, blockedAt: denied.stepIndex }
    : { decision, steps };
}