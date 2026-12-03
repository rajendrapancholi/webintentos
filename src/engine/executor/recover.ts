import { registry as defaultRegistry } from '@/engine/registry';
import type { ActionRegistry } from '@/engine/registry/registry';
import {
  claimStale,
  findStaleRunning,
  getWorkflow,
  saveProgress,
} from '@/services/workflows.service';
import { compensateSteps, makeEmitter, type Env } from './executor';

/** If there is no step progress for this long (updatedAt updates on every verified step), the run is considered stuck. */
export const STALE_AFTER_MS = 2 * 60_000;

/**
 * If a serverless function stops mid-run (timeout, redeploy, crash), the workflow remains stuck in RUNNING.
 * This undoes its verified mutating steps in reverse order so nothing is left half-done.
 * Limitation: if a crash happens right after a step changes state but before verification is saved, that single step won't have a record.
 */
export async function recoverStaleWorkflows(
  opts: { olderThanMs?: number; registry?: ActionRegistry } = {},
): Promise<number> {
  const cutoff = new Date(Date.now() - (opts.olderThanMs ?? STALE_AFTER_MS));
  let recovered = 0;

  for (const id of await findStaleRunning(cutoff)) {
    if (!(await claimStale(id, cutoff))) continue;

    const wf = await getWorkflow(id);
    if (!wf) continue;
    const actor = { id: wf.actorId ?? undefined, role: wf.actorRole };
    const records = wf.doc.steps;
    const env: Env = {
      id,
      reg: opts.registry ?? defaultRegistry,
      ctx: { actor, workflowId: id, memory: {} },
      records,
      emit: makeEmitter(id, actor),
    };
    const reason =
      'Interrupted: the server stopped before this workflow finished';

    const gen = compensateSteps(env, reason);
    let result = { undone: 0, failures: 0 };
    for (;;) {
      const step = await gen.next();
      if (step.done) {
        result = step.value;
        break;
      }
    }

    await saveProgress(
      id,
      { ...wf.doc, steps: records, error: reason },
      result.failures ? 'FAILED' : result.undone ? 'ROLLED_BACK' : 'FAILED',
    );
    await env.emit({
      type: 'workflow.failed',
      reason,
      rolledBack: result.undone > 0 && result.failures === 0,
      needsManualReview: result.failures > 0,
    });
    recovered++;
  }
  return recovered;
}
