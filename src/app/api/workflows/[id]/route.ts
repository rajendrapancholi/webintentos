import { getWorkflow } from '@/services/workflows.service';

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const wf = await getWorkflow(id);
  if (!wf)
    return Response.json(
      { error: 'NOT_FOUND', message: 'Workflow not found' },
      { status: 404 },
    );

  const { plan: _stored, doc, approvals, ...row } = wf;
  return Response.json({ workflow: { ...row, doc }, approvals });
}
