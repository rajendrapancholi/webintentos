import type { Role } from '@/types/db';

export type { Role };

export const PERMISSIONS = [
  'products:read',
  'orders:read',
  'orders:cancel',
  'payments:read',
  'payments:read_logs',
  'payments:refund',
  'reports:read',
  'reports:create',
  'reports:export',
  'audit:read',
  'approvals:decide',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export type Risk = 'low' | 'medium' | 'high';
export type Decision = 'allow' | 'deny' | 'needs_approval';

export type Facts = Record<string, string>;

export const INTENT_KINDS = [
  'compare_products',
  'explain_payment_failure',
  'prepare_report',
  'refund_payment',
  'cancel_order',
  'cancel_and_refund',
  'show_orders',
  'show_payments',
] as const;
export type IntentKind = (typeof INTENT_KINDS)[number];

export interface Entities {
  productIds?: string[];
  paymentRef?: string;
  orderNumber?: string;
  amountPaise?: number;
  range?: { from: string; to: string };
  orderStatus?: string;
  paymentStatus?: string;
}

export type UiEffect =
  { type: 'navigate'; url: string } | { type: 'download'; url: string };

export interface ActionContext {
  actor: { id?: string; role: Role };
  workflowId: string;
  memory: Record<string, unknown>;
}

export interface ActionResult {
  data?: unknown;
  ui?: UiEffect;
  before?: unknown;
  after?: unknown;
}

export interface VerifyResult {
  ok: boolean;
  message: string;
  observed?: unknown;
}

export interface PlanStep {
  index: number;
  action: string;
  label: string;
  params: Record<string, unknown>;
  risk: Risk;
  mutates: boolean;
  requires: Permission[];
  pre: Facts;
  eff: Facts;
  fallbackFor?: string;
}

export interface Plan {
  kind: IntentKind;
  entities: Entities;
  startFacts: Facts;
  goal: Facts;
  steps: PlanStep[];
  alreadySatisfied: boolean;
}
