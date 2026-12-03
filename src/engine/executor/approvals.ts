import { recordAudit } from '@/engine/audit/audit-log';
import { POLICY } from '@/engine/permissions/policy';
import type { Role } from '@/engine/types';
import {
  decidePending,
  getWorkflow,
  saveProgress,
  setStatus,
} from '@/services/workflows.service';

export class ApprovalError extends Error {
  constructor(
    message: string,
    readonly code: 'FORBIDDEN' | 'NOT_FOUND' | 'BAD_STATE',
  ) {
    super(message);
    this.name = 'ApprovalError';
  }
}

/** Admin approves or rejects the request. Once approved, the workflow is ready to run (PLANNED). */

export async function decideApprovals(
  workflowId: string,
  decision: 'approve' | 'reject',
  actor: { id?: string; role: Role },
) {
  if (!POLICY[actor.role].allow.includes('approvals:decide')) {
    throw new ApprovalError('Only an admin can decide approvals', 'FORBIDDEN');
  }
  const wf = await getWorkflow(workflowId);
  if (!wf) throw new ApprovalError('Workflow not found', 'NOT_FOUND');
  if (wf.status !== 'AWAITING_APPROVAL')
    throw new ApprovalError(
      'This workflow is not waiting for approval',
      'BAD_STATE',
    );

  const approvals = await decidePending(
    workflowId,
    decision === 'approve' ? 'APPROVED' : 'REJECTED',
    actor.role,
  );
  if (approvals.length === 0)
    throw new ApprovalError('There is nothing to approve', 'BAD_STATE');

  if (decision === 'approve') {
    await saveProgress(workflowId, wf.doc, 'PLANNED');
  } else {
    await saveProgress(
      workflowId,
      { ...wf.doc, error: 'Rejected by an admin' },
      'FAILED',
    );
  }
  for (const a of approvals) {
    await recordAudit({
      workflowId,
      type: decision === 'approve' ? 'approval.approved' : 'approval.rejected',
      actor,
      payload: {
        action: a.action,
        stepIndex: a.stepIndex,
        requestedByRole: a.requestedByRole,
      },
    });
  }
  return {
    status: decision === 'approve' ? ('PLANNED' as const) : ('FAILED' as const),
    decided: approvals.length,
  };
}
