import { listWorkflows } from '@/services/workflows.service';
import { WORKFLOW_STATUSES } from '@/types/db';

// ?status=AWAITING_APPROVAL (admin ka approvals inbox) &limit=20
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const status = WORKFLOW_STATUSES.find((s) => s === sp.get('status'));
  const workflows = await listWorkflows({
    status,
    limit: Number(sp.get('limit')) || 20,
  });
  return Response.json({ workflows });
}
