import { listAudit, verifyAuditChain } from '@/engine/audit/audit-log';

// ?workflowId=...&type=step.verified&limit=100.
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const workflowId = sp.get('workflowId') ?? undefined;
  const events = await listAudit({
    workflowId,
    type: sp.get('type') ?? undefined,
    limit: Number(sp.get('limit')) || 100,
  });
  const integrity = workflowId ? await verifyAuditChain(workflowId) : undefined;
  return Response.json({ events, integrity });
}
