import { z } from 'zod';

import { INTENT_KINDS, type IntentKind } from '@/engine/types';
import { parseDatePhrase } from './date-phrases';
import { buildSystemPrompt, TOOL_NAME } from './prompts';
import { KNOWN_STATUS_WORDS } from './rule-parser';
import type { Mentions, ParsedIntent } from './types';

export interface LlmConfig {
  provider: 'anthropic' | 'gemini';
  apiKey: string;
  model: string;
  timeoutMs: number;
}

const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_ANTHROPIC_MODEL = 'claude-haiku-5-5';

/** LLM runs only when LLM_ENABLED=true and an API key is provided. Otherwise, `reason` explains why it didn't run. */
export function loadLlmConfig(
  env: Record<string, string | undefined> = process.env,
): { config: LlmConfig | null; reason?: string } {
  if (env.LLM_ENABLED !== 'true') {
    return { config: null, reason: 'LLM_ENABLED is not true' };
  }
  if (!env.LLM_API_KEY) {
    return { config: null, reason: 'LLM_API_KEY is missing' };
  }

  const provider = env.LLM_PROVIDER === 'gemini' ? 'gemini' : 'anthropic';
  const model =
    env.LLM_MODEL?.trim() ||
    (provider === 'gemini' ? DEFAULT_GEMINI_MODEL : DEFAULT_ANTHROPIC_MODEL);

  const parsedTimeout = Number(env.LLM_TIMEOUT_MS ?? 8000);
  const timeoutMs =
    Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : 8000;

  return {
    config: {
      provider,
      apiKey: env.LLM_API_KEY,
      model,
      timeoutMs,
    },
  };
}

type AnyKind = IntentKind | 'unsupported';

export const llmOutputSchema = z.object({
  kind: z.enum([...INTENT_KINDS, 'unsupported'] as [AnyKind, ...AnyKind[]]),
  confidence: z.number().min(0).max(1),
  mentions: z.object({
    productNames: z.array(z.string().min(1).max(80)).max(8).optional(),
    refersToSelection: z.boolean().optional(),
    paymentRef: z.string().max(40).optional(),
    refersToOpenPayment: z.boolean().optional(),
    orderNumber: z.string().max(40).optional(),
    amountRupees: z.number().positive().max(10_000_000).optional(),
    datePhrase: z.string().max(80).optional(),
    status: z.string().max(40).optional(),
  }),
});
export type LlmOutput = z.infer<typeof llmOutputSchema>;

/** Validates strings returned by the LLM and converts them into Mentions, silently discarding any malformed entries. */
function toMentions(raw: LlmOutput['mentions'], now: Date): Mentions {
  const m: Mentions = {};

  if (raw.productNames?.length) {
    const cleaned = raw.productNames.map((n) => n.trim()).filter(Boolean);
    if (cleaned.length) m.productNames = cleaned;
  }

  if (raw.refersToSelection) m.refersToSelection = true;
  if (raw.refersToOpenPayment) m.refersToOpenPayment = true;

  const pay = raw.paymentRef?.match(/PAY[\s-]*(\d+)/i);
  if (pay) m.paymentRef = `PAY-${pay[1]}`;

  const ord = raw.orderNumber?.match(/ORD[\s-]*(\d+)/i);
  if (ord) m.orderNumber = `ORD-${ord[1]}`;

  if (typeof raw.amountRupees === 'number' && raw.amountRupees > 0) {
    m.amountPaise = Math.round(raw.amountRupees * 100);
  }

  const status = raw.status?.toLowerCase().trim();
  if (status && KNOWN_STATUS_WORDS.includes(status)) {
    m.status = status;
  }

  if (raw.datePhrase) {
    const d = parseDatePhrase(raw.datePhrase, now); // Code resolves the date, not the LLM
    if (d.type === 'range') m.range = { ...d.range, label: d.label };
    if (d.type === 'vague') m.vagueRange = d.phrase;
    if (d.type === 'none') m.vagueRange = raw.datePhrase;
  }

  return m;
}

function jsonSchema() {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(
    llmOutputSchema,
  ) as Record<string, unknown>;
  return schema;
}

function parseJsonLoose(rawText: string): unknown {
  const trimmed = rawText.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(unfenced);
}

async function callAnthropic(
  text: string,
  system: string,
  cfg: LlmConfig,
  f: typeof fetch,
  signal: AbortSignal,
): Promise<unknown> {
  const res = await f('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal,
    headers: {
      'content-type': 'application/json',
      'x-api-key': cfg.apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: cfg.model,
      max_tokens: 600,
      temperature: 0,
      system,
      tools: [
        {
          name: TOOL_NAME,
          description: "Report the intent extracted from the user's message.",
          input_schema: jsonSchema(),
        },
      ],
      tool_choice: { type: 'tool', name: TOOL_NAME },
      messages: [{ role: 'user', content: text }],
    }),
  });
  if (!res.ok) throw new Error(`Anthropic API returned ${res.status}`);

  const data = (await res.json()) as {
    content?: { type: string; input?: unknown }[];
  };
  const block = data.content?.find((b) => b.type === 'tool_use');
  if (!block) throw new Error('The model did not return structured output');
  return block.input;
}

async function callGemini(
  text: string,
  system: string,
  cfg: LlmConfig,
  f: typeof fetch,
  signal: AbortSignal,
): Promise<unknown> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`;

  const res = await f(endpoint, {
    method: 'POST',
    signal,
    headers: {
      'content-type': 'application/json',
      'x-goog-api-key': cfg.apiKey,
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [
          {
            text: `${system}\n\nReturn ONLY a valid JSON object matching this schema:\n${JSON.stringify(jsonSchema())}`,
          },
        ],
      },
      contents: [{ role: 'user', parts: [{ text }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0,
      },
    }),
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(
      `Gemini API returned ${res.status}${errBody ? `: ${errBody.slice(0, 200)}` : ''}`,
    );
  }

  const data = (await res.json()) as {
    candidates?: {
      content?: { parts?: { text?: string }[] };
      finishReason?: string;
    }[];
  };

  const out = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!out) {
    throw new Error(
      `The model returned no text (finishReason: ${data.candidates?.[0]?.finishReason ?? 'unknown'})`,
    );
  }

  return parseJsonLoose(out);
}

/**
 * Extracts intent and mentions from the LLM. Throws on any error (timeout, HTTP error, invalid JSON);
 * the interpreter catches this and falls back to the rule parser.
 */
export async function extractWithLlm(
  text: string,
  ctx: { view: string; hasSelection: boolean },
  cfg: LlmConfig,
  opts: { fetch?: typeof fetch; now?: Date } = {},
): Promise<ParsedIntent> {
  const f = opts.fetch ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);

  try {
    const system = buildSystemPrompt(ctx);
    const raw =
      cfg.provider === 'anthropic'
        ? await callAnthropic(text, system, cfg, f, controller.signal)
        : await callGemini(text, system, cfg, f, controller.signal);

    const parsed = llmOutputSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error("The model's answer did not match the expected format");
    }

    return {
      kind: parsed.data.kind === 'unsupported' ? null : parsed.data.kind,
      confidence: parsed.data.confidence,
      mentions: toMentions(parsed.data.mentions, opts.now ?? new Date()),
      source: 'llm',
    };
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') {
      throw new Error(`The AI request timed out after ${cfg.timeoutMs} ms`);
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
