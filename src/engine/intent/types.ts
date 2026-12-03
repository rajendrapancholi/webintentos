import type { Entities, IntentKind } from '@/engine/types';

/**
 * Raw entities mentioned in the user's text before matching against the DB. Both the LLM and rule parser produce this.
 * Never contains actual IDs—those are fetched from the DB by the entity-resolver.
 */
export interface Mentions {
  productNames?: string[];
  refersToSelection?: boolean; // "these", "selected"
  paymentRef?: string; // "PAY-1042"
  refersToOpenPayment?: boolean; // "this payment"
  orderNumber?: string; // "ORD-2044"
  amountPaise?: number;
  range?: { from: string; to: string; label?: string };
  vagueRange?: string; // "recently": cannot infer an exact range, must ask the user
  status?: string; // failed | cancelled | refunded | ...
}

export interface ParsedIntent {
  kind: IntentKind | null;
  confidence: number;
  mentions: Mentions;
  source: 'rules' | 'llm';
}

export interface ClarificationOption {
  value: string;
  label: string;
  detail?: string;
}

export interface Clarification {
  /** The key used to return the user's response in the Answers object */
  id: string;
  question: string;
  type: 'single' | 'multi';
  options: ClarificationOption[];
  min?: number;
  max?: number;
}

export type Answers = Record<string, unknown>;

export type Resolution =
  | { status: 'resolved'; entities: Entities; assumptions: string[] }
  | {
      status: 'needs_clarification';
      clarifications: Clarification[];
      assumptions: string[];
    }
  | { status: 'rejected'; message: string };
