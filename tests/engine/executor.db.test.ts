import { z } from 'zod';
import { afterAll, afterEach, describe, expect, it } from 'vitest';

import {
  listAudit,
  recordAudit,
  verifyAuditChain,
} from '@/engine/audit/audit-log';
import { ApprovalError, decideApprovals } from '@/engine/executor/approvals';
import type { WorkflowEvent } from '@/engine/executor/events';
import {
  rollbackWorkflow,
  runWorkflow,
  type RunOptions,
} from '@/engine/executor/executor';
import { registerWorkflow } from '@/engine/executor/register';
import type { WorkflowDoc } from '@/engine/executor/types';
import { interpretIntent } from '@/engine/intent/interpreter';
import { evaluatePlan } from '@/engine/permissions/guard';
import { prepareWorkflow } from '@/engine/pipeline';
import { ActionRegistry, defineAction } from '@/engine/registry/registry';
import type { Plan, Role } from '@/engine/types';
import { db } from '@/lib/db';
import { setChaos } from '@/services/gateway.mock';
import { getOrderByNumber } from '@/services/orders.service';
import { getPayment } from '@/services/payments.service';
import { createWorkflow, getWorkflow } from '@/services/workflows.service';

// Lazy: touching `db` only when a test really runs.
const orm = () => db.orm.public;

// Delete every Setting row whose key starts with "test.".
// We filter in JS, so we don't depend on a "startsWith" query helper.
async function deleteTestSettings() {
  const rows = await orm().Setting.where({}).all();
  for (const row of rows) {
    if (row.key.startsWith('test.')) {
      await orm().Setting.where({ key: row.key }).deleteAndCount();
    }
  }
}

// Integration tests: requires a seeded DB. Every test leaves the DB in its original state.
const hasDb = Boolean(process.env.DATABASE_URL);
const NOW = new Date('2026-11-15T10:00:00Z');
const created: string[] = [];

const ADMIN = { role: 'ADMIN' as Role };
const SUPPORT = { role: 'SUPPORT' as Role };
const VIEWER = { role: 'VIEWER' as Role };

/** Full pipeline from sentence: interpret -> plan -> permissions -> save workflow (just like /api/intent does) */
async function create(
  text: string,
  actor: { role: Role },
  currentUrl = '/dashboard',
) {
  const interpretation = await interpretIntent(
    { text, currentUrl, now: NOW },
    { llm: null },
  );
  if (interpretation.status !== 'resolved')
    throw new Error(`not resolved: ${text} -> ${interpretation.status}`);
  const prepared = prepareWorkflow({
    kind: interpretation.kind,
    entities: interpretation.entities,
    currentUrl,
    role: actor.role,
  });
  const stored = await registerWorkflow({
    actor,
    text,
    currentUrl,
    interpretation,
    prepared,
  });
  if (!stored) throw new Error('no workflow stored');
  created.push(stored.workflowId);
  return stored;
}

async function collect(gen: AsyncGenerator<WorkflowEvent>) {
  const out: WorkflowEvent[] = [];
  for await (const e of gen) out.push(e);
  return out;
}
const run = (
  id: string,
  caller: { role: Role },
  opts: Partial<RunOptions> = {},
) =>
  collect(
    runWorkflow(id, { caller, stepDelayMs: 0, retryDelayMs: 0, ...opts }),
  );

const types = (ev: WorkflowEvent[]) => ev.map((e) => e.type);
const of = <T extends WorkflowEvent['type']>(ev: WorkflowEvent[], type: T) =>
  ev.filter((e): e is Extract<WorkflowEvent, { type: T }> => e.type === type);
const statusOf = async (id: string) => (await getWorkflow(id))!.status;

