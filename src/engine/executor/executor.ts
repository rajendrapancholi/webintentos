import { recordAudit } from '@/engine/audit/audit-log';
import {
  decideStep,
  evaluatePlan,
  type PlanVerdict,
} from '@/engine/permissions/guard';
import { validatePlan } from '@/engine/planner/validator';
import { registry as defaultRegistry } from '@/engine/registry';
import type { ActionRegistry } from '@/engine/registry/registry';
import { diffState } from '@/engine/state/diff';
import { holds, normalize } from '@/engine/state/facts';
import type { ActionContext, Facts, PlanStep, Role } from '@/engine/types';
import { claim, getWorkflow, saveProgress } from '@/services/workflows.service';
import type { EventInput, StepBrief, WorkflowEvent } from './events';
import { errorMessage, isRetryable, replanAround } from './recovery';
import type { ReplanRecord, StepRecord, WorkflowDoc } from './types';

type StepVerdict = PlanVerdict['steps'][number];

export interface RunOptions {
  caller: { id?: string; role: Role };
  registry?: ActionRegistry;
  stepDelayMs?: number;
  retryDelayMs?: number;
  maxAttempts?: number;
  maxReplans?: number;
}

type Actor = { id?: string; role: Role };

export interface Env {
  id: string;
  reg: ActionRegistry;
  ctx: ActionContext;
  records: StepRecord[];
  emit: (
    e: EventInput,
    extra?: Record<string, unknown>,
    audited?: boolean,
  ) => Promise<WorkflowEvent>;
}

const sleep = (ms: number) =>
  ms > 0 ? new Promise<void>((r) => setTimeout(r, ms)) : Promise.resolve();
const brief = (
  s: Pick<PlanStep, 'action' | 'label' | 'risk' | 'mutates'>,
  index: number,
): StepBrief => ({
  index,
  action: s.action,
  label: s.label,
  risk: s.risk,
  mutates: s.mutates,
});

export function makeEmitter(id: string, actor: Actor): Env['emit'] {
  return async (e, extra, audited = true) => {
    const event = {
      ...e,
      workflowId: id,
      at: new Date().toISOString(),
    } as WorkflowEvent;
    if (audited) {
      const { type, workflowId: _w, at: _a, ...rest } = event;
      await recordAudit({
        workflowId: id,
        type,
        actor,
        payload: { ...rest, ...extra },
      });
    }
    return event;
  };
}

export async function* compensateSteps(
  env: Env,
  reason: string,
): AsyncGenerator<WorkflowEvent, { undone: number; failures: number }> {
  yield await env.emit({ type: 'rollback.started', reason });
  let undone = 0;
  let failures = 0;

  for (const rec of [...env.records].reverse()) {
    if (!rec.mutates || !rec.result || rec.status === 'rolled_back') continue;
    const action = env.reg.get(rec.action);
    if (!action?.compensate) continue;
    try {
      await action.compensate(
        env.ctx,
        action.params.parse(rec.params),
        rec.result,
      );
      rec.status = 'rolled_back';
      undone++;
      yield await env.emit(
        { type: 'step.rolled_back', index: rec.index },
        {
          action: rec.action,
          before: rec.result.after,
          after: rec.result.before,
          diff: diffState(rec.result.after, rec.result.before),
        },
      );
    } catch (e) {
      failures++;
      yield await env.emit(
        {
          type: 'step.rollback_failed',
          index: rec.index,
          error: errorMessage(e),
        },
        { action: rec.action },
      );
    }
  }
  return { undone, failures };
}

/**
 * Runs a saved workflow step by step: permission re-check -> run -> verify (against actual state)
 * -> retry / new plan / rollback. Each event is yielded (for SSE) and saved to the audit log.
 * Even if the client disconnects, the route lets this generator finish so the state doesn't get corrupted.
 */
