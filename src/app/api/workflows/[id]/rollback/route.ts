import { rollbackWorkflow } from '@/engine/executor/executor';
import { getActor } from '@/lib/session';
import { sseResponse } from '@/lib/sse';

export const maxDuration = 60;

/** Completed workflow ko undo karta hai (sirf admin). Events SSE se stream hote hain. */
export async function POST(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  return sseResponse(rollbackWorkflow(id, { caller: await getActor() }));
}
