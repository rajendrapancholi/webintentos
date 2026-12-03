import { evaluatePlan, type PlanVerdict } from '@/engine/permissions/guard';
import { planWorkflow, type PlanOptions } from '@/engine/planner/planner';
import {
  validatePlan,
  type ValidationResult,
} from '@/engine/planner/validator';
import { factsFromUrl } from '@/engine/state/facts';
import type { Entities, IntentKind, Plan, Role } from '@/engine/types';

export interface PrepareInput {
  kind: IntentKind;
  entities: Entities;
  currentUrl: string;
  role: Role;
  options?: PlanOptions;
  replanOnDeny?: boolean;
}

export type PrepareStatus =
  | 'ready'
  | 'needs_approval'
  | 'denied'
  | 'invalid_plan'
  | 'no_plan'
  | 'missing_entities';

export interface PrepareResult {
  status: PrepareStatus;
  message: string;
  plan?: Plan;
  validation?: ValidationResult;
  verdict?: PlanVerdict;
  missing?: string[];
  replannedFrom?: PlanVerdict;
}

export function prepareWorkflow(input: PrepareInput): PrepareResult {
  type StepVerdict = PlanVerdict['steps'][number];
  const current = factsFromUrl(input.currentUrl);
  const excluded = new Set(input.options?.excludeActions ?? []);
  let allowFallbacks = input.options?.allowFallbacks ?? false;

  let result = planWorkflow({
    kind: input.kind,
    entities: input.entities,
    current,
    options: input.options,
  });
  if (!result.ok) {
    return result.reason === 'missing_entities'
      ? {
          status: 'missing_entities',
          message: result.message,
          missing: result.missing,
        }
      : { status: 'no_plan', message: result.message };
  }

  let plan = result.plan;
  let validation = validatePlan(plan);
  if (!validation.ok) {
    return {
      status: 'invalid_plan',
      message: validation.issues[0].message,
      plan,
      validation,
    };
  }

  let verdict = evaluatePlan(input.role, plan);
  const original = verdict;

  if (verdict.decision === 'deny' && input.replanOnDeny !== false) {
    allowFallbacks = true;
    for (
      let attempt = 0;
      attempt < 3 && verdict.decision === 'deny';
      attempt++
    ) {
      verdict.steps
        .filter((s: StepVerdict) => s.decision === 'deny')
        .forEach((s: StepVerdict) => excluded.add(s.action));
      const again = planWorkflow({
        kind: input.kind,
        entities: input.entities,
        current,
        options: {
          ...input.options,
          excludeActions: [...excluded],
          allowFallbacks,
        },
      });
      if (!again.ok) break;
      plan = again.plan;
      validation = validatePlan(plan);
      verdict = evaluatePlan(input.role, plan);
    }
    if (verdict.decision === 'deny') {
      const first = planWorkflow({
        kind: input.kind,
        entities: input.entities,
        current,
        options: input.options,
      });
      if (first.ok) plan = first.plan;
      validation = validatePlan(plan);
      verdict = original;
    }
  }

  const replanned = verdict !== original && verdict.decision !== 'deny';
  const blocked = verdict.steps.find((s: StepVerdict) => s.decision === 'deny');
  const status: PrepareStatus =
    verdict.decision === 'deny'
      ? 'denied'
      : verdict.decision === 'needs_approval'
        ? 'needs_approval'
        : 'ready';

  return {
    status,
    plan,
    validation,
    verdict,
    replannedFrom: replanned ? original : undefined,
    message:
      status === 'denied'
        ? (blocked?.reason ?? 'Not permitted')
        : plan.alreadySatisfied
          ? 'You are already there'
          : replanned
            ? 'Original plan was not permitted, so I planned around it'
            : status === 'needs_approval'
              ? (verdict.steps.find(
                  (s: StepVerdict) => s.decision === 'needs_approval',
                )?.reason ?? 'Needs approval')
              : `${plan.steps.length} step${plan.steps.length === 1 ? '' : 's'} planned`,
  };
}