export async function* runWorkflow(
  id: string,
  opts: RunOptions,
): AsyncGenerator<WorkflowEvent> {
  const reg = opts.registry ?? defaultRegistry;
  const o = {
    stepDelayMs: 0,
    retryDelayMs: 300,
    maxAttempts: 2,
    maxReplans: 2,
    ...opts,
  };
  const startedAt = Date.now();
  const at = () => new Date().toISOString();
  const reject = (reason: string): WorkflowEvent => ({
    type: 'workflow.rejected',
    workflowId: id,
    at: at(),
    reason,
  });

  const wf = await getWorkflow(id);
  if (!wf) return void (yield reject('Workflow not found'));
  if (o.caller.role !== wf.actorRole && o.caller.role !== 'ADMIN') {
    return void (yield reject(
      'Only the person who asked, or an admin, can run this workflow',
    ));
  }
  if (wf.status === 'AWAITING_APPROVAL')
    return void (yield reject("Waiting for an admin's approval"));
  if (wf.status !== 'PLANNED')
    return void (yield reject(
      `This workflow is ${wf.status.toLowerCase().replace('_', ' ')} and cannot be run`,
    ));
  if (!(await claim(id, 'PLANNED')))
    return void (yield reject('This workflow is already being run'));

  // From here on, this caller is the sole runner (status RUNNING)
  const doc: WorkflowDoc = { ...wf.doc, steps: [], replans: [] };
  const actor: Actor = { id: wf.actorId ?? undefined, role: wf.actorRole }; // actions run with the requester's permissions
  const emit = makeEmitter(id, actor);
  const records: StepRecord[] = [];
  const replanLog: ReplanRecord[] = [];
  const env: Env = {
    id,
    reg,
    ctx: { actor, workflowId: id, memory: {} },
    records,
    emit,
  };
  const save = (status?: Parameters<typeof saveProgress>[2]) =>
    saveProgress(id, { ...doc, steps: records, replans: replanLog }, status);

  const failEarly = async function* (
    reason: string,
  ): AsyncGenerator<WorkflowEvent> {
    doc.error = reason;
    await save('FAILED');
    yield await emit({
      type: 'workflow.failed',
      reason,
      rolledBack: false,
      needsManualReview: false,
    });
  };

  // Even though the plan comes from the DB, re-validate and check permissions again: trust only the registry

  const validation = validatePlan(wf.doc.plan, reg);
  if (!validation.ok)
    return void (yield* failEarly(
      `The saved plan is not valid: ${validation.issues[0].message}`,
    ));

  const approved = new Set(
    wf.approvals
      .filter(
        (a: { status: string; action: string }) => a.status === 'APPROVED',
      )
      .map((a: { action: string }) => a.action),
  );
  const verdict = evaluatePlan(wf.actorRole, wf.doc.plan, reg);
  const blocked = verdict.steps.find(
    (s: StepVerdict) =>
      s.decision === 'deny' ||
      (s.decision === 'needs_approval' && !approved.has(s.action)),
  );
  if (blocked)
    return void (yield* failEarly(
      blocked.decision === 'deny'
        ? blocked.reason
        : `Approval is missing for ${blocked.action}`,
    ));

  let queue: PlanStep[] = [...wf.doc.plan.steps];
  let facts: Facts = normalize(wf.doc.plan.startFacts);
  let replans = 0;
  const excluded = new Set<string>();

  yield await emit(
    { type: 'workflow.started', steps: queue.map((s, i) => brief(s, i)) },
    { text: doc.text },
  );

  while (queue.length) {
    const planned = queue.shift()!;
    const index = records.length;
    const step: PlanStep = { ...planned, index };
    const action = reg.get(step.action)!;
    const params = action.params.parse(step.params);
    const rec: StepRecord = {
      index,
      action: step.action,
      label: step.label,
      params: step.params,
      mutates: action.mutates,
      status: 'pending',
      attempts: 0,
    };
    records.push(rec);
    await sleep(o.stepDelayMs);

    let failure: { error: string; mutatedUnverified: boolean } | null = null;
    const stepStart = Date.now();
    const decision = decideStep(wf.actorRole, step, reg);

    if (
      decision.decision === 'deny' ||
      (decision.decision === 'needs_approval' && !approved.has(step.action))
    ) {
      failure = { error: decision.reason, mutatedUnverified: false };
    } else if (!holds(facts, action.pre(params))) {
      failure = {
        error: `${step.action} cannot run yet: its preconditions are not met`,
        mutatedUnverified: false,
      };
    } else {
      rec.startedAt = at();
      while (true) {
        rec.attempts++;
        rec.status = 'running';
        yield await emit(
          {
            type: 'step.started',
            index,
            label: step.label,
            attempt: rec.attempts,
          },
          { action: step.action, params: step.params },
        );
        try {
          rec.result = await action.run(env.ctx, params);
          break;
        } catch (e) {
          if (isRetryable(action, e) && rec.attempts < o.maxAttempts) {
            rec.status = 'retrying';
            yield await emit(
              {
                type: 'step.retrying',
                index,
                attempt: rec.attempts,
                error: errorMessage(e),
                delayMs: o.retryDelayMs,
              },
              { action: step.action },
            );
            await sleep(o.retryDelayMs);
            continue;
          }
          failure = { error: errorMessage(e), mutatedUnverified: false };
          break;
        }
      }

      if (!failure && rec.result) {
        // State verification: check against the actual DB state, don't just trust the executor's "done" signal
        const v = await action
          .verify(env.ctx, params, rec.result)
          .catch((e) => ({ ok: false, message: errorMessage(e) }));
        if (v.ok) {
          rec.status = 'verified';
          rec.verifyMessage = v.message;
          rec.finishedAt = at();
          facts = normalize({ ...facts, ...action.eff(params) });
          await save();
          if (rec.result.ui)
            yield await emit(
              { type: 'step.ui', index, effect: rec.result.ui },
              undefined,
              false,
            );
          yield await emit(
            {
              type: 'step.verified',
              index,
              message: v.message,
              durationMs: Date.now() - stepStart,
              diff: diffState(rec.result.before, rec.result.after),
              data: rec.result.data,
            },
            {
              action: step.action,
              params: step.params,
              result: rec.result,
              verify: v.message,
            },
          );
          continue;
        }
        failure = {
          error: `Verification failed: ${v.message}`,
          mutatedUnverified: action.mutates,
        };
      }
    }

    // failure: no retries left, now replan or rollback
    const error = failure?.error ?? 'Step did not finish';
    rec.status = 'failed';
    rec.error = error;
    rec.finishedAt = at();
    yield await emit(
      { type: 'step.failed', index, error, attempts: rec.attempts },
      { action: step.action, params: step.params },
    );
    excluded.add(step.action);

    if (!failure?.mutatedUnverified && replans < o.maxReplans) {
      const alt = replanAround({
        doc: wf.doc,
        facts,
        excluded,
        role: wf.actorRole,
        approved,
        registry: reg,
      });
      if (alt.ok) {
        replans++;
        queue = alt.steps;
        const newBriefs = alt.steps.map((s: PlanStep, k: number) =>
          brief(s, records.length + k),
        );
        replanLog.push({
          atIndex: index,
          failedAction: step.action,
          error,
          newSteps: newBriefs,
        });
        await save();
        yield await emit(
          {
            type: 'workflow.replanned',
            failedAction: step.action,
            error,
            fromIndex: records.length,
            steps: newBriefs,
          },
          { replacedSteps: queue.map((s) => s.action) },
        );
        continue;
      }
    }

    const { undone, failures } = yield* compensateSteps(env, error);
    doc.error = error;
    await save(failures ? 'FAILED' : undone ? 'ROLLED_BACK' : 'FAILED');
    yield await emit({
      type: 'workflow.failed',
      reason: error,
      rolledBack: undone > 0 && failures === 0,
      needsManualReview: failures > 0,
    });
    return;
  }

  if (!holds(facts, wf.doc.plan.goal)) {
    const reason = 'The steps finished but the goal was not reached';
    const { undone, failures } = yield* compensateSteps(env, reason);
    doc.error = reason;
    await save(failures ? 'FAILED' : undone ? 'ROLLED_BACK' : 'FAILED');
    yield await emit({
      type: 'workflow.failed',
      reason,
      rolledBack: undone > 0 && failures === 0,
      needsManualReview: failures > 0,
    });
    return;
  }

  await save('COMPLETED');
  yield await emit({
    type: 'workflow.completed',
    summary: {
      steps: records.length,
      replans,
      durationMs: Date.now() - startedAt,
    },
  });
}

