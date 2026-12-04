import { rollbackWorkflow } from '@/engine/executor/executor';
import { getActor } from '@/lib/session';
import { sseResponse } from '@/lib/sse';

export const maxDuration = 60;

/** Undoes a completed workflow (admin only). Streams events via SSE. */
export async function POST(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  return sseResponse(rollbackWorkflow(id, { caller: await getActor() }));
}
