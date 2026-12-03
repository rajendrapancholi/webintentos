import type { DiffEntry } from '@/engine/state/diff';
import type { Risk, UiEffect } from '@/engine/types';

export interface StepBrief {
  index: number;
  action: string;
  label: string;
  risk: Risk;
  mutates: boolean;
}

type Base = { workflowId: string; at: string };

export type WorkflowEvent = Base &
  (
    | { type: 'workflow.rejected'; reason: string }
    | { type: 'workflow.started'; steps: StepBrief[] }
    | { type: 'step.started'; index: number; label: string; attempt: number }
    | {
        type: 'step.retrying';
        index: number;
        attempt: number;
        error: string;
        delayMs: number;
      }
    | { type: 'step.ui'; index: number; effect: UiEffect }
    | {
        type: 'step.verified';
        index: number;
        message: string;
        durationMs: number;
        diff: DiffEntry[];
        data?: unknown;
      }
    | { type: 'step.failed'; index: number; error: string; attempts: number }
    | {
        type: 'workflow.replanned';
        failedAction: string;
        error: string;
        fromIndex: number;
        steps: StepBrief[];
      }
    | { type: 'rollback.started'; reason: string }
    | { type: 'step.rolled_back'; index: number }
    | { type: 'step.rollback_failed'; index: number; error: string }
    | {
        type: 'workflow.completed';
        summary: { steps: number; replans: number; durationMs: number };
      }
    | { type: 'workflow.rolled_back'; undone: number }
    | {
        type: 'workflow.failed';
        reason: string;
        rolledBack: boolean;
        needsManualReview: boolean;
      }
  );

export type EventInput = WorkflowEvent extends infer E
  ? E extends unknown
    ? Omit<E, 'workflowId' | 'at'>
    : never
  : never;