/**
 * Undoes a completed workflow (admin only). Reverses mutating steps in reverse order using their saved results.
 */
export async function* rollbackWorkflow(
  id: string,
  opts: { caller: Actor; registry?: ActionRegistry },
): AsyncGenerator<WorkflowEvent> {
  const reg = opts.registry ?? defaultRegistry;
  const at = () => new Date().toISOString();
  const reject = (reason: string): WorkflowEvent => ({
    type: 'workflow.rejected',
    workflowId: id,
    at: at(),
    reason,
  });

  const wf = await getWorkflow(id);
  if (!wf) return void (yield reject('Workflow not found'));
  if (opts.caller.role !== 'ADMIN')
    return void (yield reject('Only an admin can undo a workflow'));
  if (wf.status !== 'COMPLETED')
    return void (yield reject('Only a completed workflow can be undone'));

  const records: StepRecord[] = wf.doc.steps;
  if (!records.some((r) => r.mutates && r.result && r.status !== 'rolled_back'))
    return void (yield reject(
      'This workflow changed nothing, so there is nothing to undo',
    ));
  if (!(await claim(id, 'COMPLETED')))
    return void (yield reject('This workflow is already being changed'));

  const emit = makeEmitter(id, opts.caller);
  const env: Env = {
    id,
    reg,
    ctx: { actor: opts.caller, workflowId: id, memory: {} },
    records,
    emit,
  };
  const { undone, failures } = yield* compensateSteps(
    env,
    `Undo requested by ${opts.caller.role.toLowerCase()}`,
  );

  await saveProgress(
    id,
    {
      ...wf.doc,
      steps: records,
      error: failures ? 'Undo did not fully succeed' : wf.doc.error,
    },
    failures ? 'FAILED' : 'ROLLED_BACK',
  );
  yield failures
    ? await emit({
        type: 'workflow.failed',
        reason: 'Undo did not fully succeed',
        rolledBack: false,
        needsManualReview: true,
      })
    : await emit({ type: 'workflow.rolled_back', undone });
}
