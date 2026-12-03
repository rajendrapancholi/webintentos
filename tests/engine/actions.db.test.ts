import { afterEach, describe, expect, it } from 'vitest';

import { registry } from '@/engine/registry';
import type { ActionContext } from '@/engine/types';
import { db } from '@/lib/db';
import { setChaos } from '@/services/gateway.mock';
import { getOrderByNumber } from '@/services/orders.service';
import { getPayment } from '@/services/payments.service';
import { getReport } from '@/services/reports.service';

// Integration tests: needs a seeded DB (`npm run db:seed`). Always rolls back changes so the DB stays clean.
const hasDb = Boolean(process.env.DATABASE_URL);
const newCtx = (): ActionContext => ({
  actor: { role: 'ADMIN' },
  workflowId: 'test',
  memory: {},
});

async function exec(name: string, params: unknown, ctx = newCtx()) {
  const action = registry.get(name)!;
  const p = action.params.parse(params);
  const result = await action.run(ctx, p);
  const verify = await action.verify(ctx, p, result);
  return { action, p, result, verify, ctx };
}

const REF = 'PAY-1042'; // failed (3-D Secure timeout)
const RANGE = { from: '2026-10-01', to: '2026-10-31' };

describe.skipIf(!hasDb)('actions against the real database', () => {
  afterEach(async () => {
    await setChaos('off');
  });

  describe('navigation', () => {
    it('verifies against real data', async () => {
      expect((await exec('nav.products', {})).verify.ok).toBe(true);
      expect((await exec('nav.payment', { ref: REF })).verify.ok).toBe(true);
      expect(
        (await exec('nav.orders', { from: RANGE.from, to: RANGE.to })).verify
          .ok,
      ).toBe(true);
      expect((await exec('nav.reports', RANGE)).verify.ok).toBe(true);
    });

    it('fails verification for a payment that does not exist', async () => {
      expect((await exec('nav.payment', { ref: 'PAY-NOPE' })).verify.ok).toBe(
        false,
      );
    });

    it('fails verification for an inverted date range', async () => {
      expect(
        (await exec('nav.reports', { from: '2026-10-31', to: '2026-10-01' }))
          .verify.ok,
      ).toBe(false);
    });

    it('tells the browser where to go', async () => {
      expect((await exec('nav.payment', { ref: REF })).result.ui).toEqual({
        type: 'navigate',
        url: '/payments/PAY-1042',
      });
    });
  });

  describe('products', () => {
    it('select and compare verify that the products exist', async () => {
      const { product } = db as unknown as {
        product: {
          findMany: (args: {
            where: { category: string };
            take: number;
          }) => Promise<{ id: string }[]>;
        };
      };
      const ids = (
        await product.findMany({
          where: { category: 'Laptops' },
          take: 3,
        })
      ).map((p) => p.id);
      expect((await exec('products.select', { ids })).verify.ok).toBe(true);
      const cmp = await exec('products.compare', { ids });
      expect(cmp.verify.ok).toBe(true);
      expect(cmp.result.ui).toMatchObject({ type: 'navigate' });
    });

    it('select fails verification for an unknown product', async () => {
      expect(
        (await exec('products.select', { ids: ['does-not-exist'] })).verify.ok,
      ).toBe(false);
    });
  });

  describe('explaining a failed payment', () => {
    it('fetches gateway logs, then explains using them', async () => {
      const ctx = newCtx();
      const logs = await exec('payments.fetchLogs', { ref: REF }, ctx);
      expect(logs.verify.ok).toBe(true);

      const why = await exec('payments.explainFailure', { ref: REF }, ctx);
      expect(why.verify.ok).toBe(true);
      expect(why.result.data).toMatchObject({
        source: 'gateway_logs',
        code: '3DS_TIMEOUT',
      });
    });

    it('refuses to explain when the logs were never loaded in this workflow', async () => {
      await expect(
        exec('payments.explainFailure', { ref: REF }),
      ).rejects.toThrow(/not loaded/);
    });

    it('refuses to explain a payment that did not fail', async () => {
      const ctx = newCtx();
      await exec('payments.fetchLogs', { ref: 'PAY-1044' }, ctx);
      await expect(
        exec('payments.explainFailure', { ref: 'PAY-1044' }, ctx),
      ).rejects.toThrow(/did not fail/);
    });

    it('gateway timeout surfaces as an error, and the fallback still explains', async () => {
      await setChaos('timeout_always');
      await expect(exec('payments.fetchLogs', { ref: REF })).rejects.toThrow(
        /timed out/,
      );

      const fallback = await exec('payments.explainFromRecord', { ref: REF });
      expect(fallback.verify.ok).toBe(true);
      expect(fallback.result.data).toMatchObject({
        source: 'local_record',
        code: '3DS_TIMEOUT',
      });
    });

    it('a single timeout succeeds on retry', async () => {
      await setChaos('timeout_once');
      await expect(exec('payments.fetchLogs', { ref: REF })).rejects.toThrow(
        /timed out/,
      );
      expect((await exec('payments.fetchLogs', { ref: REF })).verify.ok).toBe(
        true,
      );
    });
  });

  describe('refund', () => {
    it('refunds, verifies, and compensation restores payment and order exactly', async () => {
      const before = await getPayment('PAY-1044');
      expect(before?.status).toBe('CAPTURED');

      const r = await exec('payments.refund', { ref: 'PAY-1044' });
      expect(r.verify.ok).toBe(true);
      const mid = await getPayment('PAY-1044');
      expect(mid).toMatchObject({
        status: 'REFUNDED',
        order: { status: 'REFUNDED' },
      });

      await r.action.compensate!(r.ctx, r.p, r.result);
      const after = await getPayment('PAY-1044');
      expect(after?.status).toBe(before?.status);
      expect(after?.refundedPaise).toBe(before?.refundedPaise);
      expect(after?.order?.status).toBe(before?.order?.status);
    });

    it('a declined refund leaves the database untouched', async () => {
      const before = await getPayment('PAY-1044');
      await setChaos('decline_refund');
      await expect(
        exec('payments.refund', { ref: 'PAY-1044' }),
      ).rejects.toThrow(/declined/);
      const after = await getPayment('PAY-1044');
      expect(after?.status).toBe(before?.status);
      expect(after?.refundedPaise).toBe(before?.refundedPaise);
    });

    it('refuses to refund a payment that was never captured', async () => {
      await expect(exec('payments.refund', { ref: REF })).rejects.toThrow(
        /only captured/,
      );
    });
  });

  describe('orders', () => {
    it('cancel verifies, and compensation restores the old status', async () => {
      const before = await getOrderByNumber('ORD-2044');
      const c = await exec('orders.cancel', { orderNumber: 'ORD-2044' });
      expect(c.verify.ok).toBe(true);
      expect((await getOrderByNumber('ORD-2044'))?.status).toBe('CANCELLED');

      await c.action.compensate!(c.ctx, c.p, c.result);
      expect((await getOrderByNumber('ORD-2044'))?.status).toBe(before?.status);
    });

    it('cannot cancel an order that is already delivered', async () => {
      await expect(
        exec('orders.cancel', { orderNumber: 'ORD-2001' }),
      ).rejects.toThrow(/cannot be cancelled/);
    });
  });

  describe('reports', () => {
    it('saves, exports, and compensation removes the saved report', async () => {
      const ctx = newCtx();
      const saved = await exec('reports.save', RANGE, ctx);
      expect(saved.verify.ok).toBe(true);
      const { reportId } = saved.result.data as { reportId: string };

      const exported = await exec('reports.export', RANGE, ctx);
      expect(exported.verify.ok).toBe(true);
      expect(exported.result.ui).toEqual({
        type: 'download',
        url: `/api/reports/${reportId}/export`,
      });

      await saved.action.compensate!(ctx, saved.p, saved.result);
      expect(await getReport(reportId)).toBeNull();
    });

    it('cannot export before saving', async () => {
      await expect(exec('reports.export', RANGE)).rejects.toThrow(
        /No saved report/,
      );
    });
  });

  it('rollback scenario: cancel succeeds, refund is declined, cancel is compensated', async () => {
    const ctx = newCtx();
    const before = await getOrderByNumber('ORD-2044');

    const cancel = await exec(
      'orders.cancel',
      { orderNumber: 'ORD-2044' },
      ctx,
    );
    expect(cancel.verify.ok).toBe(true);

    await setChaos('decline_refund');
    await expect(
      exec('payments.refund', { ref: 'PAY-1044' }, ctx),
    ).rejects.toThrow(/declined/);

    await cancel.action.compensate!(ctx, cancel.p, cancel.result);
    expect((await getOrderByNumber('ORD-2044'))?.status).toBe(before?.status);
    expect((await getPayment('PAY-1044'))?.status).toBe('CAPTURED');
  });
});
