import { factsFromUrl } from '@/engine/state/facts';
import type { Entities, IntentKind } from '@/engine/types';
import { formatInr } from '@/lib/format';
import {
  getOrderByNumber,
  listCancellableOrders,
} from '@/services/orders.service';
import {
  getPayment,
  getPaymentByOrderNumber,
  listPayments,
} from '@/services/payments.service';
import {
  getProductsByIds,
  listProducts,
  resolveProductName,
} from '@/services/products.service';
import { describeRange, phraseRange } from './date-phrases';
import type {
  Answers,
  Clarification,
  ClarificationOption,
  Mentions,
  Resolution,
} from './types';

/**
 * Mentions (text) -> Entities (real IDs). Every ID is verified against the DB; LLM-generated IDs are never trusted.
 * If anything is incomplete or ambiguous, it asks for clarification instead of guessing.
 */
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const asString = (v: unknown) =>
  typeof v === 'string' && v.trim() ? v.trim() : undefined;
const asStringArray = (v: unknown) =>
  Array.isArray(v) && v.every((x) => typeof x === 'string')
    ? (v as string[])
    : undefined;
function asRange(v: unknown): { from: string; to: string } | undefined {
  const [from, to] =
    typeof v === 'string'
      ? v.split('|')
      : v && typeof v === 'object'
        ? [(v as { from?: unknown }).from, (v as { to?: unknown }).to]
        : [];
  return typeof from === 'string' &&
    typeof to === 'string' &&
    YMD.test(from) &&
    YMD.test(to)
    ? { from, to }
    : undefined;
}

const ok = (entities: Entities, assumptions: string[] = []): Resolution => ({
  status: 'resolved',
  entities,
  assumptions,
});
const ask = (
  clarifications: Clarification[],
  assumptions: string[] = [],
): Resolution => ({
  status: 'needs_clarification',
  clarifications,
  assumptions,
});
const reject = (message: string): Resolution => ({
  status: 'rejected',
  message,
});

function readContext(currentUrl: string, now: Date) {
  const view = factsFromUrl(currentUrl, now).view ?? '';
  const facts = factsFromUrl(currentUrl, now);
  const selection = facts.selection
    ? facts.selection.split(',')
    : view.startsWith('compare:')
      ? view.slice('compare:'.length).split(',').filter(Boolean)
      : [];
  const openPaymentRef = view.startsWith('payment:')
    ? view.slice('payment:'.length)
    : undefined;
  return { selection, openPaymentRef };
}

async function productOptions(): Promise<ClarificationOption[]> {
  return (await listProducts()).map((p) => ({
    value: p.id,
    label: p.name,
    detail: `${p.category} · ${formatInr(p.pricePaise)}`,
  }));
}

async function paymentOptions(status: 'FAILED' | 'CAPTURED') {
  const rows = (await listPayments({ status })).slice(0, 6);
  return rows.map((p) => ({
    value: p.reference,
    label: p.reference,
    detail: `${p.order?.customerName} · ${formatInr(p.amountPaise)}${p.failureReason ? ` · ${p.failureReason}` : ''}`,
  }));
}

function rangeOptions(now: Date): ClarificationOption[] {
  return [
    ['Last month', 'last month'],
    ['Last 30 days', 'last 30 days'],
    ['This month so far', 'this month'],
  ].flatMap(([label, phrase]) => {
    const r = phraseRange(phrase, now);
    return r
      ? [{ value: `${r.from}|${r.to}`, label, detail: describeRange(r) }]
      : [];
  });
}

//  per-intent resolvers
async function resolveCompare(
  m: Mentions,
  ctx: ReturnType<typeof readContext>,
  answers: Answers,
): Promise<Resolution> {
  const assumptions: string[] = [];
  const questions: Clarification[] = [];
  let ids = asStringArray(answers.productIds) ?? [];

  if (!ids.length) {
    const names = m.productNames ?? [];
    for (const name of names) {
      const chosen = asString(answers[`product:${name}`]);
      if (chosen) {
        ids.push(chosen);
        continue;
      }
      const { matches } = await resolveProductName(name);
      if (matches.length === 1) ids.push(matches[0].id);
      else if (matches.length > 1) {
        questions.push({
          id: `product:${name}`,
          question: `Which "${name}" did you mean?`,
          type: 'single',
          options: matches.map((p) => ({
            value: p.id,
            label: p.name,
            detail: `${p.category} · ${formatInr(p.pricePaise)}`,
          })),
        });
      } else {
        questions.push({
          id: `product:${name}`,
          question: `I couldn't find a product called "${name}". Which one did you mean?`,
          type: 'single',
          options: await productOptions(),
        });
      }
    }
    if (!names.length && ctx.selection.length >= 2) {
      ids = ctx.selection;
      assumptions.push(
        `Using the ${ids.length} products selected on this page`,
      );
    }
  }
  if (questions.length) return ask(questions, assumptions);

  ids = [...new Set(ids)];
  if (ids.length < 2 || ids.length > 4) {
    return ask(
      [
        {
          id: 'productIds',
          question:
            ids.length > 4
              ? 'That is too many to compare. Pick up to four.'
              : 'Which products do you want to compare? Pick two to four.',
          type: 'multi',
          min: 2,
          max: 4,
          options: await productOptions(),
        },
      ],
      assumptions,
    );
  }

  const found = await getProductsByIds(ids);
  if (found.length !== ids.length)
    return reject('Some of those products do not exist any more');
  if (new Set(found.map((p) => p.category)).size > 1) {
    assumptions.push(
      'These are from different categories, so some rows will show a dash',
    );
  }
  return ok({ productIds: ids }, assumptions);
}

