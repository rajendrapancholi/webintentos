import { z } from 'zod';

import { ApprovalError, decideApprovals } from '@/engine/executor/approvals';
import { getActor } from '@/lib/session';

const bodySchema = z.object({ decision: z.enum(['approve', 'reject']) });
const HTTP = { FORBIDDEN: 403, NOT_FOUND: 404, BAD_STATE: 409 } as const;

export async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success)
    return Response.json(
      {
        error: 'INVALID_REQUEST',
        message: 'Send { "decision": "approve" | "reject" }',
      },
      { status: 400 },
    );

  try {
    return Response.json(
      await decideApprovals(id, body.data.decision, await getActor()),
    );
  } catch (e) {
    if (e instanceof ApprovalError) {
      const approvalError = e as ApprovalError;
      const code = approvalError.code as keyof typeof HTTP;
      return Response.json(
        { error: approvalError.code, message: approvalError.message },
        { status: HTTP[code] ?? 400 },
      );
    }
    throw e;
  }
}
