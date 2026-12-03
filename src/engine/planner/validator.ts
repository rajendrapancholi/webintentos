import { registry as defaultRegistry } from '@/engine/registry';
import type { ActionRegistry } from '@/engine/registry/registry';
import { holds, normalize } from '@/engine/state/facts';
import type { Facts, Plan } from '@/engine/types';

export type IssueCode =
  | 'unknown_action'
  | 'bad_params'
  | 'tampered_metadata'
  | 'precondition_failed'
  | 'noop_step'
  | 'too_long'
  | 'goal_not_reached';

export interface ValidationIssue {
  code: IssueCode;
  stepIndex?: number;
  message: string;
}

export interface ValidationResult {
  ok: boolean;
  issues: ValidationIssue[];
  trace: Facts[];
}

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

export function validatePlan(
  plan: Plan,
  reg: ActionRegistry = defaultRegistry,
  opts: { maxSteps?: number } = {},
): ValidationResult {
  const issues: ValidationIssue[] = [];
  const trace: Facts[] = [];
  let facts = normalize(plan.startFacts);

  if (plan.steps.length > (opts.maxSteps ?? 8)) {
    issues.push({
      code: 'too_long',
      message: `Plan has ${plan.steps.length} steps, which is more than allowed`,
    });
  }

  for (const step of plan.steps) {
    const i = step.index;
    const action = reg.get(step.action);
    if (!action) {
      issues.push({
        code: 'unknown_action',
        stepIndex: i,
        message: `Unknown action "${step.action}"`,
      });
      trace.push(facts);
      continue;
    }

    const parsed = action.params.safeParse(step.params);
    if (!parsed.success) {
      issues.push({
        code: 'bad_params',
        stepIndex: i,
        message: `Invalid parameters for ${step.action}: ${parsed.error.issues.map((x) => x.message).join('; ')}`,
      });
      trace.push(facts);
      continue;
    }

    if (
      step.risk !== action.risk ||
      step.mutates !== action.mutates ||
      !sameList(step.requires, action.requires)
    ) {
      issues.push({
        code: 'tampered_metadata',
        stepIndex: i,
        message: `${step.action}: risk or permissions differ from the registry`,
      });
    }

    const pre = action.pre(parsed.data);
    const eff = action.eff(parsed.data);
    if (!holds(facts, pre)) {
      const unmet = Object.entries(pre)
        .filter(([k, v]) => (facts[k] ?? '') !== v)
        .map(([k]) => k);
      issues.push({
        code: 'precondition_failed',
        stepIndex: i,
        message: `${step.action} cannot run yet (needs: ${unmet.join(', ')})`,
      });
    }
    if (holds(facts, eff)) {
      issues.push({
        code: 'noop_step',
        stepIndex: i,
        message: `${step.action} changes nothing; it can be removed`,
      });
    }

    facts = normalize({ ...facts, ...eff });
    trace.push(facts);
  }

  if (!holds(facts, plan.goal)) {
    issues.push({
      code: 'goal_not_reached',
      message: 'Running the plan does not reach the goal',
    });
  }

  return { ok: issues.length === 0, issues, trace };
}
