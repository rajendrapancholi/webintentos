import type { WorkflowEvent } from '@/engine/executor/events';
import type { StepRecord, WorkflowDoc } from '@/engine/executor/types';
import type { PlanVerdict } from '@/engine/permissions/guard';
import { diffState, type DiffEntry } from '@/engine/state/diff';
import type { Decision, Plan, Risk, UiEffect } from '@/engine/types';
import type { WorkflowStatus } from '@/types/db';
import type { StepStatus } from '@/types/workflow';

export type Phase =
  | 'idle'
  | 'interpreting'
  | 'clarifying'
  | 'message'
  | 'planned'
  | 'awaiting_approval'
  | 'denied'
  | 'running'
  | 'finished';

export interface StepView {
  index: number;
  action: string;
  label: string;
  risk: Risk;
  mutates: boolean;
  status: StepStatus;
  decision?: Decision;
  decisionReason?: string;
  attempts: number;
  message?: string;
  error?: string;
  note?: string;
  durationMs?: number;
  diff?: DiffEntry[];
  data?: unknown;
  ui?: string;
  viaFallback?: boolean;
}

export type Outcome =
  | {
      type: 'completed';
      summary: { steps: number; replans: number; durationMs: number };
    }
  | {
      type: 'failed';
      reason: string;
      rolledBack: boolean;
      needsManualReview: boolean;
    }
  | { type: 'rolled_back'; undone: number }
  | { type: 'rejected'; reason: string };

export interface RunView {
  steps: StepView[];
  rollbackReason?: string;
  replans: { failedAction: string; error: string; fromIndex: number }[];
  outcome?: Outcome;
}

export const emptyRun = (): RunView => ({ steps: [], replans: [] });

const short = (url: string) => (url.length > 48 ? `${url.slice(0, 47)}…` : url);
export const describeUi = (effect: UiEffect) =>
  effect.type === 'navigate'
    ? `Opened ${short(effect.url)}`
    : 'Download started';

export function stepsFromPlan(plan: Plan, verdict?: PlanVerdict): StepView[] {
  return plan.steps.map((s) => {
    const d = verdict?.steps.find((v) => v.stepIndex === s.index);
    return {
      index: s.index,
      action: s.action,
      label: s.label,
      risk: s.risk,
      mutates: s.mutates,
      status:
        d?.decision === 'needs_approval' ? 'awaiting_approval' : 'pending',
      decision: d?.decision,
      decisionReason: d?.reason,
      attempts: 0,
    };
  });
}

const patch = (steps: StepView[], index: number, change: Partial<StepView>) =>
  steps.map((s) => (s.index === index ? { ...s, ...change } : s));

export function reduceEvent(state: RunView, e: WorkflowEvent): RunView {
  switch (e.type) {
    case 'workflow.started':
      return {
        ...state,
        outcome: undefined,
        steps: e.steps.map((b) => {
          const old = state.steps.find((s) => s.index === b.index);
          return {
            ...(old ?? { attempts: 0 }),
            ...b,
            status: 'pending' as const,
          };
        }),
      };
    case 'step.started':
      return {
        ...state,
        steps: patch(state.steps, e.index, {
          status: 'running',
          attempts: e.attempt,
          note: undefined,
        }),
      };
    case 'step.retrying':
      return {
        ...state,
        steps: patch(state.steps, e.index, {
          status: 'retrying',
          note: `Retrying after: ${e.error}`,
        }),
      };
    case 'step.ui':
      return {
        ...state,
        steps: patch(state.steps, e.index, { ui: describeUi(e.effect) }),
      };
    case 'step.verified':
      return {
        ...state,
        steps: patch(state.steps, e.index, {
          status: 'verified',
          message: e.message,
          durationMs: e.durationMs,
          diff: e.diff,
          data: e.data,
          error: undefined,
          note: undefined,
        }),
      };
    case 'step.failed':
      return {
        ...state,
        steps: patch(state.steps, e.index, {
          status: 'failed',
          error: e.error,
          attempts: e.attempts,
          note: undefined,
        }),
      };
    case 'workflow.replanned':
      return {
        ...state,
        replans: [
          ...state.replans,
          {
            failedAction: e.failedAction,
            error: e.error,
            fromIndex: e.fromIndex,
          },
        ],
        steps: [
          ...state.steps.filter((s) => s.index < e.fromIndex),
          ...e.steps.map((b): StepView => ({
            ...b,
            status: 'pending',
            attempts: 0,
            viaFallback: true,
          })),
        ],
      };
    case 'rollback.started':
      return { ...state, rollbackReason: e.reason };
    case 'step.rolled_back':
      return {
        ...state,
        steps: patch(state.steps, e.index, { status: 'rolled_back' }),
      };
    case 'step.rollback_failed':
      return {
        ...state,
        steps: patch(state.steps, e.index, { note: `Undo failed: ${e.error}` }),
      };
    case 'workflow.completed':
      return { ...state, outcome: { type: 'completed', summary: e.summary } };
    case 'workflow.rolled_back':
      return { ...state, outcome: { type: 'rolled_back', undone: e.undone } };
    case 'workflow.failed':
      return {
        ...state,
        outcome: {
          type: 'failed',
          reason: e.reason,
          rolledBack: e.rolledBack,
          needsManualReview: e.needsManualReview,
        },
      };
    case 'workflow.rejected':
      return { ...state, outcome: { type: 'rejected', reason: e.reason } };
  }
}

