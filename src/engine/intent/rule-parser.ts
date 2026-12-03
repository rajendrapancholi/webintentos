import type { IntentKind } from '@/engine/types';
import { parseDatePhrase } from './date-phrases';
import type { Mentions, ParsedIntent } from './types';

/**
 * Offline fallback: keeps the demo working even if the LLM is disabled, missing a key, or fails.
 * Also understands common Hinglish words (kyun, dikhao, karo).
 */

const SHOW =
  /\b(show|list|open|view|see|display|go to|take me|find|get|dikhao|dikha)\b/;

// First matching status wins. Order matters.
const STATUS_WORDS: [string, RegExp][] = [
  ['failed', /\b(?:fail(?:ed|ures?)?|declined)\b/],
  ['cancelled', /\bcancel(?:l?ed)\b/],
  ['refunded', /\brefunded\b/],
  ['delivered', /\bdelivered\b/],
  ['shipped', /\bshipped\b/],
  ['pending', /\bpending\b/],
  ['paid', /\bpaid\b/],
  ['captured', /\b(?:captured|successful|succeeded)\b/],
];

export const extractStatus = (lower: string) =>
  STATUS_WORDS.find(([, re]) => re.test(lower))?.[0];
export const KNOWN_STATUS_WORDS = STATUS_WORDS.map(([w]) => w);

function detectKind(s: string): {
  kind: IntentKind | null;
  confidence: number;
} {
  const cancel = /\bcancel\b/.test(s);
  const refund = /\brefund\b/.test(s);
  if (cancel && refund) return { kind: 'cancel_and_refund', confidence: 0.95 };
  if (refund) return { kind: 'refund_payment', confidence: 0.9 };
  if (cancel) return { kind: 'cancel_order', confidence: 0.9 };

  const why =
    /\b(?:why|reason|cause|root cause|what happened|what went wrong|investigate|diagnose|debug|figure out|find out|kyun|kyu|wajah)\b/.test(
      s,
    );
  const fail =
    /\b(?:fail(?:ed|ure|ing|s)?|declin(?:e|ed)|unsuccessful|didn'?t go through|did not go through|not go through|went wrong)\b/.test(
      s,
    );
  if (why && fail) return { kind: 'explain_payment_failure', confidence: 0.9 };

  if (
    /\b(?:compare|comparison|versus|vs|difference between|differences between|which (?:one )?is better|tulna)\b/.test(
      s,
    )
  ) {
    return { kind: 'compare_products', confidence: 0.9 };
  }

  if (
    /\b(?:report|summary|summarise|summarize|export|csv|download)\b/.test(s)
  ) {
    const create =
      /\b(?:prepare|generate|create|make|build|banao|bana do)\b/.test(s);
    const data =
      /\b(?:sales|revenue|orders|data|month|week|payments|numbers|performance)\b/.test(
        s,
      );
    return {
      kind: 'prepare_report',
      confidence: create ? 0.9 : data ? 0.85 : 0.7,
    };
  }

  const orders = s.search(/\borders?\b/);
  const payments = s.search(/\bpayments?\b/);
  if (orders >= 0 || payments >= 0) {
    const kind: IntentKind =
      payments < 0 || (orders >= 0 && orders < payments)
        ? 'show_orders'
        : 'show_payments';
    return { kind, confidence: SHOW.test(s) ? 0.8 : 0.6 };
  }
  return { kind: null, confidence: 0 };
}

const FILLER =
  /\b(?:please|pls|can you|could you|i (?:need|want|would like) to|let'?s|me|these|those|the|selected|chosen|checked|products?|items?|laptops?|headphones?|models?|devices?|two|three|four|both|all|side by side|side-by-side|together|each other|karo|kar do|for me|between)\b/gi;

function extractProductNames(t: string): string[] {
  const m = t.match(
    /\b(?:compare|comparison of|difference between|differences between|which (?:one )?is better(?: between)?)\b(.*)$/i,
  );
  const rest = (m ? m[1] : t).replace(/[?.!]+$/g, '').replace(FILLER, ' ');
  const seen = new Set<string>();
  return rest
    .split(
      /\s*(?:,|&|\band\b|\bvs\b|\bversus\b|\bwith\b|\bto\b|\bagainst\b|\bor\b)\s*/i,
    )
    .map((n) => n.replace(/\s+/g, ' ').trim())
    .filter(
      (n) =>
        n.length >= 2 &&
        !seen.has(n.toLowerCase()) &&
        seen.add(n.toLowerCase()),
    );
}

export function parseWithRules(
  text: string,
  now: Date = new Date(),
): ParsedIntent {
  const t = text.trim().replace(/\s+/g, ' ');
  const lower = t.toLowerCase();
  const { kind, confidence } = detectKind(lower);
  const mentions: Mentions = {};

  const pay =
    t.match(/\bPAY[\s-]*(\d{3,})\b/i) ??
    lower.match(
      /\bpayment\s*(?:id|no\.?|number|#)?\s*[:#-]?\s*(\d{3,})\b(?!\s*(?:rupees?|rs\b|inr))/,
    );
  if (pay) mentions.paymentRef = `PAY-${pay[1]}`;

  const ord =
    t.match(/\bORD[\s-]*(\d{3,})\b/i) ??
    lower.match(
      /\border\s*(?:id|no\.?|number|#)?\s*[:#-]?\s*(\d{3,})\b(?!\s*(?:rupees?|rs\b|inr))/,
    );
  if (ord) mentions.orderNumber = `ORD-${ord[1]}`;

  const amt =
    lower.match(/(?:₹|\brs\.?|\binr)\s*([\d,]+(?:\.\d+)?)/) ??
    lower.match(/\b([\d,]+(?:\.\d+)?)\s*(?:rupees?|rs\b|inr)/);
  if (amt) {
    const rupees = parseFloat(amt[1].replace(/,/g, ''));
    if (rupees > 0) mentions.amountPaise = Math.round(rupees * 100);
  }

  if (kind === 'compare_products') {
    const names = extractProductNames(t);
    if (names.length) mentions.productNames = names;
    if (/\b(?:these|those|selected|chosen|checked)\b/.test(lower))
      mentions.refersToSelection = true;
  }

  if (kind === 'explain_payment_failure' || kind === 'refund_payment') {
    if (/\b(?:this|current|open)\s+(?:payment|one|transaction)\b/.test(lower))
      mentions.refersToOpenPayment = true;
  }

  if (kind === 'prepare_report' || kind === 'show_orders') {
    const d = parseDatePhrase(lower, now);
    if (d.type === 'range') mentions.range = { ...d.range, label: d.label };
    if (d.type === 'vague') mentions.vagueRange = d.phrase;
  }

  if (kind === 'show_orders' || kind === 'show_payments') {
    const status = extractStatus(lower);
    if (status) mentions.status = status;
  }

  return { kind, confidence, mentions, source: 'rules' };
}
