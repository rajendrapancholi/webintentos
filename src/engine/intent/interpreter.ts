import { factsFromUrl } from '@/engine/state/facts';
import type { Entities, IntentKind } from '@/engine/types';
import { resolveEntities } from './entity-resolver';
import { extractWithLlm, loadLlmConfig, type LlmConfig } from './llm-client';
import { parseWithRules } from './rule-parser';
import type { Answers, Clarification, ParsedIntent } from './types';

export const MAX_TEXT_LENGTH = 500;

export const EXAMPLES = [
  'Compare these three products',
  'Find why this payment failed',
  "Prepare a report using last month's data",
  'Cancel order ORD-2044 and refund it',
  'Show failed payments',
];

export interface InterpretInput {
  text: string;
  /** Current browser URL (path + query), used to understand context like "these" or "this" */
  currentUrl: string;
  answers?: Answers;
  now?: Date;
}

export interface InterpretDeps {
  /** null = LLM disabled. undefined = read from environment. */
  llm?: LlmConfig | null;
  fetch?: typeof fetch;
}

interface Base {
  text: string;
  source: ParsedIntent['source'];
  confidence: number;
  assumptions: string[];
  /** LLM was tried but failed, so the rule parser ran instead: why? */
  fallbackReason?: string;
}

export type InterpretResult = Base &
  (
    | { status: 'resolved'; kind: IntentKind; entities: Entities }
    | {
        status: 'needs_clarification';
        kind: IntentKind;
        clarifications: Clarification[];
      }
    | { status: 'rejected'; kind: IntentKind; message: string }
    | { status: 'unsupported'; message: string; suggestions: string[] }
  );

/**
 * Sentence -> { kind, entities }. Tries LLM first (if enabled), then falls back to the rule parser.
 * Entities are always verified against the DB, and clarification is requested for incomplete or ambiguous inputs.
 */
export async function interpretIntent(
  input: InterpretInput,
  deps: InterpretDeps = {},
): Promise<InterpretResult> {
  const text = input.text.trim().replace(/\s+/g, ' ');
  const now = input.now ?? new Date();
  const base = {
    text,
    source: 'rules' as const,
    confidence: 0,
    assumptions: [] as string[],
  };

  if (!text)
    return {
      ...base,
      status: 'unsupported',
      message: 'Tell me what you want to get done.',
      suggestions: EXAMPLES,
    };
  if (text.length > MAX_TEXT_LENGTH) {
    return {
      ...base,
      status: 'unsupported',
      message: `Please keep it under ${MAX_TEXT_LENGTH} characters.`,
      suggestions: EXAMPLES,
    };
  }

  let parsed: ParsedIntent | undefined;
  let fallbackReason: string | undefined;

  const llm = deps.llm === undefined ? loadLlmConfig().config : deps.llm;
  if (llm) {
    try {
      const facts = factsFromUrl(input.currentUrl, now);
      parsed = await extractWithLlm(
        text,
        {
          view: facts.view ?? 'unknown',
          hasSelection: Boolean(facts.selection),
        },
        llm,
        { fetch: deps.fetch, now },
      );
      if (!parsed.kind) {
        fallbackReason = 'The AI could not match this to a known action';
        parsed = undefined;
      }
    } catch (e) {
      fallbackReason = e instanceof Error ? e.message : 'The AI request failed';
    }
  }
  parsed ??= parseWithRules(text, now);

  const meta = {
    text,
    source: parsed.source,
    confidence: parsed.confidence,
    fallbackReason,
  };
  if (!parsed.kind) {
    return {
      ...meta,
      assumptions: [],
      status: 'unsupported',
      message: "I can't do that yet. Here is what I can help with:",
      suggestions: EXAMPLES,
    };
  }

  const r = await resolveEntities(parsed.kind, parsed.mentions, {
    currentUrl: input.currentUrl,
    answers: input.answers,
    now,
  });
  switch (r.status) {
    case 'resolved':
      return {
        ...meta,
        assumptions: r.assumptions,
        status: 'resolved',
        kind: parsed.kind,
        entities: r.entities,
      };
    case 'needs_clarification':
      return {
        ...meta,
        assumptions: r.assumptions,
        status: 'needs_clarification',
        kind: parsed.kind,
        clarifications: r.clarifications,
      };
    case 'rejected':
      return {
        ...meta,
        assumptions: [],
        status: 'rejected',
        kind: parsed.kind,
        message: r.message,
      };
  }
}