function recordToView(r: StepRecord, doc: WorkflowDoc): StepView {
  const d = doc.verdict.steps.find((v) => v.action === r.action);
  return {
    index: r.index,
    action: r.action,
    label: r.label,
    risk: doc.plan.steps.find((s) => s.action === r.action)?.risk ?? 'low',
    mutates: r.mutates,
    status: r.status,
    decision: d?.decision,
    attempts: r.attempts,
    message: r.verifyMessage,
    error: r.error,
    diff: r.result ? diffState(r.result.before, r.result.after) : undefined,
    data: r.result?.data,
    ui: r.result?.ui ? describeUi(r.result.ui) : undefined,
    viaFallback: doc.replans.some((p) =>
      p.newSteps.some((n) => n.index === r.index),
    ),
  };
}

export function viewFromWorkflow(
  status: WorkflowStatus,
  doc: WorkflowDoc,
): { phase: Phase; run: RunView } {
  const planned = stepsFromPlan(doc.plan, doc.verdict);
  const steps = doc.steps.length
    ? [
        ...doc.steps.map((r) => recordToView(r, doc)),
        ...planned.slice(doc.steps.length),
      ]
    : planned;
  const settled = doc.steps.length
    ? doc.steps.map((r) => recordToView(r, doc))
    : planned;
  const run: RunView = {
    steps:
      status === 'RUNNING' ||
      status === 'PLANNED' ||
      status === 'AWAITING_APPROVAL'
        ? steps
        : settled,
    replans: doc.replans.map((p) => ({
      failedAction: p.failedAction,
      error: p.error,
      fromIndex: p.atIndex + 1,
    })),
  };

  switch (status) {
    case 'PLANNED':
      return { phase: 'planned', run };
    case 'AWAITING_APPROVAL':
      return { phase: 'awaiting_approval', run };
    case 'RUNNING':
      return { phase: 'running', run };
    case 'COMPLETED':
      return {
        phase: 'finished',
        run: {
          ...run,
          outcome: {
            type: 'completed',
            summary: {
              steps: doc.steps.length,
              replans: doc.replans.length,
              durationMs: 0,
            },
          },
        },
      };
    case 'ROLLED_BACK':
      return {
        phase: 'finished',
        run: {
          ...run,
          outcome: doc.error
            ? {
                type: 'failed',
                reason: doc.error,
                rolledBack: true,
                needsManualReview: false,
              }
            : {
                type: 'rolled_back',
                undone: doc.steps.filter((s) => s.status === 'rolled_back')
                  .length,
              },
        },
      };
    default: // FAILED (denied, rejected by admin, or run fail)
      return {
        phase: doc.outcome === 'denied' ? 'denied' : 'finished',
        run: {
          ...run,
          outcome: {
            type: 'failed',
            reason: doc.error ?? 'The workflow failed',
            rolledBack: false,
            needsManualReview: false,
          },
        },
      };
  }
}
