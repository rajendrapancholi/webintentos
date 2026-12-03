// src/engine/executor/register.ts
import { recordAudit } from '@/engine/audit/audit-log';
import type { InterpretResult } from '@/engine/intent/interpreter';
import type { PrepareResult } from '@/engine/pipeline';
import type { Role } from '@/engine/types';
import { createWorkflow } from '@/services/workflows.service';
import type { WorkflowDoc } from './types';

type Actor = { id?: string; role: Role };

/** Intent did not result in a workflow (clarification, unsupported, rejected...): just log it to the audit trail. */
export async function recordIntentOutcome(input: {
  actor: Actor;
  text: string;
  currentUrl: string;
  interpretation: InterpretResult;
  prepared?: PrepareResult;
}) {
  const i = input.interpretation;
  await recordAudit({
    type: 'intent.interpreted',
    actor: input.actor,
    payload: {
      text: input.text,
      currentUrl: input.currentUrl,
      status: input.prepared?.status ?? i.status,
      source: i.source,
      confidence: i.confidence,
      kind: 'kind' in i ? i.kind : null,
      fallbackReason: i.fallbackReason ?? null,
      message: input.prepared?.message ?? ('message' in i ? i.message : null),
    },
  });
}

/**
 * Saves the plan as a workflow in the DB (the executor only runs this) and starts the audit trail:
 * intent.interpreted -> plan.created -> permission.decided -> approval.requested.
 * Denied plans are also saved (with status FAILED) so the audit log keeps a record of who tried to do what.
 */
export async function registerWorkflow(input: {
  actor: Actor;
  text: string;
  currentUrl: string;
  interpretation: Extract<InterpretResult, { status: 'resolved' }>;
  prepared: PrepareResult;
}): Promise<{
  workflowId: string;
  approvals: { action: string; status: string }[];
} | null> {
  const { prepared, interpretation: i, actor } = input;
  if (!prepared.plan || !prepared.verdict || prepared.plan.steps.length === 0)
    return null;
  if (!['ready', 'needs_approval', 'denied'].includes(prepared.status))
    return null;

  const doc: WorkflowDoc = {
    version: 1,
    text: input.text,
    currentUrl: input.currentUrl,
    kind: i.kind,
    entities: i.entities,
    assumptions: i.assumptions,
    source: i.source,
    plan: prepared.plan,
    verdict: prepared.verdict,
    replannedFrom: prepared.replannedFrom,
    outcome: prepared.status === 'denied' ? 'denied' : undefined,
    steps: [],
    replans: [],
    error: prepared.status === 'denied' ? prepared.message : undefined,
  };

  const approvalSteps = prepared.verdict.steps
    .filter((s) => s.decision === 'needs_approval')
    .map((s) => ({ stepIndex: s.stepIndex, action: s.action }));
  const wf = await createWorkflow({
    intent: input.text,
    doc,
    status:
      prepared.status === 'ready'
        ? 'PLANNED'
        : prepared.status === 'needs_approval'
          ? 'AWAITING_APPROVAL'
          : 'FAILED',
    actor,
    approvals: approvalSteps,
  });

  const log = (type: string, payload: Record<string, unknown>) =>
    recordAudit({ workflowId: wf.id, type, actor, payload });
  await log('intent.interpreted', {
    text: input.text,
    currentUrl: input.currentUrl,
    kind: i.kind,
    source: i.source,
    confidence: i.confidence,
    entities: i.entities,
    assumptions: i.assumptions,
    fallbackReason: i.fallbackReason ?? null,
  });
  await log('plan.created', {
    startFacts: prepared.plan.startFacts,
    goal: prepared.plan.goal,
    steps: prepared.plan.steps.map((s) => ({
      index: s.index,
      action: s.action,
      label: s.label,
      risk: s.risk,
      mutates: s.mutates,
    })),
    replannedForPermissions: Boolean(prepared.replannedFrom),
  });
  await log('permission.decided', {
    decision: prepared.verdict.decision,
    steps: prepared.verdict.steps.map((s) => ({
      action: s.action,
      decision: s.decision,
      reason: s.reason,
    })),
    originallyDenied:
      prepared.replannedFrom?.steps
        .filter((s) => s.decision === 'deny')
        .map((s) => s.action) ?? [],
  });
  for (const a of wf.approvals)
    await log('approval.requested', {
      action: a.action,
      stepIndex: a.stepIndex,
    });

  return {
    workflowId: wf.id,
    approvals: wf.approvals.map((a) => ({
      action: a.action,
      status: a.status,
    })),
  };
}