/** Payment selection priority: explicit answer > reference mentioned in text > currently open payment > ask user from options. */
async function pickPayment(
  m: Mentions,
  ctx: ReturnType<typeof readContext>,
  answers: Answers,
  need: 'FAILED' | 'CAPTURED',
): Promise<{ ref: string; assumptions: string[] } | Resolution> {
  const assumptions: string[] = [];
  let ref = asString(answers.paymentRef) ?? m.paymentRef;

  if (!ref && ctx.openPaymentRef) {
    ref = ctx.openPaymentRef;
    assumptions.push(`Using the payment you have open: ${ref}`);
  }
  if (!ref) {
    const options = await paymentOptions(need);
    const noun = need === 'FAILED' ? 'failed' : 'captured';
    if (options.length === 0) return reject(`There are no ${noun} payments`);
    if (need === 'FAILED' && options.length === 1) {
      ref = options[0].value;
      assumptions.push(`${ref} is the only failed payment`);
    } else {
      return ask([
        {
          id: 'paymentRef',
          question: `Which ${noun} payment do you mean?`,
          type: 'single',
          options,
        },
      ]);
    }
  }
  return { ref, assumptions };
}

async function resolvePaymentIntent(
  kind: 'explain_payment_failure' | 'refund_payment',
  m: Mentions,
  ctx: ReturnType<typeof readContext>,
  answers: Answers,
): Promise<Resolution> {
  const need = kind === 'explain_payment_failure' ? 'FAILED' : 'CAPTURED';
  const picked = await pickPayment(m, ctx, answers, need);
  if ('status' in picked) return picked;

  const payment = await getPayment(picked.ref);
  if (!payment) return reject(`I couldn't find payment ${picked.ref}`);

  if (kind === 'explain_payment_failure') {
    if (payment.status !== 'FAILED')
      return reject(
        `${payment.reference} did not fail: it is ${payment.status.toLowerCase()}`,
      );
    return ok({ paymentRef: payment.reference }, picked.assumptions);
  }

  if (payment.status !== 'CAPTURED') {
    return reject(
      `${payment.reference} is ${payment.status.toLowerCase()}, so it cannot be refunded. Only captured payments can.`,
    );
  }
  const refundable = payment.amountPaise - payment.refundedPaise;
  if (m.amountPaise && m.amountPaise > refundable) {
    return reject(
      `${payment.reference} can be refunded up to ${formatInr(refundable)}, but you asked for ${formatInr(m.amountPaise)}`,
    );
  }
  return ok(
    { paymentRef: payment.reference, amountPaise: m.amountPaise },
    picked.assumptions,
  );
}

async function resolveOrderIntent(
  kind: 'cancel_order' | 'cancel_and_refund',
  m: Mentions,
  ctx: ReturnType<typeof readContext>,
  answers: Answers,
): Promise<Resolution> {
  const assumptions: string[] = [];
  let orderNumber = asString(answers.orderNumber) ?? m.orderNumber;
  let paymentRef = asString(answers.paymentRef) ?? m.paymentRef;

  if (!orderNumber && !paymentRef && ctx.openPaymentRef) {
    paymentRef = ctx.openPaymentRef;
    assumptions.push(`Using the payment you have open: ${paymentRef}`);
  }
  if (!orderNumber && !paymentRef) {
    const orders = await listCancellableOrders();
    if (orders.length === 0)
      return reject('There are no orders that can be cancelled');
    return ask([
      {
        id: 'orderNumber',
        question: 'Which order do you mean?',
        type: 'single',
        options: orders.map((o) => ({
          value: o.number,
          label: o.number,
          detail: `${o.customerName} · ${formatInr(o.totalPaise)} · ${o.status.toLowerCase()}`,
        })),
      },
    ]);
  }

  if (!orderNumber && paymentRef) {
    const p = await getPayment(paymentRef);
    if (!p) return reject(`I couldn't find payment ${paymentRef}`);
    orderNumber = p.order?.number;
    assumptions.push(`${p.reference} belongs to order ${orderNumber}`);
  }
  const order = await getOrderByNumber(orderNumber!);
  if (!order) return reject(`I couldn't find order ${orderNumber}`);
  if (!['PENDING', 'PAID', 'SHIPPED'].includes(order.status)) {
    return reject(
      `${order.number} is ${order.status.toLowerCase().replace('_', ' ')} and cannot be cancelled`,
    );
  }

  if (kind === 'cancel_order') {
    const p = await getPaymentByOrderNumber(order.number);
    if (p?.status === 'CAPTURED')
      assumptions.push(
        `This only cancels the order. ${p.reference} stays paid; say "cancel and refund" to do both`,
      );
    return ok({ orderNumber: order.number }, assumptions);
  }

  const payment = await getPaymentByOrderNumber(order.number);
  if (!payment) return reject(`${order.number} has no payment to refund`);
  if (paymentRef && payment.reference !== paymentRef) {
    return reject(
      `${paymentRef} does not belong to ${order.number} (its payment is ${payment.reference})`,
    );
  }
  if (payment.status !== 'CAPTURED') {
    return reject(
      `${payment.reference} is ${payment.status.toLowerCase()}, so it cannot be refunded`,
    );
  }
  if (!paymentRef)
    assumptions.push(
      `Refunding ${payment.reference}, the payment for ${order.number}`,
    );
  return ok(
    { orderNumber: order.number, paymentRef: payment.reference },
    assumptions,
  );
}

