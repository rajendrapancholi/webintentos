// src/services/workflows.service.ts
import type { WorkflowDoc } from '@/engine/executor/types';
import { db } from '@/lib/db';
import type {
  ApprovalStatus,
  JsonValue,
  Role,
  WorkflowStatus,
} from '@/types/db';

// The plan column is JSON, so we convert our document type to JSON before saving.
const asJson = (doc: WorkflowDoc) => doc as unknown as JsonValue;

export async function createWorkflow(input: {
  intent: string;
  doc: WorkflowDoc;
  status: WorkflowStatus;
  actor: { id?: string; role: Role };
  approvals?: { stepIndex: number; action: string }[];
}) {
  const approvalsData = (input.approvals ?? []).map((a) => ({
    stepIndex: a.stepIndex,
    action: a.action,
    requestedByRole: input.actor.role,
  }));

  return db.orm.public.Workflow.include('approvals').create({
    intent: input.intent,
    status: input.status,
    plan: asJson(input.doc),
    actorId: input.actor.id ?? null,
    actorRole: input.actor.role,
    // Only add the nested approvals if there is at least one.
    ...(approvalsData.length > 0
      ? { approvals: (approvals) => approvals.create(approvalsData) }
      : {}),
  });
}
// Get one workflow with its approvals (oldest first).
// We also expose the saved JSON as `doc`, with the right type.
export async function getWorkflow(id: string) {
  const row = await db.orm.public.Workflow.where({ id })
    .include('approvals', (a) => a.orderBy((x) => x.createdAt.asc()))
    .first();

  return row ? { ...row, doc: row.plan as unknown as WorkflowDoc } : null;
}

// List recent workflows (newest first), with an optional status filter.
// The limit is capped at 100 so one call cannot load too much.
export async function listWorkflows(
  filter: { status?: WorkflowStatus; limit?: number } = {},
) {
  const base = db.orm.public.Workflow;
  const filtered = filter.status ? base.where({ status: filter.status }) : base;

  const rows = await filtered
    .orderBy((w) => w.createdAt.desc())
    .limit(Math.min(filter.limit ?? 20, 100))
    .include('approvals')
    .all();

  // Keep the list light: return a few summary fields instead of the whole plan.
  return rows.map(({ plan, ...rest }) => {
    const doc = plan as unknown as WorkflowDoc;
    return {
      ...rest,
      kind: doc.kind,
      stepCount: doc.steps.length || doc.plan.steps.length,
      denied: doc.outcome === 'denied',
      error: doc.error,
    };
  });
}

// Save the latest document, and optionally change the status in the same update.
export async function saveProgress(
  id: string,
  doc: WorkflowDoc,
  status?: WorkflowStatus,
) {
  await db.orm.public.Workflow.where({ id }).update({
    plan: asJson(doc),
    ...(status ? { status } : {}),
  });
}

// Change only the status.
export async function setStatus(id: string, status: WorkflowStatus) {
  await db.orm.public.Workflow.where({ id }).update({ status });
}

/**
 * Take ownership of a workflow: change its status from `from` to RUNNING.
 * This is one UPDATE with a condition, so only one caller can win.
 * That stops double runs from a double-click or two open tabs.
 * Returns true if we got it, false if someone else already did.
 */
export async function claim(
  id: string,
  from: WorkflowStatus,
): Promise<boolean> {
  const updated = await db.orm.public.Workflow.where({
    id,
    status: from,
  }).update({ status: 'RUNNING' });

  return Boolean(updated);
}

/**
 * Find workflows stuck in RUNNING since before `cutoff`.
 * These are probably left over from a server that stopped half way.
 */
export async function findStaleRunning(cutoff: Date): Promise<string[]> {
  const rows = await db.orm.public.Workflow.where({ status: 'RUNNING' })
    .where((w) => w.updatedAt.lt(cutoff))
    .select('id')
    .all();

  return rows.map((r) => r.id);
}

/**
 * Take ownership of one stale workflow so only one recovery run handles it.
 * The update changes `updatedAt` automatically, so a second recovery run
 * will no longer see this workflow as stale.
 * Returns true if we got it, false if someone else was faster.
 */
export async function claimStale(id: string, cutoff: Date): Promise<boolean> {
  const updated = await db.orm.public.Workflow.where({
    id,
    status: 'RUNNING',
  })
    .where((w) => w.updatedAt.lt(cutoff))
    .update({ status: 'RUNNING' });

  return Boolean(updated);
}

/**
 * Approve or reject all pending approvals of a workflow.
 * Returns the approvals that were pending before the change.
 */
export async function decidePending(
  workflowId: string,
  status: Extract<ApprovalStatus, 'APPROVED' | 'REJECTED'>,
  decidedBy: string,
) {
  // Read and update inside one transaction so both see the same rows.
  return db.transaction(async (tx) => {
    const approvals = tx.orm.public.Approval;

    const pending = await approvals
      .where({ workflowId, status: 'PENDING' })
      .all();

    if (pending.length > 0) {
      await approvals
        .where({ workflowId, status: 'PENDING' })
        .update({ status, decidedBy, decidedAt: new Date() });
    }

    return pending;
  });
}
