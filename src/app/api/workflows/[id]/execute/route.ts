import { runWorkflow } from '@/engine/executor/executor';
import { limitOrResponse } from '@/lib/rate-limit';
import { getActor } from '@/lib/session';
import { sseResponse } from '@/lib/sse';

export const maxDuration = 60;

const num = (v: string | undefined, fallback: number) =>
  v !== undefined && v !== '' && !Number.isNaN(Number(v))
    ? Number(v)
    : fallback;

/**
 * Runs a saved workflow and streams step events via SSE.
 * Uses POST (since it changes state), so the client reads the stream via fetch() + ReadableStream rather than EventSource.
 */
export async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const limited = limitOrResponse(
    req,
    'execute',
    Number(process.env.RATE_LIMIT_EXECUTE_PER_MIN ?? 20),
  );
  if (limited) return limited;
  const { id } = await ctx.params;
  const caller = await getActor();
  return sseResponse(
    runWorkflow(id, {
      caller,
      stepDelayMs: num(process.env.EXECUTOR_STEP_DELAY_MS, 500),
      retryDelayMs: num(process.env.EXECUTOR_RETRY_DELAY_MS, 400),
    }),
  );
}
