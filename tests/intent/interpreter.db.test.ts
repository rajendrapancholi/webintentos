import { describe, expect, it } from 'vitest';

import {
  interpretIntent,
  type InterpretResult,
} from '@/engine/intent/interpreter';
import type { LlmConfig } from '@/engine/intent/llm-client';
import { prepareWorkflow } from '@/engine/pipeline';
import type { Role } from '@/engine/types';
import { db } from '@/lib/db';

const hasDb = Boolean(process.env.DATABASE_URL);
const NOW = new Date('2026-11-15T10:00:00Z');
const RULES = { llm: null } as const;

const ask = (
  text: string,
  currentUrl = '/dashboard',
  answers?: Record<string, unknown>,
  deps: Parameters<typeof interpretIntent>[1] = RULES,
) => interpretIntent({ text, currentUrl, answers, now: NOW }, deps);

const entitiesOf = (r: InterpretResult) => {
  if (r.status !== 'resolved')
    throw new Error(`expected resolved, got ${r.status}: ${JSON.stringify(r)}`);
  return r.entities;
};
const clarifications = (r: InterpretResult) => {
  if (r.status !== 'needs_clarification')
    throw new Error(`expected clarification, got ${r.status}`);
  return r.clarifications;
};
const stepsFor = (
  r: InterpretResult,
  role: Role = 'ADMIN',
  currentUrl = '/dashboard',
) => {
  if (r.status !== 'resolved') throw new Error('not resolved');
  const p = prepareWorkflow({
    kind: r.kind,
    entities: r.entities,
    role,
    currentUrl,
  });
  return { status: p.status, steps: p.plan?.steps.map((s) => s.action) };
};

async function productIds(names: string[]) {
  const rows = await db.orm.public.Product.where((p) => p.name.in(names)).all();
  return names.map((n) => rows.find((r) => r.name === n)!.id);
}

