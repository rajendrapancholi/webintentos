import { evaluatePlan } from '@/engine/permissions/guard';
import { planWorkflow } from '@/engine/planner/planner';
import { validatePlan } from '@/engine/planner/validator';
import type { ActionRegistry, AnyAction } from '@/engine/registry/registry';
import type { Facts, PlanStep, Role } from '@/engine/types';
import type { WorkflowDoc } from './types';

const RETRYABLE_CODES = new Set(['GATEWAY_TIMEOUT']);

export const errorMessage = (e: unknown) =>
  e instanceof Error ? e.message : String(e);

/**
 * Only read-only actions are retried on timeout.
 * Retrying a mutating action (like a refund) on timeout is risky: the gateway might have already processed
 * the request and just replied late, so retrying could cause a double refund.
 */
export const isRetryable = (action: AnyAction, error: unknown) =>
  !action.mutates &&
  RETRYABLE_CODES.has((error as { code?: string } | null)?.code ?? '');

/**
 * Step failed: find a new path from the current state while skipping the failed action (using fallbacks).
 * The new plan is accepted only if it is valid and can run without needing new approval.
 */
export function replanAround(input: {
  doc: WorkflowDoc;
  facts: Facts;
  excluded: Set<string>;
  role: Role;
  approved: Set<string>;
  registry: ActionRegistry;
}): { ok: true; steps: PlanStep[] } | { ok: false; reason: string } {
  const result = planWorkflow(
    {
      kind: input.doc.kind,
      entities: input.doc.entities,
      current: input.facts,
      options: { excludeActions: [...input.excluded], allowFallbacks: true },
    },
    input.registry,
  );
  if (!result.ok) return { ok: false, reason: result.message };

  const validation = validatePlan(result.plan, input.registry);
  if (!validation.ok)
    return { ok: false, reason: validation.issues[0].message };

  const verdict = evaluatePlan(input.role, result.plan, input.registry);
  const blocked = verdict.steps.find(
    (s) =>
      s.decision === 'deny' ||
      (s.decision === 'needs_approval' && !input.approved.has(s.action)),
  );
  if (blocked)
    return {
      ok: false,
      reason: `The alternative is not allowed: ${blocked.reason}`,
    };

  return { ok: true, steps: result.plan.steps };
}