function resolveReport(m: Mentions, answers: Answers, now: Date): Resolution {
  const range = asRange(answers.range) ?? m.range;
  if (!range) {
    return ask([
      {
        id: 'range',
        question: m.vagueRange
          ? `By "${m.vagueRange}", which period do you mean?`
          : 'Which period should the report cover?',
        type: 'single',
        options: rangeOptions(now),
      },
    ]);
  }
  if (range.from > range.to)
    return reject('The start date is after the end date');
  const label = (range as { label?: string }).label;
  return ok(
    { range: { from: range.from, to: range.to } },
    label ? [label] : [],
  );
}

const ORDER_STATUS: Record<string, string> = {
  failed: 'PAYMENT_FAILED',
  cancelled: 'CANCELLED',
  refunded: 'REFUNDED',
  delivered: 'DELIVERED',
  shipped: 'SHIPPED',
  pending: 'PENDING',
  paid: 'PAID',
  captured: 'PAID',
};
const PAYMENT_STATUS: Record<string, string> = {
  failed: 'FAILED',
  refunded: 'REFUNDED',
  pending: 'PENDING',
  captured: 'CAPTURED',
  paid: 'CAPTURED',
};

function resolveListing(
  kind: 'show_orders' | 'show_payments',
  m: Mentions,
  answers: Answers,
  now: Date,
): Resolution {
  const assumptions: string[] = [];
  const word = asString(answers.status) ?? m.status;

  if (kind === 'show_orders') {
    if (m.vagueRange) {
      return ask([
        {
          id: 'range',
          question: `By "${m.vagueRange}", which period do you mean?`,
          type: 'single',
          options: rangeOptions(now),
        },
      ]);
    }
    const status = word ? ORDER_STATUS[word] : undefined;
    if (m.range?.label) assumptions.push(m.range.label);
    return ok(
      {
        range: m.range && { from: m.range.from, to: m.range.to },
        orderStatus: status,
      },
      assumptions,
    );
  }

  const status = word
    ? (PAYMENT_STATUS[word] ??
      (Object.values(PAYMENT_STATUS).includes(word) ? word : undefined))
    : undefined;
  if (word && !status) {
    return ask([
      {
        id: 'status',
        question: `Payments cannot be filtered by "${word}". Which status do you want?`,
        type: 'single',
        options: [
          ['failed', 'Failed'],
          ['captured', 'Captured'],
          ['refunded', 'Refunded'],
          ['pending', 'Pending'],
        ].map(([value, label]) => ({ value, label })),
      },
    ]);
  }
  return ok({ paymentStatus: status });
}

export async function resolveEntities(
  kind: IntentKind,
  mentions: Mentions,
  opts: { currentUrl: string; answers?: Answers; now?: Date },
): Promise<Resolution> {
  const now = opts.now ?? new Date();
  const answers = opts.answers ?? {};
  const ctx = readContext(opts.currentUrl, now);

  switch (kind) {
    case 'compare_products':
      return resolveCompare(mentions, ctx, answers);
    case 'explain_payment_failure':
    case 'refund_payment':
      return resolvePaymentIntent(kind, mentions, ctx, answers);
    case 'cancel_order':
    case 'cancel_and_refund':
      return resolveOrderIntent(kind, mentions, ctx, answers);
    case 'prepare_report':
      return resolveReport(mentions, answers, now);
    case 'show_orders':
    case 'show_payments':
      return resolveListing(kind, mentions, answers, now);
  }
}