describe.skipIf(!hasDb)('sentence -> entities -> plan (real database)', () => {
  describe('compare products', () => {
    it('resolves product names to ids', async () => {
      const r = await ask('Compare Nimbus Air, Aster 14 and Vertex Studio');
      expect(entitiesOf(r).productIds).toEqual(
        await productIds(['Nimbus Air', 'Aster 14', 'Vertex Studio']),
      );
      expect(stepsFor(r).steps).toEqual([
        'nav.products',
        'products.select',
        'products.compare',
      ]);
    });

    it("asks which 'Echo Beat' is meant, then accepts the answer", async () => {
      const first = await ask('Compare Echo Beat and Pulse Studio');
      const [q] = clarifications(first);
      expect(q.id).toBe('product:Echo Beat');
      expect(q.options.map((o) => o.label).sort()).toEqual([
        'Echo Beat ANC',
        'Echo Beat Lite',
      ]);

      const [anc] = await productIds(['Echo Beat ANC']);
      const second = await ask(
        'Compare Echo Beat and Pulse Studio',
        '/dashboard',
        { [q.id]: anc },
      );
      expect(entitiesOf(second).productIds).toEqual([
        anc,
        ...(await productIds(['Pulse Studio'])),
      ]);
    });

    it("understands 'these' from the products selected on the page", async () => {
      const ids = await productIds(['Aster 14', 'Nimbus Air', 'Aster 16 Pro']);
      const r = await ask(
        'I need to compare these three products',
        `/products?selected=${ids.join(',')}`,
      );
      expect(new Set(entitiesOf(r).productIds)).toEqual(new Set(ids));
      expect(r.assumptions[0]).toContain('selected on this page');
      expect(
        stepsFor(r, 'ADMIN', `/products?selected=${ids.join(',')}`).steps,
      ).toEqual(['products.compare']);
    });

    it("asks instead of guessing when 'these' has nothing selected", async () => {
      const [q] = clarifications(
        await ask('compare these three products', '/products'),
      );
      expect(q).toMatchObject({
        id: 'productIds',
        type: 'multi',
        min: 2,
        max: 4,
      });
      expect(q.options.length).toBe(8);
    });

    it('offers every product when a name matches nothing', async () => {
      const [q] = clarifications(await ask('compare Zorblax and Aster 14'));
      expect(q.question).toContain('Zorblax');
      expect(q.options.length).toBe(8);
    });

    it('warns when the products are from different categories', async () => {
      const r = await ask('compare Aster 14 and Pulse Go');
      expect(r.assumptions.join(' ')).toContain('different categories');
    });
  });

  describe('explain a failed payment', () => {
    it('uses the payment named in the text', async () => {
      const r = await ask('why did PAY-1042 fail?');
      expect(entitiesOf(r)).toEqual({ paymentRef: 'PAY-1042' });
      expect(stepsFor(r).steps).toEqual([
        'nav.payment',
        'payments.fetchLogs',
        'payments.explainFailure',
      ]);
    });

    it("uses the payment that is open ('this payment')", async () => {
      const r = await ask('Find why this payment failed', '/payments/PAY-1042');
      expect(entitiesOf(r)).toEqual({ paymentRef: 'PAY-1042' });
      expect(r.assumptions[0]).toContain('PAY-1042');
      expect(stepsFor(r, 'ADMIN', '/payments/PAY-1042').steps).toEqual([
        'payments.fetchLogs',
        'payments.explainFailure',
      ]);
    });

    it('asks which failed payment when several exist, then accepts the answer', async () => {
      const [q] = clarifications(
        await ask('Find why this payment failed', '/dashboard'),
      );
      expect(q.id).toBe('paymentRef');
      expect(q.options.length).toBeGreaterThan(1);
      expect(q.options.map((o) => o.value)).toContain('PAY-1042');
      expect(
        entitiesOf(
          await ask('Find why this payment failed', '/dashboard', {
            paymentRef: 'PAY-1042',
          }),
        ).paymentRef,
      ).toBe('PAY-1042');
    });

    it('rejects a payment that did not fail, and one that does not exist', async () => {
      expect(await ask('why did PAY-1044 fail')).toMatchObject({
        status: 'rejected',
        message: expect.stringContaining('did not fail'),
      });
      expect(await ask('why did PAY-9999 fail')).toMatchObject({
        status: 'rejected',
        message: expect.stringContaining("couldn't find"),
      });
    });
  });

  describe('reports', () => {
    it("turns 'last month' into October and states the assumption", async () => {
      const r = await ask("Prepare a report using last month's data");
      expect(entitiesOf(r).range).toEqual({
        from: '2026-10-01',
        to: '2026-10-31',
      });
      expect(r.assumptions[0]).toContain('1 Oct 2026 to 31 Oct 2026');
      expect(stepsFor(r).steps).toEqual([
        'nav.reports',
        'reports.save',
        'reports.export',
      ]);
    });

    it('asks for the period when none is given, and accepts the answer', async () => {
      const [q] = clarifications(await ask('prepare a sales report'));
      expect(q.id).toBe('range');
      expect(q.options.map((o) => o.label)).toEqual([
        'Last month',
        'Last 30 days',
        'This month so far',
      ]);
      expect(
        entitiesOf(
          await ask('prepare a sales report', '/dashboard', {
            range: q.options[0].value,
          }),
        ).range,
      ).toEqual({ from: '2026-10-01', to: '2026-10-31' });
    });

    it('asks about vague periods', async () => {
      const [q] = clarifications(await ask('prepare a report for recently'));
      expect(q.question).toContain('recently');
    });
  });

  describe('refund and cancel', () => {
    it('refunds a captured payment, with an amount', async () => {
      const r = await ask('refund ₹500 for PAY-1044');
      expect(entitiesOf(r)).toEqual({
        paymentRef: 'PAY-1044',
        amountPaise: 50000,
      });
    });

    it('rejects refunding a failed payment or more than was paid', async () => {
      expect(await ask('refund PAY-1042')).toMatchObject({
        status: 'rejected',
        message: expect.stringMatching(/only captured/i),
      });
      expect(await ask('refund ₹99999999 for PAY-1044')).toMatchObject({
        status: 'rejected',
        message: expect.stringContaining('up to'),
      });
    });

    it('cancel + refund: finds the payment from the order, and the order from the payment', async () => {
      const fromOrder = await ask('Cancel order ORD-2044 and refund it');
      expect(entitiesOf(fromOrder)).toEqual({
        orderNumber: 'ORD-2044',
        paymentRef: 'PAY-1044',
      });
      expect(fromOrder.assumptions.join(' ')).toContain('PAY-1044');
      expect(stepsFor(fromOrder).steps).toEqual([
        'nav.payment',
        'orders.cancel',
        'payments.refund',
      ]);

      const fromPayment = await ask('cancel and refund PAY-1044');
      expect(entitiesOf(fromPayment)).toEqual({
        orderNumber: 'ORD-2044',
        paymentRef: 'PAY-1044',
      });
    });

    it('rejects an order that is already delivered', async () => {
      expect(await ask('cancel order ORD-2001')).toMatchObject({
        status: 'rejected',
        message: expect.stringContaining('cannot be cancelled'),
      });
    });

    it('warns that cancelling alone does not refund', async () => {
      const r = await ask('cancel order ORD-2044');
      expect(entitiesOf(r)).toEqual({ orderNumber: 'ORD-2044' });
      expect(r.assumptions.join(' ')).toContain('only cancels');
    });

    it('rejects a payment that belongs to a different order', async () => {
      expect(await ask('cancel ORD-2044 and refund PAY-1043')).toMatchObject({
        status: 'rejected',
        message: expect.stringContaining('does not belong'),
      });
    });
  });

  describe('listings and unsupported', () => {
    it('maps status words per page', async () => {
      expect(entitiesOf(await ask('show failed payments'))).toEqual({
        paymentStatus: 'FAILED',
      });
      expect(
        entitiesOf(await ask('show failed orders from October')),
      ).toMatchObject({
        orderStatus: 'PAYMENT_FAILED',
        range: { from: '2026-10-01', to: '2026-10-31' },
      });
    });

    it('asks when a status does not exist for payments', async () => {
      expect(clarifications(await ask('show shipped payments'))[0].id).toBe(
        'status',
      );
    });

    it('says what it can do when it does not understand', async () => {
      const r = await ask("what's the weather in Riga");
      expect(r).toMatchObject({ status: 'unsupported' });
      expect(
        r.status === 'unsupported' && r.suggestions.length,
      ).toBeGreaterThan(2);
    });

    it('handles empty and overlong input', async () => {
      expect((await ask('   ')).status).toBe('unsupported');
      expect((await ask('a'.repeat(501))).status).toBe('unsupported');
    });
  });

  describe('permissions after interpretation', () => {
    it('viewer asking why a payment failed is planned around the denied logs step', async () => {
      const r = await ask('why did PAY-1042 fail?');
      expect(stepsFor(r, 'VIEWER')).toEqual({
        status: 'ready',
        steps: ['nav.payment', 'payments.explainFromRecord'],
      });
    });

    it('support needs approval for a refund; viewer is denied', async () => {
      const r = await ask('refund PAY-1044');
      expect(stepsFor(r, 'SUPPORT').status).toBe('needs_approval');
      expect(stepsFor(r, 'VIEWER').status).toBe('denied');
    });
  });

  describe('with an LLM', () => {
    const cfg: LlmConfig = {
      provider: 'anthropic',
      apiKey: 'k',
      model: 'm',
      timeoutMs: 500,
    };
    const llmReturns = (input: unknown) =>
      (async () =>
        new Response(
          JSON.stringify({ content: [{ type: 'tool_use', input }] }),
          { status: 200 },
        )) as unknown as typeof fetch;

    it("uses the model's classification, then grounds it in the database", async () => {
      const f = llmReturns({
        kind: 'compare_products',
        confidence: 0.95,
        mentions: { productNames: ['nimbus air', 'aster 14'] },
      });
      const r = await ask(
        'which of those two machines is stronger',
        '/dashboard',
        undefined,
        { llm: cfg, fetch: f },
      );
      expect(r.source).toBe('llm');
      expect(entitiesOf(r).productIds).toEqual(
        await productIds(['Nimbus Air', 'Aster 14']),
      );
    });

    it('never trusts an id the model makes up: it is checked against the database', async () => {
      const f = llmReturns({
        kind: 'explain_payment_failure',
        confidence: 0.99,
        mentions: { paymentRef: 'PAY-7777' },
      });
      const r = await ask('why did it fail', '/dashboard', undefined, {
        llm: cfg,
        fetch: f,
      });
      expect(r).toMatchObject({
        source: 'llm',
        status: 'rejected',
        message: expect.stringContaining("couldn't find"),
      });
    });

    it('falls back to the rule parser when the API fails, and says why', async () => {
      const down = (async () =>
        new Response('{}', { status: 503 })) as unknown as typeof fetch;
      const r = await ask('why did PAY-1042 fail?', '/dashboard', undefined, {
        llm: cfg,
        fetch: down,
      });
      expect(r).toMatchObject({
        source: 'rules',
        status: 'resolved',
        fallbackReason: 'Anthropic API returned 503',
      });
    });

    it('falls back to rules when the model returns garbage', async () => {
      const r = await ask('refund PAY-1044', '/dashboard', undefined, {
        llm: cfg,
        fetch: llmReturns({
          kind: 'drop_database',
          confidence: 1,
          mentions: {},
        }),
      });
      expect(r).toMatchObject({
        source: 'rules',
        status: 'resolved',
        kind: 'refund_payment',
      });
      expect(r.fallbackReason).toContain('expected format');
    });

    it("lets the rule parser try when the model says 'unsupported'", async () => {
      const r = await ask('show failed payments', '/dashboard', undefined, {
        llm: cfg,
        fetch: llmReturns({
          kind: 'unsupported',
          confidence: 0.1,
          mentions: {},
        }),
      });
      expect(r).toMatchObject({
        source: 'rules',
        status: 'resolved',
        kind: 'show_payments',
      });
      expect(r.fallbackReason).toContain('could not match');
    });
  });
});