describe.skipIf(!hasDb)('executor against the real database', () => {
  afterEach(async () => {
    await setChaos('off');
  });
  afterAll(async () => {
    // `in([])` is risky, so only run when we created something.
    if (created.length > 0) {
      await orm()
        .AuditEvent.where((a) => a.workflowId.in(created))
        .deleteAndCount();
      await orm()
        .Workflow.where((w) => w.id.in(created))
        .deleteAndCount(); // approvals are removed by the cascade
    }
    await deleteTestSettings();
  });

  describe('happy paths', () => {
    it('runs a UI-only workflow: navigate, select, compare', async () => {
      const { workflowId } = await create(
        'Compare Nimbus Air, Aster 14 and Vertex Studio',
        ADMIN,
      );
      const ev = await run(workflowId, ADMIN);

      expect(types(ev)).toEqual([
        'workflow.started',
        ...Array(3).fill(['step.started', 'step.ui', 'step.verified']).flat(),
        'workflow.completed',
      ]);
      expect(of(ev, 'step.ui').map((e) => e.effect.type)).toEqual([
        'navigate',
        'navigate',
        'navigate',
      ]);
      expect(of(ev, 'step.ui')[2].effect).toMatchObject({
        url: expect.stringContaining('/products/compare?ids='),
      });
      expect(await statusOf(workflowId)).toBe('COMPLETED');
    });

    it('explains a failed payment through the gateway logs and returns the answer', async () => {
      const { workflowId } = await create('why did PAY-1042 fail?', ADMIN);
      const ev = await run(workflowId, ADMIN);

      expect(types(ev).at(-1)).toBe('workflow.completed');
      const answer = of(ev, 'step.verified').at(-1)!;
      expect(answer.data).toMatchObject({
        source: 'gateway_logs',
        code: '3DS_TIMEOUT',
      });
      expect(answer.message).toContain('confirmed against stored logs');
    });

    it('keeps the full step history in the saved workflow, and leaves the original plan untouched', async () => {
      const { workflowId } = await create('why did PAY-1042 fail?', ADMIN);
      await run(workflowId, ADMIN);
      const wf = (await getWorkflow(workflowId))!;
      expect(wf.doc.steps.map((s) => [s.action, s.status])).toEqual([
        ['nav.payment', 'verified'],
        ['payments.fetchLogs', 'verified'],
        ['payments.explainFailure', 'verified'],
      ]);
      expect(wf.doc.plan.steps).toHaveLength(3);
    });
  });

  describe('recovery', () => {
    it('retries a read-only step once when the gateway times out, then succeeds', async () => {
      const { workflowId } = await create('why did PAY-1042 fail?', ADMIN);
      await setChaos('timeout_once');
      const ev = await run(workflowId, ADMIN);

      expect(of(ev, 'step.retrying')).toHaveLength(1);
      expect(of(ev, 'step.retrying')[0]).toMatchObject({
        index: 1,
        attempt: 1,
        error: expect.stringContaining('timed out'),
      });
      expect(of(ev, 'workflow.replanned')).toHaveLength(0);
      expect(types(ev).at(-1)).toBe('workflow.completed');
      expect((await getWorkflow(workflowId))!.doc.steps[1].attempts).toBe(2);
    });

    it('finds an alternate path when the gateway stays down: explains from the local record', async () => {
      const { workflowId } = await create('why did PAY-1042 fail?', ADMIN);
      await setChaos('timeout_always');
      const ev = await run(workflowId, ADMIN);

      expect(types(ev)).toEqual([
        'workflow.started',
        'step.started',
        'step.ui',
        'step.verified', // nav.payment
        'step.started',
        'step.retrying',
        'step.started',
        'step.failed', // fetchLogs: 2 attempts, fail
        'workflow.replanned',
        'step.started',
        'step.verified', // explainFromRecord
        'workflow.completed',
      ]);
      expect(of(ev, 'workflow.replanned')[0]).toMatchObject({
        failedAction: 'payments.fetchLogs',
        steps: [{ action: 'payments.explainFromRecord', index: 2 }],
      });
      expect(of(ev, 'step.verified').at(-1)!.data).toMatchObject({
        source: 'local_record',
        code: '3DS_TIMEOUT',
      });

      const wf = (await getWorkflow(workflowId))!;
      expect(wf.status).toBe('COMPLETED');
      expect(wf.doc.replans).toHaveLength(1);
      expect(wf.doc.steps.map((s) => s.status)).toEqual([
        'verified',
        'failed',
        'verified',
      ]);
    });

    it("a viewer's workflow was already planned around the denied logs step, and completes", async () => {
      const { workflowId } = await create('why did PAY-1042 fail?', VIEWER);
      const ev = await run(workflowId, VIEWER);
      expect(of(ev, 'step.started').map((e) => e.label)).toEqual([
        'Open payment PAY-1042',
        'Explain PAY-1042 from local record',
      ]);
      expect(types(ev).at(-1)).toBe('workflow.completed');
    });
  });

  describe('mutations, verification and rollback', () => {
    it('refund: changes real state, shows a before/after diff, and an admin can undo it', async () => {
      const before = await getPayment('PAY-1044');
      const { workflowId } = await create('refund PAY-1044', ADMIN);
      const ev = await run(workflowId, ADMIN);

      expect(types(ev).at(-1)).toBe('workflow.completed');
      const refund = of(ev, 'step.verified').at(-1)!;
      expect(refund.diff.map((d) => d.path)).toEqual([
        'orderStatus',
        'paymentStatus',
        'refundedPaise',
      ]);
      expect(refund.diff.find((d) => d.path === 'paymentStatus')).toMatchObject(
        { from: 'CAPTURED', to: 'REFUNDED' },
      );
      expect((await getPayment('PAY-1044'))?.status).toBe('REFUNDED');

      const undo = await collect(
        rollbackWorkflow(workflowId, { caller: ADMIN }),
      );
      expect(types(undo)).toEqual([
        'rollback.started',
        'step.rolled_back',
        'workflow.rolled_back',
      ]);
      const after = await getPayment('PAY-1044');

      expect(after).toMatchObject({
        status: before?.status,
        refundedPaise: before?.refundedPaise,
        order: { status: before?.order?.status },
      });

      expect(await statusOf(workflowId)).toBe('ROLLED_BACK');

      const again = await collect(
        rollbackWorkflow(workflowId, { caller: ADMIN }),
      );
      expect(again[0]).toMatchObject({
        type: 'workflow.rejected',
        reason: expect.stringContaining('completed'),
      });
    });

    it('cancel + refund where the refund is declined: the cancel is rolled back and nothing is left half-done', async () => {
      const { workflowId } = await create(
        'Cancel order ORD-2044 and refund it',
        ADMIN,
      );
      await setChaos('decline_refund');
      const ev = await run(workflowId, ADMIN);

      expect(types(ev)).toEqual([
        'workflow.started',
        'step.started',
        'step.ui',
        'step.verified', // nav.payment
        'step.started',
        'step.verified', // orders.cancel
        'step.started',
        'step.failed', // refund declined (mutating: no retry)
        'rollback.started',
        'step.rolled_back', // cancel undone
        'workflow.failed',
      ]);
      expect(of(ev, 'step.failed')[0].error).toContain('declined');
      expect(of(ev, 'step.failed')[0].attempts).toBe(1);
      expect(of(ev, 'step.rolled_back')[0].index).toBe(1);
      expect(of(ev, 'workflow.failed')[0]).toMatchObject({
        rolledBack: true,
        needsManualReview: false,
      });

      expect(await statusOf(workflowId)).toBe('ROLLED_BACK');
      expect((await getOrderByNumber('ORD-2044'))?.status).toBe('PAID');
      expect((await getPayment('PAY-1044'))?.status).toBe('CAPTURED');
    });

    it('never retries a mutating step on timeout (a retry could refund twice)', async () => {
      const { workflowId } = await create('refund PAY-1044', ADMIN);
      await setChaos('timeout_always');
      const ev = await run(workflowId, ADMIN);
      expect(of(ev, 'step.retrying')).toHaveLength(0);
      expect(of(ev, 'step.failed')[0].attempts).toBe(1);
      expect((await getPayment('PAY-1044'))?.status).toBe('CAPTURED');
    });
  });

  describe('approvals', () => {
    it('support refund: blocked until an admin approves, then runs as the support agent', async () => {
      const { workflowId, approvals } = await create(
        'refund PAY-1044',
        SUPPORT,
      );
      expect(approvals).toEqual([
        { action: 'payments.refund', status: 'PENDING' },
      ]);
      expect(await statusOf(workflowId)).toBe('AWAITING_APPROVAL');

      expect((await run(workflowId, SUPPORT))[0]).toMatchObject({
        type: 'workflow.rejected',
        reason: expect.stringContaining('approval'),
      });
      expect((await getPayment('PAY-1044'))?.status).toBe('CAPTURED');

      await expect(
        decideApprovals(workflowId, 'approve', SUPPORT),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
      expect(await decideApprovals(workflowId, 'approve', ADMIN)).toEqual({
        status: 'PLANNED',
        decided: 1,
      });
      await expect(
        decideApprovals(workflowId, 'approve', ADMIN),
      ).rejects.toMatchObject({ code: 'BAD_STATE' });

      expect((await run(workflowId, VIEWER))[0]).toMatchObject({
        type: 'workflow.rejected',
        reason: expect.stringContaining('Only the person who asked'),
      });

      const ev = await run(workflowId, SUPPORT);
      expect(types(ev).at(-1)).toBe('workflow.completed');
      expect((await getPayment('PAY-1044'))?.status).toBe('REFUNDED');

      const audit = await listAudit({ workflowId, limit: 200 });
      expect(
        audit
          .filter((a) => a.type.startsWith('step.'))
          .every((a) => a.actorRole === 'SUPPORT'),
      ).toBe(true);
      expect(audit.find((a) => a.type === 'approval.approved')?.actorRole).toBe(
        'ADMIN',
      );

      await collect(rollbackWorkflow(workflowId, { caller: ADMIN })); // DB wapas pehle jaisa
      expect((await getPayment('PAY-1044'))?.status).toBe('CAPTURED');
    });

    it('a rejected approval fails the workflow and nothing changes', async () => {
      const { workflowId } = await create('refund PAY-1044', SUPPORT);
      expect(await decideApprovals(workflowId, 'reject', ADMIN)).toEqual({
        status: 'FAILED',
        decided: 1,
      });
      expect((await run(workflowId, SUPPORT))[0]).toMatchObject({
        type: 'workflow.rejected',
      });
      expect((await getPayment('PAY-1044'))?.status).toBe('CAPTURED');
    });

    it('only an admin can decide approvals', async () => {
      const { workflowId } = await create('refund PAY-1044', SUPPORT);
      await expect(
        decideApprovals(workflowId, 'approve', VIEWER),
      ).rejects.toBeInstanceOf(ApprovalError);
    });

    it('a denied request is saved for the audit trail but can never run', async () => {
      const { workflowId } = await create('refund PAY-1044', VIEWER);
      expect(await statusOf(workflowId)).toBe('FAILED');
      expect((await getWorkflow(workflowId))!.doc.outcome).toBe('denied');
      expect((await run(workflowId, VIEWER))[0]).toMatchObject({
        type: 'workflow.rejected',
      });

      const decided = (
        await listAudit({ workflowId, type: 'permission.decided' })
      )[0];
      expect((decided.payload as { decision: string }).decision).toBe('deny');
      expect((await getPayment('PAY-1044'))?.status).toBe('CAPTURED');
    });
  });

  describe('safety', () => {
    it('only one of two simultaneous runs executes (double click, two tabs)', async () => {
      const { workflowId } = await create('why did PAY-1042 fail?', ADMIN);
      const [a, b] = await Promise.all([
        run(workflowId, ADMIN),
        run(workflowId, ADMIN),
      ]);
      const all = [...a, ...b];
      expect(of(all, 'workflow.completed')).toHaveLength(1);
      expect(of(all, 'workflow.rejected')).toHaveLength(1);
    });

    it("an admin may run another role's workflow, but it executes with that role's permissions", async () => {
      const { workflowId } = await create('why did PAY-1042 fail?', SUPPORT);
      expect(types(await run(workflowId, ADMIN)).at(-1)).toBe(
        'workflow.completed',
      );
      const audit = await listAudit({ workflowId, type: 'step.verified' });
      expect(audit.every((a) => a.actorRole === 'SUPPORT')).toBe(true);
    });

    it('a plan tampered with in the database is stopped by the re-check, before anything runs', async () => {
      const { workflowId } = await create('why did PAY-1042 fail?', VIEWER);
      const wf = (await getWorkflow(workflowId))!;
      const doc: WorkflowDoc = structuredClone(wf.doc);
      doc.plan.steps.push({
        index: doc.plan.steps.length,
        action: 'payments.refund',
        label: 'Refund PAY-1044',
        params: { ref: 'PAY-1044' },
        risk: 'high',
        mutates: true,
        requires: ['payments:refund'],
        pre: {},
        eff: {},
      });
      await orm()
        .Workflow.where({ id: workflowId })
        .update({ plan: doc as never });

      const ev = await run(workflowId, VIEWER);
      expect(ev.at(-1)).toMatchObject({
        type: 'workflow.failed',
        reason: expect.stringMatching(/permission|not valid/i),
      });
      expect(of(ev, 'step.started')).toHaveLength(0);
      expect((await getPayment('PAY-1044'))?.status).toBe('CAPTURED');
    });
  });

  describe('verification and compensation (custom actions)', () => {
    const mk = (
      name: string,
      o: { verifyOk?: boolean; compensateThrows?: boolean } = {},
    ) =>
      defineAction({
        name,
        description: '',
        params: z.object({}),
        requires: ['reports:read'],
        risk: 'low',
        mutates: true,
        label: () => name,
        bind: () => ({}),
        pre: () => ({}),
        eff: () => ({ [`done.${name}`]: 'yes' }),
        run: async () => {
          const prev = await orm().Setting.first({ key: name });
          if (prev) {
            await orm()
              .Setting.where({ key: name })
              .update({ value: 'changed' });
          } else {
            await orm().Setting.create({ key: name, value: 'changed' });
          }
          return {
            before: { value: prev ? 'set' : 'none' },
            after: { value: 'changed' },
          };
        },
        verify: async () =>
          o.verifyOk === false
            ? { ok: false, message: 'state does not match' }
            : { ok: true, message: 'ok' },
        compensate: async () => {
          if (o.compensateThrows) throw new Error('cannot undo');
          await orm().Setting.where({ key: name }).deleteAndCount();
        },
      });

    async function createCustom(reg: ActionRegistry, names: string[]) {
      const plan: Plan = {
        kind: 'show_orders',
        entities: {},
        startFacts: {},
        goal: Object.fromEntries(names.map((n) => [`done.${n}`, 'yes'])),
        alreadySatisfied: false,
        steps: names.map((n, index) => {
          const a = reg.get(n)!;
          return {
            index,
            action: n,
            label: n,
            params: {},
            risk: a.risk,
            mutates: a.mutates,
            requires: a.requires,
            pre: {},
            eff: { [`done.${n}`]: 'yes' },
          };
        }),
      };
      const doc: WorkflowDoc = {
        version: 1,
        text: 'custom',
        currentUrl: '/dashboard',
        kind: 'show_orders',
        entities: {},
        assumptions: [],
        source: 'rules',
        plan,
        verdict: evaluatePlan('ADMIN', plan, reg),
        steps: [],
        replans: [],
      };
      const wf = await createWorkflow({
        intent: 'custom',
        doc,
        status: 'PLANNED',
        actor: ADMIN,
      });
      created.push(wf.id);
      return wf.id;
    }
    const settingKeys = async (names: string[]) =>
      (
        await orm()
          .Setting.where((s) => s.key.in(names))
          .all()
      ).length;

    it('a step whose verification fails is undone together with the steps before it, in reverse order', async () => {
      const reg = new ActionRegistry([
        mk('test.a'),
        mk('test.b', { verifyOk: false }),
      ]);
      const id = await createCustom(reg, ['test.a', 'test.b']);
      const ev = await collect(
        runWorkflow(id, { caller: ADMIN, registry: reg }),
      );

      expect(of(ev, 'step.failed')[0]).toMatchObject({
        index: 1,
        error: expect.stringContaining(
          'Verification failed: state does not match',
        ),
      });
      expect(of(ev, 'workflow.replanned')).toHaveLength(0);
      expect(of(ev, 'step.rolled_back').map((e) => e.index)).toEqual([1, 0]);
      expect(of(ev, 'workflow.failed')[0]).toMatchObject({ rolledBack: true });
      expect(await statusOf(id)).toBe('ROLLED_BACK');
      expect(await settingKeys(['test.a', 'test.b'])).toBe(0);
    });

    it('when an undo itself fails, the workflow is flagged for manual review', async () => {
      const reg = new ActionRegistry([
        mk('test.c'),
        mk('test.d', { verifyOk: false, compensateThrows: true }),
      ]);
      const id = await createCustom(reg, ['test.c', 'test.d']);
      const ev = await collect(
        runWorkflow(id, { caller: ADMIN, registry: reg }),
      );

      expect(of(ev, 'step.rollback_failed')[0]).toMatchObject({
        index: 1,
        error: 'cannot undo',
      });
      expect(of(ev, 'step.rolled_back').map((e) => e.index)).toEqual([0]);
      expect(of(ev, 'workflow.failed')[0]).toMatchObject({
        rolledBack: false,
        needsManualReview: true,
      });
      expect(await statusOf(id)).toBe('FAILED');
      await deleteTestSettings();
    });
  });

  describe('audit trail', () => {
    it('records every stage in order, as a hash chain that verifies', async () => {
      const { workflowId } = await create('why did PAY-1042 fail?', ADMIN);
      await run(workflowId, ADMIN);

      const events = (await listAudit({ workflowId, limit: 200 })).reverse();
      const seq = (e: (typeof events)[number]) =>
        (e.payload as { _chain: { seq: number } })._chain.seq;
      expect(events.sort((a, b) => seq(a) - seq(b)).map((e) => e.type)).toEqual(
        [
          'intent.interpreted',
          'plan.created',
          'permission.decided',
          'workflow.started',
          'step.started',
          'step.verified',
          'step.started',
          'step.verified',
          'step.started',
          'step.verified',
          'workflow.completed',
        ],
      );
      expect(await verifyAuditChain(workflowId)).toEqual({
        ok: true,
        checked: 11,
      });
    });

    it('keeps the before/after of a change and the person who did it', async () => {
      const { workflowId } = await create('refund PAY-1044', ADMIN);
      await run(workflowId, ADMIN);
      const verified = (
        await listAudit({ workflowId, type: 'step.verified' })
      ).find(
        (e) => (e.payload as { action: string }).action === 'payments.refund',
      )!;
      expect(verified.actorRole).toBe('ADMIN');
      expect(verified.payload).toMatchObject({
        result: {
          before: { paymentStatus: 'CAPTURED' },
          after: { paymentStatus: 'REFUNDED' },
        },
      });
      await collect(rollbackWorkflow(workflowId, { caller: ADMIN }));
    });

    it('detects an edited event', async () => {
      const { workflowId } = await create('why did PAY-1042 fail?', ADMIN);
      await run(workflowId, ADMIN);
      const target = (
        await listAudit({ workflowId, type: 'step.verified' })
      )[0];

      // 'detects an edited event'
      await orm()
        .AuditEvent.where({ id: target.id })
        .update({
          payload: { ...(target.payload as object), verify: 'forged' },
        });
      expect(await verifyAuditChain(workflowId)).toMatchObject({
        ok: false,
        reason: 'Event content was changed',
      });
    });

    it('detects a deleted event in the middle', async () => {
      const { workflowId } = await create('why did PAY-1042 fail?', ADMIN);
      await run(workflowId, ADMIN);
      const target = (await listAudit({ workflowId, type: 'step.started' }))[1];
      // 'detects a deleted event in the middle'
      await orm().AuditEvent.where({ id: target.id }).deleteAndCount();
      expect(await verifyAuditChain(workflowId)).toMatchObject({
        ok: false,
        reason: 'An event is missing',
      });
    });

    it('events that belong to no workflow are hashed too', async () => {
      const e = await recordAudit({
        type: 'intent.interpreted',
        actor: ADMIN,
        payload: { text: 'hello' },
      });
      expect((e.payload as { _chain: { hash: string } })._chain.hash).toMatch(
        /^[0-9a-f]{64}$/,
      );
      // 'events that belong to no workflow are hashed too'
      await orm().AuditEvent.where({ id: e.id }).deleteAndCount();
    });
  });
});
