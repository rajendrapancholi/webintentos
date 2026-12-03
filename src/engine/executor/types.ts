import type { PlanVerdict } from '@/engine/permissions/guard';
import type { ActionResult, Entities, IntentKind, Plan } from '@/engine/types';
import type { StepStatus } from '@/types/workflow';

/** Runtime record (history) of a single step. Failed and rolled-back steps are also kept here. */
export interface StepRecord {
  index: number;
  action: string;
  label: string;
  params: Record<string, unknown>;
  mutates: boolean;
  status: StepStatus;
  attempts: number;
  result?: ActionResult;
  verifyMessage?: string;
  error?: string;
  startedAt?: string;
  finishedAt?: string;
}

export interface ReplanRecord {
  atIndex: number;
  failedAction: string;
  error: string;
  newSteps: { index: number; action: string; label: string }[];
}

/**
 * This entire document is stored in Workflow.plan (JSON column) so the schema doesn't need to be changed.
 * The executor always reads the plan from here (the DB), never from the client.
 */
export interface WorkflowDoc {
  version: 1;
  text: string;
  currentUrl: string;
  kind: IntentKind;
  entities: Entities;
  assumptions: string[];
  source: 'rules' | 'llm';
  plan: Plan;
  verdict: PlanVerdict;
  replannedFrom?: PlanVerdict;
  outcome?: 'denied';
  steps: StepRecord[];
  replans: ReplanRecord[];
  error?: string;
}
